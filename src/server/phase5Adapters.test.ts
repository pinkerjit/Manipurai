import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectInputLanguage,
  analyzePronunciationTranscript,
  validateFeedbackSubmission,
  buildDialectSafeWordByWord,
  computeLearningStats,
} from './phase5Adapters.ts';
import type { DictionaryEntry } from '../types/index.ts';

const sampleDict: DictionaryEntry[] = [
  {
    id: 'dict_001',
    wordEnglish: 'Hello',
    wordRomanized: 'Khurumjari',
    wordMeitei: 'ꯈꯨꯔꯨꯝꯖꯔꯤ',
    ipa: '/kʰu.ɾum.ɟə.ɾi/',
    partOfSpeech: 'interjection',
    meaning: 'Respectful greeting',
    definition: 'Respectful greeting',
    category: 'Greetings',
    dialect: 'Imphal Central Standard',
    alternativeSpellings: ['Khurumjaree'],
    synonyms: [],
    antonyms: [],
    examples: [],
    frequencyScore: 98,
    status: 'published',
    verifiedBy: 'admin',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  },
];

test('detectInputLanguage distinguishes English, Romanized, Meitei Mayek, and mixed input', () => {
  assert.equal(detectInputLanguage('Good morning friend'), 'english');
  assert.equal(detectInputLanguage('Khurumjari'), 'romanized');
  assert.equal(detectInputLanguage('ꯈꯨꯔꯨꯝꯖꯔꯤ'), 'meitei_mayek');
  assert.equal(detectInputLanguage('What does ꯈꯨꯔꯨꯝꯖꯔꯤ mean?'), 'mixed');
  assert.equal(detectInputLanguage('What does Khurumjari mean?'), 'mixed');
});

test('analyzePronunciationTranscript never fakes phoneme scoring or unconfigured confidence', () => {
  const unconfigured = analyzePronunciationTranscript('Khurumjari eikhoi', '', 2.0, {
    sttConfigured: false,
  });
  assert.equal(unconfigured.speechClarityLabel, 'setup_required');
  assert.equal(unconfigured.phonemeScoringSupported, false);
  assert.equal(unconfigured.confidenceSupported, false);
  assert.equal(unconfigured.confidenceScore, null);

  const compared = analyzePronunciationTranscript('Khurumjari eikhoi leijei', 'Khurumjari eikhoi', 2.0, {
    sttConfigured: true,
    adapterName: 'transcript_word_comparison',
  });
  assert.deepEqual(compared.missingWords, ['leijei']);
  assert.equal(compared.wordsPerMinute, 60);
  assert.equal(compared.phonemeScoringSupported, false);
  assert.equal(compared.confidenceSupported, false);
});

test('validateFeedbackSubmission separates training consent from feedback submission', () => {
  const okDefault = validateFeedbackSubmission({
    sourceModule: 'dictionary',
    entityId: 'dict_001',
    originalText: 'Khurumjari',
    feedbackType: 'incorrect_pronunciation',
  });
  assert.equal(okDefault.valid, true);
  assert.equal(okDefault.allowTrainingConsent, false);

  const bad = validateFeedbackSubmission({
    sourceModule: 'unknown',
    entityId: '',
    originalText: '',
    feedbackType: 'invalid_type',
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.length >= 3);
});

test('buildDialectSafeWordByWord preserves alternative spelling variants', () => {
  const res = buildDialectSafeWordByWord('Khurumjaree world', sampleDict);
  assert.equal(res.tokens[0].verified, true);
  assert.equal(res.tokens[0].entryCode, 'dict_001');
  assert.ok(res.preservedVariants.some(v => v.includes('Khurumjaree')));
  assert.equal(res.tokens[1].verified, false);
});

test('computeLearningStats calculates XP, accuracy, badges, and certificate eligibility', () => {
  const stats = computeLearningStats(
    [
      { status: 'completed', xpEarned: 40, updatedAt: '2026-02-01' },
      { status: 'completed', xpEarned: 40, updatedAt: '2026-02-02' },
      { status: 'completed', xpEarned: 40, updatedAt: '2026-02-03' },
    ],
    [{ isCorrect: true }, { isCorrect: true }, { isCorrect: true }, { isCorrect: false }]
  );
  assert.equal(stats.totalXp, 120);
  assert.equal(stats.completedLessons, 3);
  assert.equal(stats.accuracyPercent, 75);
  assert.equal(stats.certificateEligible, true);
  assert.ok(stats.badges.includes('100 XP Scholar'));
});
