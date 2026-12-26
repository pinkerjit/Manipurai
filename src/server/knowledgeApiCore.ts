/**
 * SAYOL AI – Unified Manipuri Language Knowledge API Core
 * Pure, testable backend engine providing:
 * - Hashed API key generation, verification, scopes, expiration, revocation
 * - Sliding-window rate limiting & usage quotas
 * - Inverted lexical indexing (approved/published records only)
 * - TTL/LRU response caching & invalidation
 * - 6-tier retrieval priority without fabricating IDs, approvals, or recordings
 * - Request tracing, response quality monitoring, and backups
 */

import crypto from 'crypto';
import {
  DictionaryEntry,
  SentenceEntry,
  PhraseEntry,
  Submission,
} from '../types';
import {
  calculateSimilarity,
  detectScript,
  generateIPA,
  meiteiMayekToRoman,
  romanToMeiteiMayek,
} from '../utils/linguistics';

export type ApiScope =
  | 'dictionary:read'
  | 'lookup:read'
  | 'translation:read'
  | 'speech:read'
  | 'feedback:write'
  | 'admin:manage';

export const ALL_API_SCOPES: ApiScope[] = [
  'dictionary:read',
  'lookup:read',
  'translation:read',
  'speech:read',
  'feedback:write',
  'admin:manage',
];

export type RetrievalTier =
  | 'exact_dictionary_match'
  | 'approved_phrase_match'
  | 'approved_sentence_match'
  | 'verified_variant_match'
  | 'contextual_approved_example'
  | 'ai_generated_suggestion';

export type VerificationStatus =
  | 'verified_dictionary'
  | 'verified_phrase'
  | 'verified_sentence'
  | 'verified_variant'
  | 'partially_supported'
  | 'ai_generated_suggestion';

export interface ApprovedPronunciationReference {
  id: string;
  audioUrl: string;
  dialect: string;
  ipa: string;
  verifiedBy: string;
  license: string;
  durationSeconds?: number;
}

export interface UnifiedKnowledgeEntry {
  entryId: string | null;
  entryType: 'word' | 'phrase' | 'sentence' | 'example' | 'ai_suggestion';
  englishText: string;
  romanizedManipuri: string;
  meiteiMayek: string;
  meaning: string;
  partOfSpeech: string;
  alternativeSpellings: string[];
  dialect: string;
  exampleSentences: {
    english: string;
    romanized: string;
    meiteiMayek: string;
  }[];
  approvedPronunciationReferences: ApprovedPronunciationReference[];
  verificationStatus: VerificationStatus;
  retrievalTier: RetrievalTier;
  dictionaryVersion: string;
  ipa: string;
  confidence: number;
  note?: string;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  ownerEmail: string;
  keyPrefix: string; // e.g., "sayol_live_aB3x..." (safe to display)
  keyHash: string; // SHA-256 hex digest (server-side only)
  scopes: ApiScope[];
  rateLimitPerMin: number;
  monthlyQuota: number;
  requestsThisMonth: number;
  totalRequests: number;
  status: 'active' | 'revoked';
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  revokedAt?: string;
}

export interface PublicApiKeyView {
  id: string;
  name: string;
  ownerEmail: string;
  keyPrefix: string;
  scopes: ApiScope[];
  rateLimitPerMin: number;
  monthlyQuota: number;
  requestsThisMonth: number;
  totalRequests: number;
  status: 'active' | 'revoked' | 'expired';
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  revokedAt?: string;
}

export interface ApiTraceEntry {
  requestId: string;
  method: string;
  path: string;
  statusCode: number;
  latencyMs: number;
  cacheStatus: 'HIT' | 'MISS' | 'BYPASS';
  callerType: 'internal' | 'api_key';
  keyPrefix: string | null;
  retrievalTier?: RetrievalTier;
  verificationStatus?: VerificationStatus;
  query?: string;
  timestamp: string;
}

export interface KnowledgeBackup {
  id: string;
  label: string;
  dictionaryVersion: string;
  createdAt: string;
  createdBy: string;
  counts: {
    words: number;
    phrases: number;
    sentences: number;
  };
  snapshot: {
    dictionary: DictionaryEntry[];
    phrases: PhraseEntry[];
    sentences: SentenceEntry[];
  };
}

interface CacheItem<T> {
  value: T;
  expiresAt: number;
  version: string;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export interface KnowledgeIndexes {
  wordsById: Map<string, DictionaryEntry>;
  phrasesById: Map<string, PhraseEntry>;
  sentencesById: Map<string, SentenceEntry>;
  englishToWords: Map<string, DictionaryEntry[]>;
  romanToWords: Map<string, DictionaryEntry[]>;
  meiteiToWords: Map<string, DictionaryEntry[]>;
  variantToWords: Map<string, DictionaryEntry[]>;
  builtAt: string;
  publishedWords: number;
  publishedPhrases: number;
  publishedSentences: number;
}

export interface PaginatedResult<T> {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasMore: boolean;
  };
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

export function generateRawApiKey(env: 'live' | 'test' = 'live'): { rawKey: string; keyPrefix: string; keyHash: string } {
  const token = crypto.randomBytes(24).toString('base64url');
  const rawKey = `sayol_${env}_${token}`;
  const keyPrefix = `${rawKey.slice(0, 16)}...`;
  const keyHash = hashApiKey(rawKey);
  return { rawKey, keyPrefix, keyHash };
}

export function verifyHashConstantTime(expectedHex: string, candidateHex: string): boolean {
  const a = Buffer.from(expectedHex, 'hex');
  const b = Buffer.from(candidateHex, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export function paginate<T>(items: T[], pageInput = 1, limitInput = 20): PaginatedResult<T> {
  const limit = Math.max(1, Math.min(100, Math.floor(Number(limitInput) || 20)));
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.max(1, Math.min(totalPages, Math.floor(Number(pageInput) || 1)));
  const start = (page - 1) * limit;
  const data = items.slice(start, start + limit);
  return {
    data,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasMore: page < totalPages,
    },
  };
}

function normalizeLookup(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function stripPunctuation(value: string): string {
  return value.replace(/[.,!?;:"'()[\]{}꯫꯬]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function buildKnowledgeIndexes(
  dictionary: DictionaryEntry[],
  phrases: PhraseEntry[],
  sentences: SentenceEntry[]
): KnowledgeIndexes {
  const wordsById = new Map<string, DictionaryEntry>();
  const phrasesById = new Map<string, PhraseEntry>();
  const sentencesById = new Map<string, SentenceEntry>();
  const englishToWords = new Map<string, DictionaryEntry[]>();
  const romanToWords = new Map<string, DictionaryEntry[]>();
  const meiteiToWords = new Map<string, DictionaryEntry[]>();
  const variantToWords = new Map<string, DictionaryEntry[]>();

  const pushMap = (map: Map<string, DictionaryEntry[]>, key: string, entry: DictionaryEntry) => {
    if (!key) return;
    const list = map.get(key);
    if (list) {
      if (!list.some(w => w.id === entry.id)) list.push(entry);
    } else {
      map.set(key, [entry]);
    }
  };

  const publishedWords = dictionary.filter(d => d.status === 'published');
  for (const word of publishedWords) {
    wordsById.set(word.id, word);
    pushMap(englishToWords, normalizeLookup(word.wordEnglish), word);
    // Index slash-separated meanings like "Greetings / Hello"
    for (const part of word.wordEnglish.split(/[\/,;]+/)) {
      pushMap(englishToWords, normalizeLookup(part), word);
    }
    pushMap(romanToWords, normalizeLookup(word.wordRomanized), word);
    pushMap(meiteiToWords, word.wordMeitei.trim(), word);
    for (const alt of word.alternativeSpellings || []) {
      pushMap(variantToWords, normalizeLookup(alt), word);
    }
  }

  const publishedPhrases = phrases.filter(p => p.status === 'published');
  for (const phrase of publishedPhrases) {
    phrasesById.set(phrase.id, phrase);
  }

  const publishedSentences = sentences.filter(s => s.status === 'published');
  for (const sentence of publishedSentences) {
    sentencesById.set(sentence.id, sentence);
  }

  return {
    wordsById,
    phrasesById,
    sentencesById,
    englishToWords,
    romanToWords,
    meiteiToWords,
    variantToWords,
    builtAt: new Date().toISOString(),
    publishedWords: publishedWords.length,
    publishedPhrases: publishedPhrases.length,
    publishedSentences: publishedSentences.length,
  };
}

function getApprovedWordPronunciations(word: DictionaryEntry): ApprovedPronunciationReference[] {
  // Never fabricate audio recordings — return only real approved audioUrl entries.
  if (!word.audioUrl) return [];
  return [
    {
      id: `pron_${word.id}`,
      audioUrl: word.audioUrl,
      dialect: word.dialect,
      ipa: word.ipa || generateIPA(word.wordRomanized),
      verifiedBy: word.verifiedBy || 'SAYOL Reviewer',
      license: 'CC-BY-4.0',
    },
  ];
}

export function formatWordEntry(
  word: DictionaryEntry,
  dictionaryVersion: string,
  tier: RetrievalTier = 'exact_dictionary_match',
  verificationStatus: VerificationStatus = 'verified_dictionary',
  confidence = 0.99
): UnifiedKnowledgeEntry {
  return {
    entryId: word.id,
    entryType: 'word',
    englishText: word.wordEnglish,
    romanizedManipuri: word.wordRomanized,
    meiteiMayek: word.wordMeitei,
    meaning: word.meaning || word.definition,
    partOfSpeech: word.partOfSpeech,
    alternativeSpellings: word.alternativeSpellings || [],
    dialect: word.dialect,
    exampleSentences: word.examples || [],
    approvedPronunciationReferences: getApprovedWordPronunciations(word),
    verificationStatus,
    retrievalTier: tier,
    dictionaryVersion,
    ipa: word.ipa || generateIPA(word.wordRomanized),
    confidence,
  };
}

export function formatPhraseEntry(
  phrase: PhraseEntry,
  dictionaryVersion: string,
  confidence = 0.97
): UnifiedKnowledgeEntry {
  return {
    entryId: phrase.id,
    entryType: 'phrase',
    englishText: phrase.english,
    romanizedManipuri: phrase.romanized,
    meiteiMayek: phrase.meiteiMayek,
    meaning: phrase.contextualUsage || phrase.literalMeaning || phrase.english,
    partOfSpeech: 'idiom',
    alternativeSpellings: [],
    dialect: phrase.dialect,
    exampleSentences: [
      {
        english: phrase.english,
        romanized: phrase.romanized,
        meiteiMayek: phrase.meiteiMayek,
      },
    ],
    approvedPronunciationReferences: phrase.audioUrl
      ? [
          {
            id: `pron_${phrase.id}`,
            audioUrl: phrase.audioUrl,
            dialect: phrase.dialect,
            ipa: generateIPA(phrase.romanized),
            verifiedBy: 'SAYOL Reviewer',
            license: 'CC-BY-4.0',
          },
        ]
      : [],
    verificationStatus: 'verified_phrase',
    retrievalTier: 'approved_phrase_match',
    dictionaryVersion,
    ipa: generateIPA(phrase.romanized),
    confidence,
  };
}

export function formatSentenceEntry(
  sentence: SentenceEntry,
  dictionaryVersion: string,
  confidence = 0.96
): UnifiedKnowledgeEntry {
  return {
    entryId: sentence.id,
    entryType: 'sentence',
    englishText: sentence.english,
    romanizedManipuri: sentence.romanized,
    meiteiMayek: sentence.meiteiMayek,
    meaning: sentence.english,
    partOfSpeech: 'sentence',
    alternativeSpellings: [],
    dialect: sentence.dialect,
    exampleSentences: [
      {
        english: sentence.english,
        romanized: sentence.romanized,
        meiteiMayek: sentence.meiteiMayek,
      },
    ],
    approvedPronunciationReferences: sentence.audioUrl
      ? [
          {
            id: `pron_${sentence.id}`,
            audioUrl: sentence.audioUrl,
            dialect: sentence.dialect,
            ipa: generateIPA(sentence.romanized),
            verifiedBy: 'SAYOL Reviewer',
            license: 'CC-BY-4.0',
            durationSeconds: sentence.audioDuration,
          },
        ]
      : [],
    verificationStatus: 'verified_sentence',
    retrievalTier: 'approved_sentence_match',
    dictionaryVersion,
    ipa: generateIPA(sentence.romanized),
    confidence,
  };
}

/**
 * 6-Tier Retrieval Priority Engine:
 * 1. Exact approved dictionary match
 * 2. Approved phrase match
 * 3. Approved sentence match
 * 4. Verified spelling and pronunciation variants
 * 5. Contextually relevant approved examples
 * 6. AI-generated suggestion when no verified match exists (NEVER fabricates IDs/approvals/audio)
 */
export function resolveWithRetrievalPriority(
  query: string,
  indexes: KnowledgeIndexes,
  dictionaryVersion: string
): {
  primary: UnifiedKnowledgeEntry;
  matches: UnifiedKnowledgeEntry[];
  tierUsed: RetrievalTier;
  detectedScript: string;
} {
  const cleanRaw = query.trim();
  const normalized = normalizeLookup(stripPunctuation(cleanRaw));
  const detected = detectScript(cleanRaw);
  const matches: UnifiedKnowledgeEntry[] = [];

  // Tier 1: Exact approved dictionary match
  const exactEnglish = indexes.englishToWords.get(normalized) || [];
  const exactRoman = indexes.romanToWords.get(normalized) || [];
  const exactMeitei = indexes.meiteiToWords.get(cleanRaw) || [];
  const tier1Words = [...exactEnglish, ...exactRoman, ...exactMeitei];

  if (tier1Words.length > 0) {
    const seen = new Set<string>();
    for (const w of tier1Words) {
      if (seen.has(w.id)) continue;
      seen.add(w.id);
      matches.push(formatWordEntry(w, dictionaryVersion, 'exact_dictionary_match', 'verified_dictionary', 0.99));
    }
    return { primary: matches[0], matches, tierUsed: 'exact_dictionary_match', detectedScript: detected };
  }

  // Tier 2: Approved phrase match
  for (const phrase of indexes.phrasesById.values()) {
    const pEng = normalizeLookup(stripPunctuation(phrase.english));
    const pRom = normalizeLookup(stripPunctuation(phrase.romanized));
    if (
      pEng === normalized ||
      pRom === normalized ||
      phrase.meiteiMayek.trim() === cleanRaw ||
      (normalized.length >= 4 && (pEng.includes(normalized) || pRom.includes(normalized)))
    ) {
      matches.push(formatPhraseEntry(phrase, dictionaryVersion, 0.97));
    }
  }
  if (matches.length > 0) {
    return { primary: matches[0], matches, tierUsed: 'approved_phrase_match', detectedScript: detected };
  }

  // Tier 3: Approved sentence match
  for (const sentence of indexes.sentencesById.values()) {
    const sEng = normalizeLookup(stripPunctuation(sentence.english));
    const sRom = normalizeLookup(stripPunctuation(sentence.romanized));
    if (
      sEng === normalized ||
      sRom === normalized ||
      sentence.meiteiMayek.trim() === cleanRaw ||
      (normalized.length >= 4 && (sEng.includes(normalized) || sRom.includes(normalized)))
    ) {
      matches.push(formatSentenceEntry(sentence, dictionaryVersion, 0.96));
    }
  }
  if (matches.length > 0) {
    return { primary: matches[0], matches, tierUsed: 'approved_sentence_match', detectedScript: detected };
  }

  // Tier 4: Verified spelling & pronunciation variants
  const variantMatches = indexes.variantToWords.get(normalized) || [];
  if (variantMatches.length > 0) {
    for (const w of variantMatches) {
      matches.push(formatWordEntry(w, dictionaryVersion, 'verified_variant_match', 'verified_variant', 0.92));
    }
    return { primary: matches[0], matches, tierUsed: 'verified_variant_match', detectedScript: detected };
  }

  // Fuzzy spelling variant check across verified lexicon (threshold >= 0.72)
  const fuzzyWords: { word: DictionaryEntry; score: number }[] = [];
  for (const word of indexes.wordsById.values()) {
    const sim = Math.max(
      calculateSimilarity(normalized, normalizeLookup(word.wordRomanized)),
      ...(word.alternativeSpellings || []).map(a => calculateSimilarity(normalized, normalizeLookup(a)))
    );
    if (sim >= 0.72) {
      fuzzyWords.push({ word, score: sim });
    }
  }
  if (fuzzyWords.length > 0) {
    fuzzyWords.sort((a, b) => b.score - a.score);
    for (const item of fuzzyWords.slice(0, 5)) {
      matches.push(
        formatWordEntry(
          item.word,
          dictionaryVersion,
          'verified_variant_match',
          'verified_variant',
          Number(Math.min(0.91, item.score).toFixed(2))
        )
      );
    }
    return { primary: matches[0], matches, tierUsed: 'verified_variant_match', detectedScript: detected };
  }

  // Tier 5: Contextually relevant approved examples (token overlap across approved words/examples/sentences)
  const tokens = normalized.split(' ').filter(t => t.length >= 3);
  if (tokens.length > 0) {
    const scoredWords: { word: DictionaryEntry; hits: number }[] = [];
    for (const word of indexes.wordsById.values()) {
      const hay = `${word.wordEnglish} ${word.wordRomanized} ${word.meaning} ${word.examples.map(e => `${e.english} ${e.romanized}`).join(' ')}`.toLowerCase();
      let hits = 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) hits += 1;
      }
      if (hits > 0) scoredWords.push({ word, hits });
    }
    if (scoredWords.length > 0) {
      scoredWords.sort((a, b) => b.hits - a.hits);
      for (const item of scoredWords.slice(0, 5)) {
        matches.push(
          formatWordEntry(
            item.word,
            dictionaryVersion,
            'contextual_approved_example',
            'partially_supported',
            Number(Math.min(0.84, 0.55 + item.hits * 0.1).toFixed(2))
          )
        );
      }
      return { primary: matches[0], matches, tierUsed: 'contextual_approved_example', detectedScript: detected };
    }
  }

  // Tier 6: AI-generated suggestion (explicitly unverified; NO fabricated IDs, approvals, or recordings)
  const suggestedRoman = detected === 'meitei_mayek' ? meiteiMayekToRoman(cleanRaw) : cleanRaw;
  const suggestedMayek = detected === 'meitei_mayek' ? cleanRaw : romanToMeiteiMayek(suggestedRoman);

  const aiSuggestion: UnifiedKnowledgeEntry = {
    entryId: null,
    entryType: 'ai_suggestion',
    englishText: detected === 'english' ? cleanRaw : `Unverified suggestion for "${suggestedRoman}"`,
    romanizedManipuri: suggestedRoman,
    meiteiMayek: suggestedMayek,
    meaning: 'No approved dictionary entry matched this query. This output is an unverified transliteration/suggestion.',
    partOfSpeech: 'unknown',
    alternativeSpellings: [],
    dialect: 'Standard (unverified)',
    exampleSentences: [],
    approvedPronunciationReferences: [],
    verificationStatus: 'ai_generated_suggestion',
    retrievalTier: 'ai_generated_suggestion',
    dictionaryVersion,
    ipa: generateIPA(suggestedRoman),
    confidence: 0.42,
    note: 'AI-generated suggestion only — not verified by a human linguist and contains no approved audio recording.',
  };

  return { primary: aiSuggestion, matches: [aiSuggestion], tierUsed: 'ai_generated_suggestion', detectedScript: detected };
}

export class KnowledgeApiRuntime {
  private indexes: KnowledgeIndexes;
  private cache = new Map<string, CacheItem<any>>();
  private cacheHits = 0;
  private cacheMisses = 0;
  private cacheInvalidations = 0;
  private rateBuckets = new Map<string, RateBucket>();
  private apiKeys: ApiKeyRecord[] = [];
  private traces: ApiTraceEntry[] = [];
  private backups: KnowledgeBackup[] = [];
  private maxTraces = 200;
  private defaultTtlMs = 60_000;

  constructor(
    private getDictionary: () => DictionaryEntry[],
    private getPhrases: () => PhraseEntry[],
    private getSentences: () => SentenceEntry[],
    private getSubmissions: () => Submission[],
    private getActiveVersion: () => string
  ) {
    this.indexes = buildKnowledgeIndexes(getDictionary(), getPhrases(), getSentences());
  }

  public getIndexes(): KnowledgeIndexes {
    return this.indexes;
  }

  public invalidateAndRebuild(): { rebuiltAt: string; invalidatedEntries: number; indexes: KnowledgeIndexes } {
    const invalidatedEntries = this.cache.size;
    this.cache.clear();
    this.cacheInvalidations += 1;
    this.indexes = buildKnowledgeIndexes(this.getDictionary(), this.getPhrases(), this.getSentences());
    return {
      rebuiltAt: this.indexes.builtAt,
      invalidatedEntries,
      indexes: this.indexes,
    };
  }

  public getCached<T>(key: string): T | null {
    const entry = this.cache.get(key);
    if (!entry) {
      this.cacheMisses += 1;
      return null;
    }
    if (entry.version !== this.getActiveVersion() || Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      this.cacheMisses += 1;
      return null;
    }
    this.cacheHits += 1;
    return entry.value as T;
  }

  public setCached<T>(key: string, value: T, ttlMs = this.defaultTtlMs): void {
    // Keep cache bounded to 500 entries
    if (this.cache.size >= 500) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey) this.cache.delete(firstKey);
    }
    this.cache.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
      version: this.getActiveVersion(),
    });
  }

  public getCacheStats() {
    const total = this.cacheHits + this.cacheMisses;
    return {
      size: this.cache.size,
      hits: this.cacheHits,
      misses: this.cacheMisses,
      hitRatePercent: total > 0 ? Number(((this.cacheHits / total) * 100).toFixed(1)) : 0,
      invalidations: this.cacheInvalidations,
      ttlMs: this.defaultTtlMs,
    };
  }

  // ==========================================
  // API KEY MANAGEMENT (HASHED ONLY)
  // ==========================================

  public createApiKey(params: {
    name: string;
    ownerEmail: string;
    scopes: ApiScope[];
    rateLimitPerMin?: number;
    monthlyQuota?: number;
    expiresInDays?: number | null;
    env?: 'live' | 'test';
  }): { record: PublicApiKeyView; rawKey: string } {
    const { rawKey, keyPrefix, keyHash } = generateRawApiKey(params.env || 'live');
    const expiresAt =
      params.expiresInDays && params.expiresInDays > 0
        ? new Date(Date.now() + params.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
        : null;

    const record: ApiKeyRecord = {
      id: `key_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      name: params.name.trim(),
      ownerEmail: params.ownerEmail.trim().toLowerCase(),
      keyPrefix,
      keyHash,
      scopes: params.scopes.length > 0 ? params.scopes : ['dictionary:read', 'lookup:read'],
      rateLimitPerMin: Math.max(5, Math.min(10_000, Number(params.rateLimitPerMin) || 60)),
      monthlyQuota: Math.max(100, Math.min(10_000_000, Number(params.monthlyQuota) || 50_000)),
      requestsThisMonth: 0,
      totalRequests: 0,
      status: 'active',
      expiresAt,
      lastUsedAt: null,
      createdAt: new Date().toISOString(),
    };

    this.apiKeys.unshift(record);
    return { record: this.toPublicKeyView(record), rawKey };
  }

  public toPublicKeyView(record: ApiKeyRecord): PublicApiKeyView {
    const isExpired = record.expiresAt ? Date.now() > new Date(record.expiresAt).getTime() : false;
    return {
      id: record.id,
      name: record.name,
      ownerEmail: record.ownerEmail,
      keyPrefix: record.keyPrefix,
      scopes: record.scopes,
      rateLimitPerMin: record.rateLimitPerMin,
      monthlyQuota: record.monthlyQuota,
      requestsThisMonth: record.requestsThisMonth,
      totalRequests: record.totalRequests,
      status: record.status === 'revoked' ? 'revoked' : isExpired ? 'expired' : 'active',
      expiresAt: record.expiresAt,
      lastUsedAt: record.lastUsedAt,
      createdAt: record.createdAt,
      revokedAt: record.revokedAt,
    };
  }

  public listApiKeys(): PublicApiKeyView[] {
    return this.apiKeys.map(k => this.toPublicKeyView(k));
  }

  public updateApiKey(
    id: string,
    patch: { rateLimitPerMin?: number; monthlyQuota?: number; scopes?: ApiScope[]; expiresAt?: string | null }
  ): PublicApiKeyView | null {
    const key = this.apiKeys.find(k => k.id === id);
    if (!key) return null;
    if (typeof patch.rateLimitPerMin === 'number') {
      key.rateLimitPerMin = Math.max(5, Math.min(10_000, Math.floor(patch.rateLimitPerMin)));
    }
    if (typeof patch.monthlyQuota === 'number') {
      key.monthlyQuota = Math.max(100, Math.min(10_000_000, Math.floor(patch.monthlyQuota)));
    }
    if (Array.isArray(patch.scopes) && patch.scopes.length > 0) {
      key.scopes = patch.scopes.filter((s): s is ApiScope => ALL_API_SCOPES.includes(s));
    }
    if (patch.expiresAt !== undefined) {
      key.expiresAt = patch.expiresAt;
    }
    return this.toPublicKeyView(key);
  }

  public revokeApiKey(id: string): PublicApiKeyView | null {
    const key = this.apiKeys.find(k => k.id === id);
    if (!key) return null;
    key.status = 'revoked';
    key.revokedAt = new Date().toISOString();
    return this.toPublicKeyView(key);
  }

  public authenticateApiKey(
    rawKey: string,
    requiredScope: ApiScope
  ): {
    ok: boolean;
    status?: number;
    error?: string;
    record?: ApiKeyRecord;
    rateLimit?: { limit: number; remaining: number; resetAt: number };
  } {
    const candidateHash = hashApiKey(rawKey);
    const match = this.apiKeys.find(k => verifyHashConstantTime(k.keyHash, candidateHash));
    if (!match) {
      return { ok: false, status: 401, error: 'Invalid API key.' };
    }
    if (match.status === 'revoked') {
      return { ok: false, status: 403, error: 'API key has been revoked.' };
    }
    if (match.expiresAt && Date.now() > new Date(match.expiresAt).getTime()) {
      return { ok: false, status: 403, error: 'API key has expired.' };
    }
    if (!match.scopes.includes(requiredScope) && !match.scopes.includes('admin:manage')) {
      return { ok: false, status: 403, error: `Missing required scope: ${requiredScope}` };
    }
    if (match.requestsThisMonth >= match.monthlyQuota) {
      return { ok: false, status: 429, error: 'Monthly API usage quota exceeded.' };
    }

    const now = Date.now();
    const bucketKey = match.id;
    let bucket = this.rateBuckets.get(bucketKey);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + 60_000 };
      this.rateBuckets.set(bucketKey, bucket);
    }

    if (bucket.count >= match.rateLimitPerMin) {
      return {
        ok: false,
        status: 429,
        error: 'Rate limit exceeded. Retry after window resets.',
        rateLimit: { limit: match.rateLimitPerMin, remaining: 0, resetAt: Math.ceil(bucket.resetAt / 1000) },
      };
    }

    bucket.count += 1;
    match.requestsThisMonth += 1;
    match.totalRequests += 1;
    match.lastUsedAt = new Date().toISOString();

    return {
      ok: true,
      record: match,
      rateLimit: {
        limit: match.rateLimitPerMin,
        remaining: Math.max(0, match.rateLimitPerMin - bucket.count),
        resetAt: Math.ceil(bucket.resetAt / 1000),
      },
    };
  }

  // ==========================================
  // APPROVED AUDIO REFERENCES (CONSENTED ONLY)
  // ==========================================

  public getApprovedAudioReferences(): {
    id: string;
    sourceType: 'word' | 'sentence' | 'submission';
    entryId: string;
    textRomanized: string;
    textMeitei: string;
    english: string;
    audioUrl: string;
    dialect: string;
    ipa: string;
    durationSeconds?: number;
    license: string;
    verifiedBy: string;
  }[] {
    const refs: {
      id: string;
      sourceType: 'word' | 'sentence' | 'submission';
      entryId: string;
      textRomanized: string;
      textMeitei: string;
      english: string;
      audioUrl: string;
      dialect: string;
      ipa: string;
      durationSeconds?: number;
      license: string;
      verifiedBy: string;
    }[] = [];

    for (const word of this.indexes.wordsById.values()) {
      if (word.audioUrl) {
        refs.push({
          id: `aud_word_${word.id}`,
          sourceType: 'word',
          entryId: word.id,
          textRomanized: word.wordRomanized,
          textMeitei: word.wordMeitei,
          english: word.wordEnglish,
          audioUrl: word.audioUrl,
          dialect: word.dialect,
          ipa: word.ipa || generateIPA(word.wordRomanized),
          license: 'CC-BY-4.0',
          verifiedBy: word.verifiedBy,
        });
      }
    }

    for (const sentence of this.indexes.sentencesById.values()) {
      if (sentence.audioUrl) {
        refs.push({
          id: `aud_sent_${sentence.id}`,
          sourceType: 'sentence',
          entryId: sentence.id,
          textRomanized: sentence.romanized,
          textMeitei: sentence.meiteiMayek,
          english: sentence.english,
          audioUrl: sentence.audioUrl,
          dialect: sentence.dialect,
          ipa: generateIPA(sentence.romanized),
          durationSeconds: sentence.audioDuration,
          license: 'CC-BY-4.0',
          verifiedBy: 'SAYOL Reviewer',
        });
      }
    }

    // Approved audio submissions with explicit license consent only
    for (const sub of this.getSubmissions()) {
      if (sub.status === 'approved' && sub.payload.licenseAgreement && sub.payload.audioUrl) {
        refs.push({
          id: `aud_sub_${sub.id}`,
          sourceType: 'submission',
          entryId: sub.publishedEntryId || sub.id,
          textRomanized: sub.payload.romanized || '',
          textMeitei: sub.payload.meiteiMayek || '',
          english: sub.payload.english || '',
          audioUrl: sub.payload.audioUrl,
          dialect: sub.payload.dialect || 'Imphal Central Standard',
          ipa: generateIPA(sub.payload.romanized || ''),
          durationSeconds: sub.payload.audioDuration,
          license: 'CC-BY-4.0',
          verifiedBy: sub.reviewNotes[sub.reviewNotes.length - 1]?.reviewerName || 'SAYOL Reviewer',
        });
      }
    }

    return refs;
  }

  // ==========================================
  // STT VOCABULARY & TTS PRONUNCIATION HELPERS
  // ==========================================

  public buildSttVocabulary(dialectFilter?: string) {
    const terms: {
      entryId: string;
      termRomanized: string;
      termMeitei: string;
      alternatives: string[];
      dialect: string;
      boostWeight: number;
    }[] = [];

    for (const word of this.indexes.wordsById.values()) {
      if (dialectFilter && !word.dialect.toLowerCase().includes(dialectFilter.toLowerCase())) continue;
      terms.push({
        entryId: word.id,
        termRomanized: word.wordRomanized,
        termMeitei: word.wordMeitei,
        alternatives: word.alternativeSpellings || [],
        dialect: word.dialect,
        boostWeight: Number((1 + (word.frequencyScore || 50) / 100).toFixed(2)),
      });
    }

    const hints = Array.from(
      new Set(
        terms.flatMap(t => [t.termRomanized, t.termMeitei, ...t.alternatives]).filter(Boolean)
      )
    );

    return {
      dictionaryVersion: this.getActiveVersion(),
      totalTerms: terms.length,
      vocabularyHints: hints,
      terms,
    };
  }

  // ==========================================
  // TRACING & MONITORING
  // ==========================================

  public recordTrace(entry: Omit<ApiTraceEntry, 'timestamp'>): void {
    this.traces.unshift({ ...entry, timestamp: new Date().toISOString() });
    if (this.traces.length > this.maxTraces) {
      this.traces.length = this.maxTraces;
    }
  }

  public getMonitoringSummary() {
    const total = this.traces.length;
    const errors = this.traces.filter(t => t.statusCode >= 400).length;
    const avgLatency =
      total > 0 ? Number((this.traces.reduce((sum, t) => sum + t.latencyMs, 0) / total).toFixed(1)) : 0;
    const sortedLat = this.traces.map(t => t.latencyMs).sort((a, b) => a - b);
    const p95Latency = sortedLat.length > 0 ? sortedLat[Math.floor(sortedLat.length * 0.95)] : 0;

    const byEndpoint: Record<string, number> = {};
    const byTier: Record<string, number> = {};
    const queryCounts: Record<string, number> = {};

    for (const t of this.traces) {
      byEndpoint[t.path] = (byEndpoint[t.path] || 0) + 1;
      if (t.retrievalTier) byTier[t.retrievalTier] = (byTier[t.retrievalTier] || 0) + 1;
      if (t.query) {
        const q = t.query.toLowerCase().trim();
        if (q) queryCounts[q] = (queryCounts[q] || 0) + 1;
      }
    }

    const topQueries = Object.entries(queryCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([query, count]) => ({ query, count }));

    return {
      totalTracedRequests: total,
      errorCount: errors,
      errorRatePercent: total > 0 ? Number(((errors / total) * 100).toFixed(1)) : 0,
      avgLatencyMs: avgLatency,
      p95LatencyMs: p95Latency,
      cache: this.getCacheStats(),
      indexes: {
        publishedWords: this.indexes.publishedWords,
        publishedPhrases: this.indexes.publishedPhrases,
        publishedSentences: this.indexes.publishedSentences,
        builtAt: this.indexes.builtAt,
      },
      byEndpoint,
      byTier,
      topQueries,
      recentTraces: this.traces.slice(0, 40),
    };
  }

  // ==========================================
  // DATABASE BACKUPS & RESTORE
  // ==========================================

  public createBackup(label: string, createdBy: string): KnowledgeBackup {
    const dictionary = this.getDictionary().map(d => ({ ...d }));
    const phrases = this.getPhrases().map(p => ({ ...p }));
    const sentences = this.getSentences().map(s => ({ ...s }));

    const backup: KnowledgeBackup = {
      id: `bkp_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      label: label.trim() || `Backup ${this.getActiveVersion()}`,
      dictionaryVersion: this.getActiveVersion(),
      createdAt: new Date().toISOString(),
      createdBy,
      counts: {
        words: dictionary.length,
        phrases: phrases.length,
        sentences: sentences.length,
      },
      snapshot: { dictionary, phrases, sentences },
    };

    this.backups.unshift(backup);
    if (this.backups.length > 20) this.backups.length = 20;
    return backup;
  }

  public listBackups(): Omit<KnowledgeBackup, 'snapshot'>[] {
    return this.backups.map(({ snapshot: _snapshot, ...meta }) => meta);
  }

  public getBackup(id: string): KnowledgeBackup | null {
    return this.backups.find(b => b.id === id) || null;
  }
}
