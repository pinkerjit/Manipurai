import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  assignSpeakerDisjointSplits,
  buildColabTrainingBundle,
  buildCsvManifest,
  buildJsonlManifest,
  classifyManipuriSpeech,
  computeUniqueRewardRef,
  detectSensitiveVoiceContent,
  evaluateVoiceEligibility,
  normalizeAudioFormat,
} from './voiceDataEngineCore.ts';

describe('voiceDataEngineCore', () => {
  it('normalizes all supported audio formats cleanly', () => {
    assert.equal(normalizeAudioFormat('audio/wav'), 'wav');
    assert.equal(normalizeAudioFormat('audio/flac'), 'flac');
    assert.equal(normalizeAudioFormat('audio/mpeg'), 'mp3');
    assert.equal(normalizeAudioFormat('audio/x-m4a'), 'm4a');
    assert.equal(normalizeAudioFormat('audio/webm;codecs=opus'), 'webm');
    assert.equal(normalizeAudioFormat('audio/ogg'), 'opus');
    assert.equal(normalizeAudioFormat('application/octet-stream', 'clip.m4a'), 'm4a');
    assert.equal(normalizeAudioFormat('application/pdf', 'doc.pdf'), null);
  });

  it('classifies Romanized Manipuri, Meitei Mayek, English, and code-switching', () => {
    const roman = classifyManipuriSpeech('Khurumjari nangi ming kari koui?');
    assert.equal(roman.detectedLanguage, 'manipuri');
    assert.equal(roman.detectedScript, 'romanized');
    assert.equal(roman.contentLevel, 'sentence');
    assert.equal(roman.codeSwitchingDetected, false);

    const word = classifyManipuriSpeech('Khurumjari');
    assert.equal(word.contentLevel, 'word');

    const mayek = classifyManipuriSpeech('ꯈꯨꯔꯨꯝꯖꯔꯤ');
    assert.equal(mayek.detectedLanguage, 'manipuri');
    assert.equal(mayek.detectedScript, 'meitei_mayek');

    const mixed = classifyManipuriSpeech('Please translate Khurumjari to English');
    assert.equal(mixed.detectedLanguage, 'mixed');
    assert.equal(mixed.codeSwitchingDetected, true);

    const english = classifyManipuriSpeech('Hello good morning please help me');
    assert.equal(english.detectedLanguage, 'english');
    assert.equal(english.detectedScript, 'english');

    const conv = classifyManipuriSpeech('Khurumjari', { isConversationalSource: true });
    assert.equal(conv.contentLevel, 'conversational');
  });

  it('detects sensitive personal/financial data for Voice Assistant protection', () => {
    assert.equal(detectSensitiveVoiceContent('My password is secret').flagged, true);
    assert.equal(detectSensitiveVoiceContent('OTP is 482910').flagged, true);
    assert.equal(detectSensitiveVoiceContent('Send money to testuser@okaxis').flagged, true);
    assert.equal(detectSensitiveVoiceContent('Call me at 9876543210').flagged, true);
    assert.equal(detectSensitiveVoiceContent('Email me at person@example.com').flagged, true);
    assert.equal(detectSensitiveVoiceContent('Card 4532 1234 5678 9012').flagged, true);
    assert.equal(detectSensitiveVoiceContent('Khurumjari eigi ming Tomba koui').flagged, false);
  });

  it('enforces strict consent and stricter TTS eligibility rules', () => {
    const base = {
      consent: {
        serviceProcessing: true,
        personalLearning: true,
        publicSharing: true,
        aiTraining: true,
        datasetExport: true,
      },
      qualityScore: 88,
      clippingDetected: false,
      invalidAudio: false,
      silenceRatio: 0.15,
      durationSec: 2.5,
      transcriptText: 'Khurumjari eigi ming Tomba koui',
      transcriptVerified: true,
      reviewStatus: 'approved',
      sensitiveContentFlag: false,
      isExactAudioDuplicate: false,
      malwareScanStatus: 'clean',
    };

    const full = evaluateVoiceEligibility(base);
    assert.equal(full.sttEligible, true);
    assert.equal(full.ttsEligible, true);
    assert.equal(full.publicDictionaryEligible, true);
    assert.equal(full.exportEligible, true);

    // Without explicit AI training consent -> blocked from STT/TTS/export
    const noTraining = evaluateVoiceEligibility({
      ...base,
      consent: { ...base.consent, aiTraining: false, datasetExport: false },
    });
    assert.equal(noTraining.sttEligible, false);
    assert.equal(noTraining.ttsEligible, false);
    assert.equal(noTraining.exportEligible, false);
    assert.equal(noTraining.publicDictionaryEligible, true);

    // Clipping blocks TTS but allows STT if quality >= 50
    const clipped = evaluateVoiceEligibility({
      ...base,
      clippingDetected: true,
      qualityScore: 65,
    });
    assert.equal(clipped.sttEligible, true);
    assert.equal(clipped.ttsEligible, false);

    // Sensitive content blocks everything
    const sensitive = evaluateVoiceEligibility({
      ...base,
      sensitiveContentFlag: true,
    });
    assert.equal(sensitive.sttEligible, false);
    assert.equal(sensitive.ttsEligible, false);
    assert.equal(sensitive.publicDictionaryEligible, false);

    // Exact duplicate blocks training
    const dup = evaluateVoiceEligibility({
      ...base,
      isExactAudioDuplicate: true,
    });
    assert.equal(dup.sttEligible, false);
  });

  it('produces speaker-disjoint train/val/test splits with zero speaker leakage', () => {
    const items = [
      { id: '1', anonymousSpeakerId: 'VSPK-1' },
      { id: '2', anonymousSpeakerId: 'VSPK-1' },
      { id: '3', anonymousSpeakerId: 'VSPK-2' },
      { id: '4', anonymousSpeakerId: 'VSPK-3' },
      { id: '5', anonymousSpeakerId: 'VSPK-4' },
      { id: '6', anonymousSpeakerId: 'VSPK-5' },
    ];
    const result = assignSpeakerDisjointSplits(items);
    assert.equal(result.hasLeakage, false);
    assert.ok(result.trainSpeakers.length >= 1);
    assert.ok(result.testSpeakers.length >= 1);
    const s1Splits = new Set(result.assignments.filter(a => a.item.anonymousSpeakerId === 'VSPK-1').map(a => a.split));
    assert.equal(s1Splits.size, 1);
  });

  it('generates identical unique reward keys across modules for identical audio SHA-256', () => {
    const sha = 'abcdef1234567890abcdef1234567890';
    const r1 = computeUniqueRewardRef('DICTIONARY_VOICE', sha);
    const r2 = computeUniqueRewardRef('MY_VOCABULARY', sha);
    const r3 = computeUniqueRewardRef('VOICE_ASSISTANT', sha);
    assert.equal(r1.rewardReferenceKey, r2.rewardReferenceKey);
    assert.equal(r1.rewardEligible, true);
    assert.equal(r2.rewardEligible, false);
    assert.equal(r3.rewardEligible, false);
  });

  it('exports safe CSV, JSONL, and honest Colab bundle manifests', () => {
    const items = [
      {
        recordCode: 'VREC-001',
        split: 'train' as const,
        audioObjectKey: 'voice-engine/flac/vrec-001.flac',
        transcript: '=cmd|calc', // formula injection test
        meiteiMayek: 'ꯈꯨꯔꯨꯝꯖꯔꯤ',
        englishTranslation: 'Hello',
        dialect: 'Imphal Central Standard',
        speakerAnonymousId: 'VSPK-ABC',
        durationSec: 1.82,
        sourceModule: 'DICTIONARY_VOICE',
        detectedLanguage: 'manipuri',
        detectedScript: 'romanized',
      },
    ];
    const csv = buildCsvManifest(items);
    assert.ok(csv.includes('"\'=cmd|calc"'));
    const jsonl = buildJsonlManifest(items);
    const parsed = JSON.parse(jsonl);
    assert.equal(parsed.record_code, 'VREC-001');
    const colab = buildColabTrainingBundle({ versionCode: 'VDS-v1.0', taskType: 'stt', items });
    assert.equal(colab.status, 'manifest_ready_awaiting_external_gpu');
    assert.ok(colab.honestNotice.includes('No GPU model training has executed'));
  });
});
