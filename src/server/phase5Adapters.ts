/**
 * SAYOL AI – Phase 5 Pure Logic & Modular AI Adapters
 * Honest detection, pronunciation comparison (no fake phoneme scoring),
 * dialect-preserving translation helpers, feedback consent separation,
 * and server-side Gemini Interactions API adapter (optional via GEMINI_API_KEY).
 */

import { GoogleGenAI } from '@google/genai';
import { detectScript, meiteiMayekToRoman, romanToMeiteiMayek } from '../utils/linguistics.ts';
import type { DictionaryEntry } from '../types/index.ts';

export type DetectedInputLang = 'english' | 'romanized' | 'meitei_mayek' | 'mixed';

export interface WordDiffItem {
  expected: string;
  heard: string;
  status: 'match' | 'substitution' | 'missing' | 'extra';
}

export interface PronunciationAnalysisResult {
  targetText: string;
  recognizedText: string;
  missingWords: string[];
  extraWords: string[];
  wordDifferences: WordDiffItem[];
  speechClarityLabel: 'clear' | 'review_suggested' | 'setup_required';
  durationSeconds: number;
  wordsPerMinute: number;
  confidenceSupported: boolean;
  confidenceScore: number | null;
  phonemeScoringSupported: boolean;
  analysisAdapter: string;
  feedbackSummary: string;
}

export interface LearningStatsSummary {
  totalXp: number;
  completedLessons: number;
  inProgressLessons: number;
  totalAttempts: number;
  correctAttempts: number;
  accuracyPercent: number;
  streakDays: number;
  badges: string[];
  certificateEligible: boolean;
}

const VALID_FEEDBACK_MODULES = ['chat', 'translation', 'dictionary', 'voice', 'learning'] as const;
const VALID_FEEDBACK_TYPES = [
  'incorrect_spelling',
  'incorrect_meaning',
  'incorrect_grammar',
  'incorrect_pronunciation',
  'wrong_dialect',
  'missing_word',
  'better_translation',
] as const;

export function detectInputLanguage(text: string): DetectedInputLang {
  const clean = text.trim();
  if (!clean) return 'english';

  const hasMayek = /[\uABC0-\uABFF]/.test(clean);
  const hasLatin = /[A-Za-z]/.test(clean);

  if (hasMayek && hasLatin) return 'mixed';
  if (hasMayek) return 'meitei_mayek';

  const manipuriHints = [
    'khurumjari', 'thagatchari', 'eikhoi', 'nang', 'ei', 'yamna', 'fajei', 'leijei',
    'manipur', 'imphal', 'loktak', 'nungai', 'chak', 'ishing', 'yum', 'eigi', 'nangi',
    'chaba', 'thokpa', 'chatpa', 'khangde', 'kari', 'kadai', 'houjik', 'nong',
  ];
  const tokens = clean.toLowerCase().replace(/[^a-z\s]/g, '').split(/\s+/).filter(Boolean);
  const hitCount = tokens.filter(t => manipuriHints.includes(t)).length;

  if (hitCount > 0 && hitCount === tokens.length) return 'romanized';
  if (hitCount > 0 && tokens.length > hitCount) return 'mixed';

  const base = detectScript(clean);
  if (base === 'meitei_mayek') return 'meitei_mayek';
  if (base === 'romanized') return 'romanized';
  return 'english';
}

export function normalizeCompareToken(w: string): string {
  return w.toLowerCase().replace(/[.,!?;:"'()[\]{}]/g, '').trim();
}

/**
 * Compares user transcript against expected target text.
 * Strictly avoids fabricating phoneme-level pronunciation scores or confidence values.
 */
export function analyzePronunciationTranscript(
  targetText: string,
  recognizedText: string,
  durationSeconds: number,
  options?: {
    adapterName?: string;
    sttConfigured?: boolean;
    providerConfidence?: number | null;
  }
): PronunciationAnalysisResult {
  const cleanDuration = Math.max(0.1, Number(durationSeconds) || 0.1);
  const expectedWords = targetText.split(/\s+/).map(normalizeCompareToken).filter(Boolean);
  const heardWords = recognizedText.split(/\s+/).map(normalizeCompareToken).filter(Boolean);

  if (!heardWords.length) {
    return {
      targetText,
      recognizedText: '',
      missingWords: expectedWords,
      extraWords: [],
      wordDifferences: expectedWords.map(w => ({ expected: w, heard: '', status: 'missing' })),
      speechClarityLabel: options?.sttConfigured ? 'review_suggested' : 'setup_required',
      durationSeconds: cleanDuration,
      wordsPerMinute: 0,
      confidenceSupported: false,
      confidenceScore: null,
      phonemeScoringSupported: false,
      analysisAdapter: options?.adapterName || 'setup_required',
      feedbackSummary: options?.sttConfigured
        ? 'No speech tokens were recognized. Try speaking closer to the microphone in a quiet space.'
        : 'Automated speech analysis adapter requires setup (STT_WORKER_URL). Your recording was captured safely, and you can compare it manually against the approved reference audio or enter your heard transcript for word-level comparison.',
    };
  }

  const wordDifferences: WordDiffItem[] = [];
  const missingWords: string[] = [];
  const extraWords: string[] = [];
  const maxLen = Math.max(expectedWords.length, heardWords.length);

  for (let i = 0; i < maxLen; i++) {
    const exp = expectedWords[i] || '';
    const hrd = heardWords[i] || '';
    if (exp && hrd) {
      if (exp === hrd) {
        wordDifferences.push({ expected: exp, heard: hrd, status: 'match' });
      } else {
        wordDifferences.push({ expected: exp, heard: hrd, status: 'substitution' });
      }
    } else if (exp && !hrd) {
      missingWords.push(exp);
      wordDifferences.push({ expected: exp, heard: '', status: 'missing' });
    } else if (!exp && hrd) {
      extraWords.push(hrd);
      wordDifferences.push({ expected: '', heard: hrd, status: 'extra' });
    }
  }

  const matches = wordDifferences.filter(d => d.status === 'match').length;
  const ratio = expectedWords.length > 0 ? matches / expectedWords.length : 0;
  const wpm = Math.round((heardWords.length / cleanDuration) * 60);

  const hasConfidence =
    typeof options?.providerConfidence === 'number' &&
    options.providerConfidence >= 0 &&
    options.providerConfidence <= 1;

  const speechClarityLabel: 'clear' | 'review_suggested' =
    ratio >= 0.8 && missingWords.length === 0 ? 'clear' : 'review_suggested';

  const summaryParts: string[] = [];
  summaryParts.push(`Matched ${matches} of ${expectedWords.length} target word(s).`);
  if (missingWords.length > 0) summaryParts.push(`Missing: ${missingWords.join(', ')}.`);
  if (extraWords.length > 0) summaryParts.push(`Extra heard: ${extraWords.join(', ')}.`);
  summaryParts.push(`Estimated pacing: ${wpm} words/min.`);
  summaryParts.push('Phoneme-level scoring is disabled because no forced-alignment model is connected.');

  return {
    targetText,
    recognizedText: recognizedText.trim(),
    missingWords,
    extraWords,
    wordDifferences,
    speechClarityLabel,
    durationSeconds: Number(cleanDuration.toFixed(2)),
    wordsPerMinute: wpm,
    confidenceSupported: hasConfidence,
    confidenceScore: hasConfidence ? Number(options!.providerConfidence!.toFixed(3)) : null,
    phonemeScoringSupported: false,
    analysisAdapter: options?.adapterName || 'transcript_word_comparison',
    feedbackSummary: summaryParts.join(' '),
  };
}

/**
 * Validates language feedback input while keeping training consent strictly separate.
 */
export function validateFeedbackSubmission(input: {
  sourceModule?: unknown;
  entityId?: unknown;
  originalText?: unknown;
  suggestedText?: unknown;
  feedbackType?: unknown;
  allowTrainingConsent?: unknown;
}): { valid: boolean; errors: string[]; allowTrainingConsent: boolean } {
  const errors: string[] = [];
  const mod = String(input.sourceModule || '').trim();
  const type = String(input.feedbackType || '').trim();
  const original = String(input.originalText || '').trim();

  if (!VALID_FEEDBACK_MODULES.includes(mod as (typeof VALID_FEEDBACK_MODULES)[number])) {
    errors.push(`Invalid sourceModule. Allowed: ${VALID_FEEDBACK_MODULES.join(', ')}.`);
  }
  if (!VALID_FEEDBACK_TYPES.includes(type as (typeof VALID_FEEDBACK_TYPES)[number])) {
    errors.push(`Invalid feedbackType. Allowed: ${VALID_FEEDBACK_TYPES.join(', ')}.`);
  }
  if (!original) {
    errors.push('Original text is required for feedback review.');
  }
  if (String(input.entityId || '').trim().length === 0) {
    errors.push('Target entityId is required.');
  }

  return {
    valid: errors.length === 0,
    errors,
    // Strictly opt-in; never assume feedback grants AI training permission
    allowTrainingConsent: input.allowTrainingConsent === true,
  };
}

export function buildDialectSafeWordByWord(
  text: string,
  dictionary: DictionaryEntry[]
): {
  tokens: {
    source: string;
    romanized: string;
    meiteiMayek: string;
    english: string;
    entryCode?: string;
    verified: boolean;
  }[];
  preservedVariants: string[];
  dictionaryRefCodes: string[];
} {
  const approved = dictionary.filter(d => d.status === 'published');
  const rawTokens = text.trim().split(/\s+/).filter(Boolean);
  const tokens: {
    source: string;
    romanized: string;
    meiteiMayek: string;
    english: string;
    entryCode?: string;
    verified: boolean;
  }[] = [];
  const preservedVariants = new Set<string>();
  const refCodes = new Set<string>();

  for (const raw of rawTokens) {
    const clean = raw.replace(/[.,!?;:"'()[\]{}]/g, '').toLowerCase();
    if (!clean) continue;

    const match = approved.find(
      d =>
        d.wordEnglish.toLowerCase() === clean ||
        d.wordRomanized.toLowerCase() === clean ||
        d.wordMeitei === raw.replace(/[.,!?;:"'()[\]{}]/g, '') ||
        (d.alternativeSpellings || []).some(a => a.toLowerCase() === clean)
    );

    if (match) {
      refCodes.add(match.id);
      if ((match.alternativeSpellings || []).some(a => a.toLowerCase() === clean)) {
        preservedVariants.add(`${raw} (variant of ${match.wordRomanized})`);
      }
      tokens.push({
        source: raw,
        romanized: match.wordRomanized,
        meiteiMayek: match.wordMeitei,
        english: match.wordEnglish,
        entryCode: match.id,
        verified: true,
      });
    } else {
      const mayek = /[\uABC0-\uABFF]/.test(raw) ? raw : romanToMeiteiMayek(raw);
      const roman = /[\uABC0-\uABFF]/.test(raw) ? meiteiMayekToRoman(raw) : raw;
      tokens.push({
        source: raw,
        romanized: roman,
        meiteiMayek: mayek,
        english: '',
        verified: false,
      });
    }
  }

  return {
    tokens,
    preservedVariants: Array.from(preservedVariants),
    dictionaryRefCodes: Array.from(refCodes),
  };
}

export function computeLearningStats(
  progressRows: { status: string; xpEarned: number; updatedAt?: Date | string }[],
  quizRows: { isCorrect: boolean }[]
): LearningStatsSummary {
  const completedLessons = progressRows.filter(p => p.status === 'completed').length;
  const inProgressLessons = progressRows.filter(p => p.status === 'in_progress').length;
  const totalXp = progressRows.reduce((sum, p) => sum + (p.xpEarned || 0), 0);
  const totalAttempts = quizRows.length;
  const correctAttempts = quizRows.filter(q => q.isCorrect).length;
  const accuracyPercent = totalAttempts > 0 ? Math.round((correctAttempts / totalAttempts) * 100) : 0;

  const daySet = new Set<string>();
  for (const row of progressRows) {
    if (row.updatedAt) {
      daySet.add(new Date(row.updatedAt).toISOString().slice(0, 10));
    }
  }
  const streakDays = Math.max(completedLessons > 0 ? 1 : 0, daySet.size);

  const badges: string[] = [];
  if (completedLessons >= 1) badges.push('First Lesson Complete');
  if (completedLessons >= 3) badges.push('Meitei Script Explorer');
  if (totalXp >= 100) badges.push('100 XP Scholar');
  if (accuracyPercent >= 80 && totalAttempts >= 3) badges.push('High Accuracy Streak');

  return {
    totalXp,
    completedLessons,
    inProgressLessons,
    totalAttempts,
    correctAttempts,
    accuracyPercent,
    streakDays,
    badges,
    certificateEligible: completedLessons >= 3,
  };
}

export function getPhase5AdapterStatus() {
  const geminiKeyConfigured = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
  const sttWorkerConfigured = Boolean(process.env.STT_WORKER_URL);
  const ttsWorkerConfigured = Boolean(process.env.TTS_WORKER_URL);
  return {
    aiChat: {
      configured: geminiKeyConfigured,
      adapter: geminiKeyConfigured ? 'gemini-helium' : 'sayol_knowledge_engine',
      status: geminiKeyConfigured ? 'active' : 'knowledge_engine_only',
      label: geminiKeyConfigured
        ? 'Gemini + Verified Dictionary Grounding'
        : 'Verified Dictionary Knowledge Engine (Set GEMINI_API_KEY for open-ended AI)',
    },
    stt: {
      configured: sttWorkerConfigured,
      status: sttWorkerConfigured ? 'active' : 'setup_required',
      label: sttWorkerConfigured
        ? 'External Manipuri STT Worker Connected'
        : 'Setup required (STT_WORKER_URL not configured)',
    },
    tts: {
      configured: ttsWorkerConfigured,
      status: ttsWorkerConfigured ? 'active' : 'browser_preview_only',
      label: ttsWorkerConfigured
        ? 'Neural Manipuri TTS Worker Connected'
        : 'Local Formant Preview Only (No neural cloning)',
    },
    pronunciationAligner: {
      configured: false,
      phonemeScoringSupported: false,
      status: 'word_comparison_only',
      label: 'Word-level comparison only (forced aligner not configured)',
    },
  };
}

let _geminiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!_geminiClient) {
    _geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return _geminiClient;
}

/**
 * Optional server-side Gemini Interactions API call grounded in approved dictionary entries.
 * Never exposes API key to the browser; returns null if GEMINI_API_KEY is not configured.
 */
export async function generateGroundedGeminiReply(params: {
  prompt: string;
  systemInstruction: string;
  priorMessages?: { role: 'user' | 'assistant'; content: string }[];
}): Promise<{ text: string; model: string } | null> {
  const ai = getGeminiClient();
  if (!ai) return null;

  const historyContext = (params.priorMessages || [])
    .slice(-6)
    .map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n');

  const combinedInput = historyContext
    ? `Recent conversation:\n${historyContext}\n\nLatest user message:\n${params.prompt}`
    : params.prompt;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: combinedInput,
    system_instruction: params.systemInstruction,
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) return null;
  return { text, model: 'gemini-helium' };
}
