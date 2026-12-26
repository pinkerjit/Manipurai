/**
 * SAYOL AI – Unified Manipuri Language Knowledge API Router (v1)
 * Modular Express router exposing all 10 Core API services,
 * developer docs (OpenAPI 3.1), API key management, monitoring,
 * cache invalidation, and backup/restore controls.
 */

import express, { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import {
  ALL_API_SCOPES,
  ApiScope,
  KnowledgeApiRuntime,
  RetrievalTier,
  VerificationStatus,
  formatPhraseEntry,
  formatSentenceEntry,
  formatWordEntry,
  paginate,
  resolveWithRetrievalPriority,
} from './knowledgeApiCore';
import {
  checkManipuriSpellings,
  generateKnowledgeGroundedChatResponse,
  retrieveGroundingContext,
  DictionaryVersionRecord,
} from '../utils/knowledgeEngine';
import { generateIPA, meiteiMayekToRoman } from '../utils/linguistics';
import {
  DictionaryEntry,
  PhraseEntry,
  SentenceEntry,
  User,
} from '../types';

export interface UnifiedApiDependencies {
  runtime: KnowledgeApiRuntime;
  getDictionary: () => DictionaryEntry[];
  getPhrases: () => PhraseEntry[];
  getSentences: () => SentenceEntry[];
  setDictionary: (next: DictionaryEntry[]) => void;
  setPhrases: (next: PhraseEntry[]) => void;
  setSentences: (next: SentenceEntry[]) => void;
  getActiveVersion: () => string;
  setActiveVersion: (v: string) => void;
  getVersions: () => DictionaryVersionRecord[];
  getKnowledgeConfig: () => {
    enabledFeatures: Record<string, boolean>;
    retrievalPriority: string;
    requireHighConfidence: boolean;
  };
  getKnowledgeMetrics: () => {
    totalGroundingQueries: number;
    userReportsCount: number;
  };
  getFeedbacks: () => {
    id: string;
    sourceText: string;
    targetText: string;
    suggestedCorrection?: string;
    reason: string;
    status: 'pending' | 'accepted' | 'dismissed';
    createdAt: string;
  }[];
  getAdminUser: () => User;
  addAudit: (action: string, entityType: string, entityId: string, details: string, user: { id: string; name: string }) => void;
}

interface TracedRequest extends Request {
  requestId?: string;
  startTimeMs?: number;
  apiCallerType?: 'internal' | 'api_key';
  apiKeyPrefix?: string | null;
  cacheStatus?: 'HIT' | 'MISS' | 'BYPASS';
  retrievalTier?: RetrievalTier;
  verificationStatus?: VerificationStatus;
  traceQuery?: string;
}

export function createUnifiedApiRouter(deps: UnifiedApiDependencies): express.Router {
  const router = express.Router();
  const { runtime } = deps;

  // Request tracing & standard headers middleware
  router.use((req: TracedRequest, res: Response, next: NextFunction) => {
    const requestId = `req_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    req.requestId = requestId;
    req.startTimeMs = Date.now();
    req.cacheStatus = 'BYPASS';
    req.apiCallerType = 'internal';
    req.apiKeyPrefix = null;

    res.setHeader('X-Request-Id', requestId);
    res.setHeader('X-Sayol-API-Version', 'v1');
    res.setHeader('X-Sayol-Dictionary-Version', deps.getActiveVersion());

    res.on('finish', () => {
      // Avoid polluting trace ring buffer with polling monitoring endpoint itself
      if (req.path === '/admin/monitoring') return;
      runtime.recordTrace({
        requestId,
        method: req.method,
        path: `/api/v1${req.path}`,
        statusCode: res.statusCode,
        latencyMs: Math.max(1, Date.now() - (req.startTimeMs || Date.now())),
        cacheStatus: req.cacheStatus || 'BYPASS',
        callerType: req.apiCallerType || 'internal',
        keyPrefix: req.apiKeyPrefix || null,
        retrievalTier: req.retrievalTier,
        verificationStatus: req.verificationStatus,
        query: req.traceQuery,
      });
    });

    next();
  });

  // Extract optional API key from Authorization Bearer or X-API-Key header
  const extractApiKey = (req: Request): string | null => {
    const auth = req.headers.authorization;
    if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
      return auth.slice(7).trim();
    }
    const headerKey = req.headers['x-api-key'];
    if (typeof headerKey === 'string' && headerKey.trim()) {
      return headerKey.trim();
    }
    return null;
  };

  // Scope enforcement middleware:
  // If an API key header is provided, validate strictly (hash, expiry, revocation, scope, rate limit, quota).
  // Internal first-party SPA requests without an API key are permitted with default internal headers.
  const requireScope = (scope: ApiScope) => (req: TracedRequest, res: Response, next: NextFunction) => {
    const rawKey = extractApiKey(req);
    if (!rawKey) {
      res.setHeader('X-RateLimit-Limit', '1000');
      res.setHeader('X-RateLimit-Remaining', '999');
      return next();
    }

    const authResult = runtime.authenticateApiKey(rawKey, scope);
    if (authResult.rateLimit) {
      res.setHeader('X-RateLimit-Limit', String(authResult.rateLimit.limit));
      res.setHeader('X-RateLimit-Remaining', String(authResult.rateLimit.remaining));
      res.setHeader('X-RateLimit-Reset', String(authResult.rateLimit.resetAt));
    }

    if (!authResult.ok) {
      return res.status(authResult.status || 401).json({
        error: authResult.error,
        requestId: req.requestId,
        apiVersion: 'v1',
      });
    }

    req.apiCallerType = 'api_key';
    req.apiKeyPrefix = authResult.record?.keyPrefix || null;
    next();
  };

  // ======================================================
  // 1. DICTIONARY SEARCH API
  // ======================================================
  router.get('/dictionary/search', requireScope('dictionary:read'), (req: TracedRequest, res: Response) => {
    const q = String(req.query.q || '').trim();
    const dialect = String(req.query.dialect || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim().toLowerCase();
    const partOfSpeech = String(req.query.partOfSpeech || '').trim().toLowerCase();
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;
    req.traceQuery = q;

    const cacheKey = `search:${q.toLowerCase()}:${dialect}:${category}:${partOfSpeech}:${page}:${limit}`;
    const cached = runtime.getCached<any>(cacheKey);
    if (cached) {
      req.cacheStatus = 'HIT';
      res.setHeader('X-Cache-Status', 'HIT');
      return res.json({ ...cached, requestId: req.requestId });
    }

    req.cacheStatus = 'MISS';
    res.setHeader('X-Cache-Status', 'MISS');

    const activeVersion = deps.getActiveVersion();
    const indexes = runtime.getIndexes();
    let entries = Array.from(indexes.wordsById.values());

    if (category) entries = entries.filter(d => d.category.toLowerCase() === category);
    if (dialect) entries = entries.filter(d => d.dialect.toLowerCase().includes(dialect));
    if (partOfSpeech) entries = entries.filter(d => d.partOfSpeech.toLowerCase() === partOfSpeech);

    if (q) {
      const qLower = q.toLowerCase();
      entries = entries.filter(
        d =>
          d.wordEnglish.toLowerCase().includes(qLower) ||
          d.wordRomanized.toLowerCase().includes(qLower) ||
          d.wordMeitei.includes(q) ||
          d.meaning.toLowerCase().includes(qLower) ||
          d.alternativeSpellings.some(alt => alt.toLowerCase().includes(qLower))
      );
    }

    const formatted = entries.map(w => formatWordEntry(w, activeVersion));
    const paged = paginate(formatted, page, limit);

    req.retrievalTier = 'exact_dictionary_match';
    req.verificationStatus = 'verified_dictionary';

    const payload = {
      apiVersion: 'v1',
      dictionaryVersion: activeVersion,
      total: paged.pagination.total,
      limit: paged.pagination.limit,
      pagination: paged.pagination,
      results: paged.data,
    };

    runtime.setCached(cacheKey, payload);
    res.json({ ...payload, requestId: req.requestId });
  });

  // ======================================================
  // 2. WORD LOOKUP API
  // ======================================================
  router.get('/dictionary/word/:id', requireScope('lookup:read'), (req: TracedRequest, res: Response) => {
    const activeVersion = deps.getActiveVersion();
    const word = runtime.getIndexes().wordsById.get(req.params.id);
    if (!word) {
      return res.status(404).json({
        error: 'Approved word entry not found.',
        requestId: req.requestId,
        dictionaryVersion: activeVersion,
      });
    }
    const entry = formatWordEntry(word, activeVersion);
    req.retrievalTier = entry.retrievalTier;
    req.verificationStatus = entry.verificationStatus;
    res.json({ apiVersion: 'v1', dictionaryVersion: activeVersion, requestId: req.requestId, entry });
  });

  router.get('/lookup/word', requireScope('lookup:read'), (req: TracedRequest, res: Response) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.status(400).json({ error: 'Query parameter "q" is required.', requestId: req.requestId });
    req.traceQuery = q;

    const cacheKey = `lookup:word:${q.toLowerCase()}`;
    const cached = runtime.getCached<any>(cacheKey);
    if (cached) {
      req.cacheStatus = 'HIT';
      res.setHeader('X-Cache-Status', 'HIT');
      req.retrievalTier = cached.retrievalTier;
      req.verificationStatus = cached.verificationStatus;
      return res.json({ ...cached, requestId: req.requestId });
    }

    req.cacheStatus = 'MISS';
    res.setHeader('X-Cache-Status', 'MISS');

    const activeVersion = deps.getActiveVersion();
    const resolved = resolveWithRetrievalPriority(q, runtime.getIndexes(), activeVersion);
    req.retrievalTier = resolved.tierUsed;
    req.verificationStatus = resolved.primary.verificationStatus;

    const payload = {
      apiVersion: 'v1',
      dictionaryVersion: activeVersion,
      query: q,
      detectedScript: resolved.detectedScript,
      retrievalTier: resolved.tierUsed,
      verificationStatus: resolved.primary.verificationStatus,
      entry: resolved.primary,
      matches: resolved.matches,
    };
    runtime.setCached(cacheKey, payload);
    res.json({ ...payload, requestId: req.requestId });
  });

  // ======================================================
  // 3. PHRASE LOOKUP API
  // ======================================================
  router.get('/dictionary/phrases', requireScope('lookup:read'), (req: TracedRequest, res: Response) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;
    const activeVersion = deps.getActiveVersion();
    req.traceQuery = q;

    let list = Array.from(runtime.getIndexes().phrasesById.values());
    if (q) {
      list = list.filter(
        p =>
          p.english.toLowerCase().includes(q) ||
          p.romanized.toLowerCase().includes(q) ||
          p.meiteiMayek.includes(q) ||
          p.literalMeaning.toLowerCase().includes(q)
      );
    }
    const paged = paginate(list.map(p => formatPhraseEntry(p, activeVersion)), page, limit);
    req.retrievalTier = 'approved_phrase_match';
    req.verificationStatus = 'verified_phrase';
    res.json({ apiVersion: 'v1', dictionaryVersion: activeVersion, requestId: req.requestId, ...paged });
  });

  router.get('/dictionary/phrase/:id', requireScope('lookup:read'), (req: TracedRequest, res: Response) => {
    const activeVersion = deps.getActiveVersion();
    const phrase = runtime.getIndexes().phrasesById.get(req.params.id);
    if (!phrase) {
      return res.status(404).json({ error: 'Approved phrase entry not found.', requestId: req.requestId });
    }
    const entry = formatPhraseEntry(phrase, activeVersion);
    req.retrievalTier = entry.retrievalTier;
    req.verificationStatus = entry.verificationStatus;
    res.json({ apiVersion: 'v1', dictionaryVersion: activeVersion, requestId: req.requestId, entry, phrase });
  });

  router.get('/lookup/phrase', requireScope('lookup:read'), (req: TracedRequest, res: Response) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.status(400).json({ error: 'Query parameter "q" is required.', requestId: req.requestId });
    req.traceQuery = q;
    const activeVersion = deps.getActiveVersion();
    const qLower = q.toLowerCase();
    const hits = Array.from(runtime.getIndexes().phrasesById.values())
      .filter(
        p =>
          p.english.toLowerCase().includes(qLower) ||
          p.romanized.toLowerCase().includes(qLower) ||
          p.meiteiMayek.includes(q)
      )
      .map(p => formatPhraseEntry(p, activeVersion));

    req.retrievalTier = hits.length > 0 ? 'approved_phrase_match' : 'ai_generated_suggestion';
    req.verificationStatus = hits.length > 0 ? 'verified_phrase' : 'ai_generated_suggestion';
    res.json({
      apiVersion: 'v1',
      dictionaryVersion: activeVersion,
      requestId: req.requestId,
      total: hits.length,
      matches: hits,
    });
  });

  // ======================================================
  // 4. SENTENCE LOOKUP API
  // ======================================================
  router.get('/dictionary/sentences', requireScope('lookup:read'), (req: TracedRequest, res: Response) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;
    const activeVersion = deps.getActiveVersion();
    req.traceQuery = q;

    let list = Array.from(runtime.getIndexes().sentencesById.values());
    if (q) {
      list = list.filter(
        s =>
          s.english.toLowerCase().includes(q) ||
          s.romanized.toLowerCase().includes(q) ||
          s.meiteiMayek.includes(q)
      );
    }
    const paged = paginate(list.map(s => formatSentenceEntry(s, activeVersion)), page, limit);
    req.retrievalTier = 'approved_sentence_match';
    req.verificationStatus = 'verified_sentence';
    res.json({ apiVersion: 'v1', dictionaryVersion: activeVersion, requestId: req.requestId, ...paged });
  });

  router.get('/dictionary/sentence/:id', requireScope('lookup:read'), (req: TracedRequest, res: Response) => {
    const activeVersion = deps.getActiveVersion();
    const sentence = runtime.getIndexes().sentencesById.get(req.params.id);
    if (!sentence) {
      return res.status(404).json({ error: 'Approved sentence entry not found.', requestId: req.requestId });
    }
    const entry = formatSentenceEntry(sentence, activeVersion);
    req.retrievalTier = entry.retrievalTier;
    req.verificationStatus = entry.verificationStatus;
    res.json({ apiVersion: 'v1', dictionaryVersion: activeVersion, requestId: req.requestId, entry, sentence });
  });

  router.get('/lookup/sentence', requireScope('lookup:read'), (req: TracedRequest, res: Response) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.status(400).json({ error: 'Query parameter "q" is required.', requestId: req.requestId });
    req.traceQuery = q;
    const activeVersion = deps.getActiveVersion();
    const qLower = q.toLowerCase();
    const hits = Array.from(runtime.getIndexes().sentencesById.values())
      .filter(
        s =>
          s.english.toLowerCase().includes(qLower) ||
          s.romanized.toLowerCase().includes(qLower) ||
          s.meiteiMayek.includes(q)
      )
      .map(s => formatSentenceEntry(s, activeVersion));

    req.retrievalTier = hits.length > 0 ? 'approved_sentence_match' : 'ai_generated_suggestion';
    req.verificationStatus = hits.length > 0 ? 'verified_sentence' : 'ai_generated_suggestion';
    res.json({
      apiVersion: 'v1',
      dictionaryVersion: activeVersion,
      requestId: req.requestId,
      total: hits.length,
      matches: hits,
    });
  });

  // ======================================================
  // 5. TRANSLATION CONTEXT API (6-Tier Priority)
  // ======================================================
  router.post('/translation/context', requireScope('translation:read'), (req: TracedRequest, res: Response) => {
    const text = String(req.body?.text || '').trim();
    const targetScript = String(req.body?.targetScript || 'meitei_mayek');
    if (!text) return res.status(400).json({ error: 'Field "text" is required.', requestId: req.requestId });
    req.traceQuery = text;

    const metrics = deps.getKnowledgeMetrics();
    metrics.totalGroundingQueries += 1;

    const activeVersion = deps.getActiveVersion();
    const resolved = resolveWithRetrievalPriority(text, runtime.getIndexes(), activeVersion);
    const grounding = retrieveGroundingContext(text, deps.getDictionary(), deps.getSentences(), deps.getPhrases(), activeVersion);

    req.retrievalTier = resolved.tierUsed;
    req.verificationStatus = resolved.primary.verificationStatus;

    res.json({
      apiVersion: 'v1',
      dictionaryVersion: activeVersion,
      requestId: req.requestId,
      query: text,
      targetScript,
      detectedScript: resolved.detectedScript,
      retrievalTier: resolved.tierUsed,
      verificationStatus: resolved.primary.verificationStatus,
      entry: resolved.primary,
      matches: resolved.matches,
      supportingExamples: grounding.relevantSentences,
      supportingPhrases: grounding.relevantPhrases,
      retrievalLatencyMs: grounding.retrievalLatencyMs,
    });
  });

  // ======================================================
  // 6. PRONUNCIATION API
  // ======================================================
  const handlePronunciationById = (req: TracedRequest, res: Response) => {
    const activeVersion = deps.getActiveVersion();
    const word = runtime.getIndexes().wordsById.get(req.params.id);
    if (!word) {
      return res.status(404).json({ error: 'Approved pronunciation record not found.', requestId: req.requestId });
    }
    const entry = formatWordEntry(word, activeVersion);
    req.retrievalTier = entry.retrievalTier;
    req.verificationStatus = entry.verificationStatus;
    res.json({
      apiVersion: 'v1',
      dictionaryVersion: activeVersion,
      requestId: req.requestId,
      entryId: word.id,
      englishText: word.wordEnglish,
      romanizedManipuri: word.wordRomanized,
      meiteiMayek: word.wordMeitei,
      ipa: entry.ipa,
      dialect: word.dialect,
      alternativeSpellings: word.alternativeSpellings,
      approvedPronunciationReferences: entry.approvedPronunciationReferences,
      hasApprovedHumanRecording: entry.approvedPronunciationReferences.length > 0,
      verificationStatus: entry.verificationStatus,
      retrievalTier: entry.retrievalTier,
    });
  };
  router.get('/pronunciation/:id', requireScope('speech:read'), handlePronunciationById);
  router.get('/dictionary/pronunciation/:id', requireScope('speech:read'), handlePronunciationById);

  // ======================================================
  // 7. AUDIO REFERENCE API (Approved & Consented Only)
  // ======================================================
  router.get('/audio/references', requireScope('speech:read'), (req: TracedRequest, res: Response) => {
    const dialect = String(req.query.dialect || '').trim().toLowerCase();
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;

    let refs = runtime.getApprovedAudioReferences();
    if (dialect) refs = refs.filter(r => r.dialect.toLowerCase().includes(dialect));
    const paged = paginate(refs, page, limit);

    res.json({
      apiVersion: 'v1',
      dictionaryVersion: deps.getActiveVersion(),
      requestId: req.requestId,
      policy: 'Approved and license-consented recordings only.',
      ...paged,
    });
  });

  // ======================================================
  // 8. STT VOCABULARY API
  // ======================================================
  router.get('/stt/vocabulary', requireScope('speech:read'), (req: TracedRequest, res: Response) => {
    const dialect = String(req.query.dialect || '').trim();
    const cacheKey = `stt:vocab:${dialect.toLowerCase()}`;
    const cached = runtime.getCached<any>(cacheKey);
    if (cached) {
      req.cacheStatus = 'HIT';
      res.setHeader('X-Cache-Status', 'HIT');
      return res.json({ ...cached, requestId: req.requestId });
    }
    req.cacheStatus = 'MISS';
    res.setHeader('X-Cache-Status', 'MISS');
    const vocab = runtime.buildSttVocabulary(dialect || undefined);
    const payload = { apiVersion: 'v1', ...vocab };
    runtime.setCached(cacheKey, payload);
    res.json({ ...payload, requestId: req.requestId });
  });

  // ======================================================
  // 9. TTS PRONUNCIATION API (Never fabricates recordings)
  // ======================================================
  router.post('/tts/pronunciation', requireScope('speech:read'), (req: TracedRequest, res: Response) => {
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'Field "text" is required.', requestId: req.requestId });
    req.traceQuery = text;

    const activeVersion = deps.getActiveVersion();
    const resolved = resolveWithRetrievalPriority(text, runtime.getIndexes(), activeVersion);
    const romanized =
      resolved.detectedScript === 'meitei_mayek' ? meiteiMayekToRoman(text) : resolved.primary.romanizedManipuri;

    req.retrievalTier = resolved.tierUsed;
    req.verificationStatus = resolved.primary.verificationStatus;

    res.json({
      apiVersion: 'v1',
      dictionaryVersion: activeVersion,
      requestId: req.requestId,
      inputText: text,
      romanizedManipuri: romanized,
      meiteiMayek: resolved.primary.meiteiMayek,
      ipa: generateIPA(romanized),
      entryId: resolved.primary.entryId,
      verificationStatus: resolved.primary.verificationStatus,
      retrievalTier: resolved.tierUsed,
      dialect: resolved.primary.dialect,
      approvedPronunciationReferences: resolved.primary.approvedPronunciationReferences,
      useHumanRecording: resolved.primary.approvedPronunciationReferences.length > 0,
      synthesisFallbackAllowed: true,
      note:
        resolved.primary.approvedPronunciationReferences.length > 0
          ? 'Approved human recording available for direct reference playback.'
          : 'No approved human recording exists for this entry; use neural/formant synthesis fallback without labeling it as a human recording.',
    });
  });

  // ======================================================
  // 10. LANGUAGE FEEDBACK API
  // ======================================================
  const handleFeedbackSubmit = (req: TracedRequest, res: Response) => {
    const { sourceText, targetText, suggestedCorrection, reason } = req.body || {};
    if (!sourceText || !reason) {
      return res.status(400).json({ error: 'Fields "sourceText" and "reason" are required.', requestId: req.requestId });
    }
    const feedback = {
      id: `fb_${Date.now()}`,
      sourceText: String(sourceText).slice(0, 500),
      targetText: String(targetText || '').slice(0, 500),
      suggestedCorrection: suggestedCorrection ? String(suggestedCorrection).slice(0, 500) : undefined,
      reason: String(reason).slice(0, 300),
      status: 'pending' as const,
      createdAt: new Date().toISOString(),
    };
    deps.getFeedbacks().unshift(feedback);
    deps.getKnowledgeMetrics().userReportsCount += 1;
    deps.addAudit('DICTIONARY_FEEDBACK', 'Feedback', feedback.id, `Feedback reported: "${feedback.reason}"`, deps.getAdminUser());
    res.status(201).json({
      apiVersion: 'v1',
      requestId: req.requestId,
      success: true,
      message: 'Feedback logged for linguist review.',
      feedback,
    });
  };
  router.post('/feedback', requireScope('feedback:write'), handleFeedbackSubmit);
  router.post('/dictionary/feedback', requireScope('feedback:write'), handleFeedbackSubmit);

  // ======================================================
  // GROUNDED AI HELPERS (Chatbot, Spellcheck, Grounding)
  // ======================================================
  router.post('/knowledge/ground', requireScope('dictionary:read'), (req: TracedRequest, res: Response) => {
    const query = String(req.body?.query || '').trim();
    if (!query) return res.status(400).json({ error: 'Query is required.', requestId: req.requestId });
    req.traceQuery = query;
    deps.getKnowledgeMetrics().totalGroundingQueries += 1;
    const context = retrieveGroundingContext(query, deps.getDictionary(), deps.getSentences(), deps.getPhrases(), deps.getActiveVersion());
    res.json({ apiVersion: 'v1', requestId: req.requestId, success: true, context });
  });

  router.post('/knowledge/spellcheck', requireScope('lookup:read'), (req: TracedRequest, res: Response) => {
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'Text is required for spellcheck.', requestId: req.requestId });
    req.traceQuery = text;
    const results = checkManipuriSpellings(text, deps.getDictionary());
    res.json({ apiVersion: 'v1', requestId: req.requestId, success: true, results, version: deps.getActiveVersion() });
  });

  router.post('/knowledge/chat', requireScope('translation:read'), (req: TracedRequest, res: Response) => {
    const message = String(req.body?.message || '').trim();
    if (!message) return res.status(400).json({ error: 'Message is required.', requestId: req.requestId });
    req.traceQuery = message;
    deps.getKnowledgeMetrics().totalGroundingQueries += 1;
    const activeVersion = deps.getActiveVersion();
    const resolved = resolveWithRetrievalPriority(message, runtime.getIndexes(), activeVersion);
    const context = retrieveGroundingContext(message, deps.getDictionary(), deps.getSentences(), deps.getPhrases(), activeVersion);
    const answer = generateKnowledgeGroundedChatResponse(message, context);
    req.retrievalTier = resolved.tierUsed;
    req.verificationStatus = resolved.primary.verificationStatus;

    res.json({
      apiVersion: 'v1',
      requestId: req.requestId,
      success: true,
      answer,
      unifiedEntry: resolved.primary,
      retrievalTier: resolved.tierUsed,
      context,
      dictionaryVersion: activeVersion,
    });
  });

  // ======================================================
  // OPENAPI 3.1 SPECIFICATION (Developer Docs)
  // ======================================================
  router.get('/openapi.json', (req: TracedRequest, res: Response) => {
    res.json({
      openapi: '3.1.0',
      info: {
        title: 'SAYOL AI – Unified Manipuri Language Knowledge API',
        version: '1.0.0',
        description: 'Centralized verified dictionary, phrase, sentence, pronunciation, audio reference, STT vocabulary, TTS pronunciation, and feedback API for Manipuri (English, Romanized, and Meitei Mayek).',
      },
      servers: [{ url: '/api/v1' }],
      components: {
        securitySchemes: {
          BearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'sayol_live_...' },
          ApiKeyHeader: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
        },
      },
      paths: {
        '/dictionary/search': { get: { summary: 'Search approved dictionary words (paginated & cached)' } },
        '/lookup/word': { get: { summary: '6-tier word lookup with verified status and citations' } },
        '/dictionary/word/{id}': { get: { summary: 'Fetch approved word by ID' } },
        '/lookup/phrase': { get: { summary: 'Search approved cultural idioms and phrases' } },
        '/dictionary/phrase/{id}': { get: { summary: 'Fetch approved phrase by ID' } },
        '/lookup/sentence': { get: { summary: 'Search approved example sentences' } },
        '/dictionary/sentence/{id}': { get: { summary: 'Fetch approved sentence by ID' } },
        '/translation/context': { post: { summary: 'Retrieve 6-tier verified context for translation' } },
        '/pronunciation/{id}': { get: { summary: 'Fetch IPA and approved human audio references' } },
        '/audio/references': { get: { summary: 'List approved and license-consented audio recordings' } },
        '/stt/vocabulary': { get: { summary: 'Export approved vocabulary hints for STT adaptation' } },
        '/tts/pronunciation': { post: { summary: 'Resolve approved recording or synthesis IPA fallback' } },
        '/feedback': { post: { summary: 'Submit language anomaly or correction report' } },
      },
    });
  });

  // ======================================================
  // ADMIN & DEVELOPER MANAGEMENT ENDPOINTS
  // ======================================================

  router.get('/admin/knowledge/config', requireScope('admin:manage'), (req: TracedRequest, res: Response) => {
    res.json({
      config: deps.getKnowledgeConfig(),
      metrics: deps.getKnowledgeMetrics(),
      activeVersion: deps.getActiveVersion(),
      verifiedWordsCount: runtime.getIndexes().publishedWords,
      verifiedPhrasesCount: runtime.getIndexes().publishedPhrases,
      verifiedSentencesCount: runtime.getIndexes().publishedSentences,
      versions: deps.getVersions(),
      feedbacks: deps.getFeedbacks(),
    });
  });

  router.post('/admin/knowledge/config', requireScope('admin:manage'), (req: TracedRequest, res: Response) => {
    const config = deps.getKnowledgeConfig();
    const { enabledFeatures, retrievalPriority, requireHighConfidence } = req.body || {};
    if (enabledFeatures && typeof enabledFeatures === 'object') {
      config.enabledFeatures = { ...config.enabledFeatures, ...enabledFeatures };
    }
    if (typeof retrievalPriority === 'string') config.retrievalPriority = retrievalPriority;
    if (typeof requireHighConfidence === 'boolean') config.requireHighConfidence = requireHighConfidence;
    deps.addAudit('KNOWLEDGE_CONFIG_UPDATE', 'Config', 'knowledge_engine', 'Updated AI integration toggles', deps.getAdminUser());
    res.json({ success: true, config });
  });

  router.post('/admin/knowledge/rollback', requireScope('admin:manage'), (req: TracedRequest, res: Response) => {
    const { targetVersion } = req.body || {};
    const versions = deps.getVersions();
    const versionRecord = versions.find(v => v.version === targetVersion);
    if (!versionRecord) return res.status(404).json({ error: 'Target version not found.' });
    versions.forEach(v => {
      v.active = v.version === targetVersion;
    });
    deps.setActiveVersion(targetVersion);
    runtime.invalidateAndRebuild();
    deps.addAudit('DICTIONARY_ROLLBACK', 'Dictionary', targetVersion, `Rolled back active dictionary knowledge snapshot to ${targetVersion}`, deps.getAdminUser());
    res.json({ success: true, activeVersion: targetVersion });
  });

  router.post('/admin/knowledge/feedback/:id/resolve', requireScope('admin:manage'), (req: TracedRequest, res: Response) => {
    const { status = 'accepted' } = req.body || {};
    const fb = deps.getFeedbacks().find(f => f.id === req.params.id);
    if (!fb) return res.status(404).json({ error: 'Feedback report not found.' });
    fb.status = status === 'dismissed' ? 'dismissed' : 'accepted';
    deps.addAudit('FEEDBACK_RESOLVED', 'Feedback', fb.id, `Marked feedback ${fb.id} as ${fb.status}`, deps.getAdminUser());
    res.json({ success: true, feedback: fb });
  });

  // API Keys CRUD (hashed storage — plaintext shown ONLY on creation)
  router.get('/admin/api-keys', requireScope('admin:manage'), (_req: Request, res: Response) => {
    res.json({
      keys: runtime.listApiKeys(),
      availableScopes: ALL_API_SCOPES,
    });
  });

  router.post('/admin/api-keys', requireScope('admin:manage'), (req: TracedRequest, res: Response) => {
    const { name, ownerEmail, scopes, rateLimitPerMin, monthlyQuota, expiresInDays, env } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'API key name is required.', requestId: req.requestId });
    }
    const validScopes: ApiScope[] = Array.isArray(scopes)
      ? scopes.filter((s: any): s is ApiScope => ALL_API_SCOPES.includes(s))
      : ['dictionary:read', 'lookup:read'];

    const created = runtime.createApiKey({
      name: String(name),
      ownerEmail: String(ownerEmail || 'dev@sayol.ai'),
      scopes: validScopes,
      rateLimitPerMin: rateLimitPerMin ? Number(rateLimitPerMin) : 60,
      monthlyQuota: monthlyQuota ? Number(monthlyQuota) : 50_000,
      expiresInDays: expiresInDays ? Number(expiresInDays) : 90,
      env: env === 'test' ? 'test' : 'live',
    });

    deps.addAudit('API_KEY_CREATED', 'ApiKey', created.record.id, `Created API key "${created.record.name}" (${created.record.keyPrefix})`, deps.getAdminUser());
    res.status(201).json({
      success: true,
      key: created.record,
      rawKey: created.rawKey, // Returned once only — never stored in plaintext
      warning: 'Copy this API key now. For security, only its SHA-256 hash is stored on the server.',
    });
  });

  router.patch('/admin/api-keys/:id', requireScope('admin:manage'), (req: TracedRequest, res: Response) => {
    const updated = runtime.updateApiKey(req.params.id, req.body || {});
    if (!updated) return res.status(404).json({ error: 'API key not found.' });
    deps.addAudit('API_KEY_UPDATED', 'ApiKey', updated.id, `Updated limits/scopes for ${updated.keyPrefix}`, deps.getAdminUser());
    res.json({ success: true, key: updated });
  });

  router.post('/admin/api-keys/:id/revoke', requireScope('admin:manage'), (req: TracedRequest, res: Response) => {
    const revoked = runtime.revokeApiKey(req.params.id);
    if (!revoked) return res.status(404).json({ error: 'API key not found.' });
    deps.addAudit('API_KEY_REVOKED', 'ApiKey', revoked.id, `Revoked API key ${revoked.keyPrefix}`, deps.getAdminUser());
    res.json({ success: true, key: revoked });
  });

  // Monitoring & Cache Controls
  router.get('/admin/monitoring', requireScope('admin:manage'), (_req: Request, res: Response) => {
    res.json({
      apiVersion: 'v1',
      dictionaryVersion: deps.getActiveVersion(),
      ...runtime.getMonitoringSummary(),
    });
  });

  router.post('/admin/cache/invalidate', requireScope('admin:manage'), (_req: Request, res: Response) => {
    const result = runtime.invalidateAndRebuild();
    deps.addAudit('CACHE_INVALIDATED', 'Cache', 'knowledge_cache', `Cleared ${result.invalidatedEntries} cache items and rebuilt lexical indexes.`, deps.getAdminUser());
    res.json({ success: true, ...result });
  });

  // Backups & Restore
  router.get('/admin/backups', requireScope('admin:manage'), (_req: Request, res: Response) => {
    res.json({ backups: runtime.listBackups() });
  });

  router.post('/admin/backups', requireScope('admin:manage'), (req: TracedRequest, res: Response) => {
    const label = String(req.body?.label || `Backup ${deps.getActiveVersion()}`);
    const bkp = runtime.createBackup(label, deps.getAdminUser().name);
    deps.addAudit('BACKUP_CREATED', 'Backup', bkp.id, `Created knowledge backup "${bkp.label}" (${bkp.counts.words} words)`, deps.getAdminUser());
    const { snapshot: _snapshot, ...meta } = bkp;
    res.status(201).json({ success: true, backup: meta });
  });

  router.post('/admin/backups/:id/restore', requireScope('admin:manage'), (req: TracedRequest, res: Response) => {
    const backup = runtime.getBackup(req.params.id);
    if (!backup) return res.status(404).json({ error: 'Backup snapshot not found.' });
    deps.setDictionary(backup.snapshot.dictionary.map(d => ({ ...d })));
    deps.setPhrases(backup.snapshot.phrases.map(p => ({ ...p })));
    deps.setSentences(backup.snapshot.sentences.map(s => ({ ...s })));
    deps.setActiveVersion(backup.dictionaryVersion);
    runtime.invalidateAndRebuild();
    deps.addAudit('BACKUP_RESTORED', 'Backup', backup.id, `Restored dictionary backup "${backup.label}"`, deps.getAdminUser());
    res.json({ success: true, restoredVersion: backup.dictionaryVersion, counts: backup.counts });
  });

  return router;
}
