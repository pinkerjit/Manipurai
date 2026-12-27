/**
 * SAYOL AI – Automatic Word, Sentence, and Voice Identification Engine
 * Comprehensive multi-layered identification:
 * 1. Word Identification (Approved Dictionary, Pending, Archived/Rejected)
 * 2. Sentence Identification (Corpus, Translations, Pending)
 * 3. Voice & Audio Identification (SHA-256 Checksum, Acoustic Fingerprints, Speaker Separation)
 * 4. Contribution Decision Engine (Combined eligibility, reward calculation & anti-fraud)
 */

import crypto from 'crypto';

export type WordIdentificationStatus =
  | 'NEW WORD'
  | 'EXACT WORD MATCH'
  | 'POSSIBLE DUPLICATE'
  | 'EXISTING WORD WITH NEW MEANING'
  | 'EXISTING WORD WITH NEW DIALECT VARIANT';

export type SentenceIdentificationStatus =
  | 'NEW SENTENCE'
  | 'EXACT SENTENCE MATCH'
  | 'POSSIBLE DUPLICATE'
  | 'EXISTING SENTENCE WITH NEW TRANSLATION'
  | 'EXISTING SENTENCE WITH DIALECT VARIATION';

export type AudioIdentificationStatus =
  | 'NEW AUDIO'
  | 'EXACT AUDIO DUPLICATE'
  | 'POSSIBLE SIMILAR AUDIO'
  | 'SAME WORD, DIFFERENT SPEAKER RECORDING'
  | 'SAME WORD, DIFFERENT DIALECT RECORDING'
  | 'AUDIO NEEDS REVIEW';

export type DecisionStatus =
  | 'ELIGIBLE_NEW_WORD_WITH_AUDIO'
  | 'ELIGIBLE_NEW_WORD'
  | 'ELIGIBLE_NEW_SENTENCE_WITH_AUDIO'
  | 'ELIGIBLE_NEW_SENTENCE'
  | 'ELIGIBLE_ADDITIONAL_AUDIO'
  | 'ELIGIBLE_DIALECT_VARIATION'
  | 'ELIGIBLE_NEW_MEANING'
  | 'ELIGIBLE_NEW_TRANSLATION'
  | 'DUPLICATE_REJECTED'
  | 'NEEDS_ADMIN_REVIEW'
  | 'INCOMPLETE_SUBMISSION';

export interface ExistingWordCandidate {
  id: string;
  code: string;
  romanized: string;
  meitei: string;
  english: string;
  meaning: string;
  dialect: string;
  status: string; // 'published' | 'approved' | 'pending' | 'rejected' | 'duplicate'
  source: 'approved_dictionary' | 'pending_contribution' | 'archived_record';
}

export interface ExistingSentenceCandidate {
  id: string;
  code: string;
  text: string;
  meitei?: string;
  translation: string;
  dialect: string;
  status: string;
  source: 'corpus_sentences' | 'pending_contribution' | 'translation_records';
}

export interface AudioFingerprint {
  sha256: string;
  acousticHash: string;
  durationSec: number;
  sampleRateHz: number;
  fileSizeBytes: number;
  rmsEnergy: number;
  silenceRatio: number;
  noiseFloorDb: number;
  clippingDetected?: boolean;
  zeroCrossingRate: number;
  spectralBands: number[]; // 16-band normalized energy histogram
  associatedText: string;
  normalizedText: string;
  speakerCode: string;
  contributionCode?: string;
  dialect: string;
}

export type WordStatusCode =
  | 'NEW_WORD'
  | 'EXISTING_WORD'
  | 'POSSIBLE_DUPLICATE'
  | 'NEW_MEANING'
  | 'DIALECT_VARIATION';

export type SentenceStatusCode =
  | 'NEW_SENTENCE'
  | 'EXISTING_SENTENCE'
  | 'POSSIBLE_DUPLICATE'
  | 'NEW_TRANSLATION'
  | 'DIALECT_VARIATION';

export type AudioStatusCode =
  | 'NEW_AUDIO'
  | 'EXACT_AUDIO_DUPLICATE'
  | 'POSSIBLE_SIMILAR_AUDIO'
  | 'NEW_PRONUNCIATION_RECORDING'
  | 'NEEDS_REVIEW';

export function mapWordStatusCode(status: WordIdentificationStatus): WordStatusCode {
  switch (status) {
    case 'NEW WORD': return 'NEW_WORD';
    case 'EXACT WORD MATCH': return 'EXISTING_WORD';
    case 'POSSIBLE DUPLICATE': return 'POSSIBLE_DUPLICATE';
    case 'EXISTING WORD WITH NEW MEANING': return 'NEW_MEANING';
    case 'EXISTING WORD WITH NEW DIALECT VARIANT': return 'DIALECT_VARIATION';
  }
}

export function mapSentenceStatusCode(status: SentenceIdentificationStatus): SentenceStatusCode {
  switch (status) {
    case 'NEW SENTENCE': return 'NEW_SENTENCE';
    case 'EXACT SENTENCE MATCH': return 'EXISTING_SENTENCE';
    case 'POSSIBLE DUPLICATE': return 'POSSIBLE_DUPLICATE';
    case 'EXISTING SENTENCE WITH NEW TRANSLATION': return 'NEW_TRANSLATION';
    case 'EXISTING SENTENCE WITH DIALECT VARIATION': return 'DIALECT_VARIATION';
  }
}

export function mapAudioStatusCode(status: AudioIdentificationStatus): AudioStatusCode {
  switch (status) {
    case 'NEW AUDIO': return 'NEW_AUDIO';
    case 'EXACT AUDIO DUPLICATE': return 'EXACT_AUDIO_DUPLICATE';
    case 'POSSIBLE SIMILAR AUDIO': return 'POSSIBLE_SIMILAR_AUDIO';
    case 'SAME WORD, DIFFERENT SPEAKER RECORDING': return 'NEW_PRONUNCIATION_RECORDING';
    case 'SAME WORD, DIFFERENT DIALECT RECORDING': return 'NEW_PRONUNCIATION_RECORDING';
    case 'AUDIO NEEDS REVIEW': return 'NEEDS_REVIEW';
  }
}

export interface WordIdentificationResult {
  status: WordIdentificationStatus;
  statusCode: WordStatusCode;
  similarityScore: number;
  matchedEntry: ExistingWordCandidate | null;
  matchedSource: 'approved_dictionary' | 'pending_contribution' | 'archived_record' | null;
  isExact: boolean;
  explanation: string;
}

export interface SentenceIdentificationResult {
  status: SentenceIdentificationStatus;
  statusCode: SentenceStatusCode;
  similarityScore: number;
  matchedSentence: ExistingSentenceCandidate | null;
  matchedSource: 'corpus_sentences' | 'pending_contribution' | 'translation_records' | null;
  isExact: boolean;
  explanation: string;
}

export interface AudioIdentificationResult {
  status: AudioIdentificationStatus;
  statusCode: AudioStatusCode;
  similarityScore: number;
  isExactChecksum: boolean;
  qualityScore: number;
  matchedRecord: {
    contributionCode?: string;
    speakerCode?: string;
    dialect?: string;
    durationSec?: number;
    sha256?: string;
  } | null;
  explanation: string;
}

export interface ContributionDecisionResult {
  decisionStatus: DecisionStatus;
  detectedCategory: string;
  combinedStatus: string;
  proposedRewardPoints: number;
  isDuplicate: boolean;
  requiresReview: boolean;
  wordResult: WordIdentificationResult | null;
  sentenceResult: SentenceIdentificationResult | null;
  audioResult: AudioIdentificationResult | null;
  matchingEntitySummary: {
    id: string;
    code: string;
    title: string;
    subtitle: string;
    dialect?: string;
    source?: string;
  } | null;
  explanation: string;
  reasons: string[];
}

// ---------------------------------------------------------------------------
// 1. TEXT NORMALIZATION & SIMILARITY
// ---------------------------------------------------------------------------

export function normalizeTextToken(input: string): string {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/[.,!?;:'"()[\]{}_-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalizes text for comparison without destroying Cheitap diacritics,
 * Apun Iyek, or regional coda spellings in Meitei Mayek.
 */
export function normalizeManipuriTextForIdentification(input: string): string {
  if (!input) return '';
  return String(input)
    .replace(/[\u200B-\u200D\uFEFF]/g, '') // remove zero-width chars
    .replace(/[.,!?;:'"()[\]{}]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Character trigram + Levenshtein hybrid similarity between 0 and 1.
 */
export function calculateTextSimilarity(a: string, b: string): number {
  const s1 = normalizeManipuriTextForIdentification(a);
  const s2 = normalizeManipuriTextForIdentification(b);
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1.0;
  if (s1.length <= 2 || s2.length <= 2) return s1 === s2 ? 1.0 : 0;

  // Character bigrams/trigrams
  const getGrams = (str: string, n = 2) => {
    const set = new Set<string>();
    for (let i = 0; i <= str.length - n; i++) {
      set.add(str.slice(i, i + n));
    }
    return set;
  };

  const g1 = getGrams(s1);
  const g2 = getGrams(s2);
  let overlap = 0;
  for (const item of g1) {
    if (g2.has(item)) overlap++;
  }
  const dice = (2 * overlap) / (g1.size + g2.size);

  // Levenshtein token distance calculation
  const levDist = (str1: string, str2: string) => {
    const m = str1.length;
    const n = str2.length;
    const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        if (str1[i - 1] === str2[j - 1]) {
          dp[i][j] = dp[i - 1][j - 1];
        } else {
          dp[i][j] = 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
        }
      }
    }
    return dp[m][n];
  };

  const maxLen = Math.max(s1.length, s2.length);
  const levSim = Math.max(0, 1 - levDist(s1, s2) / maxLen);

  return Number((dice * 0.5 + levSim * 0.5).toFixed(3));
}

// ---------------------------------------------------------------------------
// 2. WORD IDENTIFICATION ENGINE
// ---------------------------------------------------------------------------

export interface WordIdentificationParams {
  wordRomanized?: string;
  wordMeitei?: string;
  wordEnglish?: string;
  meaning?: string;
  dialect?: string;
  existingEntries: ExistingWordCandidate[];
  pendingContributions?: ExistingWordCandidate[];
  archivedContributions?: ExistingWordCandidate[];
}

export function identifyWordContribution(params: WordIdentificationParams): WordIdentificationResult {
  const normRom = normalizeManipuriTextForIdentification(params.wordRomanized || '');
  const normMei = normalizeManipuriTextForIdentification(params.wordMeitei || '');
  const normEng = normalizeManipuriTextForIdentification(params.wordEnglish || params.meaning || '');
  const dialect = (params.dialect || 'Imphal Central Standard').trim();

  function makeWord(status: WordIdentificationStatus, sim: number, entry: ExistingWordCandidate | null, source: any, exact: boolean, exp: string): WordIdentificationResult {
    return {
      status,
      statusCode: mapWordStatusCode(status),
      similarityScore: sim,
      matchedEntry: entry,
      matchedSource: source,
      isExact: exact,
      explanation: exp,
    };
  }

  if (!normRom && !normMei && !normEng) {
    return makeWord('NEW WORD', 0, null, null, false, 'No word text provided.');
  }

  const allCandidates: ExistingWordCandidate[] = [
    ...(params.existingEntries || []),
    ...(params.pendingContributions || []),
    ...(params.archivedContributions || []),
  ];

  let bestMatch: ExistingWordCandidate | null = null;
  let highestSim = 0;
  let isExactWord = false;

  for (const cand of allCandidates) {
    const candRom = normalizeManipuriTextForIdentification(cand.romanized);
    const candMei = normalizeManipuriTextForIdentification(cand.meitei);
    const candEng = normalizeManipuriTextForIdentification(cand.english || cand.meaning);

    const romMatch = normRom && candRom ? normRom === candRom : false;
    const meiMatch = normMei && candMei ? normMei === candMei : false;
    const exactWord = romMatch || meiMatch;

    let sim = 0;
    if (exactWord) {
      sim = 1.0;
    } else {
      const romSim = normRom && candRom ? calculateTextSimilarity(normRom, candRom) : 0;
      const meiSim = normMei && candMei ? calculateTextSimilarity(normMei, candMei) : 0;
      sim = Math.max(romSim, meiSim);
    }

    if (sim > highestSim) {
      highestSim = sim;
      bestMatch = cand;
      isExactWord = exactWord;
    }
  }

  if (!bestMatch || highestSim < 0.75) {
    return makeWord('NEW WORD', highestSim, null, null, false, 'No existing dictionary entries or pending submissions match this word.');
  }

  // Analyze semantic meaning difference across english gloss and descriptive meaning
  const candEnglish = normalizeManipuriTextForIdentification(bestMatch.english || '');
  const candMeaning = normalizeManipuriTextForIdentification(bestMatch.meaning || '');
  const userEnglish = normalizeManipuriTextForIdentification(params.wordEnglish || '');
  const userMeaning = normalizeManipuriTextForIdentification(params.meaning || '');

  let maxMeaningSim = 0;
  if (userEnglish && candEnglish) {
    maxMeaningSim = Math.max(maxMeaningSim, calculateTextSimilarity(userEnglish, candEnglish));
  }
  if (userEnglish && candMeaning) {
    maxMeaningSim = Math.max(maxMeaningSim, calculateTextSimilarity(userEnglish, candMeaning));
  }
  if (userMeaning && candMeaning) {
    maxMeaningSim = Math.max(maxMeaningSim, calculateTextSimilarity(userMeaning, candMeaning));
  }
  if (userMeaning && candEnglish) {
    maxMeaningSim = Math.max(maxMeaningSim, calculateTextSimilarity(userMeaning, candEnglish));
  }

  const hasUserSemantics = Boolean(userEnglish || userMeaning);
  const hasCandSemantics = Boolean(candEnglish || candMeaning);
  const isDistinctMeaning = hasUserSemantics && hasCandSemantics && maxMeaningSim < 0.35;

  // Analyze dialect difference
  const candDialect = (bestMatch.dialect || 'Imphal Central Standard').trim();
  const isDifferentDialect = dialect.toLowerCase() !== candDialect.toLowerCase();

  if (isExactWord) {
    if (isDistinctMeaning) {
      return makeWord(
        'EXISTING WORD WITH NEW MEANING',
        highestSim,
        bestMatch,
        bestMatch.source,
        true,
        `Matches existing word "${bestMatch.romanized || bestMatch.meitei}" in ${bestMatch.source.replace(/_/g, ' ')}, but introduces a distinct semantic meaning ("${params.meaning || params.wordEnglish}" vs "${bestMatch.meaning || bestMatch.english}").`
      );
    }
    if (isDifferentDialect) {
      return makeWord(
        'EXISTING WORD WITH NEW DIALECT VARIANT',
        highestSim,
        bestMatch,
        bestMatch.source,
        true,
        `Matches existing word "${bestMatch.romanized || bestMatch.meitei}", recorded under dialect variant "${dialect}" (existing: "${candDialect}").`
      );
    }
    return makeWord(
      'EXACT WORD MATCH',
      1.0,
      bestMatch,
      bestMatch.source,
      true,
      `Exact lexical match found in ${bestMatch.source.replace(/_/g, ' ')} (${bestMatch.code}: "${bestMatch.romanized || bestMatch.meitei}" - ${bestMatch.english || bestMatch.meaning}).`
    );
  }

  // Similar but not exact
  if (highestSim >= 0.82) {
    if (isDifferentDialect) {
      return makeWord(
        'EXISTING WORD WITH NEW DIALECT VARIANT',
        highestSim,
        bestMatch,
        bestMatch.source,
        false,
        `Close phonological spelling match (${Math.round(highestSim * 100)}%) with ${bestMatch.code} in dialect "${dialect}".`
      );
    }
    return makeWord(
      'POSSIBLE DUPLICATE',
      highestSim,
      bestMatch,
      bestMatch.source,
      false,
      `High spelling similarity (${Math.round(highestSim * 100)}%) to existing entry ${bestMatch.code} ("${bestMatch.romanized || bestMatch.meitei}"). Reviewer will verify.`
    );
  }

  return makeWord('NEW WORD', highestSim, null, null, false, 'No close dictionary match.');
}

// ---------------------------------------------------------------------------
// 3. SENTENCE IDENTIFICATION ENGINE
// ---------------------------------------------------------------------------

export interface SentenceIdentificationParams {
  sentenceText: string;
  sentenceMeitei?: string;
  sentenceTranslation?: string;
  dialect?: string;
  existingSentences: ExistingSentenceCandidate[];
  pendingSentences?: ExistingSentenceCandidate[];
  translationRecords?: ExistingSentenceCandidate[];
}

export function identifySentenceContribution(params: SentenceIdentificationParams): SentenceIdentificationResult {
  const normSent = normalizeManipuriTextForIdentification(params.sentenceText || '');
  const normSentMei = normalizeManipuriTextForIdentification(params.sentenceMeitei || '');
  const normTrans = normalizeManipuriTextForIdentification(params.sentenceTranslation || '');
  const dialect = (params.dialect || 'Imphal Central Standard').trim();

  function makeSentence(
    status: SentenceIdentificationStatus,
    sim: number,
    sentence: ExistingSentenceCandidate | null,
    source: any,
    exact: boolean,
    exp: string
  ): SentenceIdentificationResult {
    return {
      status,
      statusCode: mapSentenceStatusCode(status),
      similarityScore: sim,
      matchedSentence: sentence,
      matchedSource: source,
      isExact: exact,
      explanation: exp,
    };
  }

  const hasValidRoman = normSent.length > 0 && normSent.split(/\s+/).length >= 2;
  const hasValidMeitei = normSentMei.length >= 4;
  if (!hasValidRoman && !hasValidMeitei) {
    return makeSentence('NEW SENTENCE', 0, null, null, false, 'Sentence too short or empty.');
  }

  const allCandidates: ExistingSentenceCandidate[] = [
    ...(params.existingSentences || []),
    ...(params.pendingSentences || []),
    ...(params.translationRecords || []),
  ];

  let bestMatch: ExistingSentenceCandidate | null = null;
  let highestSim = 0;
  let isExactSent = false;

  for (const cand of allCandidates) {
    const candText = normalizeManipuriTextForIdentification(cand.text);
    const candMei = normalizeManipuriTextForIdentification(cand.meitei || '');
    if (!candText && !candMei) continue;

    const exactRom = hasValidRoman && candText ? normSent === candText : false;
    const exactMei = hasValidMeitei && candMei ? normSentMei === candMei : false;
    const exact = exactRom || exactMei;

    let sim = 0;
    if (exact) {
      sim = 1.0;
    } else {
      const romSim = normSent && candText ? calculateTextSimilarity(normSent, candText) : 0;
      const meiSim = normSentMei && candMei ? calculateTextSimilarity(normSentMei, candMei) : 0;
      sim = Math.max(romSim, meiSim);
    }

    if (sim > highestSim) {
      highestSim = sim;
      bestMatch = cand;
      isExactSent = exact;
    }
  }

  if (!bestMatch || highestSim < 0.78) {
    return makeSentence('NEW SENTENCE', highestSim, null, null, false, 'No matching sentences found in approved corpus or pending queue.');
  }

  // Compare English translation
  const candTrans = normalizeManipuriTextForIdentification(bestMatch.translation);
  const transSim = normTrans && candTrans ? calculateTextSimilarity(normTrans, candTrans) : 1.0;
  const isDistinctTrans = normTrans.length > 4 && candTrans.length > 4 && transSim < 0.40;

  // Compare dialect
  const candDialect = (bestMatch.dialect || 'Imphal Central Standard').trim();
  const isDifferentDialect = dialect.toLowerCase() !== candDialect.toLowerCase();

  if (isExactSent || highestSim >= 0.96) {
    if (isDistinctTrans) {
      return makeSentence(
        'EXISTING SENTENCE WITH NEW TRANSLATION',
        highestSim,
        bestMatch,
        bestMatch.source,
        true,
        `Matches existing Manipuri sentence ${bestMatch.code}, but provides an alternative English translation ("${params.sentenceTranslation}" vs "${bestMatch.translation}").`
      );
    }
    if (isDifferentDialect) {
      return makeSentence(
        'EXISTING SENTENCE WITH DIALECT VARIATION',
        highestSim,
        bestMatch,
        bestMatch.source,
        true,
        `Sentence matches ${bestMatch.code} in regional dialect variant "${dialect}".`
      );
    }
    return makeSentence(
      'EXACT SENTENCE MATCH',
      1.0,
      bestMatch,
      bestMatch.source,
      true,
      `Exact sentence match found in ${bestMatch.source.replace(/_/g, ' ')} (${bestMatch.code}: "${bestMatch.text}" - ${bestMatch.translation}).`
    );
  }

  if (highestSim >= 0.85) {
    if (isDifferentDialect) {
      return makeSentence(
        'EXISTING SENTENCE WITH DIALECT VARIATION',
        highestSim,
        bestMatch,
        bestMatch.source,
        false,
        `Close dialectal sentence match (${Math.round(highestSim * 100)}%) with ${bestMatch.code}.`
      );
    }
    return makeSentence(
      'POSSIBLE DUPLICATE',
      highestSim,
      bestMatch,
      bestMatch.source,
      false,
      `Sentence has high structural similarity (${Math.round(highestSim * 100)}%) with ${bestMatch.code} ("${bestMatch.text}"). Reviewer will verify.`
    );
  }

  return makeSentence('NEW SENTENCE', highestSim, null, null, false, 'New unique sentence.');
}

// ---------------------------------------------------------------------------
// 4. VOICE AND AUDIO IDENTIFICATION ENGINE
// ---------------------------------------------------------------------------

export interface AudioFingerprintParams {
  buffer: Buffer;
  durationSec: number;
  sampleRateHz?: number;
  silenceRatio?: number;
  noiseFloorDb?: number;
  normalizedRmsDb?: number;
  clippingDetected?: boolean;
  associatedText?: string;
  dialect?: string;
  speakerCode?: string;
}

/**
 * Computes an acoustic fingerprint from raw audio buffer and signal characteristics.
 */
export function computeAudioFingerprint(params: AudioFingerprintParams): AudioFingerprint {
  const sha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');
  const rawDur = Number(params.durationSec);
  const dur = Number.isFinite(rawDur) && rawDur > 0 ? Number(rawDur.toFixed(2)) : 0;
  const sampleRate = params.sampleRateHz || 16000;
  const fileSizeBytes = params.buffer.byteLength;
  const silence = Number((params.silenceRatio ?? 0.15).toFixed(3));
  const noiseFloor = Number((params.noiseFloorDb ?? -45).toFixed(1));
  const rms = Number((params.normalizedRmsDb ?? -24).toFixed(1));

  // Compute 16-band normalized energy histogram from buffer bytes
  const bands: number[] = Array(16).fill(0);
  const chunkSize = Math.max(1, Math.floor(params.buffer.length / 16));
  let zeroCrossings = 0;

  for (let i = 0; i < 16; i++) {
    const start = i * chunkSize;
    const end = Math.min(params.buffer.length, start + chunkSize);
    let sum = 0;
    for (let j = start; j < end; j += 2) {
      const val = params.buffer.readInt8(j);
      sum += Math.abs(val);
      if (j > 0 && Math.sign(val) !== Math.sign(params.buffer.readInt8(j - 2))) {
        zeroCrossings++;
      }
    }
    const count = Math.max(1, (end - start) / 2);
    bands[i] = Number((sum / count / 128).toFixed(3));
  }

  const zcr = Number((zeroCrossings / Math.max(1, params.buffer.length / 2)).toFixed(3));

  // Compact acoustic hash combining quantized spectral profile + duration
  const acousticSignatureRaw = `${dur.toFixed(1)}:${bands.map(b => Math.round(b * 10)).join('-')}:${Math.round(zcr * 100)}`;
  const acousticHash = crypto.createHash('sha1').update(acousticSignatureRaw).digest('hex').slice(0, 24);

  return {
    sha256,
    acousticHash,
    durationSec: dur,
    sampleRateHz: sampleRate,
    fileSizeBytes,
    rmsEnergy: rms,
    silenceRatio: silence,
    noiseFloorDb: noiseFloor,
    clippingDetected: Boolean(params.clippingDetected),
    zeroCrossingRate: zcr,
    spectralBands: bands,
    associatedText: params.associatedText || '',
    normalizedText: normalizeManipuriTextForIdentification(params.associatedText || ''),
    speakerCode: params.speakerCode || '',
    dialect: params.dialect || 'Imphal Central Standard',
  };
}

/**
 * Calculates acoustic similarity between two fingerprints (0 to 1.0).
 */
export function calculateAcousticSimilarity(fp1: AudioFingerprint, fp2: AudioFingerprint): number {
  if (fp1.sha256 === fp2.sha256) return 1.0;

  // Duration ratio
  const maxDur = Math.max(fp1.durationSec, fp2.durationSec);
  const minDur = Math.min(fp1.durationSec, fp2.durationSec);
  const durRatio = minDur / Math.max(0.01, maxDur);
  if (durRatio < 0.6) return 0.2; // drastically different lengths

  // Spectral bands cosine similarity
  let dot = 0;
  let mag1 = 0;
  let mag2 = 0;
  for (let i = 0; i < 16; i++) {
    const v1 = fp1.spectralBands[i] || 0;
    const v2 = fp2.spectralBands[i] || 0;
    dot += v1 * v2;
    mag1 += v1 * v1;
    mag2 += v2 * v2;
  }
  const spectralSim = (mag1 > 0 && mag2 > 0) ? dot / (Math.sqrt(mag1) * Math.sqrt(mag2)) : 0.5;

  const score = durRatio * 0.4 + spectralSim * 0.6;
  return Number(Math.max(0, Math.min(1, score)).toFixed(3));
}

export interface AudioIdentificationParams {
  fingerprint: AudioFingerprint;
  associatedText?: string;
  dialect?: string;
  speakerCode?: string;
  existingAudioRecords: AudioFingerprint[];
}

export function identifyAudioContribution(params: AudioIdentificationParams): AudioIdentificationResult {
  const fp = params.fingerprint;

  function makeAudio(
    status: AudioIdentificationStatus,
    sim: number,
    exactChecksum: boolean,
    quality: number,
    matchedRecord: any,
    exp: string
  ): AudioIdentificationResult {
    return {
      status,
      statusCode: mapAudioStatusCode(status),
      similarityScore: sim,
      isExactChecksum: exactChecksum,
      qualityScore: quality,
      matchedRecord,
      explanation: exp,
    };
  }

  // 1. Basic Audio Quality & Validity Checks (empty/invalid file, duration, silence, noise, clipping)
  if (
    fp.fileSizeBytes <= 0 ||
    !Number.isFinite(fp.durationSec) ||
    fp.durationSec < 0.2 ||
    fp.durationSec > 120 ||
    fp.silenceRatio > 0.65 ||
    fp.noiseFloorDb > -20 ||
    fp.clippingDetected === true
  ) {
    const reasons: string[] = [];
    if (fp.fileSizeBytes <= 0) reasons.push('invalid or empty audio file (0 bytes)');
    if (!Number.isFinite(fp.durationSec) || fp.durationSec < 0.2 || fp.durationSec > 120) {
      reasons.push(`invalid duration ${fp.durationSec}s`);
    }
    if (fp.silenceRatio > 0.65) reasons.push(`silence ${Math.round(fp.silenceRatio * 100)}%`);
    if (fp.noiseFloorDb > -20) reasons.push(`high noise floor ${fp.noiseFloorDb} dB`);
    if (fp.clippingDetected) reasons.push('audio clipping detected');
    return makeAudio(
      'AUDIO NEEDS REVIEW',
      0,
      false,
      40,
      null,
      `Audio quality check flagged (${reasons.join(', ')}). Requires human reviewer inspection.`
    );
  }

  const existingList = params.existingAudioRecords || [];

  // 2. Exact Checksum Match Check
  const exactChecksumMatch = existingList.find(e => e.sha256 === fp.sha256);
  if (exactChecksumMatch) {
    return makeAudio(
      'EXACT AUDIO DUPLICATE',
      1.0,
      true,
      90,
      {
        contributionCode: exactChecksumMatch.contributionCode,
        speakerCode: exactChecksumMatch.speakerCode,
        dialect: exactChecksumMatch.dialect,
        durationSec: exactChecksumMatch.durationSec,
        sha256: exactChecksumMatch.sha256,
      },
      'Identical audio recording detected (exact SHA-256 checksum match with an earlier contribution). Duplicate files earn 0 points.'
    );
  }

  // 3. Similar Audio Match for same word/sentence
  const normText = normalizeManipuriTextForIdentification(params.associatedText || fp.associatedText);
  let bestAcousticSim = 0;
  let matchingSameTextRecord: AudioFingerprint | null = null;

  for (const cand of existingList) {
    const candText = cand.normalizedText || normalizeManipuriTextForIdentification(cand.associatedText);
    const sameText = normText && candText && (normText === candText || calculateTextSimilarity(normText, candText) >= 0.90);

    const sim = calculateAcousticSimilarity(fp, cand);
    if (sameText && sim > bestAcousticSim) {
      bestAcousticSim = sim;
      matchingSameTextRecord = cand;
    }
  }

  if (matchingSameTextRecord) {
    const candDialect = matchingSameTextRecord.dialect || 'Imphal Central Standard';
    const thisDialect = params.dialect || fp.dialect || 'Imphal Central Standard';
    const isDiffDialect = thisDialect.toLowerCase() !== candDialect.toLowerCase();

    // Check if it's a near-identical perceptual recording
    if (bestAcousticSim >= 0.96) {
      return makeAudio(
        'POSSIBLE SIMILAR AUDIO',
        bestAcousticSim,
        false,
        85,
        {
          contributionCode: matchingSameTextRecord.contributionCode,
          speakerCode: matchingSameTextRecord.speakerCode,
          dialect: matchingSameTextRecord.dialect,
          durationSec: matchingSameTextRecord.durationSec,
          sha256: matchingSameTextRecord.sha256,
        },
        `Near-identical acoustic signature (${Math.round(bestAcousticSim * 100)}%) to an existing recording for "${normText}". Flagged for reviewer inspection (does not establish speaker identity).`
      );
    }

    if (isDiffDialect) {
      return makeAudio(
        'SAME WORD, DIFFERENT DIALECT RECORDING',
        bestAcousticSim,
        false,
        92,
        {
          contributionCode: matchingSameTextRecord.contributionCode,
          speakerCode: matchingSameTextRecord.speakerCode,
          dialect: matchingSameTextRecord.dialect,
          durationSec: matchingSameTextRecord.durationSec,
        },
        `New regional pronunciation recording in "${thisDialect}" for existing word/sentence "${normText}". Eligible for dialect audio contribution reward (fingerprint does not identify real-world speakers).`
      );
    }

    return makeAudio(
      'SAME WORD, DIFFERENT SPEAKER RECORDING',
      bestAcousticSim,
      false,
      95,
      {
        contributionCode: matchingSameTextRecord.contributionCode,
        speakerCode: matchingSameTextRecord.speakerCode,
        dialect: matchingSameTextRecord.dialect,
        durationSec: matchingSameTextRecord.durationSec,
      },
      `New pronunciation recording for existing word/sentence "${normText}" with a distinct acoustic profile. Eligible for audio reward (audio fingerprinting does not identify real-world speakers).`
    );
  }

  return makeAudio(
    'NEW AUDIO',
    0,
    false,
    95,
    null,
    'Fresh audio recording with no matching acoustic duplicates.'
  );
}

// ---------------------------------------------------------------------------
// 5. CONTRIBUTION DECISION ENGINE
// ---------------------------------------------------------------------------

export interface ContributionRewardRates {
  newWordPoints?: number;
  wordAudioBonusPoints?: number;
  wordAudioOnlyPoints?: number;
  newSentencePoints?: number;
  sentenceAudioBonusPoints?: number;
  sentenceAudioOnlyPoints?: number;
  dialectVariationPoints?: number;
}

export interface ContributionDecisionInput {
  wordEnglish?: string;
  wordRomanized?: string;
  wordMeitei?: string;
  meaning?: string;
  sentenceText?: string;
  sentenceMeitei?: string;
  sentenceTranslation?: string;
  dialect?: string;
  hasAudio: boolean;
  wordResult?: WordIdentificationResult | null;
  sentenceResult?: SentenceIdentificationResult | null;
  audioResult?: AudioIdentificationResult | null;
  rewardRates?: ContributionRewardRates;
}

export function makeContributionDecision(input: ContributionDecisionInput): ContributionDecisionResult {
  const rates = {
    newWord: input.rewardRates?.newWordPoints ?? 10,
    wordAudioBonus: input.rewardRates?.wordAudioBonusPoints ?? 10,
    wordAudioOnly: input.rewardRates?.wordAudioOnlyPoints ?? 10,
    newSentence: input.rewardRates?.newSentencePoints ?? 15,
    sentenceAudioBonus: input.rewardRates?.sentenceAudioBonusPoints ?? 15,
    sentenceAudioOnly: input.rewardRates?.sentenceAudioOnlyPoints ?? 15,
    dialectVariation: input.rewardRates?.dialectVariationPoints ?? 10,
  };
  const hasAudio = Boolean(input.hasAudio);
  const wordRes = input.wordResult || null;
  const sentRes = input.sentenceResult || null;
  const audioRes = input.audioResult || null;

  const isSentence = Boolean(
    (input.sentenceText && input.sentenceText.trim().length > 0) ||
    (input.sentenceMeitei && input.sentenceMeitei.trim().length > 0) ||
    (sentRes && sentRes.status !== 'NEW SENTENCE' && sentRes.matchedSentence) ||
    ((input.wordRomanized || input.wordEnglish || '').trim().split(/\s+/).filter(Boolean).length >= 3)
  );

  // Incomplete submission check
  const hasText = Boolean(
    input.wordRomanized?.trim() ||
    input.wordMeitei?.trim() ||
    input.wordEnglish?.trim() ||
    input.sentenceText?.trim() ||
    input.sentenceMeitei?.trim()
  );

  function pack(res: Omit<ContributionDecisionResult, 'combinedStatus'>): ContributionDecisionResult {
    let combined = '';
    if (isSentence) {
      const sCode = sentRes?.statusCode || 'NEW_SENTENCE';
      const aCode = audioRes?.statusCode;
      if (sCode === 'DIALECT_VARIATION') {
        combined = aCode ? `EXISTING_SENTENCE + DIALECT_VARIATION + ${aCode}` : 'EXISTING_SENTENCE + DIALECT_VARIATION';
      } else {
        combined = aCode ? `${sCode} + ${aCode}` : sCode;
      }
    } else {
      const wCode = wordRes?.statusCode || 'NEW_WORD';
      const aCode = audioRes?.statusCode;
      if (wCode === 'DIALECT_VARIATION') {
        combined = aCode ? `EXISTING_WORD + DIALECT_VARIATION + ${aCode}` : 'EXISTING_WORD + DIALECT_VARIATION';
      } else {
        combined = aCode ? `${wCode} + ${aCode}` : wCode;
      }
    }
    return {
      ...res,
      combinedStatus: combined,
    };
  }

  if (!hasText && hasAudio) {
    return pack({
      decisionStatus: 'INCOMPLETE_SUBMISSION',
      detectedCategory: 'INCOMPLETE_SUBMISSION',
      proposedRewardPoints: 0,
      isDuplicate: false,
      requiresReview: true,
      wordResult: wordRes,
      sentenceResult: sentRes,
      audioResult: audioRes,
      matchingEntitySummary: null,
      explanation: 'Audio was attached without associated word or sentence transcript. Submissions require text transcript to be eligible for rewards.',
      reasons: ['Missing text transcript'],
    });
  }

  if (!hasText && !hasAudio) {
    return pack({
      decisionStatus: 'INCOMPLETE_SUBMISSION',
      detectedCategory: 'INCOMPLETE_SUBMISSION',
      proposedRewardPoints: 0,
      isDuplicate: false,
      requiresReview: false,
      wordResult: wordRes,
      sentenceResult: sentRes,
      audioResult: audioRes,
      matchingEntitySummary: null,
      explanation: 'Enter a word, sentence, meaning, or attach a pronunciation recording to check contribution eligibility.',
      reasons: ['Missing text and audio'],
    });
  }

  // Exact Audio Duplicate Check (blocks double rewards for identical files)
  if (audioRes?.status === 'EXACT AUDIO DUPLICATE') {
    const dupSummary = wordRes?.matchedEntry ? {
      id: wordRes.matchedEntry.id,
      code: wordRes.matchedEntry.code,
      title: wordRes.matchedEntry.romanized || wordRes.matchedEntry.meitei,
      subtitle: wordRes.matchedEntry.english || wordRes.matchedEntry.meaning,
      dialect: wordRes.matchedEntry.dialect,
      source: wordRes.matchedEntry.source,
    } : (sentRes?.matchedSentence ? {
      id: sentRes.matchedSentence.id,
      code: sentRes.matchedSentence.code,
      title: sentRes.matchedSentence.text,
      subtitle: sentRes.matchedSentence.translation,
      dialect: sentRes.matchedSentence.dialect,
      source: sentRes.matchedSentence.source,
    } : null);

    return pack({
      decisionStatus: 'DUPLICATE_REJECTED',
      detectedCategory: isSentence ? 'SENTENCE_WITH_AUDIO' : 'WORD_WITH_AUDIO',
      proposedRewardPoints: 0,
      isDuplicate: true,
      requiresReview: true,
      wordResult: wordRes,
      sentenceResult: sentRes,
      audioResult: audioRes,
      matchingEntitySummary: dupSummary,
      explanation: 'Exact audio duplicate detected (identical SHA-256 checksum). Previously submitted recording cannot be rewarded twice.',
      reasons: ['Identical audio file checksum'],
    });
  }

  // 1. SENTENCE SUBMISSION DECISIONS
  if (isSentence && sentRes) {
    const sentSummary = sentRes.matchedSentence ? {
      id: sentRes.matchedSentence.id,
      code: sentRes.matchedSentence.code,
      title: sentRes.matchedSentence.text,
      subtitle: sentRes.matchedSentence.translation,
      dialect: sentRes.matchedSentence.dialect,
      source: sentRes.matchedSentence.source,
    } : null;

    if (sentRes.status === 'EXACT SENTENCE MATCH' && !hasAudio) {
      return pack({
        decisionStatus: 'DUPLICATE_REJECTED',
        detectedCategory: 'SENTENCE_ONLY',
        proposedRewardPoints: 0,
        isDuplicate: true,
        requiresReview: false,
        wordResult: null,
        sentenceResult: sentRes,
        audioResult: null,
        matchingEntitySummary: sentSummary,
        explanation: `Exact sentence duplicate of ${sentRes.matchedSentence?.code}. Sentence already exists in the verified database.`,
        reasons: ['Exact sentence text and translation match'],
      });
    }

    if (sentRes.status === 'EXACT SENTENCE MATCH' && hasAudio) {
      return pack({
        decisionStatus: 'ELIGIBLE_ADDITIONAL_AUDIO',
        detectedCategory: 'SENTENCE_WITH_AUDIO',
        proposedRewardPoints: rates.sentenceAudioOnly,
        isDuplicate: false,
        requiresReview: true,
        wordResult: null,
        sentenceResult: sentRes,
        audioResult: audioRes,
        matchingEntitySummary: sentSummary,
        explanation: `Sentence matches existing entry ${sentRes.matchedSentence?.code}. Eligible for sentence pronunciation audio reward (${rates.sentenceAudioOnly} points).`,
        reasons: ['Additional voice recording for existing sentence'],
      });
    }

    if (sentRes.status === 'EXISTING SENTENCE WITH NEW TRANSLATION') {
      const pts = hasAudio ? rates.newSentence + rates.sentenceAudioBonus : rates.newSentence;
      return pack({
        decisionStatus: 'ELIGIBLE_NEW_TRANSLATION',
        detectedCategory: hasAudio ? 'SENTENCE_WITH_AUDIO_AND_TRANSLATION' : 'SENTENCE_ONLY',
        proposedRewardPoints: pts,
        isDuplicate: false,
        requiresReview: true,
        wordResult: null,
        sentenceResult: sentRes,
        audioResult: audioRes,
        matchingEntitySummary: sentSummary,
        explanation: `Sentence matches ${sentRes.matchedSentence?.code} with a new/alternative translation. Eligible for sentence translation contribution reward (${pts} points).`,
        reasons: ['New sentence translation contribution'],
      });
    }

    if (sentRes.status === 'EXISTING SENTENCE WITH DIALECT VARIATION') {
      const pts = hasAudio ? rates.newSentence + rates.sentenceAudioBonus : rates.newSentence;
      return pack({
        decisionStatus: 'ELIGIBLE_DIALECT_VARIATION',
        detectedCategory: hasAudio ? 'SENTENCE_WITH_AUDIO' : 'SENTENCE_ONLY',
        proposedRewardPoints: pts,
        isDuplicate: false,
        requiresReview: true,
        wordResult: null,
        sentenceResult: sentRes,
        audioResult: audioRes,
        matchingEntitySummary: sentSummary,
        explanation: `Sentence dialect variant recognized (${input.dialect}). Eligible for dialect sentence contribution reward (${pts} points).`,
        reasons: ['Dialect variation'],
      });
    }

    if (sentRes.status === 'POSSIBLE DUPLICATE') {
      const pts = hasAudio ? rates.newSentence + rates.sentenceAudioBonus : rates.newSentence;
      return pack({
        decisionStatus: 'NEEDS_ADMIN_REVIEW',
        detectedCategory: hasAudio ? 'SENTENCE_WITH_AUDIO' : 'SENTENCE_ONLY',
        proposedRewardPoints: pts,
        isDuplicate: false,
        requiresReview: true,
        wordResult: null,
        sentenceResult: sentRes,
        audioResult: audioRes,
        matchingEntitySummary: sentSummary,
        explanation: `Sentence is structurally similar (${Math.round(sentRes.similarityScore * 100)}%) to ${sentRes.matchedSentence?.code}. Queued for administrator verification.`,
        reasons: ['High sentence structural similarity'],
      });
    }

    // Default New Sentence
    const pts = hasAudio ? rates.newSentence + rates.sentenceAudioBonus : rates.newSentence;
    return pack({
      decisionStatus: hasAudio ? 'ELIGIBLE_NEW_SENTENCE_WITH_AUDIO' : 'ELIGIBLE_NEW_SENTENCE',
      detectedCategory: hasAudio ? 'SENTENCE_WITH_AUDIO_AND_TRANSLATION' : 'SENTENCE_ONLY',
      proposedRewardPoints: pts,
      isDuplicate: false,
      requiresReview: true,
      wordResult: null,
      sentenceResult: sentRes,
      audioResult: audioRes,
      matchingEntitySummary: null,
      explanation: `New unique Manipuri sentence contribution${hasAudio ? ' with verified pronunciation audio' : ''}. Eligible for ${pts} points pending admin review.`,
      reasons: ['New sentence'],
    });
  }

  // 2. WORD SUBMISSION DECISIONS
  const wordSummary = wordRes?.matchedEntry ? {
    id: wordRes.matchedEntry.id,
    code: wordRes.matchedEntry.code,
    title: wordRes.matchedEntry.romanized || wordRes.matchedEntry.meitei,
    subtitle: wordRes.matchedEntry.english || wordRes.matchedEntry.meaning,
    dialect: wordRes.matchedEntry.dialect,
    source: wordRes.matchedEntry.source,
  } : null;

  if (wordRes?.status === 'EXACT WORD MATCH') {
    if (!hasAudio) {
      return pack({
        decisionStatus: 'DUPLICATE_REJECTED',
        detectedCategory: 'WORD_ONLY',
        proposedRewardPoints: 0,
        isDuplicate: true,
        requiresReview: false,
        wordResult: wordRes,
        sentenceResult: null,
        audioResult: null,
        matchingEntitySummary: wordSummary,
        explanation: `Word "${wordRes.matchedEntry?.romanized || wordRes.matchedEntry?.meitei}" already exists in ${wordRes.matchedEntry?.source.replace(/_/g, ' ')} (${wordRes.matchedEntry?.code}). Duplicate submissions earn 0 points.`,
        reasons: ['Exact dictionary entry match'],
      });
    } else {
      return pack({
        decisionStatus: 'ELIGIBLE_ADDITIONAL_AUDIO',
        detectedCategory: 'WORD_WITH_AUDIO',
        proposedRewardPoints: rates.wordAudioOnly,
        isDuplicate: false,
        requiresReview: true,
        wordResult: wordRes,
        sentenceResult: null,
        audioResult: audioRes,
        matchingEntitySummary: wordSummary,
        explanation: `Word exists in dictionary (${wordRes.matchedEntry?.code}). Eligible for additional pronunciation audio reward (${rates.wordAudioOnly} points).`,
        reasons: ['Additional pronunciation audio contribution for existing word'],
      });
    }
  }

  if (wordRes?.status === 'EXISTING WORD WITH NEW MEANING') {
    const pts = hasAudio ? rates.newWord + rates.wordAudioBonus : rates.newWord;
    return pack({
      decisionStatus: 'ELIGIBLE_NEW_MEANING',
      detectedCategory: hasAudio ? 'WORD_WITH_AUDIO_AND_TRANSLATION' : 'WORD_ONLY',
      proposedRewardPoints: pts,
      isDuplicate: false,
      requiresReview: true,
      wordResult: wordRes,
      sentenceResult: null,
      audioResult: audioRes,
      matchingEntitySummary: wordSummary,
      explanation: `Existing word (${wordRes.matchedEntry?.code}) with new distinct meaning/definition. Eligible for ${pts} points pending review.`,
      reasons: ['New meaning/polysemy contribution'],
    });
  }

  if (wordRes?.status === 'EXISTING WORD WITH NEW DIALECT VARIANT') {
    const pts = hasAudio ? rates.dialectVariation + rates.wordAudioBonus : rates.dialectVariation;
    return pack({
      decisionStatus: 'ELIGIBLE_DIALECT_VARIATION',
      detectedCategory: hasAudio ? 'WORD_WITH_AUDIO' : 'DIALECT_VARIATION',
      proposedRewardPoints: pts,
      isDuplicate: false,
      requiresReview: true,
      wordResult: wordRes,
      sentenceResult: null,
      audioResult: audioRes,
      matchingEntitySummary: wordSummary,
      explanation: `Verified dialect variant for "${wordRes.matchedEntry?.romanized || wordRes.matchedEntry?.meitei}" in ${input.dialect}. Eligible for ${pts} points.`,
      reasons: ['Dialect variation'],
    });
  }

  if (wordRes?.status === 'POSSIBLE DUPLICATE') {
    const pts = hasAudio ? rates.newWord + rates.wordAudioBonus : rates.newWord;
    return pack({
      decisionStatus: 'NEEDS_ADMIN_REVIEW',
      detectedCategory: hasAudio ? 'WORD_WITH_AUDIO' : 'WORD_ONLY',
      proposedRewardPoints: pts,
      isDuplicate: false,
      requiresReview: true,
      wordResult: wordRes,
      sentenceResult: null,
      audioResult: audioRes,
      matchingEntitySummary: wordSummary,
      explanation: `High spelling similarity (${Math.round(wordRes.similarityScore * 100)}%) with ${wordRes.matchedEntry?.code}. Queued for human verification.`,
      reasons: ['High spelling similarity'],
    });
  }

  // Default: Brand new word
  const pts = hasAudio ? rates.newWord + rates.wordAudioBonus : rates.newWord;
  return pack({
    decisionStatus: hasAudio ? 'ELIGIBLE_NEW_WORD_WITH_AUDIO' : 'ELIGIBLE_NEW_WORD',
    detectedCategory: hasAudio ? 'WORD_WITH_AUDIO_AND_TRANSLATION' : 'WORD_ONLY',
    proposedRewardPoints: pts,
    isDuplicate: false,
    requiresReview: true,
    wordResult: wordRes,
    sentenceResult: null,
    audioResult: audioRes,
    matchingEntitySummary: null,
    explanation: `New Manipuri lexical item${hasAudio ? ' with pronunciation audio' : ''}. Eligible for ${pts} points pending administrator verification.`,
    reasons: ['New word contribution'],
  });
}
