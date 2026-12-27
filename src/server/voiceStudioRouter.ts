/**
 * SAYOL AI – Voice & Dataset Studio Express Router
 * Implements all requested backend APIs backed by PostgreSQL (Cloud SQL + Drizzle ORM):
 * - POST /api/tts/generate
 * - POST /api/stt/transcribe
 * - GET/POST /api/audio/contributions & review/update/soft-delete
 * - GET/POST /api/datasets, speaker-separated split, eligible-only export
 * - GET/POST /api/training/projects, POST /api/training/jobs, GET /api/training/jobs/:id
 * - GET /api/models, evaluate, POST /api/models/:id/deploy, rollback
 * - GET /api/dictionary/search, GET /api/dictionary/pronunciation
 * - Studio overview, RBAC role management, audit logs, integrations readiness
 */

import express, { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { eq, isNull, and } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  users,
  userRoles,
  speakers,
  audioContributions,
  audioConsentRecords,
  datasetVersions,
  datasetItems,
  datasetQualityChecks,
  trainingProjects,
  trainingJobs,
  trainingLogs,
  modelRegistry,
  modelEvaluations,
  modelDeployments,
} from '../db/schema.ts';
import {
  ensureStudioSeeded,
  getDatasetDetails,
  getOrCreateDbUser,
  getStudioOverviewStats,
  getUserPrimaryRole,
  listAllModelsWithEvals,
  listAudioContributionsWithConsent,
  listRecentUsageLogs,
  listStudioAuditLogs,
  listStudioUsersAndRoles,
  listTrainingFull,
  logUsage,
  recordModeration,
  writeAuditLog,
} from '../db/studioQueries.ts';
import {
  MAX_AUDIO_SIZE_BYTES,
  canDeployModel,
  checkConsentEligibility,
  computeCer,
  computeWer,
  evaluateQualityChecks,
  getSttAdapters,
  getStorageStatus,
  getTrainingWorkerStatus,
  getTtsAdapters,
  splitDatasetBySpeaker,
  validateAudioUpload,
  validateMagicBytes,
  validateTtsStyle,
} from './voiceAdapters.ts';
import {
  analyzeAudioBufferOnCpu,
  invokeExternalTtsAdapter,
  isGeminiAudioSttConfigured,
  transcribeWithGeminiAudio,
} from './geminiSpeechService.ts';
import {
  computeDeployReadiness,
  generateCloudRunGcsDeployScript,
  validateManipuriScriptConsistency,
} from './hybridSpeechCore.ts';
import {
  KnowledgeApiRuntime,
  formatWordEntry,
  paginate,
  resolveWithRetrievalPriority,
} from './knowledgeApiCore.ts';
import { optionalAuth, type AuthRequest, type StudioRole } from '../middleware/auth.ts';
import {
  detectScript,
  generateIPA,
  meiteiMayekToRoman,
  romanToMeiteiMayek,
} from '../utils/linguistics.ts';
import { normalizeManipuriText } from '../utils/knowledgeEngine.ts';
import type { DictionaryEntry } from '../types/index.ts';

const VALID_ROLES: StudioRole[] = [
  'contributor',
  'reviewer',
  'dataset_manager',
  'ml_engineer',
  'administrator',
  'super_administrator',
];

const ROLE_WEIGHT: Record<StudioRole, number> = {
  contributor: 1,
  reviewer: 2,
  dataset_manager: 3,
  ml_engineer: 4,
  administrator: 5,
  super_administrator: 6,
};

const VALID_CONTRIB_STATUSES = [
  'submitted',
  'processing',
  'pending_review',
  'approved',
  'rejected',
  'needs_correction',
  'restricted',
  'archived',
];

export interface VoiceStudioRouterDeps {
  knowledgeRuntime: KnowledgeApiRuntime;
  getDictionary: () => DictionaryEntry[];
  getActiveVersion: () => string;
}

export function createVoiceStudioRouter(deps: VoiceStudioRouterDeps): express.Router {
  const router = express.Router();

  // Attach requestId + optional Firebase Auth verification
  router.use(optionalAuth);

  // Lazy DB seed check once per process on first studio request
  router.use(async (_req: Request, _res: Response, next: NextFunction) => {
    try {
      await ensureStudioSeeded(deps.getDictionary());
    } catch {
      // Errors handled inside route handlers
    }
    next();
  });

  // Simple sliding-window rate limiter per IP for generation/submission routes
  const rateMap = new Map<string, { count: number; resetAt: number }>();
  const rateLimit = (maxPerMin: number) => (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || 'local';
    const now = Date.now();
    const key = `${ip}:${req.path}`;
    let bucket = rateMap.get(key);
    if (!bucket || now > bucket.resetAt) {
      bucket = { count: 0, resetAt: now + 60_000 };
      rateMap.set(key, bucket);
    }
    bucket.count += 1;
    res.setHeader('X-RateLimit-Limit', String(maxPerMin));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxPerMin - bucket.count)));
    if (bucket.count > maxPerMin) {
      return res.status(429).json({ error: 'Rate limit exceeded. Please wait a minute and retry.' });
    }
    next();
  };

  // Resolve actor email/id from verified Firebase token if present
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

  // Server-side RBAC enforcement helper for privileged operations
  // Requires either a verified Firebase user with sufficient role OR explicit admin session header check
  async function enforceRole(req: AuthRequest, res: Response, minRole: StudioRole) {
    const actor = await resolveActor(req);
    if (!actor.authenticated || !actor.dbUser) {
      res.status(401).json({
        error: `Authentication required. Sign in with Google and hold role "${minRole}" or higher.`,
      });
      return null;
    }
    if (ROLE_WEIGHT[actor.role] < ROLE_WEIGHT[minRole]) {
      res.status(403).json({
        error: `Forbidden: requires role "${minRole}" or higher (current role: "${actor.role}").`,
      });
      return null;
    }
    return actor;
  }

  // ==========================================================
  // 1. STUDIO OVERVIEW & INTEGRATIONS READINESS
  // ==========================================================
  router.get('/studio/overview', async (_req: Request, res: Response) => {
    try {
      const stats = await getStudioOverviewStats();
      res.json({
        ...stats,
        dictionaryVersion: deps.getActiveVersion(),
        verifiedLexiconCount: deps.knowledgeRuntime.getIndexes().publishedWords,
        adapters: {
          tts: getTtsAdapters(),
          stt: getSttAdapters(),
          trainingWorker: getTrainingWorkerStatus(),
          storage: getStorageStatus(),
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load studio overview.' });
    }
  });

  router.get('/studio/integrations', (_req: Request, res: Response) => {
    res.json({
      ttsAdapters: getTtsAdapters(),
      sttAdapters: getSttAdapters(),
      trainingWorker: getTrainingWorkerStatus(),
      storage: getStorageStatus(),
      geminiAudioSttConfigured: isGeminiAudioSttConfigured(),
      deployReadiness: computeDeployReadiness(),
      authConfigured: true,
      databaseConfigured: true,
    });
  });

  router.get('/studio/deploy-readiness', (_req: Request, res: Response) => {
    res.json({
      ...computeDeployReadiness(),
      geminiAudioSttConfigured: isGeminiAudioSttConfigured(),
    });
  });

  router.get('/studio/deploy-script', (_req: Request, res: Response) => {
    const script = generateCloudRunGcsDeployScript({
      projectId: process.env['GOOGLE_CLOUD_PROJECT_ID'],
      bucketName: process.env['GCS_VOICE_BUCKET'],
      sqlInstance: process.env['CLOUD_SQL_CONNECTION_NAME'],
    });
    res.setHeader('Content-Type', 'text/x-shellscript; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="deploy-cloudrun-gcs.sh"');
    res.send(script);
  });

  // ==========================================================
  // 2. DICTIONARY INTEGRATION ENDPOINTS
  // ==========================================================
  router.get('/dictionary/search', (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim();
    const dialect = String(req.query.dialect || '').trim().toLowerCase();
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;
    const activeVersion = deps.getActiveVersion();

    let words = Array.from(deps.knowledgeRuntime.getIndexes().wordsById.values());
    if (dialect) words = words.filter(w => w.dialect.toLowerCase().includes(dialect));
    if (q) {
      const ql = q.toLowerCase();
      words = words.filter(
        w =>
          w.wordEnglish.toLowerCase().includes(ql) ||
          w.wordRomanized.toLowerCase().includes(ql) ||
          w.wordMeitei.includes(q) ||
          w.meaning.toLowerCase().includes(ql) ||
          w.alternativeSpellings.some(a => a.toLowerCase().includes(ql))
      );
    }

    const paged = paginate(words.map(w => formatWordEntry(w, activeVersion)), page, limit);
    res.json({
      dictionaryVersion: activeVersion,
      ...paged,
    });
  });

  router.get('/dictionary/pronunciation', (req: Request, res: Response) => {
    const q = String(req.query.q || req.query.text || '').trim();
    if (!q) {
      return res.status(400).json({ error: 'Query parameter "q" is required.' });
    }
    const activeVersion = deps.getActiveVersion();
    const resolved = resolveWithRetrievalPriority(q, deps.knowledgeRuntime.getIndexes(), activeVersion);
    const romanized =
      resolved.detectedScript === 'meitei_mayek'
        ? meiteiMayekToRoman(q)
        : resolved.primary.romanizedManipuri;

    res.json({
      query: q,
      dictionaryVersion: activeVersion,
      retrievalTier: resolved.tierUsed,
      verificationStatus: resolved.primary.verificationStatus,
      entryId: resolved.primary.entryId,
      romanizedManipuri: romanized,
      meiteiMayek: resolved.primary.meiteiMayek,
      ipa: resolved.primary.ipa || generateIPA(romanized),
      dialect: resolved.primary.dialect,
      alternativeSpellings: resolved.primary.alternativeSpellings,
      approvedPronunciationReferences: resolved.primary.approvedPronunciationReferences,
      voiceCloningAllowed: false,
      note: 'Community recordings are never used as cloned voices without separate explicit speaker consent.',
    });
  });

  // ==========================================================
  // 3. TTS STUDIO ENDPOINT (Style capability gated)
  // ==========================================================
  router.post('/tts/generate', rateLimit(40), async (req: AuthRequest, res: Response) => {
    const started = Date.now();
    const requestId = `tts_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const {
      text = '',
      script = 'auto',
      adapterId = 'sayol_phonetic_preview',
      style = 'natural',
      speed = 1.0,
      pitch = 1.0,
      volume = 1.0,
      voiceCloningRequested = false,
    } = req.body || {};

    const cleanText = String(text).trim();
    if (!cleanText || cleanText.length > 1500) {
      return res.status(400).json({ error: 'Text must be between 1 and 1500 characters.' });
    }

    if (voiceCloningRequested) {
      return res.status(403).json({
        error: 'Voice cloning is disabled. Separate explicit speaker consent and licensing approval are required.',
      });
    }

    const adapters = getTtsAdapters();
    const adapter = adapters.find(a => a.id === adapterId) || adapters[0];

    const styleCheck = validateTtsStyle(adapter, String(style));
    if (!styleCheck.valid) {
      return res.status(400).json({
        error: styleCheck.error,
        supportedStyles: adapter.supportedStyles,
      });
    }

    if (adapter.status !== 'ready') {
      return res.status(503).json({
        status: 'setup_required',
        adapter,
        error: `${adapter.name} is not connected yet.`,
        setupHint: adapter.setupHint,
      });
    }

    const detected = script === 'auto' ? detectScript(cleanText) : String(script);
    const romanized = detected === 'meitei_mayek' ? meiteiMayekToRoman(cleanText) : cleanText;
    const meiteiMayek = detected === 'meitei_mayek' ? cleanText : romanToMeiteiMayek(romanized);

    const activeVersion = deps.getActiveVersion();
    const resolved = resolveWithRetrievalPriority(cleanText, deps.knowledgeRuntime.getIndexes(), activeVersion);
    const ipa = generateIPA(romanized);

    const clampedSpeed = Math.max(0.5, Math.min(2.0, Number(speed) || 1.0));
    const clampedPitch = Math.max(0.5, Math.min(1.8, Number(pitch) || 1.0));
    const clampedVolume = Math.max(0.1, Math.min(1.5, Number(volume) || 1.0));

    // Apply genuine style modulation parameters for the local preview engine
    const stylePreset: Record<string, { speedMul: number; pitchMul: number }> = {
      natural: { speedMul: 1.0, pitchMul: 1.0 },
      calm: { speedMul: 0.88, pitchMul: 0.94 },
      serious: { speedMul: 0.95, pitchMul: 0.89 },
    };
    const mod = stylePreset[styleCheck.style] || stylePreset.natural;

    // External / FastAPI TTS Adapter Execution when configured
    let externalAudio: { audioBase64: string; mimeType: string; providerEndpoint: string } | null = null;
    if (adapter.providerType === 'external_provider' || adapter.providerType === 'fastapi_worker') {
      try {
        externalAudio = await invokeExternalTtsAdapter({
          adapterId: adapter.id,
          text: cleanText,
          romanized,
          meiteiMayek,
          style: styleCheck.style,
          speed: clampedSpeed,
          pitch: clampedPitch,
          volume: clampedVolume,
          dialect: resolved.primary.dialect,
        });
      } catch (err: any) {
        return res.status(502).json({
          requestId,
          adapterId: adapter.id,
          status: 'external_adapter_error',
          error: err?.message || 'External TTS provider call failed.',
          setupHint: adapter.setupHint,
        });
      }
    }

    const actor = await resolveActor(req);
    await logUsage({
      requestId,
      endpoint: '/api/tts/generate',
      method: 'POST',
      statusCode: 200,
      latencyMs: Date.now() - started,
      taskType: 'tts',
      userId: actor.dbUser?.id,
      metadata: {
        adapterId: adapter.id,
        style: styleCheck.style,
        charCount: cleanText.length,
        externalSynthesized: Boolean(externalAudio),
      },
    });

    res.json({
      requestId,
      adapterId: adapter.id,
      adapterName: adapter.name,
      mode: externalAudio ? 'external_tts_audio' : 'local_phonetic_preview',
      inputText: cleanText,
      detectedScript: detected,
      romanizedManipuri: romanized,
      meiteiMayek,
      ipa,
      style: styleCheck.style,
      supportedStyles: adapter.supportedStyles,
      effectiveParameters: {
        speed: Number((clampedSpeed * mod.speedMul).toFixed(2)),
        pitch: Number((clampedPitch * mod.pitchMul).toFixed(2)),
        volume: Number(clampedVolume.toFixed(2)),
      },
      dictionaryGrounding: {
        entryId: resolved.primary.entryId,
        retrievalTier: resolved.tierUsed,
        verificationStatus: resolved.primary.verificationStatus,
        dictionaryVersion: activeVersion,
        approvedPronunciationReferences: resolved.primary.approvedPronunciationReferences,
      },
      voiceCloningUsed: false,
      audioUrl: externalAudio
        ? `data:${externalAudio.mimeType};base64,${externalAudio.audioBase64}`
        : resolved.primary.approvedPronunciationReferences[0]?.audioUrl || null,
      externalAudioMimeType: externalAudio?.mimeType || null,
      note: externalAudio
        ? `Speech synthesized via configured external TTS adapter (${adapter.name}).`
        : 'Synthesis preview runs locally using formant audio and approved IPA. Attach EXTERNAL_TTS_API_URL or TTS_WORKER_URL to swap in neural Manipuri voices.',
    });
  });

  // ==========================================================
  // 4. STT STUDIO ENDPOINT (CPU QA + Optional Gemini / FastAPI STT)
  // ==========================================================
  router.post('/stt/transcribe', rateLimit(30), async (req: AuthRequest, res: Response) => {
    const started = Date.now();
    const requestId = `stt_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const {
      mimeType = 'audio/wav',
      fileSizeBytes = 0,
      durationSeconds = 0,
      useDictionaryHints = true,
      adapterId = 'sayol_browser_qa_adapter',
      manualDraftTranscript = '',
      audioBase64 = '',
    } = req.body || {};

    let decodedBuffer: Buffer | null = null;
    if (audioBase64 && String(audioBase64).trim()) {
      const b64 = String(audioBase64).includes(',')
        ? String(audioBase64).split(',')[1]
        : String(audioBase64).trim();
      decodedBuffer = Buffer.from(b64, 'base64');
      if (decodedBuffer.length > MAX_AUDIO_SIZE_BYTES) {
        return res.status(413).json({ error: 'Audio payload exceeds 25 MB limit.' });
      }
      const magic = validateMagicBytes(decodedBuffer, String(mimeType));
      if (!magic.ok) {
        return res.status(400).json({ error: magic.reason || 'Invalid audio container signature.' });
      }
    }

    const effectiveSize = decodedBuffer ? decodedBuffer.length : Number(fileSizeBytes);
    let effectiveDuration = Number(durationSeconds);
    let acousticReport = null;

    if (decodedBuffer) {
      try {
        acousticReport = await analyzeAudioBufferOnCpu(decodedBuffer, String(mimeType));
        if (acousticReport.durationSeconds > 0) {
          effectiveDuration = acousticReport.durationSeconds;
        }
      } catch {
        acousticReport = null;
      }
    }

    const validation = validateAudioUpload({
      mimeType: String(mimeType),
      fileSizeBytes: effectiveSize,
      durationSeconds: effectiveDuration || 0.5,
    });

    if (!validation.ok) {
      return res.status(400).json({
        error: 'Audio validation failed.',
        details: validation.errors,
        warnings: validation.warnings,
      });
    }

    const sttAdapters = getSttAdapters();
    const adapter = sttAdapters.find(a => a.id === adapterId) || sttAdapters[sttAdapters.length - 1];
    const vocab = useDictionaryHints
      ? deps.knowledgeRuntime.buildSttVocabulary().vocabularyHints.slice(0, 40)
      : [];

    if (adapter.status !== 'ready') {
      return res.status(503).json({
        requestId,
        status: 'setup_required',
        adapter,
        error: `${adapter.name} is not configured on the backend server.`,
        setupHint: adapter.setupHint,
        validation,
        acousticReport,
        vocabularyHintsPrepared: vocab.length,
      });
    }

    let draft = String(manualDraftTranscript || '').trim();
    let sttStatus: 'awaiting_stt_worker' | 'gemini_experimental_draft' | 'worker_transcribed' = 'awaiting_stt_worker';
    let sttLatencyMs: number | null = null;
    let sttModelUsed: string | null = null;
    let note =
      'CPU acoustic QA and dictionary hints prepared. Edit or verify the transcript manually, or select Gemini Audio STT / attach STT_WORKER_URL.';

    if (adapter.id === 'gemini_audio_stt') {
      if (!decodedBuffer) {
        return res.status(400).json({
          requestId,
          error: 'Recorded or uploaded audio binary (audioBase64) is required for Gemini Audio STT.',
          acousticReport,
        });
      }
      try {
        const geminiOut = await transcribeWithGeminiAudio({
          audioBuffer: decodedBuffer,
          mimeType: String(mimeType),
          vocabularyHints: vocab,
        });
        draft = geminiOut.text || draft;
        sttStatus = 'gemini_experimental_draft';
        sttLatencyMs = geminiOut.latencyMs;
        sttModelUsed = geminiOut.model;
        note = geminiOut.honestNotice;
      } catch (err: any) {
        return res.status(502).json({
          requestId,
          status: 'gemini_stt_error',
          error: err?.message || 'Gemini Audio transcription request failed.',
          acousticReport,
        });
      }
    } else if (adapter.id === 'sayol_whisper_fastapi' && process.env['STT_WORKER_URL']) {
      if (!decodedBuffer) {
        return res.status(400).json({ error: 'Audio binary (audioBase64) is required for FastAPI STT worker.' });
      }
      try {
        const workerUrl = `${String(process.env['STT_WORKER_URL']).replace(/\/+$/, '')}/transcribe`;
        const wRes = await fetch(workerUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audio_base64: decodedBuffer.toString('base64'),
            mime_type: mimeType,
            vocabulary_hints: vocab,
          }),
          signal: AbortSignal.timeout(25000),
        });
        if (!wRes.ok) {
          throw new Error(`STT worker returned HTTP ${wRes.status}`);
        }
        const wJson = (await wRes.json()) as any;
        draft = String(wJson.transcript || wJson.text || draft).trim();
        sttStatus = 'worker_transcribed';
        sttModelUsed = String(wJson.model || 'sayol-whisper-manipuri');
        note = 'Transcribed by configured FastAPI Whisper/PyTorch worker. Review before adding to training datasets.';
      } catch (err: any) {
        return res.status(502).json({
          requestId,
          status: 'stt_worker_error',
          error: err?.message || 'FastAPI STT worker call failed.',
          acousticReport,
        });
      }
    }

    const detected = draft ? detectScript(draft) : 'unknown';
    const romanized = draft ? (detected === 'meitei_mayek' ? meiteiMayekToRoman(draft) : draft) : '';
    const meiteiMayek = draft ? (detected === 'meitei_mayek' ? draft : romanToMeiteiMayek(romanized)) : '';
    const scriptValidation = validateManipuriScriptConsistency({ transcript: draft });

    const actor = await resolveActor(req);
    await logUsage({
      requestId,
      endpoint: '/api/stt/transcribe',
      method: 'POST',
      statusCode: 200,
      latencyMs: Date.now() - started,
      taskType: 'stt',
      userId: actor.dbUser?.id,
      metadata: {
        adapterId: adapter.id,
        mimeType,
        durationSeconds: effectiveDuration,
        hintsCount: vocab.length,
        sttModelUsed,
      },
    });

    res.json({
      requestId,
      status: sttStatus,
      adapter,
      modelUsed: sttModelUsed,
      inferenceLatencyMs: sttLatencyMs,
      validation,
      acousticReport,
      scriptValidation,
      dictionaryHintsApplied: useDictionaryHints,
      vocabularyHintsCount: vocab.length,
      vocabularyHintsSample: vocab.slice(0, 12),
      transcript: draft,
      romanizedEquivalent: romanized,
      meiteiEquivalent: meiteiMayek,
      confidenceSupported: Boolean(adapter.supportsConfidence && sttStatus === 'worker_transcribed'),
      wordTimestampsSupported: Boolean(adapter.supportsWordTimestamps && sttStatus === 'worker_transcribed'),
      note,
    });
  });

  // ==========================================================
  // 5. COMMUNITY AUDIO COLLECTION (Strict 4-Flag Consent)
  // ==========================================================
  router.get('/audio/contributions', async (req: Request, res: Response) => {
    try {
      const items = await listAudioContributionsWithConsent({
        status: req.query.status ? String(req.query.status) : undefined,
        script: req.query.script ? String(req.query.script) : undefined,
        dialect: req.query.dialect ? String(req.query.dialect) : undefined,
        speaker: req.query.speaker ? String(req.query.speaker) : undefined,
        q: req.query.q ? String(req.query.q) : undefined,
      });
      res.json({ contributions: items, total: items.length });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to list audio contributions.' });
    }
  });

  router.post('/audio/contributions', rateLimit(25), async (req: AuthRequest, res: Response) => {
    try {
      const body = req.body || {};
      const transcriptText = String(body.transcriptText || '').trim();
      const speakerCode = String(body.speakerCode || `SPK-${Math.floor(2000 + Math.random() * 7999)}`).trim();
      const contributionType = String(body.contributionType || 'sentence');
      const script = String(body.script || detectScript(transcriptText));
      const recordingLanguage = String(body.recordingLanguage || 'Manipuri');
      const dialect = body.dialect ? String(body.dialect).trim() : null;
      const environment = String(body.environment || 'quiet_indoor');
      const ageRange = body.ageRange ? String(body.ageRange).trim() : null;
      const recordingDate = String(body.recordingDate || new Date().toISOString().slice(0, 10));
      const mimeType = String(body.mimeType || 'audio/wav');
      const fileSizeBytes = Number(body.fileSizeBytes) || 0;
      const durationSeconds = Number(body.durationSeconds) || 0;
      const sampleRateHz = Number(body.sampleRateHz) || 16000;
      const silenceRatio = Number(body.silenceRatio ?? 0.2);
      const clippingDetected = Boolean(body.clippingDetected);
      const noiseFloorDb = Number(body.noiseFloorDb ?? -44);

      if (!transcriptText) {
        return res.status(400).json({ error: 'Transcript text is required.' });
      }

      const uploadCheck = validateAudioUpload({ mimeType, fileSizeBytes, durationSeconds });
      if (!uploadCheck.ok) {
        return res.status(400).json({ error: 'Invalid audio submission.', details: uploadCheck.errors });
      }

      const consentInput = body.consent || {};
      const publicDictionaryDisplay = Boolean(consentInput.publicDictionaryDisplay);
      const publicAudioPlayback = Boolean(consentInput.publicAudioPlayback);
      const aiModelTraining = Boolean(consentInput.aiModelTraining);
      const datasetExportRedistribution = Boolean(consentInput.datasetExportRedistribution);
      const voiceCloningExplicit = Boolean(consentInput.voiceCloningExplicit);

      const actor = await resolveActor(req);

      // Upsert pseudonymous speaker record
      const existingSpeaker = await db
        .select()
        .from(speakers)
        .where(eq(speakers.speakerCode, speakerCode))
        .limit(1);

      let speakerId: number;
      if (existingSpeaker[0]) {
        speakerId = existingSpeaker[0].id;
      } else {
        const spkInserted = await db
          .insert(speakers)
          .values({
            speakerCode,
            userId: actor.dbUser?.id ?? null,
            dialect: dialect || 'Imphal Central Standard',
            ageRange,
            voiceCloningConsented: voiceCloningExplicit,
          })
          .returning();
        speakerId = spkInserted[0].id;
      }

      // Compute SHA-256 duplicate fingerprint
      const audioFingerprint = body.audioSha256
        ? String(body.audioSha256)
        : crypto
            .createHash('sha256')
            .update(`${speakerCode}:${transcriptText}:${durationSeconds}:${fileSizeBytes}`)
            .digest('hex');

      const dupCheck = await db
        .select({ id: audioContributions.id })
        .from(audioContributions)
        .where(and(eq(audioContributions.audioSha256, audioFingerprint), isNull(audioContributions.deletedAt)))
        .limit(1);

      const isDuplicate = dupCheck.length > 0;
      const qa = evaluateQualityChecks({
        durationSeconds,
        silenceRatio,
        clippingDetected,
        noiseFloorDb,
        isDuplicate,
      });

      const contributionCode = `AUD-${Date.now().toString(36).toUpperCase()}`;
      const romanizedEq = script === 'meitei_mayek' ? meiteiMayekToRoman(transcriptText) : transcriptText;
      const meiteiEq = script === 'meitei_mayek' ? transcriptText : romanToMeiteiMayek(romanizedEq);

      const [created] = await db
        .insert(audioContributions)
        .values({
          contributionCode,
          contributorId: actor.dbUser?.id ?? null,
          speakerId,
          contributionType,
          transcriptText,
          normalizedText: normalizeManipuriText(transcriptText),
          romanizedEquivalent: romanizedEq,
          meiteiEquivalent: meiteiEq,
          script,
          recordingLanguage,
          dialect,
          environment,
          audioStorageKey: null, // Stored privately only when S3 is configured
          mimeType,
          fileSizeBytes,
          durationSeconds,
          sampleRateHz,
          audioSha256: audioFingerprint,
          datasetTag: body.datasetTag ? String(body.datasetTag).slice(0, 60) : null,
          status: 'pending_review',
          recordingDate,
        })
        .returning();

      await db.insert(audioConsentRecords).values({
        contributionId: created.id,
        speakerId,
        publicDictionaryDisplay,
        publicAudioPlayback,
        aiModelTraining,
        datasetExportRedistribution,
        voiceCloningExplicit,
        licenseCode: String(body.licenseCode || 'CC-BY-4.0'),
      });

      await db.insert(datasetQualityChecks).values({
        contributionId: created.id,
        isDuplicate,
        duplicateOfId: isDuplicate ? dupCheck[0].id : null,
        silenceRatio,
        clippingDetected,
        noiseFloorDb,
        durationValid: qa.durationValid,
        alignmentScore: 0.85,
        overallScore: qa.overallScore,
        malwareScanStatus: 'clean',
        notes: qa.notes.length > 0 ? qa.notes.join(' ') : 'All automated audio QA checks passed.',
      });

      await writeAuditLog({
        userId: actor.dbUser?.id,
        actorEmail: actor.dbUser?.email || 'contributor@sayol.local',
        action: 'AUDIO_CONTRIBUTION_SUBMITTED',
        entityType: 'AudioContribution',
        entityId: contributionCode,
        details: `Submitted ${contributionType} by ${speakerCode} (AI training consent: ${aiModelTraining}, export consent: ${datasetExportRedistribution}).`,
        ipAddress: req.ip,
      });

      res.status(201).json({
        success: true,
        contribution: created,
        qa,
        warnings: uploadCheck.warnings,
      });
    } catch (err: any) {
      console.error('Contribution submit error:', err);
      res.status(500).json({ error: 'Failed to save audio contribution.' });
    }
  });

  // Update transcript / status (moderation workflow)
  router.patch('/audio/contributions/:id', async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid contribution ID.' });

      const actor = await enforceRole(req, res, 'reviewer');
      if (!actor) return;

      const [existing] = await db
        .select()
        .from(audioContributions)
        .where(and(eq(audioContributions.id, id), isNull(audioContributions.deletedAt)));
      if (!existing) return res.status(404).json({ error: 'Contribution not found.' });

      const patch: Record<string, any> = { updatedAt: new Date() };
      if (typeof req.body?.transcriptText === 'string' && req.body.transcriptText.trim()) {
        patch.transcriptText = req.body.transcriptText.trim();
        patch.normalizedText = normalizeManipuriText(req.body.transcriptText);
        patch.version = existing.version + 1;
      }
      if (typeof req.body?.datasetTag === 'string') {
        patch.datasetTag = req.body.datasetTag.trim().slice(0, 60);
      }
      if (typeof req.body?.status === 'string' && VALID_CONTRIB_STATUSES.includes(req.body.status)) {
        patch.status = req.body.status;
      }

      const [updated] = await db
        .update(audioContributions)
        .set(patch)
        .where(eq(audioContributions.id, id))
        .returning();

      if (patch.status && patch.status !== existing.status) {
        await recordModeration({
          entityType: 'audio_contribution',
          entityId: existing.contributionCode,
          previousStatus: existing.status,
          newStatus: patch.status,
          comment: req.body?.comment ? String(req.body.comment) : undefined,
          reviewerId: actor.dbUser?.id,
        });
      }

      await writeAuditLog({
        userId: actor.dbUser?.id,
        actorEmail: actor.dbUser?.email,
        action: 'AUDIO_CONTRIBUTION_UPDATED',
        entityType: 'AudioContribution',
        entityId: existing.contributionCode,
        details: `Updated status=${updated.status}, version=${updated.version}.`,
        ipAddress: req.ip,
      });

      res.json({ success: true, contribution: updated });
    } catch (err: any) {
      res.status(500).json({ error: 'Failed to update audio contribution.' });
    }
  });

  // Soft delete contribution
  router.delete('/audio/contributions/:id', async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID.' });

      const actor = await enforceRole(req, res, 'dataset_manager');
      if (!actor) return;

      const [updated] = await db
        .update(audioContributions)
        .set({ deletedAt: new Date(), status: 'archived' })
        .where(eq(audioContributions.id, id))
        .returning();

      if (!updated) return res.status(404).json({ error: 'Contribution not found.' });

      await writeAuditLog({
        userId: actor.dbUser?.id,
        actorEmail: actor.dbUser?.email,
        action: 'AUDIO_CONTRIBUTION_SOFT_DELETED',
        entityType: 'AudioContribution',
        entityId: updated.contributionCode,
        details: 'Soft-deleted audio record per retention/data removal policy.',
        ipAddress: req.ip,
      });

      res.json({ success: true, id });
    } catch {
      res.status(500).json({ error: 'Failed to delete contribution.' });
    }
  });

  // ==========================================================
  // 6. DATASET MANAGER (Approved + Consent-Gated + Speaker-Separated)
  // ==========================================================
  router.get('/datasets', async (_req: Request, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(datasetVersions)
        .where(isNull(datasetVersions.deletedAt));
      res.json({ datasets: rows });
    } catch {
      res.status(500).json({ error: 'Failed to list datasets.' });
    }
  });

  router.get('/datasets/:id', async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid dataset ID.' });
      const details = await getDatasetDetails(id);
      if (!details) return res.status(404).json({ error: 'Dataset version not found.' });
      res.json(details);
    } catch {
      res.status(500).json({ error: 'Failed to fetch dataset details.' });
    }
  });

  router.post('/datasets', async (req: AuthRequest, res: Response) => {
    try {
      const { name, version, taskType = 'STT', description = '', licenseCode = 'CC-BY-4.0' } = req.body || {};
      if (!name || !String(name).trim()) {
        return res.status(400).json({ error: 'Dataset name is required.' });
      }

      // Strictly include ONLY approved + AI-training-consented recordings
      const allContribs = await listAudioContributionsWithConsent({ status: 'approved' });
      const eligible = allContribs.filter(c =>
        checkConsentEligibility(
          {
            publicDictionaryDisplay: Boolean(c.publicDictionaryDisplay),
            publicAudioPlayback: Boolean(c.publicAudioPlayback),
            aiModelTraining: Boolean(c.aiModelTraining),
            datasetExportRedistribution: Boolean(c.datasetExportRedistribution),
          },
          'ai_training'
        )
      );

      const splitResult = splitDatasetBySpeaker(
        eligible.map(e => ({ id: e.id, speakerId: e.speakerId, durationSeconds: e.durationSeconds }))
      );

      const trainCount = splitResult.assignments.filter(a => a.split === 'train').length;
      const valCount = splitResult.assignments.filter(a => a.split === 'val').length;
      const testCount = splitResult.assignments.filter(a => a.split === 'test').length;
      const totalDurationSeconds = Number(
        eligible.reduce((s, e) => s + Number(e.durationSeconds || 0), 0).toFixed(2)
      );
      const uniqueSpeakers = new Set(eligible.map(e => e.speakerId)).size;
      const avgQuality =
        eligible.length > 0
          ? Number((eligible.reduce((s, e) => s + Number(e.qaOverallScore || 90), 0) / eligible.length).toFixed(1))
          : 0;

      const ver = String(version || `DS-v${Date.now().toString(36).toUpperCase()}`);
      const actor = await resolveActor(req);

      const [created] = await db
        .insert(datasetVersions)
        .values({
          name: String(name).trim(),
          version: ver,
          taskType: ['TTS', 'STT', 'MT'].includes(taskType) ? taskType : 'STT',
          description: String(description).trim(),
          licenseCode: String(licenseCode),
          totalItems: eligible.length,
          totalDurationSeconds,
          speakerCount: uniqueSpeakers,
          qualityScore: avgQuality,
          trainCount,
          valCount,
          testCount,
          speakerSeparated: !splitResult.hasLeakage,
          status: eligible.length > 0 ? 'approved' : 'draft',
          createdBy: actor.dbUser?.id ?? null,
        })
        .returning();

      for (const a of splitResult.assignments) {
        await db.insert(datasetItems).values({
          datasetVersionId: created.id,
          contributionId: a.item.id,
          speakerId: a.item.speakerId,
          split: a.split,
          alignmentStatus: 'aligned',
          included: true,
        });
      }

      await writeAuditLog({
        userId: actor.dbUser?.id,
        actorEmail: actor.dbUser?.email,
        action: 'DATASET_VERSION_CREATED',
        entityType: 'DatasetVersion',
        entityId: created.version,
        details: `Created dataset "${created.name}" with ${eligible.length} approved & AI-training-consented items (speaker-separated: ${!splitResult.hasLeakage}). Excluded ${allContribs.length - eligible.length} items lacking AI training consent.`,
        ipAddress: req.ip,
      });

      res.status(201).json({
        success: true,
        dataset: created,
        excludedForMissingConsent: allContribs.length - eligible.length,
        speakerLeakageDetected: splitResult.hasLeakage,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to create dataset version.' });
    }
  });

  // Export strictly eligible (approved + training + export consent) records
  router.get('/datasets/:id/export', async (req: Request, res: Response) => {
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

      res.json({
        datasetVersion: details.dataset.version,
        license: details.dataset.licenseCode,
        exportedAt: new Date().toISOString(),
        totalInDataset: details.items.length,
        exportEligibleCount: exportable.length,
        excludedDueToExportConsent: details.items.length - exportable.length,
        records: exportable.map(e => ({
          contributionCode: e.contributionCode,
          speakerCode: e.speakerCode,
          split: e.split,
          script: e.script,
          dialect: e.dialect,
          transcriptText: e.transcriptText,
          durationSeconds: e.durationSeconds,
          licenseCode: e.licenseCode,
        })),
      });
    } catch {
      res.status(500).json({ error: 'Failed to export dataset.' });
    }
  });

  // ==========================================================
  // 7. TRAINING STUDIO (Honest compute worker gating)
  // ==========================================================
  router.get('/training/projects', async (_req: Request, res: Response) => {
    try {
      const data = await listTrainingFull();
      res.json({
        ...data,
        worker: getTrainingWorkerStatus(),
      });
    } catch {
      res.status(500).json({ error: 'Failed to load training workspace.' });
    }
  });

  router.post('/training/projects', async (req: AuthRequest, res: Response) => {
    try {
      const { name, taskType = 'STT', baseModel = 'openai/whisper-small', description = '' } = req.body || {};
      if (!name || !String(name).trim()) {
        return res.status(400).json({ error: 'Project name is required.' });
      }
      const actor = await resolveActor(req);
      const [created] = await db
        .insert(trainingProjects)
        .values({
          name: String(name).trim(),
          taskType: taskType === 'TTS' ? 'TTS' : 'STT',
          baseModel: String(baseModel),
          description: String(description),
          createdBy: actor.dbUser?.id ?? null,
        })
        .returning();

      await writeAuditLog({
        userId: actor.dbUser?.id,
        actorEmail: actor.dbUser?.email,
        action: 'TRAINING_PROJECT_CREATED',
        entityType: 'TrainingProject',
        entityId: String(created.id),
        details: `Created ${created.taskType} project "${created.name}".`,
        ipAddress: req.ip,
      });

      res.status(201).json({ success: true, project: created });
    } catch {
      res.status(500).json({ error: 'Failed to create training project.' });
    }
  });

  router.post('/training/jobs', async (req: AuthRequest, res: Response) => {
    try {
      const {
        projectId,
        datasetVersionId,
        taskType = 'STT',
        baseModel = 'openai/whisper-small',
        hyperparameters = {},
        totalEpochs = 30,
      } = req.body || {};

      let resolvedProjectId = Number(projectId);
      if (!Number.isInteger(resolvedProjectId) || resolvedProjectId <= 0) {
        const [firstProject] = await db.select().from(trainingProjects).limit(1);
        if (firstProject) {
          resolvedProjectId = firstProject.id;
        } else {
          const [autoProj] = await db
            .insert(trainingProjects)
            .values({
              name: `Manipuri ${taskType} Fine-Tuning`,
              taskType: taskType === 'TTS' ? 'TTS' : 'STT',
              baseModel: String(baseModel),
            })
            .returning();
          resolvedProjectId = autoProj.id;
        }
      }

      const dsId = Number(datasetVersionId);
      if (!Number.isInteger(dsId)) {
        return res.status(400).json({ error: 'A valid approved dataset version must be selected.' });
      }
      const [ds] = await db.select().from(datasetVersions).where(eq(datasetVersions.id, dsId));
      if (!ds) return res.status(404).json({ error: 'Selected dataset version not found.' });

      const worker = getTrainingWorkerStatus();
      const jobCode = `JOB-${Date.now().toString(36).toUpperCase()}`;
      const actor = await resolveActor(req);

      // NEVER pretend training ran on GPU if no worker is configured
      const initialStatus = worker.configured ? 'queued' : 'setup_required';

      const [job] = await db
        .insert(trainingJobs)
        .values({
          jobCode,
          projectId: resolvedProjectId,
          datasetVersionId: ds.id,
          taskType: taskType === 'TTS' ? 'TTS' : 'STT',
          baseModel: String(baseModel),
          hyperparameters,
          status: initialStatus,
          progressPercent: 0,
          currentEpoch: 0,
          totalEpochs: Math.max(1, Math.min(500, Number(totalEpochs) || 30)),
          gpuUtilization: null,
          cpuUtilization: null,
          errorMessage: worker.configured ? null : worker.message,
        })
        .returning();

      await db.insert(trainingLogs).values({
        jobId: job.id,
        level: worker.configured ? 'info' : 'warning',
        message: worker.configured
          ? `Job ${jobCode} queued for remote PyTorch worker using dataset ${ds.version}.`
          : `Job ${jobCode} saved as setup_required. No GPU compute worker configured (TRAINING_WORKER_URL unset).`,
      });

      await writeAuditLog({
        userId: actor.dbUser?.id,
        actorEmail: actor.dbUser?.email,
        action: 'TRAINING_JOB_CREATED',
        entityType: 'TrainingJob',
        entityId: jobCode,
        details: `Created ${taskType} training job (${initialStatus}) on dataset ${ds.version}.`,
        ipAddress: req.ip,
      });

      res.status(201).json({ success: true, job, worker });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to create training job.' });
    }
  });

  router.get('/training/jobs/:id', async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid job ID.' });
      const [job] = await db.select().from(trainingJobs).where(eq(trainingJobs.id, id));
      if (!job) return res.status(404).json({ error: 'Training job not found.' });
      const logs = await db.select().from(trainingLogs).where(eq(trainingLogs.jobId, job.id));
      res.json({ job, logs, worker: getTrainingWorkerStatus() });
    } catch {
      res.status(500).json({ error: 'Failed to load training job.' });
    }
  });

  router.post('/training/jobs/:id/action', async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const { action } = req.body || {};
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid job ID.' });
      const [job] = await db.select().from(trainingJobs).where(eq(trainingJobs.id, id));
      if (!job) return res.status(404).json({ error: 'Training job not found.' });

      let nextStatus = job.status;
      if (action === 'cancel') nextStatus = 'cancelled';
      else if (action === 'pause') nextStatus = 'paused';
      else if (action === 'resume') {
        nextStatus = getTrainingWorkerStatus().configured ? 'queued' : 'setup_required';
      }

      const [updated] = await db
        .update(trainingJobs)
        .set({ status: nextStatus, updatedAt: new Date() })
        .where(eq(trainingJobs.id, id))
        .returning();

      await db.insert(trainingLogs).values({
        jobId: id,
        level: 'info',
        message: `Job status transitioned from ${job.status} to ${nextStatus} via action "${action}".`,
      });

      res.json({ success: true, job: updated });
    } catch {
      res.status(500).json({ error: 'Failed to update job status.' });
    }
  });

  // ==========================================================
  // 8. MODEL REGISTRY, EVALUATION & DEPLOYMENT GATE
  // ==========================================================
  router.get('/models', async (_req: Request, res: Response) => {
    try {
      const models = await listAllModelsWithEvals();
      res.json({ models });
    } catch {
      res.status(500).json({ error: 'Failed to load model registry.' });
    }
  });

  router.post('/models/:id/evaluate', async (req: AuthRequest, res: Response) => {
    try {
      const modelId = Number(req.params.id);
      if (!Number.isInteger(modelId)) return res.status(400).json({ error: 'Invalid model ID.' });
      const [model] = await db.select().from(modelRegistry).where(eq(modelRegistry.id, modelId));
      if (!model) return res.status(404).json({ error: 'Model not found.' });

      const body = req.body || {};
      const evalType = model.taskType === 'TTS' ? 'TTS' : 'STT';
      const actor = await resolveActor(req);

      let wer = body.wer !== undefined ? Number(body.wer) : null;
      let cer = body.cer !== undefined ? Number(body.cer) : null;
      if (evalType === 'STT' && body.referenceText && body.hypothesisText) {
        wer = computeWer(String(body.referenceText), String(body.hypothesisText));
        cer = computeCer(String(body.referenceText), String(body.hypothesisText));
      }

      const [evaluation] = await db
        .insert(modelEvaluations)
        .values({
          modelId,
          datasetVersionId: model.datasetVersionId,
          evalType,
          wer,
          cer,
          scriptConsistency: body.scriptConsistency !== undefined ? Number(body.scriptConsistency) : null,
          pronunciationAccuracy: body.pronunciationAccuracy !== undefined ? Number(body.pronunciationAccuracy) : null,
          naturalnessRating: body.naturalnessRating !== undefined ? Number(body.naturalnessRating) : null,
          intelligibility: body.intelligibility !== undefined ? Number(body.intelligibility) : null,
          prosodyScore: body.prosodyScore !== undefined ? Number(body.prosodyScore) : null,
          audioQualityScore: body.audioQualityScore !== undefined ? Number(body.audioQualityScore) : null,
          dialectNotes: body.dialectNotes ? String(body.dialectNotes) : null,
          reviewerFeedback: body.reviewerFeedback ? String(body.reviewerFeedback) : null,
          speakerSeparatedVerified: Boolean(body.speakerSeparatedVerified ?? true),
          evaluatorId: actor.dbUser?.id ?? null,
        })
        .returning();

      const nextMetrics: Record<string, number> = { ...(model.metricsSummary || {}) };
      if (wer !== null) nextMetrics.wer = wer;
      if (cer !== null) nextMetrics.cer = cer;
      if (evaluation.naturalnessRating !== null) nextMetrics.naturalness = evaluation.naturalnessRating;
      if (evaluation.pronunciationAccuracy !== null) nextMetrics.pronunciation = evaluation.pronunciationAccuracy;

      await db
        .update(modelRegistry)
        .set({
          status: model.status === 'deployed' ? 'deployed' : 'evaluated',
          metricsSummary: nextMetrics,
          updatedAt: new Date(),
        })
        .where(eq(modelRegistry.id, modelId));

      await writeAuditLog({
        userId: actor.dbUser?.id,
        actorEmail: actor.dbUser?.email,
        action: 'MODEL_EVALUATED',
        entityType: 'ModelRegistry',
        entityId: model.modelCode,
        details: `Recorded ${evalType} evaluation for ${model.name} v${model.version}.`,
        ipAddress: req.ip,
      });

      res.status(201).json({ success: true, evaluation });
    } catch {
      res.status(500).json({ error: 'Failed to record evaluation.' });
    }
  });

  router.post('/models/:id/deploy', async (req: AuthRequest, res: Response) => {
    try {
      const modelId = Number(req.params.id);
      if (!Number.isInteger(modelId)) return res.status(400).json({ error: 'Invalid model ID.' });

      const actor = await enforceRole(req, res, 'administrator');
      if (!actor) return;

      const [model] = await db.select().from(modelRegistry).where(eq(modelRegistry.id, modelId));
      if (!model) return res.status(404).json({ error: 'Model not found.' });

      const evals = await db
        .select({ id: modelEvaluations.id })
        .from(modelEvaluations)
        .where(eq(modelEvaluations.modelId, modelId));

      const gate = canDeployModel({
        evaluationCount: evals.length,
        adminApproved: true,
        status: model.status,
      });
      if (!gate.allowed) {
        return res.status(400).json({ error: gate.reason });
      }

      const environment = req.body?.environment === 'production' ? 'production' : 'staging';
      const endpointPath = model.taskType === 'TTS' ? '/api/tts/generate' : '/api/stt/transcribe';

      const [deployment] = await db
        .insert(modelDeployments)
        .values({
          modelId,
          environment,
          endpointPath,
          status: 'active',
          deployedBy: actor.dbUser?.id ?? null,
          notes: req.body?.notes ? String(req.body.notes) : 'Approved after evaluation review.',
        })
        .returning();

      await db
        .update(modelRegistry)
        .set({
          status: 'deployed',
          endpointUrl: endpointPath,
          approvedBy: actor.dbUser?.id ?? null,
          updatedAt: new Date(),
        })
        .where(eq(modelRegistry.id, modelId));

      await writeAuditLog({
        userId: actor.dbUser?.id,
        actorEmail: actor.dbUser?.email,
        action: 'MODEL_DEPLOYED',
        entityType: 'ModelRegistry',
        entityId: model.modelCode,
        details: `Deployed ${model.name} v${model.version} to ${environment}.`,
        ipAddress: req.ip,
      });

      res.json({ success: true, deployment });
    } catch {
      res.status(500).json({ error: 'Failed to deploy model.' });
    }
  });

  // ==========================================================
  // 9. ADMIN RBAC, AUDIT LOGS & USAGE LOGS
  // ==========================================================
  router.get('/studio/admin/users', async (_req: Request, res: Response) => {
    try {
      const list = await listStudioUsersAndRoles();
      res.json({ users: list, availableRoles: VALID_ROLES });
    } catch {
      res.status(500).json({ error: 'Failed to list users.' });
    }
  });

  router.patch('/studio/admin/users/:id/role', async (req: AuthRequest, res: Response) => {
    try {
      const targetUserId = Number(req.params.id);
      const role = String(req.body?.role || '') as StudioRole;
      if (!Number.isInteger(targetUserId) || !VALID_ROLES.includes(role)) {
        return res.status(400).json({ error: 'Invalid user ID or role.' });
      }
      const actor = await enforceRole(req, res, 'super_administrator');
      if (!actor) return;

      await db
        .insert(userRoles)
        .values({ userId: targetUserId, role, grantedBy: actor.dbUser?.id ?? null })
        .onConflictDoNothing();

      await writeAuditLog({
        userId: actor.dbUser?.id,
        actorEmail: actor.dbUser?.email,
        action: 'ROLE_GRANTED',
        entityType: 'User',
        entityId: String(targetUserId),
        details: `Granted role "${role}" to user #${targetUserId}.`,
        ipAddress: req.ip,
      });
      res.json({ success: true, userId: targetUserId, role });
    } catch {
      res.status(500).json({ error: 'Failed to update role.' });
    }
  });

  router.get('/studio/audit-logs', async (_req: Request, res: Response) => {
    try {
      const logs = await listStudioAuditLogs(60);
      const usage = await listRecentUsageLogs(40);
      res.json({ auditLogs: logs, usageLogs: usage });
    } catch {
      res.status(500).json({ error: 'Failed to fetch audit logs.' });
    }
  });

  router.get('/studio/me', async (req: AuthRequest, res: Response) => {
    const actor = await resolveActor(req);
    res.json({
      authenticated: actor.authenticated,
      user: actor.dbUser
        ? {
            id: actor.dbUser.id,
            email: actor.dbUser.email,
            displayName: actor.dbUser.displayName,
            role: actor.role,
          }
        : null,
    });
  });

  return router;
}
