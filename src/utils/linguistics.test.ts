import test from 'node:test';
import assert from 'node:assert/strict';
import {
  romanToMeiteiMayek,
  meiteiMayekToRoman,
  detectScript,
  calculateSimilarity,
  assessAudioQuality,
  VERIFIED_LEXICON,
} from './linguistics';

test('detectScript identifies scripts correctly', () => {
  assert.equal(detectScript('ꯈꯨꯔꯨꯝꯖꯔꯤ'), 'meitei_mayek');
  assert.equal(detectScript('Khurumjari eikhoi'), 'romanized');
  assert.equal(detectScript('Hello, how are you today?'), 'english');
});

test('romanToMeiteiMayek accurately transliterates verified lexicon items', () => {
  const result = romanToMeiteiMayek('khurumjari');
  assert.equal(result, VERIFIED_LEXICON.khurumjari.meitei);

  const thagatchari = romanToMeiteiMayek('thagatchari');
  assert.equal(thagatchari, VERIFIED_LEXICON.thagatchari.meitei);
});

test('meiteiMayekToRoman reverse maps verified entries', () => {
  const roman = meiteiMayekToRoman(VERIFIED_LEXICON.khurumjari.meitei);
  assert.equal(roman.toLowerCase(), 'khurumjari');
});

test('calculateSimilarity computes accurate string matching', () => {
  assert.equal(calculateSimilarity('Khurumjari', 'Khurumjari'), 1.0);
  const sim = calculateSimilarity('Khurumjari', 'Khurumzari');
  assert.ok(sim > 0.8 && sim < 1.0, 'Close spelling variant should have high similarity');
  const distant = calculateSimilarity('Khurumjari', 'Manipur');
  assert.ok(distant < 0.5, 'Distant words should have lower similarity');
});

test('assessAudioQuality enforces strict training dataset thresholds', () => {
  // Good quality sample
  const goodReport = assessAudioQuality({
    durationSeconds: 3.5,
    noiseLevelDb: -48,
    silenceRatio: 0.15,
    clippingDetected: false,
  });
  assert.ok(goodReport.isEligibleForTraining, 'Clean recording should be eligible for training');
  assert.ok(goodReport.qualityScore >= 80, 'Clean recording should have high quality score');
  assert.equal(goodReport.warnings.length, 0);

  // Clipped sample with high noise
  const badReport = assessAudioQuality({
    durationSeconds: 0.4, // too short
    noiseLevelDb: -22,    // noisy
    silenceRatio: 0.6,    // too much silence
    clippingDetected: true,
  });
  assert.equal(badReport.isEligibleForTraining, false, 'Clipped recording must NOT be eligible');
  assert.ok(badReport.warnings.length >= 2, 'Should flag multiple warnings');
});
