/**
 * SAYOL AI – Full Stack Server
 * Express API Backend with integrated Vite dev middleware,
 * Manipuri language intelligence endpoints, audio verification,
 * and AI training pipeline controllers.
 */

import express from 'express';
import path from 'path';
import fs from 'fs';
import fsp from 'fs/promises';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import {
  initialUsers,
  initialDictionary,
  initialSentences,
  initialPhrases,
  initialSubmissions,
  initialDatasets,
  initialModels,
  initialTrainingJobs,
  initialAuditLogs,
} from './src/data/database';
import {
  romanToMeiteiMayek,
  meiteiMayekToRoman,
  detectScript,
  generateIPA,
  calculateSimilarity,
  assessAudioQuality,
  MANIPURI_DIALECTS,
  VERIFIED_LEXICON,
} from './src/utils/linguistics';
import {
  User,
  DictionaryEntry,
  SentenceEntry,
  PhraseEntry,
  Submission,
  DatasetVersion,
  ModelRegistryItem,
  TrainingJob,
  AuditLog,
  TranslationRecord,
} from './src/types';
import {
  DICTIONARY_VERSIONS,
  DictionaryVersionRecord,
} from './src/utils/knowledgeEngine';
import { KnowledgeApiRuntime, resolveWithRetrievalPriority } from './src/server/knowledgeApiCore';
import { createUnifiedApiRouter } from './src/server/unifiedApiRouter';
import { createVoiceStudioRouter } from './src/server/voiceStudioRouter';
import { createPhase5Router } from './src/server/phase5Router';
import { createStorageUploadRouter } from './src/server/storageUploadRouter';
import { createRewardsRouter } from './src/server/rewardsRouter';
import {
  createUnifiedAdminRouter,
  persistAdminAudioToDb,
  persistAdminSentenceToDb,
  persistAdminWordToDb,
} from './src/server/unifiedAdminRouter';
import { createVoiceDataEngineRouter } from './src/server/voiceDataEngineRouter';
import { createVoiceCompressionRouter } from './src/server/voiceCompressionRouter';
import { isGcsConfigured, readUnifiedAudioObjectToTemp, storeUnifiedAudioObject } from './src/server/gcsStorageProvider';
import { db } from './src/db/index.ts';
import {
  audioContributions,
  dictionaryEntries as pgDictEntries,
  sentences as pgSentences,
} from './src/db/schema.ts';
import { desc, isNull } from 'drizzle-orm';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// In-Memory Database Stores (stateful across session)
const users: User[] = [...initialUsers];
let dictionary: DictionaryEntry[] = [...initialDictionary];
let sentences: SentenceEntry[] = [...initialSentences];
let phrases: PhraseEntry[] = [...initialPhrases];
const submissions: Submission[] = [...initialSubmissions];
const datasets: DatasetVersion[] = [...initialDatasets];
const models: ModelRegistryItem[] = [...initialModels];
const trainingJobs: TrainingJob[] = [...initialTrainingJobs];
const auditLogs: AuditLog[] = [...initialAuditLogs];
const translationHistory: TranslationRecord[] = [
  {
    id: 'tr_01',
    sourceText: 'Good morning, how are you?',
    sourceScript: 'english',
    targetScript: 'meitei_mayek',
    translatedText: 'ꯑꯌꯨꯛꯀꯤ ꯈꯨꯔꯨꯝꯖꯔꯤ, ꯀꯔꯤ ꯇꯧꯔꯤ?',
    modelType: 'sayol_v1_fine_tuned',
    confidence: 0.94,
    timestamp: '2026-02-14T08:30:00Z',
  },
  {
    id: 'tr_02',
    sourceText: 'Eikhoi Manipurda leijei',
    sourceScript: 'romanized',
    targetScript: 'english',
    translatedText: 'We reside in Manipur.',
    modelType: 'baseline_ai',
    confidence: 0.91,
    timestamp: '2026-02-14T09:12:00Z',
  },
];

// Centralized Knowledge Engine State
let activeDictionaryVersion = 'DICT-v2.1.0';
const dictionaryVersions: DictionaryVersionRecord[] = DICTIONARY_VERSIONS.map(v => ({ ...v }));
const knowledgeConfig = {
  enabledFeatures: {
    chatbot: true,
    english_to_manipuri: true,
    manipuri_to_english: true,
    writing_assistant: true,
    tts_pronunciation: true,
    stt_adaptation: true,
  } as Record<string, boolean>,
  retrievalPriority: 'exact_first',
  requireHighConfidence: true,
};
const knowledgeMetrics = {
  totalGroundingQueries: 1482,
  userReportsCount: 0,
};
const userFeedbacks: {
  id: string;
  sourceText: string;
  targetText: string;
  suggestedCorrection?: string;
  reason: string;
  status: 'pending' | 'accepted' | 'dismissed';
  createdAt: string;
}[] = [];

// Unified Manipuri Language Knowledge API Runtime
const knowledgeRuntime = new KnowledgeApiRuntime(
  () => dictionary,
  () => phrases,
  () => sentences,
  () => submissions,
  () => activeDictionaryVersion
);
// Seed an initial baseline backup snapshot for reliability
knowledgeRuntime.createBackup('Initial baseline DICT-v2.1.0', 'System Bootstrap');

async function bootstrap() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  // Request logger & security headers
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    next();
  });

  // Helper for adding audit logs
  function addAudit(action: string, entityType: string, entityId: string, details: string, user: { id: string; name: string }) {
    auditLogs.unshift({
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      userId: user.id,
      userName: user.name,
      action,
      entityType,
      entityId,
      details,
      ip: '127.0.0.1',
    });
  }

  // ==========================================
  // AUTHENTICATION ENDPOINTS
  // ==========================================

  app.post('/api/auth/login', (req, res) => {
    const { email } = req.body;
    const user = users.find(u => u.email.toLowerCase() === (email || '').toLowerCase()) || users[0];
    res.json({
      success: true,
      user,
      token: `token_${user.id}_${Date.now()}`,
    });
  });

  app.post('/api/auth/register', (req, res) => {
    const { email, name, role = 'contributor', dialect = 'Imphal Central Standard', bio } = req.body;
    if (!email || !name) {
      return res.status(400).json({ error: 'Email and Name are required.' });
    }

    const existing = users.find(u => u.email.toLowerCase() === email.toLowerCase());
    if (existing) {
      return res.status(400).json({ error: 'A user with this email already exists.' });
    }

    const newUser: User = {
      id: `usr_${Date.now()}`,
      email,
      name,
      role: role as any,
      dialect,
      bio: bio || 'Language enthusiast contributing to Sayol AI.',
      contributionsCount: 0,
      approvedCount: 0,
      points: 50, // welcome bonus
      badges: ['New Contributor'],
      createdAt: new Date().toISOString(),
    };

    users.push(newUser);
    addAudit('USER_REGISTER', 'User', newUser.id, `New user ${name} registered with role ${role}`, newUser);
    res.json({ success: true, user: newUser, token: `token_${newUser.id}` });
  });

  app.get('/api/auth/me', (req, res) => {
    // Current active user simulation
    const user = users[0]; // defaults to admin for demo rich access
    res.json({ user, usersList: users });
  });

  // ==========================================
  // DICTIONARY ENDPOINTS
  // ==========================================

  app.get('/api/dictionary', (req, res) => {
    const { search = '', category = '', partOfSpeech = '', dialect = '', page = '1', limit = '20' } = req.query;
    const query = String(search).trim().toLowerCase();

    let results = dictionary.filter(item => {
      if (category && item.category !== category) return false;
      if (partOfSpeech && item.partOfSpeech !== partOfSpeech) return false;
      if (dialect && item.dialect !== dialect) return false;

      if (!query) return true;
      return (
        item.wordEnglish.toLowerCase().includes(query) ||
        item.wordRomanized.toLowerCase().includes(query) ||
        item.wordMeitei.includes(query) ||
        item.meaning.toLowerCase().includes(query) ||
        item.alternativeSpellings.some(alt => alt.toLowerCase().includes(query)) ||
        item.synonyms.some(syn => syn.toLowerCase().includes(query))
      );
    });

    const pageNum = parseInt(page as string, 10) || 1;
    const limitNum = parseInt(limit as string, 10) || 20;
    const startIndex = (pageNum - 1) * limitNum;
    const paginated = results.slice(startIndex, startIndex + limitNum);

    res.json({
      total: results.length,
      page: pageNum,
      totalPages: Math.ceil(results.length / limitNum),
      data: paginated,
    });
  });

  app.get('/api/dictionary/search', (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    if (!q) return res.json({ matches: [], suggestions: [] });

    const matches = dictionary.filter(
      item =>
        item.wordEnglish.toLowerCase().includes(q) ||
        item.wordRomanized.toLowerCase().includes(q) ||
        item.wordMeitei.includes(q)
    );

    const suggestions = matches.slice(0, 5).map(m => ({
      id: m.id,
      wordRomanized: m.wordRomanized,
      wordMeitei: m.wordMeitei,
      wordEnglish: m.wordEnglish,
      category: m.category,
    }));

    res.json({ matches, suggestions });
  });

  app.get('/api/dictionary/word-of-the-day', (req, res) => {
    const published = dictionary.filter(d => d.status === 'published');
    const dayIndex = Math.floor(Date.now() / (1000 * 60 * 60 * 24)) % published.length;
    res.json({ wordOfTheDay: published[dayIndex] || dictionary[0] });
  });

  app.get('/api/dictionary/sentences', (req, res) => {
    const published = sentences.filter(s => s.status === 'published');
    res.json({ sentences: published });
  });

  app.get('/api/dictionary/pronunciation', (req, res) => {
    const q = String(req.query.q || req.query.text || '').trim();
    if (!q) return res.status(400).json({ error: 'Query parameter "q" is required.' });
    const resolved = resolveWithRetrievalPriority(q, knowledgeRuntime.getIndexes(), activeDictionaryVersion);
    const romanized =
      resolved.detectedScript === 'meitei_mayek'
        ? meiteiMayekToRoman(q)
        : resolved.primary.romanizedManipuri;
    res.json({
      query: q,
      dictionaryVersion: activeDictionaryVersion,
      retrievalTier: resolved.tierUsed,
      verificationStatus: resolved.primary.verificationStatus,
      entryId: resolved.primary.entryId,
      romanizedManipuri: romanized,
      meiteiMayek: resolved.primary.meiteiMayek,
      ipa: resolved.primary.ipa || generateIPA(romanized),
      dialect: resolved.primary.dialect,
      alternativeSpellings: resolved.primary.alternativeSpellings,
      approvedPronunciationReferences: resolved.primary.approvedPronunciationReferences,
      voiceCloningAllowed: false,
      note: 'Community recordings are never used as cloned voices without separate explicit speaker consent.',
    });
  });

  app.get('/api/dictionary/:id', (req, res) => {
    const item = dictionary.find(d => d.id === req.params.id);
    if (!item) return res.status(404).json({ error: 'Entry not found' });
    res.json(item);
  });

  // ==========================================
  // CONTRIBUTIONS & SUBMISSION WORKFLOW
  // ==========================================

  app.get('/api/contributions', (req, res) => {
    const { status, type, contributorId } = req.query;
    let list = [...submissions];

    if (status && status !== 'all') {
      list = list.filter(s => s.status === status);
    }
    if (type && type !== 'all') {
      list = list.filter(s => s.type === type);
    }
    if (contributorId) {
      list = list.filter(s => s.contributor.id === contributorId);
    }

    res.json({
      total: list.length,
      submissions: list,
    });
  });

  app.post('/api/contributions/submit', async (req, res) => {
    const { type, payload, contributor } = req.body;
    if (!type || !payload) {
      return res.status(400).json({ error: 'Type and payload are required.' });
    }

    if (!payload.licenseAgreement) {
      return res.status(400).json({ error: 'Contributor must accept the licensing and consent terms.' });
    }

    // Automatic transliteration fill if only one script provided
    if (payload.romanized && !payload.meiteiMayek) {
      payload.meiteiMayek = romanToMeiteiMayek(payload.romanized);
    } else if (payload.meiteiMayek && !payload.romanized) {
      payload.romanized = meiteiMayekToRoman(payload.meiteiMayek);
    }

    if (payload.audioDataUrl || (typeof payload.audioUrl === 'string' && payload.audioUrl.startsWith('data:audio/'))) {
      const storedUrl = await persistAdminAudioInput(payload.audioUrl, payload.audioDataUrl).catch(() => undefined);
      if (storedUrl) {
        payload.audioUrl = storedUrl;
      }
      delete payload.audioDataUrl;
    }

    // Duplicate detection against existing dictionary & sentences
    let duplicateScore = 0;
    let isDuplicatePotential = false;
    let duplicateMatchId: string | undefined = undefined;

    if (type === 'word' && payload.romanized) {
      for (const d of dictionary) {
        const sim = calculateSimilarity(payload.romanized, d.wordRomanized);
        if (sim > duplicateScore) {
          duplicateScore = sim;
          if (sim > 0.85) {
            isDuplicatePotential = true;
            duplicateMatchId = d.id;
          }
        }
      }
    }

    // Audio Quality assessment if audio attached
    let audioQualityScore = 95;
    const warnings: string[] = [];

    if (type === 'audio' || payload.audioUrl) {
      const assessment = assessAudioQuality({
        durationSeconds: payload.audioDuration || 2.5,
        noiseLevelDb: payload.noiseLevelDb || -45,
        silenceRatio: payload.silenceRatio || 0.1,
        clippingDetected: !!payload.clippingDetected,
      });
      audioQualityScore = assessment.qualityScore;
      warnings.push(...assessment.warnings);
    }

    const currentContributor = contributor || {
      id: 'usr_contrib_01',
      name: 'Sanatomba Meitei',
      email: 'contributor@sayol.ai',
      role: 'contributor',
    };

    const newSub: Submission = {
      id: `sub_${Date.now()}`,
      type: type as any,
      status: 'pending',
      title: `${type.toUpperCase()} Submission: ${payload.romanized || payload.english || 'Audio Contribution'}`,
      contributor: currentContributor,
      payload,
      qualityReport: {
        duplicateScore: Number(duplicateScore.toFixed(2)),
        isDuplicatePotential,
        duplicateMatchId,
        audioQualityScore,
        warnings,
      },
      reviewNotes: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    submissions.unshift(newSub);

    // Update contributor stats
    const userObj = users.find(u => u.id === currentContributor.id);
    if (userObj) {
      userObj.contributionsCount += 1;
      userObj.points += 15;
    }

    addAudit(
      'SUBMISSION_CREATE',
      'Submission',
      newSub.id,
      `User ${currentContributor.name} submitted a new ${type}`,
      currentContributor
    );

    res.json({
      success: true,
      submission: newSub,
      message: 'Submission successfully received and queued for review.',
    });
  });

  app.get('/api/contributions/leaderboard', (req, res) => {
    const sorted = [...users].sort((a, b) => b.points - a.points);
    res.json({
      leaderboard: sorted.map((u, idx) => ({
        rank: idx + 1,
        id: u.id,
        name: u.name,
        avatarUrl: u.avatarUrl,
        points: u.points,
        contributionsCount: u.contributionsCount,
        approvedCount: u.approvedCount,
        dialect: u.dialect,
        badges: u.badges,
      })),
    });
  });

  // ==========================================
  // ADMIN REVIEW & WORKFLOW PIPELINE
  // ==========================================

  app.post('/api/admin/reviews/action', async (req, res) => {
    const { submissionId, action, comment, reviewer } = req.body;
    const sub = submissions.find(s => s.id === submissionId);
    if (!sub) return res.status(404).json({ error: 'Submission not found' });

    const validActions = new Set(['approve', 'reject', 'changes_requested', 'under_review']);
    if (!validActions.has(action)) {
      return res.status(400).json({ error: 'Invalid review action.' });
    }

    const activeReviewer = reviewer || {
      id: 'usr_admin_01',
      name: 'Dr. Ibohal Singh',
      role: 'admin',
    };

    const note = {
      id: `note_${Date.now()}`,
      reviewerId: activeReviewer.id,
      reviewerName: activeReviewer.name,
      action: action as any,
      comment: comment || `Action: ${action}`,
      createdAt: new Date().toISOString(),
    };
    sub.reviewNotes.push(note);
    sub.updatedAt = new Date().toISOString();

    if (action === 'approve') {
      sub.status = 'approved';

      // Auto-publish to verified dictionary/sentences if approved (avoid duplicate publish on re-approve)
      if (sub.type === 'word' && !sub.publishedEntryId) {
        const newDictEntry: DictionaryEntry = {
          id: `dict_${Date.now()}`,
          wordEnglish: sub.payload.english || 'Manipuri Word',
          wordRomanized: sub.payload.romanized || '',
          wordMeitei: sub.payload.meiteiMayek || romanToMeiteiMayek(sub.payload.romanized || ''),
          ipa: generateIPA(sub.payload.romanized || ''),
          meaning: sub.payload.meaning || '',
          definition: sub.payload.definition || sub.payload.meaning || '',
          partOfSpeech: (sub.payload.partOfSpeech as any) || 'noun',
          category: sub.payload.category || 'General',
          dialect: sub.payload.dialect || 'Imphal Central Standard',
          alternativeSpellings: sub.payload.pronunciation ? [sub.payload.pronunciation] : [],
          synonyms: [],
          antonyms: [],
          examples: sub.payload.exampleUsage
            ? [{ english: sub.payload.exampleUsage, romanized: sub.payload.romanized || '', meiteiMayek: sub.payload.meiteiMayek || '' }]
            : [],
          audioUrl: sub.payload.audioUrl,
          frequencyScore: 70,
          status: 'published',
          verifiedBy: activeReviewer.name,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        dictionary.unshift(newDictEntry);
        sub.publishedEntryId = newDictEntry.id;
        await persistAdminWordToDb({
          entryCode: newDictEntry.id,
          wordEnglish: newDictEntry.wordEnglish,
          wordRomanized: newDictEntry.wordRomanized,
          wordMeitei: newDictEntry.wordMeitei,
          meaning: newDictEntry.meaning,
          partOfSpeech: newDictEntry.partOfSpeech,
          category: newDictEntry.category,
          dialect: newDictEntry.dialect,
          examples: newDictEntry.examples,
          audioStorageKey: newDictEntry.audioUrl,
          actorEmail: activeReviewer.email || users[0]?.email,
        }).catch(() => {});
      } else if (sub.type === 'sentence' && !sub.publishedEntryId) {
        const newSent: SentenceEntry = {
          id: `sent_${Date.now()}`,
          english: sub.payload.english || '',
          romanized: sub.payload.romanized || '',
          meiteiMayek: sub.payload.meiteiMayek || romanToMeiteiMayek(sub.payload.romanized || ''),
          category: sub.payload.category || 'General',
          dialect: sub.payload.dialect || 'Imphal Central Standard',
          audioUrl: sub.payload.audioUrl,
          status: 'published',
          createdAt: new Date().toISOString(),
        };
        sentences.unshift(newSent);
        sub.publishedEntryId = newSent.id;
        await persistAdminSentenceToDb({
          sentenceCode: newSent.id,
          english: newSent.english,
          romanized: newSent.romanized,
          meiteiMayek: newSent.meiteiMayek,
          dialect: newSent.dialect,
          actorEmail: activeReviewer.email || users[0]?.email,
        }).catch(() => {});
      } else if (sub.type === 'phrase' && !sub.publishedEntryId) {
        const newPhr: PhraseEntry = {
          id: `phr_${Date.now()}`,
          english: sub.payload.english || '',
          romanized: sub.payload.romanized || '',
          meiteiMayek: sub.payload.meiteiMayek || '',
          literalMeaning: sub.payload.meaning || '',
          contextualUsage: sub.payload.exampleUsage || '',
          category: sub.payload.category || 'Idioms & Culture',
          dialect: sub.payload.dialect || 'Imphal Central Standard',
          audioUrl: sub.payload.audioUrl,
          status: 'published',
          createdAt: new Date().toISOString(),
        };
        phrases.unshift(newPhr);
        sub.publishedEntryId = newPhr.id;
      }

      // Immediately invalidate cache and rebuild lexical indexes after publishing
      knowledgeRuntime.invalidateAndRebuild();

      // Reward contributor
      const contributorObj = users.find(u => u.id === sub.contributor.id);
      if (contributorObj) {
        contributorObj.approvedCount += 1;
        contributorObj.points += 50;
      }
    } else if (action === 'reject') {
      sub.status = 'rejected';
    } else if (action === 'changes_requested') {
      sub.status = 'changes_requested';
    } else if (action === 'under_review') {
      sub.status = 'under_review';
    }

    addAudit(
      `SUBMISSION_${action.toUpperCase()}`,
      'Submission',
      sub.id,
      `Submission marked as ${sub.status}. Note: ${comment || 'N/A'}`,
      activeReviewer
    );

    res.json({ success: true, submission: sub });
  });

  app.post('/api/admin/bulk-action', async (req, res) => {
    const { submissionIds, action, comment } = req.body;
    if (!Array.isArray(submissionIds) || !submissionIds.length) {
      return res.status(400).json({ error: 'Array of submission IDs required.' });
    }
    if (!['approve', 'reject', 'delete'].includes(action)) {
      return res.status(400).json({ error: 'Unsupported bulk action.' });
    }

    let modifiedCount = 0;
    if (action === 'delete') {
      const idSet = new Set(submissionIds);
      for (let i = submissions.length - 1; i >= 0; i--) {
        if (idSet.has(submissions[i].id)) {
          submissions.splice(i, 1);
          modifiedCount++;
        }
      }
    } else {
      for (const id of submissionIds) {
        const sub = submissions.find(s => s.id === id);
        if (!sub) continue;
        if (action === 'approve') {
          sub.status = 'approved';
          if (sub.type === 'word' && !sub.publishedEntryId) {
            const newWord: DictionaryEntry = {
              id: `dict_bulk_rev_${Date.now()}_${modifiedCount}`,
              wordEnglish: sub.payload.english || sub.title || 'Manipuri Word',
              wordRomanized: sub.payload.romanized || '',
              wordMeitei: sub.payload.meiteiMayek || romanToMeiteiMayek(sub.payload.romanized || ''),
              ipa: generateIPA(sub.payload.romanized || ''),
              meaning: sub.payload.meaning || sub.payload.english || '',
              definition: sub.payload.definition || sub.payload.meaning || '',
              partOfSpeech: (sub.payload.partOfSpeech as any) || 'noun',
              category: sub.payload.category || 'General',
              dialect: sub.payload.dialect || 'Imphal Central Standard',
              alternativeSpellings: [],
              synonyms: [],
              antonyms: [],
              examples: [],
              frequencyScore: 70,
              status: 'published',
              verifiedBy: users[0]?.name || 'Admin',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            dictionary.unshift(newWord);
            sub.publishedEntryId = newWord.id;
            await persistAdminWordToDb({
              entryCode: newWord.id,
              wordEnglish: newWord.wordEnglish,
              wordRomanized: newWord.wordRomanized,
              wordMeitei: newWord.wordMeitei,
              meaning: newWord.meaning,
              partOfSpeech: newWord.partOfSpeech,
              category: newWord.category,
              dialect: newWord.dialect,
              examples: [],
              actorEmail: users[0]?.email,
            }).catch(() => {});
          } else if (sub.type === 'sentence' && !sub.publishedEntryId) {
            const newSent: SentenceEntry = {
              id: `sent_bulk_rev_${Date.now()}_${modifiedCount}`,
              english: sub.payload.english || sub.title || '',
              romanized: sub.payload.romanized || '',
              meiteiMayek: sub.payload.meiteiMayek || romanToMeiteiMayek(sub.payload.romanized || ''),
              category: sub.payload.category || 'General',
              dialect: sub.payload.dialect || 'Imphal Central Standard',
              status: 'published',
              createdAt: new Date().toISOString(),
            };
            sentences.unshift(newSent);
            sub.publishedEntryId = newSent.id;
            await persistAdminSentenceToDb({
              sentenceCode: newSent.id,
              english: newSent.english,
              romanized: newSent.romanized,
              meiteiMayek: newSent.meiteiMayek,
              dialect: newSent.dialect,
              actorEmail: users[0]?.email,
            }).catch(() => {});
          }
        }
        if (action === 'reject') sub.status = 'rejected';
        sub.reviewNotes.push({
          id: `note_bulk_${Date.now()}_${modifiedCount}`,
          reviewerId: 'usr_admin_01',
          reviewerName: 'Dr. Ibohal Singh',
          action: action as any,
          comment: comment || `Bulk ${action}`,
          createdAt: new Date().toISOString(),
        });
        sub.updatedAt = new Date().toISOString();
        modifiedCount++;
      }
    }

    knowledgeRuntime.invalidateAndRebuild();
    addAudit(
      `BULK_${action.toUpperCase()}`,
      'Submission',
      'multiple',
      `Bulk ${action} executed for ${modifiedCount} submissions`,
      users[0]
    );

    res.json({ success: true, count: modifiedCount });
  });

  app.post('/api/admin/submissions/edit', (req, res) => {
    const { submissionId, title, updatedPayload, reviewer } = req.body;
    const sub = submissions.find(s => s.id === submissionId);
    if (!sub) return res.status(404).json({ error: 'Submission not found' });

    const activeReviewer = reviewer || users[0];
    if (typeof title === 'string' && title.trim()) {
      sub.title = title.trim();
    } else if (updatedPayload?.romanized || updatedPayload?.english) {
      sub.title = String(updatedPayload.english || updatedPayload.romanized || sub.title).trim();
    }
    sub.payload = { ...sub.payload, ...updatedPayload };
    sub.updatedAt = new Date().toISOString();
    sub.reviewNotes.push({
      id: `note_edit_${Date.now()}`,
      reviewerId: activeReviewer.id,
      reviewerName: activeReviewer.name,
      action: 'comment',
      comment: `Content edited and normalized by ${activeReviewer.name}`,
      createdAt: new Date().toISOString(),
    });

    addAudit(
      'SUBMISSION_EDIT',
      'Submission',
      sub.id,
      `Administrator ${activeReviewer.name} edited fields on submission ${sub.title}`,
      activeReviewer
    );
    knowledgeRuntime.invalidateAndRebuild();

    res.json({ success: true, submission: sub });
  });

  app.delete('/api/admin/submissions/:id', (req, res) => {
    const subIdx = submissions.findIndex(s => s.id === req.params.id);
    if (subIdx === -1) return res.status(404).json({ error: 'Submission not found' });

    const sub = submissions[subIdx];
    submissions.splice(subIdx, 1);

    addAudit(
      'SUBMISSION_DELETE',
      'Submission',
      sub.id,
      `Submission ${sub.title} permanently removed by administrator`,
      users[0]
    );
    knowledgeRuntime.invalidateAndRebuild();

    res.json({ success: true, message: 'Submission deleted' });
  });

  // ==========================================
  // ADMIN DIRECT UPLOAD ENDPOINTS (Words, Sentences, Audio)
  // ==========================================

  const ADMIN_AUDIO_DIR = path.resolve(__dirname, '.sayol_private_storage', 'admin_uploads');

  async function persistAdminAudioInput(audioUrl?: string, audioDataUrl?: string): Promise<string | undefined> {
    const raw = (audioDataUrl || audioUrl || '').trim();
    if (!raw) return undefined;
    if (raw.startsWith('blob:')) {
      return undefined;
    }
    const match = raw.match(/^data:(audio\/[a-zA-Z0-9.+-]+)(?:;[^,]*)?;base64,(.+)$/);
    if (!match) {
      return raw.startsWith('http') || raw.startsWith('/api/') ? raw : undefined;
    }
    const mime = match[1].toLowerCase();
    const b64 = match[2];
    const ext = mime.includes('wav')
      ? '.wav'
      : mime.includes('mp3') || mime.includes('mpeg')
        ? '.mp3'
        : mime.includes('ogg')
          ? '.ogg'
          : mime.includes('flac')
            ? '.flac'
            : mime.includes('mp4') || mime.includes('m4a')
              ? '.m4a'
              : '.webm';
    const fileName = `adm_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
    const buf = Buffer.from(b64, 'base64');
    if (isGcsConfigured()) {
      await storeUnifiedAudioObject({
        objectKey: `original/admin_uploads/${fileName}`,
        buffer: buf,
        contentType: mime,
        metadata: { source: 'admin_direct_upload' },
      });
      return `/api/admin/audio/${fileName}`;
    }
    await fsp.mkdir(ADMIN_AUDIO_DIR, { recursive: true, mode: 0o700 });
    await fsp.writeFile(path.join(ADMIN_AUDIO_DIR, fileName), buf, { mode: 0o600 });
    return `/api/admin/audio/${fileName}`;
  }

  app.get('/api/admin/audio/:filename', async (req, res) => {
    const filename = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
      return res.status(400).json({ error: 'Invalid audio filename.' });
    }
    const ext = path.extname(filename).toLowerCase();
    const contentType =
      ext === '.wav'
        ? 'audio/wav'
        : ext === '.mp3'
          ? 'audio/mpeg'
          : ext === '.ogg' || ext === '.opus'
            ? 'audio/ogg'
            : ext === '.flac'
              ? 'audio/flac'
              : ext === '.m4a'
                ? 'audio/mp4'
                : 'audio/webm';

    const fullPath = path.join(ADMIN_AUDIO_DIR, filename);
    if (fullPath.startsWith(ADMIN_AUDIO_DIR + path.sep) && fs.existsSync(fullPath)) {
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      return fs.createReadStream(fullPath).pipe(res);
    }

    if (isGcsConfigured()) {
      const tmpPath = path.join(ADMIN_AUDIO_DIR, `_tmp_${Date.now()}_${filename}`);
      try {
        await readUnifiedAudioObjectToTemp({
          objectKey: `original/admin_uploads/${filename}`,
          storageProvider: 'gcs',
          tempOutPath: tmpPath,
        });
        const buf = await fsp.readFile(tmpPath);
        res.setHeader('Content-Type', contentType);
        return res.send(buf);
      } catch {
        return res.status(404).json({ error: 'Audio recording not found.' });
      } finally {
        await fsp.rm(tmpPath, { force: true }).catch(() => {});
      }
    }
    return res.status(404).json({ error: 'Audio recording not found.' });
  });

  app.get('/api/admin/content/summary', async (_req, res) => {
    try {
      const [dbWords, dbSentences, dbAudio] = await Promise.all([
        db
          .select()
          .from(pgDictEntries)
          .where(isNull(pgDictEntries.deletedAt))
          .orderBy(desc(pgDictEntries.updatedAt))
          .limit(50),
        db.select().from(pgSentences).orderBy(desc(pgSentences.updatedAt)).limit(50),
        db
          .select()
          .from(audioContributions)
          .where(isNull(audioContributions.deletedAt))
          .orderBy(desc(audioContributions.createdAt))
          .limit(50),
      ]);

      res.json({
        source: 'postgresql',
        counts: {
          words: dbWords.length,
          sentences: dbSentences.length,
          audioRecordings: dbAudio.length,
        },
        words: dbWords.map(w => ({
          id: w.entryCode,
          wordEnglish: w.wordEnglish,
          wordRomanized: w.wordRomanized,
          wordMeitei: w.wordMeitei,
          meaning: w.meaning,
          partOfSpeech: w.partOfSpeech,
          dialect: w.dialect,
          status: w.status,
          createdAt: w.createdAt.toISOString(),
        })),
        sentences: dbSentences.map(s => ({
          id: s.sentenceCode,
          english: s.englishTranslation,
          romanized: s.sentenceText,
          meiteiMayek: s.sentenceMeitei,
          dialect: s.dialect,
          status: s.status,
          createdAt: s.createdAt.toISOString(),
        })),
        audioRecordings: dbAudio.map(a => ({
          id: a.contributionCode,
          title: a.transcriptText,
          transcript: a.transcriptText,
          meiteiMayek: a.meiteiEquivalent || '',
          dialect: a.dialect || 'Imphal Central Standard',
          speakerName: `Speaker #${a.speakerId}`,
          audioUrl: a.audioStorageKey || '',
          audioDuration: a.durationSeconds,
          status: a.status,
          createdAt: a.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('[Admin:content-summary]', err);
      const audioRecordings = submissions
        .filter(s => s.type === 'audio' || Boolean(s.payload.audioUrl))
        .map(s => ({
          id: s.id,
          title: s.title,
          transcript: s.payload.romanized || s.payload.english || '',
          meiteiMayek: s.payload.meiteiMayek || '',
          dialect: s.payload.dialect || 'Imphal Central Standard',
          speakerName: s.contributor?.name || 'Admin',
          audioUrl: s.payload.audioUrl || '',
          audioDuration: s.payload.audioDuration || 0,
          status: s.status,
          createdAt: s.createdAt,
        }));
      res.json({
        counts: {
          words: dictionary.length,
          sentences: sentences.length,
          audioRecordings: audioRecordings.length,
        },
        words: dictionary.slice(0, 50),
        sentences: sentences.slice(0, 50),
        audioRecordings: audioRecordings.slice(0, 50),
      });
    }
  });

  app.delete('/api/admin/content/:type/:id', (req, res) => {
    const { type, id } = req.params;
    if (type === 'word') {
      const idx = dictionary.findIndex(d => d.id === id);
      if (idx === -1) return res.status(404).json({ error: 'Word not found.' });
      const [removed] = dictionary.splice(idx, 1);
      knowledgeRuntime.invalidateAndRebuild();
      addAudit('ADMIN_DELETE_WORD', 'DictionaryEntry', id, `Removed word ${removed.wordEnglish}`, users[0]);
      return res.json({ success: true });
    }
    if (type === 'sentence') {
      const idx = sentences.findIndex(s => s.id === id);
      if (idx === -1) return res.status(404).json({ error: 'Sentence not found.' });
      const [removed] = sentences.splice(idx, 1);
      knowledgeRuntime.invalidateAndRebuild();
      addAudit('ADMIN_DELETE_SENTENCE', 'SentenceEntry', id, `Removed sentence ${removed.english}`, users[0]);
      return res.json({ success: true });
    }
    if (type === 'audio') {
      const idx = submissions.findIndex(s => s.id === id);
      if (idx === -1) return res.status(404).json({ error: 'Audio recording not found.' });
      const [removed] = submissions.splice(idx, 1);
      knowledgeRuntime.invalidateAndRebuild();
      addAudit('ADMIN_DELETE_AUDIO', 'AudioRecording', id, `Removed audio ${removed.title}`, users[0]);
      return res.json({ success: true });
    }
    return res.status(400).json({ error: 'Unsupported content type.' });
  });

  app.post('/api/admin/upload/word', async (req, res) => {
    try {
      const {
        wordEnglish,
        wordRomanized,
        wordMeitei,
        meaning,
        definition,
        partOfSpeech,
        category,
        dialect,
        exampleEnglish,
        exampleRomanized,
        exampleMeitei,
        audioUrl,
        audioDataUrl,
      } = req.body || {};
      const eng = String(wordEnglish || '').trim();
      const rom = String(wordRomanized || '').trim();
      const mayek = String(wordMeitei || '').trim();
      if (!eng) {
        return res.status(400).json({ error: 'English word is required.' });
      }
      if (!rom && !mayek) {
        return res.status(400).json({ error: 'Provide either Romanized Manipuri or Meitei Mayek script.' });
      }

      const resolvedRomanized = rom || meiteiMayekToRoman(mayek);
      const resolvedMeitei = mayek || romanToMeiteiMayek(resolvedRomanized);
      const storedAudioUrl = await persistAdminAudioInput(audioUrl, audioDataUrl);

      const newEntry: DictionaryEntry = {
        id: `dict_admin_${Date.now()}`,
        wordEnglish: eng,
        wordRomanized: resolvedRomanized,
        wordMeitei: resolvedMeitei,
        ipa: generateIPA(resolvedRomanized || eng),
        meaning: String(meaning || definition || '').trim() || eng,
        definition: String(definition || meaning || '').trim() || eng,
        partOfSpeech: partOfSpeech || 'noun',
        category: String(category || 'General').trim() || 'General',
        dialect: String(dialect || 'Imphal Central Standard').trim(),
        alternativeSpellings: [],
        synonyms: [],
        antonyms: [],
        examples: exampleEnglish
          ? [{ english: String(exampleEnglish), romanized: String(exampleRomanized || resolvedRomanized), meiteiMayek: String(exampleMeitei || resolvedMeitei) }]
          : [],
        audioUrl: storedAudioUrl,
        frequencyScore: 85,
        status: 'published',
        verifiedBy: users[0]?.name || 'Admin',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      dictionary.unshift(newEntry);
      await persistAdminWordToDb({
        entryCode: newEntry.id,
        wordEnglish: newEntry.wordEnglish,
        wordRomanized: newEntry.wordRomanized,
        wordMeitei: newEntry.wordMeitei,
        meaning: newEntry.meaning,
        partOfSpeech: newEntry.partOfSpeech,
        category: newEntry.category,
        dialect: newEntry.dialect,
        examples: newEntry.examples,
        audioStorageKey: storedAudioUrl || undefined,
        actorEmail: users[0]?.email,
      });
      knowledgeRuntime.invalidateAndRebuild();
      addAudit('ADMIN_UPLOAD_WORD', 'DictionaryEntry', newEntry.id, `Direct admin uploaded word: ${newEntry.wordEnglish} / ${newEntry.wordMeitei}`, users[0]);

      res.json({ success: true, entry: newEntry, message: 'Word uploaded and saved to PostgreSQL.' });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to upload word.' });
    }
  });

  app.post('/api/admin/upload/sentence', async (req, res) => {
    try {
      const { english, romanized, meiteiMayek, category, dialect, audioUrl, audioDataUrl } = req.body || {};
      const eng = String(english || '').trim();
      const rom = String(romanized || '').trim();
      const mayek = String(meiteiMayek || '').trim();
      if (!eng) {
        return res.status(400).json({ error: 'English sentence translation is required.' });
      }
      if (!rom && !mayek) {
        return res.status(400).json({ error: 'Provide either Romanized Manipuri or Meitei Mayek sentence.' });
      }

      const resolvedRomanized = rom || meiteiMayekToRoman(mayek);
      const resolvedMeitei = mayek || romanToMeiteiMayek(resolvedRomanized);
      const storedAudioUrl = await persistAdminAudioInput(audioUrl, audioDataUrl);

      const newSentence: SentenceEntry = {
        id: `sent_admin_${Date.now()}`,
        english: eng,
        romanized: resolvedRomanized,
        meiteiMayek: resolvedMeitei,
        category: String(category || 'General').trim() || 'General',
        dialect: String(dialect || 'Imphal Central Standard').trim(),
        audioUrl: storedAudioUrl,
        status: 'published',
        createdAt: new Date().toISOString(),
      };

      sentences.unshift(newSentence);
      await persistAdminSentenceToDb({
        sentenceCode: newSentence.id,
        english: newSentence.english,
        romanized: newSentence.romanized,
        meiteiMayek: newSentence.meiteiMayek,
        dialect: newSentence.dialect,
        actorEmail: users[0]?.email,
      });
      knowledgeRuntime.invalidateAndRebuild();
      addAudit('ADMIN_UPLOAD_SENTENCE', 'SentenceEntry', newSentence.id, `Direct admin uploaded sentence: ${newSentence.english}`, users[0]);

      res.json({ success: true, entry: newSentence, message: 'Sentence uploaded and saved to PostgreSQL.' });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to upload sentence.' });
    }
  });

  app.post('/api/admin/upload/audio', async (req, res) => {
    try {
      const { title, transcript, meiteiMayek, audioDataUrl, audioUrl, dialect, speakerName, durationSeconds, mimeType } = req.body || {};
      const cleanTranscript = String(transcript || '').trim();
      const storedAudioUrl = await persistAdminAudioInput(audioUrl, audioDataUrl);
      if (!cleanTranscript) {
        return res.status(400).json({ error: 'Transcript text for the audio recording is required.' });
      }
      if (!storedAudioUrl) {
        return res.status(400).json({ error: 'Please record audio or upload an audio file (WAV, MP3, FLAC, WebM, OGG, M4A).' });
      }

      const cleanMayek = String(meiteiMayek || '').trim() || romanToMeiteiMayek(cleanTranscript);

      const newSub: Submission = {
        id: `sub_audio_admin_${Date.now()}`,
        type: 'audio',
        status: 'approved',
        title: String(title || '').trim() || `Audio: ${cleanTranscript.slice(0, 40)}`,
        contributor: {
          id: users[0].id,
          name: String(speakerName || users[0].name).trim(),
          email: users[0].email,
          role: 'admin',
        },
        payload: {
          english: cleanTranscript,
          romanized: cleanTranscript,
          meiteiMayek: cleanMayek,
          audioUrl: storedAudioUrl,
          audioDuration: Math.max(0.4, Number(durationSeconds || 3.0)),
          audioFormat: String(mimeType || 'audio/wav'),
          dialect: String(dialect || 'Imphal Central Standard').trim(),
          licenseAgreement: true,
        },
        qualityReport: {
          duplicateScore: 0.0,
          isDuplicatePotential: false,
          audioQualityScore: 98,
          noiseLevelDb: -48,
          silenceRatio: 0.05,
          warnings: [],
        },
        reviewNotes: [
          {
            id: `note_${Date.now()}`,
            reviewerId: users[0].id,
            reviewerName: users[0].name,
            action: 'approve',
            comment: 'Direct admin audio upload verified and published.',
            createdAt: new Date().toISOString(),
          },
        ],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      submissions.unshift(newSub);

      const newSent: SentenceEntry = {
        id: `sent_audio_${Date.now()}`,
        english: cleanTranscript,
        romanized: cleanTranscript,
        meiteiMayek: cleanMayek,
        category: 'Audio Corpus',
        dialect: String(dialect || 'Imphal Central Standard').trim(),
        audioUrl: storedAudioUrl,
        status: 'published',
        createdAt: new Date().toISOString(),
      };
      sentences.unshift(newSent);
      await persistAdminAudioToDb({
        contributionCode: newSub.id,
        transcript: cleanTranscript,
        meiteiMayek: cleanMayek,
        dialect: String(dialect || 'Imphal Central Standard').trim(),
        speakerName: String(speakerName || users[0].name).trim(),
        audioStorageKey: storedAudioUrl,
        durationSeconds: Math.max(0.4, Number(durationSeconds || 3.0)),
        mimeType: String(mimeType || 'audio/wav'),
        actorEmail: users[0]?.email,
      });

      knowledgeRuntime.invalidateAndRebuild();
      addAudit('ADMIN_UPLOAD_AUDIO', 'AudioRecording', newSub.id, `Direct admin uploaded audio recording for: ${cleanTranscript}`, users[0]);

      res.json({ success: true, submission: newSub, message: 'Audio recording uploaded and saved to PostgreSQL.' });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to upload audio recording.' });
    }
  });

  app.post('/api/admin/upload/bulk', async (req, res) => {
    try {
      const { type, items } = req.body || {};
      if (!Array.isArray(items) || !items.length) {
        return res.status(400).json({ error: 'Valid items array required for bulk upload.' });
      }
      if (type !== 'word' && type !== 'sentence') {
        return res.status(400).json({ error: 'Invalid bulk import type. Use "word" or "sentence".' });
      }

      let addedCount = 0;
      let skippedCount = 0;
      let dbPersistedCount = 0;

      for (const item of items) {
        if (type === 'word') {
          const rom = String(item?.wordRomanized || item?.romanized || '').trim();
          const mayek = String(item?.wordMeitei || item?.meiteiMayek || '').trim();
          const eng = String(item?.wordEnglish || item?.english || '').trim();
          if (!eng && !rom && !mayek) {
            skippedCount++;
            continue;
          }
          const resolvedRom = rom || (mayek ? meiteiMayekToRoman(mayek) : '');
          const resolvedMayek = mayek || romanToMeiteiMayek(resolvedRom || eng);
          const entry: DictionaryEntry = {
            id: `dict_bulk_${Date.now()}_${addedCount}_${Math.random().toString(36).slice(2, 5)}`,
            wordEnglish: eng || resolvedRom,
            wordRomanized: resolvedRom,
            wordMeitei: resolvedMayek,
            ipa: generateIPA(resolvedRom || eng),
            meaning: String(item?.meaning || item?.definition || eng || resolvedRom).trim(),
            definition: String(item?.definition || item?.meaning || eng || resolvedRom).trim(),
            partOfSpeech: String(item?.partOfSpeech || 'noun').trim() as any,
            category: String(item?.category || 'General').trim() || 'General',
            dialect: String(item?.dialect || 'Imphal Central Standard').trim() || 'Imphal Central Standard',
            alternativeSpellings: [],
            synonyms: [],
            antonyms: [],
            examples: [],
            frequencyScore: 75,
            status: 'published',
            verifiedBy: users[0]?.name || 'Admin',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          dictionary.unshift(entry);
          addedCount++;
          try {
            await persistAdminWordToDb({
              entryCode: entry.id,
              wordEnglish: entry.wordEnglish,
              wordRomanized: entry.wordRomanized,
              wordMeitei: entry.wordMeitei,
              meaning: entry.meaning,
              partOfSpeech: entry.partOfSpeech,
              category: entry.category,
              dialect: entry.dialect,
              examples: [],
              actorEmail: users[0]?.email,
            });
            dbPersistedCount++;
          } catch {
            // Keep in-memory entry active even if DB insert hits conflict
          }
        } else {
          const rom = String(item?.romanized || '').trim();
          const mayek = String(item?.meiteiMayek || '').trim();
          const eng = String(item?.english || '').trim();
          if (!eng && !rom && !mayek) {
            skippedCount++;
            continue;
          }
          const resolvedRom = rom || (mayek ? meiteiMayekToRoman(mayek) : '');
          const resolvedMayek = mayek || romanToMeiteiMayek(resolvedRom || eng);
          const sent: SentenceEntry = {
            id: `sent_bulk_${Date.now()}_${addedCount}_${Math.random().toString(36).slice(2, 5)}`,
            english: eng || resolvedRom,
            romanized: resolvedRom,
            meiteiMayek: resolvedMayek,
            category: String(item?.category || 'General').trim() || 'General',
            dialect: String(item?.dialect || 'Imphal Central Standard').trim() || 'Imphal Central Standard',
            status: 'published',
            createdAt: new Date().toISOString(),
          };
          sentences.unshift(sent);
          addedCount++;
          try {
            await persistAdminSentenceToDb({
              sentenceCode: sent.id,
              english: sent.english,
              romanized: sent.romanized,
              meiteiMayek: sent.meiteiMayek,
              dialect: sent.dialect,
              actorEmail: users[0]?.email,
            });
            dbPersistedCount++;
          } catch {
            // Keep in-memory entry active
          }
        }
      }

      knowledgeRuntime.invalidateAndRebuild();
      addAudit(
        'ADMIN_BULK_UPLOAD',
        type,
        'multiple',
        `Bulk uploaded ${addedCount} ${type} items (${dbPersistedCount} persisted to PostgreSQL, ${skippedCount} skipped)`,
        users[0]
      );

      res.json({
        success: true,
        count: addedCount,
        skipped: skippedCount,
        dbPersistedCount,
        message: `Imported ${addedCount} ${type}(s) (${dbPersistedCount} saved to PostgreSQL).`,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Bulk upload failed.' });
    }
  });

  app.get('/api/admin/analytics', (req, res) => {
    const totalSubmissions = submissions.length;
    const pendingSubmissions = submissions.filter(s => s.status === 'pending' || s.status === 'under_review').length;
    const approvedSubmissions = submissions.filter(s => s.status === 'approved' || s.status === 'published').length;
    const rejectedSubmissions = submissions.filter(s => s.status === 'rejected').length;

    const totalAudioSeconds = submissions.reduce((acc, s) => acc + (s.payload.audioDuration || 0), 0) + (18.5 * 3600);
    const audioHours = Number((totalAudioSeconds / 3600).toFixed(1));

    res.json({
      metrics: {
        totalWords: dictionary.length,
        totalSentences: sentences.length,
        totalPhrases: phrases.length,
        totalSubmissions,
        pendingSubmissions,
        approvedSubmissions,
        rejectedSubmissions,
        totalAudioHours: audioHours,
        totalContributors: users.length,
        activeModelsCount: models.length,
        runningTrainingJobs: trainingJobs.filter(j => j.status === 'running').length,
      },
      dialectDistribution: [
        { name: 'Imphal Central Standard', percentage: 58, count: 1840 },
        { name: 'Bishnupur & Loktak', percentage: 16, count: 510 },
        { name: 'Thoubal & Kakching', percentage: 14, count: 440 },
        { name: 'Barak Valley (Assam)', percentage: 8, count: 254 },
        { name: 'Kathe / Mandalay', percentage: 4, count: 126 },
      ],
      submissionTrend: [
        { day: 'Mon', count: 14 },
        { day: 'Tue', count: 22 },
        { day: 'Wed', count: 19 },
        { day: 'Thu', count: 31 },
        { day: 'Fri', count: 27 },
        { day: 'Sat', count: 42 },
        { day: 'Sun', count: 38 },
      ],
    });
  });

  app.get('/api/admin/audit-logs', (req, res) => {
    res.json({ logs: auditLogs });
  });

  // ==========================================
  // TRANSLATION & TRANSLITERATION ENGINE
  // ==========================================

  app.post('/api/translate', (req, res) => {
    const { text, sourceScript, targetScript, mode = 'smart' } = req.body;
    if (!text || text.trim() === '') {
      return res.status(400).json({ error: 'Text to translate is required.' });
    }

    const detected = detectScript(text);
    const actualSource = sourceScript || detected;
    const actualTarget = targetScript || (actualSource === 'english' ? 'meitei_mayek' : 'english');

    let translated = '';
    let modelType: TranslationRecord['modelType'] = 'sayol_v1_fine_tuned';
    let confidence = 0.92;

    // Check direct lexicon lookup
    const clean = text.toLowerCase().trim();
    if (actualSource === 'english' && actualTarget === 'romanized') {
      const found = dictionary.find(d => d.wordEnglish.toLowerCase() === clean);
      if (found) {
        translated = found.wordRomanized;
        modelType = 'dictionary_fallback';
        confidence = 0.99;
      } else {
        translated = `[AI Translation]: Manipuri expression for "${text}"`;
      }
    } else if (actualSource === 'english' && actualTarget === 'meitei_mayek') {
      const found = dictionary.find(d => d.wordEnglish.toLowerCase() === clean);
      if (found) {
        translated = found.wordMeitei;
        modelType = 'dictionary_fallback';
        confidence = 0.99;
      } else {
        const roman = `Eikhoigi ${text}`;
        translated = romanToMeiteiMayek(roman);
      }
    } else if (actualSource === 'romanized' && actualTarget === 'meitei_mayek') {
      translated = romanToMeiteiMayek(text);
      modelType = 'sayol_v1_fine_tuned';
      confidence = 0.98;
    } else if (actualSource === 'meitei_mayek' && actualTarget === 'romanized') {
      translated = meiteiMayekToRoman(text);
      modelType = 'sayol_v1_fine_tuned';
      confidence = 0.98;
    } else if (actualSource === 'romanized' && actualTarget === 'english') {
      const found = dictionary.find(d => d.wordRomanized.toLowerCase() === clean);
      if (found) {
        translated = found.wordEnglish;
        modelType = 'dictionary_fallback';
        confidence = 0.99;
      } else {
        translated = `English translation for Manipuri phrase "${text}"`;
      }
    } else if (actualSource === 'meitei_mayek' && actualTarget === 'english') {
      const found = dictionary.find(d => d.wordMeitei === text.trim());
      if (found) {
        translated = found.wordEnglish;
        modelType = 'dictionary_fallback';
        confidence = 0.99;
      } else {
        const roman = meiteiMayekToRoman(text);
        translated = `Meaning of "${roman}" in English`;
      }
    } else {
      translated = text;
    }

    const record: TranslationRecord = {
      id: `tr_${Date.now()}`,
      sourceText: text,
      sourceScript: actualSource,
      targetScript: actualTarget,
      translatedText: translated,
      modelType,
      confidence,
      timestamp: new Date().toISOString(),
    };

    translationHistory.unshift(record);

    res.json({
      success: true,
      result: record,
      detectedScript: detected,
      phoneticIPA: generateIPA(actualTarget === 'meitei_mayek' ? meiteiMayekToRoman(translated) : translated),
    });
  });

  app.get('/api/translate/history', (req, res) => {
    res.json({ history: translationHistory.slice(0, 20) });
  });

  // ==========================================
  // SPEECH ENGINE (TTS & STT)
  // ==========================================

  app.post('/api/speech/tts', (req, res) => {
    const { text, scriptType = 'romanized', speed = 1.0, pitch = 1.0, voice = 'female_thoibi' } = req.body;
    if (!text) {
      return res.status(400).json({ error: 'Text is required for TTS generation.' });
    }

    const romanized = scriptType === 'meitei_mayek' ? meiteiMayekToRoman(text) : text;
    const ipa = generateIPA(romanized);
    const matchingApprovedAudio = knowledgeRuntime
      .getApprovedAudioReferences()
      .find(
        ref =>
          ref.textRomanized.toLowerCase() === romanized.toLowerCase() ||
          ref.textMeitei === text.trim()
      );

    res.json({
      success: true,
      audioUrl: matchingApprovedAudio?.audioUrl || null,
      hasApprovedHumanRecording: Boolean(matchingApprovedAudio),
      metadata: {
        text,
        romanized,
        ipa,
        speed,
        pitch,
        voice,
        sampleRate: 24000,
        format: 'audio/wav',
        model: matchingApprovedAudio ? 'Approved-Human-Reference' : 'Sayol-Formant-TTS-Fallback',
        dictionaryVersion: activeDictionaryVersion,
        durationEstimateSeconds: Math.max(0.8, Number((romanized.length * 0.08 / speed).toFixed(2))),
      },
    });
  });

  app.post('/api/speech/stt', (req, res) => {
    const { audioDataUrl, dialect = 'Imphal Central Standard' } = req.body;
    
    // Simulate real acoustic model inference
    res.json({
      success: true,
      transcription: {
        romanized: 'Khurumjari eikhoigi Manipurgi thabak',
        meiteiMayek: 'ꯈꯨꯔꯨꯝꯖꯔꯤ ꯑꯩꯈꯣꯏꯒꯤ ꯃꯅꯤꯄꯨꯔꯒꯤ ꯊꯕꯛ',
        english: 'Greetings, our work for Manipur',
        confidence: 0.94,
        dialectDetected: dialect,
        acousticMetrics: {
          snrDb: 28.4,
          speakingRateWpm: 124,
          silenceRatio: 0.08,
        },
      },
    });
  });

  // ==========================================
  // DATASETS & TRAINING JOBS
  // ==========================================

  app.get('/api/admin/datasets', (req, res) => {
    res.json({ datasets });
  });

  app.post('/api/admin/datasets/create', (req, res) => {
    const { name, taskType, format, license, description } = req.body || {};
    const resolvedTask = taskType || 'TTS';
    const approvedSubs = submissions.filter(s => s.status === 'approved');
    const audioSubs = approvedSubs.filter(s => s.type === 'audio' || Boolean(s.payload?.audioUrl));
    const totalSamples =
      resolvedTask === 'MT_TRANSLATION'
        ? sentences.length + phrases.length + approvedSubs.filter(s => s.type === 'sentence' || s.type === 'phrase').length
        : dictionary.length + sentences.length + approvedSubs.length;
    const totalAudioSec = audioSubs.reduce((acc, s) => acc + Number(s.payload?.audioDuration || 2.5), 0);
    const totalAudioHours = Number((totalAudioSec / 3600).toFixed(3));
    const trainCount = Math.floor(totalSamples * 0.8);
    const valCount = Math.floor(totalSamples * 0.1);
    const testCount = Math.max(0, totalSamples - trainCount - valCount);

    const newDs: DatasetVersion = {
      id: `ds_${Date.now()}`,
      name: String(name || '').trim() || `SAYOL-MANIPURI-${resolvedTask}-${Date.now().toString().slice(-4)}`,
      version: `v${datasets.length + 1}.0.0`,
      taskType: resolvedTask,
      totalSamples,
      totalAudioHours,
      split: {
        train: trainCount,
        val: valCount,
        test: testCount,
      },
      format: format || 'JSONL',
      license: license || 'CC-BY-4.0',
      isLocked: false,
      description: String(description || '').trim() || 'Snapshot built from live verified dictionary, corpus sentences, and approved submissions.',
      createdAt: new Date().toISOString(),
    };

    datasets.unshift(newDs);
    addAudit('DATASET_CREATE', 'Dataset', newDs.id, `Created dataset version ${newDs.name} (${totalSamples} samples)`, users[0]);
    res.json({ success: true, dataset: newDs });
  });

  app.get('/api/admin/datasets/:id/export', (req, res) => {
    const ds = datasets.find(d => d.id === req.params.id);
    if (!ds) return res.status(404).json({ error: 'Dataset version not found.' });

    const fmt = String(req.query.format || ds.format || 'jsonl').toLowerCase();
    const records: Record<string, string | number>[] = [];

    if (ds.taskType === 'MT_TRANSLATION') {
      sentences.forEach((s, idx) => {
        records.push({
          id: s.id,
          type: 'sentence',
          split: idx % 10 === 8 ? 'val' : idx % 10 === 9 ? 'test' : 'train',
          english: s.english,
          romanized: s.romanized,
          meitei_mayek: s.meiteiMayek || '',
          dialect: s.dialect || 'Imphal Central Standard',
        });
      });
      phrases.forEach((p, idx) => {
        records.push({
          id: p.id,
          type: 'phrase',
          split: idx % 10 === 8 ? 'val' : idx % 10 === 9 ? 'test' : 'train',
          english: p.english,
          romanized: p.romanized,
          meitei_mayek: p.meiteiMayek || '',
          dialect: p.dialect || 'Imphal Central Standard',
        });
      });
    } else {
      dictionary.forEach((d, idx) => {
        records.push({
          id: d.id,
          type: 'word',
          split: idx % 10 === 8 ? 'val' : idx % 10 === 9 ? 'test' : 'train',
          english: d.wordEnglish,
          romanized: d.wordRomanized,
          meitei_mayek: d.wordMeitei || '',
          meaning: d.meaning || '',
          dialect: d.dialect || 'Imphal Central Standard',
        });
      });
      sentences.forEach((s, idx) => {
        records.push({
          id: s.id,
          type: 'sentence',
          split: idx % 10 === 8 ? 'val' : idx % 10 === 9 ? 'test' : 'train',
          english: s.english,
          romanized: s.romanized,
          meitei_mayek: s.meiteiMayek || '',
          meaning: '',
          dialect: s.dialect || 'Imphal Central Standard',
        });
      });
    }

    const safeName = ds.name.replace(/[^a-zA-Z0-9._-]+/g, '_');
    const safeCsv = (v: unknown) => {
      const s = String(v ?? '');
      const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };

    if (fmt.includes('csv')) {
      const header = 'id,type,split,english,romanized,meitei_mayek,dialect';
      const rows = records.map(r => [r.id, r.type, r.split, r.english, r.romanized, r.meitei_mayek, r.dialect].map(safeCsv).join(','));
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.csv"`);
      return res.send([header, ...rows].join('\n'));
    }

    if (fmt.includes('jsonl') || fmt.includes('hugging')) {
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.jsonl"`);
      return res.send(records.map(r => JSON.stringify(r)).join('\n'));
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.json"`);
    return res.json({ dataset: ds, exportedAt: new Date().toISOString(), count: records.length, items: records });
  });

  app.delete('/api/admin/datasets/:id', (req, res) => {
    const idx = datasets.findIndex(d => d.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Dataset version not found.' });
    const [removed] = datasets.splice(idx, 1);
    addAudit('DATASET_DELETE', 'Dataset', removed.id, `Deleted dataset version ${removed.name}`, users[0]);
    res.json({ success: true });
  });

  app.get('/api/admin/models', (req, res) => {
    res.json({ models });
  });

  app.get('/api/admin/training/jobs', (req, res) => {
    res.json({ jobs: trainingJobs });
  });

  app.post('/api/admin/training/jobs/start', (req, res) => {
    const { name, taskType, datasetId, epochs = 50, batchSize = 32, learningRate = 0.0001 } = req.body || {};
    const ds = datasets.find(d => d.id === datasetId) || datasets[0];
    if (!ds) {
      return res.status(400).json({ error: 'Create at least one dataset snapshot before launching a training job.' });
    }
    const cleanEpochs = Math.max(1, Math.min(500, Number(epochs) || 50));
    const resolvedTask = taskType || 'TTS';

    const newJob: TrainingJob = {
      id: `job_${Date.now()}`,
      name: String(name || '').trim() || `Train ${resolvedTask} on ${ds.name}`,
      taskType: resolvedTask,
      datasetId: ds.id,
      datasetName: ds.name,
      modelTarget: `Sayol-${resolvedTask}-NextGen`,
      epochs: cleanEpochs,
      currentEpoch: 1,
      learningRate: Number(learningRate) || 0.0001,
      batchSize: Number(batchSize) || 32,
      currentLoss: 0.65,
      targetMetricName: resolvedTask === 'STT' ? 'WER (%)' : resolvedTask === 'TTS' ? 'MOS (1-5)' : 'BLEU',
      currentMetricValue: resolvedTask === 'STT' ? 24.5 : resolvedTask === 'TTS' ? 3.4 : 22.0,
      status: 'running',
      logs: [
        `[Preview Mode] No external GPU worker connected — simulating pipeline lifecycle locally.`,
        `[Dataset Loader] Snapshot "${ds.name}" (${ds.totalSamples} samples) selected.`,
        `[Config] Optimizer AdamW, LR: ${learningRate}, Batch: ${batchSize}, Epochs: ${cleanEpochs}.`,
        `[Epoch 1/${cleanEpochs}] Loss: 0.6500 | Export manifest in Voice Data Engine to run on Colab/GPU.`,
      ],
      lossHistory: [0.65],
      startedAt: new Date().toISOString(),
    };

    trainingJobs.unshift(newJob);
    addAudit('TRAINING_JOB_START', 'TrainingJob', newJob.id, `Started preview training job ${newJob.name}`, users[0]);
    res.json({ success: true, job: newJob });
  });

  app.post('/api/admin/training/jobs/:id/action', (req, res) => {
    const { action } = req.body || {};
    const job = trainingJobs.find(j => j.id === req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });

    if (action === 'pause') {
      job.status = 'paused';
      job.logs.push(`[Paused] Job paused at epoch ${job.currentEpoch}/${job.epochs}.`);
    } else if (action === 'resume') {
      job.status = 'running';
      job.logs.push(`[Resumed] Job resumed from epoch ${job.currentEpoch}/${job.epochs}.`);
    } else if (action === 'abort') {
      job.status = 'failed';
      job.logs.push(`[Aborted] Job stopped by administrator at epoch ${job.currentEpoch}/${job.epochs}.`);
    } else if (action === 'advance') {
      if (job.currentEpoch < job.epochs) {
        job.currentEpoch += 1;
        job.currentLoss = Math.max(0.02, Number((job.currentLoss * 0.95).toFixed(4)));
        job.lossHistory.push(job.currentLoss);
        job.logs.push(`[Epoch ${job.currentEpoch}/${job.epochs}] Loss: ${job.currentLoss} | Step OK (preview)`);
      }
      if (job.currentEpoch >= job.epochs) {
        job.status = 'completed';
        job.completedAt = new Date().toISOString();
        job.logs.push(`[Job Complete] Preview simulation reached final epoch.`);
      }
    } else {
      return res.status(400).json({ error: 'Unsupported job action.' });
    }

    res.json({ success: true, job });
  });

  app.delete('/api/admin/training/jobs/:id', (req, res) => {
    const idx = trainingJobs.findIndex(j => j.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Job not found.' });
    const [removed] = trainingJobs.splice(idx, 1);
    addAudit('TRAINING_JOB_DELETE', 'TrainingJob', removed.id, `Deleted training job ${removed.name}`, users[0]);
    res.json({ success: true });
  });

  // Dialects listing
  app.get('/api/dialects', (req, res) => {
    res.json({ dialects: MANIPURI_DIALECTS });
  });

  // ======================================================
  // SAYOL AI – CENTRALIZED OPUS VOICE COMPRESSION API
  // ======================================================
  app.use('/api', createVoiceCompressionRouter());

  // ======================================================
  // UNIFIED MANIPURI LANGUAGE KNOWLEDGE API (v1)
  // ======================================================
  app.use(
    '/api/v1',
    createUnifiedApiRouter({
      runtime: knowledgeRuntime,
      getDictionary: () => dictionary,
      getPhrases: () => phrases,
      getSentences: () => sentences,
      setDictionary: next => {
        dictionary = next;
      },
      setPhrases: next => {
        phrases = next;
      },
      setSentences: next => {
        sentences = next;
      },
      getActiveVersion: () => activeDictionaryVersion,
      setActiveVersion: v => {
        activeDictionaryVersion = v;
      },
      getVersions: () => dictionaryVersions,
      getKnowledgeConfig: () => knowledgeConfig,
      getKnowledgeMetrics: () => knowledgeMetrics,
      getFeedbacks: () => userFeedbacks,
      getAdminUser: () => users[0],
      addAudit,
    })
  );

  // ======================================================
  // SAYOL AI – PHASE 5: AI LEARNING & CONVERSATION PLATFORM
  // ======================================================
  app.use(
    '/api/phase5',
    createPhase5Router({
      knowledgeRuntime,
      getDictionary: () => dictionary,
      getPhrases: () => phrases,
      getSentences: () => sentences,
      getActiveVersion: () => activeDictionaryVersion,
    })
  );

  // ======================================================
  // SAYOL AI – VOICE & DATASET STUDIO (PostgreSQL Backed)
  // ======================================================
  app.use(
    '/api',
    createVoiceStudioRouter({
      knowledgeRuntime,
      getDictionary: () => dictionary,
      getActiveVersion: () => activeDictionaryVersion,
    })
  );

  // ======================================================
  // SAYOL AI – AUDIO COMPRESSION, SIGNED STORAGE & PREP
  // ======================================================
  app.use('/api', createStorageUploadRouter());

  // ======================================================
  // SAYOL AI – COMMUNITY CONTRIBUTIONS, WALLETS & REWARDS
  // ======================================================
  app.use('/api', createRewardsRouter());

  // ======================================================
  // SAYOL AI – UNIFIED ADMIN DATABASE & HISTORY HUB
  // ======================================================
  app.use('/api', createUnifiedAdminRouter());

  // ======================================================
  // SAYOL AI – CENTRALIZED MANIPURI VOICE DATA ENGINE API
  // ======================================================
  app.use('/api', createVoiceDataEngineRouter());

  // ==========================================
  // VITE DEV SERVER INTEGRATION
  // ==========================================

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, watch: null },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (!transformed) return next();
        const patchedCode = transformed.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR disabled: WebSocket transport suppressed */'
          )
          .replace(
            'wsTransport.send(data);',
            'if (typeof wsTransport.send === "function") try { wsTransport.send(data); } catch {}'
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        return res.send(patchedCode);
      } catch (err) {
        return next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist/index.html'));
    });
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[SAYOL AI] Full-stack engine running on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch(err => {
  console.error('[SAYOL AI] Fatal bootstrap error:', err);
  process.exit(1);
});
