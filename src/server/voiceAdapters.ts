/**
 * SAYOL AI – Voice & Dataset Studio Core Adapters & Pure Domain Logic
 * Provides modular, swappable TTS/STT/Training worker adapters,
 * strict 4-flag consent enforcement, audio QA checks, speaker-separated
 * dataset splitting, and WER/CER evaluation calculators.
 */

import crypto from 'crypto';

export type SpeechStyle =
  | 'natural'
  | 'happy'
  | 'sad'
  | 'excited'
  | 'calm'
  | 'serious'
  | 'whispering'
  | 'laughing'
  | 'storytelling';

export interface TtsModelAdapter {
  id: string;
  name: string;
  providerType: 'local_preview' | 'fastapi_worker' | 'external_provider';
  status: 'ready' | 'setup_required';
  supportedScripts: ('romanized' | 'meitei_mayek' | 'english')[];
  supportedStyles: SpeechStyle[]; // ONLY styles genuinely supported by this model
  supportsVoiceCloning: boolean;
  setupHint: string;
}

export interface SttModelAdapter {
  id: string;
  name: string;
  providerType: 'browser_preview' | 'fastapi_worker' | 'external_provider';
  status: 'ready' | 'setup_required';
  supportsWordTimestamps: boolean;
  supportsConfidence: boolean;
  setupHint: string;
}

export function getTtsAdapters(env: Record<string, string | undefined> = process.env): TtsModelAdapter[] {
  const fastapiReady = Boolean(env['TTS_WORKER_URL']);
  const externalReady = Boolean(env['EXTERNAL_TTS_API_URL'] && env['EXTERNAL_TTS_API_KEY']);

  return [
    {
      id: 'sayol_phonetic_preview',
      name: 'SAYOL Formant Preview (Local Browser)',
      providerType: 'local_preview',
      status: 'ready',
      supportedScripts: ['romanized', 'meitei_mayek'],
      // Only genuinely modulated styles (rate/pitch contour adjustments)
      supportedStyles: ['natural', 'calm', 'serious'],
      supportsVoiceCloning: false,
      setupHint: 'Built-in phonetic preview using approved dictionary IPA. Replace with FastAPI neural TTS for expressive human-quality speech.',
    },
    {
      id: 'sayol_vits_fastapi',
      name: 'SAYOL Manipuri VITS / FastSpeech (Self-Hosted)',
      providerType: 'fastapi_worker',
      status: fastapiReady ? 'ready' : 'setup_required',
      supportedScripts: ['romanized', 'meitei_mayek'],
      supportedStyles: ['natural', 'happy', 'sad', 'excited', 'calm', 'serious', 'storytelling'],
      supportsVoiceCloning: false,
      setupHint: 'Configure TTS_WORKER_URL pointing to your Python FastAPI PyTorch TTS server.',
    },
    {
      id: 'external_tts_provider',
      name: 'Authorized External Expressive TTS Provider',
      providerType: 'external_provider',
      status: externalReady ? 'ready' : 'setup_required',
      supportedScripts: ['romanized', 'meitei_mayek', 'english'],
      supportedStyles: ['natural', 'happy', 'sad', 'excited', 'calm', 'serious', 'whispering', 'laughing', 'storytelling'],
      supportsVoiceCloning: false,
      setupHint: 'Configure EXTERNAL_TTS_API_URL and EXTERNAL_TTS_API_KEY on the backend server only.',
    },
  ];
}

export function getSttAdapters(env: Record<string, string | undefined> = process.env): SttModelAdapter[] {
  const fastapiReady = Boolean(env['STT_WORKER_URL']);
  const geminiKey = String(env['GEMINI_API_KEY'] || '').trim();
  const geminiReady = Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY');
  return [
    {
      id: 'gemini_audio_stt',
      name: 'Gemini Audio STT (Optional Experimental Draft)',
      providerType: 'external_provider',
      status: geminiReady ? 'ready' : 'setup_required',
      supportsWordTimestamps: false,
      supportsConfidence: false,
      setupHint: geminiReady
        ? 'Uses gemini-3.5-transcribe server-side for experimental Manipuri speech drafts. Always verify & edit output before saving to dataset.'
        : 'Set GEMINI_API_KEY on the server to enable optional Gemini Audio STT transcription drafts.',
    },
    {
      id: 'sayol_whisper_fastapi',
      name: 'SAYOL Whisper-Manipuri (Self-Hosted FastAPI)',
      providerType: 'fastapi_worker',
      status: fastapiReady ? 'ready' : 'setup_required',
      supportsWordTimestamps: true,
      supportsConfidence: true,
      setupHint: 'Set STT_WORKER_URL on the server to connect your FFmpeg + Whisper/PyTorch inference service.',
    },
    {
      id: 'sayol_browser_qa_adapter',
      name: 'CPU Audio Intake & Dictionary Hint Validator',
      providerType: 'browser_preview',
      status: 'ready',
      supportsWordTimestamps: false,
      supportsConfidence: false,
      setupHint: 'Validates audio format, SNR, clipping, duration, and supplies optional approved dictionary vocabulary hints without forcing matches.',
    },
  ];
}

export function getTrainingWorkerStatus(env: Record<string, string | undefined> = process.env) {
  const configured = Boolean(env['TRAINING_WORKER_URL']);
  return {
    configured,
    status: configured ? 'connected' : 'setup_required',
    workerType: 'external_fastapi_pytorch_worker',
    gpuAvailable: configured ? null : false,
    message: configured
      ? 'External training worker endpoint configured.'
      : 'No GPU training worker is configured. Set TRAINING_WORKER_URL on the backend server to dispatch PyTorch TTS/STT training jobs. Jobs created here are saved in PostgreSQL as setup_required.',
  };
}

export function getStorageStatus(env: Record<string, string | undefined> = process.env) {
  const configured = Boolean(env['S3_BUCKET'] && env['S3_ENDPOINT']);
  return {
    configured,
    status: configured ? 'connected' : 'setup_required',
    provider: 'S3-Compatible Private Object Storage',
    message: configured
      ? 'Private S3-compatible bucket configured for short-lived signed URLs.'
      : 'Set S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, and S3_SECRET_KEY on the server for private audio object storage.',
  };
}

export function validateTtsStyle(adapter: TtsModelAdapter, requestedStyle: string): {
  valid: boolean;
  style: SpeechStyle;
  error?: string;
} {
  const clean = requestedStyle.trim().toLowerCase() as SpeechStyle;
  if (!adapter.supportedStyles.includes(clean)) {
    return {
      valid: false,
      style: 'natural',
      error: `Style "${requestedStyle}" is not supported by ${adapter.name}. Supported styles: ${adapter.supportedStyles.join(', ')}.`,
    };
  }
  return { valid: true, style: clean };
}

export interface ConsentFlags {
  publicDictionaryDisplay: boolean;
  publicAudioPlayback: boolean;
  aiModelTraining: boolean;
  datasetExportRedistribution: boolean;
  voiceCloningExplicit?: boolean;
}

export function checkConsentEligibility(
  consent: ConsentFlags,
  purpose: 'dictionary_display' | 'public_playback' | 'ai_training' | 'dataset_export' | 'voice_cloning'
): boolean {
  switch (purpose) {
    case 'dictionary_display':
      return Boolean(consent.publicDictionaryDisplay);
    case 'public_playback':
      return Boolean(consent.publicAudioPlayback);
    case 'ai_training':
      return Boolean(consent.aiModelTraining);
    case 'dataset_export':
      return Boolean(consent.aiModelTraining && consent.datasetExportRedistribution);
    case 'voice_cloning':
      return Boolean(consent.voiceCloningExplicit);
    default:
      return false;
  }
}

export const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/webm',
  'audio/flac',
  'audio/mp4',
  'audio/x-m4a',
]);

export const MAX_AUDIO_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

export function validateAudioUpload(params: {
  mimeType: string;
  fileSizeBytes: number;
  durationSeconds: number;
}): { ok: boolean; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const mime = (params.mimeType || '').split(';')[0].trim().toLowerCase();

  if (!mime || !ALLOWED_AUDIO_MIME_TYPES.has(mime)) {
    errors.push(`Unsupported audio format "${params.mimeType || 'unknown'}". Allowed: WAV, MP3, OGG, WebM, FLAC, M4A.`);
  }
  if (params.fileSizeBytes < 0 || params.fileSizeBytes > MAX_AUDIO_SIZE_BYTES) {
    errors.push(`Audio file size exceeds the 25 MB limit.`);
  }
  if (params.durationSeconds < 0.3) {
    errors.push('Audio duration must be at least 0.3 seconds.');
  }
  if (params.durationSeconds > 180) {
    warnings.push('Recording exceeds 3 minutes; consider splitting for STT/TTS training.');
  }
  if (params.durationSeconds > 0 && params.durationSeconds < 1.0) {
    warnings.push('Short recording (< 1.0s); confirm word boundaries are not clipped.');
  }
  return { ok: errors.length === 0, errors, warnings };
}

export function evaluateQualityChecks(params: {
  durationSeconds: number;
  silenceRatio: number;
  clippingDetected: boolean;
  noiseFloorDb: number;
  isDuplicate: boolean;
}): { durationValid: boolean; overallScore: number; notes: string[] } {
  const notes: string[] = [];
  let score = 100;
  const durationValid = params.durationSeconds >= 0.4 && params.durationSeconds <= 180;
  if (!durationValid) {
    score -= 30;
    notes.push('Duration outside recommended 0.4s–180s training range.');
  }
  if (params.isDuplicate) {
    score -= 40;
    notes.push('Duplicate audio hash detected.');
  }
  if (params.clippingDetected) {
    score -= 25;
    notes.push('Amplitude clipping detected; re-record with lower input gain.');
  }
  if (params.silenceRatio > 0.55) {
    score -= 20;
    notes.push('Excessive leading/trailing silence (>55%).');
  }
  if (params.noiseFloorDb > -30) {
    score -= 15;
    notes.push('Elevated background noise floor (> -30 dB).');
  }
  return {
    durationValid,
    overallScore: Math.max(0, Math.min(100, score)),
    notes,
  };
}

/**
 * Speaker-separated dataset splitting to prevent speaker leakage between
 * train, validation, and test splits.
 */
export function splitDatasetBySpeaker<T extends { id: number; speakerId: number }>(
  items: T[],
  trainRatio = 0.7,
  valRatio = 0.15
): {
  assignments: { item: T; split: 'train' | 'val' | 'test' }[];
  trainSpeakers: number[];
  valSpeakers: number[];
  testSpeakers: number[];
  hasLeakage: boolean;
} {
  const uniqueSpeakers = Array.from(new Set(items.map(i => i.speakerId))).sort((a, b) => a - b);
  const trainSpeakers: number[] = [];
  const valSpeakers: number[] = [];
  const testSpeakers: number[] = [];

  if (uniqueSpeakers.length <= 1) {
    trainSpeakers.push(...uniqueSpeakers);
  } else if (uniqueSpeakers.length === 2) {
    trainSpeakers.push(uniqueSpeakers[0]);
    testSpeakers.push(uniqueSpeakers[1]);
  } else {
    const trainEnd = Math.max(1, Math.round(uniqueSpeakers.length * trainRatio));
    const valEnd = Math.max(trainEnd + 1, Math.round(uniqueSpeakers.length * (trainRatio + valRatio)));
    uniqueSpeakers.forEach((spk, idx) => {
      if (idx < trainEnd) trainSpeakers.push(spk);
      else if (idx < valEnd && idx < uniqueSpeakers.length - 1) valSpeakers.push(spk);
      else testSpeakers.push(spk);
    });
  }

  const trainSet = new Set(trainSpeakers);
  const valSet = new Set(valSpeakers);

  const assignments = items.map(item => ({
    item,
    split: (trainSet.has(item.speakerId)
      ? 'train'
      : valSet.has(item.speakerId)
      ? 'val'
      : 'test') as 'train' | 'val' | 'test',
  }));

  const hasLeakage =
    trainSpeakers.some(s => valSet.has(s) || testSpeakers.includes(s)) ||
    valSpeakers.some(s => testSpeakers.includes(s));

  return { assignments, trainSpeakers, valSpeakers, testSpeakers, hasLeakage };
}

function levenshtein(a: string[], b: string[]): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

export function computeWer(reference: string, hypothesis: string): number {
  const refWords = reference.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hypWords = hypothesis.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (refWords.length === 0) return hypWords.length === 0 ? 0 : 1;
  return Number((levenshtein(refWords, hypWords) / refWords.length).toFixed(4));
}

export function computeCer(reference: string, hypothesis: string): number {
  const refChars = Array.from(reference.trim().toLowerCase());
  const hypChars = Array.from(hypothesis.trim().toLowerCase());
  if (refChars.length === 0) return hypChars.length === 0 ? 0 : 1;
  return Number((levenshtein(refChars, hypChars) / refChars.length).toFixed(4));
}

export function canDeployModel(params: {
  evaluationCount: number;
  adminApproved: boolean;
  status: string;
}): { allowed: boolean; reason?: string } {
  if (params.evaluationCount < 1) {
    return { allowed: false, reason: 'At least one completed model evaluation is required before deployment.' };
  }
  if (!params.adminApproved) {
    return { allowed: false, reason: 'Administrator approval is required before deploying a model.' };
  }
  if (params.status === 'archived') {
    return { allowed: false, reason: 'Archived models cannot be deployed directly.' };
  }
  return { allowed: true };
}

// ============================================================================
// AUDIO MAGIC-BYTE VALIDATION, MALWARE GUARD, SIGNED TOKENS & RETENTION RULES
// ============================================================================

export function validateMagicBytes(
  buf: Uint8Array,
  claimedMime: string
): { ok: boolean; detectedFormat: string | null; reason?: string } {
  if (!buf || buf.length < 12) {
    return { ok: false, detectedFormat: null, reason: 'File is too small to be a valid audio recording.' };
  }
  const b = Buffer.from(buf.subarray(0, 64));

  // Reject executable / script payloads immediately
  const asciiHead = b.toString('utf8', 0, Math.min(32, b.length)).trimStart();
  if (
    (b[0] === 0x4d && b[1] === 0x5a) || // MZ (PE/EXE)
    (b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46) || // ELF
    asciiHead.startsWith('#!') ||
    asciiHead.toLowerCase().startsWith('<script') ||
    asciiHead.toLowerCase().startsWith('<!doctype') ||
    asciiHead.toLowerCase().startsWith('<html') ||
    asciiHead.startsWith('<?php')
  ) {
    return { ok: false, detectedFormat: 'executable_or_script', reason: 'Rejected non-audio executable or script payload.' };
  }

  let detected: string | null = null;
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WAVE') {
    detected = 'wav';
  } else if (b.toString('ascii', 0, 4) === 'fLaC') {
    detected = 'flac';
  } else if (b.toString('ascii', 0, 4) === 'OggS') {
    detected = 'ogg';
  } else if (b.toString('ascii', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) {
    detected = 'mp3';
  } else if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    detected = 'webm';
  } else if (b.toString('ascii', 4, 8) === 'ftyp') {
    detected = 'm4a';
  }

  if (!detected) {
    return {
      ok: false,
      detectedFormat: null,
      reason: `Unrecognized audio container signature for claimed MIME "${claimedMime}".`,
    };
  }
  return { ok: true, detectedFormat: detected };
}

export function scanBufferMalware(buf: Uint8Array): {
  clean: boolean;
  threat?: string;
  scanner: string;
} {
  if (!buf || buf.length === 0) {
    return { clean: false, threat: 'empty_payload', scanner: 'signature_heuristic' };
  }
  const head = Buffer.from(buf.subarray(0, Math.min(256, buf.length)));
  if (head[0] === 0x4d && head[1] === 0x5a) {
    return { clean: false, threat: 'Win32.PE.Executable', scanner: 'signature_heuristic' };
  }
  if (head[0] === 0x7f && head[1] === 0x45 && head[2] === 0x4c && head[3] === 0x46) {
    return { clean: false, threat: 'Linux.ELF.Binary', scanner: 'signature_heuristic' };
  }
  const lower = head.toString('utf8').toLowerCase();
  if (lower.includes('<script') || lower.includes('<?php') || lower.startsWith('#!/bin/')) {
    return { clean: false, threat: 'Embedded.Script.Payload', scanner: 'signature_heuristic' };
  }
  // Standard EICAR antivirus test pattern check
  if (Buffer.from(buf).toString('latin1').includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE')) {
    return { clean: false, threat: 'EICAR-Test-Signature', scanner: 'signature_heuristic' };
  }
  return { clean: true, scanner: 'signature_heuristic' };
}

export interface SignedUrlPayload {
  objectKey: string;
  contributionId: number;
  variantType: string;
  exp: number;
}

export function mintSignedToken(
  payload: Omit<SignedUrlPayload, 'exp'>,
  secret: string,
  ttlSeconds = 120
): string {
  const full: SignedUrlPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + Math.max(15, Math.min(3600, ttlSeconds)),
  };
  const body = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySignedToken(
  token: string,
  secret: string,
  nowEpochSec = Math.floor(Date.now() / 1000)
): { valid: boolean; payload?: SignedUrlPayload; reason?: string } {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return { valid: false, reason: 'Malformed signed token.' };
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, reason: 'Invalid token signature.' };
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SignedUrlPayload;
    if (!parsed.exp || parsed.exp < nowEpochSec) {
      return { valid: false, reason: 'Signed URL has expired.' };
    }
    if (!parsed.objectKey || !Number.isInteger(parsed.contributionId)) {
      return { valid: false, reason: 'Incomplete signed URL claims.' };
    }
    return { valid: true, payload: parsed };
  } catch {
    return { valid: false, reason: 'Corrupt signed token payload.' };
  }
}

export interface RetentionCandidate {
  contributionId: number;
  contributionCode: string;
  status: string;
  linkedToDataset: boolean;
  aiModelTrainingConsented: boolean;
  ageDays: number;
  originalBytes: number;
}

export interface RetentionPolicyRule {
  rawArchiveRetentionDays: number;
  protectApprovedAssets: boolean;
  protectConsentedDatasetAssets: boolean;
}

export function computeStorageRetentionPlan(
  items: RetentionCandidate[],
  policy: RetentionPolicyRule
): {
  eligibleForArchivePrune: RetentionCandidate[];
  protectedItems: { contributionId: number; contributionCode: string; reason: string }[];
  reclaimableBytes: number;
} {
  const eligibleForArchivePrune: RetentionCandidate[] = [];
  const protectedItems: { contributionId: number; contributionCode: string; reason: string }[] = [];

  for (const item of items) {
    if (policy.protectApprovedAssets && item.status === 'approved') {
      protectedItems.push({
        contributionId: item.contributionId,
        contributionCode: item.contributionCode,
        reason: 'Approved community asset is protected by retention policy.',
      });
      continue;
    }
    if (policy.protectConsentedDatasetAssets && item.linkedToDataset) {
      protectedItems.push({
        contributionId: item.contributionId,
        contributionCode: item.contributionCode,
        reason: 'Asset is referenced by a versioned dataset and cannot be auto-deleted.',
      });
      continue;
    }
    if (item.ageDays >= policy.rawArchiveRetentionDays && (item.status === 'rejected' || item.status === 'archived')) {
      eligibleForArchivePrune.push(item);
    }
  }

  const reclaimableBytes = eligibleForArchivePrune.reduce((sum, i) => sum + Math.max(0, i.originalBytes), 0);
  return { eligibleForArchivePrune, protectedItems, reclaimableBytes };
}

