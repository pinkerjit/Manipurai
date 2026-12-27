/**
 * Unit tests for SAYOL AI Automatic Contribution Identification & Reward Engine
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateTextSimilarity,
  normalizeManipuriTextForIdentification,
  identifyWordContribution,
  identifySentenceContribution,
  computeAudioFingerprint,
  calculateAcousticSimilarity,
  identifyAudioContribution,
  makeContributionDecision,
  type ExistingWordCandidate,
  type ExistingSentenceCandidate,
  type AudioFingerprint,
} from './contributionIdentificationEngine.ts';

const SAMPLE_DICT: ExistingWordCandidate[] = [
  {
    id: 'dict_001',
    code: 'DICT-001',
    romanized: 'Ishing',
    meitei: 'ꯏꯁꯤꯡ',
    english: 'Water',
    meaning: 'Natural transparent liquid essential for life.',
    dialect: 'Imphal Central Standard',
    status: 'published',
    source: 'approved_dictionary',
  },
  {
    id: 'dict_002',
    code: 'DICT-002',
    romanized: 'Khurumjari',
    meitei: 'ꯈꯨꯔꯨꯝꯖꯔꯤ',
    english: 'Greetings',
    meaning: 'Formal respectful greeting or salutation.',
    dialect: 'Imphal Central Standard',
    status: 'published',
    source: 'approved_dictionary',
  },
];

const SAMPLE_SENTENCES: ExistingSentenceCandidate[] = [
  {
    id: 'sent_001',
    code: 'SENT-001',
    text: 'Eihak Manipurda leijei.',
    translation: 'I reside in Manipur.',
    dialect: 'Imphal Central Standard',
    status: 'approved',
    source: 'corpus_sentences',
  },
  {
    id: 'sent_002',
    code: 'SENT-002',
    text: 'Loktak pat ashi Manipurgi chaoba patni.',
    translation: 'Loktak lake is the largest lake of Manipur.',
    dialect: 'Imphal Central Standard',
    status: 'approved',
    source: 'corpus_sentences',
  },
];

test('Word Identification: detects EXACT WORD MATCH, NEW MEANING, DIALECT VARIANT, and NEW WORD', () => {
  // 1. Exact match
  const exact = identifyWordContribution({
    wordRomanized: 'Ishing',
    wordMeitei: 'ꯏꯁꯤꯡ',
    wordEnglish: 'Water',
    meaning: 'Transparent water',
    dialect: 'Imphal Central Standard',
    existingEntries: SAMPLE_DICT,
  });
  assert.equal(exact.status, 'EXACT WORD MATCH');
  assert.equal(exact.isExact, true);
  assert.equal(exact.matchedEntry?.code, 'DICT-001');

  // 2. Existing word with distinct new meaning
  const newMeaning = identifyWordContribution({
    wordRomanized: 'Ishing',
    wordEnglish: 'Spiritual River Element',
    meaning: 'Cosmological deity flow (sacred ritual context)',
    dialect: 'Imphal Central Standard',
    existingEntries: SAMPLE_DICT,
  });
  assert.equal(newMeaning.status, 'EXISTING WORD WITH NEW MEANING');
  assert.equal(newMeaning.matchedEntry?.code, 'DICT-001');

  // 3. Existing word with new dialect variant
  const dialectVariant = identifyWordContribution({
    wordRomanized: 'Ishing',
    wordMeitei: 'ꯏꯁꯤꯡ',
    wordEnglish: 'Water',
    meaning: 'Water',
    dialect: 'Kakching Variety',
    existingEntries: SAMPLE_DICT,
  });
  assert.equal(dialectVariant.status, 'EXISTING WORD WITH NEW DIALECT VARIANT');

  // 4. Brand new word
  const brandNew = identifyWordContribution({
    wordRomanized: 'Chakhum',
    wordMeitei: 'ꯆꯥꯈꯨꯝ',
    wordEnglish: 'Kitchen',
    meaning: 'Traditional Meitei cooking hearth or kitchen room.',
    dialect: 'Imphal Central Standard',
    existingEntries: SAMPLE_DICT,
  });
  assert.equal(brandNew.status, 'NEW WORD');
  assert.equal(brandNew.matchedEntry, null);
});

test('Sentence Identification: detects EXACT MATCH, NEW TRANSLATION, and NEW SENTENCE', () => {
  // 1. Exact sentence match
  const exactSent = identifySentenceContribution({
    sentenceText: 'Eihak Manipurda leijei.',
    sentenceTranslation: 'I reside in Manipur.',
    dialect: 'Imphal Central Standard',
    existingSentences: SAMPLE_SENTENCES,
  });
  assert.equal(exactSent.status, 'EXACT SENTENCE MATCH');
  assert.equal(exactSent.isExact, true);

  // 2. Existing sentence with alternative translation
  const newTrans = identifySentenceContribution({
    sentenceText: 'Eihak Manipurda leijei.',
    sentenceTranslation: 'My peaceful homeland is Manipur.',
    dialect: 'Imphal Central Standard',
    existingSentences: SAMPLE_SENTENCES,
  });
  assert.equal(newTrans.status, 'EXISTING SENTENCE WITH NEW TRANSLATION');

  // 3. New sentence sharing some words (does not falsely reject!)
  const newSent = identifySentenceContribution({
    sentenceText: 'Eihak nongmei kappada heite.',
    sentenceTranslation: 'I do not know how to shoot firearms.',
    dialect: 'Imphal Central Standard',
    existingSentences: SAMPLE_SENTENCES,
  });
  assert.equal(newSent.status, 'NEW SENTENCE');
});

test('Audio Identification: detects EXACT CHECKSUM DUPLICATE vs DIFFERENT SPEAKER RECORDING', () => {
  const dummyBuf1 = Buffer.from('RIFF_AUDIO_SAMPLE_DATA_1_NATIVE_SPEAKER_VOICE_123456');
  const dummyBuf2 = Buffer.from('RIFF_AUDIO_SAMPLE_DATA_2_DIFFERENT_SPEAKER_VOICE_987654');

  const fp1 = computeAudioFingerprint({
    buffer: dummyBuf1,
    durationSec: 1.8,
    sampleRateHz: 16000,
    associatedText: 'Ishing',
    speakerCode: 'SPK-1001',
    dialect: 'Imphal Central Standard',
  });

  const fp2 = computeAudioFingerprint({
    buffer: dummyBuf2,
    durationSec: 2.1,
    sampleRateHz: 16000,
    associatedText: 'Ishing',
    speakerCode: 'SPK-1002',
    dialect: 'Imphal Central Standard',
  });

  // 1. Exact Duplicate (same checksum)
  const dupCheck = identifyAudioContribution({
    fingerprint: fp1,
    associatedText: 'Ishing',
    existingAudioRecords: [fp1],
  });
  assert.equal(dupCheck.status, 'EXACT AUDIO DUPLICATE');
  assert.equal(dupCheck.isExactChecksum, true);

  // 2. Same word, different speaker recording (eligible for pronunciation reward)
  const diffSpeaker = identifyAudioContribution({
    fingerprint: fp2,
    associatedText: 'Ishing',
    existingAudioRecords: [fp1],
  });
  assert.equal(diffSpeaker.status, 'SAME WORD, DIFFERENT SPEAKER RECORDING');
  assert.equal(diffSpeaker.isExactChecksum, false);
});

test('Contribution Decision Engine: correctly calculates combined rewards and flags duplicates', () => {
  // Case 1: New Word + New Audio = 20 Points Total
  const decision1 = makeContributionDecision({
    wordRomanized: 'Yumshang',
    wordEnglish: 'Outhouse',
    meaning: 'Outhouse / traditional store room',
    hasAudio: true,
    wordResult: {
      status: 'NEW WORD',
      statusCode: 'NEW_WORD',
      similarityScore: 0.1,
      matchedEntry: null,
      matchedSource: null,
      isExact: false,
      explanation: 'Brand new word.',
    },
    audioResult: {
      status: 'NEW AUDIO',
      statusCode: 'NEW_AUDIO',
      similarityScore: 0,
      isExactChecksum: false,
      qualityScore: 95,
      matchedRecord: null,
      explanation: 'Fresh audio.',
    },
  });
  assert.equal(decision1.decisionStatus, 'ELIGIBLE_NEW_WORD_WITH_AUDIO');
  assert.equal(decision1.proposedRewardPoints, 20);

  // Case 2: Existing Word + Fresh Audio = Additional Audio Contribution (10 Points)
  const decision2 = makeContributionDecision({
    wordRomanized: 'Ishing',
    wordEnglish: 'Water',
    hasAudio: true,
    wordResult: {
      status: 'EXACT WORD MATCH',
      statusCode: 'EXISTING_WORD',
      similarityScore: 1.0,
      matchedEntry: SAMPLE_DICT[0],
      matchedSource: 'approved_dictionary',
      isExact: true,
      explanation: 'Matches dictionary entry DICT-001.',
    },
    audioResult: {
      status: 'SAME WORD, DIFFERENT SPEAKER RECORDING',
      statusCode: 'NEW_PRONUNCIATION_RECORDING',
      similarityScore: 0.4,
      isExactChecksum: false,
      qualityScore: 92,
      matchedRecord: null,
      explanation: 'New speaker audio.',
    },
  });
  assert.equal(decision2.decisionStatus, 'ELIGIBLE_ADDITIONAL_AUDIO');
  assert.equal(decision2.proposedRewardPoints, 10);

  // Case 3: Existing Word + Exact Duplicate Audio = DUPLICATE REJECTED (0 Points)
  const decision3 = makeContributionDecision({
    wordRomanized: 'Ishing',
    wordEnglish: 'Water',
    hasAudio: true,
    wordResult: {
      status: 'EXACT WORD MATCH',
      statusCode: 'EXISTING_WORD',
      similarityScore: 1.0,
      matchedEntry: SAMPLE_DICT[0],
      matchedSource: 'approved_dictionary',
      isExact: true,
      explanation: 'Matches dictionary.',
    },
    audioResult: {
      status: 'EXACT AUDIO DUPLICATE',
      statusCode: 'EXACT_AUDIO_DUPLICATE',
      similarityScore: 1.0,
      isExactChecksum: true,
      qualityScore: 90,
      matchedRecord: null,
      explanation: 'Exact checksum duplicate.',
    },
  });
  assert.equal(decision3.decisionStatus, 'DUPLICATE_REJECTED');
  assert.equal(decision3.proposedRewardPoints, 0);

  // Case 4: New Sentence + Audio = 30 Points Total
  const decision4 = makeContributionDecision({
    sentenceText: 'Nang Manipurda leiba pammiro?',
    sentenceTranslation: 'Do you want to live in Manipur?',
    hasAudio: true,
    sentenceResult: {
      status: 'NEW SENTENCE',
      statusCode: 'NEW_SENTENCE',
      similarityScore: 0.2,
      matchedSentence: null,
      matchedSource: null,
      isExact: false,
      explanation: 'New sentence.',
    },
    audioResult: {
      status: 'NEW AUDIO',
      statusCode: 'NEW_AUDIO',
      similarityScore: 0,
      isExactChecksum: false,
      qualityScore: 95,
      matchedRecord: null,
      explanation: 'Fresh audio.',
    },
  });
  assert.equal(decision4.decisionStatus, 'ELIGIBLE_NEW_SENTENCE_WITH_AUDIO');
  assert.equal(decision4.proposedRewardPoints, 30);
});

test('Three-Type Combined Identification: covers user prompt examples A, B, C, D, E', () => {
  // A. New word + new voice recording -> NEW_WORD + NEW_AUDIO
  const resA = makeContributionDecision({
    wordRomanized: 'Leibak',
    wordEnglish: 'Country or Motherland',
    hasAudio: true,
    wordResult: {
      status: 'NEW WORD',
      statusCode: 'NEW_WORD',
      similarityScore: 0,
      matchedEntry: null,
      matchedSource: null,
      isExact: false,
      explanation: 'Brand new lexical item',
    },
    audioResult: {
      status: 'NEW AUDIO',
      statusCode: 'NEW_AUDIO',
      similarityScore: 0,
      isExactChecksum: false,
      qualityScore: 95,
      matchedRecord: null,
      explanation: 'Fresh audio recording',
    },
  });
  assert.equal(resA.combinedStatus, 'NEW_WORD + NEW_AUDIO');
  assert.equal(resA.proposedRewardPoints, 20);

  // B. Existing word + new voice -> EXISTING_WORD + NEW_PRONUNCIATION_RECORDING
  const resB = makeContributionDecision({
    wordRomanized: 'Ishing',
    wordEnglish: 'Water',
    hasAudio: true,
    wordResult: {
      status: 'EXACT WORD MATCH',
      statusCode: 'EXISTING_WORD',
      similarityScore: 1.0,
      matchedEntry: SAMPLE_DICT[0],
      matchedSource: 'approved_dictionary',
      isExact: true,
      explanation: 'Matches approved dictionary entry',
    },
    audioResult: {
      status: 'SAME WORD, DIFFERENT SPEAKER RECORDING',
      statusCode: 'NEW_PRONUNCIATION_RECORDING',
      similarityScore: 0.72,
      isExactChecksum: false,
      qualityScore: 95,
      matchedRecord: { speakerCode: 'SPK-001' },
      explanation: 'New pronunciation recording from another speaker',
    },
  });
  assert.equal(resB.combinedStatus, 'EXISTING_WORD + NEW_PRONUNCIATION_RECORDING');
  assert.equal(resB.proposedRewardPoints, 10);

  // C. Existing sentence + duplicate audio -> EXISTING_SENTENCE + EXACT_AUDIO_DUPLICATE
  const resC = makeContributionDecision({
    sentenceText: 'Eihak Manipurda leijei.',
    sentenceTranslation: 'I reside in Manipur.',
    hasAudio: true,
    sentenceResult: {
      status: 'EXACT SENTENCE MATCH',
      statusCode: 'EXISTING_SENTENCE',
      similarityScore: 1.0,
      matchedSentence: SAMPLE_SENTENCES[0],
      matchedSource: 'corpus_sentences',
      isExact: true,
      explanation: 'Exact match in approved corpus',
    },
    audioResult: {
      status: 'EXACT AUDIO DUPLICATE',
      statusCode: 'EXACT_AUDIO_DUPLICATE',
      similarityScore: 1.0,
      isExactChecksum: true,
      qualityScore: 90,
      matchedRecord: { sha256: 'abc' },
      explanation: 'Identical SHA-256 duplicate audio',
    },
  });
  assert.equal(resC.combinedStatus, 'EXISTING_SENTENCE + EXACT_AUDIO_DUPLICATE');
  assert.equal(resC.proposedRewardPoints, 0);
  assert.equal(resC.isDuplicate, true);

  // D. New sentence + new voice -> NEW_SENTENCE + NEW_AUDIO
  const resD = makeContributionDecision({
    sentenceText: 'Manipurgi loktak pat yamna fajei.',
    sentenceTranslation: 'Loktak lake of Manipur is very beautiful.',
    hasAudio: true,
    sentenceResult: {
      status: 'NEW SENTENCE',
      statusCode: 'NEW_SENTENCE',
      similarityScore: 0.3,
      matchedSentence: null,
      matchedSource: null,
      isExact: false,
      explanation: 'New sentence',
    },
    audioResult: {
      status: 'NEW AUDIO',
      statusCode: 'NEW_AUDIO',
      similarityScore: 0,
      isExactChecksum: false,
      qualityScore: 95,
      matchedRecord: null,
      explanation: 'Fresh audio recording',
    },
  });
  assert.equal(resD.combinedStatus, 'NEW_SENTENCE + NEW_AUDIO');
  assert.equal(resD.proposedRewardPoints, 30);

  // E. Existing word + different dialect pronunciation -> EXISTING_WORD + DIALECT_VARIATION + NEW_AUDIO
  const resE = makeContributionDecision({
    wordRomanized: 'Ishing',
    wordEnglish: 'Water',
    dialect: 'Kakching Variety',
    hasAudio: true,
    wordResult: {
      status: 'EXISTING WORD WITH NEW DIALECT VARIANT',
      statusCode: 'DIALECT_VARIATION',
      similarityScore: 1.0,
      matchedEntry: SAMPLE_DICT[0],
      matchedSource: 'approved_dictionary',
      isExact: true,
      explanation: 'Kakching variety dialect variant',
    },
    audioResult: {
      status: 'NEW AUDIO',
      statusCode: 'NEW_AUDIO',
      similarityScore: 0,
      isExactChecksum: false,
      qualityScore: 95,
      matchedRecord: null,
      explanation: 'Fresh dialect pronunciation recording',
    },
  });
  assert.equal(resE.combinedStatus, 'EXISTING_WORD + DIALECT_VARIATION + NEW_AUDIO');
  assert.equal(resE.proposedRewardPoints, 20);
});

test('Sentence Meitei Mayek matching, audio clipping detection, Case C summary, and custom rewardRates', () => {
  // 1. Sentence Meitei Mayek exact match
  const meiSentences: ExistingSentenceCandidate[] = [
    {
      id: 'sent_m1',
      code: 'SENT-M1',
      text: 'Eihak Manipurda leijei.',
      meitei: 'ꯑꯩꯍꯥꯛ ꯃꯅꯤꯄꯨꯔꯗ ꯂꯩꯖꯩ',
      translation: 'I reside in Manipur.',
      dialect: 'Imphal Central Standard',
      status: 'approved',
      source: 'corpus_sentences',
    },
  ];
  const meiMatch = identifySentenceContribution({
    sentenceText: '',
    sentenceMeitei: 'ꯑꯩꯍꯥꯛ ꯃꯅꯤꯄꯨꯔꯗ ꯂꯩꯖꯩ',
    sentenceTranslation: 'I reside in Manipur.',
    dialect: 'Imphal Central Standard',
    existingSentences: meiSentences,
  });
  assert.equal(meiMatch.statusCode, 'EXISTING_SENTENCE');
  assert.equal(meiMatch.isExact, true);
  assert.equal(meiMatch.matchedSentence?.code, 'SENT-M1');

  // 2. Audio clipping flags NEEDS_REVIEW
  const clippedFp = computeAudioFingerprint({
    buffer: Buffer.from('CLIPPED_AUDIO_SAMPLE_DATA_999999999'),
    durationSec: 1.5,
    silenceRatio: 0.1,
    noiseFloorDb: -40,
    clippingDetected: true,
    associatedText: 'Ishing',
  });
  const clippedRes = identifyAudioContribution({
    fingerprint: clippedFp,
    associatedText: 'Ishing',
    existingAudioRecords: [],
  });
  assert.equal(clippedRes.statusCode, 'NEEDS_REVIEW');
  assert.match(clippedRes.explanation, /clipping/i);

  // 3. Case C matchingEntitySummary falls back to matchedSentence
  const caseC = makeContributionDecision({
    sentenceText: 'Eihak Manipurda leijei.',
    sentenceTranslation: 'I reside in Manipur.',
    hasAudio: true,
    sentenceResult: meiMatch,
    audioResult: {
      status: 'EXACT AUDIO DUPLICATE',
      statusCode: 'EXACT_AUDIO_DUPLICATE',
      similarityScore: 1.0,
      isExactChecksum: true,
      qualityScore: 90,
      matchedRecord: { sha256: 'deadbeef', contributionCode: 'CTB-OLD' },
      explanation: 'Duplicate audio file',
    },
  });
  assert.equal(caseC.matchingEntitySummary?.code, 'SENT-M1');
  assert.equal(caseC.proposedRewardPoints, 0);

  // 4. Configurable DB rewardRates override default points
  const customDecision = makeContributionDecision({
    wordRomanized: 'Leibak',
    wordEnglish: 'Country',
    hasAudio: true,
    wordResult: {
      status: 'NEW WORD',
      statusCode: 'NEW_WORD',
      similarityScore: 0,
      matchedEntry: null,
      matchedSource: null,
      isExact: false,
      explanation: 'New word',
    },
    audioResult: {
      status: 'NEW AUDIO',
      statusCode: 'NEW_AUDIO',
      similarityScore: 0,
      isExactChecksum: false,
      qualityScore: 95,
      matchedRecord: null,
      explanation: 'Fresh audio',
    },
    rewardRates: { newWordPoints: 12, wordAudioBonusPoints: 8 },
  });
  assert.equal(customDecision.proposedRewardPoints, 20);
  const customDecision2 = makeContributionDecision({
    wordRomanized: 'Ishing',
    wordEnglish: 'Water',
    hasAudio: true,
    wordResult: {
      status: 'EXACT WORD MATCH',
      statusCode: 'EXISTING_WORD',
      similarityScore: 1.0,
      matchedEntry: SAMPLE_DICT[0],
      matchedSource: 'approved_dictionary',
      isExact: true,
      explanation: 'Exact word',
    },
    audioResult: {
      status: 'NEW AUDIO',
      statusCode: 'NEW_AUDIO',
      similarityScore: 0,
      isExactChecksum: false,
      qualityScore: 95,
      matchedRecord: null,
      explanation: 'Fresh audio',
    },
    rewardRates: { wordAudioOnlyPoints: 14 },
  });
  assert.equal(customDecision2.proposedRewardPoints, 14);
});

test('Audio Identification: flags empty buffer, zero duration, and high silence as NEEDS_REVIEW', () => {
  const emptyFp = computeAudioFingerprint({
    buffer: Buffer.alloc(0),
    durationSec: 0,
    associatedText: 'Ishing',
  });
  const emptyRes = identifyAudioContribution({
    fingerprint: emptyFp,
    associatedText: 'Ishing',
    existingAudioRecords: [],
  });
  assert.equal(emptyRes.statusCode, 'NEEDS_REVIEW');
  assert.match(emptyRes.explanation, /invalid or empty audio/i);
  assert.match(emptyRes.explanation, /duration/i);

  const silentFp = computeAudioFingerprint({
    buffer: Buffer.from('SILENT_SAMPLE_AUDIO_PAYLOAD_123456'),
    durationSec: 2.0,
    silenceRatio: 0.92,
    associatedText: 'Ishing',
  });
  const silentRes = identifyAudioContribution({
    fingerprint: silentFp,
    associatedText: 'Ishing',
    existingAudioRecords: [],
  });
  assert.equal(silentRes.statusCode, 'NEEDS_REVIEW');
  assert.match(silentRes.explanation, /silence/i);
});
