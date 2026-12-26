import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkConsentEligibility,
  computeCer,
  computeWer,
  canDeployModel,
  evaluateQualityChecks,
  getTtsAdapters,
  splitDatasetBySpeaker,
  validateAudioUpload,
  validateTtsStyle,
} from './voiceAdapters';

test('TTS adapter enforces real supported styles only', () => {
  const adapters = getTtsAdapters({});
  const local = adapters.find(a => a.id === 'sayol_phonetic_preview')!;
  assert.equal(validateTtsStyle(local, 'natural').valid, true);
  assert.equal(validateTtsStyle(local, 'calm').valid, true);
  assert.equal(validateTtsStyle(local, 'laughing').valid, false);
  assert.equal(validateTtsStyle(local, 'whispering').valid, false);
});

test('Consent gating strictly separates all 4 flags plus explicit voice cloning', () => {
  const dictOnly = {
    publicDictionaryDisplay: true,
    publicAudioPlayback: true,
    aiModelTraining: false,
    datasetExportRedistribution: false,
    voiceCloningExplicit: false,
  };
  assert.equal(checkConsentEligibility(dictOnly, 'dictionary_display'), true);
  assert.equal(checkConsentEligibility(dictOnly, 'public_playback'), true);
  assert.equal(checkConsentEligibility(dictOnly, 'ai_training'), false);
  assert.equal(checkConsentEligibility(dictOnly, 'dataset_export'), false);
  assert.equal(checkConsentEligibility(dictOnly, 'voice_cloning'), false);

  const trainingOnly = {
    publicDictionaryDisplay: false,
    publicAudioPlayback: false,
    aiModelTraining: true,
    datasetExportRedistribution: false,
    voiceCloningExplicit: false,
  };
  assert.equal(checkConsentEligibility(trainingOnly, 'ai_training'), true);
  assert.equal(checkConsentEligibility(trainingOnly, 'dataset_export'), false);
  assert.equal(checkConsentEligibility(trainingOnly, 'voice_cloning'), false);
});

test('Audio upload validation rejects invalid formats and oversize files', () => {
  const bad = validateAudioUpload({
    mimeType: 'application/x-msdownload',
    fileSizeBytes: 50 * 1024 * 1024,
    durationSeconds: 0.1,
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.length >= 3);

  const good = validateAudioUpload({
    mimeType: 'audio/wav',
    fileSizeBytes: 240_000,
    durationSeconds: 3.4,
  });
  assert.equal(good.ok, true);
});

test('Speaker-separated split prevents leakage across train/val/test', () => {
  const items = [
    { id: 1, speakerId: 10 },
    { id: 2, speakerId: 10 },
    { id: 3, speakerId: 20 },
    { id: 4, speakerId: 30 },
    { id: 5, speakerId: 40 },
    { id: 6, speakerId: 50 },
  ];
  const result = splitDatasetBySpeaker(items);
  assert.equal(result.hasLeakage, false);
  const spk10Splits = new Set(result.assignments.filter(a => a.item.speakerId === 10).map(a => a.split));
  assert.equal(spk10Splits.size, 1);
  assert.ok(result.testSpeakers.length >= 1);
});

test('WER, CER, QA checks, and deployment gate compute accurately', () => {
  assert.equal(computeWer('eikhoi manipurda leijei', 'eikhoi manipurda leijei'), 0);
  assert.ok(computeWer('eikhoi manipurda leijei', 'eikhoi imphalda leijei') > 0);
  assert.equal(computeCer('sayol', 'sayol'), 0);
  assert.ok(computeCer('sayol', 'sayal') === 0.2);

  const qa = evaluateQualityChecks({
    durationSeconds: 2.5,
    silenceRatio: 0.7,
    clippingDetected: true,
    noiseFloorDb: -22,
    isDuplicate: false,
  });
  assert.ok(qa.overallScore < 60);
  assert.ok(qa.notes.length >= 2);

  assert.equal(canDeployModel({ evaluationCount: 0, adminApproved: true, status: 'candidate' }).allowed, false);
  assert.equal(canDeployModel({ evaluationCount: 1, adminApproved: false, status: 'evaluated' }).allowed, false);
  assert.equal(canDeployModel({ evaluationCount: 1, adminApproved: true, status: 'evaluated' }).allowed, true);
});
