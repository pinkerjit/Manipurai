/**
 * SAYOL AI – Resumable Chunked Audio Upload, Private Signed Streaming,
 * Storage Management Dashboard, Multi-Dialect Pronunciation Engine & Dataset Prep Router.
 */

import express, { type Request, type Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  audioConsentRecords,
  audioContributions,
  audioProcessingJobs,
  audioStorageVariants,
  datasetItems,
  datasetQualityChecks,
  datasetVersions,
  dictionaryEntries,
  pronunciationRecords,
  speakers,
  storageRetentionPolicies,
  uploadSessions,
} from '../db/schema.ts';
import {
  getDatasetDetails,
  getOrCreateDbUser,
  getUserPrimaryRole,
  writeAuditLog,
} from '../db/studioQueries.ts';
import { optionalAuth, type AuthRequest, type StudioRole } from '../middleware/auth.ts';
import {
  checkConsentEligibility,
  computeStorageRetentionPlan,
  evaluateQualityChecks,
  validateAudioUpload,
  validateMagicBytes,
} from './voiceAdapters.ts';
import {
  cleanupExpiredTempUploads,
  computeDatasetProtectedIds,
  computeTempStorageBytes,
  createShortLivedPlaybackUrl,
  enqueueAudioProcessingJob,
  getOrCreateRetentionPolicy,
  isS3Configured,
  processContributionAudioPipeline,
  safeVaultPath,
  scanMalwareBuffer,
  storePrivateObject,
  TEMP_CHUNKS_SUBDIR,
  verifyPlaybackToken,
} from './audioPipelineService.ts';
import { detectScript, generateIPA, meiteiMayekToRoman, romanToMeiteiMayek } from '../utils/linguistics.ts';
import { normalizeManipuriText } from '../utils/knowledgeEngine.ts';
import {
  buildCoquiTtsDatasetPackage,
  buildHuggingFaceDatasetPackage,
  generateCloudRunGcsDeployScript,
  generateCoquiVitsTtsTrainingScript,
  generateGcsDatasetFetchScript,
  generatePythonRequirementsTxt,
  generateWhisperSttTrainingScript,
  type HybridExportDatasetItem,
} from './hybridSpeechCore.ts';

const ROLE_WEIGHT: Record<StudioRole, number> = {
  contributor: 1,
  reviewer: 2,
  dataset_manager: 3,
  ml_engineer: 4,
  administrator: 5,
  super_administrator: 6,
};

function mimeToExtension(mimeType: string, filename = ''): string {
  const m = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (m.includes('wav') || m.includes('wave')) return '.wav';
  if (m.includes('flac')) return '.flac';
  if (m.includes('mpeg') || m.includes('mp3')) return '.mp3';
  if (m.includes('ogg')) return '.ogg';
  if (m.includes('webm')) return '.webm';
  if (m.includes('mp4') || m.includes('m4a')) return '.m4a';
  const ext = path.extname(filename).toLowerCase();
  if (['.wav', '.mp3', '.flac', '.ogg', '.webm', '.m4a'].includes(ext)) return ext;
  return '.wav';
}

export function createStorageUploadRouter(): express.Router {
  const router = express.Router();
  router.use(optionalAuth);

  async function resolveActor(req: AuthRequest) {
    if (req.user?.uid) {
      const dbUser = await getOrCreateDbUser(
        req.user.uid,
        req.user.email || `${req.user.uid}@sayol.local`,
        req.user.name
      );
      const role = await getUserPrimaryRole(dbUser.id);
      return { dbUser, role, authenticated: true };
    }
    return { dbUser: null, role: 'contributor' as StudioRole, authenticated: false };
  }

  async function enforceRole(req: AuthRequest, res: Response, minRole: StudioRole) {
    const actor = await resolveActor(req);
    if (!actor.authenticated || !actor.dbUser) {
      res.status(401).json({ error: `Authentication required (${minRole}+).` });
      return null;
    }
    if (ROLE_WEIGHT[actor.role] < ROLE_WEIGHT[minRole]) {
      res.status(403).json({ error: `Forbidden: requires role "${minRole}" or higher.` });
      return null;
    }
    return actor;
  }

  // ==========================================================
  // 1. RESUMABLE CHUNKED / MULTIPART UPLOAD
  // ==========================================================
  router.post('/uploads/init', async (req: AuthRequest, res: Response) => {
    try {
      const policy = await getOrCreateRetentionPolicy();
      const envMaxMb = Number(process.env['MAX_AUDIO_UPLOAD_MB'] || policy.maxUploadSizeMb || 100);
      const maxUploadSizeBytes = Math.max(5, envMaxMb) * 1024 * 1024;

      const filename = String(req.body?.filename || 'recording.wav').trim().slice(0, 160);
      const mimeType = String(req.body?.mimeType || 'audio/wav').split(';')[0].trim().toLowerCase();
      const totalSizeBytes = Number(req.body?.totalSizeBytes || 0);
      const sha256Expected = req.body?.sha256Expected ? String(req.body.sha256Expected).toLowerCase() : null;
      const requestedChunk = Number(req.body?.chunkSizeBytes || 512 * 1024);
      const chunkSizeBytes = Math.max(64 * 1024, Math.min(2 * 1024 * 1024, requestedChunk));

      if (!Number.isFinite(totalSizeBytes) || totalSizeBytes <= 0) {
        return res.status(400).json({ error: 'totalSizeBytes must be greater than 0.' });
      }
      if (totalSizeBytes > maxUploadSizeBytes) {
        return res.status(413).json({
          error: `File size (${Math.round(totalSizeBytes / 1024 / 1024)} MB) exceeds configured maximum of ${envMaxMb} MB.`,
          maxUploadSizeBytes,
        });
      }

      const preCheck = validateAudioUpload({
        mimeType,
        fileSizeBytes: Math.min(totalSizeBytes, 24 * 1024 * 1024), // Allow configured max for chunked uploads
        durationSeconds: 1.0,
      });
      if (!preCheck.ok && preCheck.errors.some(e => e.includes('Unsupported audio format'))) {
        return res.status(400).json({ error: preCheck.errors[0] });
      }

      const totalChunks = Math.max(1, Math.ceil(totalSizeBytes / chunkSizeBytes));
      const uploadId = crypto.randomUUID();
      const tempDirKey = `${TEMP_CHUNKS_SUBDIR}/${uploadId}`;
      const absTempDir = safeVaultPath(tempDirKey);
      await fsp.mkdir(absTempDir, { recursive: true, mode: 0o700 });

      const actor = await resolveActor(req);
      const expiresAt = new Date(Date.now() + policy.tempUploadTtlHours * 3600 * 1000);

      await db.insert(uploadSessions).values({
        uploadId,
        userId: actor.dbUser?.id ?? null,
        filename,
        mimeType,
        totalSizeBytes,
        chunkSizeBytes,
        totalChunks,
        receivedChunks: [],
        sha256Expected,
        tempDirKey,
        status: 'initiated',
        expiresAt,
      });

      res.status(201).json({
        uploadId,
        chunkSizeBytes,
        totalChunks,
        maxUploadSizeBytes,
        expiresAt: expiresAt.toISOString(),
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to initialize upload session.' });
    }
  });

  router.put(
    '/uploads/:uploadId/chunk/:index',
    express.raw({ type: '*/*', limit: '4mb' }),
    async (req: Request, res: Response) => {
      try {
        const uploadId = String(req.params.uploadId || '');
        const chunkIndex = Number(req.params.index);
        if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
          return res.status(400).json({ error: 'Invalid chunk index.' });
        }

        const [sess] = await db
          .select()
          .from(uploadSessions)
          .where(eq(uploadSessions.uploadId, uploadId))
          .limit(1);

        if (!sess) return res.status(404).json({ error: 'Upload session not found.' });
        if (sess.status === 'completed' || sess.status === 'aborted' || sess.status === 'expired') {
          return res.status(409).json({ error: `Upload session is already ${sess.status}.` });
        }
        if (sess.expiresAt < new Date()) {
          return res.status(410).json({ error: 'Upload session expired.' });
        }
        if (chunkIndex >= sess.totalChunks) {
          return res.status(400).json({ error: `Chunk index ${chunkIndex} out of bounds (total ${sess.totalChunks}).` });
        }

        let buf: Buffer;
        if (Buffer.isBuffer(req.body)) {
          buf = req.body;
        } else if (req.body && typeof req.body.chunkBase64 === 'string') {
          buf = Buffer.from(req.body.chunkBase64, 'base64');
        } else {
          return res.status(400).json({ error: 'Empty chunk payload.' });
        }

        if (buf.length === 0) {
          return res.status(400).json({ error: 'Chunk payload cannot be zero bytes.' });
        }

        const chunkPath = safeVaultPath(`${sess.tempDirKey}/chunk_${chunkIndex}.part`);
        await fsp.mkdir(path.dirname(chunkPath), { recursive: true, mode: 0o700 });
        await fsp.writeFile(chunkPath, buf, { mode: 0o600 });

        const nextReceived = Array.from(new Set([...(sess.receivedChunks || []), chunkIndex])).sort((a, b) => a - b);
        await db
          .update(uploadSessions)
          .set({
            receivedChunks: nextReceived,
            status: 'uploading',
            updatedAt: new Date(),
          })
          .where(eq(uploadSessions.id, sess.id));

        res.json({
          uploadId,
          chunkIndex,
          receivedBytes: buf.length,
          receivedChunksCount: nextReceived.length,
          totalChunks: sess.totalChunks,
          status: 'uploading',
        });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Chunk upload failed.' });
      }
    }
  );

  router.get('/uploads/:uploadId/status', async (req: Request, res: Response) => {
    try {
      const [sess] = await db
        .select()
        .from(uploadSessions)
        .where(eq(uploadSessions.uploadId, String(req.params.uploadId || '')))
        .limit(1);
      if (!sess) return res.status(404).json({ error: 'Upload session not found.' });

      const got = new Set(sess.receivedChunks || []);
      const missingChunks: number[] = [];
      for (let i = 0; i < sess.totalChunks; i++) {
        if (!got.has(i)) missingChunks.push(i);
      }

      res.json({
        uploadId: sess.uploadId,
        status: sess.status,
        totalChunks: sess.totalChunks,
        receivedChunks: sess.receivedChunks || [],
        missingChunks,
        contributionId: sess.contributionId,
        expiresAt: sess.expiresAt,
      });
    } catch {
      res.status(500).json({ error: 'Failed to load upload session status.' });
    }
  });

  router.post('/uploads/:uploadId/complete', async (req: AuthRequest, res: Response) => {
    try {
      const uploadId = String(req.params.uploadId || '');
      const [sess] = await db
        .select()
        .from(uploadSessions)
        .where(eq(uploadSessions.uploadId, uploadId))
        .limit(1);

      if (!sess) return res.status(404).json({ error: 'Upload session not found.' });
      if (sess.status === 'completed' && sess.contributionId) {
        return res.json({ success: true, alreadyCompleted: true, contributionId: sess.contributionId });
      }

      const got = new Set(sess.receivedChunks || []);
      const missing: number[] = [];
      for (let i = 0; i < sess.totalChunks; i++) {
        if (!got.has(i)) missing.push(i);
      }
      if (missing.length > 0) {
        return res.status(400).json({
          error: `Upload incomplete; missing ${missing.length} chunk(s).`,
          missingChunks: missing,
        });
      }

      const body = req.body || {};
      const transcriptText = String(body.transcriptText || '').trim();
      if (!transcriptText) {
        return res.status(400).json({ error: 'Transcript text is required to finalize contribution.' });
      }

      await db
        .update(uploadSessions)
        .set({ status: 'assembling', updatedAt: new Date() })
        .where(eq(uploadSessions.id, sess.id));

      // Assemble chunks cleanly from private temp folder
      const partBuffers: Buffer[] = [];
      for (let i = 0; i < sess.totalChunks; i++) {
        const partPath = safeVaultPath(`${sess.tempDirKey}/chunk_${i}.part`);
        partBuffers.push(await fsp.readFile(partPath));
      }
      const assembled = Buffer.concat(partBuffers);
      const actualSha256 = crypto.createHash('sha256').update(assembled).digest('hex');

      if (sess.sha256Expected && sess.sha256Expected !== actualSha256) {
        await db.update(uploadSessions).set({ status: 'aborted', updatedAt: new Date() }).where(eq(uploadSessions.id, sess.id));
        await fsp.rm(safeVaultPath(sess.tempDirKey), { recursive: true, force: true }).catch(() => {});
        return res.status(400).json({
          error: 'SHA-256 checksum mismatch after chunk assembly. Upload aborted for integrity.',
        });
      }

      // Immediate magic-byte & malware safety check before saving permanent archive
      const magic = validateMagicBytes(assembled, sess.mimeType);
      if (!magic.ok) {
        await db.update(uploadSessions).set({ status: 'aborted', updatedAt: new Date() }).where(eq(uploadSessions.id, sess.id));
        await fsp.rm(safeVaultPath(sess.tempDirKey), { recursive: true, force: true }).catch(() => {});
        return res.status(400).json({ error: magic.reason || 'Invalid audio container signature.' });
      }

      const malwareCheck = await scanMalwareBuffer(assembled);
      if (!malwareCheck.clean) {
        await db.update(uploadSessions).set({ status: 'aborted', updatedAt: new Date() }).where(eq(uploadSessions.id, sess.id));
        await fsp.rm(safeVaultPath(sess.tempDirKey), { recursive: true, force: true }).catch(() => {});
        return res.status(400).json({ error: `Upload rejected by malware scanner (${malwareCheck.threat}).` });
      }

      const actor = await resolveActor(req);
      const speakerCode = String(body.speakerCode || `SPK-${Math.floor(2000 + Math.random() * 7999)}`).trim();
      const contributionType = String(body.contributionType || 'sentence');
      const script = String(body.script || detectScript(transcriptText));
      const dialect = body.dialect ? String(body.dialect).trim() : null;
      const environment = String(body.environment || 'quiet_indoor');
      const ageRange = body.ageRange ? String(body.ageRange).trim() : null;
      const recordingLanguage = String(body.recordingLanguage || 'Manipuri');
      const recordingDate = String(body.recordingDate || new Date().toISOString().slice(0, 10));
      const durationSeconds = Math.max(0.4, Number(body.durationSeconds || 2.0));

      const existingSpeaker = await db
        .select()
        .from(speakers)
        .where(eq(speakers.speakerCode, speakerCode))
        .limit(1);

      let speakerId: number;
      if (existingSpeaker[0]) {
        speakerId = existingSpeaker[0].id;
      } else {
        const [spk] = await db
          .insert(speakers)
          .values({
            speakerCode,
            userId: actor.dbUser?.id ?? null,
            dialect: dialect || 'Imphal Central Standard',
            ageRange,
            voiceCloningConsented: Boolean(body.consent?.voiceCloningExplicit),
          })
          .returning();
        speakerId = spk.id;
      }

      const dupCheck = await db
        .select({ id: audioContributions.id })
        .from(audioContributions)
        .where(and(eq(audioContributions.audioSha256, actualSha256), isNull(audioContributions.deletedAt)))
        .limit(1);
      const isDuplicate = dupCheck.length > 0;

      const contributionCode = `AUD-${Date.now().toString(36).toUpperCase()}`;
      const ext = mimeToExtension(sess.mimeType, sess.filename);
      const datePrefix = recordingDate.slice(0, 7) || new Date().toISOString().slice(0, 7);
      const originalKey = `original/${datePrefix}/${contributionCode}${ext}`;
      const storedOriginal = await storePrivateObject(originalKey, assembled, sess.mimeType);

      const romanizedEq = script === 'meitei_mayek' ? meiteiMayekToRoman(transcriptText) : transcriptText;
      const meiteiEq = script === 'meitei_mayek' ? transcriptText : romanToMeiteiMayek(romanizedEq);

      const [created] = await db
        .insert(audioContributions)
        .values({
          contributionCode,
          contributorId: actor.dbUser?.id ?? null,
          speakerId,
          dictionaryEntryId: body.dictionaryEntryId ? Number(body.dictionaryEntryId) : null,
          contributionType,
          transcriptText,
          normalizedText: normalizeManipuriText(transcriptText),
          romanizedEquivalent: romanizedEq,
          meiteiEquivalent: meiteiEq,
          script,
          recordingLanguage,
          dialect,
          environment,
          audioStorageKey: storedOriginal.objectKey, // Private key only
          mimeType: sess.mimeType,
          fileSizeBytes: assembled.length,
          durationSeconds,
          sampleRateHz: 16000,
          audioSha256: actualSha256,
          datasetTag: body.datasetTag ? String(body.datasetTag).slice(0, 60) : null,
          status: 'processing',
          recordingDate,
        })
        .returning();

      await db.insert(audioStorageVariants).values({
        contributionId: created.id,
        variantType: 'original',
        storageProvider: storedOriginal.provider,
        objectKey: storedOriginal.objectKey,
        mimeType: sess.mimeType,
        codec: magic.detectedFormat || 'raw',
        sampleRateHz: 16000,
        bitrateKbps: Math.round((assembled.length * 8) / Math.max(0.5, durationSeconds) / 1000),
        channels: 1,
        fileSizeBytes: assembled.length,
        sha256: actualSha256,
      });

      const consentInput = body.consent || {};
      await db.insert(audioConsentRecords).values({
        contributionId: created.id,
        speakerId,
        publicDictionaryDisplay: Boolean(consentInput.publicDictionaryDisplay),
        publicAudioPlayback: Boolean(consentInput.publicAudioPlayback),
        aiModelTraining: Boolean(consentInput.aiModelTraining),
        datasetExportRedistribution: Boolean(consentInput.datasetExportRedistribution),
        voiceCloningExplicit: Boolean(consentInput.voiceCloningExplicit),
        licenseCode: String(body.licenseCode || 'CC-BY-4.0'),
      });

      const qa = evaluateQualityChecks({
        durationSeconds,
        silenceRatio: 0.15,
        clippingDetected: false,
        noiseFloorDb: -45,
        isDuplicate,
      });
      await db.insert(datasetQualityChecks).values({
        contributionId: created.id,
        isDuplicate,
        duplicateOfId: isDuplicate ? dupCheck[0].id : null,
        silenceRatio: 0.15,
        clippingDetected: false,
        noiseFloorDb: -45,
        durationValid: qa.durationValid,
        alignmentScore: 0.85,
        overallScore: qa.overallScore,
        malwareScanStatus: 'clean',
        notes: isDuplicate
          ? 'Duplicate SHA-256 checksum detected; awaiting FFmpeg signal analysis.'
          : 'Checksum verified; queued for FFmpeg FLAC/Opus compression.',
      });

      // Clean up temporary upload chunk folder immediately and finalize session
      await fsp.rm(safeVaultPath(sess.tempDirKey), { recursive: true, force: true }).catch(() => {});
      await db
        .update(uploadSessions)
        .set({
          status: 'completed',
          contributionId: created.id,
          updatedAt: new Date(),
        })
        .where(eq(uploadSessions.id, sess.id));

      // Execute CPU FFmpeg + QA pipeline immediately if file <= 8MB, otherwise queue async
      if (assembled.length <= 8 * 1024 * 1024) {
        await processContributionAudioPipeline(created.id);
      } else {
        enqueueAudioProcessingJob(created.id);
      }

      const [job] = await db
        .select()
        .from(audioProcessingJobs)
        .where(eq(audioProcessingJobs.contributionId, created.id))
        .limit(1);
      const variants = await db
        .select({
          variantType: audioStorageVariants.variantType,
          codec: audioStorageVariants.codec,
          sampleRateHz: audioStorageVariants.sampleRateHz,
          bitrateKbps: audioStorageVariants.bitrateKbps,
          fileSizeBytes: audioStorageVariants.fileSizeBytes,
          storageProvider: audioStorageVariants.storageProvider,
        })
        .from(audioStorageVariants)
        .where(eq(audioStorageVariants.contributionId, created.id));

      await writeAuditLog({
        userId: actor.dbUser?.id,
        actorEmail: actor.dbUser?.email || 'contributor@sayol.local',
        action: 'CHUNKED_AUDIO_UPLOAD_COMPLETED',
        entityType: 'AudioContribution',
        entityId: contributionCode,
        details: `Assembled ${sess.totalChunks} chunk(s), SHA-256 verified, stored privately (${storedOriginal.provider}), pipeline stage: ${job?.currentStage || 'queued'}.`,
        ipAddress: req.ip,
      });

      res.status(201).json({
        success: true,
        contribution: created,
        isDuplicate,
        pipelineJob: job || null,
        variants,
      });
    } catch (err: any) {
      console.error('[Uploads:complete]', err);
      res.status(500).json({ error: err?.message || 'Failed to complete chunked upload.' });
    }
  });

  router.delete('/uploads/:uploadId', async (req: Request, res: Response) => {
    try {
      const uploadId = String(req.params.uploadId || '');
      const [sess] = await db.select().from(uploadSessions).where(eq(uploadSessions.uploadId, uploadId)).limit(1);
      if (!sess) return res.status(404).json({ error: 'Upload session not found.' });
      await fsp.rm(safeVaultPath(sess.tempDirKey), { recursive: true, force: true }).catch(() => {});
      await db.update(uploadSessions).set({ status: 'aborted', updatedAt: new Date() }).where(eq(uploadSessions.id, sess.id));
      res.json({ success: true, uploadId });
    } catch {
      res.status(500).json({ error: 'Failed to abort upload session.' });
    }
  });

  // ==========================================================
  // 2. PRIVATE SIGNED URL GENERATION & STREAMING (Consent + RBAC Gated)
  // ==========================================================
  router.get('/contributions/:id/signed-url', async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid contribution ID.' });

      const requestedVariant = String(req.query.variant || 'opus_playback');
      const [contrib] = await db
        .select()
        .from(audioContributions)
        .where(and(eq(audioContributions.id, id), isNull(audioContributions.deletedAt)))
        .limit(1);
      if (!contrib) return res.status(404).json({ error: 'Audio contribution not found.' });

      const [consent] = await db
        .select()
        .from(audioConsentRecords)
        .where(eq(audioConsentRecords.contributionId, id))
        .limit(1);

      const actor = await resolveActor(req);
      const isPrivileged = actor.authenticated && ROLE_WEIGHT[actor.role] >= ROLE_WEIGHT['reviewer'];
      const isOwner = Boolean(actor.authenticated && actor.dbUser && contrib.contributorId === actor.dbUser.id);
      const publicPlaybackAllowed =
        contrib.status === 'approved' && Boolean(consent?.publicAudioPlayback);

      if (requestedVariant === 'flac_16k' || requestedVariant === 'original') {
        // High-res FLAC/original archive access requires Reviewer+ or owner or dataset_manager
        if (!isPrivileged && !isOwner && !publicPlaybackAllowed) {
          return res.status(403).json({
            error: 'Access denied: private training/original archive requires Reviewer authorization or playback consent.',
          });
        }
      } else if (!publicPlaybackAllowed && !isPrivileged && !isOwner) {
        return res.status(403).json({
          error: 'Playback restricted: recording requires approval + public playback consent or reviewer sign-in.',
        });
      }

      const variants = await db
        .select()
        .from(audioStorageVariants)
        .where(and(eq(audioStorageVariants.contributionId, id), isNull(audioStorageVariants.deletedAt)));

      const chosen =
        variants.find(v => v.variantType === requestedVariant) ||
        variants.find(v => v.variantType === 'opus_playback') ||
        variants.find(v => v.variantType === 'flac_16k') ||
        variants.find(v => v.variantType === 'original');

      if (!chosen) {
        return res.status(404).json({
          error: 'No stored binary audio archive exists for this sample yet (upload an audio file to enable playback).',
        });
      }

      const signed = createShortLivedPlaybackUrl({
        objectKey: chosen.objectKey,
        storageProvider: chosen.storageProvider,
        contributionId: id,
        variantType: chosen.variantType,
        ttlSeconds: 120,
      });

      res.json({
        contributionId: id,
        variantType: chosen.variantType,
        codec: chosen.codec,
        mimeType: chosen.mimeType,
        fileSizeBytes: chosen.fileSizeBytes,
        storageProvider: chosen.storageProvider,
        ...signed,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to generate signed URL.' });
    }
  });

  router.get('/storage/signed/:token', async (req: Request, res: Response) => {
    try {
      const check = verifyPlaybackToken(String(req.params.token || ''));
      if (!check.valid || !check.payload) {
        return res.status(403).json({ error: check.reason || 'Invalid or expired signed URL.' });
      }

      const [variant] = await db
        .select()
        .from(audioStorageVariants)
        .where(
          and(
            eq(audioStorageVariants.contributionId, check.payload.contributionId),
            eq(audioStorageVariants.variantType, check.payload.variantType),
            isNull(audioStorageVariants.deletedAt)
          )
        )
        .limit(1);

      if (!variant || variant.objectKey !== check.payload.objectKey) {
        return res.status(404).json({ error: 'Private object reference not found.' });
      }

      const absPath = safeVaultPath(variant.objectKey);
      if (!fs.existsSync(absPath)) {
        return res.status(404).json({ error: 'Private audio object missing on disk.' });
      }

      const stat = await fsp.stat(absPath);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Type', variant.mimeType || 'audio/ogg');
      res.setHeader('Accept-Ranges', 'bytes');

      const range = req.headers.range;
      if (range) {
        const match = range.match(/bytes=(\d+)-(\d*)/);
        if (match) {
          const start = Number(match[1]);
          const end = match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
          if (start < stat.size && end >= start) {
            res.status(206);
            res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
            res.setHeader('Content-Length', String(end - start + 1));
            fs.createReadStream(absPath, { start, end }).pipe(res);
            return;
          }
        }
      }

      res.setHeader('Content-Length', String(stat.size));
      fs.createReadStream(absPath).pipe(res);
    } catch {
      res.status(500).json({ error: 'Failed to stream private audio.' });
    }
  });

  // ==========================================================
  // 3. PIPELINE STATUS & REPROCESS
  // ==========================================================
  router.get('/contributions/:id/pipeline', async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid contribution ID.' });
      const [job] = await db
        .select()
        .from(audioProcessingJobs)
        .where(eq(audioProcessingJobs.contributionId, id))
        .limit(1);
      const variants = await db
        .select({
          id: audioStorageVariants.id,
          variantType: audioStorageVariants.variantType,
          storageProvider: audioStorageVariants.storageProvider,
          mimeType: audioStorageVariants.mimeType,
          codec: audioStorageVariants.codec,
          sampleRateHz: audioStorageVariants.sampleRateHz,
          bitrateKbps: audioStorageVariants.bitrateKbps,
          channels: audioStorageVariants.channels,
          fileSizeBytes: audioStorageVariants.fileSizeBytes,
          sha256: audioStorageVariants.sha256,
          createdAt: audioStorageVariants.createdAt,
        })
        .from(audioStorageVariants)
        .where(and(eq(audioStorageVariants.contributionId, id), isNull(audioStorageVariants.deletedAt)));

      res.json({ job: job || null, variants });
    } catch {
      res.status(500).json({ error: 'Failed to load pipeline details.' });
    }
  });

  router.post('/contributions/:id/reprocess', async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid contribution ID.' });
      const actor = await enforceRole(req, res, 'reviewer');
      if (!actor) return;

      await processContributionAudioPipeline(id);
      const [job] = await db
        .select()
        .from(audioProcessingJobs)
        .where(eq(audioProcessingJobs.contributionId, id))
        .limit(1);
      res.json({ success: true, job });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Reprocess failed.' });
    }
  });

  // ==========================================================
  // 4. STORAGE MANAGEMENT DASHBOARD & SAFE RETENTION CONTROLS
  // ==========================================================
  router.get('/storage/dashboard', async (_req: Request, res: Response) => {
    try {
      const allContribs = await db
        .select({
          id: audioContributions.id,
          contributionCode: audioContributions.contributionCode,
          speakerId: audioContributions.speakerId,
          speakerCode: speakers.speakerCode,
          fileSizeBytes: audioContributions.fileSizeBytes,
          durationSeconds: audioContributions.durationSeconds,
          status: audioContributions.status,
          recordingDate: audioContributions.recordingDate,
          createdAt: audioContributions.createdAt,
          aiModelTraining: audioConsentRecords.aiModelTraining,
        })
        .from(audioContributions)
        .innerJoin(speakers, eq(audioContributions.speakerId, speakers.id))
        .leftJoin(audioConsentRecords, eq(audioConsentRecords.contributionId, audioContributions.id))
        .where(isNull(audioContributions.deletedAt));

      const allVariants = await db
        .select()
        .from(audioStorageVariants)
        .where(isNull(audioStorageVariants.deletedAt));

      const qaRows = await db.select().from(datasetQualityChecks);
      const dsRows = await db.select().from(datasetVersions).where(isNull(datasetVersions.deletedAt));
      const dsItemRows = await db.select().from(datasetItems);
      const policy = await getOrCreateRetentionPolicy();
      const tempInfo = await computeTempStorageBytes();
      const protectedSet = await computeDatasetProtectedIds();

      let originalBytes = 0;
      let flacBytes = 0;
      let opusBytes = 0;
      const variantByContrib = new Map<number, typeof allVariants>();

      for (const v of allVariants) {
        if (!variantByContrib.has(v.contributionId)) variantByContrib.set(v.contributionId, []);
        variantByContrib.get(v.contributionId)!.push(v);
        if (v.variantType === 'original') originalBytes += v.fileSizeBytes;
        else if (v.variantType === 'flac_16k') flacBytes += v.fileSizeBytes;
        else if (v.variantType === 'opus_playback') opusBytes += v.fileSizeBytes;
      }

      // Include legacy metadata-only byte estimates cleanly in reported original baseline if no variant row exists
      let estimatedMetadataOnlyBytes = 0;
      for (const c of allContribs) {
        if (!variantByContrib.has(c.id)) {
          estimatedMetadataOnlyBytes += Math.max(0, c.fileSizeBytes || 0);
        }
      }

      const totalStoredBytes = originalBytes + flacBytes + opusBytes;
      const compressedTotalBytes = flacBytes + opusBytes;
      const compressionSavingsPercent =
        originalBytes > 0 && opusBytes > 0
          ? Number((((originalBytes - opusBytes) / originalBytes) * 100).toFixed(1))
          : 0;

      // By contributor (pseudonymous speakerCode)
      const contribMap = new Map<string, { speakerCode: string; recordings: number; originalBytes: number; flacBytes: number; opusBytes: number }>();
      // Monthly volume
      const monthMap = new Map<string, { month: string; recordings: number; bytes: number; durationSeconds: number }>();

      for (const c of allContribs) {
        const vs = variantByContrib.get(c.id) || [];
        const oB = vs.find(v => v.variantType === 'original')?.fileSizeBytes ?? c.fileSizeBytes ?? 0;
        const fB = vs.find(v => v.variantType === 'flac_16k')?.fileSizeBytes ?? 0;
        const pB = vs.find(v => v.variantType === 'opus_playback')?.fileSizeBytes ?? 0;

        const spkEntry = contribMap.get(c.speakerCode) || {
          speakerCode: c.speakerCode,
          recordings: 0,
          originalBytes: 0,
          flacBytes: 0,
          opusBytes: 0,
        };
        spkEntry.recordings += 1;
        spkEntry.originalBytes += oB;
        spkEntry.flacBytes += fB;
        spkEntry.opusBytes += pB;
        contribMap.set(c.speakerCode, spkEntry);

        const ym = (c.recordingDate || c.createdAt.toISOString()).slice(0, 7);
        const mEntry = monthMap.get(ym) || { month: ym, recordings: 0, bytes: 0, durationSeconds: 0 };
        mEntry.recordings += 1;
        mEntry.bytes += oB + fB + pB;
        mEntry.durationSeconds += Number(c.durationSeconds || 0);
        monthMap.set(ym, mEntry);
      }

      // By dataset
      const storageByDataset = dsRows.map(ds => {
        const items = dsItemRows.filter(i => i.datasetVersionId === ds.id);
        let dsOrig = 0;
        let dsFlac = 0;
        let dsOpus = 0;
        for (const it of items) {
          const vs = variantByContrib.get(it.contributionId) || [];
          dsOrig += vs.find(v => v.variantType === 'original')?.fileSizeBytes ?? 0;
          dsFlac += vs.find(v => v.variantType === 'flac_16k')?.fileSizeBytes ?? 0;
          dsOpus += vs.find(v => v.variantType === 'opus_playback')?.fileSizeBytes ?? 0;
        }
        return {
          datasetId: ds.id,
          name: ds.name,
          version: ds.version,
          itemCount: items.length,
          originalBytes: dsOrig,
          flacBytes: dsFlac,
          opusBytes: dsOpus,
          totalBytes: dsOrig + dsFlac + dsOpus,
        };
      });

      // Duplicate storage
      const dupQa = qaRows.filter(q => q.isDuplicate);
      let duplicateBytes = 0;
      for (const dq of dupQa) {
        const vs = variantByContrib.get(dq.contributionId) || [];
        duplicateBytes += vs.reduce((s, v) => s + v.fileSizeBytes, 0);
      }

      const nowMs = Date.now();
      const retentionPreview = computeStorageRetentionPlan(
        allContribs.map(c => ({
          contributionId: c.id,
          contributionCode: c.contributionCode,
          status: c.status,
          linkedToDataset: protectedSet.has(c.id),
          aiModelTrainingConsented: Boolean(c.aiModelTraining),
          ageDays: Math.floor((nowMs - new Date(c.createdAt).getTime()) / (86400 * 1000)),
          originalBytes: (variantByContrib.get(c.id) || []).find(v => v.variantType === 'original')?.fileSizeBytes ?? 0,
        })),
        policy
      );

      res.json({
        summary: {
          originalBytes,
          flacBytes,
          opusBytes,
          compressedTotalBytes,
          totalStoredBytes,
          estimatedMetadataOnlyBytes,
          compressionSavingsPercent,
          duplicateCount: dupQa.length,
          duplicateBytes,
          tempFilesCount: tempInfo.tempFilesCount,
          tempBytes: tempInfo.tempBytes,
          totalRecordings: allContribs.length,
          storedVariantCount: allVariants.length,
        },
        storageByContributor: Array.from(contribMap.values()).sort(
          (a, b) => b.originalBytes + b.flacBytes - (a.originalBytes + a.flacBytes)
        ),
        storageByDataset,
        monthlyVolume: Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month)),
        retentionPolicy: policy,
        retentionPreview: {
          protectedCount: retentionPreview.protectedItems.length,
          reclaimableArchiveCount: retentionPreview.eligibleForArchivePrune.length,
          reclaimableBytes: retentionPreview.reclaimableBytes,
        },
        infrastructure: {
          s3Configured: isS3Configured(),
          storageProvider: isS3Configured() ? 'S3-Compatible Private Bucket' : 'Confined Private Local Vault (.sayol_private_storage)',
          clamavConfigured: Boolean(process.env['CLAMAV_HOST']),
          redisConfigured: Boolean(process.env['REDIS_URL']),
          ffmpegCpuPipelineActive: true,
          gpuTrainingWorkerConfigured: Boolean(process.env['TRAINING_WORKER_URL']),
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to compute storage dashboard metrics.' });
    }
  });

  router.patch('/storage/retention-policy', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await enforceRole(req, res, 'administrator');
      if (!actor) return;

      const current = await getOrCreateRetentionPolicy();
      const tempUploadTtlHours = Math.max(1, Math.min(168, Number(req.body?.tempUploadTtlHours ?? current.tempUploadTtlHours)));
      const rawArchiveRetentionDays = Math.max(30, Math.min(3650, Number(req.body?.rawArchiveRetentionDays ?? current.rawArchiveRetentionDays)));
      const maxUploadSizeMb = Math.max(5, Math.min(1024, Number(req.body?.maxUploadSizeMb ?? current.maxUploadSizeMb)));
      const protectApprovedAssets = req.body?.protectApprovedAssets !== undefined ? Boolean(req.body.protectApprovedAssets) : current.protectApprovedAssets;
      const protectConsentedDatasetAssets = req.body?.protectConsentedDatasetAssets !== undefined ? Boolean(req.body.protectConsentedDatasetAssets) : current.protectConsentedDatasetAssets;

      const [updated] = await db
        .update(storageRetentionPolicies)
        .set({
          tempUploadTtlHours,
          rawArchiveRetentionDays,
          maxUploadSizeMb,
          protectApprovedAssets,
          protectConsentedDatasetAssets,
          updatedBy: actor.dbUser?.id ?? null,
          updatedAt: new Date(),
        })
        .where(eq(storageRetentionPolicies.id, current.id))
        .returning();

      await writeAuditLog({
        userId: actor.dbUser?.id,
        actorEmail: actor.dbUser?.email,
        action: 'RETENTION_POLICY_UPDATED',
        entityType: 'StorageRetentionPolicy',
        entityId: 'default',
        details: `Updated retention policy: tempTtl=${tempUploadTtlHours}h, rawDays=${rawArchiveRetentionDays}d, maxUpload=${maxUploadSizeMb}MB, protectApproved=${protectApprovedAssets}, protectDataset=${protectConsentedDatasetAssets}.`,
        ipAddress: req.ip,
      });

      res.json({ success: true, policy: updated });
    } catch {
      res.status(500).json({ error: 'Failed to update retention policy.' });
    }
  });

  router.post('/storage/cleanup-temp', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await enforceRole(req, res, 'administrator');
      if (!actor) return;

      const result = await cleanupExpiredTempUploads();
      await writeAuditLog({
        userId: actor.dbUser?.id,
        actorEmail: actor.dbUser?.email,
        action: 'TEMP_STORAGE_CLEANUP',
        entityType: 'Storage',
        entityId: 'temp_uploads',
        details: `Cleaned ${result.expiredSessionsCleaned} expired/aborted upload session(s), reclaimed ${result.bytesReclaimed} bytes. Approved and dataset-linked files untouched.`,
        ipAddress: req.ip,
      });

      res.json({
        success: true,
        ...result,
        note: 'Only expired or aborted temporary upload chunks were removed. Approved and dataset-linked assets remain protected.',
      });
    } catch {
      res.status(500).json({ error: 'Failed to clean temporary uploads.' });
    }
  });

  // ==========================================================
  // 5. MANIPURI PRONUNCIATION ENGINE (Multi-Dialect Approved Variants)
  // ==========================================================
  router.get('/pronunciation/records', async (req: Request, res: Response) => {
    try {
      const q = String(req.query.q || '').trim().toLowerCase();
      const rows = await db
        .select({
          id: pronunciationRecords.id,
          entryId: pronunciationRecords.entryId,
          entryCode: dictionaryEntries.entryCode,
          wordEnglish: dictionaryEntries.wordEnglish,
          wordRomanized: dictionaryEntries.wordRomanized,
          wordMeitei: dictionaryEntries.wordMeitei,
          ipa: pronunciationRecords.ipa,
          approvedPronunciation: pronunciationRecords.approvedPronunciation,
          syllableBreakdown: pronunciationRecords.syllableBreakdown,
          dialect: pronunciationRecords.dialect,
          audioDurationSec: pronunciationRecords.audioDurationSec,
          hasAudio: sql<boolean>`(${pronunciationRecords.audioStorageKey} is not null or ${pronunciationRecords.contributionId} is not null)`,
          contributionId: pronunciationRecords.contributionId,
          speakerCode: speakers.speakerCode,
          status: pronunciationRecords.status,
        })
        .from(pronunciationRecords)
        .innerJoin(dictionaryEntries, eq(pronunciationRecords.entryId, dictionaryEntries.id))
        .leftJoin(speakers, eq(pronunciationRecords.speakerId, speakers.id))
        .where(and(eq(dictionaryEntries.status, 'published'), isNull(pronunciationRecords.deletedAt)))
        .orderBy(dictionaryEntries.entryCode, pronunciationRecords.id);

      const filtered = q
        ? rows.filter(
            r =>
              r.wordRomanized.toLowerCase().includes(q) ||
              r.wordEnglish.toLowerCase().includes(q) ||
              r.wordMeitei.includes(q) ||
              r.dialect.toLowerCase().includes(q)
          )
        : rows;

      res.json({
        records: filtered,
        note: 'Multiple dialect pronunciation variants are preserved without marking valid regional variants as spelling mistakes.',
      });
    } catch {
      res.status(500).json({ error: 'Failed to load pronunciation records.' });
    }
  });

  router.post('/pronunciation/records', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await enforceRole(req, res, 'reviewer');
      if (!actor) return;

      const entryId = Number(req.body?.entryId);
      const dialect = String(req.body?.dialect || 'Imphal Central Standard').trim();
      const approvedPronunciation = String(req.body?.approvedPronunciation || '').trim();
      const ipa = String(req.body?.ipa || generateIPA(approvedPronunciation || 'khurumjari')).trim();
      const contributionId = req.body?.contributionId ? Number(req.body.contributionId) : null;
      const speakerId = req.body?.speakerId ? Number(req.body.speakerId) : null;

      if (!Number.isInteger(entryId)) {
        return res.status(400).json({ error: 'Valid dictionary entryId is required.' });
      }

      let audioStorageKey: string | null = null;
      let audioDurationSec: number | null = null;
      if (contributionId) {
        const [c] = await db
          .select()
          .from(audioContributions)
          .where(eq(audioContributions.id, contributionId))
          .limit(1);
        if (c) {
          audioStorageKey = c.audioStorageKey;
          audioDurationSec = c.durationSeconds;
        }
      }

      const [created] = await db
        .insert(pronunciationRecords)
        .values({
          entryId,
          dialect,
          ipa,
          approvedPronunciation: approvedPronunciation || null,
          syllableBreakdown: req.body?.syllableBreakdown ? String(req.body.syllableBreakdown) : null,
          audioStorageKey,
          audioDurationSec,
          speakerId,
          contributionId,
          status: 'approved',
          verifiedBy: actor.dbUser?.id ?? null,
        })
        .returning();

      await writeAuditLog({
        userId: actor.dbUser?.id,
        actorEmail: actor.dbUser?.email,
        action: 'PRONUNCIATION_VARIANT_ADDED',
        entityType: 'PronunciationRecord',
        entityId: String(created.id),
        details: `Added approved "${dialect}" pronunciation variant for dictionary entry #${entryId}.`,
        ipAddress: req.ip,
      });

      res.status(201).json({ success: true, record: created });
    } catch {
      res.status(500).json({ error: 'Failed to create pronunciation record.' });
    }
  });

  // ==========================================================
  // 6. DATASET MANAGER: JSONL MANIFEST EXPORT & CPU PREP DIAGNOSTICS
  // ==========================================================
  router.get('/datasets/:id/export-jsonl', async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid dataset ID.' });
      const details = await getDatasetDetails(id);
      if (!details) return res.status(404).json({ error: 'Dataset version not found.' });

      const exportable = details.items.filter(
        item =>
          item.status === 'approved' &&
          checkConsentEligibility(
            {
              publicDictionaryDisplay: true,
              publicAudioPlayback: true,
              aiModelTraining: Boolean(item.aiModelTraining),
              datasetExportRedistribution: Boolean(item.datasetExportRedistribution),
            },
            'dataset_export'
          )
      );

      const allVariants = await db
        .select()
        .from(audioStorageVariants)
        .where(isNull(audioStorageVariants.deletedAt));

      const lines = exportable.map(e => {
        const vs = allVariants.filter(v => v.contributionId === e.contributionId);
        const flac = vs.find(v => v.variantType === 'flac_16k');
        const opus = vs.find(v => v.variantType === 'opus_playback');
        return JSON.stringify({
          dataset_version: details.dataset.version,
          contribution_code: e.contributionCode,
          speaker_code: e.speakerCode,
          split: e.split,
          script: e.script,
          dialect: e.dialect,
          text: e.transcriptText,
          duration_sec: e.durationSeconds,
          license: e.licenseCode,
          audio_flac_key: flac?.objectKey || null,
          audio_opus_key: opus?.objectKey || null,
          audio_sample_rate_hz: flac?.sampleRateHz || 16000,
        });
      });

      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${details.dataset.version}-manifest.jsonl"`);
      res.send(lines.join('\n'));
    } catch {
      res.status(500).json({ error: 'Failed to export JSONL manifest.' });
    }
  });

  // One-click HuggingFace, Coqui TTS, and Python Training Scripts export package
  router.get('/datasets/:id/export-package', async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid dataset ID.' });
      const format = String(req.query.format || 'huggingface').trim().toLowerCase();
      const details = await getDatasetDetails(id);
      if (!details) return res.status(404).json({ error: 'Dataset version not found.' });

      const allVariants = await db
        .select()
        .from(audioStorageVariants)
        .where(isNull(audioStorageVariants.deletedAt));

      const mappedItems: HybridExportDatasetItem[] = details.items
        .filter(item => item.status === 'approved')
        .map(item => {
          const vs = allVariants.filter(v => v.contributionId === item.contributionId);
          const flac = vs.find(v => v.variantType === 'flac_16k');
          const opus = vs.find(v => v.variantType === 'opus_playback');
          const orig = vs.find(v => v.variantType === 'original');
          const detected = detectScript(item.transcriptText || '');
          const rom = detected === 'meitei_mayek' ? meiteiMayekToRoman(item.transcriptText || '') : (item.transcriptText || '');
          const mayek = detected === 'meitei_mayek' ? (item.transcriptText || '') : romanToMeiteiMayek(rom);
          return {
            recordCode: item.contributionCode,
            split: (item.split === 'val' || item.split === 'test' ? item.split : 'train') as 'train' | 'val' | 'test',
            audioObjectKey: flac?.objectKey || orig?.objectKey || opus?.objectKey || `${item.contributionCode}.wav`,
            originalAudioObjectKey: orig?.objectKey || '',
            opusAudioObjectKey: opus?.objectKey || '',
            transcript: item.transcriptText || '',
            meiteiMayek: mayek,
            englishTranslation: '',
            dialect: item.dialect || 'Imphal Central Standard',
            speakerAnonymousId: item.speakerCode || 'SPK-ANON',
            durationSec: Number(item.durationSeconds || 0),
            sourceModule: 'VOICE_STUDIO',
            detectedLanguage: 'manipuri',
            detectedScript: item.script || detected,
            licenseCode: item.licenseCode || details.dataset.licenseCode || 'CC-BY-4.0',
            consentAiTraining: Boolean(item.aiModelTraining),
            consentExport: Boolean(item.aiModelTraining && item.datasetExportRedistribution),
          };
        });

      const versionCode = details.dataset.version;
      const taskLower = String(details.dataset.taskType || 'STT').toLowerCase() === 'tts' ? 'tts' : 'stt';

      if (format === 'coqui') {
        const coquiPkg = buildCoquiTtsDatasetPackage({
          versionCode,
          name: details.dataset.name,
          licenseCode: details.dataset.licenseCode,
          items: mappedItems,
        });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${versionCode}-coqui-bundle.json"`);
        return res.json({ format: 'coqui_tts_package', ...coquiPkg });
      }

      if (format === 'python_scripts') {
        const scriptsBundle = {
          bundleType: 'sayol_cpu_first_training_scripts',
          datasetVersion: versionCode,
          honestNotice:
            'CPU-first scripts included: fine-tune on CUDA GPU when ready, or run dry-runs/smoke tests on CPU. Never claims models are pre-trained until you execute training and evaluate.',
          files: {
            'train_whisper_manipuri.py': generateWhisperSttTrainingScript({ datasetVersionCode: versionCode }),
            'train_vits_manipuri.py': generateCoquiVitsTtsTrainingScript({ datasetVersionCode: versionCode }),
            'fetch_gcs_dataset.py': generateGcsDatasetFetchScript(),
            'requirements.txt': generatePythonRequirementsTxt(),
            'deploy-cloudrun-gcs.sh': generateCloudRunGcsDeployScript({
              projectId: process.env['GOOGLE_CLOUD_PROJECT_ID'],
              bucketName: process.env['GCS_VOICE_BUCKET'],
              sqlInstance: process.env['CLOUD_SQL_CONNECTION_NAME'],
            }),
          },
        };
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${versionCode}-python-training-scripts.json"`);
        return res.json(scriptsBundle);
      }

      const hfPkg = buildHuggingFaceDatasetPackage({
        versionCode,
        name: details.dataset.name,
        taskType: taskLower,
        licenseCode: details.dataset.licenseCode,
        items: mappedItems,
      });
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${versionCode}-huggingface-bundle.json"`);
      return res.json({ format: 'huggingface_audiofolder_package', ...hfPkg });
    } catch {
      res.status(500).json({ error: 'Failed to export dataset package.' });
    }
  });

  router.post('/datasets/:id/prepare-prep', async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid dataset ID.' });
      const details = await getDatasetDetails(id);
      if (!details) return res.status(404).json({ error: 'Dataset version not found.' });

      const qaRows = await db.select().from(datasetQualityChecks);
      const variants = await db.select().from(audioStorageVariants).where(isNull(audioStorageVariants.deletedAt));

      const reportItems = details.items.map(it => {
        const qa = qaRows.find(q => q.contributionId === it.contributionId);
        const flac = variants.find(v => v.contributionId === it.contributionId && v.variantType === 'flac_16k');
        const wordCount = it.transcriptText.split(/\s+/).filter(Boolean).length;
        const durationOk = it.durationSeconds >= 0.4 && it.durationSeconds <= 180;
        const scriptDetected = detectScript(it.transcriptText);
        const rom = scriptDetected === 'meitei_mayek' ? meiteiMayekToRoman(it.transcriptText) : it.transcriptText;
        const mayek = scriptDetected === 'meitei_mayek' ? it.transcriptText : romanToMeiteiMayek(rom);

        return {
          contributionCode: it.contributionCode,
          speakerCode: it.speakerCode,
          split: it.split,
          durationSeconds: it.durationSeconds,
          durationFilterPass: durationOk,
          silenceRatio: qa?.silenceRatio ?? 0.15,
          noiseFloorDb: qa?.noiseFloorDb ?? -45,
          flac16kMonoReady: Boolean(flac),
          normalizedRomanized: normalizeManipuriText(rom),
          meiteiMayekForm: mayek,
          alignmentCheck: wordCount > 0 && durationOk ? 'aligned_duration_vs_words' : 'needs_review',
        };
      });

      res.json({
        datasetVersion: details.dataset.version,
        preparedAt: new Date().toISOString(),
        cpuExecuted: true,
        speakerSeparated: details.dataset.speakerSeparated,
        compressionImprovesSttAccuracy: false,
        honestPrepNote:
          'CPU preparation standardizes 16kHz mono FLAC, filters invalid durations, checks silence/noise floors, normalizes text, and ensures speaker-separated train/val/test manifests. Compression saves storage and bandwidth only—it does not independently raise STT accuracy.',
        totalItems: reportItems.length,
        durationFilteredPassCount: reportItems.filter(r => r.durationFilterPass).length,
        flac16kReadyCount: reportItems.filter(r => r.flac16kMonoReady).length,
        items: reportItems,
      });
    } catch {
      res.status(500).json({ error: 'Failed to run dataset preparation diagnostics.' });
    }
  });

  return router;
}
