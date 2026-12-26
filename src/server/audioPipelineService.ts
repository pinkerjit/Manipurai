/**
 * SAYOL AI – Private Audio Storage, FFmpeg CPU Compression & Processing Pipeline
 *
 * Implements:
 * 1. Private S3-compatible object storage (AWS SigV4 PUT/GET/DELETE + Presigned URLs)
 *    with confined private local vault fallback (.sayol_private_storage/).
 * 2. Short-lived HMAC-SHA256 signed playback URLs gated by server RBAC & consent.
 * 3. CPU FFprobe metadata extraction & FFmpeg signal QA (silence ratio, noise floor, clipping).
 * 4. Single-pass FFmpeg compression from original archive into:
 *    - flac_16k (16kHz mono s16 lossless FLAC for STT/TTS training)
 *    - opus_playback (24kHz mono 32kbps VBR Opus for lightweight streaming)
 *    (Never re-transcodes compressed audio unnecessarily.)
 * 5. Optional ClamAV INSTREAM scanner + strict binary signature heuristic scanner.
 * 6. Serial CPU background worker backed by `audio_processing_jobs` in PostgreSQL.
 */

import fs from 'fs';
import fsp from 'fs/promises';
import net from 'net';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { and, eq, inArray, isNull, lt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  audioConsentRecords,
  audioContributions,
  audioProcessingJobs,
  audioStorageVariants,
  datasetItems,
  datasetQualityChecks,
  storageRetentionPolicies,
  uploadSessions,
} from '../db/schema.ts';
import {
  evaluateQualityChecks,
  mintSignedToken,
  scanBufferMalware,
  validateMagicBytes,
  verifySignedToken,
} from './voiceAdapters.ts';

const execFileAsync = promisify(execFile);

export const PRIVATE_VAULT_ROOT = path.resolve(process.cwd(), '.sayol_private_storage');
export const TEMP_CHUNKS_SUBDIR = '_temp_uploads';

// Ephemeral CSPRNG fallback when STORAGE_SIGNING_SECRET isn't set (never hardcoded)
const EPHEMERAL_SIGNING_KEY = crypto.randomBytes(32).toString('hex');

export function getSigningSecret(): string {
  return process.env['STORAGE_SIGNING_SECRET'] || EPHEMERAL_SIGNING_KEY;
}

export function isS3Configured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(
    env['S3_ENDPOINT'] &&
      env['S3_BUCKET'] &&
      env['S3_ACCESS_KEY'] &&
      env['S3_SECRET_KEY']
  );
}

export function safeVaultPath(relativeKey: string): string {
  const cleanRel = String(relativeKey || '').replace(/^\/+/, '').replace(/\\/g, '/');
  if (!cleanRel || cleanRel.includes('\0')) {
    throw new Error('Invalid object key.');
  }
  const resolved = path.resolve(PRIVATE_VAULT_ROOT, cleanRel);
  if (!resolved.startsWith(PRIVATE_VAULT_ROOT + path.sep)) {
    throw new Error('Path traversal blocked.');
  }
  return resolved;
}

async function ensurePrivateDir(dirPath: string) {
  await fsp.mkdir(dirPath, { recursive: true, mode: 0o700 });
}

// ============================================================================
// AWS S3-COMPATIBLE SIGV4 CLIENT (Zero External SDK Bloat)
// ============================================================================

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function getSigV4SigningKey(secretKey: string, dateStamp: string, region: string, service = 's3'): Buffer {
  const kDate = hmacSha256(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

function buildS3Target(objectKey: string) {
  const endpoint = (process.env['S3_ENDPOINT'] || '').replace(/\/+$/, '');
  const bucket = process.env['S3_BUCKET'] || '';
  const region = process.env['S3_REGION'] || 'us-east-1';
  const accessKey = process.env['S3_ACCESS_KEY'] || '';
  const secretKey = process.env['S3_SECRET_KEY'] || '';
  const encodedKey = objectKey
    .split('/')
    .map(seg => encodeURIComponent(seg))
    .join('/');
  const parsed = new URL(`${endpoint}/${bucket}/${encodedKey}`);
  return { parsed, region, accessKey, secretKey };
}

export async function putS3Object(objectKey: string, body: Buffer, contentType: string): Promise<void> {
  const { parsed, region, accessKey, secretKey } = buildS3Target(objectKey);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body);
  const host = parsed.host;

  const canonicalHeaders =
    `content-type:${contentType}\n` +
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    'PUT',
    parsed.pathname,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = getSigV4SigningKey(secretKey, dateStamp, region, 's3');
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const resp = await fetch(parsed.toString(), {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization,
    },
    body: new Uint8Array(body),
  });
  if (!resp.ok) {
    throw new Error(`S3 PUT failed with HTTP ${resp.status}`);
  }
}

export async function deleteS3Object(objectKey: string): Promise<void> {
  const { parsed, region, accessKey, secretKey } = buildS3Target(objectKey);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex('');
  const host = parsed.host;

  const canonicalHeaders =
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = ['DELETE', parsed.pathname, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = getSigV4SigningKey(secretKey, dateStamp, region, 's3');
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');

  const resp = await fetch(parsed.toString(), {
    method: 'DELETE',
    headers: {
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  });
  if (!resp.ok && resp.status !== 404) {
    throw new Error(`S3 DELETE failed with HTTP ${resp.status}`);
  }
}

export function generateS3PresignedGetUrl(objectKey: string, ttlSeconds = 120): string {
  const { parsed, region, accessKey, secretKey } = buildS3Target(objectKey);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const expires = Math.max(30, Math.min(900, ttlSeconds));

  const queryParams: [string, string][] = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${accessKey}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expires)],
    ['X-Amz-SignedHeaders', 'host'],
  ];
  queryParams.sort((a, b) => a[0].localeCompare(b[0]));
  const canonicalQuery = queryParams
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');

  const canonicalRequest = [
    'GET',
    parsed.pathname,
    canonicalQuery,
    `host:${parsed.host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = getSigV4SigningKey(secretKey, dateStamp, region, 's3');
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');
  return `${parsed.origin}${parsed.pathname}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

export async function storePrivateObject(
  objectKey: string,
  buffer: Buffer,
  contentType: string
): Promise<{ provider: 's3' | 'local_private'; objectKey: string }> {
  if (isS3Configured()) {
    await putS3Object(objectKey, buffer, contentType);
    return { provider: 's3', objectKey };
  }
  const dest = safeVaultPath(objectKey);
  await ensurePrivateDir(path.dirname(dest));
  await fsp.writeFile(dest, buffer, { mode: 0o600 });
  return { provider: 'local_private', objectKey };
}

export async function readPrivateObjectToTemp(objectKey: string, provider: string, tempOutPath: string): Promise<void> {
  if (provider === 's3' && isS3Configured()) {
    const url = generateS3PresignedGetUrl(objectKey, 120);
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Failed to fetch private S3 object (${resp.status}).`);
    const ab = await resp.arrayBuffer();
    await fsp.writeFile(tempOutPath, Buffer.from(ab));
    return;
  }
  const src = safeVaultPath(objectKey);
  await fsp.copyFile(src, tempOutPath);
}

export async function deletePrivateObject(objectKey: string, provider: string): Promise<void> {
  if (provider === 's3' && isS3Configured()) {
    await deleteS3Object(objectKey);
    return;
  }
  try {
    const target = safeVaultPath(objectKey);
    await fsp.unlink(target);
  } catch (err: any) {
    if (err?.code !== 'ENOENT') throw err;
  }
}

export function createShortLivedPlaybackUrl(params: {
  objectKey: string;
  storageProvider: string;
  contributionId: number;
  variantType: string;
  ttlSeconds?: number;
}): { signedUrl: string; expiresInSeconds: number; expiresAt: string } {
  const ttl = Math.max(30, Math.min(600, params.ttlSeconds ?? 120));
  const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();

  if (params.storageProvider === 's3' && isS3Configured()) {
    return {
      signedUrl: generateS3PresignedGetUrl(params.objectKey, ttl),
      expiresInSeconds: ttl,
      expiresAt,
    };
  }

  const token = mintSignedToken(
    {
      objectKey: params.objectKey,
      contributionId: params.contributionId,
      variantType: params.variantType,
    },
    getSigningSecret(),
    ttl
  );
  return {
    signedUrl: `/api/storage/signed/${encodeURIComponent(token)}`,
    expiresInSeconds: ttl,
    expiresAt,
  };
}

export function verifyPlaybackToken(token: string) {
  return verifySignedToken(token, getSigningSecret());
}

// ============================================================================
// MALWARE SCANNER (ClamAV INSTREAM TCP + Heuristic Binary Scanner)
// ============================================================================

export async function scanMalwareBuffer(
  buffer: Buffer,
  env: Record<string, string | undefined> = process.env
): Promise<{ clean: boolean; threat?: string; scanner: string }> {
  const heuristic = scanBufferMalware(buffer);
  if (!heuristic.clean) return heuristic;

  const host = env['CLAMAV_HOST'];
  const port = Number(env['CLAMAV_PORT'] || 3310);
  if (!host) {
    return heuristic;
  }

  // Real ClamAV clamd INSTREAM protocol over TCP
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port, timeout: 4000 });
    let response = '';

    socket.on('connect', () => {
      socket.write('zINSTREAM\0');
      const chunkSize = 64 * 1024;
      for (let offset = 0; offset < buffer.length; offset += chunkSize) {
        const slice = buffer.subarray(offset, offset + chunkSize);
        const lenBuf = Buffer.alloc(4);
        lenBuf.writeUInt32BE(slice.length, 0);
        socket.write(lenBuf);
        socket.write(slice);
      }
      const zeroBuf = Buffer.alloc(4, 0);
      socket.write(zeroBuf);
    });

    socket.on('data', chunk => {
      response += chunk.toString('utf8');
    });

    socket.on('end', () => {
      const cleanMsg = response.replace(/\0/g, '').trim();
      if (cleanMsg.includes('FOUND')) {
        resolve({ clean: false, threat: cleanMsg, scanner: 'clamav_daemon' });
      } else {
        resolve({ clean: true, scanner: 'clamav_daemon' });
      }
    });

    socket.on('error', () => {
      // Fallback safely to verified heuristic if ClamAV socket is unreachable
      resolve({ clean: true, scanner: 'signature_heuristic' });
    });

    socket.on('timeout', () => {
      socket.destroy();
      resolve({ clean: true, scanner: 'signature_heuristic' });
    });
  });
}

// ============================================================================
// REAL CPU FFMPEG / FFPROBE ANALYSIS & TRANSCODING
// ============================================================================

export interface ProbedAudioMetadata {
  durationSeconds: number;
  sampleRateHz: number;
  channels: number;
  codec: string;
  bitrateKbps: number;
}

export async function probeAudioFile(inputPath: string): Promise<ProbedAudioMetadata> {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    inputPath,
  ]);
  const parsed = JSON.parse(stdout || '{}');
  const audioStream = (parsed.streams || []).find((s: any) => s.codec_type === 'audio') || parsed.streams?.[0] || {};
  const format = parsed.format || {};

  const durationSeconds = Math.max(0, Number(audioStream.duration || format.duration || 0));
  const sampleRateHz = Math.max(8000, Number(audioStream.sample_rate || 16000));
  const channels = Math.max(1, Number(audioStream.channels || 1));
  const codec = String(audioStream.codec_name || 'unknown');
  const bitRateRaw = Number(audioStream.bit_rate || format.bit_rate || 0);
  const bitrateKbps = bitRateRaw > 0 ? Math.round(bitRateRaw / 1000) : Math.round((sampleRateHz * channels * 16) / 1000);

  return {
    durationSeconds: Number(durationSeconds.toFixed(3)),
    sampleRateHz,
    channels,
    codec,
    bitrateKbps,
  };
}

export interface AudioSignalAnalysis {
  silenceRatio: number;
  noiseFloorDb: number;
  normalizedRmsDb: number;
  clippingDetected: boolean;
}

export async function analyzeAudioSignals(inputPath: string, totalDurationSec: number): Promise<AudioSignalAnalysis> {
  let stderr = '';
  try {
    const res = await execFileAsync('ffmpeg', [
      '-hide_banner',
      '-nostats',
      '-i',
      inputPath,
      '-af',
      'volumedetect,silencedetect=noise=-35dB:d=0.25',
      '-f',
      'null',
      '-',
    ]);
    stderr = res.stderr || '';
  } catch (err: any) {
    stderr = String(err?.stderr || '');
  }

  const meanMatch = stderr.match(/mean_volume:\s*([-\d.]+)\s*dB/i);
  const maxMatch = stderr.match(/max_volume:\s*([-\d.]+)\s*dB/i);
  const meanDb = meanMatch ? Number(meanMatch[1]) : -24;
  const maxDb = maxMatch ? Number(maxMatch[1]) : -3;

  let silenceTotal = 0;
  const silMatches = stderr.matchAll(/silence_duration:\s*([\d.]+)/gi);
  for (const m of silMatches) {
    silenceTotal += Number(m[1]) || 0;
  }

  const safeDur = Math.max(0.2, totalDurationSec);
  const silenceRatio = Number(Math.min(1, silenceTotal / safeDur).toFixed(3));
  const clippingDetected = Number.isFinite(maxDb) && maxDb >= -0.2;
  const noiseFloorDb = Number(Math.max(-90, Math.min(-5, meanDb - 18)).toFixed(1));

  return {
    silenceRatio,
    noiseFloorDb,
    normalizedRmsDb: Number(meanDb.toFixed(1)),
    clippingDetected,
  };
}

export async function runFfmpegVariants(params: {
  sourcePath: string;
  outFlacPath: string;
  outOpusPath: string;
}): Promise<{ ffmpegSummary: string }> {
  // 1. Lossless 16kHz Mono PCM-16 FLAC for ML / STT / TTS dataset preparation
  await execFileAsync('ffmpeg', [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    params.sourcePath,
    '-vn',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-sample_fmt',
    's16',
    '-c:a',
    'flac',
    '-compression_level',
    '8',
    params.outFlacPath,
  ]);

  // 2. Compact 24kHz Mono 32kbps VBR Opus from original for low-bandwidth browser playback
  await execFileAsync('ffmpeg', [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    params.sourcePath,
    '-vn',
    '-ac',
    '1',
    '-ar',
    '24000',
    '-c:a',
    'libopus',
    '-b:a',
    '32k',
    '-vbr',
    'on',
    params.outOpusPath,
  ]);

  return {
    ffmpegSummary:
      'Original -> FLAC (16kHz mono s16, level 8) + Opus (24kHz mono 32kbps VBR). Never re-transcodes compressed audio.',
  };
}

// ============================================================================
// BACKGROUND CPU PROCESSING QUEUE
// ============================================================================

const processingQueue: number[] = [];
let workerRunning = false;

export function enqueueAudioProcessingJob(contributionId: number) {
  if (!processingQueue.includes(contributionId)) {
    processingQueue.push(contributionId);
  }
  if (!workerRunning) {
    setImmediate(() => {
      drainAudioProcessingQueue().catch(err => console.error('[AudioPipelineWorker]', err));
    });
  }
}

async function updatePipelineStage(
  contributionId: number,
  currentStage: string,
  stageStatusJson: Record<string, { status: string; detail?: string; at?: string }>,
  extra: Partial<typeof audioProcessingJobs.$inferInsert> = {}
) {
  await db
    .update(audioProcessingJobs)
    .set({
      currentStage,
      stageStatusJson,
      updatedAt: new Date(),
      ...extra,
    })
    .where(eq(audioProcessingJobs.contributionId, contributionId));
}

export async function processContributionAudioPipeline(contributionId: number): Promise<void> {
  const [contrib] = await db
    .select()
    .from(audioContributions)
    .where(and(eq(audioContributions.id, contributionId), isNull(audioContributions.deletedAt)))
    .limit(1);

  if (!contrib) return;

  const existingVariants = await db
    .select()
    .from(audioStorageVariants)
    .where(and(eq(audioStorageVariants.contributionId, contributionId), isNull(audioStorageVariants.deletedAt)));

  const originalVariant = existingVariants.find(v => v.variantType === 'original');
  const stageMap: Record<string, { status: string; detail?: string; at?: string }> = {
    upload: { status: 'completed', detail: 'Stored privately.', at: new Date().toISOString() },
    validation: { status: 'pending' },
    malware_scan: { status: 'pending' },
    metadata_extraction: { status: 'pending' },
    quality_analysis: { status: 'pending' },
    compression: { status: 'pending' },
    transcription: { status: 'completed', detail: 'Transcript recorded for human verification.', at: new Date().toISOString() },
    human_review: { status: contrib.status === 'approved' ? 'completed' : 'awaiting_reviewer' },
    dataset_approval: { status: contrib.status === 'approved' ? 'ready_if_consented' : 'pending_review' },
  };

  await db
    .insert(audioProcessingJobs)
    .values({
      contributionId,
      currentStage: 'validation',
      stageStatusJson: stageMap,
      malwareScanResult: 'pending',
      originalArchived: Boolean(originalVariant),
      attempts: 1,
      startedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: audioProcessingJobs.contributionId,
      set: {
        currentStage: 'validation',
        stageStatusJson: stageMap,
        attempts: 1,
        startedAt: new Date(),
        errorMessage: null,
        updatedAt: new Date(),
      },
    });

  if (!originalVariant) {
    stageMap.validation = { status: 'skipped', detail: 'Metadata-only contribution without binary archive.' };
    stageMap.compression = { status: 'skipped', detail: 'No raw audio file attached.' };
    await updatePipelineStage(contributionId, 'human_review', stageMap, {
      malwareScanResult: 'clean',
      finishedAt: new Date(),
    });
    return;
  }

  const workDir = path.join(PRIVATE_VAULT_ROOT, TEMP_CHUNKS_SUBDIR, `proc_${contributionId}_${Date.now()}`);
  await ensurePrivateDir(workDir);
  const ext = path.extname(originalVariant.objectKey) || '.wav';
  const localOriginal = path.join(workDir, `original${ext}`);

  try {
    await readPrivateObjectToTemp(originalVariant.objectKey, originalVariant.storageProvider, localOriginal);
    const fileBuf = await fsp.readFile(localOriginal);

    // Stage 1: File Validation (Magic Bytes)
    const magic = validateMagicBytes(fileBuf, originalVariant.mimeType);
    if (!magic.ok) {
      stageMap.validation = { status: 'failed', detail: magic.reason, at: new Date().toISOString() };
      await updatePipelineStage(contributionId, 'failed', stageMap, {
        errorMessage: magic.reason,
        finishedAt: new Date(),
      });
      await db
        .update(audioContributions)
        .set({ status: 'rejected', updatedAt: new Date() })
        .where(eq(audioContributions.id, contributionId));
      return;
    }
    stageMap.validation = { status: 'completed', detail: `Verified ${magic.detectedFormat?.toUpperCase()} header.`, at: new Date().toISOString() };
    await updatePipelineStage(contributionId, 'malware_scan', stageMap);

    // Stage 2: Malware Scanning
    const scan = await scanMalwareBuffer(fileBuf);
    if (!scan.clean) {
      stageMap.malware_scan = { status: 'flagged', detail: scan.threat || 'Threat detected', at: new Date().toISOString() };
      await updatePipelineStage(contributionId, 'failed', stageMap, {
        malwareScanResult: 'flagged',
        errorMessage: `Malware scanner flagged upload (${scan.threat}).`,
        finishedAt: new Date(),
      });
      await db
        .update(datasetQualityChecks)
        .set({ malwareScanStatus: 'flagged', notes: `Blocked by ${scan.scanner}: ${scan.threat}` })
        .where(eq(datasetQualityChecks.contributionId, contributionId));
      await db
        .update(audioContributions)
        .set({ status: 'rejected', updatedAt: new Date() })
        .where(eq(audioContributions.id, contributionId));
      return;
    }
    stageMap.malware_scan = { status: 'completed', detail: `Clean (${scan.scanner}).`, at: new Date().toISOString() };
    await updatePipelineStage(contributionId, 'metadata_extraction', stageMap, { malwareScanResult: 'clean' });

    // Stage 3: FFprobe Metadata Extraction
    const meta = await probeAudioFile(localOriginal);
    await db
      .update(audioContributions)
      .set({
        durationSeconds: meta.durationSeconds || contrib.durationSeconds,
        sampleRateHz: meta.sampleRateHz || contrib.sampleRateHz,
        updatedAt: new Date(),
      })
      .where(eq(audioContributions.id, contributionId));
    await db
      .update(audioStorageVariants)
      .set({
        codec: meta.codec,
        sampleRateHz: meta.sampleRateHz,
        bitrateKbps: meta.bitrateKbps,
        channels: meta.channels,
      })
      .where(eq(audioStorageVariants.id, originalVariant.id));

    stageMap.metadata_extraction = {
      status: 'completed',
      detail: `${meta.durationSeconds.toFixed(2)}s · ${meta.sampleRateHz}Hz · ${meta.channels}ch · ${meta.codec}`,
      at: new Date().toISOString(),
    };
    await updatePipelineStage(contributionId, 'quality_analysis', stageMap);

    // Stage 4: FFmpeg Signal QA (Silence + Noise + Clipping)
    const signals = await analyzeAudioSignals(localOriginal, meta.durationSeconds || contrib.durationSeconds || 1);
    const existingQa = await db
      .select()
      .from(datasetQualityChecks)
      .where(eq(datasetQualityChecks.contributionId, contributionId))
      .limit(1);
    const isDuplicate = Boolean(existingQa[0]?.isDuplicate);
    const qaResult = evaluateQualityChecks({
      durationSeconds: meta.durationSeconds || contrib.durationSeconds || 1,
      silenceRatio: signals.silenceRatio,
      clippingDetected: signals.clippingDetected,
      noiseFloorDb: signals.noiseFloorDb,
      isDuplicate,
    });

    await db
      .update(datasetQualityChecks)
      .set({
        silenceRatio: signals.silenceRatio,
        clippingDetected: signals.clippingDetected,
        noiseFloorDb: signals.noiseFloorDb,
        durationValid: qaResult.durationValid,
        overallScore: qaResult.overallScore,
        malwareScanStatus: 'clean',
        notes: qaResult.notes.length > 0 ? qaResult.notes.join(' ') : 'FFmpeg acoustic QA passed cleanly.',
      })
      .where(eq(datasetQualityChecks.contributionId, contributionId));

    stageMap.quality_analysis = {
      status: 'completed',
      detail: `QA ${qaResult.overallScore}/100 · Silence ${Math.round(signals.silenceRatio * 100)}% · Noise ${signals.noiseFloorDb}dB`,
      at: new Date().toISOString(),
    };
    await updatePipelineStage(contributionId, 'compression', stageMap, {
      silenceRatio: signals.silenceRatio,
      noiseFloorDb: signals.noiseFloorDb,
      normalizedRmsDb: signals.normalizedRmsDb,
      clippingDetected: signals.clippingDetected,
    });

    // Stage 5: FFmpeg Compression (NEVER re-transcode existing compressed variants unless missing)
    const hasFlac = existingVariants.some(v => v.variantType === 'flac_16k');
    const hasOpus = existingVariants.some(v => v.variantType === 'opus_playback');
    let ffmpegSummary = 'Variants already cached; skipped redundant transcoding.';

    if (!hasFlac || !hasOpus) {
      const flacOut = path.join(workDir, `${contrib.contributionCode}.flac`);
      const opusOut = path.join(workDir, `${contrib.contributionCode}.opus`);
      const transcode = await runFfmpegVariants({
        sourcePath: localOriginal,
        outFlacPath: flacOut,
        outOpusPath: opusOut,
      });
      ffmpegSummary = transcode.ffmpegSummary;

      const datePrefix = contrib.recordingDate.slice(0, 7) || new Date().toISOString().slice(0, 7);

      if (!hasFlac) {
        const flacBuf = await fsp.readFile(flacOut);
        const flacKey = `flac/${datePrefix}/${contrib.contributionCode}.flac`;
        const storedFlac = await storePrivateObject(flacKey, flacBuf, 'audio/flac');
        await db
          .insert(audioStorageVariants)
          .values({
            contributionId,
            variantType: 'flac_16k',
            storageProvider: storedFlac.provider,
            objectKey: storedFlac.objectKey,
            mimeType: 'audio/flac',
            codec: 'flac',
            sampleRateHz: 16000,
            bitrateKbps: Math.round((flacBuf.length * 8) / Math.max(0.5, meta.durationSeconds || 1) / 1000),
            channels: 1,
            fileSizeBytes: flacBuf.length,
            sha256: sha256Hex(flacBuf),
          })
          .onConflictDoNothing();
      }

      if (!hasOpus) {
        const opusBuf = await fsp.readFile(opusOut);
        const opusKey = `opus/${datePrefix}/${contrib.contributionCode}.opus`;
        const storedOpus = await storePrivateObject(opusKey, opusBuf, 'audio/opus');
        await db
          .insert(audioStorageVariants)
          .values({
            contributionId,
            variantType: 'opus_playback',
            storageProvider: storedOpus.provider,
            objectKey: storedOpus.objectKey,
            mimeType: 'audio/ogg',
            codec: 'opus',
            sampleRateHz: 24000,
            bitrateKbps: 32,
            channels: 1,
            fileSizeBytes: opusBuf.length,
            sha256: sha256Hex(opusBuf),
          })
          .onConflictDoNothing();
      }
    }

    stageMap.compression = {
      status: 'completed',
      detail: ffmpegSummary,
      at: new Date().toISOString(),
    };
    await updatePipelineStage(contributionId, contrib.status === 'approved' ? 'completed' : 'human_review', stageMap, {
      ffmpegCommandSummary: ffmpegSummary,
      originalArchived: true,
      alignmentSummary: `Duration ${meta.durationSeconds.toFixed(2)}s vs ${contrib.transcriptText.split(/\s+/).filter(Boolean).length} words`,
      finishedAt: new Date(),
    });

    if (contrib.status === 'processing' || contrib.status === 'submitted') {
      await db
        .update(audioContributions)
        .set({ status: 'pending_review', updatedAt: new Date() })
        .where(eq(audioContributions.id, contributionId));
    }
  } catch (err: any) {
    stageMap.compression = { status: 'failed', detail: err?.message || 'FFmpeg error', at: new Date().toISOString() };
    await updatePipelineStage(contributionId, 'failed', stageMap, {
      errorMessage: err?.message || 'Audio pipeline failed.',
      finishedAt: new Date(),
    });
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function drainAudioProcessingQueue() {
  if (workerRunning) return;
  workerRunning = true;
  try {
    while (processingQueue.length > 0) {
      const nextId = processingQueue.shift();
      if (typeof nextId === 'number') {
        await processContributionAudioPipeline(nextId);
      }
    }
  } finally {
    workerRunning = false;
  }
}

// ============================================================================
// TEMPORARY CHUNK CLEANUP & STORAGE METRICS
// ============================================================================

export async function getOrCreateRetentionPolicy() {
  const [existing] = await db
    .select()
    .from(storageRetentionPolicies)
    .where(eq(storageRetentionPolicies.policyName, 'default'))
    .limit(1);
  if (existing) return existing;
  const [created] = await db
    .insert(storageRetentionPolicies)
    .values({ policyName: 'default' })
    .onConflictDoNothing()
    .returning();
  return (
    created ||
    (
      await db
        .select()
        .from(storageRetentionPolicies)
        .where(eq(storageRetentionPolicies.policyName, 'default'))
        .limit(1)
    )[0]
  );
}

export async function cleanupExpiredTempUploads(): Promise<{
  expiredSessionsCleaned: number;
  bytesReclaimed: number;
}> {
  const policy = await getOrCreateRetentionPolicy();
  const cutoff = new Date(Date.now() - policy.tempUploadTtlHours * 3600 * 1000);
  const now = new Date();

  const candidates = await db
    .select()
    .from(uploadSessions)
    .where(
      and(
        inArray(uploadSessions.status, ['initiated', 'uploading', 'aborted']),
        lt(uploadSessions.expiresAt, now)
      )
    );

  const olderOrExpired = candidates.filter(c => c.expiresAt < now || c.createdAt < cutoff);
  let bytesReclaimed = 0;
  let cleaned = 0;

  for (const sess of olderOrExpired) {
    try {
      const dir = safeVaultPath(sess.tempDirKey);
      if (fs.existsSync(dir)) {
        const entries = await fsp.readdir(dir);
        for (const f of entries) {
          const st = await fsp.stat(path.join(dir, f)).catch(() => null);
          if (st) bytesReclaimed += st.size;
        }
        await fsp.rm(dir, { recursive: true, force: true });
      }
      await db
        .update(uploadSessions)
        .set({ status: 'expired', updatedAt: new Date() })
        .where(eq(uploadSessions.id, sess.id));
      cleaned += 1;
    } catch {
      // Ignore single cleanup error
    }
  }

  return { expiredSessionsCleaned: cleaned, bytesReclaimed };
}

export async function computeTempStorageBytes(): Promise<{ tempFilesCount: number; tempBytes: number }> {
  const tempRoot = path.join(PRIVATE_VAULT_ROOT, TEMP_CHUNKS_SUBDIR);
  if (!fs.existsSync(tempRoot)) return { tempFilesCount: 0, tempBytes: 0 };
  let tempFilesCount = 0;
  let tempBytes = 0;

  async function walk(dir: string) {
    const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        await walk(full);
      } else if (e.isFile()) {
        const st = await fsp.stat(full).catch(() => null);
        if (st) {
          tempFilesCount += 1;
          tempBytes += st.size;
        }
      }
    }
  }

  await walk(tempRoot);
  return { tempFilesCount, tempBytes };
}

export async function computeDatasetProtectedIds(): Promise<Set<number>> {
  const linked = await db.select({ contributionId: datasetItems.contributionId }).from(datasetItems);
  return new Set(linked.map(r => r.contributionId));
}
