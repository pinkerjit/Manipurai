/**
 * SAYOL AI – Centralized Voice & Speech Compression REST API Router (/api/v1/audio/* & /api/v1/admin/audio/*)
 *
 * Implements:
 * - POST /api/v1/audio/upload (multipart/base64 or GCS resumable init + auth & consent validation)
 * - POST /api/v1/audio/compress (idempotent Opus compression)
 * - GET  /api/v1/audio/:id (owner/consent/admin gated short-lived signed playback URL + metadata)
 * - GET  /api/v1/audio/:id/stream (HMAC-SHA256 token-verified stream fallback when GCS signed URL unavailable)
 * - GET  /api/v1/audio/:id/status (processing job status, retries & validation state)
 * - GET  /api/v1/audio/:id/metadata (full sizes, savings, ratio, codec, bitrate, quality report)
 * - POST /api/v1/audio/:id/reprocess (recompress strictly from original archive)
 * - POST /api/v1/audio/:id/consent (explicit consent update / future training withdrawal)
 * - DELETE /api/v1/audio/:id (coordinated DB + object storage delete + audit log)
 * - GET  /api/v1/admin/audio/compression-stats (RBAC protected compression analytics, GCS costs & licenses)
 * - GET  /api/v1/admin/audio/processing-jobs (RBAC protected job queue & asset metadata inspection)
 * - POST /api/v1/admin/audio/jobs/:jobId/retry (RBAC protected bounded retry)
 * - PATCH /api/v1/admin/audio/profiles/:profileKey (RBAC protected bitrate/sample rate/channel tuning)
 * - PATCH /api/v1/admin/audio/config (RBAC protected compression toggle, default profile & neural flags)
 * - POST /api/v1/admin/audio/lifecycle/apply (apply GCS temp/archive lifecycle rules when configured)
 */

import crypto from 'crypto';
import express, { type Response } from 'express';
import fsp from 'fs/promises';
import path from 'path';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  dictionaryEntries,
  storageRetentionPolicies,
  voiceAudioAssets,
  voiceAudioProcessingJobs,
  voiceAudioQualityReports,
  voiceAuditLogs,
  voiceCollectionRecords,
  voiceConsentRecords,
  voiceDuplicateResults,
  voiceSpeakerProfiles,
  voiceTrainingEligibility,
  voiceTranscripts,
} from '../db/schema.ts';
import { getOrCreateDbUser } from '../db/studioQueries.ts';
import { optionalAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  PRIVATE_VAULT_ROOT,
  TEMP_CHUNKS_SUBDIR,
  getSigningSecret,
  scanMalwareBuffer,
} from './audioPipelineService.ts';
import {
  createGcsResumableUploadSession,
  createUnifiedSignedPlaybackUrl,
  ensureGcsBucketLifecycleRules,
  isGcsConfigured,
  readUnifiedAudioObjectToTemp,
} from './gcsStorageProvider.ts';
import { requireUnifiedAdmin } from './unifiedAdminRouter.ts';
import { MAX_AUDIO_SIZE_BYTES, validateMagicBytes, verifySignedToken } from './voiceAdapters.ts';
import { buildUniformStorageObjectKey, calculateActualCompressionMetrics } from './voiceCompressionCore.ts';
import {
  deleteVoiceAssetCoordinated,
  detectCodecCapabilities,
  executeCentralVoiceCompression,
  getAdminCompressionAnalytics,
  listCompressionProfiles,
  reprocessVoiceAssetFromOriginal,
  retryCompressionProcessingJob,
  updateCompressionProfileByAdmin,
  updateGlobalCompressionFlags,
} from './voiceCompressionService.ts';
import {
  classifyManipuriSpeech,
  computeUniqueRewardRef,
  deriveAnonymousSpeakerId,
  detectSensitiveVoiceContent,
  evaluateVoiceEligibility,
  normalizeAudioFormat,
} from './voiceDataEngineCore.ts';
import { romanToMeiteiMayek } from '../utils/linguistics.ts';

function getSafeSessionKey(req: AuthRequest, bodyVal?: unknown): string | null {
  const raw = String(req.headers['x-sayol-session-key'] || bodyVal || '').trim();
  if (!raw) return null;
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || null;
}

async function resolveActor(req: AuthRequest) {
  if (!req.user?.uid) return null;
  return getOrCreateDbUser(
    req.user.uid,
    req.user.email || `${req.user.uid}@sayol.local`,
    req.user.name
  );
}

async function authorizeAssetAccess(
  req: AuthRequest,
  res: Response,
  assetId: string,
  options: { allowPublicIfConsented?: boolean } = {}
) {
  const [asset] = await db
    .select()
    .from(voiceAudioAssets)
    .where(eq(voiceAudioAssets.id, assetId))
    .limit(1);
  if (!asset) {
    res.status(404).json({ error: 'Audio asset not found.' });
    return null;
  }

  const [rec] = await db
    .select()
    .from(voiceCollectionRecords)
    .where(eq(voiceCollectionRecords.id, asset.recordId))
    .limit(1);
  if (!rec || rec.status === 'deleted') {
    res.status(404).json({ error: 'Audio record not found or deleted.' });
    return null;
  }

  const [consent] = await db
    .select()
    .from(voiceConsentRecords)
    .where(and(eq(voiceConsentRecords.recordId, rec.id), eq(voiceConsentRecords.isActive, true)))
    .limit(1);

  const dbUser = await resolveActor(req);
  const sessionKey = getSafeSessionKey(req);
  const isOwner = Boolean(
    (dbUser && (rec.userId === dbUser.id || asset.userId === dbUser.id)) ||
      (sessionKey && rec.sessionKey === sessionKey)
  );

  if (isOwner) {
    return { asset, rec, consent, dbUser, role: 'owner' as const };
  }

  if (options.allowPublicIfConsented && consent?.publicSharing && rec.status === 'approved' && !rec.sensitiveContentFlag) {
    return { asset, rec, consent, dbUser, role: 'public_listener' as const };
  }

  const admin = await requireUnifiedAdmin(req, res, 'reviewer');
  if (!admin) return null;
  return { asset, rec, consent, dbUser: admin.dbUser, role: admin.role };
}

export function createVoiceCompressionRouter(): express.Router {
  const router = express.Router();

  // Warm up codec detection & profile seeding cleanly
  detectCodecCapabilities().catch(() => {});

  // Public read-only capability summary (no secrets or internal creds)
  router.get('/v1/audio/capabilities', async (_req, res: Response) => {
    try {
      const [caps, profiles] = await Promise.all([
        detectCodecCapabilities(),
        listCompressionProfiles(),
      ]);
      return res.json({
        codec: 'opus',
        ffmpegAvailable: caps.ffmpegAvailable,
        libopusAvailable: caps.libopusEncoderAvailable,
        supportedFormats: caps.supportedFormats,
        profiles: profiles
          .filter((p) => p.isActive)
          .map((p) => ({
            profileKey: p.profileKey,
            label: p.label,
            description: p.description,
            bitrateKbps: p.bitrateKbps,
            sampleRateHz: p.sampleRateHz,
            channels: p.channels,
            isDefault: p.isDefault,
          })),
        compressionEnabled: profiles[0]?.compressionEnabled ?? true,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to read audio capabilities.' });
    }
  });

  // 1. Direct upload + authentication/session + consent validation + Opus compression
  router.post('/v1/audio/upload', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const dbUser = await resolveActor(req);
      const body = req.body || {};
      const sessionKey = getSafeSessionKey(req, body.sessionKey);

      if (!dbUser && !sessionKey) {
        return res.status(401).json({ error: 'Authentication or valid session key is required to upload voice audio.' });
      }

      // Support GCS resumable upload initialization if requested
      if (body.mode === 'resumable_init') {
        if (!isGcsConfigured()) {
          return res.status(400).json({
            error: 'GCS_VOICE_BUCKET is not configured; use direct upload or /api/uploads/init chunked upload.',
            gcsConfigured: false,
          });
        }
        const recordCode = `VREC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const ext = normalizeAudioFormat(String(body.mimeType || 'audio/wav'), String(body.filename || '')) || 'wav';
        const key = buildUniformStorageObjectKey({
          tier: 'original',
          monthKey: new Date().toISOString().slice(0, 7),
          recordCode,
          extension: ext,
        });
        const session = await createGcsResumableUploadSession({
          objectKey: key,
          contentType: String(body.mimeType || 'audio/wav'),
        });
        return res.status(201).json({ success: true, recordCode, ...session });
      }

      const rawBase64 = String(body.audioBase64 || '').trim();
      if (!rawBase64) {
        return res.status(400).json({ error: 'audioBase64 payload is required.' });
      }

      const cleanB64 = rawBase64.includes(',') ? rawBase64.split(',')[1] : rawBase64;
      const audioBuffer = Buffer.from(cleanB64, 'base64');
      if (audioBuffer.length === 0) {
        return res.status(400).json({ error: 'Uploaded audio cannot be empty.' });
      }
      if (audioBuffer.length > MAX_AUDIO_SIZE_BYTES) {
        return res.status(413).json({ error: 'Audio upload exceeds maximum 25 MB limit.' });
      }

      const mimeTypeInput = String(body.mimeType || 'audio/wav').split(';')[0].trim().toLowerCase();
      const filename = String(body.filename || 'recording.wav').trim();
      const magic = validateMagicBytes(audioBuffer, mimeTypeInput);
      if (!magic.ok) {
        return res.status(400).json({ error: magic.reason || 'Unsupported or invalid audio container.' });
      }

      const scan = await scanMalwareBuffer(audioBuffer);
      if (!scan.clean) {
        return res.status(400).json({ error: `Upload blocked by safety scanner (${scan.threat || 'flagged'}).` });
      }

      const originalFormat =
        normalizeAudioFormat(`audio/${magic.detectedFormat || ''}`, filename) ||
        normalizeAudioFormat(mimeTypeInput, filename) ||
        'wav';

      const sourceModuleRaw = String(body.sourceModule || 'COMMUNITY_CONTRIBUTION').trim().toUpperCase();
      const allowedSources = ['DICTIONARY_VOICE', 'VOICE_ASSISTANT', 'PRONUNCIATION_COACH', 'MY_VOCABULARY', 'COMMUNITY_CONTRIBUTION'];
      const sourceModule = allowedSources.includes(sourceModuleRaw) ? sourceModuleRaw : 'COMMUNITY_CONTRIBUTION';

      const consentIn = body.consent || {};
      const serviceProcessing = consentIn.serviceProcessing !== false;
      if (!serviceProcessing) {
        return res.status(400).json({ error: 'Service processing consent is required to store audio.' });
      }
      const aiTraining = Boolean(consentIn.aiTraining);
      const publicSharing = Boolean(consentIn.publicSharing);
      const personalLearning = Boolean(consentIn.personalLearning);
      const datasetExport = Boolean(consentIn.datasetExport) && aiTraining;

      const transcriptText = String(body.transcript || '').trim().slice(0, 1200);
      const meiteiMayekInput = String(body.meiteiMayek || '').trim().slice(0, 1200);
      const englishTranslation = String(body.englishTranslation || '').trim().slice(0, 1200);
      const dialect = String(body.dialect || 'Imphal Central Standard').trim().slice(0, 80);

      const sensitiveCheck = detectSensitiveVoiceContent(`${transcriptText} ${englishTranslation}`);
      const sha256 = crypto.createHash('sha256').update(audioBuffer).digest('hex');

      const [existingDup] = await db
        .select({ recordId: voiceAudioAssets.recordId })
        .from(voiceAudioAssets)
        .where(eq(voiceAudioAssets.sha256Checksum, sha256))
        .limit(1);
      const isExactDuplicate = Boolean(existingDup);

      const anonId = deriveAnonymousSpeakerId(dbUser ? `user_${dbUser.id}` : `session_${sessionKey}`);
      let [speaker] = await db
        .select()
        .from(voiceSpeakerProfiles)
        .where(eq(voiceSpeakerProfiles.anonymousSpeakerId, anonId))
        .limit(1);
      if (!speaker) {
        [speaker] = await db
          .insert(voiceSpeakerProfiles)
          .values({
            anonymousSpeakerId: anonId,
            userId: dbUser?.id || null,
            dialectLabel: dialect,
            regionLabel: 'Manipur',
          })
          .onConflictDoNothing()
          .returning();
      }

      const cls = classifyManipuriSpeech(transcriptText, {
        isConversationalSource: sourceModule === 'VOICE_ASSISTANT',
        meiteiMayekText: meiteiMayekInput,
      });
      const recordCode = `VREC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const rewardInfo = computeUniqueRewardRef(sourceModule as any, sha256);

      const status = sensitiveCheck.flagged
        ? 'excluded_from_training'
        : aiTraining || publicSharing
        ? 'pending_review'
        : 'private_only';
      const privacyScope = sensitiveCheck.flagged
        ? 'private'
        : aiTraining
        ? 'dataset_review'
        : publicSharing
        ? 'public_dictionary'
        : 'private';

      let dictionaryEntryId: number | null = null;
      const dictionaryEntryCode = String(body.dictionaryEntryCode || '').trim() || null;
      if (dictionaryEntryCode) {
        const [de] = await db
          .select({ id: dictionaryEntries.id })
          .from(dictionaryEntries)
          .where(eq(dictionaryEntries.entryCode, dictionaryEntryCode))
          .limit(1);
        dictionaryEntryId = de?.id || null;
      }

      const [record] = await db
        .insert(voiceCollectionRecords)
        .values({
          recordCode,
          sourceModule,
          userId: dbUser?.id || null,
          sessionKey,
          speakerProfileId: speaker?.id || null,
          dictionaryEntryId,
          dictionaryEntryCode,
          detectedLanguage: cls.detectedLanguage,
          detectedScript: cls.detectedScript,
          contentLevel: cls.contentLevel,
          dialect,
          sensitiveContentFlag: sensitiveCheck.flagged,
          privacyScope,
          status,
          rewardReferenceKey: isExactDuplicate
            ? `${rewardInfo.rewardReferenceKey}-DUP-${recordCode.slice(-6)}`
            : rewardInfo.rewardReferenceKey,
          rewardEligible: rewardInfo.rewardEligible && !isExactDuplicate && !sensitiveCheck.flagged && (aiTraining || publicSharing),
          recordedDate: new Date().toISOString().slice(0, 10),
        })
        .returning();

      // Run centralized Opus compression pipeline
      const comp = await executeCentralVoiceCompression({
        recordId: record.id,
        recordCode: record.recordCode,
        inputBuffer: audioBuffer,
        originalFormat,
        mimeType: mimeTypeInput,
        profileKey: body.compressionProfile ? String(body.compressionProfile) : undefined,
        userId: dbUser?.id || null,
        sourceModule,
        sourceRecordId: record.recordCode,
        generateTrainingFlac: aiTraining && !sensitiveCheck.flagged,
        declaredDurationSec: Number(body.durationSec || 0),
        actorEmail: dbUser?.email || sessionKey || undefined,
      });

      await db.insert(voiceConsentRecords).values({
        recordId: record.id,
        audioAssetId: comp.assetId,
        userId: dbUser?.id || null,
        serviceProcessing: true,
        personalLearning,
        publicSharing: sensitiveCheck.flagged ? false : publicSharing,
        aiTraining: sensitiveCheck.flagged ? false : aiTraining,
        datasetExport: sensitiveCheck.flagged ? false : datasetExport,
        consentVersion: 'v1.0-2026',
        consentSource: 'explicit_checkbox',
        purposeSummary: `Uploaded via /api/v1/audio/upload (${sourceModule})`,
      });

      const qaScore = comp.invalidAudio ? 15 : comp.clippingDetected ? 68 : 92;
      await db.insert(voiceAudioQualityReports).values({
        recordId: record.id,
        audioAssetId: comp.assetId,
        silenceRatio: comp.silenceRatio,
        noiseFloorDb: comp.noiseFloorDb,
        clippingDetected: comp.clippingDetected,
        invalidAudio: comp.invalidAudio,
        durationValid: !comp.invalidAudio,
        outputValidationStatus: comp.outputValidationStatus,
        qualityScore: qaScore,
        recommendation: comp.invalidAudio || sensitiveCheck.flagged ? 'reject' : qaScore >= 75 ? 'pass' : 'review',
        issuesJson: comp.issues,
        reportJson: {
          originalSizeBytes: comp.originalSizeBytes,
          compressedSizeBytes: comp.compressedSizeBytes,
          compressionRatio: comp.compressionRatio,
          savedPercent: comp.savedPercent,
          profile: comp.compressionProfile,
        },
      });

      await db.insert(voiceTranscripts).values({
        recordId: record.id,
        originalTranscript: transcriptText,
        currentTranscript: transcriptText,
        meiteiMayekText: meiteiMayekInput || (cls.detectedScript === 'romanized' && transcriptText ? romanToMeiteiMayek(transcriptText) : ''),
        englishTranslation,
        sttProvider: 'user_or_module',
        isUncertain: cls.isUncertain,
        isVerified: false,
        codeSwitchingDetected: cls.codeSwitchingDetected,
      });

      await db.insert(voiceDuplicateResults).values({
        recordId: record.id,
        wordStatus: 'NOT_APPLICABLE',
        sentenceStatus: 'NOT_APPLICABLE',
        voiceStatus: isExactDuplicate ? 'EXACT_AUDIO_DUPLICATE' : 'NEW_AUDIO',
        exactShaDuplicateRecordId: existingDup?.recordId || null,
      });

      const eligibility = evaluateVoiceEligibility({
        consent: {
          serviceProcessing: true,
          personalLearning,
          publicSharing: sensitiveCheck.flagged ? false : publicSharing,
          aiTraining: sensitiveCheck.flagged ? false : aiTraining,
          datasetExport: sensitiveCheck.flagged ? false : datasetExport,
        },
        qualityScore: qaScore,
        clippingDetected: comp.clippingDetected,
        invalidAudio: comp.invalidAudio,
        silenceRatio: comp.silenceRatio,
        durationSec: comp.durationSec,
        transcriptText,
        transcriptVerified: false,
        reviewStatus: status,
        sensitiveContentFlag: sensitiveCheck.flagged,
        isExactAudioDuplicate: isExactDuplicate,
        malwareScanStatus: 'clean',
      });

      await db.insert(voiceTrainingEligibility).values({
        recordId: record.id,
        sttEligible: eligibility.sttEligible,
        ttsEligible: eligibility.ttsEligible,
        publicDictionaryEligible: eligibility.publicDictionaryEligible,
        exportEligible: eligibility.exportEligible,
        blockingReasons: eligibility.blockingReasons,
      });

      const playback = comp.compressedObjectKey || comp.originalObjectKey
        ? await createUnifiedSignedPlaybackUrl({
            assetId: comp.assetId,
            recordId: record.id,
            objectKey: comp.compressedObjectKey || comp.originalObjectKey,
            storageProvider: comp.storageProvider,
          })
        : null;

      return res.status(201).json({
        success: true,
        audio: {
          assetId: comp.assetId,
          recordId: record.id,
          recordCode: record.recordCode,
          processingStatus: comp.processingStatus,
          outputValidationStatus: comp.outputValidationStatus,
          codec: comp.codec,
          codecVersion: comp.codecVersion,
          compressionProfile: comp.compressionProfile,
          originalFormat: comp.originalFormat,
          compressedFormat: comp.compressedFormat,
          originalSizeBytes: comp.originalSizeBytes,
          compressedSizeBytes: comp.compressedSizeBytes,
          storageSavedBytes: comp.storageSavedBytes,
          compressionRatio: comp.compressionRatio,
          savedPercent: comp.savedPercent,
          bitrateKbps: comp.bitrateKbps,
          sampleRateHz: comp.sampleRateHz,
          channels: comp.channels,
          durationSec: comp.durationSec,
          storageProvider: comp.storageProvider,
          isExactAudioDuplicate: isExactDuplicate,
          playbackUrl: playback?.signedUrl || null,
          playbackExpiresAt: playback?.expiresAt || null,
        },
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Audio upload and compression failed.' });
    }
  });

  // 2. Idempotent compression / re-encode trigger for existing asset
  router.post('/v1/audio/compress', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const assetId = String(req.body?.assetId || '').trim();
      const profileKey = req.body?.profileKey ? String(req.body.profileKey).trim() : undefined;
      if (!assetId) return res.status(400).json({ error: 'assetId is required.' });

      const authCtx = await authorizeAssetAccess(req, res, assetId);
      if (!authCtx) return;

      const result = await reprocessVoiceAssetFromOriginal({
        assetId,
        profileKey,
        actorEmail: authCtx.dbUser?.email || authCtx.rec.sessionKey || 'user',
        generateTrainingFlac: Boolean(req.body?.generateTrainingFlac),
      });

      return res.json({ success: true, result });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Compression failed.' });
    }
  });

  // 3. Authorized playback URL & summary for audio asset
  router.get('/v1/audio/:id', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const authCtx = await authorizeAssetAccess(req, res, String(req.params.id || ''), {
        allowPublicIfConsented: true,
      });
      if (!authCtx) return;

      const { asset, rec } = authCtx;
      const preferredKey = asset.opusPlaybackKey || asset.originalObjectKey;
      if (!preferredKey || asset.storageProvider === 'metadata_only') {
        return res.status(404).json({ error: 'No audio object attached to this asset.' });
      }

      const signed = await createUnifiedSignedPlaybackUrl({
        assetId: asset.id,
        recordId: rec.id,
        objectKey: preferredKey,
        storageProvider: asset.storageProvider,
      });

      return res.json({
        assetId: asset.id,
        recordId: rec.id,
        recordCode: rec.recordCode,
        signedPlaybackUrl: signed.signedUrl,
        expiresInSeconds: signed.expiresInSeconds,
        expiresAt: signed.expiresAt,
        codec: asset.codec,
        bitrateKbps: asset.bitrateKbps,
        durationSec: asset.durationSec,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to resolve playback URL.' });
    }
  });

  // 4. Token-verified binary stream endpoint (used for private_vault or fallback signed URLs)
  router.get('/v1/audio/:id/stream', async (req, res: Response) => {
    try {
      const assetId = String(req.params.id || '').trim();
      const token = String(req.query.token || '').trim();
      const verified = verifySignedToken(token, getSigningSecret());
      if (!verified.valid || verified.payload?.objectKey !== `v1-audio:${assetId}`) {
        return res.status(403).json({ error: 'Invalid or expired audio stream token.' });
      }

      const [asset] = await db
        .select()
        .from(voiceAudioAssets)
        .where(eq(voiceAudioAssets.id, assetId))
        .limit(1);
      if (!asset || asset.processingStatus === 'deleted' || asset.storageProvider === 'metadata_only') {
        return res.status(404).json({ error: 'Audio asset unavailable.' });
      }

      const preferredKey = asset.opusPlaybackKey || asset.originalObjectKey;
      if (!preferredKey) {
        return res.status(404).json({ error: 'Audio object key missing.' });
      }

      const tempFile = path.join(PRIVATE_VAULT_ROOT, TEMP_CHUNKS_SUBDIR, `stream_${asset.id}_${Date.now()}.bin`);
      await fsp.mkdir(path.dirname(tempFile), { recursive: true, mode: 0o700 });
      try {
        await readUnifiedAudioObjectToTemp({
          objectKey: preferredKey,
          storageProvider: asset.storageProvider,
          tempOutPath: tempFile,
        });
        const buf = await fsp.readFile(tempFile);
        res.setHeader('Content-Type', asset.opusPlaybackKey ? 'audio/ogg' : asset.mimeType || 'audio/wav');
        res.setHeader('Cache-Control', 'private, max-age=60');
        return res.send(buf);
      } finally {
        await fsp.rm(tempFile, { force: true }).catch(() => {});
      }
    } catch (err: any) {
      return res.status(404).json({ error: err?.message || 'Unable to stream audio.' });
    }
  });

  // 5. Processing status & job retries
  router.get('/v1/audio/:id/status', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const authCtx = await authorizeAssetAccess(req, res, String(req.params.id || ''));
      if (!authCtx) return;

      const jobs = await db
        .select()
        .from(voiceAudioProcessingJobs)
        .where(eq(voiceAudioProcessingJobs.recordId, authCtx.rec.id))
        .orderBy(desc(voiceAudioProcessingJobs.createdAt))
        .limit(5);

      return res.json({
        assetId: authCtx.asset.id,
        processingStatus: authCtx.asset.processingStatus,
        compressionProfile: authCtx.asset.compressionProfile,
        jobs,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to read status.' });
    }
  });

  // 6. Full compression metadata & quality report
  router.get('/v1/audio/:id/metadata', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const authCtx = await authorizeAssetAccess(req, res, String(req.params.id || ''));
      if (!authCtx) return;

      const { asset, rec, consent } = authCtx;
      const [qa] = await db
        .select()
        .from(voiceAudioQualityReports)
        .where(eq(voiceAudioQualityReports.recordId, rec.id))
        .limit(1);

      const savings = calculateActualCompressionMetrics(
        asset.fileSizeBytes,
        asset.compressedSizeBytes || asset.fileSizeBytes
      );

      return res.json({
        assetId: asset.id,
        recordId: rec.id,
        recordCode: rec.recordCode,
        sourceModule: asset.sourceModule || rec.sourceModule,
        storageProvider: asset.storageProvider,
        gcsBucket: asset.gcsBucket,
        originalFormat: asset.originalFormat,
        compressedFormat: asset.compressedFormat,
        originalSizeBytes: savings.originalSizeBytes,
        compressedSizeBytes: savings.compressedSizeBytes,
        storageSavedBytes: savings.storageSavedBytes,
        compressionRatio: savings.compressionRatio,
        savedPercent: savings.savedPercent,
        codec: asset.codec,
        codecVersion: asset.codecVersion,
        bitrateKbps: asset.bitrateKbps,
        sampleRateHz: asset.sampleRateHz,
        channels: asset.channels,
        durationSec: asset.durationSec,
        compressionProfile: asset.compressionProfile,
        processingStatus: asset.processingStatus,
        sha256Checksum: asset.sha256Checksum,
        qualityReport: qa || null,
        consent: consent
          ? {
              serviceProcessing: consent.serviceProcessing,
              personalLearning: consent.personalLearning,
              publicSharing: consent.publicSharing,
              aiTraining: consent.aiTraining,
              datasetExport: consent.datasetExport,
              withdrawnAt: consent.withdrawnAt,
            }
          : null,
        createdAt: asset.createdAt,
        updatedAt: asset.updatedAt,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to read audio metadata.' });
    }
  });

  // 7. Authorized reprocess from original archive
  router.post('/v1/audio/:id/reprocess', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const authCtx = await authorizeAssetAccess(req, res, String(req.params.id || ''));
      if (!authCtx) return;

      const result = await reprocessVoiceAssetFromOriginal({
        assetId: authCtx.asset.id,
        profileKey: req.body?.profileKey ? String(req.body.profileKey) : undefined,
        actorEmail: authCtx.dbUser?.email || authCtx.rec.sessionKey || 'user',
        generateTrainingFlac: Boolean(req.body?.generateTrainingFlac),
      });

      return res.json({ success: true, result });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Reprocess failed.' });
    }
  });

  // 8. Consent update / future AI training withdrawal
  router.post('/v1/audio/:id/consent', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const authCtx = await authorizeAssetAccess(req, res, String(req.params.id || ''));
      if (!authCtx) return;

      const { rec, consent, dbUser } = authCtx;
      const body = req.body || {};
      const nextAiTraining =
        typeof body.aiTraining === 'boolean' ? body.aiTraining : consent?.aiTraining ?? false;
      const nextPublicSharing =
        typeof body.publicSharing === 'boolean' ? body.publicSharing : consent?.publicSharing ?? false;
      const nextPersonalLearning =
        typeof body.personalLearning === 'boolean' ? body.personalLearning : consent?.personalLearning ?? false;
      const nextDatasetExport =
        nextAiTraining && typeof body.datasetExport === 'boolean'
          ? body.datasetExport
          : nextAiTraining && Boolean(consent?.datasetExport);

      const withdrawn = body.withdrawTraining === true || nextAiTraining === false;

      await db
        .update(voiceConsentRecords)
        .set({
          personalLearning: nextPersonalLearning,
          publicSharing: rec.sensitiveContentFlag ? false : nextPublicSharing,
          aiTraining: rec.sensitiveContentFlag ? false : nextAiTraining,
          datasetExport: rec.sensitiveContentFlag ? false : nextDatasetExport,
          ...(withdrawn && !nextAiTraining
            ? {
                consentSource: 'withdrawn',
                withdrawnAt: new Date(),
                withdrawalReason: String(body.reason || 'User updated consent preferences').slice(0, 300),
              }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(voiceConsentRecords.recordId, rec.id));

      if (!nextAiTraining) {
        await db
          .update(voiceTrainingEligibility)
          .set({
            sttEligible: false,
            ttsEligible: false,
            exportEligible: false,
            blockingReasons: ['AI training consent not granted or withdrawn.'],
            evaluatedAt: new Date(),
          })
          .where(eq(voiceTrainingEligibility.recordId, rec.id));
      }

      await db.insert(voiceAuditLogs).values({
        recordId: rec.id,
        audioAssetId: authCtx.asset.id,
        actorEmail: dbUser?.email || rec.sessionKey || 'user',
        actorRole: authCtx.role,
        action: 'AUDIO_CONSENT_UPDATED',
        details: `aiTraining=${nextAiTraining}, publicSharing=${nextPublicSharing}, datasetExport=${nextDatasetExport}`,
      });

      return res.json({
        success: true,
        consent: {
          personalLearning: nextPersonalLearning,
          publicSharing: rec.sensitiveContentFlag ? false : nextPublicSharing,
          aiTraining: rec.sensitiveContentFlag ? false : nextAiTraining,
          datasetExport: rec.sensitiveContentFlag ? false : nextDatasetExport,
        },
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to update audio consent.' });
    }
  });

  // 9. Authorized coordinated delete across Cloud SQL + GCS/vault
  router.delete('/v1/audio/:id', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const authCtx = await authorizeAssetAccess(req, res, String(req.params.id || ''));
      if (!authCtx) return;

      const deleted = await deleteVoiceAssetCoordinated({
        assetId: authCtx.asset.id,
        actorEmail: authCtx.dbUser?.email || authCtx.rec.sessionKey || 'user',
        actorRole: authCtx.role,
        reason: String(req.body?.reason || req.query?.reason || 'Authorized delete request').slice(0, 300),
      });
      return res.json({ success: true, ...deleted });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Delete failed.' });
    }
  });

  // ============================================================================
  // ADMIN COMPRESSION DASHBOARD & OPERATIONS (/api/v1/admin/audio/*)
  // ============================================================================

  router.get('/v1/admin/audio/compression-stats', optionalAuth, async (req: AuthRequest, res: Response) => {
    const auth = await requireUnifiedAdmin(req, res, 'reviewer');
    if (!auth) return;

    try {
      const analytics = await getAdminCompressionAnalytics();
      return res.json(analytics);
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to load compression stats.' });
    }
  });

  router.get('/v1/admin/audio/processing-jobs', optionalAuth, async (req: AuthRequest, res: Response) => {
    const auth = await requireUnifiedAdmin(req, res, 'reviewer');
    if (!auth) return;

    try {
      const statusFilter = String(req.query.status || 'all').toLowerCase();
      const assets = await db
        .select()
        .from(voiceAudioAssets)
        .orderBy(desc(voiceAudioAssets.createdAt))
        .limit(120);

      const recIds = assets.map((a) => a.recordId);
      const [recs, jobs, qaRows, transcripts] = recIds.length
        ? await Promise.all([
            db.select().from(voiceCollectionRecords).where(inArray(voiceCollectionRecords.id, recIds)),
            db.select().from(voiceAudioProcessingJobs).orderBy(desc(voiceAudioProcessingJobs.createdAt)).limit(150),
            db.select().from(voiceAudioQualityReports).where(inArray(voiceAudioQualityReports.recordId, recIds)),
            db.select().from(voiceTranscripts).where(inArray(voiceTranscripts.recordId, recIds)),
          ])
        : [[], [], [], []];

      const recMap = new Map(recs.map((r) => [r.id, r]));
      const qaMap = new Map(qaRows.map((q) => [q.recordId, q]));
      const transMap = new Map(transcripts.map((t) => [t.recordId, t]));
      const latestJobByRecord = new Map<string, (typeof jobs)[number]>();
      for (const j of jobs) {
        if (!latestJobByRecord.has(j.recordId)) latestJobByRecord.set(j.recordId, j);
      }

      const items = await Promise.all(
        assets
          .filter((a) => statusFilter === 'all' || a.processingStatus === statusFilter)
          .map(async (a) => {
            const r = recMap.get(a.recordId);
            const q = qaMap.get(a.recordId);
            const t = transMap.get(a.recordId);
            const j = latestJobByRecord.get(a.recordId) || null;
            const metrics = calculateActualCompressionMetrics(
              a.fileSizeBytes,
              a.compressedSizeBytes || a.fileSizeBytes
            );
            const preferredKey = a.opusPlaybackKey || a.originalObjectKey;
            const signed =
              preferredKey && a.storageProvider !== 'metadata_only' && a.processingStatus !== 'deleted'
                ? await createUnifiedSignedPlaybackUrl({
                    assetId: a.id,
                    recordId: a.recordId,
                    objectKey: preferredKey,
                    storageProvider: a.storageProvider,
                  }).catch(() => null)
                : null;

            return {
              assetId: a.id,
              recordId: a.recordId,
              recordCode: r?.recordCode || a.sourceRecordId || a.recordId,
              sourceModule: a.sourceModule || r?.sourceModule || 'UNKNOWN',
              transcript: t?.currentTranscript || '',
              storageProvider: a.storageProvider,
              gcsBucket: a.gcsBucket,
              originalFormat: a.originalFormat,
              compressedFormat: a.compressedFormat,
              originalSizeBytes: metrics.originalSizeBytes,
              compressedSizeBytes: metrics.compressedSizeBytes,
              storageSavedBytes: metrics.storageSavedBytes,
              compressionRatio: metrics.compressionRatio,
              savedPercent: metrics.savedPercent,
              codec: a.codec,
              codecVersion: a.codecVersion,
              bitrateKbps: a.bitrateKbps,
              sampleRateHz: a.sampleRateHz,
              channels: a.channels,
              durationSec: a.durationSec,
              compressionProfile: a.compressionProfile,
              processingStatus: a.processingStatus,
              playbackUrl: signed?.signedUrl || null,
              qualityReport: q
                ? {
                    qualityScore: q.qualityScore,
                    silenceRatio: q.silenceRatio,
                    noiseFloorDb: q.noiseFloorDb,
                    clippingDetected: q.clippingDetected,
                    outputValidationStatus: q.outputValidationStatus,
                    issues: q.issuesJson,
                  }
                : null,
              job: j,
              createdAt: a.createdAt,
            };
          })
      );

      return res.json({ items, jobs });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to load processing jobs.' });
    }
  });

  router.post('/v1/admin/audio/jobs/:jobId/retry', optionalAuth, async (req: AuthRequest, res: Response) => {
    const auth = await requireUnifiedAdmin(req, res, 'administrator');
    if (!auth) return;

    try {
      const result = await retryCompressionProcessingJob(String(req.params.jobId || ''), auth.dbUser.email);
      return res.json({ success: true, result });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Retry failed.' });
    }
  });

  router.patch('/v1/admin/audio/profiles/:profileKey', optionalAuth, async (req: AuthRequest, res: Response) => {
    const auth = await requireUnifiedAdmin(req, res, 'administrator');
    if (!auth) return;

    try {
      const updated = await updateCompressionProfileByAdmin({
        profileKey: String(req.params.profileKey || ''),
        bitrateKbps: req.body?.bitrateKbps !== undefined ? Number(req.body.bitrateKbps) : undefined,
        sampleRateHz: req.body?.sampleRateHz !== undefined ? Number(req.body.sampleRateHz) : undefined,
        channels: req.body?.channels !== undefined ? Number(req.body.channels) : undefined,
        complexity: req.body?.complexity !== undefined ? Number(req.body.complexity) : undefined,
        application: req.body?.application ? String(req.body.application) : undefined,
        isDefault: typeof req.body?.isDefault === 'boolean' ? req.body.isDefault : undefined,
        isActive: typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined,
        actorEmail: auth.dbUser.email,
      });
      return res.json({ success: true, profile: updated });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Failed to update profile.' });
    }
  });

  router.patch('/v1/admin/audio/config', optionalAuth, async (req: AuthRequest, res: Response) => {
    const auth = await requireUnifiedAdmin(req, res, 'administrator');
    if (!auth) return;

    try {
      const profiles = await updateGlobalCompressionFlags({
        compressionEnabled:
          typeof req.body?.compressionEnabled === 'boolean' ? req.body.compressionEnabled : undefined,
        neuralEncodecEnabled:
          typeof req.body?.neuralEncodecEnabled === 'boolean' ? req.body.neuralEncodecEnabled : undefined,
        neuralDacEnabled:
          typeof req.body?.neuralDacEnabled === 'boolean' ? req.body.neuralDacEnabled : undefined,
        defaultProfileKey: req.body?.defaultProfileKey ? String(req.body.defaultProfileKey) : undefined,
        actorEmail: auth.dbUser.email,
      });
      return res.json({ success: true, profiles });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Failed to update compression config.' });
    }
  });

  router.post('/v1/admin/audio/lifecycle/apply', optionalAuth, async (req: AuthRequest, res: Response) => {
    const auth = await requireUnifiedAdmin(req, res, 'administrator');
    if (!auth) return;

    try {
      const tempDays = Number(req.body?.tempDays || 2);
      const result = await ensureGcsBucketLifecycleRules(tempDays);
      return res.json({ success: true, ...result });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to apply GCS lifecycle rules.' });
    }
  });

  return router;
}
