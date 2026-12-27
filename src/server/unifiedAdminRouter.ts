/**
 * SAYOL AI – Unified Admin Database & Cross-Module History Router
 * Connects all platform modules into a single PostgreSQL-backed admin view:
 * - Dictionary (words, sentences & pronunciation/audio records)
 * - AI Chat & Voice Assistant (conversations & messages)
 * - Translate (history & saved translations)
 * - Learn Manipuri (courses, lessons, progress & quiz attempts)
 * - Pronunciation Coach (practice attempts & clarity feedback)
 * - My Vocabulary (collections & saved items)
 * - Community Contributions (submissions, audio & identification status)
 * - Unified Activity History (cross-module feed + feedback + audit logs)
 */

import express, { type Response } from 'express';
import { desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  audioConsentRecords,
  audioContributions,
  auditLogs,
  cashRewardWallets,
  contributionAudio,
  contributions,
  conversationMessages,
  conversations,
  dictionaryEntries,
  dictionaryVariants,
  languageFeedback,
  learningCourses,
  learningExercises,
  learningLessons,
  learningProgress,
  pronunciationAttempts,
  pronunciationRecords,
  quizAttempts,
  rewardAuditLogs,
  savedTranslations,
  sentences,
  speakers,
  translationHistory,
  usageLogs,
  userPointsWallets,
  userRoles,
  users,
  vocabularyCollections,
  vocabularyItems,
} from '../db/schema.ts';
import { getOrCreateDbUser, getUserPrimaryRole } from '../db/studioQueries.ts';
import { optionalAuth, type AuthRequest, type StudioRole } from '../middleware/auth.ts';
import { generateIPA, meiteiMayekToRoman, romanToMeiteiMayek } from '../utils/linguistics.ts';

const ROLE_WEIGHT: Record<StudioRole, number> = {
  contributor: 1,
  reviewer: 2,
  dataset_manager: 3,
  ml_engineer: 4,
  administrator: 5,
  super_administrator: 6,
};

export type UnifiedModuleKey =
  | 'all'
  | 'dictionary'
  | 'ai_chat'
  | 'voice_assistant'
  | 'translate'
  | 'learning'
  | 'pronunciation'
  | 'vocabulary'
  | 'contributions'
  | 'feedback'
  | 'audit';

export interface UnifiedHistoryItem {
  id: string;
  module: Exclude<UnifiedModuleKey, 'all'>;
  action: string;
  title: string;
  subtitle: string;
  actor: string;
  status: string;
  createdAt: string;
}

export async function requireUnifiedAdmin(req: AuthRequest, res: Response, minRole: StudioRole = 'reviewer') {
  if (!req.user?.uid) {
    res.status(401).json({ error: 'Authentication required. Please sign in as administrator.' });
    return null;
  }
  const dbUser = await getOrCreateDbUser(
    req.user.uid,
    req.user.email || `${req.user.uid}@sayol.local`,
    req.user.name
  );
  const role = await getUserPrimaryRole(dbUser.id);
  if (ROLE_WEIGHT[role] < ROLE_WEIGHT[minRole]) {
    res.status(403).json({ error: `Forbidden: requires "${minRole}" role or higher.` });
    return null;
  }
  return { dbUser, role };
}

/**
 * Helper to persist an Admin Upload Hub word directly into PostgreSQL `dictionary_entries`.
 */
export async function persistAdminWordToDb(params: {
  entryCode: string;
  wordEnglish: string;
  wordRomanized: string;
  wordMeitei: string;
  meaning: string;
  partOfSpeech: string;
  category: string;
  dialect: string;
  examples: { english: string; romanized: string; meiteiMayek: string }[];
  audioStorageKey?: string;
  actorEmail?: string;
}) {
  const rom = params.wordRomanized.trim() || meiteiMayekToRoman(params.wordMeitei);
  const mei = params.wordMeitei.trim() || romanToMeiteiMayek(rom);

  const [saved] = await db
    .insert(dictionaryEntries)
    .values({
      entryCode: params.entryCode,
      wordEnglish: params.wordEnglish.trim(),
      wordRomanized: rom,
      wordMeitei: mei,
      meaning: params.meaning.trim() || params.wordEnglish.trim(),
      partOfSpeech: params.partOfSpeech || 'noun',
      category: params.category || 'General',
      dialect: params.dialect || 'Imphal Central Standard',
      exampleSentences: params.examples || [],
      status: 'published',
    })
    .onConflictDoUpdate({
      target: dictionaryEntries.entryCode,
      set: {
        wordEnglish: params.wordEnglish.trim(),
        wordRomanized: rom,
        wordMeitei: mei,
        meaning: params.meaning.trim() || params.wordEnglish.trim(),
        dialect: params.dialect || 'Imphal Central Standard',
        updatedAt: new Date(),
      },
    })
    .returning();

  if (params.audioStorageKey) {
    await db.insert(pronunciationRecords).values({
      entryId: saved.id,
      ipa: generateIPA(rom || params.wordEnglish),
      approvedPronunciation: rom,
      dialect: params.dialect || 'Imphal Central Standard',
      audioStorageKey: params.audioStorageKey,
      status: 'approved',
    });
  }

  await db.insert(auditLogs).values({
    actorEmail: params.actorEmail || 'admin@sayol.ai',
    action: 'ADMIN_UPLOAD_WORD',
    entityType: 'dictionary_entry',
    entityId: saved.entryCode,
    details: `Uploaded dictionary word "${saved.wordRomanized}" (${saved.wordEnglish}) to PostgreSQL.`,
  });

  return saved;
}

/**
 * Helper to persist an Admin Upload Hub sentence directly into PostgreSQL `sentences`.
 */
export async function persistAdminSentenceToDb(params: {
  sentenceCode: string;
  english: string;
  romanized: string;
  meiteiMayek: string;
  dialect: string;
  actorEmail?: string;
}) {
  const rom = params.romanized.trim() || meiteiMayekToRoman(params.meiteiMayek);
  const mei = params.meiteiMayek.trim() || romanToMeiteiMayek(rom);

  const [saved] = await db
    .insert(sentences)
    .values({
      sentenceCode: params.sentenceCode,
      sentenceText: rom,
      sentenceMeitei: mei,
      englishTranslation: params.english.trim(),
      dialect: params.dialect || 'Imphal Central Standard',
      status: 'approved',
    })
    .onConflictDoUpdate({
      target: sentences.sentenceCode,
      set: {
        sentenceText: rom,
        sentenceMeitei: mei,
        englishTranslation: params.english.trim(),
        dialect: params.dialect || 'Imphal Central Standard',
        updatedAt: new Date(),
      },
    })
    .returning();

  await db.insert(auditLogs).values({
    actorEmail: params.actorEmail || 'admin@sayol.ai',
    action: 'ADMIN_UPLOAD_SENTENCE',
    entityType: 'sentence',
    entityId: saved.sentenceCode,
    details: `Uploaded sentence "${saved.sentenceText.slice(0, 60)}" to PostgreSQL.`,
  });

  return saved;
}

/**
 * Helper to persist an Admin Upload Hub audio recording into PostgreSQL `audio_contributions`.
 */
export async function persistAdminAudioToDb(params: {
  contributionCode: string;
  transcript: string;
  meiteiMayek: string;
  dialect: string;
  speakerName: string;
  audioStorageKey: string;
  durationSeconds: number;
  mimeType: string;
  actorEmail?: string;
}) {
  const cleanTranscript = params.transcript.trim();
  const cleanMayek = params.meiteiMayek.trim() || romanToMeiteiMayek(cleanTranscript);
  const speakerCode = `SPK-ADM-${Math.abs(
    Array.from(params.speakerName || 'admin').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7)
  )
    .toString(36)
    .toUpperCase()
    .slice(0, 6)}`;

  const [existingSpeaker] = await db
    .select()
    .from(speakers)
    .where(eq(speakers.speakerCode, speakerCode))
    .limit(1);

  const speaker =
    existingSpeaker ||
    (
      await db
        .insert(speakers)
        .values({
          speakerCode,
          dialect: params.dialect || 'Imphal Central Standard',
          region: 'Manipur',
        })
        .onConflictDoNothing()
        .returning()
    )[0] ||
    (await db.select().from(speakers).where(eq(speakers.speakerCode, speakerCode)).limit(1))[0];

  const [saved] = await db
    .insert(audioContributions)
    .values({
      contributionCode: params.contributionCode,
      speakerId: speaker.id,
      contributionType: cleanTranscript.split(/\s+/).length >= 3 ? 'sentence' : 'word',
      transcriptText: cleanTranscript,
      normalizedText: cleanTranscript.toLowerCase(),
      romanizedEquivalent: cleanTranscript,
      meiteiEquivalent: cleanMayek,
      script: 'romanized',
      dialect: params.dialect || 'Imphal Central Standard',
      environment: 'studio',
      audioStorageKey: params.audioStorageKey,
      mimeType: params.mimeType || 'audio/wav',
      durationSeconds: Math.max(0.2, Number(params.durationSeconds || 3.0)),
      status: 'approved',
      recordingDate: new Date().toISOString().slice(0, 10),
    })
    .returning();

  await db.insert(auditLogs).values({
    actorEmail: params.actorEmail || 'admin@sayol.ai',
    action: 'ADMIN_UPLOAD_AUDIO',
    entityType: 'audio_contribution',
    entityId: saved.contributionCode,
    details: `Uploaded voice recording for "${cleanTranscript.slice(0, 60)}" to PostgreSQL.`,
  });

  return saved;
}

export function createUnifiedAdminRouter(): express.Router {
  const router = express.Router();
  router.use(optionalAuth);

  // Unified PostgreSQL read-only hub for ALL 9 SAYOL AI modules + cross-module history
  router.get('/admin/unified-hub', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await requireUnifiedAdmin(req, res, 'reviewer');
      if (!actor) return;

      const moduleFilter = String(req.query.module || 'all').toLowerCase() as UnifiedModuleKey;
      const q = String(req.query.q || '').trim().toLowerCase();
      const limit = Math.max(10, Math.min(200, Number(req.query.limit) || 60));

      // Exact live counts from the single PostgreSQL database
      const [
        dictCountRow,
        variantCountRow,
        sentCountRow,
        pronRecCountRow,
        audioContribCountRow,
        speakerCountRow,
        consentCountRow,
        chatConvCountRow,
        voiceConvCountRow,
        msgCountRow,
        transCountRow,
        savedTransCountRow,
        courseCountRow,
        lessonCountRow,
        exerciseCountRow,
        progressCountRow,
        quizCountRow,
        pronAttemptCountRow,
        vocabColCountRow,
        vocabItemCountRow,
        contribCountRow,
        contribAudioCountRow,
        feedbackCountRow,
        auditCountRow,
        rewardAuditCountRow,
        usageCountRow,
        userCountRow,
      ] = await Promise.all([
        db.select({ c: sql<number>`count(*)::int` }).from(dictionaryEntries).where(isNull(dictionaryEntries.deletedAt)),
        db.select({ c: sql<number>`count(*)::int` }).from(dictionaryVariants),
        db.select({ c: sql<number>`count(*)::int` }).from(sentences),
        db.select({ c: sql<number>`count(*)::int` }).from(pronunciationRecords).where(isNull(pronunciationRecords.deletedAt)),
        db.select({ c: sql<number>`count(*)::int` }).from(audioContributions).where(isNull(audioContributions.deletedAt)),
        db.select({ c: sql<number>`count(*)::int` }).from(speakers),
        db.select({ c: sql<number>`count(*)::int` }).from(audioConsentRecords),
        db.select({ c: sql<number>`count(*)::int` }).from(conversations).where(sql`${conversations.channel} = 'chat' AND ${conversations.deletedAt} IS NULL`),
        db.select({ c: sql<number>`count(*)::int` }).from(conversations).where(sql`${conversations.channel} = 'voice' AND ${conversations.deletedAt} IS NULL`),
        db.select({ c: sql<number>`count(*)::int` }).from(conversationMessages),
        db.select({ c: sql<number>`count(*)::int` }).from(translationHistory),
        db.select({ c: sql<number>`count(*)::int` }).from(savedTranslations),
        db.select({ c: sql<number>`count(*)::int` }).from(learningCourses),
        db.select({ c: sql<number>`count(*)::int` }).from(learningLessons),
        db.select({ c: sql<number>`count(*)::int` }).from(learningExercises),
        db.select({ c: sql<number>`count(*)::int` }).from(learningProgress),
        db.select({ c: sql<number>`count(*)::int` }).from(quizAttempts),
        db.select({ c: sql<number>`count(*)::int` }).from(pronunciationAttempts),
        db.select({ c: sql<number>`count(*)::int` }).from(vocabularyCollections).where(isNull(vocabularyCollections.deletedAt)),
        db.select({ c: sql<number>`count(*)::int` }).from(vocabularyItems),
        db.select({ c: sql<number>`count(*)::int` }).from(contributions),
        db.select({ c: sql<number>`count(*)::int` }).from(contributionAudio),
        db.select({ c: sql<number>`count(*)::int` }).from(languageFeedback),
        db.select({ c: sql<number>`count(*)::int` }).from(auditLogs),
        db.select({ c: sql<number>`count(*)::int` }).from(rewardAuditLogs),
        db.select({ c: sql<number>`count(*)::int` }).from(usageLogs),
        db.select({ c: sql<number>`count(*)::int` }).from(users),
      ]);

      // Fetch recent rows for every module in parallel
      const [
        allUsers,
        roleRows,
        pointsWalletRows,
        cashWalletRows,
        dictRows,
        variantRows,
        sentRows,
        pronRecRows,
        audioContribRows,
        speakerRows,
        consentRows,
        convRows,
        msgRows,
        transRows,
        savedTransRows,
        courseRows,
        lessonRows,
        exerciseRows,
        progressRows,
        quizRows,
        pronAttemptRows,
        vocabColRows,
        vocabItemRows,
        contribRows,
        contribAudioRows,
        feedbackRows,
        auditRows,
        rewardAuditRows,
        usageRows,
      ] = await Promise.all([
        db.select({ id: users.id, email: users.email, displayName: users.displayName, createdAt: users.createdAt }).from(users).limit(500),
        db.select({ userId: userRoles.userId, role: userRoles.role }).from(userRoles).limit(1000),
        db.select({
          userId: userPointsWallets.userId,
          totalEarnedPoints: userPointsWallets.totalEarnedPoints,
          pendingPoints: userPointsWallets.pendingPoints,
          approvedPoints: userPointsWallets.approvedPoints,
          redeemedPoints: userPointsWallets.redeemedPoints,
        }).from(userPointsWallets).limit(500),
        db.select({
          userId: cashRewardWallets.userId,
          availableBalanceInr: cashRewardWallets.availableBalanceInr,
          lockedWithdrawalInr: cashRewardWallets.lockedWithdrawalInr,
          totalPaidInr: cashRewardWallets.totalPaidInr,
          upiIdMasked: cashRewardWallets.upiIdMasked,
        }).from(cashRewardWallets).limit(500),
        db.select().from(dictionaryEntries).where(isNull(dictionaryEntries.deletedAt)).orderBy(desc(dictionaryEntries.updatedAt)).limit(limit),
        db.select().from(dictionaryVariants).orderBy(desc(dictionaryVariants.createdAt)).limit(100),
        db.select().from(sentences).orderBy(desc(sentences.updatedAt)).limit(limit),
        db.select().from(pronunciationRecords).where(isNull(pronunciationRecords.deletedAt)).orderBy(desc(pronunciationRecords.createdAt)).limit(limit),
        db.select().from(audioContributions).where(isNull(audioContributions.deletedAt)).orderBy(desc(audioContributions.createdAt)).limit(limit),
        db.select().from(speakers).orderBy(desc(speakers.createdAt)).limit(100),
        db.select().from(audioConsentRecords).orderBy(desc(audioConsentRecords.id)).limit(100),
        db.select().from(conversations).where(isNull(conversations.deletedAt)).orderBy(desc(conversations.updatedAt)).limit(limit),
        db.select().from(conversationMessages).orderBy(desc(conversationMessages.createdAt)).limit(200),
        db.select().from(translationHistory).orderBy(desc(translationHistory.createdAt)).limit(limit),
        db.select().from(savedTranslations).orderBy(desc(savedTranslations.createdAt)).limit(limit),
        db.select().from(learningCourses).orderBy(learningCourses.orderIndex).limit(50),
        db.select().from(learningLessons).orderBy(learningLessons.orderIndex).limit(100),
        db.select().from(learningExercises).orderBy(learningExercises.id).limit(150),
        db.select().from(learningProgress).orderBy(desc(learningProgress.updatedAt)).limit(limit),
        db.select().from(quizAttempts).orderBy(desc(quizAttempts.createdAt)).limit(limit),
        db.select().from(pronunciationAttempts).orderBy(desc(pronunciationAttempts.createdAt)).limit(limit),
        db.select().from(vocabularyCollections).where(isNull(vocabularyCollections.deletedAt)).orderBy(desc(vocabularyCollections.updatedAt)).limit(limit),
        db.select().from(vocabularyItems).orderBy(desc(vocabularyItems.createdAt)).limit(limit),
        db.select().from(contributions).orderBy(desc(contributions.createdAt)).limit(limit),
        db.select().from(contributionAudio).limit(200),
        db.select().from(languageFeedback).orderBy(desc(languageFeedback.createdAt)).limit(limit),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(limit),
        db.select().from(rewardAuditLogs).orderBy(desc(rewardAuditLogs.createdAt)).limit(limit),
        db.select().from(usageLogs).orderBy(desc(usageLogs.createdAt)).limit(50),
      ]);

      const userMap = new Map(allUsers.map(u => [u.id, u.email || u.displayName]));
      const actorOf = (userId: number | null | undefined, sessionKey?: string | null) =>
        userId ? userMap.get(userId) || `User #${userId}` : sessionKey ? `Guest (${sessionKey.slice(0, 12)})` : 'System';

      const rolesByUser = new Map<number, string[]>();
      for (const r of roleRows) {
        const list = rolesByUser.get(r.userId) || [];
        list.push(r.role);
        rolesByUser.set(r.userId, list);
      }
      const pointsByUser = new Map(pointsWalletRows.map(w => [w.userId, w]));
      const cashByUser = new Map(cashWalletRows.map(w => [w.userId, w]));
      const dictWordMap = new Map(dictRows.map(d => [d.id, d]));
      const speakerMap = new Map(speakerRows.map(s => [s.id, s]));
      const audioContribCodeMap = new Map(audioContribRows.map(a => [a.id, a]));
      const contribCodeMap = new Map(contribRows.map(c => [c.id, c]));

      const messagesByConv = new Map<number, typeof msgRows>();
      for (const m of [...msgRows].reverse()) {
        const list = messagesByConv.get(m.conversationId) || [];
        list.push(m);
        messagesByConv.set(m.conversationId, list);
      }

      const aiChatConvs = convRows
        .filter(c => c.channel === 'chat')
        .map(c => {
          const thread = messagesByConv.get(c.id) || [];
          return {
            id: c.id,
            code: c.conversationCode,
            title: c.title,
            script: c.primaryScript,
            actor: actorOf(c.userId, c.sessionKey),
            messageCount: thread.length,
            lastMessage: thread[thread.length - 1]?.content?.slice(0, 160) || '',
            messages: thread.map(m => ({
              id: m.id,
              role: m.role,
              content: m.content,
              createdAt: m.createdAt.toISOString(),
            })),
            updatedAt: c.updatedAt.toISOString(),
          };
        });

      const voiceConvs = convRows
        .filter(c => c.channel === 'voice')
        .map(c => {
          const thread = messagesByConv.get(c.id) || [];
          return {
            id: c.id,
            code: c.conversationCode,
            title: c.title,
            script: c.primaryScript,
            actor: actorOf(c.userId, c.sessionKey),
            messageCount: thread.length,
            lastMessage: thread[thread.length - 1]?.content?.slice(0, 160) || '',
            messages: thread.map(m => ({
              id: m.id,
              role: m.role,
              content: m.content,
              createdAt: m.createdAt.toISOString(),
            })),
            updatedAt: c.updatedAt.toISOString(),
          };
        });

      const aiChatMessageCount = aiChatConvs.reduce((sum, c) => sum + c.messageCount, 0);
      const voiceMessageCount = voiceConvs.reduce((sum, c) => sum + c.messageCount, 0);

      const contribAudioMap = new Map(contribAudioRows.map(a => [a.contributionId, a]));
      const lessonTitleMap = new Map(lessonRows.map(l => [l.id, l.title]));
      const colNameMap = new Map(vocabColRows.map(c => [c.id, c.name]));

      // Build unified cross-module History timeline
      const history: UnifiedHistoryItem[] = [
        ...dictRows.map(d => ({
          id: `dict-${d.id}`,
          module: 'dictionary' as const,
          action: 'DICTIONARY_WORD',
          title: `${d.wordRomanized} ${d.wordMeitei ? `(${d.wordMeitei})` : ''}`.trim(),
          subtitle: `${d.wordEnglish} · ${d.dialect}`,
          actor: d.createdBy ? actorOf(d.createdBy) : 'Admin / Seed',
          status: d.status,
          createdAt: d.updatedAt.toISOString(),
        })),
        ...sentRows.map(s => ({
          id: `sent-${s.id}`,
          module: 'dictionary' as const,
          action: 'DICTIONARY_SENTENCE',
          title: s.sentenceText || s.sentenceCode,
          subtitle: s.englishTranslation,
          actor: s.createdBy ? actorOf(s.createdBy) : 'Admin / Seed',
          status: s.status,
          createdAt: s.updatedAt.toISOString(),
        })),
        ...audioContribRows.map(a => ({
          id: `ac-${a.id}`,
          module: 'dictionary' as const,
          action: 'VOICE_RECORDING',
          title: a.transcriptText,
          subtitle: `${a.dialect || 'Imphal Central Standard'} · ${a.durationSeconds.toFixed(1)}s`,
          actor: a.contributorId ? actorOf(a.contributorId) : 'Speaker',
          status: a.status,
          createdAt: a.createdAt.toISOString(),
        })),
        ...aiChatConvs.map(c => ({
          id: `chat-${c.id}`,
          module: 'ai_chat' as const,
          action: 'AI_CHAT_SESSION',
          title: c.title,
          subtitle: c.lastMessage || `${c.messageCount} messages`,
          actor: c.actor,
          status: `${c.messageCount} msgs`,
          createdAt: c.updatedAt,
        })),
        ...voiceConvs.map(c => ({
          id: `voice-${c.id}`,
          module: 'voice_assistant' as const,
          action: 'VOICE_SESSION',
          title: c.title,
          subtitle: c.lastMessage || `${c.messageCount} voice turns`,
          actor: c.actor,
          status: `${c.messageCount} msgs`,
          createdAt: c.updatedAt,
        })),
        ...transRows.map(t => ({
          id: `tr-${t.id}`,
          module: 'translate' as const,
          action: 'TRANSLATION',
          title: `${t.sourceText} → ${t.targetText}`,
          subtitle: `${t.sourceLang} → ${t.targetLang} · ${t.dialect}`,
          actor: actorOf(t.userId, t.sessionKey),
          status: t.sourceClassification,
          createdAt: t.createdAt.toISOString(),
        })),
        ...progressRows.map(p => ({
          id: `lp-${p.id}`,
          module: 'learning' as const,
          action: 'LESSON_PROGRESS',
          title: lessonTitleMap.get(p.lessonId) || `Lesson #${p.lessonId}`,
          subtitle: `Mastery ${p.masteryPercent}% · ${p.xpEarned} XP`,
          actor: actorOf(p.userId, p.sessionKey),
          status: p.status,
          createdAt: p.updatedAt.toISOString(),
        })),
        ...pronAttemptRows.map(p => ({
          id: `pa-${p.id}`,
          module: 'pronunciation' as const,
          action: 'PRONUNCIATION_ATTEMPT',
          title: p.targetText,
          subtitle: p.recognizedText ? `Heard: "${p.recognizedText}" · ${p.wordsPerMinute} WPM` : p.feedbackSummary,
          actor: actorOf(p.userId, p.sessionKey),
          status: p.speechClarityLabel,
          createdAt: p.createdAt.toISOString(),
        })),
        ...vocabItemRows.map(v => ({
          id: `vi-${v.id}`,
          module: 'vocabulary' as const,
          action: 'SAVED_VOCABULARY',
          title: `${v.wordRomanized} ${v.wordMeitei ? `(${v.wordMeitei})` : ''}`.trim(),
          subtitle: `${v.wordEnglish} · ${colNameMap.get(v.collectionId) || 'Collection'} · Mastery ${v.masteryScore}%`,
          actor: actorOf(v.userId, v.sessionKey),
          status: `${v.practiceCount} practices`,
          createdAt: v.createdAt.toISOString(),
        })),
        ...contribRows.map(c => ({
          id: `ctb-${c.id}`,
          module: 'contributions' as const,
          action: c.detectedContributionType || c.contributionType,
          title: c.wordRomanized || c.sentenceText || c.targetEntryCode || c.contributionCode,
          subtitle: `${c.meaning || c.wordEnglish || c.sentenceTranslation || 'Audio contribution'} · ${c.assignedPoints} pts`,
          actor: actorOf(c.userId),
          status: c.status,
          createdAt: c.createdAt.toISOString(),
        })),
        ...feedbackRows.map(f => ({
          id: `fb-${f.id}`,
          module: 'feedback' as const,
          action: f.feedbackType,
          title: f.originalText,
          subtitle: f.suggestedText ? `Suggested: ${f.suggestedText} (${f.sourceModule})` : `${f.sourceModule} · ${f.notes}`,
          actor: actorOf(f.userId, f.sessionKey),
          status: f.status,
          createdAt: f.createdAt.toISOString(),
        })),
        ...auditRows.map(a => ({
          id: `aud-${a.id}`,
          module: 'audit' as const,
          action: a.action,
          title: `${a.entityType}: ${a.entityId}`,
          subtitle: a.details,
          actor: a.actorEmail || 'System',
          status: 'logged',
          createdAt: a.createdAt.toISOString(),
        })),
        ...rewardAuditRows.map(a => ({
          id: `raud-${a.id}`,
          module: 'audit' as const,
          action: a.action,
          title: `${a.entityType}: ${a.entityId}`,
          subtitle: a.details,
          actor: a.actorEmail || 'System',
          status: a.pointsDelta ? `${a.pointsDelta > 0 ? '+' : ''}${a.pointsDelta} pts` : 'logged',
          createdAt: a.createdAt.toISOString(),
        })),
      ]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .filter(item => {
          if (moduleFilter !== 'all' && item.module !== moduleFilter) return false;
          if (!q) return true;
          return (
            item.title.toLowerCase().includes(q) ||
            item.subtitle.toLowerCase().includes(q) ||
            item.actor.toLowerCase().includes(q) ||
            item.action.toLowerCase().includes(q) ||
            item.status.toLowerCase().includes(q)
          );
        })
        .slice(0, 120);

      res.json({
        database: 'PostgreSQL (Cloud SQL)',
        actorRole: actor.role,
        counts: {
          users: userCountRow[0]?.c ?? 0,
          dictionaryWords: dictCountRow[0]?.c ?? 0,
          dictionaryVariants: variantCountRow[0]?.c ?? 0,
          dictionarySentences: sentCountRow[0]?.c ?? 0,
          pronunciationRecords: pronRecCountRow[0]?.c ?? 0,
          audioContributions: audioContribCountRow[0]?.c ?? 0,
          speakers: speakerCountRow[0]?.c ?? 0,
          consents: consentCountRow[0]?.c ?? 0,
          aiChatConversations: chatConvCountRow[0]?.c ?? 0,
          aiChatMessages: aiChatMessageCount,
          voiceAssistantConversations: voiceConvCountRow[0]?.c ?? 0,
          voiceAssistantMessages: voiceMessageCount,
          totalMessages: msgCountRow[0]?.c ?? 0,
          translations: transCountRow[0]?.c ?? 0,
          savedTranslations: savedTransCountRow[0]?.c ?? 0,
          learningCourses: courseCountRow[0]?.c ?? 0,
          learningLessons: lessonCountRow[0]?.c ?? 0,
          learningExercises: exerciseCountRow[0]?.c ?? 0,
          learningProgress: progressCountRow[0]?.c ?? 0,
          quizAttempts: quizCountRow[0]?.c ?? 0,
          pronunciationAttempts: pronAttemptCountRow[0]?.c ?? 0,
          vocabularyCollections: vocabColCountRow[0]?.c ?? 0,
          vocabularyItems: vocabItemCountRow[0]?.c ?? 0,
          contributions: contribCountRow[0]?.c ?? 0,
          contributionAudio: contribAudioCountRow[0]?.c ?? 0,
          feedback: feedbackCountRow[0]?.c ?? 0,
          auditLogs: (auditCountRow[0]?.c ?? 0) + (rewardAuditCountRow[0]?.c ?? 0),
          usageLogs: usageCountRow[0]?.c ?? 0,
        },
        dictionary: {
          words: dictRows,
          variants: variantRows.map(v => ({
            ...v,
            wordRomanized: dictWordMap.get(v.entryId)?.wordRomanized || `Entry #${v.entryId}`,
          })),
          sentences: sentRows,
          pronunciations: pronRecRows.map(p => ({
            ...p,
            wordRomanized: dictWordMap.get(p.entryId)?.wordRomanized || `Entry #${p.entryId}`,
            wordMeitei: dictWordMap.get(p.entryId)?.wordMeitei || '',
          })),
          audioRecordings: audioContribRows.map(a => ({
            ...a,
            speakerCode: speakerMap.get(a.speakerId)?.speakerCode || `Speaker #${a.speakerId}`,
          })),
          speakers: speakerRows,
          consents: consentRows.map(c => ({
            ...c,
            contributionCode: audioContribCodeMap.get(c.contributionId)?.contributionCode || `#${c.contributionId}`,
            transcriptText: audioContribCodeMap.get(c.contributionId)?.transcriptText || '',
            speakerCode: speakerMap.get(c.speakerId)?.speakerCode || `Speaker #${c.speakerId}`,
          })),
        },
        aiChat: {
          conversations: aiChatConvs,
          recentMessages: msgRows
            .filter(m => convRows.some(c => c.id === m.conversationId && c.channel === 'chat'))
            .slice(0, 80),
        },
        voiceAssistant: {
          conversations: voiceConvs,
          recentMessages: msgRows
            .filter(m => convRows.some(c => c.id === m.conversationId && c.channel === 'voice'))
            .slice(0, 80),
        },
        translate: {
          history: transRows.map(t => ({ ...t, actor: actorOf(t.userId, t.sessionKey) })),
          saved: savedTransRows.map(s => ({ ...s, actor: actorOf(s.userId, s.sessionKey) })),
        },
        learning: {
          courses: courseRows,
          lessons: lessonRows,
          exercises: exerciseRows.map(e => ({
            ...e,
            lessonTitle: lessonTitleMap.get(e.lessonId) || `Lesson #${e.lessonId}`,
          })),
          progress: progressRows.map(p => ({
            ...p,
            lessonTitle: lessonTitleMap.get(p.lessonId) || `Lesson #${p.lessonId}`,
            actor: actorOf(p.userId, p.sessionKey),
          })),
          quizAttempts: quizRows.map(qItem => ({
            ...qItem,
            lessonTitle: lessonTitleMap.get(qItem.lessonId) || `Lesson #${qItem.lessonId}`,
            actor: actorOf(qItem.userId, qItem.sessionKey),
          })),
        },
        pronunciation: {
          references: pronRecRows.map(p => ({
            ...p,
            wordRomanized: dictWordMap.get(p.entryId)?.wordRomanized || `Entry #${p.entryId}`,
            wordMeitei: dictWordMap.get(p.entryId)?.wordMeitei || '',
            wordEnglish: dictWordMap.get(p.entryId)?.wordEnglish || '',
          })),
          attempts: pronAttemptRows.map(p => ({ ...p, actor: actorOf(p.userId, p.sessionKey) })),
        },
        vocabulary: {
          collections: vocabColRows.map(c => ({ ...c, actor: actorOf(c.userId, c.sessionKey) })),
          items: vocabItemRows.map(v => ({
            ...v,
            collectionName: colNameMap.get(v.collectionId) || 'Collection',
            actor: actorOf(v.userId, v.sessionKey),
          })),
        },
        contributions: contribRows.map(c => ({
          id: c.id,
          contributionCode: c.contributionCode,
          contributionType: c.contributionType,
          detectedContributionType: c.detectedContributionType,
          wordRomanized: c.wordRomanized,
          wordMeitei: c.wordMeitei,
          wordEnglish: c.wordEnglish,
          sentenceText: c.sentenceText,
          sentenceTranslation: c.sentenceTranslation,
          dialect: c.dialect,
          status: c.status,
          reviewStatus: c.reviewStatus,
          assignedPoints: c.assignedPoints,
          hasAudio: Boolean(c.hasAudio || contribAudioMap.has(c.id)),
          audioStorageKey:
            contribAudioMap.get(c.id)?.originalObjectKey ||
            contribAudioMap.get(c.id)?.opusObjectKey ||
            contribAudioMap.get(c.id)?.flacObjectKey ||
            null,
          combinedStatus: (c.autoVerificationJson as any)?.threeTypeIdentification?.decision?.combinedStatus || '',
          actor: actorOf(c.userId),
          createdAt: c.createdAt.toISOString(),
        })),
        contributionAudio: contribAudioRows.map(a => ({
          ...a,
          storageKey: a.originalObjectKey || a.opusObjectKey || a.flacObjectKey || null,
          durationSeconds: a.durationSec,
          sha256Hash: a.sha256,
          contributionCode: contribCodeMap.get(a.contributionId)?.contributionCode || a.contributionId,
        })),
        userAccounts: allUsers.map(u => {
          const pw = pointsByUser.get(u.id);
          const cw = cashByUser.get(u.id);
          return {
            id: u.id,
            email: u.email,
            displayName: u.displayName,
            roles: rolesByUser.get(u.id) || ['contributor'],
            totalEarnedPoints: pw?.totalEarnedPoints ?? 0,
            approvedPoints: pw?.approvedPoints ?? 0,
            pendingPoints: pw?.pendingPoints ?? 0,
            availableBalanceInr: cw?.availableBalanceInr ?? 0,
            totalPaidInr: cw?.totalPaidInr ?? 0,
            upiIdMasked: cw?.upiIdMasked || null,
            createdAt: u.createdAt.toISOString(),
          };
        }),
        feedback: feedbackRows.map(f => ({ ...f, actor: actorOf(f.userId, f.sessionKey) })),
        usageLogs: usageRows.map(u => ({
          id: u.id,
          endpoint: u.endpoint,
          method: u.method,
          statusCode: u.statusCode,
          latencyMs: u.latencyMs,
          taskType: u.taskType,
          actor: actorOf(u.userId),
          createdAt: u.createdAt.toISOString(),
        })),
        history,
      });
    } catch (err) {
      console.error('[UnifiedAdmin:hub]', err);
      res.status(500).json({ error: 'Failed to load unified database hub.' });
    }
  });

  return router;
}
