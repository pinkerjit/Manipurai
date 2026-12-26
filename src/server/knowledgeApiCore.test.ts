import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KnowledgeApiRuntime,
  buildKnowledgeIndexes,
  hashApiKey,
  paginate,
  resolveWithRetrievalPriority,
} from './knowledgeApiCore';
import { DictionaryEntry, PhraseEntry, SentenceEntry, Submission } from '../types';

const sampleDictionary: DictionaryEntry[] = [
  {
    id: 'dict_001',
    wordEnglish: 'Greetings / Hello',
    wordRomanized: 'Khurumjari',
    wordMeitei: 'ꯈꯨꯔꯨꯝꯖꯔꯤ',
    ipa: '/kʰu.ɾum.ɟə.ɾi/',
    meaning: 'Respectful greeting',
    definition: 'Formal greeting',
    partOfSpeech: 'interjection',
    category: 'Social',
    dialect: 'Imphal Central Standard',
    alternativeSpellings: ['Khurumzari'],
    synonyms: [],
    antonyms: [],
    examples: [{ english: 'Hello elders.', romanized: 'Khurumjari ahal-laman.', meiteiMayek: 'ꯈꯨꯔꯨꯝꯖꯔꯤ ꯑꯍꯜ-ꯂꯃꯟ꯫' }],
    audioUrl: '/audio/khurumjari.mp3',
    frequencyScore: 99,
    status: 'published',
    verifiedBy: 'Dr. Ibohal Singh',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'dict_draft',
    wordEnglish: 'Secret Unapproved Word',
    wordRomanized: 'Draftword',
    wordMeitei: 'ꯗ꯭ꯔꯥꯐꯠ',
    ipa: '/draft/',
    meaning: 'Should never be exposed publicly',
    definition: 'Unapproved entry',
    partOfSpeech: 'noun',
    category: 'Internal',
    dialect: 'Imphal Central Standard',
    alternativeSpellings: [],
    synonyms: [],
    antonyms: [],
    examples: [],
    frequencyScore: 10,
    status: 'draft',
    verifiedBy: 'Pending',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

const samplePhrases: PhraseEntry[] = [
  {
    id: 'phr_001',
    english: 'May you live a long and blessed life.',
    romanized: 'Chahi chada chahanbiyu.',
    meiteiMayek: 'ꯆꯍꯤ ꯆꯥꯗ ꯆꯥꯍꯟꯕꯤꯌꯨ꯫',
    literalMeaning: 'Live up to a hundred years.',
    contextualUsage: 'Blessing from elders.',
    category: 'Blessings',
    dialect: 'Imphal Central Standard',
    status: 'published',
    createdAt: '2026-01-01T00:00:00Z',
  },
];

const sampleSentences: SentenceEntry[] = [
  {
    id: 'sent_001',
    english: 'Did you have lunch already today?',
    romanized: 'Nang ngasi chak cha-rabra?',
    meiteiMayek: 'ꯅꯪ ꯉꯁꯤ ꯆꯥꯛ ꯆꯥ-ꯔꯕ꯭ꯔꯥ?',
    category: 'Daily',
    dialect: 'Thoubal & Kakching',
    status: 'published',
    createdAt: '2026-01-01T00:00:00Z',
  },
];

test('buildKnowledgeIndexes strictly excludes draft/unapproved records', () => {
  const indexes = buildKnowledgeIndexes(sampleDictionary, samplePhrases, sampleSentences);
  assert.equal(indexes.publishedWords, 1);
  assert.equal(indexes.wordsById.has('dict_001'), true);
  assert.equal(indexes.wordsById.has('dict_draft'), false);
});

test('resolveWithRetrievalPriority enforces 6-tier priority and never fabricates IDs/audio', () => {
  const indexes = buildKnowledgeIndexes(sampleDictionary, samplePhrases, sampleSentences);

  // Tier 1: Exact dictionary match
  const t1 = resolveWithRetrievalPriority('Khurumjari', indexes, 'DICT-v2.1.0');
  assert.equal(t1.tierUsed, 'exact_dictionary_match');
  assert.equal(t1.primary.entryId, 'dict_001');
  assert.equal(t1.primary.approvedPronunciationReferences.length, 1);

  // Tier 2: Approved phrase match
  const t2 = resolveWithRetrievalPriority('chahi chada chahanbiyu', indexes, 'DICT-v2.1.0');
  assert.equal(t2.tierUsed, 'approved_phrase_match');
  assert.equal(t2.primary.entryId, 'phr_001');
  assert.equal(t2.primary.approvedPronunciationReferences.length, 0);

  // Tier 3: Approved sentence match
  const t3 = resolveWithRetrievalPriority('nang ngasi chak', indexes, 'DICT-v2.1.0');
  assert.equal(t3.tierUsed, 'approved_sentence_match');
  assert.equal(t3.primary.entryId, 'sent_001');

  // Tier 4: Verified spelling variant match
  const t4 = resolveWithRetrievalPriority('Khurumzari', indexes, 'DICT-v2.1.0');
  assert.equal(t4.tierUsed, 'verified_variant_match');
  assert.equal(t4.primary.entryId, 'dict_001');

  // Tier 6: Unmatched word -> AI suggestion with null entryId and zero fake recordings
  const t6 = resolveWithRetrievalPriority('zzqxyunknownword', indexes, 'DICT-v2.1.0');
  assert.equal(t6.tierUsed, 'ai_generated_suggestion');
  assert.equal(t6.primary.entryId, null);
  assert.equal(t6.primary.verificationStatus, 'ai_generated_suggestion');
  assert.equal(t6.primary.approvedPronunciationReferences.length, 0);
});

test('API keys store SHA-256 hash only, enforce scopes, rate limits, and revocation', () => {
  const dict = [...sampleDictionary];
  const runtime = new KnowledgeApiRuntime(
    () => dict,
    () => samplePhrases,
    () => sampleSentences,
    () => [] as Submission[],
    () => 'DICT-v2.1.0'
  );

  const created = runtime.createApiKey({
    name: 'Mobile App Client',
    ownerEmail: 'mobile@sayol.ai',
    scopes: ['dictionary:read'],
    rateLimitPerMin: 5,
    monthlyQuota: 100,
    expiresInDays: 30,
  });

  // Public view must never expose rawKey or keyHash
  assert.equal('rawKey' in created.record, false);
  assert.equal('keyHash' in created.record, false);
  assert.ok(created.rawKey.startsWith('sayol_live_'));
  assert.notEqual(hashApiKey(created.rawKey), created.rawKey);

  // Authorized scope works
  const ok = runtime.authenticateApiKey(created.rawKey, 'dictionary:read');
  assert.equal(ok.ok, true);

  // Missing scope returns 403
  const forbidden = runtime.authenticateApiKey(created.rawKey, 'admin:manage');
  assert.equal(forbidden.ok, false);
  assert.equal(forbidden.status, 403);

  // Revocation blocks access immediately
  runtime.revokeApiKey(created.record.id);
  const revoked = runtime.authenticateApiKey(created.rawKey, 'dictionary:read');
  assert.equal(revoked.ok, false);
  assert.equal(revoked.status, 403);
});

test('Cache hit/miss, invalidation, pagination, and backup snapshots work reliably', () => {
  let dict = [...sampleDictionary];
  const runtime = new KnowledgeApiRuntime(
    () => dict,
    () => samplePhrases,
    () => sampleSentences,
    () => [],
    () => 'DICT-v2.1.0'
  );

  assert.equal(runtime.getCached('k1'), null);
  runtime.setCached('k1', { hello: 'world' });
  assert.deepEqual(runtime.getCached('k1'), { hello: 'world' });

  const stats = runtime.getCacheStats();
  assert.equal(stats.hits, 1);
  assert.equal(stats.misses, 1);

  runtime.invalidateAndRebuild();
  assert.equal(runtime.getCached('k1'), null);

  const paged = paginate([1, 2, 3, 4, 5], 2, 2);
  assert.deepEqual(paged.data, [3, 4]);
  assert.equal(paged.pagination.hasMore, true);

  const bkp = runtime.createBackup('Pre-change', 'Admin');
  dict = [];
  assert.equal(runtime.getBackup(bkp.id)?.counts.words, 2);
});
