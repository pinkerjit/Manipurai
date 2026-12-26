/**
 * SAYOL AI – Phase 5 PostgreSQL Query Layer
 * Reuses existing users, dictionary_entries, audio_contributions, usage_logs, and audit_logs.
 * Uses lazy idempotent seeding (never connects or seeds on module load).
 */

import { and, desc, eq, isNull, or } from 'drizzle-orm';
import { db } from './index.ts';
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
  audioContributions,
  auditLogs,
} from './schema.ts';
import { computeLearningStats } from '../server/phase5Adapters.ts';

function wrapDbError(context: string, error: unknown): never {
  console.error(`[DB:P5:${context}]`, error);
  throw new Error('Database operation failed. Please try again later.', { cause: error });
}

let _p5SeedPromise: Promise<void> | null = null;

export async function ensurePhase5Seeded() {
  if (_p5SeedPromise) return _p5SeedPromise;
  _p5SeedPromise = (async () => {
    try {
      const existing = await db.select({ id: learningCourses.id }).from(learningCourses).limit(1);
      if (existing.length > 0) return;

      const courseSeeds = [
        {
          slug: 'greetings-foundations',
          title: 'Essential Manipuri Greetings',
          category: 'Beginner',
          level: 'Beginner',
          description: 'Master polite greetings, gratitude, and everyday Meitei Mayek expressions grounded in verified dictionary entries.',
          badgeName: 'Warm Greeting Badge',
          estimatedMinutes: 12,
          orderIndex: 1,
        },
        {
          slug: 'daily-conversation-core',
          title: 'Daily Imphal Conversation',
          category: 'Daily conversation',
          level: 'Beginner',
          description: 'Short spoken dialogues for home, market, and welcoming friends with Romanized and Meitei Mayek dual scripts.',
          badgeName: 'Daily Speaker Badge',
          estimatedMinutes: 15,
          orderIndex: 2,
        },
        {
          slug: 'meitei-mayek-literacy',
          title: 'Reading & Writing Meitei Mayek',
          category: 'Reading',
          level: 'Intermediate',
          description: 'Connect verified spoken words to their canonical Meitei Mayek orthography and pronunciation IPA.',
          badgeName: 'Mayek Reader Badge',
          estimatedMinutes: 18,
          orderIndex: 3,
        },
        {
          slug: 'grammar-sentence-order',
          title: 'Manipuri SOV Sentence Structure',
          category: 'Grammar',
          level: 'Intermediate',
          description: 'Build natural Subject-Object-Verb Manipuri sentences and understand key descriptive modifiers.',
          badgeName: 'Sentence Builder Badge',
          estimatedMinutes: 20,
          orderIndex: 4,
        },
        {
          slug: 'listening-speaking-dialects',
          title: 'Listening & Regional Expressions',
          category: 'Listening',
          level: 'Advanced',
          description: 'Recognize Standard Imphal, Thoubal, and Bishnupur phrasing differences respectfully without losing dialect identity.',
          badgeName: 'Dialect Listener Badge',
          estimatedMinutes: 20,
          orderIndex: 5,
        },
      ];

      for (const cs of courseSeeds) {
        await db.insert(learningCourses).values(cs).onConflictDoNothing();
      }

      const allCourses = await db.select().from(learningCourses);
      const courseBySlug = new Map(allCourses.map(c => [c.slug, c.id]));

      const lessonSeeds = [
        {
          courseSlug: 'greetings-foundations',
          slug: 'lesson-khurumjari',
          title: 'Polite Greetings & Gratitude',
          lessonType: 'vocabulary',
          summary: 'Learn Khurumjari (Hello) and Thagatchari (Thank you) in both Romanized Manipuri and Meitei Mayek.',
          contentMarkdown:
            'In Manipuri (Meiteilon), **Khurumjari** (`ꯈꯨꯔꯨꯝꯖꯔꯤ`) conveys warmth, humility, and respect when meeting someone. To express sincere thanks, say **Thagatchari** (`ꯊꯥꯒꯠꯆꯔꯤ`).\n\nBoth words are verified entries in the SAYOL AI dictionary with IPA pronunciation guidance.',
          dictionaryEntryCodes: ['dict_001', 'dict_002'],
          xpReward: 40,
          orderIndex: 1,
        },
        {
          courseSlug: 'greetings-foundations',
          slug: 'lesson-yamna-fajei',
          title: 'Describing Beauty & Intensity',
          lessonType: 'vocabulary',
          summary: 'Combine Yamna (very/extremely) with Fajei (beautiful) to form expressive everyday compliments.',
          contentMarkdown:
            'Use **Yamna** (`ꯌꯥꯝꯅ`) before descriptive words to intensify meaning—just like "very" in English.\n\nExample: *Loktak pat yamna fajei.* ("Loktak Lake is very beautiful.")',
          dictionaryEntryCodes: ['dict_003', 'dict_004'],
          xpReward: 40,
          orderIndex: 2,
        },
        {
          courseSlug: 'daily-conversation-core',
          slug: 'lesson-introducing-self',
          title: 'Saying Where You Live',
          lessonType: 'conversation',
          summary: 'Practice introducing your group and hometown using verified everyday sentence patterns.',
          contentMarkdown:
            '**Eikhoi Manipurda leijei** means "We live in Manipur." Notice the verb **leijei** (live/reside) sits at the end of the clause—typical of Manipuri SOV order.',
          dictionaryEntryCodes: ['dict_001', 'dict_002', 'dict_003'],
          xpReward: 50,
          orderIndex: 1,
        },
        {
          courseSlug: 'meitei-mayek-literacy',
          slug: 'lesson-dual-script-match',
          title: 'Matching Romanized & Meitei Mayek',
          lessonType: 'reading',
          summary: 'Recognize verified Meitei Mayek words alongside their Romanized spelling and pronunciation.',
          contentMarkdown:
            'Romanized Manipuri and **Meitei Mayek** (`ꯃꯤꯇꯩ ꯃꯌꯦꯛ`) are two scripts for the same Manipuri language. Always preserve authentic orthography rather than forcing informal spellings.',
          dictionaryEntryCodes: ['dict_001', 'dict_002', 'dict_004'],
          xpReward: 50,
          orderIndex: 1,
        },
        {
          courseSlug: 'grammar-sentence-order',
          slug: 'lesson-sov-basics',
          title: 'Building Natural SOV Sentences',
          lessonType: 'grammar',
          summary: 'Arrange Subject, Object/Location, and Verb cleanly using verified vocabulary tokens.',
          contentMarkdown:
            'Unlike English (Subject-Verb-Object), Manipuri places the verb at the end: **Subject + Location/Object + Verb**.\n\nPractice arranging *Eikhoi* + *Manipurda* + *leijei*.',
          dictionaryEntryCodes: ['dict_003', 'dict_004'],
          xpReward: 60,
          orderIndex: 1,
        },
      ];

      for (const ls of lessonSeeds) {
        const courseId = courseBySlug.get(ls.courseSlug);
        if (!courseId) continue;
        await db
          .insert(learningLessons)
          .values({
            courseId,
            slug: ls.slug,
            title: ls.title,
            lessonType: ls.lessonType,
            summary: ls.summary,
            contentMarkdown: ls.contentMarkdown,
            dictionaryEntryCodes: ls.dictionaryEntryCodes,
            xpReward: ls.xpReward,
            orderIndex: ls.orderIndex,
          })
          .onConflictDoNothing();
      }

      const allLessons = await db.select().from(learningLessons);
      const lessonBySlug = new Map(allLessons.map(l => [l.slug, l.id]));

      const exerciseSeeds = [
        {
          lessonSlug: 'lesson-khurumjari',
          exerciseType: 'flashcard',
          prompt: 'Khurumjari',
          promptSubtext: 'ꯈꯨꯔꯨꯝꯖꯔꯤ  ·  /kʰu.ɾum.ɟə.ɾi/',
          optionsJson: [],
          correctAnswer: 'Hello / Respectful greeting',
          explanation: 'Verified dictionary entry dict_001 — standard respectful greeting.',
          dictionaryEntryCode: 'dict_001',
          orderIndex: 1,
        },
        {
          lessonSlug: 'lesson-khurumjari',
          exerciseType: 'multiple_choice',
          prompt: 'Which Manipuri expression means "Thank you"?',
          promptSubtext: 'Select the verified polite gratitude expression.',
          optionsJson: ['Khurumjari', 'Thagatchari', 'Yamna', 'Fajei'],
          correctAnswer: 'Thagatchari',
          explanation: 'Thagatchari (ꯊꯥꯒꯠꯆꯔꯤ) expresses sincere gratitude (dict_002).',
          dictionaryEntryCode: 'dict_002',
          orderIndex: 2,
        },
        {
          lessonSlug: 'lesson-khurumjari',
          exerciseType: 'fill_blank',
          prompt: '______, eikhoi Manipurda leijei.',
          promptSubtext: 'Fill in the respectful greeting to begin the sentence.',
          optionsJson: ['Khurumjari', 'Yamna', 'Fajei'],
          correctAnswer: 'Khurumjari',
          explanation: 'Open a polite conversation with Khurumjari.',
          dictionaryEntryCode: 'dict_001',
          orderIndex: 3,
        },
        {
          lessonSlug: 'lesson-yamna-fajei',
          exerciseType: 'multiple_choice',
          prompt: 'What does "Yamna" mean before a descriptive word?',
          promptSubtext: 'Example: Patshe yamna fajei.',
          optionsJson: ['Very / Extremely', 'Goodbye', 'Yesterday', 'Small'],
          correctAnswer: 'Very / Extremely',
          explanation: 'Yamna (ꯌꯥꯝꯅ) intensifies adjectives like fajei (beautiful).',
          dictionaryEntryCode: 'dict_003',
          orderIndex: 1,
        },
        {
          lessonSlug: 'lesson-yamna-fajei',
          exerciseType: 'translation',
          prompt: 'Translate "Very beautiful" into Romanized Manipuri.',
          promptSubtext: 'Use verified vocabulary words.',
          optionsJson: [],
          correctAnswer: 'Yamna fajei',
          explanation: 'Yamna (very) + fajei (beautiful).',
          dictionaryEntryCode: 'dict_004',
          orderIndex: 2,
        },
        {
          lessonSlug: 'lesson-introducing-self',
          exerciseType: 'sentence_build',
          prompt: 'Build: "We live in Manipur"',
          promptSubtext: 'Choose the correct SOV order.',
          optionsJson: ['Eikhoi Manipurda leijei', 'Manipurda leijei eikhoi', 'Leijei eikhoi Manipurda'],
          correctAnswer: 'Eikhoi Manipurda leijei',
          explanation: 'Manipuri places the verb "leijei" at the end of the clause.',
          dictionaryEntryCode: 'dict_001',
          orderIndex: 1,
        },
        {
          lessonSlug: 'lesson-dual-script-match',
          exerciseType: 'multiple_choice',
          prompt: 'Match ꯊꯥꯒꯠꯆꯔꯤ to its Romanized Manipuri form.',
          promptSubtext: 'Dual-script literacy check',
          optionsJson: ['Khurumjari', 'Thagatchari', 'Yamna', 'Leijei'],
          correctAnswer: 'Thagatchari',
          explanation: 'ꯊꯥꯒꯠꯆꯔꯤ is the canonical Meitei Mayek spelling of Thagatchari.',
          dictionaryEntryCode: 'dict_002',
          orderIndex: 1,
        },
        {
          lessonSlug: 'lesson-sov-basics',
          exerciseType: 'multiple_choice',
          prompt: 'Where does the main verb typically sit in a Manipuri sentence?',
          promptSubtext: 'Core grammar check',
          optionsJson: ['At the beginning', 'In the middle', 'At the end (SOV)', 'It is always omitted'],
          correctAnswer: 'At the end (SOV)',
          explanation: 'Manipuri follows Subject-Object-Verb (SOV) sentence order.',
          dictionaryEntryCode: 'dict_003',
          orderIndex: 1,
        },
      ];

      for (const ex of exerciseSeeds) {
        const lessonId = lessonBySlug.get(ex.lessonSlug);
        if (!lessonId) continue;
        await db.insert(learningExercises).values({
          lessonId,
          exerciseType: ex.exerciseType,
          prompt: ex.prompt,
          promptSubtext: ex.promptSubtext,
          optionsJson: ex.optionsJson,
          correctAnswer: ex.correctAnswer,
          explanation: ex.explanation,
          dictionaryEntryCode: ex.dictionaryEntryCode,
          orderIndex: ex.orderIndex,
        });
      }

      // Seed one sample open community feedback entry (separate training consent = false)
      await db.insert(languageFeedback).values({
        sourceModule: 'dictionary',
        entityId: 'dict_001',
        originalText: 'Khurumjari',
        suggestedText: 'Khurumjaree (common informal phonetic variant)',
        feedbackType: 'wrong_dialect',
        dialect: 'Thoubal Variety',
        notes: 'Please note regional spelling variant in alternative spellings without changing standard form.',
        allowTrainingConsent: false,
        status: 'open',
      });
    } catch (err) {
      console.error('Phase 5 seed error:', err);
      _p5SeedPromise = null;
    }
  })();
  return _p5SeedPromise;
}

export async function getOwnerFilter(userId: number | null, sessionKey: string) {
  return { userId, sessionKey };
}

export async function getDashboardSnapshot(userId: number | null, sessionKey: string) {
  try {
    const scopeConv = userId ? eq(conversations.userId, userId) : eq(conversations.sessionKey, sessionKey);
    const scopeTrans = userId ? eq(translationHistory.userId, userId) : eq(translationHistory.sessionKey, sessionKey);
    const scopeVocab = userId ? eq(vocabularyItems.userId, userId) : eq(vocabularyItems.sessionKey, sessionKey);
    const scopeProg = userId ? eq(learningProgress.userId, userId) : eq(learningProgress.sessionKey, sessionKey);
    const scopeQuiz = userId ? eq(quizAttempts.userId, userId) : eq(quizAttempts.sessionKey, sessionKey);

    const [
      dictRows,
      recentConvs,
      recentTrans,
      savedVocab,
      progRows,
      quizRows,
      audioRows,
      feedbackRows,
    ] = await Promise.all([
      db.select().from(dictionaryEntries).where(and(eq(dictionaryEntries.status, 'published'), isNull(dictionaryEntries.deletedAt))).limit(6),
      db.select().from(conversations).where(and(scopeConv, isNull(conversations.deletedAt))).orderBy(desc(conversations.updatedAt)).limit(5),
      db.select().from(translationHistory).where(scopeTrans).orderBy(desc(translationHistory.createdAt)).limit(5),
      db.select().from(vocabularyItems).where(scopeVocab).orderBy(desc(vocabularyItems.createdAt)).limit(6),
      db.select().from(learningProgress).where(scopeProg),
      db.select().from(quizAttempts).where(scopeQuiz),
      db.select({ id: audioContributions.id, status: audioContributions.status, contributionCode: audioContributions.contributionCode, transcriptText: audioContributions.transcriptText, createdAt: audioContributions.createdAt })
        .from(audioContributions)
        .where(isNull(audioContributions.deletedAt))
        .orderBy(desc(audioContributions.createdAt))
        .limit(4),
      db.select({ id: languageFeedback.id, status: languageFeedback.status, feedbackType: languageFeedback.feedbackType }).from(languageFeedback).limit(20),
    ]);

    const learningStats = computeLearningStats(progRows, quizRows);

    return {
      dailyVocabulary: dictRows.slice(0, 3),
      recentConversations: recentConvs,
      recentTranslations: recentTrans,
      savedVocabularyCount: savedVocab.length,
      savedVocabularyPreview: savedVocab,
      learningStats,
      contributionActivity: {
        recentAudio: audioRows,
        totalFeedbackOpen: feedbackRows.filter(f => f.status === 'open').length,
      },
    };
  } catch (err) {
    wrapDbError('getDashboardSnapshot', err);
  }
}

export async function listUserConversations(userId: number | null, sessionKey: string) {
  try {
    const scope = userId ? eq(conversations.userId, userId) : eq(conversations.sessionKey, sessionKey);
    return await db
      .select()
      .from(conversations)
      .where(and(scope, isNull(conversations.deletedAt)))
      .orderBy(desc(conversations.pinned), desc(conversations.updatedAt));
  } catch (err) {
    wrapDbError('listUserConversations', err);
  }
}

export async function getConversationWithMessages(conversationId: number, userId: number | null, sessionKey: string) {
  try {
    const scope = userId ? eq(conversations.userId, userId) : eq(conversations.sessionKey, sessionKey);
    const [conv] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), scope, isNull(conversations.deletedAt)));
    if (!conv) return null;

    const msgs = await db
      .select()
      .from(conversationMessages)
      .where(eq(conversationMessages.conversationId, conv.id))
      .orderBy(conversationMessages.createdAt);

    const msgIds = msgs.map(m => m.id);
    const refs = msgIds.length > 0
      ? await db.select().from(aiResponseReferences).where(or(...msgIds.map(id => eq(aiResponseReferences.messageId, id))))
      : [];

    const refsByMsg = new Map<number, typeof refs>();
    for (const r of refs) {
      const arr = refsByMsg.get(r.messageId) || [];
      arr.push(r);
      refsByMsg.set(r.messageId, arr);
    }

    return {
      conversation: conv,
      messages: msgs.map(m => ({ ...m, references: refsByMsg.get(m.id) || [] })),
    };
  } catch (err) {
    wrapDbError('getConversationWithMessages', err);
  }
}

export async function listLearningCatalog(userId: number | null, sessionKey: string) {
  try {
    const scopeProg = userId ? eq(learningProgress.userId, userId) : eq(learningProgress.sessionKey, sessionKey);
    const scopeQuiz = userId ? eq(quizAttempts.userId, userId) : eq(quizAttempts.sessionKey, sessionKey);
    const [courses, lessons, progRows, quizRows] = await Promise.all([
      db.select().from(learningCourses).where(eq(learningCourses.published, true)).orderBy(learningCourses.orderIndex),
      db.select().from(learningLessons).where(eq(learningLessons.published, true)).orderBy(learningLessons.orderIndex),
      db.select().from(learningProgress).where(scopeProg),
      db.select().from(quizAttempts).where(scopeQuiz),
    ]);

    const progMap = new Map(progRows.map(p => [p.lessonId, p]));
    return {
      courses: courses.map(c => ({
        ...c,
        lessons: lessons
          .filter(l => l.courseId === c.id)
          .map(l => ({
            ...l,
            progress: progMap.get(l.id) || { status: 'not_started', masteryPercent: 0, xpEarned: 0 },
          })),
      })),
      stats: computeLearningStats(progRows, quizRows),
    };
  } catch (err) {
    wrapDbError('listLearningCatalog', err);
  }
}

export async function getLessonDetail(slug: string, userId: number | null, sessionKey: string) {
  try {
    const [lesson] = await db.select().from(learningLessons).where(eq(learningLessons.slug, slug));
    if (!lesson) return null;
    const [exercises, progRows] = await Promise.all([
      db.select().from(learningExercises).where(eq(learningExercises.lessonId, lesson.id)).orderBy(learningExercises.orderIndex),
      db
        .select()
        .from(learningProgress)
        .where(
          and(
            eq(learningProgress.lessonId, lesson.id),
            userId ? eq(learningProgress.userId, userId) : eq(learningProgress.sessionKey, sessionKey)
          )
        ),
    ]);
    return {
      lesson,
      exercises,
      progress: progRows[0] || { status: 'not_started', masteryPercent: 0, xpEarned: 0 },
    };
  } catch (err) {
    wrapDbError('getLessonDetail', err);
  }
}

export async function getOrCreateProfileData(userId: number) {
  try {
    await db.insert(userPreferences).values({ userId }).onConflictDoNothing();
    await db.insert(notificationPreferences).values({ userId }).onConflictDoNothing();
    const [[user], [prefs], [notifs]] = await Promise.all([
      db.select({ id: users.id, uid: users.uid, email: users.email, displayName: users.displayName, avatarUrl: users.avatarUrl, points: users.points, createdAt: users.createdAt }).from(users).where(eq(users.id, userId)),
      db.select().from(userPreferences).where(eq(userPreferences.userId, userId)),
      db.select().from(notificationPreferences).where(eq(notificationPreferences.userId, userId)),
    ]);
    return { user, preferences: prefs, notifications: notifs };
  } catch (err) {
    wrapDbError('getOrCreateProfileData', err);
  }
}

export async function getAdminPhase5Overview() {
  try {
    const [fb, revs, courses, lessons, auds, logs, convCountRows] = await Promise.all([
      db.select().from(languageFeedback).orderBy(desc(languageFeedback.createdAt)).limit(50),
      db.select().from(feedbackReviews).orderBy(desc(feedbackReviews.createdAt)).limit(50),
      db.select().from(learningCourses),
      db.select().from(learningLessons),
      db.select({ id: audioContributions.id, status: audioContributions.status }).from(audioContributions).where(isNull(audioContributions.deletedAt)),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(30),
      db.select({ id: conversations.id }).from(conversations).where(isNull(conversations.deletedAt)),
    ]);
    return {
      metrics: {
        totalFeedback: fb.length,
        openFeedback: fb.filter(f => f.status === 'open').length,
        trainingConsentedFeedback: fb.filter(f => f.allowTrainingConsent).length,
        totalCourses: courses.length,
        totalLessons: lessons.length,
        totalConversations: convCountRows.length,
        totalAudioSubmissions: auds.length,
      },
      feedback: fb,
      reviews: revs,
      courses,
      lessons,
      auditLogs: logs,
    };
  } catch (err) {
    wrapDbError('getAdminPhase5Overview', err);
  }
}

export async function getUnifiedHistory(userId: number | null, sessionKey: string) {
  try {
    const scopeConv = userId ? eq(conversations.userId, userId) : eq(conversations.sessionKey, sessionKey);
    const scopeTrans = userId ? eq(translationHistory.userId, userId) : eq(translationHistory.sessionKey, sessionKey);
    const scopePron = userId ? eq(pronunciationAttempts.userId, userId) : eq(pronunciationAttempts.sessionKey, sessionKey);
    const scopeFb = userId ? eq(languageFeedback.userId, userId) : eq(languageFeedback.sessionKey, sessionKey);

    const [convs, trans, prons, fbs] = await Promise.all([
      db.select().from(conversations).where(and(scopeConv, isNull(conversations.deletedAt))).orderBy(desc(conversations.updatedAt)).limit(25),
      db.select().from(translationHistory).where(scopeTrans).orderBy(desc(translationHistory.createdAt)).limit(25),
      db.select().from(pronunciationAttempts).where(scopePron).orderBy(desc(pronunciationAttempts.createdAt)).limit(25),
      db.select().from(languageFeedback).where(scopeFb).orderBy(desc(languageFeedback.createdAt)).limit(25),
    ]);
    return { conversations: convs, translations: trans, pronunciationAttempts: prons, feedback: fbs };
  } catch (err) {
    wrapDbError('getUnifiedHistory', err);
  }
}
