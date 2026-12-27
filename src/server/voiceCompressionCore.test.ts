/**
 * Unit tests for Voice & Speech Compression Engine Core Logic
 * Run via: npx --yes tsx --test src/server/voiceCompressionCore.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_COMPRESSION_PROFILES,
  OPEN_SOURCE_DEPENDENCY_INVENTORY,
  buildCompressionIdempotencyKey,
  buildUniformStorageObjectKey,
  calculateActualCompressionMetrics,
  estimateMonthlyGcsCostUsd,
  shouldSkipCompressionForInput,
  validateProfileUpdate,
} from './voiceCompressionCore.ts';

test('defines all 5 standard Opus compression profiles with voice_standard as default', () => {
  const keys = DEFAULT_COMPRESSION_PROFILES.map((p) => p.profileKey);
  assert.deepEqual(keys, [
    'voice_low_bandwidth',
    'voice_standard',
    'voice_high_quality',
    'voice_streaming',
    'voice_archive',
  ]);
  const defaults = DEFAULT_COMPRESSION_PROFILES.filter((p) => p.isDefault);
  assert.equal(defaults.length, 1);
  assert.equal(defaults[0].profileKey, 'voice_standard');
  assert.equal(defaults[0].codec, 'opus');
});

test('calculates actual storage savings and compression ratios honestly', () => {
  const m = calculateActualCompressionMetrics(160000, 16000);
  assert.equal(m.storageSavedBytes, 144000);
  assert.equal(m.compressionRatio, 10);
  assert.equal(m.savedPercent, 90);
  assert.equal(m.compressionEffective, true);

  // Compressed larger than original edge case -> storageSavedBytes clamped to 0, compressionEffective false
  const larger = calculateActualCompressionMetrics(4000, 5000);
  assert.equal(larger.storageSavedBytes, 0);
  assert.equal(larger.compressionEffective, false);
  assert.ok(larger.savedPercent < 0);

  // Zero-byte safeguard
  const zero = calculateActualCompressionMetrics(0, 0);
  assert.equal(zero.compressionRatio, 1);
  assert.equal(zero.compressionEffective, false);
});

test('enforces strict bounds when validating compression profile updates', () => {
  assert.equal(
    validateProfileUpdate({ bitrateKbps: 24, sampleRateHz: 16000, channels: 1, complexity: 10, application: 'voip' }).ok,
    true
  );
  const bad = validateProfileUpdate({
    bitrateKbps: 512,
    sampleRateHz: 44100, // Opus natively supports 8k/12k/16k/24k/48k
    channels: 6,
    complexity: 15,
    application: 'music_invalid',
  });
  assert.equal(bad.ok, false);
  assert.equal(bad.errors.length, 5);
});

test('prevents unnecessary re-compression of already-compressed Opus or when globally disabled', () => {
  const skipDisabled = shouldSkipCompressionForInput({
    compressionEnabled: false,
    inputCodec: 'pcm_s16le',
    targetBitrateKbps: 24,
  });
  assert.equal(skipDisabled.skip, true);
  assert.equal(skipDisabled.status, 'skipped_disabled');

  const skipOpus = shouldSkipCompressionForInput({
    compressionEnabled: true,
    inputCodec: 'opus',
    inputBitrateKbps: 24,
    targetBitrateKbps: 24,
  });
  assert.equal(skipOpus.skip, true);
  assert.equal(skipOpus.status, 'skipped_already_compressed');

  const compressWav = shouldSkipCompressionForInput({
    compressionEnabled: true,
    inputCodec: 'pcm_s16le',
    inputBitrateKbps: 256,
    targetBitrateKbps: 24,
  });
  assert.equal(compressWav.skip, false);
  assert.equal(compressWav.status, 'compress');
});

test('builds deterministic idempotency keys and uniform storage folder prefixes', () => {
  const k1 = buildCompressionIdempotencyKey('AbCdEf1234', 'voice_standard', 'opus');
  const k2 = buildCompressionIdempotencyKey('abcdef1234', 'voice_standard', 'opus');
  assert.equal(k1, k2);
  assert.equal(k1, 'vcomp:opus:voice_standard:abcdef1234');

  assert.equal(
    buildUniformStorageObjectKey({ tier: 'original', monthKey: '2026-12', recordCode: 'VREC-1', extension: '.wav' }),
    'original/2026-12/VREC-1.wav'
  );
  assert.equal(
    buildUniformStorageObjectKey({
      tier: 'compressed',
      monthKey: '2026-12',
      recordCode: 'VREC-1',
      extension: 'opus',
      profileKey: 'voice_standard',
    }),
    'compressed/2026-12/VREC-1.voice_standard.opus'
  );
  assert.equal(
    buildUniformStorageObjectKey({ tier: 'temp', monthKey: '2026-12', recordCode: 'TMP-9', extension: 'webm' }),
    'temp/2026-12/TMP-9.webm'
  );
});

test('enforces neural compression off by default and AudioDec blocked for commercial deployment', () => {
  const audiodec = OPEN_SOURCE_DEPENDENCY_INVENTORY.find((d) => d.name === 'AudioDec');
  assert.ok(audiodec);
  assert.equal(audiodec.blockedForCommercial, true);
  assert.equal(audiodec.defaultEnabled, false);

  const encodec = OPEN_SOURCE_DEPENDENCY_INVENTORY.find((d) => d.name.includes('encodec'));
  assert.ok(encodec);
  assert.equal(encodec.defaultEnabled, false);
  assert.equal(encodec.commercialSafe, false);

  const opus = OPEN_SOURCE_DEPENDENCY_INVENTORY.find((d) => d.name.includes('xiph/opus'));
  assert.ok(opus);
  assert.equal(opus.commercialSafe, true);
  assert.equal(opus.defaultEnabled, true);
});

test('estimates monthly GCS cost transparently', () => {
  const est = estimateMonthlyGcsCostUsd({
    originalBytes: 1024 * 1024 * 1024, // 1 GB
    compressedBytes: 100 * 1024 * 1024, // ~0.1 GB
    assetCount: 1000,
  });
  assert.equal(est.originalOnlyMonthlyUsd, 0.02);
  assert.ok(est.compressedOnlyMonthlyUsd < est.originalOnlyMonthlyUsd);
  assert.ok(est.projectedAnnualStorageSavingsIfTieredUsd > 0);
});
