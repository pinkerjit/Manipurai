/**
 * SAYOL AI – Centralized Manipuri Language Knowledge Engine
 * 10-step grounding retrieval, verified source classification,
 * spell/grammar validation, and dictionary version governance.
 */

import { DictionaryEntry, SentenceEntry, PhraseEntry, ScriptType } from '../types';
import { calculateSimilarity, detectScript, generateIPA, meiteiMayekToRoman, romanToMeiteiMayek } from './linguistics';

export type ResponseSourceClassification =
  | 'verified_dictionary'
  | 'partially_supported'
  | 'ai_generated_suggestion'
  | 'unverified';

export interface GroundingCitation {
  id: string;
  wordEnglish: string;
  wordRomanized: string;
  wordMeitei: string;
  partOfSpeech: string;
  meaning: string;
  dialect: string;
  audioUrl?: string;
  ipa: string;
  matchType: 'exact' | 'lemma' | 'semantic' | 'phonetic';
}

export interface GroundingContext {
  query: string;
  normalizedQuery: string;
  detectedLanguage: ScriptType;
  matchedEntries: GroundingCitation[];
  relevantSentences: SentenceEntry[];
  relevantPhrases: PhraseEntry[];
  sourceClassification: ResponseSourceClassification;
  confidenceScore: number;
  coverageRatio: number; // 0 to 1
  retrievalLatencyMs: number;
  dictionaryVersion: string;
}

export interface SpellCheckResult {
  token: string;
  isRecognized: boolean;
  suggestions: {
    romanized: string;
    meiteiMayek: string;
    english: string;
    similarity: number;
  }[];
}

export interface DictionaryVersionRecord {
  version: string;
  timestamp: string;
  publishedCount: number;
  changeSummary: string;
  snapshotHash: string;
  active: boolean;
}

// In-Memory Dictionary Version Registry with rollback history
export const DICTIONARY_VERSIONS: DictionaryVersionRecord[] = [
  {
    version: 'DICT-v2.1.0',
    timestamp: '2026-02-14T10:00:00Z',
    publishedCount: 1420,
    changeSummary: 'Integrated Bishnupur wetland agricultural lexicon and standard Cheitap fixes.',
    snapshotHash: 'sha256_e49b8a3f',
    active: true,
  },
  {
    version: 'DICT-v2.0.4',
    timestamp: '2026-02-01T08:30:00Z',
    publishedCount: 1380,
    changeSummary: 'Added 65 verified greeting idioms and high-frequency conversation tokens.',
    snapshotHash: 'sha256_9c2d1b81',
    active: false,
  },
];

/**
 * Step 2: Normalize text without losing meaningful tones or diacritics
 */
export function normalizeManipuriText(input: string): string {
  if (!input) return '';
  return input
    .trim()
    .replace(/\s+/g, ' ')
    // Normalize punctuation without wiping Cheikhei (꯫) or Ceikhan (꯬)
    .replace(/[?!]/g, '꯫');
}

/**
 * Step 3: Extract candidate tokens, words and 2-3 n-grams
 */
export function extractCandidateNgrams(text: string): string[] {
  const clean = text.toLowerCase().replace(/[.,/#!$%^&*;:{}=\-_`~()꯫꯬]/g, ' ');
  const tokens = clean.split(/\s+/).filter(Boolean);
  const candidates: string[] = [...tokens];

  // Add bigrams
  for (let i = 0; i < tokens.length - 1; i++) {
    candidates.push(`${tokens[i]} ${tokens[i + 1]}`);
  }
  // Add trigrams
  for (let i = 0; i < tokens.length - 2; i++) {
    candidates.push(`${tokens[i]} ${tokens[i + 1]} ${tokens[i + 2]}`);
  }

  return candidates;
}

/**
 * Step 4 & 5 & 6: 10-step Knowledge Retrieval Pipeline
 */
export function retrieveGroundingContext(
  query: string,
  dictionary: DictionaryEntry[],
  sentences: SentenceEntry[] = [],
  phrases: PhraseEntry[] = [],
  activeVersion = 'DICT-v2.1.0'
): GroundingContext {
  const startTime = Date.now();
  const normalized = normalizeManipuriText(query);
  const detectedLanguage = detectScript(query);
  const queryLower = normalized.toLowerCase();
  const ngrams = extractCandidateNgrams(normalized);

  const publishedWords = dictionary.filter(d => d.status === 'published');
  const matchedCitations: GroundingCitation[] = [];
  const matchedWordIds = new Set<string>();

  // 1. Direct and Substring Scan against published dictionary
  for (const entry of publishedWords) {
    const romLower = entry.wordRomanized.toLowerCase();
    const engLower = entry.wordEnglish.toLowerCase();
    const mei = entry.wordMeitei;

    let matchType: GroundingCitation['matchType'] | null = null;

    if (
      romLower === queryLower ||
      mei === normalized ||
      engLower === queryLower
    ) {
      matchType = 'exact';
    } else if (
      ngrams.includes(romLower) ||
      ngrams.includes(mei) ||
      ngrams.includes(engLower)
    ) {
      matchType = 'lemma';
    } else if (
      queryLower.includes(romLower) ||
      normalized.includes(mei) ||
      romLower.includes(queryLower)
    ) {
      matchType = 'semantic';
    } else {
      // Phonetic/Levenshtein similarity check for near-miss spellings
      for (const tok of ngrams) {
        if (tok.length >= 4 && calculateSimilarity(tok, romLower) >= 0.85) {
          matchType = 'phonetic';
          break;
        }
      }
    }

    if (matchType && !matchedWordIds.has(entry.id)) {
      matchedWordIds.add(entry.id);
      matchedCitations.push({
        id: entry.id,
        wordEnglish: entry.wordEnglish,
        wordRomanized: entry.wordRomanized,
        wordMeitei: entry.wordMeitei,
        partOfSpeech: entry.partOfSpeech,
        meaning: entry.meaning,
        dialect: entry.dialect,
        audioUrl: entry.audioUrl,
        ipa: entry.ipa || generateIPA(entry.wordRomanized),
        matchType,
      });
    }
  }

  // 2. Retrieve sentence & phrase examples
  const relevantSentences = sentences
    .filter(s => s.status === 'published')
    .filter(s =>
      matchedCitations.some(
        c =>
          s.romanized.toLowerCase().includes(c.wordRomanized.toLowerCase()) ||
          s.meiteiMayek.includes(c.wordMeitei) ||
          s.english.toLowerCase().includes(c.wordEnglish.toLowerCase())
      ) ||
      s.english.toLowerCase().includes(queryLower) ||
      s.romanized.toLowerCase().includes(queryLower)
    )
    .slice(0, 3);

  const relevantPhrases = phrases
    .filter(p => p.status === 'published')
    .filter(p =>
      matchedCitations.some(
        c =>
          p.romanized.toLowerCase().includes(c.wordRomanized.toLowerCase()) ||
          p.meiteiMayek.includes(c.wordMeitei)
      ) ||
      p.english.toLowerCase().includes(queryLower) ||
      p.romanized.toLowerCase().includes(queryLower)
    )
    .slice(0, 3);

  // 3. Compute Coverage & Source Classification (ignoring English question stop-words)
  const stopWords = new Set([
    'what', 'does', 'mean', 'meaning', 'is', 'are', 'the', 'in', 'of', 'a', 'an',
    'how', 'do', 'i', 'say', 'to', 'for', 'tell', 'me', 'about', 'explain', 'please',
    'manipuri', 'meitei', 'mayek', 'word', 'phrase', 'cultural', 'can', 'you',
  ]);
  const tokens = normalized.split(/\s+/).filter(Boolean);
  const contentTokens = tokens.filter(t => !stopWords.has(t.toLowerCase()));
  const evaluationTokens = contentTokens.length > 0 ? contentTokens : tokens;

  let coveredCount = 0;
  for (const t of evaluationTokens) {
    const tLower = t.toLowerCase();
    const covered = matchedCitations.some(
      c =>
        c.wordRomanized.toLowerCase().includes(tLower) ||
        c.wordMeitei.includes(t) ||
        c.wordEnglish.toLowerCase().includes(tLower)
    );
    if (covered) coveredCount++;
  }

  const coverageRatio = evaluationTokens.length ? coveredCount / evaluationTokens.length : 0;

  let sourceClassification: ResponseSourceClassification = 'unverified';
  let confidenceScore = 0.5;

  if (matchedCitations.some(c => c.matchType === 'exact') && coverageRatio >= 0.8) {
    sourceClassification = 'verified_dictionary';
    confidenceScore = 0.98;
  } else if (matchedCitations.length > 0 && coverageRatio > 0.3) {
    sourceClassification = 'partially_supported';
    confidenceScore = 0.86;
  } else if (matchedCitations.length > 0) {
    sourceClassification = 'ai_generated_suggestion';
    confidenceScore = 0.72;
  } else {
    sourceClassification = 'unverified';
    confidenceScore = 0.45;
  }

  const latency = Date.now() - startTime;

  return {
    query,
    normalizedQuery: normalized,
    detectedLanguage,
    matchedEntries: matchedCitations,
    relevantSentences,
    relevantPhrases,
    sourceClassification,
    confidenceScore,
    coverageRatio: Number(coverageRatio.toFixed(2)),
    retrievalLatencyMs: Math.max(1, latency),
    dictionaryVersion: activeVersion,
  };
}

/**
 * Step 9: Spell Checking & Vocabulary Normalization against verified lexicon
 */
export function checkManipuriSpellings(
  text: string,
  dictionary: DictionaryEntry[]
): SpellCheckResult[] {
  const published = dictionary.filter(d => d.status === 'published');
  const tokens = text.trim().split(/\s+/).filter(Boolean);

  return tokens.map(rawToken => {
    const clean = rawToken.replace(/[.,!?:;꯫꯬]/g, '');
    const cleanLower = clean.toLowerCase();

    // Direct match
    const directMatch = published.find(
      d =>
        d.wordRomanized.toLowerCase() === cleanLower ||
        d.wordMeitei === clean ||
        d.alternativeSpellings.some(a => a.toLowerCase() === cleanLower)
    );

    if (directMatch) {
      return {
        token: rawToken,
        isRecognized: true,
        suggestions: [],
      };
    }

    // Find closest phonetic / similarity suggestions
    const candidateSuggestions = published
      .map(entry => ({
        romanized: entry.wordRomanized,
        meiteiMayek: entry.wordMeitei,
        english: entry.wordEnglish,
        similarity: Math.max(
          calculateSimilarity(cleanLower, entry.wordRomanized.toLowerCase()),
          calculateSimilarity(clean, entry.wordMeitei)
        ),
      }))
      .filter(item => item.similarity >= 0.65)
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, 3);

    return {
      token: rawToken,
      isRecognized: false,
      suggestions: candidateSuggestions,
    };
  });
}

/**
 * Generate authoritative AI Chatbot response strictly grounded in verified dictionary
 */
export function generateKnowledgeGroundedChatResponse(
  userQuery: string,
  context: GroundingContext
): {
  replyText: string;
  citations: GroundingCitation[];
  classification: ResponseSourceClassification;
  confidence: number;
} {
  const { matchedEntries, relevantSentences, relevantPhrases, sourceClassification, confidenceScore } = context;

  if (matchedEntries.length === 0) {
    return {
      replyText: `I searched the verified SAYOL AI Manipuri Knowledge Engine for "${userQuery}", but could not find a published dictionary entry yet. You can submit this term to our contributor queue for expert review and acoustic recording!`,
      citations: [],
      classification: 'unverified',
      confidence: 0.35,
    };
  }

  const primary = matchedEntries[0];
  let reply = `According to the verified SAYOL AI dictionary (${context.dictionaryVersion}), **${primary.wordMeitei}** (*${primary.wordRomanized}*, IPA: \`${primary.ipa}\`) is a **${primary.partOfSpeech}** meaning: **${primary.wordEnglish}**.\n\n`;
  reply += `> *Definition:* ${primary.meaning}\n`;
  reply += `> *Dialect Standard:* ${primary.dialect}\n\n`;

  if (relevantSentences.length > 0) {
    reply += `**Verified Sentence Example:**\n`;
    reply += `• **Meitei Mayek:** ${relevantSentences[0].meiteiMayek}\n`;
    reply += `• **Romanized:** *${relevantSentences[0].romanized}*\n`;
    reply += `• **English:** "${relevantSentences[0].english}"\n\n`;
  }

  if (relevantPhrases.length > 0) {
    reply += `**Related Cultural Idiom / Expression:**\n`;
    reply += `• ${relevantPhrases[0].meiteiMayek} (*${relevantPhrases[0].romanized}*) — "${relevantPhrases[0].english}"\n\n`;
  }

  if (matchedEntries.length > 1) {
    const related = matchedEntries.slice(1, 4).map(e => `**${e.wordMeitei}** (*${e.wordRomanized}* - ${e.wordEnglish})`).join(', ');
    reply += `**Related Verified Terms in this Context:** ${related}.`;
  }

  return {
    replyText: reply.trim(),
    citations: matchedEntries,
    classification: sourceClassification,
    confidence: confidenceScore,
  };
}
