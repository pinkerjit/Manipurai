import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateManipuriScriptConsistency,
  evaluateAcousticHealth,
  filterExportEligibleItems,
  buildHuggingFaceDatasetPackage,
  buildCoquiTtsDatasetPackage,
  generateWhisperSttTrainingScript,
  generateCoquiVitsTtsTrainingScript,
  generateCloudRunGcsDeployScript,
  computeDeployReadiness,
  type HybridExportDatasetItem,
} from './hybridSpeechCore.ts';

test('validateManipuriScriptConsistency detects Romanized, Meitei Mayek, mixed, and digits', () => {
  const rom = validateManipuriScriptConsistency({ transcript: 'Khurumjari Imphal' });
  assert.equal(rom.valid, true);
  assert.equal(rom.detectedScript, 'romanized');
  assert.equal(rom.warnings.length, 0);

  const mayek = validateManipuriScriptConsistency({ transcript: 'ꯈꯨꯔꯨꯝꯖꯔꯤ' });
  assert.equal(mayek.valid, true);
  assert.equal(mayek.detectedScript, 'meitei_mayek');
  assert.equal(mayek.hasMeiteiMayek, true);

  const mixed = validateManipuriScriptConsistency({
    transcript: 'ꯈꯨꯔꯨꯝꯖꯔꯤ Khurumjari 2026',
    expectedScript: 'meitei_mayek',
  });
  assert.equal(mixed.detectedScript, 'mixed');
  assert.equal(mixed.hasDigits, true);
  assert.ok(mixed.warnings.length >= 2);
});

test('evaluateAcousticHealth scores studio clean TTS vs STT acceptable vs poor SNR', () => {
  const clean = evaluateAcousticHealth({
    rmsDbfs: -18,
    noiseFloorDb: -48,
    clippingDetected: false,
    silenceRatio: 0.15,
    durationSec: 3.2,
  });
  assert.equal(clean.snrDb, 30);
  assert.equal(clean.ttsClean, true);
  assert.equal(clean.tier, 'tts_studio_clean');

  const clipped = evaluateAcousticHealth({
    rmsDbfs: -6,
    noiseFloorDb: -42,
    clippingDetected: true,
    silenceRatio: 0.1,
    durationSec: 2.5,
  });
  assert.equal(clipped.ttsClean, false);
  assert.equal(clipped.sttUsable, true);
  assert.equal(clipped.tier, 'stt_acceptable');

  const poor = evaluateAcousticHealth({
    rmsDbfs: -34,
    noiseFloorDb: -38,
    clippingDetected: false,
    silenceRatio: 0.85,
    durationSec: 0.2,
  });
  assert.equal(poor.sttUsable, false);
  assert.equal(poor.tier, 'needs_rerecording');
});

test('HuggingFace & Coqui exporters enforce consent gates and preserve metadata safely', () => {
  const items: HybridExportDatasetItem[] = [
    {
      recordCode: 'VREC-001',
      split: 'train',
      audioObjectKey: 'flac_16k/VREC-001.flac',
      originalAudioObjectKey: 'original/VREC-001.wav',
      opusAudioObjectKey: 'opus_32k/VREC-001.opus',
      transcript: 'Khurumjari Imphal',
      meiteiMayek: 'ꯈꯨꯔꯨꯝꯖꯔꯤ',
      englishTranslation: 'Greetings Imphal',
      dialect: 'Imphal Central Standard',
      speakerAnonymousId: 'VSPK-AAA1',
      durationSec: 2.4,
      sourceModule: 'DICTIONARY_VOICE',
      detectedLanguage: 'manipuri',
      detectedScript: 'romanized',
      consentAiTraining: true,
      consentExport: true,
      licenseCode: 'CC-BY-4.0',
    },
    {
      recordCode: 'VREC-NOCONSENT',
      split: 'val',
      audioObjectKey: 'flac_16k/VREC-NOCONSENT.flac',
      transcript: '=cmd|calc',
      dialect: 'Thoubal',
      speakerAnonymousId: 'VSPK-BBB2',
      durationSec: 1.9,
      sourceModule: 'VOICE_ASSISTANT',
      detectedLanguage: 'manipuri',
      detectedScript: 'romanized',
      consentAiTraining: false,
      consentExport: false,
    },
    {
      recordCode: 'VREC-002',
      split: 'val',
      audioObjectKey: 'flac_16k/VREC-002.flac',
      originalAudioObjectKey: 'original/VREC-002.wav',
      transcript: '=SUM(A1:A2) Thagatchari',
      meiteiMayek: 'ꯊꯥꯒꯠꯆꯔꯤ',
      dialect: 'Moirang',
      speakerAnonymousId: 'VSPK-CCC3',
      durationSec: 1.8,
      sourceModule: 'COMMUNITY_CONTRIBUTION',
      detectedLanguage: 'manipuri',
      detectedScript: 'romanized',
      consentAiTraining: true,
      consentExport: true,
    },
  ];

  const eligible = filterExportEligibleItems(items);
  assert.equal(eligible.length, 2);

  const hf = buildHuggingFaceDatasetPackage({
    versionCode: 'VDS-STT-TEST',
    name: 'Manipuri Test Corpus',
    taskType: 'stt',
    items,
  });
  assert.equal(hf.eligibleCount, 2);
  assert.equal(hf.excludedCount, 1);
  assert.ok(!hf.metadataCsv.includes('VREC-NOCONSENT'));
  assert.ok(hf.metadataCsv.includes("'=SUM(A1:A2) Thagatchari")); // formula injection neutralized
  assert.ok(hf.metadataCsv.includes('original/VREC-001.wav'));
  assert.ok(hf.readmeMd.includes('Manipuri Test Corpus'));

  const coqui = buildCoquiTtsDatasetPackage({
    versionCode: 'VDS-TTS-TEST',
    name: 'Manipuri Coqui Test',
    items,
  });
  assert.equal(coqui.eligibleCount, 2);
  assert.ok(coqui.metadataTrainCsv.includes('flac_16k/VREC-001.flac|VSPK-AAA1|Khurumjari Imphal'));
  assert.ok(coqui.metadataValCsv.includes('VSPK-CCC3'));
  assert.equal(coqui.metadataTestCsv, '');
});

test('Python training scripts and Cloud Run deploy scripts contain required CPU-first & GCS steps', () => {
  const whisper = generateWhisperSttTrainingScript({ datasetVersionCode: 'VDS-STT-1', epochs: 12 });
  assert.ok(whisper.includes('no_cuda=not use_cuda'));
  assert.ok(whisper.includes('WhisperForConditionalGeneration'));

  const vits = generateCoquiVitsTtsTrainingScript({ datasetVersionCode: 'VDS-TTS-1', epochs: 50 });
  assert.ok(vits.includes('0xABC0'));
  assert.ok(vits.includes('metadata_train.csv'));

  const deploy = generateCloudRunGcsDeployScript({ projectId: 'sayol-prod', bucketName: 'sayol-private-voice' });
  assert.ok(deploy.includes('gcloud storage buckets create'));
  assert.ok(deploy.includes('gcloud run deploy'));

  const readiness = computeDeployReadiness({ DATABASE_URL: 'postgres://localhost/db', GCS_VOICE_BUCKET: 'sayol-bucket' });
  assert.equal(readiness.cpuModeActive, true);
  assert.equal(readiness.checks.find(c => c.id === 'gcs_bucket')?.configured, true);
});
