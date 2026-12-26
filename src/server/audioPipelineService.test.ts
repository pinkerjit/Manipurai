import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  analyzeAudioSignals,
  probeAudioFile,
  runFfmpegVariants,
  safeVaultPath,
} from './audioPipelineService';
import {
  computeStorageRetentionPlan,
  mintSignedToken,
  scanBufferMalware,
  validateMagicBytes,
  verifySignedToken,
} from './voiceAdapters';

function buildTestWavBuffer(durationSec = 1.0, sampleRate = 16000): Buffer {
  const numSamples = Math.floor(durationSec * sampleRate);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 8000);
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  return buf;
}

test('Magic-byte validator and malware scanner block executables and scripts', () => {
  const wav = buildTestWavBuffer(0.5);
  assert.equal(validateMagicBytes(wav, 'audio/wav').ok, true);
  assert.equal(validateMagicBytes(wav, 'audio/wav').detectedFormat, 'wav');

  const exe = Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00\xff\xff', 'latin1');
  assert.equal(validateMagicBytes(exe, 'audio/wav').ok, false);
  assert.equal(scanBufferMalware(exe).clean, false);

  const script = Buffer.from('<script>alert(1)</script>');
  assert.equal(validateMagicBytes(script, 'audio/mpeg').ok, false);
  assert.equal(scanBufferMalware(script).clean, false);
});

test('Signed playback tokens enforce HMAC verification and expiration', () => {
  const secret = 'test-ephemeral-secret';
  const token = mintSignedToken(
    { objectKey: 'opus/2026-02/AUD-1.opus', contributionId: 42, variantType: 'opus_playback' },
    secret,
    60
  );
  const ok = verifySignedToken(token, secret, Math.floor(Date.now() / 1000));
  assert.equal(ok.valid, true);
  assert.equal(ok.payload?.contributionId, 42);

  const expired = verifySignedToken(token, secret, Math.floor(Date.now() / 1000) + 120);
  assert.equal(expired.valid, false);

  const tampered = verifySignedToken(`${token}x`, secret);
  assert.equal(tampered.valid, false);
});

test('Path confinement blocks directory traversal into private storage', () => {
  assert.throws(() => safeVaultPath('../../etc/passwd'));
  assert.throws(() => safeVaultPath('../server.ts'));
  assert.ok(safeVaultPath('flac/2026-02/AUD-1.flac').includes('.sayol_private_storage'));
});

test('Retention policy protects approved and dataset-linked assets from auto-deletion', () => {
  const plan = computeStorageRetentionPlan(
    [
      {
        contributionId: 1,
        contributionCode: 'AUD-1',
        status: 'approved',
        linkedToDataset: false,
        aiModelTrainingConsented: true,
        ageDays: 500,
        originalBytes: 100_000,
      },
      {
        contributionId: 2,
        contributionCode: 'AUD-2',
        status: 'pending_review',
        linkedToDataset: true,
        aiModelTrainingConsented: true,
        ageDays: 500,
        originalBytes: 200_000,
      },
      {
        contributionId: 3,
        contributionCode: 'AUD-3',
        status: 'rejected',
        linkedToDataset: false,
        aiModelTrainingConsented: false,
        ageDays: 400,
        originalBytes: 50_000,
      },
    ],
    {
      rawArchiveRetentionDays: 365,
      protectApprovedAssets: true,
      protectConsentedDatasetAssets: true,
    }
  );
  assert.equal(plan.protectedItems.length, 2);
  assert.equal(plan.eligibleForArchivePrune.length, 1);
  assert.equal(plan.reclaimableBytes, 50_000);
});

test('Real CPU FFmpeg & FFprobe encode Original WAV -> 16kHz FLAC and 32k Opus variants', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'sayol-ffmpeg-test-'));
  try {
    const srcWav = path.join(tmpDir, 'sample.wav');
    const outFlac = path.join(tmpDir, 'sample.flac');
    const outOpus = path.join(tmpDir, 'sample.opus');
    const wavBuf = buildTestWavBuffer(1.0, 44100);
    await fsp.writeFile(srcWav, wavBuf);

    const meta = await probeAudioFile(srcWav);
    assert.ok(meta.durationSeconds >= 0.9 && meta.durationSeconds <= 1.1);
    assert.equal(meta.sampleRateHz, 44100);

    const signals = await analyzeAudioSignals(srcWav, meta.durationSeconds);
    assert.equal(signals.clippingDetected, false);
    assert.ok(signals.silenceRatio <= 0.2);

    await runFfmpegVariants({ sourcePath: srcWav, outFlacPath: outFlac, outOpusPath: outOpus });
    assert.equal(fs.existsSync(outFlac), true);
    assert.equal(fs.existsSync(outOpus), true);

    const flacMeta = await probeAudioFile(outFlac);
    assert.equal(flacMeta.sampleRateHz, 16000);
    assert.equal(flacMeta.channels, 1);
    assert.equal(flacMeta.codec, 'flac');

    const opusStat = await fsp.stat(outOpus);
    assert.ok(opusStat.size > 0 && opusStat.size < wavBuf.length);
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
});
