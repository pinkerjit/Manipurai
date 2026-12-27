/**
 * SAYOL AI – Hybrid Speech Service (Server-Side Only)
 *
 * 1. Optional Gemini Audio STT using @google/genai Interactions API
 *    (`gemini-3.5-transcribe` on v1beta) with explicit human-review & Manipuri verification notes.
 * 2. CPU-first local FFmpeg signal QA / SNR / clipping analyzer reusing audioPipelineService.
 * 3. Configurable External TTS Provider Adapter (FastAPI VITS / external HTTP TTS API)
 *    with zero client-side key exposure.
 */

import { GoogleGenAI } from '@google/genai';
import crypto from 'crypto';
import fsp from 'fs/promises';
import path from 'path';
import {
  PRIVATE_VAULT_ROOT,
  TEMP_CHUNKS_SUBDIR,
  analyzeAudioSignals,
  probeAudioFile,
} from './audioPipelineService.ts';
import { evaluateAcousticHealth, type AcousticHealthResult } from './hybridSpeechCore.ts';

// Dedicated audio client pinned to v1beta per Gemini Speech & Audio SDK requirements
const geminiKey = process.env['GEMINI_API_KEY'];
export const audioAi =
  geminiKey && geminiKey !== 'MY_GEMINI_API_KEY'
    ? new GoogleGenAI({
        apiKey: geminiKey,
        apiVersion: 'v1beta',
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      })
    : null;

export function isGeminiAudioSttConfigured(env: Record<string, string | undefined> = process.env): boolean {
  const key = String(env['GEMINI_API_KEY'] || '').trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

export interface CpuAudioProbeReport {
  durationSeconds: number;
  sampleRateHz: number;
  channels: number;
  codec: string;
  bitrateKbps: number;
  silenceRatio: number;
  noiseFloorDb: number;
  rmsDbfs: number;
  clippingDetected: boolean;
  acousticHealth: AcousticHealthResult;
}

export async function analyzeAudioBufferOnCpu(
  audioBuffer: Buffer,
  mimeType: string
): Promise<CpuAudioProbeReport> {
  const ext =
    mimeType.includes('wav')
      ? 'wav'
      : mimeType.includes('ogg') || mimeType.includes('opus')
      ? 'ogg'
      : mimeType.includes('flac')
      ? 'flac'
      : mimeType.includes('mp3') || mimeType.includes('mpeg')
      ? 'mp3'
      : mimeType.includes('mp4') || mimeType.includes('m4a')
      ? 'm4a'
      : 'webm';

  const tempDir = path.resolve(PRIVATE_VAULT_ROOT, TEMP_CHUNKS_SUBDIR);
  await fsp.mkdir(tempDir, { recursive: true, mode: 0o700 });
  const tempPath = path.join(tempDir, `probe-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`);

  try {
    await fsp.writeFile(tempPath, audioBuffer, { mode: 0o600 });
    const probed = await probeAudioFile(tempPath);
    const sig = await analyzeAudioSignals(tempPath, Math.max(0.2, probed.durationSeconds));
    const acousticHealth = evaluateAcousticHealth({
      rmsDbfs: sig.normalizedRmsDb,
      noiseFloorDb: sig.noiseFloorDb,
      clippingDetected: sig.clippingDetected,
      silenceRatio: sig.silenceRatio,
      durationSec: probed.durationSeconds,
    });

    return {
      durationSeconds: probed.durationSeconds,
      sampleRateHz: probed.sampleRateHz,
      channels: probed.channels,
      codec: probed.codec,
      bitrateKbps: probed.bitrateKbps,
      silenceRatio: sig.silenceRatio,
      noiseFloorDb: sig.noiseFloorDb,
      rmsDbfs: sig.normalizedRmsDb,
      clippingDetected: sig.clippingDetected,
      acousticHealth,
    };
  } finally {
    await fsp.unlink(tempPath).catch(() => {});
  }
}

export async function transcribeWithGeminiAudio(params: {
  audioBuffer: Buffer;
  mimeType: string;
  vocabularyHints?: string[];
  scriptPreference?: string;
}): Promise<{
  text: string;
  model: string;
  latencyMs: number;
  honestNotice: string;
}> {
  if (!audioAi) {
    throw new Error('GEMINI_API_KEY is not configured on the backend server.');
  }

  const started = Date.now();
  const cleanMime = (params.mimeType || 'audio/wav').split(';')[0].trim().toLowerCase();
  const hintsLine =
    params.vocabularyHints && params.vocabularyHints.length > 0
      ? ` Optional Manipuri vocabulary hints (use ONLY if phonetically matching the speech; never force unrelated words): ${params.vocabularyHints.slice(0, 25).join(', ')}.`
      : '';

  const prompt =
    `Transcribe the spoken audio faithfully in Romanized Manipuri (Meiteilon) and/or English if spoken. ` +
    `Preserve unfamiliar or dialectal Manipuri words phonetically instead of replacing them with guesses. ` +
    `Output only the plain transcript text without timestamps or commentary.${hintsLine}`;

  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.5-transcribe',
    input: [
      {
        type: 'audio',
        data: params.audioBuffer.toString('base64'),
        mime_type: cleanMime,
      },
      {
        type: 'text',
        text: prompt,
      },
    ],
    store: false,
  });

  const text = String(interaction.output_text || '').trim();
  const latencyMs = Date.now() - started;

  return {
    text,
    model: 'gemini-3.5-transcribe',
    latencyMs,
    honestNotice:
      'Experimental Gemini Audio transcription draft — Manipuri accuracy is unverified without human review. Edit transcript below before saving or training.',
  };
}

export async function invokeExternalTtsAdapter(params: {
  adapterId: string;
  text: string;
  romanized: string;
  meiteiMayek: string;
  style: string;
  speed: number;
  pitch: number;
  volume: number;
  dialect?: string;
}): Promise<{
  audioBase64: string;
  mimeType: string;
  providerEndpoint: string;
} | null> {
  const isFastApi = params.adapterId === 'sayol_vits_fastapi';
  const endpoint = isFastApi
    ? String(process.env['TTS_WORKER_URL'] || '').trim()
    : String(process.env['EXTERNAL_TTS_API_URL'] || '').trim();
  const apiKey = String(process.env['EXTERNAL_TTS_API_KEY'] || '').trim();

  if (!endpoint) return null;

  const targetUrl = endpoint.endsWith('/synthesize') || endpoint.includes('/tts')
    ? endpoint
    : `${endpoint.replace(/\/+$/, '')}/synthesize`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (!isFastApi && apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(targetUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      text: params.text,
      romanized: params.romanized,
      meitei_mayek: params.meiteiMayek,
      style: params.style,
      speed: params.speed,
      pitch: params.pitch,
      volume: params.volume,
      dialect: params.dialect || 'Imphal Central Standard',
    }),
    signal: AbortSignal.timeout(25000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`External TTS adapter returned HTTP ${response.status}: ${errText.slice(0, 180)}`);
  }

  const respMime = (response.headers.get('content-type') || '').toLowerCase();
  if (respMime.startsWith('audio/') || respMime.includes('octet-stream')) {
    const arr = Buffer.from(await response.arrayBuffer());
    return {
      audioBase64: arr.toString('base64'),
      mimeType: respMime.startsWith('audio/') ? respMime.split(';')[0] : 'audio/wav',
      providerEndpoint: targetUrl,
    };
  }

  const json = (await response.json()) as any;
  if (json?.audioBase64) {
    return {
      audioBase64: String(json.audioBase64),
      mimeType: String(json.mimeType || 'audio/wav'),
      providerEndpoint: targetUrl,
    };
  }

  throw new Error('External TTS adapter did not return playable audio bytes.');
}
