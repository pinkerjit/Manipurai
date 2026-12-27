/**
 * SAYOL AI – Centralized Manipuri Voice Data Engine Router
 *
 * Unified PostgreSQL + Private Object Storage backbone connecting:
 *  - Dictionary & Voice (DICTIONARY_VOICE)
 *  - Voice Assistant (VOICE_ASSISTANT)
 *  - Pronunciation Coach (PRONUNCIATION_COACH)
 *  - My Vocabulary (MY_VOCABULARY)
 *  - Community Contributions (COMMUNITY_CONTRIBUTION)
 *
 * Guarantees:
 *  - NO raw audio blobs stored in PostgreSQL (object keys only via audioPipelineService)
 *  - NO preselected training consent (aiTraining defaults strictly to false)
 *  - Legacy audio audit NEVER assumes training permission
 *  - Sensitive-content screening excludes personal/financial utterances from datasets
 *  - Independent Word / Sentence / Voice SHA-256 checks (different speakers allowed!)
 *  - Never claims real-world identity from audio fingerprints
 *  - Short-lived HMAC-SHA256 signed playback URLs gated by owner/reviewer/public consent
 *  - Speaker-disjoint train / val / test dataset builder & safe JSONL/CSV/Colab exports
 *  - Honest CPU-only processing status (never claims GPU training ran)
 */

import express, { type Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  audioContributions,
  dictionaryEntries,
  pronunciationRecords,
  sentences,
  voiceAudioAssets,
  voiceAudioProcessingJobs,
  voiceAudioQualityReports,
  voiceAuditLogs,
  voiceCollectionRecords,
  voiceConsentRecords,
  voiceDatasetExports,
  voiceDatasetItems,
  voiceDatasetVersions,
  voiceDeletionRequests,
  voiceDialectLabels,
  voiceDuplicateResults,
  voiceRecordingSources,
  voiceReviewRecords,
  voiceSpeakerProfiles,
  voiceTrainingEligibility,
  voiceTrainingJobs,
  voiceTranscriptCorrections,
  voiceTranscripts,
} from '../db/schema.ts';
import { getOrCreateDbUser } from '../db/studioQueries.ts';
import { optionalAuth, type AuthRequest } from '../middleware/auth.ts';
import { generateIPA, romanToMeiteiMayek } from '../utils/linguistics.ts';
import {
  PRIVATE_VAULT_ROOT,
  TEMP_CHUNKS_SUBDIR,
  getSigningSecret,
  isS3Configured,
  scanMalwareBuffer,
} from './audioPipelineService.ts';
import {
  deleteUnifiedAudioObject,
  getGcsStorageStatus,
  readUnifiedAudioObjectToTemp,
} from './gcsStorageProvider.ts';
import { executeCentralVoiceCompression } from './voiceCompressionService.ts';
import { calculateActualCompressionMetrics } from './voiceCompressionCore.ts';
import {
  MAX_AUDIO_SIZE_BYTES,
  getSttAdapters,
  getTrainingWorkerStatus,
  getTtsAdapters,
  mintSignedToken,
  validateMagicBytes,
  verifySignedToken,
} from './voiceAdapters.ts';
import {
  identifySentenceContribution,
  identifyWordContribution,
  type ExistingSentenceCandidate,
  type ExistingWordCandidate,
} from './contributionIdentificationEngine.ts';
import {
  RELEASED_DATASET_NOTICE,
  VOICE_SOURCE_DEFINITIONS,
  assignSpeakerDisjointSplits,
  buildColabTrainingBundle,
  buildCsvManifest,
  buildJsonlManifest,
  classifyManipuriSpeech,
  computeUniqueRewardRef,
  deriveAnonymousSpeakerId,
  detectSensitiveVoiceContent,
  evaluateVoiceEligibility,
  normalizeAudioFormat,
  type ExportDatasetItem,
  type VoiceConsentFlags,
  type VoiceSourceModule,
} from './voiceDataEngineCore.ts';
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
import { requireUnifiedAdmin } from './unifiedAdminRouter.ts';

const VALID_SOURCES = new Set<VoiceSourceModule>([
  'DICTIONARY_VOICE',
  'VOICE_ASSISTANT',
  'PRONUNCIATION_COACH',
  'MY_VOCABULARY',
  'COMMUNITY_CONTRIBUTION',
]);

let bootstrapPromise: Promise<void> | null = null;

async function ensureVoiceEngineBootstrapped(): Promise<void> {
  if (!bootstrapPromise) {
    bootstrapPromise = (async () => {
      // 1. Seed the 5 canonical voice_recording_sources rows
      for (const src of VOICE_SOURCE_DEFINITIONS) {
        await db
          .insert(voiceRecordingSources)
          .values({
            sourceCode: src.sourceCode,
            label: src.label,
            description: src.description,
            defaultPrivacy: src.defaultPrivacy,
            rewardEligibleByDefault: src.rewardEligibleByDefault,
          })
          .onConflictDoNothing();
      }

      // 2. Idempotent Legacy Audio Audit:
      // NEVER assume legacy audio_contributions have AI training consent.
      const legacyRows = await db
        .select()
        .from(audioContributions)
        .where(isNull(audioContributions.deletedAt));

      for (const legacy of legacyRows) {
        const legacyCode = `VREC-LEG-${legacy.contributionCode}`;
        const existing = await db
          .select({ id: voiceCollectionRecords.id })
          .from(voiceCollectionRecords)
          .where(eq(voiceCollectionRecords.legacyAudioContributionId, legacy.id))
          .limit(1);
        if (existing.length > 0) continue;

        const existingByCode = await db
          .select({ id: voiceCollectionRecords.id })
          .from(voiceCollectionRecords)
          .where(eq(voiceCollectionRecords.recordCode, legacyCode))
          .limit(1);
        if (existingByCode.length > 0) continue;

        const anonId = deriveAnonymousSpeakerId(`legacy_spk_${legacy.speakerId}`);
        let [spk] = await db
          .select()
          .from(voiceSpeakerProfiles)
          .where(eq(voiceSpeakerProfiles.anonymousSpeakerId, anonId))
          .limit(1);
        if (!spk) {
          [spk] = await db
            .insert(voiceSpeakerProfiles)
            .values({
              anonymousSpeakerId: anonId,
              dialectLabel: legacy.dialect || 'Imphal Central Standard',
              regionLabel: 'Manipur',
              demographicsConsentGranted: false,
            })
            .onConflictDoNothing()
            .returning();
          if (!spk) {
            [spk] = await db
              .select()
              .from(voiceSpeakerProfiles)
              .where(eq(voiceSpeakerProfiles.anonymousSpeakerId, anonId))
              .limit(1);
          }
        }

        const cls = classifyManipuriSpeech(legacy.transcriptText, {
          meiteiMayekText: legacy.meiteiEquivalent || undefined,
        });
        const reward = computeUniqueRewardRef(
          'COMMUNITY_CONTRIBUTION',
          legacy.audioSha256 || `legacy_${legacy.id}`
        );

        const [rec] = await db
          .insert(voiceCollectionRecords)
          .values({
            recordCode: legacyCode,
            sourceModule: 'COMMUNITY_CONTRIBUTION',
            userId: legacy.contributorId || null,
            speakerProfileId: spk?.id || null,
            dictionaryEntryId: legacy.dictionaryEntryId || null,
            legacyAudioContributionId: legacy.id,
            detectedLanguage: cls.detectedLanguage,
            detectedScript: cls.detectedScript,
            contentLevel: cls.contentLevel,
            dialect: legacy.dialect || 'Imphal Central Standard',
            sensitiveContentFlag: false,
            privacyScope: 'private',
            status: 'excluded_from_training', // Legacy records stay excluded until explicit consent audit
            rewardReferenceKey: reward.rewardReferenceKey,
            rewardEligible: false,
            recordedDate: legacy.recordingDate || new Date().toISOString().slice(0, 10),
          })
          .onConflictDoNothing()
          .returning();

        if (!rec) continue;

        await db.insert(voiceConsentRecords).values({
          recordId: rec.id,
          userId: legacy.contributorId || null,
          serviceProcessing: true,
          personalLearning: false,
          publicSharing: false,
          aiTraining: false, // STRICT: never assume legacy training permission
          datasetExport: false,
          consentVersion: 'legacy-audit-v1',
          consentSource: 'legacy_audit_unclear',
          purposeSummary: 'Legacy audio contribution imported during consent audit. Training permission is NOT assumed.',
          isActive: true,
        });

        await db.insert(voiceAudioAssets).values({
          recordId: rec.id,
          originalObjectKey: legacy.audioStorageKey || null,
          storageProvider: legacy.audioStorageKey ? (isS3Configured() ? 's3' : 'private_vault') : 'metadata_only',
          originalFormat: 'wav',
          mimeType: legacy.mimeType || 'audio/wav',
          fileSizeBytes: legacy.fileSizeBytes || 0,
          durationSec: legacy.durationSeconds || 0,
          sampleRateHz: legacy.sampleRateHz || 16000,
          channels: 1,
          sha256Checksum: legacy.audioSha256 || `legacy-meta-${legacy.id}`,
          malwareScanStatus: legacy.audioStorageKey ? 'clean' : 'unconfigured',
        });

        await db.insert(voiceTranscripts).values({
          recordId: rec.id,
          originalTranscript: legacy.transcriptText,
          currentTranscript: legacy.transcriptText,
          meiteiMayekText: legacy.meiteiEquivalent || '',
          englishTranslation: '',
          sttProvider: 'legacy_import',
          isUncertain: cls.isUncertain,
          isVerified: false,
          codeSwitchingDetected: cls.codeSwitchingDetected,
        });

        await db.insert(voiceAudioQualityReports).values({
          recordId: rec.id,
          silenceRatio: 0,
          noiseFloorDb: -45,
          clippingDetected: false,
          invalidAudio: !legacy.audioStorageKey,
          qualityScore: legacy.audioStorageKey ? 60 : 0,
          recommendation: legacy.audioStorageKey ? 'review' : 'reject',
          issuesJson: legacy.audioStorageKey
            ? ['Legacy recording requires explicit training consent confirmation before dataset inclusion.']
            : ['Metadata-only legacy seed without stored audio binary.'],
        });

        await db.insert(voiceTrainingEligibility).values({
          recordId: rec.id,
          sttEligible: false,
          ttsEligible: false,
          publicDictionaryEligible: false,
          exportEligible: false,
          blockingReasons: [
            'Legacy recording imported with unclear consent (aiTraining = false).',
            ...(legacy.audioStorageKey ? [] : ['No stored audio binary attached.']),
          ],
        });

        await db.insert(voiceAuditLogs).values({
          recordId: rec.id,
          actorEmail: 'system',
          actorRole: 'system',
          action: 'LEGACY_CONSENT_AUDIT',
          details: `Audited legacy contribution ${legacy.contributionCode}; marked excluded_from_training (no assumed consent).`,
        });
      }
    })().catch((err) => {
      bootstrapPromise = null;
      console.error('[VoiceDataEngine] bootstrap error:', err);
    });
  }
  return bootstrapPromise;
}

function makeSignedVoicePlaybackUrl(recordId: string, ttlSeconds = 180): string {
  const token = mintSignedToken(
    {
      objectKey: `voice-record:${recordId}`,
      contributionId: 0,
      variantType: 'playback',
    },
    getSigningSecret(),
    ttlSeconds
  );
  return `/api/voice-engine/playback/${encodeURIComponent(recordId)}?token=${encodeURIComponent(token)}`;
}

async function resolveOptionalDbUser(req: AuthRequest) {
  if (!req.user?.uid) return null;
  return getOrCreateDbUser(
    req.user.uid,
    req.user.email || `${req.user.uid}@sayol.local`,
    req.user.name
  );
}

async function getOrCreateSpeakerProfile(params: {
  userId: number | null;
  sessionKey: string | null;
  dialect: string;
  region?: string;
  voluntaryDemographics?: Record<string, string>;
  demographicsConsentGranted?: boolean;
}) {
  const seed = params.userId ? `user_${params.userId}` : `session_${params.sessionKey || 'anon'}`;
  const anonymousSpeakerId = deriveAnonymousSpeakerId(seed);
  const [existing] = await db
    .select()
    .from(voiceSpeakerProfiles)
    .where(eq(voiceSpeakerProfiles.anonymousSpeakerId, anonymousSpeakerId))
    .limit(1);
  if (existing) return existing;

  const cleanDemographics: Record<string, string> = {};
  if (params.demographicsConsentGranted && params.voluntaryDemographics) {
    for (const [k, v] of Object.entries(params.voluntaryDemographics).slice(0, 6)) {
      if (typeof v === 'string' && v.trim()) {
        cleanDemographics[k.slice(0, 32)] = v.trim().slice(0, 64);
      }
    }
  }

  const [created] = await db
    .insert(voiceSpeakerProfiles)
    .values({
      anonymousSpeakerId,
      userId: params.userId,
      dialectLabel: params.dialect || 'Imphal Central Standard',
      regionLabel: (params.region || 'Manipur').slice(0, 64),
      voluntaryDemographics: cleanDemographics,
      demographicsConsentGranted: Boolean(params.demographicsConsentGranted),
    })
    .onConflictDoNothing()
    .returning();

  if (created) return created;
  const [fetched] = await db
    .select()
    .from(voiceSpeakerProfiles)
    .where(eq(voiceSpeakerProfiles.anonymousSpeakerId, anonymousSpeakerId))
    .limit(1);
  return fetched;
}

function getSafeSessionKey(req: AuthRequest, bodyVal?: unknown): string | null {
  const raw = String(req.headers['x-sayol-session-key'] || bodyVal || '').trim();
  if (!raw) return null;
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || null;
}

async function runWordAndSentenceDuplicateChecks(params: {
  contentLevel: 'word' | 'sentence' | 'conversational';
  transcriptText: string;
  meiteiMayekText: string;
  englishTranslation: string;
  dialect: string;
}) {
  const dictRows = await db.select().from(dictionaryEntries).where(isNull(dictionaryEntries.deletedAt)).limit(500);
  const sentRows = await db.select().from(sentences).limit(500);

  let wordStatus = 'NOT_APPLICABLE';
  let sentenceStatus = 'NOT_APPLICABLE';
  let matchedEntityCode: string | null = null;
  let similarityScore = 0;
  const details: Record<string, unknown> = {};

  if (params.contentLevel === 'word' && params.transcriptText.trim()) {
    const wordCandidates: ExistingWordCandidate[] = dictRows.map((d) => ({
      id: String(d.id),
      code: d.entryCode,
      romanized: d.wordRomanized,
      meitei: d.wordMeitei || '',
      english: d.wordEnglish,
      meaning: d.meaning,
      dialect: d.dialect || 'Imphal Central Standard',
      status: d.status,
      source: 'approved_dictionary',
    }));
    const wRes = identifyWordContribution({
      wordRomanized: params.transcriptText,
      wordMeitei: params.meiteiMayekText,
      wordEnglish: params.englishTranslation,
      dialect: params.dialect,
      existingEntries: wordCandidates,
    });
    wordStatus = wRes.statusCode;
    matchedEntityCode = wRes.matchedEntry?.code || null;
    similarityScore = wRes.similarityScore;
    details.word = { statusCode: wRes.statusCode, explanation: wRes.explanation, matchedCode: matchedEntityCode };
  } else if (params.transcriptText.trim()) {
    const sentCandidates: ExistingSentenceCandidate[] = sentRows.map((s) => ({
      id: String(s.id),
      code: s.sentenceCode,
      text: s.sentenceText,
      meitei: s.sentenceMeitei || '',
      translation: s.englishTranslation,
      dialect: s.dialect || 'Imphal Central Standard',
      status: s.status,
      source: 'corpus_sentences',
    }));
    const sRes = identifySentenceContribution({
      sentenceText: params.transcriptText,
      sentenceMeitei: params.meiteiMayekText,
      sentenceTranslation: params.englishTranslation,
      dialect: params.dialect,
      existingSentences: sentCandidates,
    });
    sentenceStatus = sRes.statusCode;
    matchedEntityCode = sRes.matchedSentence?.code || null;
    similarityScore = sRes.similarityScore;
    details.sentence = { statusCode: sRes.statusCode, explanation: sRes.explanation, matchedCode: matchedEntityCode };
  }

  return { wordStatus, sentenceStatus, matchedEntityCode, similarityScore, details };
}

export function createVoiceDataEngineRouter() {
  const router = express.Router();

  // Trigger lazy bootstrap on first voice-engine request
  router.use('/voice-engine', async (_req, _res, next) => {
    try {
      await ensureVoiceEngineBootstrapped();
    } catch {
      // Non-blocking fallback
    }
    next();
  });

  // ============================================================================
  // 1. UNIFIED INGESTION (All 4 Voice Modules + Community Contributions)
  // ============================================================================
  router.post('/voice-engine/ingest', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const dbUser = await resolveOptionalDbUser(req);
      const body = req.body || {};

      const sourceRaw = String(body.sourceModule || '').trim().toUpperCase() as VoiceSourceModule;
      if (!VALID_SOURCES.has(sourceRaw)) {
        return res.status(400).json({
          error: 'Invalid sourceModule. Allowed: DICTIONARY_VOICE, VOICE_ASSISTANT, PRONUNCIATION_COACH, MY_VOCABULARY, COMMUNITY_CONTRIBUTION.',
        });
      }

      const sessionKey = getSafeSessionKey(req, body.sessionKey);
      const transcriptText = String(body.transcript || body.transcriptText || '').trim().slice(0, 1200);
      const meiteiMayekInput = String(body.meiteiMayek || '').trim().slice(0, 1200);
      const englishTranslation = String(body.englishTranslation || '').trim().slice(0, 1200);
      const dialect = String(body.dialect || 'Imphal Central Standard').trim().slice(0, 80);
      const region = String(body.region || 'Manipur').trim().slice(0, 64);
      const accentNotes = String(body.accentNotes || '').trim().slice(0, 300);
      const mimeTypeInput = String(body.mimeType || 'audio/wav').trim().toLowerCase();
      const filename = String(body.filename || '').trim();
      const isAttemptSuccessful = typeof body.isAttemptSuccessful === 'boolean' ? body.isAttemptSuccessful : null;
      const dictionaryEntryCode = String(body.dictionaryEntryCode || '').trim() || null;
      const vocabularyItemId = Number.isInteger(Number(body.vocabularyItemId)) && Number(body.vocabularyItemId) > 0
        ? Number(body.vocabularyItemId)
        : null;
      const conversationId = Number.isInteger(Number(body.conversationId)) && Number(body.conversationId) > 0
        ? Number(body.conversationId)
        : null;
      const pronunciationAttemptId = Number.isInteger(Number(body.pronunciationAttemptId)) && Number(body.pronunciationAttemptId) > 0
        ? Number(body.pronunciationAttemptId)
        : null;

      // Strict explicit consent flags — NEVER preselected or defaulted to true for training/sharing/export
      const consentInput = body.consent || {};
      const consent: VoiceConsentFlags = {
        serviceProcessing: consentInput.serviceProcessing !== false,
        personalLearning: Boolean(consentInput.personalLearning),
        publicSharing: Boolean(consentInput.publicSharing),
        aiTraining: Boolean(consentInput.aiTraining),
        datasetExport: Boolean(consentInput.datasetExport) && Boolean(consentInput.aiTraining),
      };

      // Lookup linked dictionary entry if code provided
      let dictionaryEntryId: number | null = null;
      if (dictionaryEntryCode) {
        const [de] = await db
          .select({ id: dictionaryEntries.id })
          .from(dictionaryEntries)
          .where(eq(dictionaryEntries.entryCode, dictionaryEntryCode))
          .limit(1);
        dictionaryEntryId = de?.id || null;
      }

      // Decode audio binary (base64 data URL or raw base64)
      let audioBuffer: Buffer | null = null;
      let detectedFormat = normalizeAudioFormat(mimeTypeInput, filename) || 'wav';
      const rawBase64 = String(body.audioBase64 || '').trim();

      if (rawBase64) {
        const cleanedB64 = rawBase64.includes(',') ? rawBase64.split(',')[1] : rawBase64;
        audioBuffer = Buffer.from(cleanedB64, 'base64');
        if (audioBuffer.length > MAX_AUDIO_SIZE_BYTES) {
          return res.status(413).json({ error: 'Audio exceeds maximum 25 MB limit.' });
        }
        const magic = validateMagicBytes(audioBuffer, mimeTypeInput);
        if (!magic.ok) {
          return res.status(400).json({ error: magic.reason || 'Invalid audio container signature.' });
        }
        if (magic.detectedFormat) {
          detectedFormat = normalizeAudioFormat(`audio/${magic.detectedFormat}`, `f.${magic.detectedFormat}`) || detectedFormat;
        }
        const scan = await scanMalwareBuffer(audioBuffer);
        if (!scan.clean) {
          return res.status(400).json({ error: `Audio upload rejected by safety scanner (${scan.threat || 'flagged'}).` });
        }
      } else {
        return res.status(400).json({ error: 'Audio recording or file (audioBase64) is required.' });
      }

      const sha256Checksum = crypto.createHash('sha256').update(audioBuffer).digest('hex');

      // Check existing audio with identical SHA-256 (exact file duplicate check)
      const [existingAsset] = await db
        .select({
          recordId: voiceAudioAssets.recordId,
          sha256Checksum: voiceAudioAssets.sha256Checksum,
        })
        .from(voiceAudioAssets)
        .where(eq(voiceAudioAssets.sha256Checksum, sha256Checksum))
        .limit(1);

      const isExactAudioDuplicate = Boolean(existingAsset);

      // Classify language / script / level / code-switching
      const cls = classifyManipuriSpeech(transcriptText, {
        isConversationalSource: sourceRaw === 'VOICE_ASSISTANT',
        meiteiMayekText: meiteiMayekInput,
      });

      // Screen sensitive content (critical for Voice Assistant & personal audio)
      const sensitiveCheck = detectSensitiveVoiceContent(`${transcriptText} ${englishTranslation}`);

      // Word / sentence independent duplicate identification
      const dupText = await runWordAndSentenceDuplicateChecks({
        contentLevel: cls.contentLevel,
        transcriptText,
        meiteiMayekText: meiteiMayekInput,
        englishTranslation,
        dialect,
      });

      // Allow different recordings of the SAME word/sentence from different speakers!
      let voiceStatus = 'NEW_AUDIO';
      if (isExactAudioDuplicate) {
        voiceStatus = 'EXACT_AUDIO_DUPLICATE';
      } else if (dupText.wordStatus === 'EXISTING_WORD' || dupText.sentenceStatus === 'EXISTING_SENTENCE') {
        voiceStatus = 'NEW_PRONUNCIATION_RECORDING';
      }

      // Generate anonymous speaker profile (never exposes real-world identity from fingerprints)
      const speakerProfile = await getOrCreateSpeakerProfile({
        userId: dbUser?.id || null,
        sessionKey,
        dialect,
        region,
        voluntaryDemographics: body.voluntaryDemographics,
        demographicsConsentGranted: Boolean(body.demographicsConsentGranted),
      });

      const recordCode = `VREC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      // Privacy & initial status rules
      let privacyScope: 'private' | 'public_dictionary' | 'dataset_review' = 'private';
      let status = 'private_only';

      if (sensitiveCheck.flagged) {
        privacyScope = 'private';
        status = 'excluded_from_training';
      } else if (consent.aiTraining) {
        privacyScope = 'dataset_review';
        status = 'pending_review';
      } else if (consent.publicSharing) {
        privacyScope = 'public_dictionary';
        status = 'pending_review';
      } else {
        privacyScope = 'private';
        status = 'private_only';
      }

      // Cross-module anti-double-reward key (private learning & Voice Assistant do NOT auto-earn rewards)
      const rewardInfo = computeUniqueRewardRef(sourceRaw, sha256Checksum);
      const rewardEligible =
        rewardInfo.rewardEligible &&
        !isExactAudioDuplicate &&
        !sensitiveCheck.flagged &&
        (consent.publicSharing || consent.aiTraining);

      const effectiveRewardKey = isExactAudioDuplicate
        ? `${rewardInfo.rewardReferenceKey}-DUP-${recordCode.slice(-6)}`
        : rewardInfo.rewardReferenceKey;

      const [record] = await db
        .insert(voiceCollectionRecords)
        .values({
          recordCode,
          sourceModule: sourceRaw,
          userId: dbUser?.id || null,
          sessionKey,
          speakerProfileId: speakerProfile?.id || null,
          dictionaryEntryId,
          dictionaryEntryCode,
          vocabularyItemId,
          conversationId,
          pronunciationAttemptId,
          detectedLanguage: cls.detectedLanguage,
          detectedScript: cls.detectedScript,
          contentLevel: cls.contentLevel,
          dialect,
          isAttemptSuccessful,
          sensitiveContentFlag: sensitiveCheck.flagged,
          privacyScope,
          status,
          rewardReferenceKey: effectiveRewardKey,
          rewardEligible,
          recordedDate: new Date().toISOString().slice(0, 10),
        })
        .returning();

      // Run centralized Xiph Opus compression, output validation, and private GCS/vault storage
      const comp = await executeCentralVoiceCompression({
        recordId: record.id,
        recordCode: record.recordCode,
        inputBuffer: audioBuffer,
        originalFormat: detectedFormat,
        mimeType: mimeTypeInput.split(';')[0] || 'audio/wav',
        profileKey: body.compressionProfile ? String(body.compressionProfile) : undefined,
        userId: dbUser?.id || null,
        sourceModule: sourceRaw,
        sourceRecordId: record.recordCode,
        generateTrainingFlac: Boolean(consent.aiTraining && !sensitiveCheck.flagged),
        declaredDurationSec: Number(body.durationSec || 0),
        actorEmail: dbUser?.email || sessionKey || 'anonymous',
      });

      const issues: string[] = [...comp.issues];
      if (comp.invalidAudio) {
        issues.push('Recording is too short (< 0.25s).');
      }
      if (comp.silenceRatio > 0.65) {
        issues.push('High silence ratio (>65%); verify voice capture level.');
      }
      if (comp.clippingDetected) {
        issues.push('Amplitude clipping detected; excluded from TTS eligibility.');
      }
      if (sensitiveCheck.flagged) {
        issues.push(...sensitiveCheck.reasons);
      }
      if (isExactAudioDuplicate) {
        issues.push('Exact duplicate audio file checksum (SHA-256) already exists.');
      }

      let qualityScore = 92;
      if (comp.invalidAudio) qualityScore = 15;
      else {
        if (comp.clippingDetected) qualityScore -= 25;
        if (comp.silenceRatio > 0.55) qualityScore -= 20;
        if (comp.noiseFloorDb > -30) qualityScore -= 15;
        if (isExactAudioDuplicate) qualityScore -= 40;
        if (!transcriptText) qualityScore -= 10;
      }
      qualityScore = Math.max(0, Math.min(100, qualityScore));

      await db.insert(voiceConsentRecords).values({
        recordId: record.id,
        audioAssetId: comp.assetId,
        userId: dbUser?.id || null,
        serviceProcessing: consent.serviceProcessing,
        personalLearning: consent.personalLearning,
        publicSharing: sensitiveCheck.flagged ? false : consent.publicSharing,
        aiTraining: sensitiveCheck.flagged ? false : consent.aiTraining,
        datasetExport: sensitiveCheck.flagged ? false : consent.datasetExport,
        consentVersion: 'v1.0-2026',
        consentSource: 'explicit_checkbox',
        purposeSummary: `Source: ${sourceRaw}${sensitiveCheck.flagged ? ' (sensitive content auto-blocked from sharing/training)' : ''}`,
        isActive: true,
      });

      await db.insert(voiceAudioQualityReports).values({
        recordId: record.id,
        audioAssetId: comp.assetId,
        silenceRatio: comp.silenceRatio,
        noiseFloorDb: comp.noiseFloorDb,
        clippingDetected: comp.clippingDetected,
        invalidAudio: comp.invalidAudio,
        durationValid: !comp.invalidAudio,
        outputValidationStatus: comp.outputValidationStatus,
        qualityScore,
        recommendation: comp.invalidAudio || sensitiveCheck.flagged ? 'reject' : qualityScore >= 75 ? 'pass' : 'review',
        issuesJson: issues,
        reportJson: {
          originalSizeBytes: comp.originalSizeBytes,
          compressedSizeBytes: comp.compressedSizeBytes,
          compressionRatio: comp.compressionRatio,
          savedPercent: comp.savedPercent,
          codec: comp.codec,
          profile: comp.compressionProfile,
        },
      });

      const autoMeitei = meiteiMayekInput || (cls.detectedScript === 'romanized' && transcriptText ? romanToMeiteiMayek(transcriptText) : '');
      await db.insert(voiceTranscripts).values({
        recordId: record.id,
        originalTranscript: transcriptText,
        currentTranscript: transcriptText,
        meiteiMayekText: autoMeitei,
        englishTranslation,
        sttProvider: 'user_or_module',
        isUncertain: cls.isUncertain,
        isVerified: false,
        codeSwitchingDetected: cls.codeSwitchingDetected,
      });

      await db.insert(voiceDialectLabels).values({
        recordId: record.id,
        dialect,
        region,
        accentNotes,
        assignedBy: dbUser?.id || null,
        isVerified: false,
      });

      await db.insert(voiceDuplicateResults).values({
        recordId: record.id,
        wordStatus: dupText.wordStatus,
        sentenceStatus: dupText.sentenceStatus,
        voiceStatus,
        exactShaDuplicateRecordId: existingAsset?.recordId || null,
        matchedEntityCode: dupText.matchedEntityCode,
        similarityScore: dupText.similarityScore,
        detailsJson: {
          ...dupText.details,
          differentSpeakersAllowedNote: 'Multiple distinct speakers may record the same word or sentence. No real-world identity is inferred from audio fingerprints.',
        },
      });

      const eligibility = evaluateVoiceEligibility({
        consent: {
          ...consent,
          publicSharing: sensitiveCheck.flagged ? false : consent.publicSharing,
          aiTraining: sensitiveCheck.flagged ? false : consent.aiTraining,
          datasetExport: sensitiveCheck.flagged ? false : consent.datasetExport,
        },
        qualityScore,
        clippingDetected: comp.clippingDetected,
        invalidAudio: comp.invalidAudio,
        silenceRatio: comp.silenceRatio,
        durationSec: comp.durationSec,
        transcriptText,
        transcriptVerified: false,
        reviewStatus: status,
        sensitiveContentFlag: sensitiveCheck.flagged,
        isExactAudioDuplicate,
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

      await db.insert(voiceAuditLogs).values({
        recordId: record.id,
        audioAssetId: comp.assetId,
        userId: dbUser?.id || null,
        actorEmail: dbUser?.email || sessionKey || 'anonymous',
        actorRole: dbUser ? 'user' : 'guest',
        action: 'VOICE_RECORD_INGESTED',
        details: `${sourceRaw} · ${recordCode} · status=${status} · voice=${voiceStatus} · opus=${comp.compressedSizeBytes}B/${comp.originalSizeBytes}B (${comp.savedPercent}% saved)${sensitiveCheck.flagged ? ' · SENSITIVE_BLOCKED' : ''}`,
        metadataJson: {
          sourceModule: sourceRaw,
          voiceStatus,
          wordStatus: dupText.wordStatus,
          sentenceStatus: dupText.sentenceStatus,
          aiTrainingConsented: consent.aiTraining && !sensitiveCheck.flagged,
          compressionProfile: comp.compressionProfile,
          originalSizeBytes: comp.originalSizeBytes,
          compressedSizeBytes: comp.compressedSizeBytes,
          savedPercent: comp.savedPercent,
        },
      });

      return res.status(201).json({
        success: true,
        record: {
          id: record.id,
          assetId: comp.assetId,
          recordCode: record.recordCode,
          sourceModule: record.sourceModule,
          status: record.status,
          privacyScope: record.privacyScope,
          detectedLanguage: record.detectedLanguage,
          detectedScript: record.detectedScript,
          contentLevel: record.contentLevel,
          dialect: record.dialect,
          sensitiveContentFlag: sensitiveCheck.flagged,
          sensitiveReasons: sensitiveCheck.reasons,
          isExactAudioDuplicate,
          voiceStatus,
          wordStatus: dupText.wordStatus,
          sentenceStatus: dupText.sentenceStatus,
          qualityScore,
          durationSec: comp.durationSec,
          rewardEligible,
          playbackUrl: makeSignedVoicePlaybackUrl(record.id),
          storageProvider: comp.storageProvider,
          hasFlacTrainingVariant: Boolean(comp.flacTrainingKey),
          hasOpusPlaybackVariant: Boolean(comp.compressedObjectKey),
          compression: {
            assetId: comp.assetId,
            codec: comp.codec,
            codecVersion: comp.codecVersion,
            profile: comp.compressionProfile,
            processingStatus: comp.processingStatus,
            outputValidationStatus: comp.outputValidationStatus,
            originalSizeBytes: comp.originalSizeBytes,
            compressedSizeBytes: comp.compressedSizeBytes,
            storageSavedBytes: comp.storageSavedBytes,
            compressionRatio: comp.compressionRatio,
            savedPercent: comp.savedPercent,
            bitrateKbps: comp.bitrateKbps,
            sampleRateHz: comp.sampleRateHz,
            channels: comp.channels,
          },
          eligibility,
        },
      });
    } catch (err: any) {
      console.error('[VoiceEngine Ingest Error]', err);
      return res.status(500).json({ error: err?.message || 'Failed to ingest voice recording.' });
    }
  });

  // ============================================================================
  // 2. USER'S OWN RECORDINGS & CONSENT CENTER (Owner/Session Scoped)
  // ============================================================================
  router.get('/voice-engine/my-recordings', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const dbUser = await resolveOptionalDbUser(req);
      const sessionKey = getSafeSessionKey(req);
      if (!dbUser && !sessionKey) {
        return res.json({ recordings: [], releasedDatasetNotice: RELEASED_DATASET_NOTICE });
      }

      const rows = dbUser
        ? await db
            .select()
            .from(voiceCollectionRecords)
            .where(eq(voiceCollectionRecords.userId, dbUser.id))
            .orderBy(desc(voiceCollectionRecords.createdAt))
            .limit(100)
        : await db
            .select()
            .from(voiceCollectionRecords)
            .where(eq(voiceCollectionRecords.sessionKey, sessionKey!))
            .orderBy(desc(voiceCollectionRecords.createdAt))
            .limit(100);

      const ids = rows.map((r) => r.id);
      if (ids.length === 0) {
        return res.json({ recordings: [], releasedDatasetNotice: RELEASED_DATASET_NOTICE });
      }

      const [consents, assets, transcripts, eligibilities, qaRows] = await Promise.all([
        db.select().from(voiceConsentRecords).where(inArray(voiceConsentRecords.recordId, ids)),
        db.select().from(voiceAudioAssets).where(inArray(voiceAudioAssets.recordId, ids)),
        db.select().from(voiceTranscripts).where(inArray(voiceTranscripts.recordId, ids)),
        db.select().from(voiceTrainingEligibility).where(inArray(voiceTrainingEligibility.recordId, ids)),
        db.select().from(voiceAudioQualityReports).where(inArray(voiceAudioQualityReports.recordId, ids)),
      ]);

      const consentMap = new Map(consents.filter((c) => c.isActive).map((c) => [c.recordId, c]));
      const assetMap = new Map(assets.map((a) => [a.recordId, a]));
      const transMap = new Map(transcripts.map((t) => [t.recordId, t]));
      const eligMap = new Map(eligibilities.map((e) => [e.recordId, e]));
      const qaMap = new Map(qaRows.map((q) => [q.recordId, q]));

      const recordings = rows.map((r) => {
        const c = consentMap.get(r.id);
        const a = assetMap.get(r.id);
        const t = transMap.get(r.id);
        const e = eligMap.get(r.id);
        const q = qaMap.get(r.id);
        const compMetrics = a
          ? calculateActualCompressionMetrics(a.fileSizeBytes, a.compressedSizeBytes || a.fileSizeBytes)
          : null;
        return {
          id: r.id,
          assetId: a?.id || null,
          recordCode: r.recordCode,
          sourceModule: r.sourceModule,
          status: r.status,
          privacyScope: r.privacyScope,
          dialect: r.dialect,
          detectedLanguage: r.detectedLanguage,
          detectedScript: r.detectedScript,
          contentLevel: r.contentLevel,
          sensitiveContentFlag: r.sensitiveContentFlag,
          transcript: t?.currentTranscript || '',
          meiteiMayek: t?.meiteiMayekText || '',
          englishTranslation: t?.englishTranslation || '',
          durationSec: a?.durationSec || 0,
          qualityScore: q?.qualityScore || 0,
          hasAudio: Boolean(a?.originalObjectKey) && r.status !== 'deleted',
          playbackUrl: a?.originalObjectKey && r.status !== 'deleted' ? makeSignedVoicePlaybackUrl(r.id) : null,
          compression: a && compMetrics
            ? {
                codec: a.codec,
                bitrateKbps: a.bitrateKbps,
                compressionProfile: a.compressionProfile,
                processingStatus: a.processingStatus,
                originalSizeBytes: compMetrics.originalSizeBytes,
                compressedSizeBytes: compMetrics.compressedSizeBytes,
                storageSavedBytes: compMetrics.storageSavedBytes,
                savedPercent: compMetrics.savedPercent,
                compressionRatio: compMetrics.compressionRatio,
                storageProvider: a.storageProvider,
              }
            : null,
          consent: c
            ? {
                serviceProcessing: c.serviceProcessing,
                personalLearning: c.personalLearning,
                publicSharing: c.publicSharing,
                aiTraining: c.aiTraining,
                datasetExport: c.datasetExport,
                consentSource: c.consentSource,
                withdrawnAt: c.withdrawnAt,
              }
            : null,
          eligibility: e || null,
          createdAt: r.createdAt,
        };
      });

      return res.json({ recordings, releasedDatasetNotice: RELEASED_DATASET_NOTICE });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to load recordings.' });
    }
  });

  // ============================================================================
  // 3. DICTIONARY COMMUNITY AUDIO & MISSING-AUDIO DISCOVERY
  // ============================================================================
  router.get('/voice-engine/missing-audio', async (_req, res: Response) => {
    try {
      const entries = await db
        .select({
          id: dictionaryEntries.id,
          entryCode: dictionaryEntries.entryCode,
          wordRomanized: dictionaryEntries.wordRomanized,
          wordMeitei: dictionaryEntries.wordMeitei,
          wordEnglish: dictionaryEntries.wordEnglish,
          dialect: dictionaryEntries.dialect,
        })
        .from(dictionaryEntries)
        .where(and(eq(dictionaryEntries.status, 'published'), isNull(dictionaryEntries.deletedAt)))
        .limit(300);

      const pronRows = await db
        .select({ entryId: pronunciationRecords.entryId, audioStorageKey: pronunciationRecords.audioStorageKey })
        .from(pronunciationRecords)
        .where(isNull(pronunciationRecords.deletedAt));

      const approvedVoiceRows = await db
        .select({ dictionaryEntryId: voiceCollectionRecords.dictionaryEntryId })
        .from(voiceCollectionRecords)
        .where(and(eq(voiceCollectionRecords.status, 'approved'), eq(voiceCollectionRecords.privacyScope, 'public_dictionary')));

      const hasAudioIds = new Set<number>();
      for (const p of pronRows) {
        if (p.audioStorageKey) hasAudioIds.add(p.entryId);
      }
      for (const v of approvedVoiceRows) {
        if (v.dictionaryEntryId) hasAudioIds.add(v.dictionaryEntryId);
      }

      const missing = entries.filter((e) => !hasAudioIds.has(e.id));
      return res.json({
        totalPublishedEntries: entries.length,
        entriesWithAudioCount: hasAudioIds.size,
        missingAudioCount: missing.length,
        missingEntryCodes: missing.map((e) => e.entryCode),
        missingEntries: missing.slice(0, 100),
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to compute missing-audio dictionary entries.' });
    }
  });

  router.get('/voice-engine/dictionary-audio/:entryCode', async (req, res: Response) => {
    try {
      const entryCode = String(req.params.entryCode || '').trim();
      const [entry] = await db
        .select({ id: dictionaryEntries.id, entryCode: dictionaryEntries.entryCode })
        .from(dictionaryEntries)
        .where(eq(dictionaryEntries.entryCode, entryCode))
        .limit(1);

      if (!entry) {
        return res.json({ entryCode, recordings: [], hasApprovedAudio: false });
      }

      const recs = await db
        .select()
        .from(voiceCollectionRecords)
        .where(
          and(
            eq(voiceCollectionRecords.dictionaryEntryId, entry.id),
            eq(voiceCollectionRecords.status, 'approved')
          )
        )
        .orderBy(desc(voiceCollectionRecords.createdAt))
        .limit(30);

      if (recs.length === 0) {
        return res.json({ entryCode, recordings: [], hasApprovedAudio: false });
      }

      const ids = recs.map((r) => r.id);
      const [consents, assets, speakersRows, qaRows] = await Promise.all([
        db.select().from(voiceConsentRecords).where(inArray(voiceConsentRecords.recordId, ids)),
        db.select().from(voiceAudioAssets).where(inArray(voiceAudioAssets.recordId, ids)),
        db.select().from(voiceSpeakerProfiles),
        db.select().from(voiceAudioQualityReports).where(inArray(voiceAudioQualityReports.recordId, ids)),
      ]);

      const consentMap = new Map(consents.filter((c) => c.isActive).map((c) => [c.recordId, c]));
      const assetMap = new Map(assets.map((a) => [a.recordId, a]));
      const spkMap = new Map(speakersRows.map((s) => [s.id, s]));
      const qaMap = new Map(qaRows.map((q) => [q.recordId, q]));

      // Strictly return ONLY recordings with explicit publicSharing consent & clean audio
      const approvedPublic = recs
        .filter((r) => {
          const c = consentMap.get(r.id);
          const a = assetMap.get(r.id);
          return Boolean(c?.publicSharing && a?.originalObjectKey && !r.sensitiveContentFlag);
        })
        .map((r) => {
          const a = assetMap.get(r.id)!;
          const spk = r.speakerProfileId ? spkMap.get(r.speakerProfileId) : null;
          const q = qaMap.get(r.id);
          return {
            id: r.id,
            recordCode: r.recordCode,
            dialect: r.dialect,
            speakerAnonymousId: spk?.anonymousSpeakerId || 'VSPK-COMMUNITY',
            durationSec: a.durationSec,
            qualityScore: q?.qualityScore || 0,
            playbackUrl: makeSignedVoicePlaybackUrl(r.id),
            createdAt: r.createdAt,
          };
        });

      return res.json({
        entryCode,
        recordings: approvedPublic,
        hasApprovedAudio: approvedPublic.length > 0,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to load dictionary recordings.' });
    }
  });

  // ============================================================================
  // 4. SHORT-LIVED SIGNED PLAYBACK STREAM (No Direct Public Bucket Exposure)
  // ============================================================================
  router.get('/voice-engine/playback/:recordId', async (req, res: Response) => {
    try {
      const recordId = String(req.params.recordId || '').trim();
      const token = String(req.query.token || '').trim();
      const verified = verifySignedToken(token, getSigningSecret());
      if (!verified.valid || verified.payload?.objectKey !== `voice-record:${recordId}`) {
        return res.status(403).json({ error: 'Invalid or expired signed playback URL.' });
      }

      const [rec] = await db
        .select()
        .from(voiceCollectionRecords)
        .where(eq(voiceCollectionRecords.id, recordId))
        .limit(1);
      if (!rec || rec.status === 'deleted') {
        return res.status(404).json({ error: 'Recording not found or deleted.' });
      }

      const [asset] = await db
        .select()
        .from(voiceAudioAssets)
        .where(eq(voiceAudioAssets.recordId, recordId))
        .limit(1);
      if (!asset) {
        return res.status(404).json({ error: 'Audio asset unavailable.' });
      }

      const preferredKey = asset.opusPlaybackKey || asset.originalObjectKey;
      if (!preferredKey) {
        return res.status(404).json({ error: 'No audio binary attached to this metadata record.' });
      }

      const tempFile = path.join(PRIVATE_VAULT_ROOT, TEMP_CHUNKS_SUBDIR, `play_${recordId}_${Date.now()}.bin`);
      await fsp.mkdir(path.dirname(tempFile), { recursive: true, mode: 0o700 });
      try {
        await readUnifiedAudioObjectToTemp({
          objectKey: preferredKey,
          storageProvider: asset.storageProvider,
          tempOutPath: tempFile,
        });
        const data = await fsp.readFile(tempFile);
        res.setHeader('Content-Type', asset.opusPlaybackKey ? 'audio/ogg' : asset.mimeType || 'audio/wav');
        res.setHeader('Cache-Control', 'private, max-age=60');
        return res.send(data);
      } finally {
        await fsp.rm(tempFile, { force: true }).catch(() => {});
      }
    } catch (err: any) {
      return res.status(404).json({ error: err?.message || 'Unable to stream recording.' });
    }
  });

  // ============================================================================
  // 5. TRANSCRIPT CORRECTION, CONSENT WITHDRAWAL & DELETION REQUEST
  // ============================================================================
  router.patch('/voice-engine/records/:id/transcript', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const recordId = String(req.params.id || '').trim();
      const correctedText = String(req.body?.correctedText || '').trim().slice(0, 1200);
      const reason = String(req.body?.reason || '').trim().slice(0, 300);
      if (!correctedText) {
        return res.status(400).json({ error: 'correctedText is required.' });
      }

      const dbUser = await resolveOptionalDbUser(req);
      const sessionKey = getSafeSessionKey(req);

      const [rec] = await db
        .select()
        .from(voiceCollectionRecords)
        .where(eq(voiceCollectionRecords.id, recordId))
        .limit(1);
      if (!rec) return res.status(404).json({ error: 'Record not found.' });

      const isOwner = Boolean((dbUser && rec.userId === dbUser.id) || (sessionKey && rec.sessionKey === sessionKey));
      let actorRole = 'user';
      if (!isOwner) {
        const auth = await requireUnifiedAdmin(req, res, 'reviewer');
        if (!auth) return;
        actorRole = auth.role;
      }

      const [trans] = await db
        .select()
        .from(voiceTranscripts)
        .where(eq(voiceTranscripts.recordId, recordId))
        .limit(1);
      if (!trans) return res.status(404).json({ error: 'Transcript row not found.' });

      await db.insert(voiceTranscriptCorrections).values({
        transcriptId: trans.id,
        recordId,
        previousText: trans.currentTranscript,
        correctedText,
        reason,
        correctedBy: dbUser?.id || null,
        actorRole,
      });

      const cls = classifyManipuriSpeech(correctedText);
      await db
        .update(voiceTranscripts)
        .set({
          currentTranscript: correctedText,
          codeSwitchingDetected: cls.codeSwitchingDetected,
          isUncertain: cls.isUncertain,
          isVerified: actorRole !== 'user',
          verifiedBy: actorRole !== 'user' ? dbUser?.id || null : trans.verifiedBy,
          updatedAt: new Date(),
        })
        .where(eq(voiceTranscripts.id, trans.id));

      await db
        .update(voiceCollectionRecords)
        .set({
          detectedLanguage: cls.detectedLanguage,
          detectedScript: cls.detectedScript,
          contentLevel: cls.contentLevel,
          updatedAt: new Date(),
        })
        .where(eq(voiceCollectionRecords.id, recordId));

      await db.insert(voiceAuditLogs).values({
        recordId,
        actorEmail: dbUser?.email || sessionKey || 'user',
        actorRole,
        action: 'TRANSCRIPT_CORRECTED',
        details: `Updated transcript from "${trans.currentTranscript.slice(0, 60)}" to "${correctedText.slice(0, 60)}"`,
      });

      return res.json({ success: true, correctedText });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to update transcript.' });
    }
  });

  router.post('/voice-engine/consent/withdraw', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const recordId = String(req.body?.recordId || '').trim();
      const reason = String(req.body?.reason || 'User withdrew AI training consent').trim().slice(0, 300);
      const dbUser = await resolveOptionalDbUser(req);
      const sessionKey = getSafeSessionKey(req);

      const [rec] = await db
        .select()
        .from(voiceCollectionRecords)
        .where(eq(voiceCollectionRecords.id, recordId))
        .limit(1);
      if (!rec) return res.status(404).json({ error: 'Record not found.' });

      const isOwner = Boolean((dbUser && rec.userId === dbUser.id) || (sessionKey && rec.sessionKey === sessionKey));
      if (!isOwner) {
        const auth = await requireUnifiedAdmin(req, res, 'reviewer');
        if (!auth) return;
      }

      await db
        .update(voiceConsentRecords)
        .set({
          aiTraining: false,
          datasetExport: false,
          consentSource: 'withdrawn',
          withdrawnAt: new Date(),
          withdrawalReason: reason,
        })
        .where(eq(voiceConsentRecords.recordId, recordId));

      await db
        .update(voiceCollectionRecords)
        .set({
          status: rec.privacyScope === 'public_dictionary' ? rec.status : 'excluded_from_training',
          updatedAt: new Date(),
        })
        .where(eq(voiceCollectionRecords.id, recordId));

      await db
        .update(voiceTrainingEligibility)
        .set({
          sttEligible: false,
          ttsEligible: false,
          exportEligible: false,
          blockingReasons: ['Training consent withdrawn by contributor.'],
          evaluatedAt: new Date(),
        })
        .where(eq(voiceTrainingEligibility.recordId, recordId));

      await db.insert(voiceDeletionRequests).values({
        recordId,
        userId: dbUser?.id || null,
        requestType: 'withdraw_training',
        reason,
        status: 'completed',
        releasedModelNotice: RELEASED_DATASET_NOTICE,
      });

      await db.insert(voiceAuditLogs).values({
        recordId,
        actorEmail: dbUser?.email || sessionKey || 'user',
        actorRole: dbUser ? 'user' : 'guest',
        action: 'CONSENT_WITHDRAWN',
        details: `Training consent withdrawn: ${reason}`,
      });

      return res.json({ success: true, releasedDatasetNotice: RELEASED_DATASET_NOTICE });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to withdraw consent.' });
    }
  });

  router.post('/voice-engine/deletion-request', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const recordId = String(req.body?.recordId || '').trim();
      const reason = String(req.body?.reason || 'User requested recording deletion').trim().slice(0, 300);
      const dbUser = await resolveOptionalDbUser(req);
      const sessionKey = getSafeSessionKey(req);

      const [rec] = await db
        .select()
        .from(voiceCollectionRecords)
        .where(eq(voiceCollectionRecords.id, recordId))
        .limit(1);
      if (!rec) return res.status(404).json({ error: 'Record not found.' });

      const isOwner = Boolean((dbUser && rec.userId === dbUser.id) || (sessionKey && rec.sessionKey === sessionKey));
      if (!isOwner) {
        const auth = await requireUnifiedAdmin(req, res, 'reviewer');
        if (!auth) return;
      }

      const [asset] = await db
        .select()
        .from(voiceAudioAssets)
        .where(eq(voiceAudioAssets.recordId, recordId))
        .limit(1);

      if (asset) {
        for (const k of [asset.originalObjectKey, asset.flacTrainingKey, asset.opusPlaybackKey]) {
          if (k) {
            await deleteUnifiedAudioObject(k, asset.storageProvider).catch(() => {});
          }
        }
        await db
          .update(voiceAudioAssets)
          .set({
            originalObjectKey: null,
            flacTrainingKey: null,
            opusPlaybackKey: null,
            storageProvider: 'metadata_only',
            processingStatus: 'deleted',
            updatedAt: new Date(),
          })
          .where(eq(voiceAudioAssets.id, asset.id));
      }

      await db
        .update(voiceCollectionRecords)
        .set({ status: 'deleted', privacyScope: 'private', updatedAt: new Date() })
        .where(eq(voiceCollectionRecords.id, recordId));

      await db
        .update(voiceConsentRecords)
        .set({
          publicSharing: false,
          aiTraining: false,
          datasetExport: false,
          isActive: false,
          withdrawnAt: new Date(),
          withdrawalReason: reason,
        })
        .where(eq(voiceConsentRecords.recordId, recordId));

      await db
        .update(voiceTrainingEligibility)
        .set({
          sttEligible: false,
          ttsEligible: false,
          publicDictionaryEligible: false,
          exportEligible: false,
          blockingReasons: ['Recording deleted at user request.'],
          evaluatedAt: new Date(),
        })
        .where(eq(voiceTrainingEligibility.recordId, recordId));

      await db.insert(voiceDeletionRequests).values({
        recordId,
        userId: dbUser?.id || null,
        requestType: 'delete_recording',
        reason,
        status: 'completed',
        releasedModelNotice: RELEASED_DATASET_NOTICE,
      });

      await db.insert(voiceAuditLogs).values({
        recordId,
        actorEmail: dbUser?.email || sessionKey || 'user',
        actorRole: dbUser ? 'user' : 'guest',
        action: 'RECORDING_DELETED',
        details: `Audio binaries removed from active storage and eligibility revoked. ${reason}`,
      });

      return res.json({ success: true, releasedDatasetNotice: RELEASED_DATASET_NOTICE });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to delete recording.' });
    }
  });

  // ============================================================================
  // 6. ADMIN VOICE DATASET STUDIO (Strictly RBAC Protected)
  // ============================================================================
  router.get('/voice-engine/admin/overview', optionalAuth, async (req: AuthRequest, res: Response) => {
    const auth = await requireUnifiedAdmin(req, res, 'reviewer');
    if (!auth) return;

    try {
      const [
        records,
        assets,
        consents,
        qaReports,
        dups,
        eligibilities,
        datasets,
        trainingJobs,
        deletions,
        audits,
        sources,
        speakersRows,
      ] = await Promise.all([
        db.select().from(voiceCollectionRecords),
        db.select().from(voiceAudioAssets),
        db.select().from(voiceConsentRecords),
        db.select().from(voiceAudioQualityReports),
        db.select().from(voiceDuplicateResults),
        db.select().from(voiceTrainingEligibility),
        db.select().from(voiceDatasetVersions).orderBy(desc(voiceDatasetVersions.createdAt)).limit(25),
        db.select().from(voiceTrainingJobs).orderBy(desc(voiceTrainingJobs.createdAt)).limit(25),
        db.select().from(voiceDeletionRequests).orderBy(desc(voiceDeletionRequests.createdAt)).limit(25),
        db.select().from(voiceAuditLogs).orderBy(desc(voiceAuditLogs.createdAt)).limit(50),
        db.select().from(voiceRecordingSources),
        db.select({ id: voiceSpeakerProfiles.id }).from(voiceSpeakerProfiles),
      ]);

      const sourceCounts: Record<string, number> = {};
      const dialectCounts: Record<string, number> = {};
      const statusCounts: Record<string, number> = {};
      for (const r of records) {
        sourceCounts[r.sourceModule] = (sourceCounts[r.sourceModule] || 0) + 1;
        dialectCounts[r.dialect] = (dialectCounts[r.dialect] || 0) + 1;
        statusCounts[r.status] = (statusCounts[r.status] || 0) + 1;
      }

      const activeConsents = consents.filter((c) => c.isActive);
      const totalStorageBytes = assets.reduce((s, a) => s + (a.fileSizeBytes || 0), 0);
      const totalDurationSec = assets.reduce((s, a) => s + (a.durationSec || 0), 0);
      const duplicateCount = dups.filter((d) => d.voiceStatus === 'EXACT_AUDIO_DUPLICATE').length;
      const sensitiveCount = records.filter((r) => r.sensitiveContentFlag).length;
      const legacyCount = records.filter((r) => r.legacyAudioContributionId !== null).length;

      return res.json({
        totals: {
          totalRecordings: records.length,
          uniqueSpeakers: speakersRows.length,
          pendingReview: statusCounts['pending_review'] || 0,
          approved: statusCounts['approved'] || 0,
          rejected: statusCounts['rejected'] || 0,
          privateOnly: statusCounts['private_only'] || 0,
          excludedFromTraining: statusCounts['excluded_from_training'] || 0,
          deleted: statusCounts['deleted'] || 0,
          legacyAudited: legacyCount,
          duplicates: duplicateCount,
          sensitiveBlocked: sensitiveCount,
          consentedAiTraining: activeConsents.filter((c) => c.aiTraining).length,
          consentedPublicSharing: activeConsents.filter((c) => c.publicSharing).length,
          sttEligible: eligibilities.filter((e) => e.sttEligible).length,
          ttsEligible: eligibilities.filter((e) => e.ttsEligible).length,
          exportEligible: eligibilities.filter((e) => e.exportEligible).length,
          qaPass: qaReports.filter((q) => q.recommendation === 'pass').length,
          qaReview: qaReports.filter((q) => q.recommendation === 'review').length,
          qaReject: qaReports.filter((q) => q.recommendation === 'reject').length,
          totalStorageBytes,
          totalDurationSec: Number(totalDurationSec.toFixed(2)),
        },
        sourceCounts,
        dialectCounts,
        statusCounts,
        sources,
        datasets,
        trainingJobs,
        deletionRequests: deletions,
        auditLogs: audits,
        infrastructure: {
          storageProvider: getGcsStorageStatus().activeProvider,
          gcsConfigured: getGcsStorageStatus().gcsConfigured,
          s3Configured: isS3Configured(),
          ttsAdapters: getTtsAdapters(),
          sttAdapters: getSttAdapters(),
          trainingWorker: getTrainingWorkerStatus(),
        },
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to load voice engine overview.' });
    }
  });

  router.get('/voice-engine/admin/records', optionalAuth, async (req: AuthRequest, res: Response) => {
    const auth = await requireUnifiedAdmin(req, res, 'reviewer');
    if (!auth) return;

    try {
      const sourceFilter = String(req.query.source || 'all').trim().toUpperCase();
      const statusFilter = String(req.query.status || 'all').trim().toLowerCase();
      const search = String(req.query.q || '').trim().toLowerCase();

      const allRecs = await db
        .select()
        .from(voiceCollectionRecords)
        .orderBy(desc(voiceCollectionRecords.createdAt))
        .limit(200);

      const ids = allRecs.map((r) => r.id);
      if (ids.length === 0) return res.json({ records: [] });

      const [consents, assets, transcripts, qaRows, dups, eligibilities, speakersRows] = await Promise.all([
        db.select().from(voiceConsentRecords).where(inArray(voiceConsentRecords.recordId, ids)),
        db.select().from(voiceAudioAssets).where(inArray(voiceAudioAssets.recordId, ids)),
        db.select().from(voiceTranscripts).where(inArray(voiceTranscripts.recordId, ids)),
        db.select().from(voiceAudioQualityReports).where(inArray(voiceAudioQualityReports.recordId, ids)),
        db.select().from(voiceDuplicateResults).where(inArray(voiceDuplicateResults.recordId, ids)),
        db.select().from(voiceTrainingEligibility).where(inArray(voiceTrainingEligibility.recordId, ids)),
        db.select().from(voiceSpeakerProfiles),
      ]);

      const consentMap = new Map(consents.filter((c) => c.isActive).map((c) => [c.recordId, c]));
      const assetMap = new Map(assets.map((a) => [a.recordId, a]));
      const transMap = new Map(transcripts.map((t) => [t.recordId, t]));
      const qaMap = new Map(qaRows.map((q) => [q.recordId, q]));
      const dupMap = new Map(dups.map((d) => [d.recordId, d]));
      const eligMap = new Map(eligibilities.map((e) => [e.recordId, e]));
      const spkMap = new Map(speakersRows.map((s) => [s.id, s]));

      const enriched = allRecs
        .map((r) => {
          const c = consentMap.get(r.id);
          const a = assetMap.get(r.id);
          const t = transMap.get(r.id);
          const q = qaMap.get(r.id);
          const d = dupMap.get(r.id);
          const e = eligMap.get(r.id);
          const spk = r.speakerProfileId ? spkMap.get(r.speakerProfileId) : null;
          return {
            id: r.id,
            recordCode: r.recordCode,
            sourceModule: r.sourceModule,
            status: r.status,
            privacyScope: r.privacyScope,
            speakerAnonymousId: spk?.anonymousSpeakerId || 'VSPK-ANON',
            dictionaryEntryCode: r.dictionaryEntryCode,
            detectedLanguage: r.detectedLanguage,
            detectedScript: r.detectedScript,
            contentLevel: r.contentLevel,
            dialect: r.dialect,
            isAttemptSuccessful: r.isAttemptSuccessful,
            sensitiveContentFlag: r.sensitiveContentFlag,
            transcript: t?.currentTranscript || '',
            originalTranscript: t?.originalTranscript || '',
            meiteiMayek: t?.meiteiMayekText || '',
            englishTranslation: t?.englishTranslation || '',
            transcriptVerified: Boolean(t?.isVerified),
            codeSwitchingDetected: Boolean(t?.codeSwitchingDetected),
            durationSec: a?.durationSec || 0,
            fileSizeBytes: a?.fileSizeBytes || 0,
            compressedSizeBytes: a?.compressedSizeBytes || 0,
            storageSavedBytes: a?.storageSavedBytes || 0,
            compressionRatio: a?.compressionRatio || 1,
            compressionProfile: a?.compressionProfile || 'voice_standard',
            processingStatus: a?.processingStatus || 'pending',
            codec: a?.codec || 'opus',
            bitrateKbps: a?.bitrateKbps || 24,
            storageProvider: a?.storageProvider || 'metadata_only',
            hasFlac: Boolean(a?.flacTrainingKey),
            hasOpus: Boolean(a?.opusPlaybackKey),
            hasAudio: Boolean(a?.originalObjectKey) && r.status !== 'deleted',
            playbackUrl: a?.originalObjectKey && r.status !== 'deleted' ? makeSignedVoicePlaybackUrl(r.id) : null,
            qualityScore: q?.qualityScore || 0,
            clippingDetected: Boolean(q?.clippingDetected),
            silenceRatio: q?.silenceRatio || 0,
            qaIssues: q?.issuesJson || [],
            duplicateStatus: d?.voiceStatus || 'NEW_AUDIO',
            wordStatus: d?.wordStatus || 'NOT_APPLICABLE',
            sentenceStatus: d?.sentenceStatus || 'NOT_APPLICABLE',
            consent: c
              ? {
                  serviceProcessing: c.serviceProcessing,
                  personalLearning: c.personalLearning,
                  publicSharing: c.publicSharing,
                  aiTraining: c.aiTraining,
                  datasetExport: c.datasetExport,
                  consentSource: c.consentSource,
                }
              : null,
            eligibility: e || null,
            createdAt: r.createdAt,
          };
        })
        .filter((row) => {
          if (sourceFilter !== 'ALL' && row.sourceModule !== sourceFilter) return false;
          if (statusFilter !== 'all' && row.status !== statusFilter) return false;
          if (search) {
            const hay = `${row.recordCode} ${row.transcript} ${row.dialect} ${row.dictionaryEntryCode || ''} ${row.speakerAnonymousId}`.toLowerCase();
            if (!hay.includes(search)) return false;
          }
          return true;
        });

      return res.json({ records: enriched });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to query voice records.' });
    }
  });

  router.post('/voice-engine/admin/records/:id/review', optionalAuth, async (req: AuthRequest, res: Response) => {
    const auth = await requireUnifiedAdmin(req, res, 'reviewer');
    if (!auth) return;

    try {
      const recordId = String(req.params.id || '').trim();
      const decision = String(req.body?.decision || '').trim().toLowerCase();
      const pronunciationVerified = Boolean(req.body?.pronunciationVerified);
      const correctedTranscript = typeof req.body?.correctedTranscript === 'string' ? req.body.correctedTranscript.trim() : '';
      const updatedDialect = typeof req.body?.dialect === 'string' ? req.body.dialect.trim() : '';
      const notes = String(req.body?.notes || '').trim().slice(0, 500);

      if (!['approve', 'reject', 'exclude_from_training', 'request_correction'].includes(decision)) {
        return res.status(400).json({ error: 'Invalid decision.' });
      }

      const [rec] = await db
        .select()
        .from(voiceCollectionRecords)
        .where(eq(voiceCollectionRecords.id, recordId))
        .limit(1);
      if (!rec) return res.status(404).json({ error: 'Record not found.' });

      const newStatus =
        decision === 'approve'
          ? 'approved'
          : decision === 'reject'
          ? 'rejected'
          : decision === 'exclude_from_training'
          ? 'excluded_from_training'
          : 'pending_review';

      await db.insert(voiceReviewRecords).values({
        recordId,
        reviewerId: auth.dbUser.id,
        reviewerEmail: auth.dbUser.email,
        decision,
        pronunciationVerified,
        notes,
      });

      const [trans] = await db
        .select()
        .from(voiceTranscripts)
        .where(eq(voiceTranscripts.recordId, recordId))
        .limit(1);

      let finalTranscript = trans?.currentTranscript || '';
      let finalVerified = Boolean(trans?.isVerified);
      if (trans && correctedTranscript && correctedTranscript !== trans.currentTranscript) {
        await db.insert(voiceTranscriptCorrections).values({
          transcriptId: trans.id,
          recordId,
          previousText: trans.currentTranscript,
          correctedText: correctedTranscript,
          reason: notes || 'Reviewer correction',
          correctedBy: auth.dbUser.id,
          actorRole: auth.role,
        });
        finalTranscript = correctedTranscript;
      }
      if (trans && (pronunciationVerified || decision === 'approve')) {
        finalVerified = true;
        await db
          .update(voiceTranscripts)
          .set({
            currentTranscript: finalTranscript,
            isVerified: finalVerified,
            verifiedBy: auth.dbUser.id,
            updatedAt: new Date(),
          })
          .where(eq(voiceTranscripts.id, trans.id));
      }

      await db
        .update(voiceCollectionRecords)
        .set({
          status: newStatus,
          dialect: updatedDialect || rec.dialect,
          updatedAt: new Date(),
        })
        .where(eq(voiceCollectionRecords.id, recordId));

      const [consent] = await db
        .select()
        .from(voiceConsentRecords)
        .where(and(eq(voiceConsentRecords.recordId, recordId), eq(voiceConsentRecords.isActive, true)))
        .limit(1);
      const [qa] = await db
        .select()
        .from(voiceAudioQualityReports)
        .where(eq(voiceAudioQualityReports.recordId, recordId))
        .limit(1);
      const [asset] = await db
        .select()
        .from(voiceAudioAssets)
        .where(eq(voiceAudioAssets.recordId, recordId))
        .limit(1);
      const [dup] = await db
        .select()
        .from(voiceDuplicateResults)
        .where(eq(voiceDuplicateResults.recordId, recordId))
        .limit(1);

      const eligibility = evaluateVoiceEligibility({
        consent: {
          serviceProcessing: consent?.serviceProcessing ?? false,
          personalLearning: consent?.personalLearning ?? false,
          publicSharing: consent?.publicSharing ?? false,
          aiTraining: consent?.aiTraining ?? false,
          datasetExport: consent?.datasetExport ?? false,
        },
        qualityScore: qa?.qualityScore ?? 0,
        clippingDetected: Boolean(qa?.clippingDetected),
        invalidAudio: Boolean(qa?.invalidAudio),
        silenceRatio: qa?.silenceRatio ?? 0,
        durationSec: asset?.durationSec ?? 0,
        transcriptText: finalTranscript,
        transcriptVerified: finalVerified,
        reviewStatus: newStatus,
        sensitiveContentFlag: rec.sensitiveContentFlag,
        isExactAudioDuplicate: dup?.voiceStatus === 'EXACT_AUDIO_DUPLICATE',
        malwareScanStatus: asset?.malwareScanStatus || 'clean',
      });

      await db
        .update(voiceTrainingEligibility)
        .set({
          sttEligible: eligibility.sttEligible,
          ttsEligible: eligibility.ttsEligible,
          publicDictionaryEligible: eligibility.publicDictionaryEligible,
          exportEligible: eligibility.exportEligible,
          blockingReasons: eligibility.blockingReasons,
          evaluatedAt: new Date(),
        })
        .where(eq(voiceTrainingEligibility.recordId, recordId));

      // Publish approved + publicSharing-consented pronunciation directly into Dictionary & Voice!
      if (decision === 'approve' && consent?.publicSharing && rec.dictionaryEntryId && asset?.originalObjectKey) {
        await db.insert(pronunciationRecords).values({
          entryId: rec.dictionaryEntryId,
          ipa: generateIPA(finalTranscript || rec.dictionaryEntryCode || 'entry'),
          approvedPronunciation: finalTranscript || null,
          dialect: updatedDialect || rec.dialect,
          audioStorageKey: asset.opusPlaybackKey || asset.originalObjectKey,
          audioDurationSec: asset.durationSec,
          status: 'approved',
          verifiedBy: auth.dbUser.id,
        });
      }

      await db.insert(voiceAuditLogs).values({
        recordId,
        actorEmail: auth.dbUser.email,
        actorRole: auth.role,
        action: `REVIEW_${decision.toUpperCase()}`,
        details: `${rec.recordCode} -> ${newStatus} · stt=${eligibility.sttEligible} · tts=${eligibility.ttsEligible}${notes ? ` · ${notes}` : ''}`,
      });

      return res.json({ success: true, status: newStatus, eligibility });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to save review.' });
    }
  });

  // ============================================================================
  // 7. SPEAKER-DISJOINT DATASET BUILDER, EXPORTS & COLAB/GPU JOB MANIFESTS
  // ============================================================================
  router.post('/voice-engine/admin/datasets/build', optionalAuth, async (req: AuthRequest, res: Response) => {
    const auth = await requireUnifiedAdmin(req, res, 'reviewer');
    if (!auth) return;

    try {
      const taskType = String(req.body?.taskType || 'STT').toUpperCase() === 'TTS' ? 'TTS' : 'STT';
      const versionName = String(req.body?.name || `SAYOL ${taskType} Snapshot`).trim().slice(0, 80);

      const eligRows = await db
        .select()
        .from(voiceTrainingEligibility)
        .where(
          taskType === 'TTS'
            ? and(eq(voiceTrainingEligibility.ttsEligible, true), eq(voiceTrainingEligibility.exportEligible, true))
            : and(eq(voiceTrainingEligibility.sttEligible, true), eq(voiceTrainingEligibility.exportEligible, true))
        );

      if (eligRows.length === 0) {
        return res.status(400).json({
          error: `No recordings currently meet strict ${taskType} + AI training + export consent requirements.`,
        });
      }

      const ids = eligRows.map((e) => e.recordId);
      const [recs, assets, transcripts, speakersRows] = await Promise.all([
        db.select().from(voiceCollectionRecords).where(inArray(voiceCollectionRecords.id, ids)),
        db.select().from(voiceAudioAssets).where(inArray(voiceAudioAssets.recordId, ids)),
        db.select().from(voiceTranscripts).where(inArray(voiceTranscripts.recordId, ids)),
        db.select().from(voiceSpeakerProfiles),
      ]);

      const assetMap = new Map(assets.map((a) => [a.recordId, a]));
      const transMap = new Map(transcripts.map((t) => [t.recordId, t]));
      const spkMap = new Map(speakersRows.map((s) => [s.id, s]));

      const splitInput = recs.map((r) => ({
        id: r.id,
        anonymousSpeakerId: (r.speakerProfileId ? spkMap.get(r.speakerProfileId)?.anonymousSpeakerId : null) || 'VSPK-ANON',
        record: r,
        asset: assetMap.get(r.id),
        transcript: transMap.get(r.id),
      }));

      const splitResult = assignSpeakerDisjointSplits(splitInput);
      const versionCode = `VDS-${taskType}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const manifestHash = crypto
        .createHash('sha256')
        .update(splitResult.assignments.map((a) => `${a.item.record.recordCode}:${a.split}`).join('|'))
        .digest('hex');

      const totalDurationSec = splitResult.assignments.reduce((s, a) => s + (a.item.asset?.durationSec || 0), 0);
      const uniqueSpeakers = new Set(splitResult.assignments.map((a) => a.item.anonymousSpeakerId)).size;

      const [version] = await db
        .insert(voiceDatasetVersions)
        .values({
          versionCode,
          name: versionName,
          taskType,
          status: 'ready',
          totalItems: splitResult.assignments.length,
          trainCount: splitResult.assignments.filter((a) => a.split === 'train').length,
          valCount: splitResult.assignments.filter((a) => a.split === 'val').length,
          testCount: splitResult.assignments.filter((a) => a.split === 'test').length,
          uniqueSpeakers,
          totalDurationSec: Number(totalDurationSec.toFixed(2)),
          speakerDisjoint: !splitResult.hasLeakage,
          manifestSha256: manifestHash,
          provenanceNotes: `Built strictly from approved, ${taskType}-eligible, aiTraining+datasetExport consented recordings. Zero speaker leakage: ${!splitResult.hasLeakage}.`,
          createdBy: auth.dbUser.id,
        })
        .returning();

      for (const a of splitResult.assignments) {
        await db.insert(voiceDatasetItems).values({
          datasetVersionId: version.id,
          recordId: a.item.id,
          split: a.split,
          speakerAnonymousId: a.item.anonymousSpeakerId,
          transcriptSnapshot: a.item.transcript?.currentTranscript || '',
          dialectSnapshot: a.item.record.dialect,
          durationSec: a.item.asset?.durationSec || 0,
        });
      }

      await db.insert(voiceAuditLogs).values({
        actorEmail: auth.dbUser.email,
        actorRole: auth.role,
        action: 'DATASET_VERSION_BUILT',
        details: `Built ${versionCode} (${taskType}): ${version.totalItems} items, ${uniqueSpeakers} speakers, speakerDisjoint=${!splitResult.hasLeakage}`,
      });

      return res.status(201).json({ success: true, datasetVersion: version });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to build dataset version.' });
    }
  });

  router.get('/voice-engine/admin/datasets/:id/export', optionalAuth, async (req: AuthRequest, res: Response) => {
    const auth = await requireUnifiedAdmin(req, res, 'reviewer');
    if (!auth) return;

    try {
      const versionId = String(req.params.id || '').trim();
      const format = String(req.query.format || 'jsonl').trim().toLowerCase();
      const target = String(req.query.target || 'stt').trim().toLowerCase() === 'tts' ? 'tts' : 'stt';

      const [ver] = await db
        .select()
        .from(voiceDatasetVersions)
        .where(eq(voiceDatasetVersions.id, versionId))
        .limit(1);
      if (!ver) return res.status(404).json({ error: 'Dataset version not found.' });

      const dsItems = await db
        .select()
        .from(voiceDatasetItems)
        .where(eq(voiceDatasetItems.datasetVersionId, versionId));

      const recIds = dsItems.map((i) => i.recordId);
      const [recs, assets, transRows, consentRows] = recIds.length
        ? await Promise.all([
            db.select().from(voiceCollectionRecords).where(inArray(voiceCollectionRecords.id, recIds)),
            db.select().from(voiceAudioAssets).where(inArray(voiceAudioAssets.recordId, recIds)),
            db.select().from(voiceTranscripts).where(inArray(voiceTranscripts.recordId, recIds)),
            db.select().from(voiceConsentRecords).where(inArray(voiceConsentRecords.recordId, recIds)),
          ])
        : [[], [], [], []];

      const recMap = new Map(recs.map((r) => [r.id, r]));
      const assetMap = new Map(assets.map((a) => [a.recordId, a]));
      const transMap = new Map(transRows.map((t) => [t.recordId, t]));
      const consentMap = new Map(
        consentRows.filter((c) => c.isActive).map((c) => [c.recordId, c])
      );

      const exportItems: HybridExportDatasetItem[] = dsItems.map((i) => {
        const r = recMap.get(i.recordId);
        const a = assetMap.get(i.recordId);
        const t = transMap.get(i.recordId);
        const c = consentMap.get(i.recordId);
        return {
          recordCode: r?.recordCode || i.recordId,
          split: (i.split === 'val' || i.split === 'test' ? i.split : 'train') as 'train' | 'val' | 'test',
          audioObjectKey: a?.flacTrainingKey || a?.originalObjectKey || '',
          originalAudioObjectKey: a?.originalObjectKey || '',
          opusAudioObjectKey: a?.opusPlaybackKey || '',
          transcript: i.transcriptSnapshot,
          meiteiMayek: t?.meiteiMayekText || '',
          englishTranslation: t?.englishTranslation || '',
          dialect: i.dialectSnapshot,
          speakerAnonymousId: i.speakerAnonymousId,
          durationSec: i.durationSec,
          sourceModule: r?.sourceModule || 'COMMUNITY_CONTRIBUTION',
          detectedLanguage: r?.detectedLanguage || 'manipuri',
          detectedScript: r?.detectedScript || 'romanized',
          consentAiTraining: Boolean(c?.aiTraining),
          consentExport: Boolean(c?.aiTraining && c?.datasetExport),
          licenseCode: 'CC-BY-4.0',
        };
      });

      const loggedFormat = ['csv', 'colab', 'huggingface', 'coqui', 'python_scripts'].includes(format)
        ? format
        : 'jsonl';

      await db.insert(voiceDatasetExports).values({
        datasetVersionId: ver.id,
        format: loggedFormat,
        targetPipeline: target,
        itemCount: exportItems.length,
        exportedByEmail: auth.dbUser.email,
      });

      if (format === 'huggingface') {
        const hfPkg = buildHuggingFaceDatasetPackage({
          versionCode: ver.versionCode,
          name: ver.name,
          taskType: target,
          items: exportItems,
        });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${ver.versionCode}-huggingface.json"`);
        return res.json(hfPkg);
      }
      if (format === 'coqui') {
        const coquiPkg = buildCoquiTtsDatasetPackage({
          versionCode: ver.versionCode,
          name: ver.name,
          items: exportItems,
        });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${ver.versionCode}-coqui.json"`);
        return res.json(coquiPkg);
      }
      if (format === 'python_scripts') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${ver.versionCode}-python-scripts.json"`);
        return res.json({
          datasetVersion: ver.versionCode,
          files: {
            'train_whisper_manipuri.py': generateWhisperSttTrainingScript({ datasetVersionCode: ver.versionCode }),
            'train_vits_manipuri.py': generateCoquiVitsTtsTrainingScript({ datasetVersionCode: ver.versionCode }),
            'fetch_gcs_dataset.py': generateGcsDatasetFetchScript(),
            'requirements.txt': generatePythonRequirementsTxt(),
            'deploy-cloudrun-gcs.sh': generateCloudRunGcsDeployScript({
              projectId: process.env['GOOGLE_CLOUD_PROJECT_ID'],
              bucketName: process.env['GCS_VOICE_BUCKET'],
              sqlInstance: process.env['CLOUD_SQL_CONNECTION_NAME'],
            }),
          },
        });
      }
      if (format === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${ver.versionCode}.csv"`);
        return res.send(buildCsvManifest(exportItems));
      }
      if (format === 'colab') {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Content-Disposition', `attachment; filename="${ver.versionCode}-colab-bundle.json"`);
        return res.json(buildColabTrainingBundle({ versionCode: ver.versionCode, taskType: target, items: exportItems }));
      }
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${ver.versionCode}.jsonl"`);
      return res.send(buildJsonlManifest(exportItems));
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to export dataset.' });
    }
  });

  router.post('/voice-engine/admin/training-jobs', optionalAuth, async (req: AuthRequest, res: Response) => {
    const auth = await requireUnifiedAdmin(req, res, 'reviewer');
    if (!auth) return;

    try {
      const datasetVersionId = String(req.body?.datasetVersionId || '').trim() || null;
      const targetPlatform = ['google_colab', 'kaggle', 'cloud_gpu', 'dedicated_gpu'].includes(String(req.body?.targetPlatform))
        ? String(req.body.targetPlatform)
        : 'google_colab';
      const taskType = ['stt', 'tts', 'pronunciation'].includes(String(req.body?.taskType))
        ? String(req.body.taskType)
        : 'stt';

      const gpuConfigured = Boolean(process.env['TRAINING_WORKER_URL']);
      const jobCode = `VTJ-${taskType.toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;

      const [job] = await db
        .insert(voiceTrainingJobs)
        .values({
          jobCode,
          datasetVersionId,
          targetPlatform,
          taskType,
          status: gpuConfigured ? 'awaiting_gpu_worker' : 'manifest_ready',
          honestNotice: gpuConfigured
            ? 'External GPU worker endpoint is configured. Dispatch this manifest via your worker queue.'
            : 'No GPU worker is connected in this environment. Export the dataset manifest and run training on Google Colab, Kaggle, or a Cloud GPU instance. No training has executed.',
          createdByEmail: auth.dbUser.email,
        })
        .returning();

      await db.insert(voiceAuditLogs).values({
        actorEmail: auth.dbUser.email,
        actorRole: auth.role,
        action: 'TRAINING_JOB_MANIFEST_CREATED',
        details: `Created ${jobCode} (${taskType} -> ${targetPlatform}). Honest status: ${job.status}.`,
      });

      return res.status(201).json({ success: true, trainingJob: job });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to create training job manifest.' });
    }
  });

  // Expose safe vault existence info if needed for health checks
  router.get('/voice-engine/health', (_req, res: Response) => {
    const gcs = getGcsStorageStatus();
    res.json({
      ok: true,
      storageProvider: gcs.activeProvider,
      gcsConfigured: gcs.gcsConfigured,
      s3Configured: gcs.s3Configured,
      vaultReady: fs.existsSync(PRIVATE_VAULT_ROOT),
      gpuTrainingConnected: Boolean(process.env['TRAINING_WORKER_URL']),
      sttExternalConnected: Boolean(process.env['STT_WORKER_URL']),
      ttsExternalConnected: Boolean(process.env['TTS_WORKER_URL']),
    });
  });

  return router;
}
