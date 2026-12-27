/**
 * SAYOL AI – Pure Voice Compression Domain Logic & Policy Core
 * Deterministic calculations for compression profiles, actual storage savings,
 * codec capability mapping, GCS cost estimation, idempotency keys, and
 * open-source dependency license compliance.
 */

export type CompressionProfileKey =
  | 'voice_low_bandwidth'
  | 'voice_standard'
  | 'voice_high_quality'
  | 'voice_streaming'
  | 'voice_archive';

export type OpusApplicationMode = 'voip' | 'audio' | 'restricted_lowdelay';

export interface CompressionProfileSpec {
  profileKey: CompressionProfileKey;
  label: string;
  description: string;
  codec: 'opus';
  bitrateKbps: number;
  sampleRateHz: number;
  channels: number;
  complexity: number;
  application: OpusApplicationMode;
  vbr: boolean;
  isDefault: boolean;
  isActive: boolean;
}

export const DEFAULT_COMPRESSION_PROFILES: CompressionProfileSpec[] = [
  {
    profileKey: 'voice_low_bandwidth',
    label: 'Voice Low Bandwidth',
    description: '16 kbps Opus VOIP mono at 16 kHz for rural low-bandwidth playback.',
    codec: 'opus',
    bitrateKbps: 16,
    sampleRateHz: 16000,
    channels: 1,
    complexity: 8,
    application: 'voip',
    vbr: true,
    isDefault: false,
    isActive: true,
  },
  {
    profileKey: 'voice_standard',
    label: 'Voice Standard',
    description: 'Default 24 kbps Opus VOIP mono at 16 kHz — crisp speech clarity with ~80–93% WAV savings.',
    codec: 'opus',
    bitrateKbps: 24,
    sampleRateHz: 16000,
    channels: 1,
    complexity: 10,
    application: 'voip',
    vbr: true,
    isDefault: true,
    isActive: true,
  },
  {
    profileKey: 'voice_high_quality',
    label: 'Voice High Quality',
    description: '48 kbps Opus wideband 48 kHz mono for tonal pronunciation reference playback.',
    codec: 'opus',
    bitrateKbps: 48,
    sampleRateHz: 48000,
    channels: 1,
    complexity: 10,
    application: 'audio',
    vbr: true,
    isDefault: false,
    isActive: true,
  },
  {
    profileKey: 'voice_streaming',
    label: 'Voice Streaming',
    description: '24 kbps low-latency Opus at 24 kHz for Voice Assistant & interactive streaming.',
    codec: 'opus',
    bitrateKbps: 24,
    sampleRateHz: 24000,
    channels: 1,
    complexity: 8,
    application: 'restricted_lowdelay',
    vbr: true,
    isDefault: false,
    isActive: true,
  },
  {
    profileKey: 'voice_archive',
    label: 'Voice Archive',
    description: '64 kbps high-fidelity Opus at 48 kHz paired with original preservation for research datasets.',
    codec: 'opus',
    bitrateKbps: 64,
    sampleRateHz: 48000,
    channels: 1,
    complexity: 10,
    application: 'audio',
    vbr: true,
    isDefault: false,
    isActive: true,
  },
];

export const SUPPORTED_AUDIO_FORMAT_SPECS = [
  { format: 'wav', mimeTypes: ['audio/wav', 'audio/wave', 'audio/x-wav'], requiredDecoders: ['pcm_s16le', 'wav'] },
  { format: 'flac', mimeTypes: ['audio/flac', 'audio/x-flac'], requiredDecoders: ['flac'] },
  { format: 'mp3', mimeTypes: ['audio/mpeg', 'audio/mp3'], requiredDecoders: ['mp3'] },
  { format: 'm4a', mimeTypes: ['audio/mp4', 'audio/x-m4a', 'audio/aac'], requiredDecoders: ['aac'] },
  { format: 'webm', mimeTypes: ['audio/webm'], requiredDecoders: ['opus', 'vorbis'] },
  { format: 'opus', mimeTypes: ['audio/ogg', 'audio/opus', 'application/ogg'], requiredDecoders: ['opus', 'libopus'] },
] as const;

export interface DependencyLicenseRecord {
  name: string;
  repository: string;
  role: string;
  license: string;
  commercialSafe: boolean;
  defaultEnabled: boolean;
  blockedForCommercial: boolean;
  notes: string;
}

export const OPEN_SOURCE_DEPENDENCY_INVENTORY: DependencyLicenseRecord[] = [
  {
    name: 'xiph/opus (libopus)',
    repository: 'https://github.com/xiph/opus',
    role: 'Primary speech & audio compression codec',
    license: 'BSD-3-Clause',
    commercialSafe: true,
    defaultEnabled: true,
    blockedForCommercial: false,
    notes: 'Executed via FFmpeg libopus encoder. Royalty-free IETF RFC 6716 standard.',
  },
  {
    name: 'FFmpeg / FFprobe',
    repository: 'https://ffmpeg.org',
    role: 'Container decoding, Opus encoding, signal QA & output validation',
    license: 'LGPL-2.1+ / GPL-2+ (runtime CLI)',
    commercialSafe: true,
    defaultEnabled: true,
    blockedForCommercial: false,
    notes: 'Invoked via subprocess execFile; dynamic container binary inspectable at startup.',
  },
  {
    name: 'openclaw/libopus-wasm + Browser Opus',
    repository: 'https://github.com/openclaw/libopus-wasm',
    role: 'Optional client-side Opus pre-compression evaluator',
    license: 'BSD-3-Clause',
    commercialSafe: true,
    defaultEnabled: true,
    blockedForCommercial: false,
    notes: 'Uses WebCodecs AudioEncoder / MediaRecorder Opus when supported, falling back to server Xiph libopus.',
  },
  {
    name: '@google-cloud/storage',
    repository: 'https://github.com/googleapis/nodejs-storage',
    role: 'Google Cloud Storage private bucket uploads, V4 signed URLs & lifecycle',
    license: 'Apache-2.0',
    commercialSafe: true,
    defaultEnabled: true,
    blockedForCommercial: false,
    notes: 'Falls back to confined private vault only when GCS_VOICE_BUCKET is unset in preview.',
  },
  {
    name: 'facebookresearch/encodec',
    repository: 'https://github.com/facebookresearch/encodec',
    role: 'Optional neural compression (feature-flagged)',
    license: 'MIT (code) / CC-BY-NC-4.0 (pretrained weights)',
    commercialSafe: false,
    defaultEnabled: false,
    blockedForCommercial: true,
    notes: 'Disabled by default (ENABLE_NEURAL_ENCODEC=false). Pretrained weights carry Non-Commercial CC-BY-NC-4.0 terms.',
  },
  {
    name: 'descriptinc/descript-audio-codec',
    repository: 'https://github.com/descriptinc/descript-audio-codec',
    role: 'Optional neural compression (feature-flagged)',
    license: 'MIT',
    commercialSafe: true,
    defaultEnabled: false,
    blockedForCommercial: false,
    notes: 'Disabled by default (ENABLE_NEURAL_DAC=false). Experimental flag only; requires GPU inference worker.',
  },
  {
    name: 'AudioDec',
    repository: 'https://github.com/facebookresearch/AudioDec',
    role: 'Neural speech codec (BLOCKED)',
    license: 'Unresolved / Non-Commercial Weight Restriction Risk',
    commercialSafe: false,
    defaultEnabled: false,
    blockedForCommercial: true,
    notes: 'Blocked from commercial production deployment unless licensing terms are explicitly cleared.',
  },
];

export interface CompressionSavingsMetrics {
  originalSizeBytes: number;
  compressedSizeBytes: number;
  storageSavedBytes: number;
  compressionRatio: number;
  savedPercent: number;
  compressionEffective: boolean;
}

export function calculateActualCompressionMetrics(
  originalSizeBytes: number,
  compressedSizeBytes: number
): CompressionSavingsMetrics {
  const orig = Math.max(0, Math.round(originalSizeBytes));
  const comp = Math.max(0, Math.round(compressedSizeBytes));

  if (orig === 0 || comp === 0) {
    return {
      originalSizeBytes: orig,
      compressedSizeBytes: comp,
      storageSavedBytes: 0,
      compressionRatio: 1,
      savedPercent: 0,
      compressionEffective: false,
    };
  }

  const saved = orig - comp;
  const ratio = Number((orig / comp).toFixed(3));
  const savedPercent = Number(((saved / orig) * 100).toFixed(2));

  return {
    originalSizeBytes: orig,
    compressedSizeBytes: comp,
    storageSavedBytes: Math.max(0, saved),
    compressionRatio: ratio,
    savedPercent,
    compressionEffective: comp < orig,
  };
}

export function validateProfileUpdate(input: {
  bitrateKbps?: number;
  sampleRateHz?: number;
  channels?: number;
  complexity?: number;
  application?: string;
}): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (input.bitrateKbps !== undefined) {
    if (!Number.isFinite(input.bitrateKbps) || input.bitrateKbps < 8 || input.bitrateKbps > 256) {
      errors.push('bitrateKbps must be between 8 and 256 kbps.');
    }
  }
  if (input.sampleRateHz !== undefined) {
    if (![8000, 12000, 16000, 24000, 48000].includes(Number(input.sampleRateHz))) {
      errors.push('sampleRateHz must be an Opus-supported rate: 8000, 12000, 16000, 24000, or 48000.');
    }
  }
  if (input.channels !== undefined) {
    if (![1, 2].includes(Number(input.channels))) {
      errors.push('channels must be 1 (mono) or 2 (stereo).');
    }
  }
  if (input.complexity !== undefined) {
    if (!Number.isInteger(input.complexity) || input.complexity < 0 || input.complexity > 10) {
      errors.push('complexity must be an integer from 0 to 10.');
    }
  }
  if (input.application !== undefined) {
    if (!['voip', 'audio', 'restricted_lowdelay'].includes(input.application)) {
      errors.push('application must be voip, audio, or restricted_lowdelay.');
    }
  }
  return { ok: errors.length === 0, errors };
}

export function shouldSkipCompressionForInput(params: {
  compressionEnabled: boolean;
  inputCodec?: string;
  inputFormat?: string;
  inputBitrateKbps?: number;
  targetBitrateKbps: number;
  alreadyCompressedAsset?: boolean;
}): { skip: boolean; reason: string; status: 'skipped_disabled' | 'skipped_already_compressed' | 'compress' } {
  if (!params.compressionEnabled) {
    return { skip: true, reason: 'Compression globally disabled by administrator.', status: 'skipped_disabled' };
  }
  if (params.alreadyCompressedAsset) {
    return {
      skip: true,
      reason: 'Asset already holds a verified compressed copy; re-compression from compressed binary skipped.',
      status: 'skipped_already_compressed',
    };
  }
  const codec = (params.inputCodec || '').toLowerCase();
  const fmt = (params.inputFormat || '').toLowerCase();
  const isOpusSource = codec === 'opus' || codec === 'libopus' || fmt === 'opus';
  const br = Number(params.inputBitrateKbps || 0);
  if (isOpusSource && (br === 0 || br <= Math.max(params.targetBitrateKbps + 16, 48))) {
    return {
      skip: true,
      reason: `Input is already Opus-encoded (${br > 0 ? `${br} kbps` : 'native Opus stream'}; target ${params.targetBitrateKbps} kbps).`,
      status: 'skipped_already_compressed',
    };
  }
  return { skip: false, reason: 'Eligible for Xiph Opus compression.', status: 'compress' };
}

export function buildCompressionIdempotencyKey(
  sha256Checksum: string,
  profileKey: string,
  codec = 'opus'
): string {
  const cleanSha = String(sha256Checksum || '').toLowerCase().slice(0, 64);
  const cleanProfile = String(profileKey || 'voice_standard').toLowerCase();
  const cleanCodec = String(codec || 'opus').toLowerCase();
  return `vcomp:${cleanCodec}:${cleanProfile}:${cleanSha}`;
}

export function buildUniformStorageObjectKey(params: {
  tier: 'original' | 'compressed' | 'temp' | 'training';
  monthKey: string;
  recordCode: string;
  extension: string;
  profileKey?: string;
}): string {
  const safeCode = params.recordCode.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeMonth = params.monthKey.replace(/[^0-9-]/g, '') || new Date().toISOString().slice(0, 7);
  const cleanExt = params.extension.replace(/^\./, '').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
  if (params.tier === 'compressed') {
    const safeProf = (params.profileKey || 'voice_standard').replace(/[^a-z0-9_]/gi, '_');
    return `compressed/${safeMonth}/${safeCode}.${safeProf}.opus`;
  }
  if (params.tier === 'training') {
    return `training/${safeMonth}/${safeCode}.flac`;
  }
  if (params.tier === 'temp') {
    return `temp/${safeMonth}/${safeCode}.${cleanExt}`;
  }
  return `original/${safeMonth}/${safeCode}.${cleanExt}`;
}

export function estimateMonthlyGcsCostUsd(params: {
  originalBytes: number;
  compressedBytes: number;
  assetCount: number;
}): {
  standardRatePerGbUsd: number;
  originalOnlyMonthlyUsd: number;
  originalPlusOpusMonthlyUsd: number;
  compressedOnlyMonthlyUsd: number;
  projectedAnnualStorageSavingsIfTieredUsd: number;
} {
  const GB = 1024 * 1024 * 1024;
  const standardRate = 0.02; // GCS Standard Regional ~$0.020/GB-month
  const nearlineRate = 0.01; // Cold/Nearline for archived originals ~$0.010/GB-month
  const origGb = params.originalBytes / GB;
  const compGb = params.compressedBytes / GB;

  const originalOnlyMonthly = origGb * standardRate;
  const compressedOnlyMonthly = compGb * standardRate;
  const originalPlusOpusMonthly = originalOnlyMonthly + compressedOnlyMonthly;
  // Moving archived originals to Nearline/Archive while serving Opus from Standard
  const tieredMonthly = origGb * nearlineRate + compressedOnlyMonthly;
  const annualSavings = Math.max(0, (originalOnlyMonthly - tieredMonthly) * 12);

  return {
    standardRatePerGbUsd: standardRate,
    originalOnlyMonthlyUsd: Number(originalOnlyMonthly.toFixed(4)),
    originalPlusOpusMonthlyUsd: Number(originalPlusOpusMonthly.toFixed(4)),
    compressedOnlyMonthlyUsd: Number(compressedOnlyMonthly.toFixed(4)),
    projectedAnnualStorageSavingsIfTieredUsd: Number(annualSavings.toFixed(4)),
  };
}
