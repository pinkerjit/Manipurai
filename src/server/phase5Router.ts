/**
 * SAYOL AI – Phase 5 Express Router (`/api/phase5/*`)
 * Connects the unified dictionary knowledge engine, optional server-side Gemini adapter,
 * voice interaction pipeline, dialect-preserving translation, pronunciation word comparison,
 * learning LMS, saved vocabulary, community feedback moderation, and profile/privacy settings.
 */

import express, { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  users,
  userPreferences,
  notificationPreferences,
  conversations,
  conversationMessages,
  aiResponseReferences,
  translationHistory,
  savedTranslations,
  vocabularyCollections,
  vocabularyItems,
  learningCourses,
  learningLessons,
  learningExercises,
  quizAttempts,
  learningProgress,
  pronunciationAttempts,
  languageFeedback,
  feedbackReviews,
  dictionaryEntries,
} from '../db/schema.ts';
import {
  ensurePhase5Seeded,
  getDashboardSnapshot,
  listUserConversations,
  getConversationWithMessages,
  listLearningCatalog,
  getLessonDetail,
  getOrCreateProfileData,
  getAdminPhase5Overview,
  getUnifiedHistory,
} from '../db/phase5Queries.ts';
import { getOrCreateDbUser, getUserPrimaryRole, logUsage, writeAuditLog } from '../db/studioQueries.ts';
import { optionalAuth, type AuthRequest, type StudioRole } from '../middleware/auth.ts';
import {
  analyzePronunciationTranscript,
  buildDialectSafeWordByWord,
  detectInputLanguage,
  generateGroundedGeminiReply,
  getPhase5AdapterStatus,
  validateFeedbackSubmission,
} from './phase5Adapters.ts';
import { generateKnowledgeGroundedChatResponse, retrieveGroundingContext } from '../utils/knowledgeEngine.ts';
import { meiteiMayekToRoman, romanToMeiteiMayek, generateIPA } from '../utils/linguistics.ts';
import { buildKnowledgeIndexes, resolveWithRetrievalPriority, KnowledgeApiRuntime } from './knowledgeApiCore.ts';
import type { DictionaryEntry, PhraseEntry, SentenceEntry } from '../types/index.ts';

const ROLE_WEIGHT: Record<StudioRole, number> = {
  contributor: 1,
  reviewer: 2,
  dataset_manager: 3,
  ml_engineer: 4,
  administrator: 5,
  super_administrator: 6,
};

export interface Phase5RouterDeps {
  knowledgeRuntime: KnowledgeApiRuntime;
  getDictionary: () => DictionaryEntry[];
  getPhrases: () => PhraseEntry[];
  getSentences: () => SentenceEntry[];
  getActiveVersion: () => string;
}

export function createPhase5Router(deps: Phase5RouterDeps): express.Router {
  const router = express.Router();

  router.use(optionalAuth);

  // Lazy idempotent curriculum seed on first Phase 5 request
  router.use(async (_req: Request, _res: Response, next: NextFunction) => {
    try {
      await ensurePhase5Seeded();
    } catch {
      // Handled inside routes
    }
    next();
  });

  // Rate limiting per IP + route
  const rateBuckets = new Map<string, { count: number; resetAt: number }>();
  const rateLimit = (maxPerMin: number) => (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'local'}:${req.path}`;
    const now = Date.now();
    let b = rateBuckets.get(key);
    if (!b || now > b.resetAt) {
      b = { count: 0, resetAt: now + 60_000 };
      rateBuckets.set(key, b);
    }
    b.count += 1;
    if (b.count > maxPerMin) {
      return res.status(429).json({ error: 'Rate limit exceeded. Please wait a moment and retry.' });
    }
    next();
  };

  async function resolveActor(req: AuthRequest): Promise<{ userId: number | null; sessionKey: string; email: string | null }> {
    const headerSession = String(req.headers['x-sayol-session'] || '').trim().slice(0, 64);
    const sessionKey = /^[a-zA-Z0-9_-]{8,64}$/.test(headerSession) ? headerSession : 'default_guest_session';

    if (req.user && req.user.email) {
      try {
        const dbUser = await getOrCreateDbUser(req.user.uid, req.user.email, req.user.name);
        return { userId: dbUser.id, sessionKey, email: dbUser.email };
      } catch {
        return { userId: null, sessionKey, email: req.user.email };
      }
    }
    return { userId: null, sessionKey, email: null };
  }

  async function enforceRole(req: AuthRequest, res: Response, minRole: StudioRole): Promise<{ userId: number; email: string; role: StudioRole } | null> {
    if (!req.user || !req.user.email) {
      res.status(401).json({ error: `Authentication required. Sign in with Google and hold role "${minRole}" or higher.` });
      return null;
    }
    const dbUser = await getOrCreateDbUser(req.user.uid, req.user.email, req.user.name);
    const role = await getUserPrimaryRole(dbUser.id);
    if ((ROLE_WEIGHT[role] || 0) < (ROLE_WEIGHT[minRole] || 99)) {
      res.status(403).json({ error: `Insufficient permissions. Requires "${minRole}" role.` });
      return null;
    }
    return { userId: dbUser.id, email: dbUser.email, role };
  }

  async function runGroundedAiResponse(
    userText: string,
    priorMessages: { role: 'user' | 'assistant'; content: string }[]
  ) {
    const allDict = deps.getDictionary();
    const allPhrases = deps.getPhrases();
    const allSentences = deps.getSentences();
    const approvedDict = allDict.filter(d => d.status === 'published');
    const approvedSentences = allSentences.filter(s => s.status === 'published');
    const approvedPhrases = allPhrases.filter(p => p.status === 'published');
    const detectedLanguage = detectInputLanguage(userText);

    const indexes = buildKnowledgeIndexes(allDict, allPhrases, allSentences);
    const knowledgeResult = resolveWithRetrievalPriority(
      userText,
      indexes,
      deps.getActiveVersion()
    );

    const context = retrieveGroundingContext(
      userText,
      approvedDict,
      approvedSentences,
      approvedPhrases,
      deps.getActiveVersion()
    );
    const grounding = generateKnowledgeGroundedChatResponse(userText, context);

    const refs = grounding.citations.map(m => ({
      entryCode: m.id,
      referenceType: m.matchType === 'exact' ? 'exact_match' : 'phrase',
      wordEnglish: m.wordEnglish,
      wordRomanized: m.wordRomanized,
      wordMeitei: m.wordMeitei,
      ipa: m.ipa,
      verificationStatus: 'verified_dictionary',
    }));

    const refSummary =
      refs.length > 0
        ? refs.map(r => `- [${r.entryCode}] ${r.wordRomanized} (${r.wordMeitei}) = "${r.wordEnglish}" IPA: ${r.ipa}`).join('\n')
        : 'No exact approved dictionary match found for this query.';

    let content = grounding.replyText;
    let modelAdapter = 'sayol_knowledge_engine';
    let sourceClassification: 'verified_dictionary' | 'partially_supported' | 'ai_generated_suggestion' =
      grounding.classification === 'unverified'
        ? 'ai_generated_suggestion'
        : grounding.classification;

    // Attempt optional server-side Gemini Interactions API when GEMINI_API_KEY is configured
    try {
      const geminiOut = await generateGroundedGeminiReply({
        prompt: userText,
        priorMessages,
        systemInstruction: [
          'You are SAYOL AI, a calm, accurate Manipuri (Meiteilon) language tutor and assistant.',
          'Always keep Romanized Manipuri and Meitei Mayek distinct and accurate.',
          'Use these APPROVED dictionary entries strictly as your factual anchor; never invent dictionary IDs or claim unverified words are verified:',
          refSummary,
          'If a word or phrase is not in the approved list above, clearly mark it as an AI suggestion.',
          'Respond concisely, warmly, and clearly with helpful grammar/pronunciation notes when relevant.',
        ].join('\n\n'),
      });
      if (geminiOut) {
        content = geminiOut.text;
        modelAdapter = geminiOut.model;
        if (refs.length === 0) {
          sourceClassification = 'ai_generated_suggestion';
        }
      }
    } catch (err) {
      console.warn('[Phase5:GeminiFallback]', err instanceof Error ? err.message : 'upstream_error');
      // Keep verified dictionary engine response honestly labeled
    }

    return {
      content,
      detectedLanguage,
      sourceClassification,
      modelAdapter,
      references: refs,
      retrievalTier: knowledgeResult.tierUsed,
      dictionaryVersion: deps.getActiveVersion(),
    };
  }

  // ------------------------------------------------------------------
  // 1. DASHBOARD OVERVIEW
  // ------------------------------------------------------------------
  router.get('/dashboard', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await resolveActor(req);
      const snapshot = await getDashboardSnapshot(actor.userId, actor.sessionKey);
      res.json({
        ...snapshot,
        adapters: getPhase5AdapterStatus(),
        dictionaryVersion: deps.getActiveVersion(),
        authenticated: Boolean(actor.userId),
      });
    } catch {
      res.status(500).json({ error: 'Failed to load dashboard snapshot.' });
    }
  });

  // ------------------------------------------------------------------
  // 2. AI CONVERSATIONS & CHAT
  // ------------------------------------------------------------------
  router.get('/conversations', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await resolveActor(req);
      const items = await listUserConversations(actor.userId, actor.sessionKey);
      res.json({ conversations: items });
    } catch {
      res.status(500).json({ error: 'Failed to load conversations.' });
    }
  });

  router.post('/conversations', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await resolveActor(req);
      const title = String(req.body?.title || 'New Manipuri Chat').trim().slice(0, 120);
      const channel = req.body?.channel === 'voice' ? 'voice' : 'chat';
      const [created] = await db
        .insert(conversations)
        .values({
          conversationCode: `CONV-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex')}`,
          userId: actor.userId,
          sessionKey: actor.sessionKey,
          title,
          channel,
          primaryScript: 'mixed',
        })
        .returning();
      res.status(201).json({ conversation: created });
    } catch {
      res.status(500).json({ error: 'Failed to create conversation.' });
    }
  });

  router.get('/conversations/:id', async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid conversation ID.' });
      const actor = await resolveActor(req);
      const data = await getConversationWithMessages(id, actor.userId, actor.sessionKey);
      if (!data) return res.status(404).json({ error: 'Conversation not found.' });
      res.json(data);
    } catch {
      res.status(500).json({ error: 'Failed to load conversation.' });
    }
  });

  router.delete('/conversations/:id', async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid conversation ID.' });
      const actor = await resolveActor(req);
      const scope = actor.userId ? eq(conversations.userId, actor.userId) : eq(conversations.sessionKey, actor.sessionKey);
      await db
        .update(conversations)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(conversations.id, id), scope));
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: 'Failed to delete conversation.' });
    }
  });

  router.post('/conversations/:id/messages', rateLimit(30), async (req: AuthRequest, res: Response) => {
    const startMs = Date.now();
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid conversation ID.' });
      const text = String(req.body?.content || '').trim();
      if (!text || text.length > 3000) return res.status(400).json({ error: 'Message content must be 1–3000 characters.' });

      const actor = await resolveActor(req);
      const existing = await getConversationWithMessages(id, actor.userId, actor.sessionKey);
      if (!existing) return res.status(404).json({ error: 'Conversation not found.' });

      const detectedUserLang = detectInputLanguage(text);
      const [userMsg] = await db
        .insert(conversationMessages)
        .values({
          conversationId: id,
          role: 'user',
          content: text,
          detectedLanguage: detectedUserLang,
          sourceClassification: 'verified_dictionary',
          modelAdapter: 'user_input',
        })
        .returning();

      const prior = existing.messages.map(m => ({
        role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
        content: m.content,
      }));
      const aiReply = await runGroundedAiResponse(text, prior);
      const latencyMs = Date.now() - startMs;

      const [assistantMsg] = await db
        .insert(conversationMessages)
        .values({
          conversationId: id,
          role: 'assistant',
          content: aiReply.content,
          detectedLanguage: aiReply.detectedLanguage,
          sourceClassification: aiReply.sourceClassification,
          modelAdapter: aiReply.modelAdapter,
          latencyMs,
        })
        .returning();

      const savedRefs = [];
      for (const ref of aiReply.references) {
        const [dRow] = await db
          .select({ id: dictionaryEntries.id })
          .from(dictionaryEntries)
          .where(eq(dictionaryEntries.entryCode, ref.entryCode))
          .limit(1);
        const [insertedRef] = await db
          .insert(aiResponseReferences)
          .values({
            messageId: assistantMsg.id,
            dictionaryEntryId: dRow?.id ?? null,
            entryCode: ref.entryCode,
            referenceType: ref.referenceType,
            wordEnglish: ref.wordEnglish,
            wordRomanized: ref.wordRomanized,
            wordMeitei: ref.wordMeitei,
            ipa: ref.ipa,
            verificationStatus: ref.verificationStatus,
          })
          .returning();
        savedRefs.push(insertedRef);
      }

      const nextTitle =
        existing.messages.length === 0 ? text.slice(0, 56) + (text.length > 56 ? '…' : '') : existing.conversation.title;
      await db
        .update(conversations)
        .set({ title: nextTitle, primaryScript: detectedUserLang, updatedAt: new Date() })
        .where(eq(conversations.id, id));

      await logUsage({
        requestId: crypto.randomUUID(),
        endpoint: `/api/phase5/conversations/${id}/messages`,
        method: 'POST',
        statusCode: 201,
        latencyMs,
        taskType: 'ai_chat',
        userId: actor.userId ?? undefined,
      });

      res.status(201).json({
        userMessage: { ...userMsg, references: [] },
        assistantMessage: { ...assistantMsg, references: savedRefs },
        dictionaryVersion: aiReply.dictionaryVersion,
        title: nextTitle,
      });
    } catch {
      res.status(500).json({ error: 'Failed to generate assistant response.' });
    }
  });

  router.post('/messages/:id/save', async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid message ID.' });
      const saved = req.body?.saved !== false;
      const [updated] = await db
        .update(conversationMessages)
        .set({ savedByUser: saved })
        .where(eq(conversationMessages.id, id))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Message not found.' });
      res.json({ message: updated });
    } catch {
      res.status(500).json({ error: 'Failed to update saved status.' });
    }
  });

  router.post('/messages/:id/regenerate', rateLimit(20), async (req: AuthRequest, res: Response) => {
    const startMs = Date.now();
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid message ID.' });
      const [target] = await db.select().from(conversationMessages).where(eq(conversationMessages.id, id));
      if (!target) return res.status(404).json({ error: 'Message not found.' });

      const allMsgs = await db
        .select()
        .from(conversationMessages)
        .where(eq(conversationMessages.conversationId, target.conversationId))
        .orderBy(conversationMessages.createdAt);

      const idx = allMsgs.findIndex(m => m.id === id);
      const lastUserMsg = allMsgs.slice(0, Math.max(0, idx)).reverse().find(m => m.role === 'user');
      if (!lastUserMsg) return res.status(400).json({ error: 'No preceding user prompt found to regenerate.' });

      const prior = allMsgs.slice(0, Math.max(0, idx - 1)).map(m => ({
        role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
        content: m.content,
      }));
      const regen = await runGroundedAiResponse(lastUserMsg.content, prior);
      const latencyMs = Date.now() - startMs;

      const [updated] = await db
        .update(conversationMessages)
        .set({
          content: regen.content,
          sourceClassification: regen.sourceClassification,
          modelAdapter: regen.modelAdapter,
          latencyMs,
        })
        .where(eq(conversationMessages.id, id))
        .returning();

      const existingRefs = await db.select().from(aiResponseReferences).where(eq(aiResponseReferences.messageId, id));
      res.json({ message: { ...updated, references: existingRefs } });
    } catch {
      res.status(500).json({ error: 'Failed to regenerate response.' });
    }
  });

  // ------------------------------------------------------------------
  // 3. VOICE ASSISTANT TURN (Honest STT/TTS status gating)
  // ------------------------------------------------------------------
  router.post('/voice/respond', rateLimit(20), async (req: AuthRequest, res: Response) => {
    try {
      const transcript = String(req.body?.transcript || '').trim();
      const style = String(req.body?.style || 'natural');
      const speechRate = Math.min(2, Math.max(0.5, Number(req.body?.speechRate || 1.0)));

      if (!transcript) {
        return res.status(400).json({ error: 'Reviewed speech transcript is required before generating a response.' });
      }
      if (!['natural', 'calm', 'serious'].includes(style)) {
        return res.status(400).json({ error: `Unsupported expressive style "${style}". Supported: natural, calm, serious.` });
      }

      const actor = await resolveActor(req);
      let conversationId = Number(req.body?.conversationId || 0);
      if (!conversationId) {
        const [conv] = await db
          .insert(conversations)
          .values({
            conversationCode: `VCONV-${Date.now().toString(36).toUpperCase()}`,
            userId: actor.userId,
            sessionKey: actor.sessionKey,
            title: `Voice: ${transcript.slice(0, 42)}`,
            channel: 'voice',
            primaryScript: detectInputLanguage(transcript),
          })
          .returning();
        conversationId = conv.id;
      }

      await db.insert(conversationMessages).values({
        conversationId,
        role: 'user',
        content: transcript,
        detectedLanguage: detectInputLanguage(transcript),
        sourceClassification: 'verified_dictionary',
        modelAdapter: 'voice_reviewed_transcript',
      });

      const aiReply = await runGroundedAiResponse(transcript, []);
      const [assistantMsg] = await db
        .insert(conversationMessages)
        .values({
          conversationId,
          role: 'assistant',
          content: aiReply.content,
          detectedLanguage: aiReply.detectedLanguage,
          sourceClassification: aiReply.sourceClassification,
          modelAdapter: aiReply.modelAdapter,
        })
        .returning();

      res.json({
        conversationId,
        assistantMessage: { ...assistantMsg, references: aiReply.references },
        ttsPayload: {
          adapterId: 'sayol_phonetic_preview',
          style,
          speechRate,
          liveNeuralStreaming: false,
          note: 'Local preview speech playback is ready; neural voice worker requires TTS_WORKER_URL.',
        },
        adapters: getPhase5AdapterStatus(),
      });
    } catch {
      res.status(500).json({ error: 'Voice assistant turn failed.' });
    }
  });

  // ------------------------------------------------------------------
  // 4. TRANSLATION STUDIO (Dialect-Safe + Script Preservation)
  // ------------------------------------------------------------------
  router.post('/translate', rateLimit(40), async (req: AuthRequest, res: Response) => {
    try {
      const sourceText = String(req.body?.sourceText || '').trim();
      if (!sourceText || sourceText.length > 2000) {
        return res.status(400).json({ error: 'Source text must be 1–2000 characters.' });
      }
      const requestedSource = String(req.body?.sourceLang || 'auto');
      const targetLang = String(req.body?.targetLang || 'romanized');
      const dialect = String(req.body?.dialect || 'Imphal Central Standard');

      const detected = detectInputLanguage(sourceText);
      const sourceLang = requestedSource === 'auto' ? (detected === 'mixed' ? 'english' : detected) : requestedSource;

      const approvedDict = deps.getDictionary().filter(d => d.status === 'published');
      const approvedSentences = deps.getSentences().filter(s => s.status === 'published');
      const wordAnalysis = buildDialectSafeWordByWord(sourceText, approvedDict);

      // Exact verified sentence or dictionary lookup first
      const lower = sourceText.toLowerCase();
      const exactDict = approvedDict.find(
        d =>
          d.wordEnglish.toLowerCase() === lower ||
          d.wordRomanized.toLowerCase() === lower ||
          d.wordMeitei === sourceText ||
          (d.alternativeSpellings || []).some(a => a.toLowerCase() === lower)
      );
      const exactSent = approvedSentences.find(
        s =>
          s.english.toLowerCase() === lower ||
          s.romanized.toLowerCase() === lower ||
          s.meiteiMayek === sourceText
      );

      let targetText = '';
      let sourceClassification: 'verified_dictionary' | 'partially_supported' | 'ai_generated_suggestion' =
        'ai_generated_suggestion';
      const alternatives: string[] = [];
      let grammarNotes = 'Preserves regional spelling variants without silently normalizing dialect words.';

      if (exactDict) {
        sourceClassification = 'verified_dictionary';
        if (targetLang === 'english') targetText = exactDict.wordEnglish;
        else if (targetLang === 'meitei_mayek') targetText = exactDict.wordMeitei;
        else targetText = exactDict.wordRomanized;
        if (exactDict.alternativeSpellings?.length) {
          alternatives.push(...exactDict.alternativeSpellings);
        }
        grammarNotes = `Verified dictionary match (${exactDict.id}) — Part of speech: ${exactDict.partOfSpeech}. Dialect: ${exactDict.dialect}.`;
      } else if (exactSent) {
        sourceClassification = 'verified_dictionary';
        if (targetLang === 'english') targetText = exactSent.english;
        else if (targetLang === 'meitei_mayek') targetText = exactSent.meiteiMayek;
        else targetText = exactSent.romanized;
        grammarNotes = `Verified sentence match (${exactSent.id}). Dialect: ${exactSent.dialect || dialect}.`;
      } else if (sourceLang === 'romanized' && targetLang === 'meitei_mayek') {
        targetText = romanToMeiteiMayek(sourceText);
        sourceClassification = wordAnalysis.tokens.every(t => t.verified) ? 'verified_dictionary' : 'partially_supported';
        grammarNotes = 'Transliterated from Romanized Manipuri to Meitei Mayek while keeping unverified words flagged.';
      } else if (sourceLang === 'meitei_mayek' && targetLang === 'romanized') {
        targetText = meiteiMayekToRoman(sourceText);
        sourceClassification = wordAnalysis.tokens.every(t => t.verified) ? 'verified_dictionary' : 'partially_supported';
        grammarNotes = 'Transliterated from Meitei Mayek to Romanized Manipuri script.';
      } else {
        // Check if optional server-side Gemini key exists for open-ended translation
        const gem = await generateGroundedGeminiReply({
          prompt: `Translate "${sourceText}" from ${sourceLang} to ${targetLang} (Dialect preference: ${dialect}). Reply with ONLY the concise translation.`,
          systemInstruction:
            'You are a careful Manipuri translator. Do not invent dictionary IDs. Keep Romanized Manipuri and Meitei Mayek distinct. Preserve dialect wording.',
        }).catch(() => null);

        if (gem?.text) {
          targetText = gem.text;
          sourceClassification = wordAnalysis.dictionaryRefCodes.length > 0 ? 'partially_supported' : 'ai_generated_suggestion';
          grammarNotes = 'Open-ended translation suggested by Gemini model — review against verified dictionary entries.';
        } else {
          // Honest token-by-token dictionary assembly
          targetText = wordAnalysis.tokens
            .map(t => (targetLang === 'english' ? t.english || t.source : targetLang === 'meitei_mayek' ? t.meiteiMayek : t.romanized))
            .join(' ');
          sourceClassification = wordAnalysis.dictionaryRefCodes.length > 0 ? 'partially_supported' : 'ai_generated_suggestion';
          grammarNotes =
            'Composed from verified dictionary matches and transliteration rules (configure GEMINI_API_KEY or MT worker for full neural sentence translation).';
        }
      }

      const actor = await resolveActor(req);
      const [savedHist] = await db
        .insert(translationHistory)
        .values({
          userId: actor.userId,
          sessionKey: actor.sessionKey,
          sourceText,
          targetText,
          sourceLang,
          targetLang,
          dialect,
          preservedVariants: wordAnalysis.preservedVariants,
          alternatives,
          wordByWord: wordAnalysis.tokens,
          grammarNotes,
          sourceClassification,
          dictionaryRefCodes: wordAnalysis.dictionaryRefCodes,
        })
        .returning();

      res.json({
        translation: savedHist,
        detectedSourceLang: detected,
        dictionaryVersion: deps.getActiveVersion(),
      });
    } catch {
      res.status(500).json({ error: 'Translation failed.' });
    }
  });

  router.get('/translations/history', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await resolveActor(req);
      const scope = actor.userId ? eq(translationHistory.userId, actor.userId) : eq(translationHistory.sessionKey, actor.sessionKey);
      const items = await db.select().from(translationHistory).where(scope).orderBy(desc(translationHistory.createdAt)).limit(40);
      res.json({ items });
    } catch {
      res.status(500).json({ error: 'Failed to load translation history.' });
    }
  });

  router.get('/translations/saved', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await resolveActor(req);
      const scope = actor.userId ? eq(savedTranslations.userId, actor.userId) : eq(savedTranslations.sessionKey, actor.sessionKey);
      const items = await db.select().from(savedTranslations).where(scope).orderBy(desc(savedTranslations.createdAt));
      res.json({ items });
    } catch {
      res.status(500).json({ error: 'Failed to load saved translations.' });
    }
  });

  router.post('/translations/save', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await resolveActor(req);
      const sourceText = String(req.body?.sourceText || '').trim();
      const targetText = String(req.body?.targetText || '').trim();
      if (!sourceText || !targetText) return res.status(400).json({ error: 'Source and target text are required.' });
      const [item] = await db
        .insert(savedTranslations)
        .values({
          userId: actor.userId,
          sessionKey: actor.sessionKey,
          translationHistoryId: req.body?.translationHistoryId ? Number(req.body.translationHistoryId) : null,
          sourceText,
          targetText,
          sourceLang: String(req.body?.sourceLang || 'english'),
          targetLang: String(req.body?.targetLang || 'romanized'),
          dialect: String(req.body?.dialect || 'Imphal Central Standard'),
          personalNote: String(req.body?.personalNote || '').slice(0, 500),
        })
        .returning();
      res.status(201).json({ item });
    } catch {
      res.status(500).json({ error: 'Failed to save translation.' });
    }
  });

  router.delete('/translations/saved/:id', async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID.' });
      const actor = await resolveActor(req);
      const scope = actor.userId ? eq(savedTranslations.userId, actor.userId) : eq(savedTranslations.sessionKey, actor.sessionKey);
      await db.delete(savedTranslations).where(and(eq(savedTranslations.id, id), scope));
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: 'Failed to delete saved translation.' });
    }
  });

  // ------------------------------------------------------------------
  // 5. DICTIONARY AUTOCOMPLETE (Approved public entries only)
  // ------------------------------------------------------------------
  router.get('/dictionary/suggest', (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const approved = deps.getDictionary().filter(d => d.status === 'published');
    const matches = q
      ? approved.filter(
          d =>
            d.wordEnglish.toLowerCase().includes(q) ||
            d.wordRomanized.toLowerCase().includes(q) ||
            d.wordMeitei.includes(String(req.query.q || '').trim()) ||
            (d.alternativeSpellings || []).some(a => a.toLowerCase().includes(q))
        )
      : approved;
    res.json({
      dictionaryVersion: deps.getActiveVersion(),
      entries: matches.slice(0, 12).map(e => ({
        id: e.id,
        wordEnglish: e.wordEnglish,
        wordRomanized: e.wordRomanized,
        wordMeitei: e.wordMeitei,
        ipa: generateIPA(e.wordRomanized),
        meaning: e.meaning || e.definition,
        partOfSpeech: e.partOfSpeech,
        dialect: e.dialect,
        alternativeSpellings: e.alternativeSpellings || [],
        examples: e.examples || [],
        audioUrl: e.audioUrl || null,
        verifiedStatus: 'approved_public',
      })),
    });
  });

  // ------------------------------------------------------------------
  // 6. LEARN MANIPURI (Courses, Lessons, Quizzes, Progress & Badges)
  // ------------------------------------------------------------------
  router.get('/learning/catalog', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await resolveActor(req);
      const data = await listLearningCatalog(actor.userId, actor.sessionKey);
      res.json(data);
    } catch {
      res.status(500).json({ error: 'Failed to load learning catalog.' });
    }
  });

  router.get('/learning/lessons/:slug', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await resolveActor(req);
      const detail = await getLessonDetail(String(req.params.slug), actor.userId, actor.sessionKey);
      if (!detail) return res.status(404).json({ error: 'Lesson not found.' });
      res.json(detail);
    } catch {
      res.status(500).json({ error: 'Failed to load lesson.' });
    }
  });

  router.post('/learning/attempt', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await resolveActor(req);
      const lessonId = Number(req.body?.lessonId);
      const exerciseId = Number(req.body?.exerciseId);
      const userAnswer = String(req.body?.userAnswer || '').trim();
      const timeSpentSec = Math.max(0, Number(req.body?.timeSpentSec || 0));

      if (!Number.isInteger(lessonId) || !Number.isInteger(exerciseId)) {
        return res.status(400).json({ error: 'Valid lessonId and exerciseId are required.' });
      }
      const [exercise] = await db.select().from(learningExercises).where(eq(learningExercises.id, exerciseId));
      const [lesson] = await db.select().from(learningLessons).where(eq(learningLessons.id, lessonId));
      if (!exercise || !lesson) return res.status(404).json({ error: 'Lesson or exercise not found.' });

      const isCorrect =
        exercise.exerciseType === 'flashcard' ||
        userAnswer.toLowerCase() === exercise.correctAnswer.trim().toLowerCase();
      const scoreEarned = isCorrect ? 15 : 0;

      await db.insert(quizAttempts).values({
        userId: actor.userId,
        sessionKey: actor.sessionKey,
        lessonId,
        exerciseId,
        userAnswer,
        isCorrect,
        scoreEarned,
        timeSpentSec,
      });

      const allEx = await db.select().from(learningExercises).where(eq(learningExercises.lessonId, lessonId));
      const scopeQ = actor.userId ? eq(quizAttempts.userId, actor.userId) : eq(quizAttempts.sessionKey, actor.sessionKey);
      const myAttempts = await db.select().from(quizAttempts).where(and(scopeQ, eq(quizAttempts.lessonId, lessonId)));
      const passedIds = new Set(myAttempts.filter(a => a.isCorrect).map(a => a.exerciseId));
      const masteryPercent = allEx.length > 0 ? Math.min(100, Math.round((passedIds.size / allEx.length) * 100)) : 100;
      const status = masteryPercent >= 100 ? 'completed' : 'in_progress';
      const xpEarned = status === 'completed' ? lesson.xpReward : Math.round((lesson.xpReward * masteryPercent) / 100);

      const scopeP = actor.userId ? eq(learningProgress.userId, actor.userId) : eq(learningProgress.sessionKey, actor.sessionKey);
      const existingProg = await db.select().from(learningProgress).where(and(scopeP, eq(learningProgress.lessonId, lessonId)));
      if (existingProg[0]) {
        await db
          .update(learningProgress)
          .set({
            status,
            masteryPercent,
            xpEarned,
            completedAt: status === 'completed' ? new Date() : existingProg[0].completedAt,
            updatedAt: new Date(),
          })
          .where(eq(learningProgress.id, existingProg[0].id));
      } else {
        await db.insert(learningProgress).values({
          userId: actor.userId,
          sessionKey: actor.sessionKey,
          lessonId,
          status,
          masteryPercent,
          xpEarned,
          completedAt: status === 'completed' ? new Date() : null,
        });
      }

      res.json({
        isCorrect,
        correctAnswer: exercise.correctAnswer,
        explanation: exercise.explanation,
        scoreEarned,
        lessonProgress: { status, masteryPercent, xpEarned },
      });
    } catch {
      res.status(500).json({ error: 'Failed to submit exercise attempt.' });
    }
  });

  // ------------------------------------------------------------------
  // 7. PRONUNCIATION COACH (No fake phoneme-level scoring!)
  // ------------------------------------------------------------------
  router.post('/pronunciation/analyze', rateLimit(20), async (req: AuthRequest, res: Response) => {
    try {
      const actor = await resolveActor(req);
      const targetText = String(req.body?.targetText || '').trim();
      const recognizedText = String(req.body?.recognizedText || '').trim();
      const entryCode = req.body?.entryCode ? String(req.body.entryCode).trim() : null;
      const durationSeconds = Number(req.body?.durationSeconds || 2.0);
      const allowTrainingConsent = req.body?.allowTrainingConsent === true;

      if (!targetText) return res.status(400).json({ error: 'Target word or sentence is required.' });

      const sttConfigured = Boolean(process.env.STT_WORKER_URL);
      const analysis = analyzePronunciationTranscript(targetText, recognizedText, durationSeconds, {
        sttConfigured,
        adapterName: sttConfigured ? 'external_stt_word_aligner' : recognizedText ? 'transcript_word_comparison' : 'setup_required',
      });

      const dictRow = entryCode
        ? (await db.select({ id: dictionaryEntries.id }).from(dictionaryEntries).where(eq(dictionaryEntries.entryCode, entryCode)).limit(1))[0]
        : null;

      const [saved] = await db
        .insert(pronunciationAttempts)
        .values({
          userId: actor.userId,
          sessionKey: actor.sessionKey,
          dictionaryEntryId: dictRow?.id ?? null,
          entryCode,
          targetText: analysis.targetText,
          recognizedText: analysis.recognizedText,
          missingWords: analysis.missingWords,
          extraWords: analysis.extraWords,
          wordDifferences: analysis.wordDifferences,
          speechClarityLabel: analysis.speechClarityLabel,
          durationSeconds: analysis.durationSeconds,
          wordsPerMinute: analysis.wordsPerMinute,
          confidenceSupported: analysis.confidenceSupported,
          confidenceScore: analysis.confidenceScore,
          phonemeScoringSupported: false,
          analysisAdapter: analysis.analysisAdapter,
          feedbackSummary: analysis.feedbackSummary,
          allowTrainingConsent,
        })
        .returning();

      res.status(201).json({ attempt: saved, analysis });
    } catch {
      res.status(500).json({ error: 'Pronunciation analysis failed.' });
    }
  });

  router.get('/pronunciation/attempts', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await resolveActor(req);
      const scope = actor.userId ? eq(pronunciationAttempts.userId, actor.userId) : eq(pronunciationAttempts.sessionKey, actor.sessionKey);
      const items = await db.select().from(pronunciationAttempts).where(scope).orderBy(desc(pronunciationAttempts.createdAt)).limit(25);
      res.json({ attempts: items });
    } catch {
      res.status(500).json({ error: 'Failed to load pronunciation attempts.' });
    }
  });

  // ------------------------------------------------------------------
  // 8. MY VOCABULARY (Collections + Items + Personal Notes)
  // ------------------------------------------------------------------
  router.get('/vocabulary/collections', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await resolveActor(req);
      const scopeC = actor.userId ? eq(vocabularyCollections.userId, actor.userId) : eq(vocabularyCollections.sessionKey, actor.sessionKey);
      const scopeI = actor.userId ? eq(vocabularyItems.userId, actor.userId) : eq(vocabularyItems.sessionKey, actor.sessionKey);
      const [cols, items] = await Promise.all([
        db.select().from(vocabularyCollections).where(and(scopeC, isNull(vocabularyCollections.deletedAt))).orderBy(desc(vocabularyCollections.createdAt)),
        db.select().from(vocabularyItems).where(scopeI).orderBy(desc(vocabularyItems.createdAt)),
      ]);
      res.json({
        collections: cols.map(c => ({ ...c, items: items.filter(i => i.collectionId === c.id) })),
        allItems: items,
      });
    } catch {
      res.status(500).json({ error: 'Failed to load vocabulary collections.' });
    }
  });

  router.post('/vocabulary/collections', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await resolveActor(req);
      const name = String(req.body?.name || '').trim().slice(0, 80);
      if (!name) return res.status(400).json({ error: 'Collection name is required.' });
      const [col] = await db
        .insert(vocabularyCollections)
        .values({
          userId: actor.userId,
          sessionKey: actor.sessionKey,
          name,
          description: String(req.body?.description || '').slice(0, 240),
          colorAccent: String(req.body?.colorAccent || 'blue'),
        })
        .returning();
      res.status(201).json({ collection: { ...col, items: [] } });
    } catch {
      res.status(500).json({ error: 'Failed to create collection.' });
    }
  });

  router.post('/vocabulary/items', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await resolveActor(req);
      let collectionId = Number(req.body?.collectionId || 0);
      if (!collectionId) {
        const scopeC = actor.userId ? eq(vocabularyCollections.userId, actor.userId) : eq(vocabularyCollections.sessionKey, actor.sessionKey);
        const existingCols = await db
          .select()
          .from(vocabularyCollections)
          .where(and(scopeC, isNull(vocabularyCollections.deletedAt)))
          .limit(1);
        if (existingCols[0]) {
          collectionId = existingCols[0].id;
        } else {
          const [createdCol] = await db
            .insert(vocabularyCollections)
            .values({
              userId: actor.userId,
              sessionKey: actor.sessionKey,
              name: 'Saved Favorites',
              description: 'Default collection for saved Manipuri words.',
              colorAccent: 'purple',
            })
            .returning();
          collectionId = createdCol.id;
        }
      }

      const entryCode = String(req.body?.entryCode || 'custom').trim();
      const wordRomanized = String(req.body?.wordRomanized || '').trim();
      const wordEnglish = String(req.body?.wordEnglish || '').trim();
      if (!wordRomanized && !wordEnglish) return res.status(400).json({ error: 'Word details are required.' });

      const [dictRow] = await db.select({ id: dictionaryEntries.id }).from(dictionaryEntries).where(eq(dictionaryEntries.entryCode, entryCode)).limit(1);
      const [item] = await db
        .insert(vocabularyItems)
        .values({
          collectionId,
          userId: actor.userId,
          sessionKey: actor.sessionKey,
          dictionaryEntryId: dictRow?.id ?? null,
          entryCode,
          wordEnglish: wordEnglish || wordRomanized,
          wordRomanized: wordRomanized || wordEnglish,
          wordMeitei: String(req.body?.wordMeitei || romanToMeiteiMayek(wordRomanized || wordEnglish)),
          ipa: String(req.body?.ipa || generateIPA(wordRomanized || wordEnglish)),
          dialect: String(req.body?.dialect || 'Imphal Central Standard'),
          personalNote: String(req.body?.personalNote || '').slice(0, 400),
        })
        .returning();

      res.status(201).json({ item });
    } catch {
      res.status(500).json({ error: 'Failed to save vocabulary word.' });
    }
  });

  router.patch('/vocabulary/items/:id', async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid item ID.' });
      const actor = await resolveActor(req);
      const scope = actor.userId ? eq(vocabularyItems.userId, actor.userId) : eq(vocabularyItems.sessionKey, actor.sessionKey);
      const [existing] = await db.select().from(vocabularyItems).where(and(eq(vocabularyItems.id, id), scope));
      if (!existing) return res.status(404).json({ error: 'Vocabulary item not found.' });

      const masteryDelta = Number(req.body?.masteryDelta || 0);
      const nextMastery = req.body?.masteryScore !== undefined
        ? Math.min(100, Math.max(0, Number(req.body.masteryScore)))
        : Math.min(100, Math.max(0, existing.masteryScore + masteryDelta));

      const [updated] = await db
        .update(vocabularyItems)
        .set({
          personalNote: req.body?.personalNote !== undefined ? String(req.body.personalNote).slice(0, 400) : existing.personalNote,
          masteryScore: nextMastery,
          practiceCount: masteryDelta !== 0 ? existing.practiceCount + 1 : existing.practiceCount,
          lastPracticedAt: masteryDelta !== 0 ? new Date() : existing.lastPracticedAt,
        })
        .where(eq(vocabularyItems.id, id))
        .returning();

      res.json({ item: updated });
    } catch {
      res.status(500).json({ error: 'Failed to update vocabulary item.' });
    }
  });

  router.delete('/vocabulary/items/:id', async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid item ID.' });
      const actor = await resolveActor(req);
      const scope = actor.userId ? eq(vocabularyItems.userId, actor.userId) : eq(vocabularyItems.sessionKey, actor.sessionKey);
      await db.delete(vocabularyItems).where(and(eq(vocabularyItems.id, id), scope));
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: 'Failed to remove vocabulary item.' });
    }
  });

  // ------------------------------------------------------------------
  // 9. COMMUNITY LANGUAGE FEEDBACK (Moderation + Separate Training Consent)
  // ------------------------------------------------------------------
  router.post('/feedback', rateLimit(20), async (req: AuthRequest, res: Response) => {
    try {
      const validation = validateFeedbackSubmission(req.body || {});
      if (!validation.valid) {
        return res.status(400).json({ error: validation.errors.join(' ') });
      }
      const actor = await resolveActor(req);
      const [created] = await db
        .insert(languageFeedback)
        .values({
          userId: actor.userId,
          sessionKey: actor.sessionKey,
          sourceModule: String(req.body.sourceModule),
          entityId: String(req.body.entityId),
          originalText: String(req.body.originalText).slice(0, 1500),
          suggestedText: String(req.body.suggestedText || '').slice(0, 1500),
          feedbackType: String(req.body.feedbackType),
          dialect: String(req.body.dialect || 'Imphal Central Standard'),
          notes: String(req.body.notes || '').slice(0, 1000),
          // Strictly separate consent flag; feedback submission NEVER auto-grants training rights
          allowTrainingConsent: validation.allowTrainingConsent,
          status: 'open',
        })
        .returning();

      res.status(201).json({
        feedback: created,
        note: 'Thank you. Your report is queued for human review and will not automatically alter approved dictionary entries.',
      });
    } catch {
      res.status(500).json({ error: 'Failed to submit feedback.' });
    }
  });

  router.get('/feedback', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await resolveActor(req);
      const scope = actor.userId ? eq(languageFeedback.userId, actor.userId) : eq(languageFeedback.sessionKey, actor.sessionKey);
      const items = await db.select().from(languageFeedback).where(scope).orderBy(desc(languageFeedback.createdAt)).limit(50);
      res.json({ items });
    } catch {
      res.status(500).json({ error: 'Failed to load feedback items.' });
    }
  });

  router.post('/feedback/:id/review', async (req: AuthRequest, res: Response) => {
    try {
      const admin = await enforceRole(req, res, 'reviewer');
      if (!admin) return;
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid feedback ID.' });
      const decision = String(req.body?.decision || '');
      if (!['under_review', 'accepted', 'rejected', 'resolved'].includes(decision)) {
        return res.status(400).json({ error: 'Invalid review decision.' });
      }
      const reviewComment = String(req.body?.reviewComment || '').slice(0, 600);

      const [updated] = await db
        .update(languageFeedback)
        .set({ status: decision, updatedAt: new Date() })
        .where(eq(languageFeedback.id, id))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Feedback record not found.' });

      await db.insert(feedbackReviews).values({
        feedbackId: id,
        reviewerId: admin.userId,
        decision,
        reviewComment,
        appliedToDictionary: false, // Never silently auto-mutate approved dictionary
      });

      await writeAuditLog({
        userId: admin.userId,
        actorEmail: admin.email,
        action: `FEEDBACK_${decision.toUpperCase()}`,
        entityType: 'LanguageFeedback',
        entityId: String(id),
        details: `Reviewed feedback #${id}: ${decision}. ${reviewComment}`,
      });

      res.json({ feedback: updated });
    } catch {
      res.status(500).json({ error: 'Failed to review feedback.' });
    }
  });

  // ------------------------------------------------------------------
  // 10. UNIFIED HISTORY
  // ------------------------------------------------------------------
  router.get('/history', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await resolveActor(req);
      const history = await getUnifiedHistory(actor.userId, actor.sessionKey);
      res.json(history);
    } catch {
      res.status(500).json({ error: 'Failed to load history.' });
    }
  });

  // ------------------------------------------------------------------
  // 11. PROFILE, PREFERENCES, PRIVACY & DATA DELETION
  // ------------------------------------------------------------------
  router.get('/profile', async (req: AuthRequest, res: Response) => {
    try {
      if (!req.user || !req.user.email) {
        return res.json({
          authenticated: false,
          user: null,
          preferences: {
            preferredScript: 'both',
            preferredDialect: 'Imphal Central Standard',
            languageLevel: 'Beginner',
            learningGoals: ['Daily Conversation', 'Pronunciation'],
            dailyGoalMinutes: 15,
            themeMode: 'light',
            allowTrainingConsentDefault: false,
            privacyPublicProfile: false,
          },
          notifications: {
            dailyReminder: true,
            streakAlerts: true,
            contributionUpdates: true,
            feedbackResponses: true,
            productAnnouncements: false,
            reminderTime: '19:00',
          },
        });
      }
      const dbUser = await getOrCreateDbUser(req.user.uid, req.user.email, req.user.name);
      const data = await getOrCreateProfileData(dbUser.id);
      const role = await getUserPrimaryRole(dbUser.id);
      res.json({ authenticated: true, role, ...data });
    } catch {
      res.status(500).json({ error: 'Failed to load user profile.' });
    }
  });

  router.patch('/profile', async (req: AuthRequest, res: Response) => {
    try {
      if (!req.user || !req.user.email) return res.status(401).json({ error: 'Sign in with Google to save account preferences.' });
      const dbUser = await getOrCreateDbUser(req.user.uid, req.user.email, req.user.name);
      await getOrCreateProfileData(dbUser.id);

      const prefs = req.body?.preferences || {};
      const notifs = req.body?.notifications || {};

      if (req.body?.displayName) {
        await db.update(users).set({ displayName: String(req.body.displayName).trim().slice(0, 80), updatedAt: new Date() }).where(eq(users.id, dbUser.id));
      }

      await db
        .update(userPreferences)
        .set({
          ...(prefs.preferredScript && { preferredScript: String(prefs.preferredScript) }),
          ...(prefs.preferredDialect && { preferredDialect: String(prefs.preferredDialect) }),
          ...(prefs.languageLevel && { languageLevel: String(prefs.languageLevel) }),
          ...(Array.isArray(prefs.learningGoals) && { learningGoals: prefs.learningGoals.map(String).slice(0, 8) }),
          ...(prefs.dailyGoalMinutes && { dailyGoalMinutes: Math.min(180, Math.max(5, Number(prefs.dailyGoalMinutes))) }),
          ...(prefs.themeMode && { themeMode: String(prefs.themeMode) }),
          ...(typeof prefs.allowTrainingConsentDefault === 'boolean' && { allowTrainingConsentDefault: prefs.allowTrainingConsentDefault }),
          ...(typeof prefs.privacyPublicProfile === 'boolean' && { privacyPublicProfile: prefs.privacyPublicProfile }),
          updatedAt: new Date(),
        })
        .where(eq(userPreferences.userId, dbUser.id));

      await db
        .update(notificationPreferences)
        .set({
          ...(typeof notifs.dailyReminder === 'boolean' && { dailyReminder: notifs.dailyReminder }),
          ...(typeof notifs.streakAlerts === 'boolean' && { streakAlerts: notifs.streakAlerts }),
          ...(typeof notifs.contributionUpdates === 'boolean' && { contributionUpdates: notifs.contributionUpdates }),
          ...(typeof notifs.feedbackResponses === 'boolean' && { feedbackResponses: notifs.feedbackResponses }),
          ...(typeof notifs.productAnnouncements === 'boolean' && { productAnnouncements: notifs.productAnnouncements }),
          ...(notifs.reminderTime && { reminderTime: String(notifs.reminderTime).slice(0, 10) }),
          updatedAt: new Date(),
        })
        .where(eq(notificationPreferences.userId, dbUser.id));

      const updated = await getOrCreateProfileData(dbUser.id);
      res.json({ success: true, ...updated });
    } catch {
      res.status(500).json({ error: 'Failed to update profile.' });
    }
  });

  router.delete('/profile/data', async (req: AuthRequest, res: Response) => {
    try {
      if (!req.user || !req.user.email) return res.status(401).json({ error: 'Sign in with Google to delete personal data.' });
      const dbUser = await getOrCreateDbUser(req.user.uid, req.user.email, req.user.name);
      await db.delete(conversations).where(eq(conversations.userId, dbUser.id));
      await db.delete(translationHistory).where(eq(translationHistory.userId, dbUser.id));
      await db.delete(savedTranslations).where(eq(savedTranslations.userId, dbUser.id));
      await db.delete(vocabularyCollections).where(eq(vocabularyCollections.userId, dbUser.id));
      await db.delete(learningProgress).where(eq(learningProgress.userId, dbUser.id));
      await db.delete(pronunciationAttempts).where(eq(pronunciationAttempts.userId, dbUser.id));

      await writeAuditLog({
        userId: dbUser.id,
        actorEmail: dbUser.email,
        action: 'USER_DATA_PURGE',
        entityType: 'User',
        entityId: String(dbUser.id),
        details: 'User initiated personal Phase 5 activity & learning data deletion.',
      });

      res.json({ success: true, message: 'Personal conversation, translation, vocabulary, and learning data deleted.' });
    } catch {
      res.status(500).json({ error: 'Failed to delete personal data.' });
    }
  });

  // ------------------------------------------------------------------
  // 12. ADMIN PHASE 5 GOVERNANCE (RBAC Protected)
  // ------------------------------------------------------------------
  router.get('/admin/overview', async (req: AuthRequest, res: Response) => {
    try {
      const admin = await enforceRole(req, res, 'reviewer');
      if (!admin) return;
      const data = await getAdminPhase5Overview();
      res.json({ ...data, adapters: getPhase5AdapterStatus() });
    } catch {
      res.status(500).json({ error: 'Failed to load admin Phase 5 overview.' });
    }
  });

  router.post('/admin/lessons', async (req: AuthRequest, res: Response) => {
    try {
      const admin = await enforceRole(req, res, 'administrator');
      if (!admin) return;
      const courseId = Number(req.body?.courseId);
      const title = String(req.body?.title || '').trim();
      if (!Number.isInteger(courseId) || !title) return res.status(400).json({ error: 'courseId and title are required.' });
      const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${Date.now().toString(36)}`;
      const [lesson] = await db
        .insert(learningLessons)
        .values({
          courseId,
          slug,
          title,
          lessonType: String(req.body?.lessonType || 'vocabulary'),
          summary: String(req.body?.summary || '').slice(0, 400),
          contentMarkdown: String(req.body?.contentMarkdown || '').slice(0, 4000),
          dictionaryEntryCodes: Array.isArray(req.body?.dictionaryEntryCodes) ? req.body.dictionaryEntryCodes.map(String) : [],
          xpReward: Math.min(200, Math.max(10, Number(req.body?.xpReward || 30))),
        })
        .returning();

      await writeAuditLog({
        userId: admin.userId,
        actorEmail: admin.email,
        action: 'LESSON_CREATED',
        entityType: 'LearningLesson',
        entityId: String(lesson.id),
        details: `Created lesson "${lesson.title}" in course #${courseId}.`,
      });
      res.status(201).json({ lesson });
    } catch {
      res.status(500).json({ error: 'Failed to create lesson.' });
    }
  });

  return router;
}
