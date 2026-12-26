/**
 * SAYOL AI – Unified Manipuri Language Knowledge API Developer Portal
 * Interactive documentation, live sandbox runner, code snippets,
 * 6-tier retrieval reference, and OpenAPI 3.1 access.
 */

import React, { useState, useMemo } from 'react';
import {
  Code2,
  Play,
  Copy,
  Check,
  Terminal,
  Shield,
  BookOpen,
  Layers,
  ExternalLink,
  Clock,
  Database,
  CheckCircle2,
  AlertTriangle,
  KeyRound,
  ArrowLeft,
} from 'lucide-react';

interface ApiEndpointSpec {
  id: string;
  title: string;
  category: string;
  method: 'GET' | 'POST';
  path: string;
  scope: string;
  summary: string;
  defaultQuery?: string;
  defaultBody?: string;
  sampleNotes: string;
}

const CORE_API_ENDPOINTS: ApiEndpointSpec[] = [
  {
    id: 'search',
    title: 'Dictionary Search API',
    category: 'Core Lexicon',
    method: 'GET',
    path: '/api/v1/dictionary/search',
    scope: 'dictionary:read',
    summary: 'Indexed, paginated, and cached search across approved English, Romanized Manipuri, and Meitei Mayek entries.',
    defaultQuery: 'q=Khurumjari&page=1&limit=10',
    sampleNotes: 'Supports dialect, category, partOfSpeech, page, and limit query parameters.',
  },
  {
    id: 'lookup_word',
    title: 'Word Lookup API',
    category: 'Core Lexicon',
    method: 'GET',
    path: '/api/v1/lookup/word',
    scope: 'lookup:read',
    summary: '6-tier retrieval priority lookup returning structured citations, alternatives, IPA, and verification status.',
    defaultQuery: 'q=Khurumjari',
    sampleNotes: 'Never fabricates entryId or recordings when no approved entry exists.',
  },
  {
    id: 'lookup_phrase',
    title: 'Phrase Lookup API',
    category: 'Core Lexicon',
    method: 'GET',
    path: '/api/v1/lookup/phrase',
    scope: 'lookup:read',
    summary: 'Search approved Manipuri idioms, greetings, and cultural phrases across all three scripts.',
    defaultQuery: 'q=hello',
    sampleNotes: 'Also available by ID via GET /api/v1/dictionary/phrase/:id.',
  },
  {
    id: 'lookup_sentence',
    title: 'Sentence Lookup API',
    category: 'Core Lexicon',
    method: 'GET',
    path: '/api/v1/lookup/sentence',
    scope: 'lookup:read',
    summary: 'Retrieve approved dual-script example sentences with speaker dialect metadata.',
    defaultQuery: 'q=home',
    sampleNotes: 'Also available by ID via GET /api/v1/dictionary/sentence/:id.',
  },
  {
    id: 'translation_context',
    title: 'Translation Context API',
    category: 'AI Grounding',
    method: 'POST',
    path: '/api/v1/translation/context',
    scope: 'translation:read',
    summary: 'Supply 6-tier verified grounding context, supporting phrases, and examples before translation generation.',
    defaultBody: JSON.stringify({ text: 'Khurumjari', targetScript: 'meitei_mayek' }, null, 2),
    sampleNotes: 'Classifies responses from exact_dictionary_match down to ai_generated_suggestion.',
  },
  {
    id: 'pronunciation',
    title: 'Pronunciation API',
    category: 'Speech & Audio',
    method: 'GET',
    path: '/api/v1/pronunciation/dict_001',
    scope: 'speech:read',
    summary: 'Fetch IPA transcription, alternative spellings, and approved human pronunciation references for a word ID.',
    sampleNotes: 'Returns 404 if the word ID is not published/approved.',
  },
  {
    id: 'audio_references',
    title: 'Audio Reference API',
    category: 'Speech & Audio',
    method: 'GET',
    path: '/api/v1/audio/references',
    scope: 'speech:read',
    summary: 'Paginated catalog of strictly approved and license-consented community audio recordings.',
    defaultQuery: 'page=1&limit=10',
    sampleNotes: 'Excludes pending, rejected, or unconsented submissions.',
  },
  {
    id: 'stt_vocabulary',
    title: 'STT Vocabulary API',
    category: 'Speech & Audio',
    method: 'GET',
    path: '/api/v1/stt/vocabulary',
    scope: 'speech:read',
    summary: 'Cached vocabulary hints, alternative spellings, and boost weights for speech recognition adaptation.',
    defaultQuery: '',
    sampleNotes: 'Supports optional dialect filter query parameter.',
  },
  {
    id: 'tts_pronunciation',
    title: 'TTS Pronunciation API',
    category: 'Speech & Audio',
    method: 'POST',
    path: '/api/v1/tts/pronunciation',
    scope: 'speech:read',
    summary: 'Resolve approved human recordings or return verified IPA guidance for synthesis fallback.',
    defaultBody: JSON.stringify({ text: 'Khurumjari' }, null, 2),
    sampleNotes: 'Explicitly sets useHumanRecording: false when no real approved recording exists.',
  },
  {
    id: 'feedback',
    title: 'Language Feedback API',
    category: 'Quality Loop',
    method: 'POST',
    path: '/api/v1/feedback',
    scope: 'feedback:write',
    summary: 'Log translation anomalies, spelling variants, or pronunciation corrections for linguist review.',
    defaultBody: JSON.stringify(
      {
        sourceText: 'Khurumjari',
        targetText: 'Greetings',
        suggestedCorrection: 'Respectful hello / greetings',
        reason: 'Nuance clarification for formal register',
      },
      null,
      2
    ),
    sampleNotes: 'Queued immediately inside Admin -> Knowledge Engine -> Feedback Queue.',
  },
];

const RETRIEVAL_TIERS = [
  { rank: '1', key: 'exact_dictionary_match', label: 'Exact approved dictionary match', status: 'verified_dictionary' },
  { rank: '2', key: 'approved_phrase_match', label: 'Approved phrase / idiom match', status: 'verified_phrase' },
  { rank: '3', key: 'approved_sentence_match', label: 'Approved sentence match', status: 'verified_sentence' },
  { rank: '4', key: 'verified_variant_match', label: 'Verified spelling & pronunciation variant', status: 'verified_variant' },
  { rank: '5', key: 'contextual_approved_example', label: 'Contextually relevant approved example', status: 'partially_supported' },
  { rank: '6', key: 'ai_generated_suggestion', label: 'AI suggestion (no ID or fabricated audio)', status: 'ai_generated_suggestion' },
];

const SCOPE_DESCRIPTIONS = [
  { scope: 'dictionary:read', desc: 'Search approved dictionary entries and ground knowledge queries.' },
  { scope: 'lookup:read', desc: 'Word, phrase, and sentence lookups plus spellcheck.' },
  { scope: 'translation:read', desc: 'Translation context and grounded chat assistance.' },
  { scope: 'speech:read', desc: 'Pronunciation records, consented audio refs, STT vocab, TTS resolution.' },
  { scope: 'feedback:write', desc: 'Submit language anomaly reports for linguist review.' },
  { scope: 'admin:manage', desc: 'API keys, monitoring traces, cache controls, backups, and version rollbacks.' },
];

interface DeveloperPortalViewProps {
  onOpenAdmin?: () => void;
}

export const DeveloperPortalView: React.FC<DeveloperPortalViewProps> = ({ onOpenAdmin }) => {
  const [selectedId, setSelectedId] = useState<string>(CORE_API_ENDPOINTS[1].id);
  const [queryInput, setQueryInput] = useState<string>(CORE_API_ENDPOINTS[1].defaultQuery || '');
  const [bodyInput, setBodyInput] = useState<string>(CORE_API_ENDPOINTS[1].defaultBody || '');
  const [snippetLang, setSnippetLang] = useState<'curl' | 'fetch'>('curl');
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [copiedReqId, setCopiedReqId] = useState(false);

  const [isRunning, setIsRunning] = useState(false);
  const [responseStatus, setResponseStatus] = useState<number | null>(null);
  const [responseHeaders, setResponseHeaders] = useState<Record<string, string>>({});
  const [responseBody, setResponseBody] = useState<string>('');
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  const activeSpec = useMemo(
    () => CORE_API_ENDPOINTS.find(ep => ep.id === selectedId) || CORE_API_ENDPOINTS[0],
    [selectedId]
  );

  const handleSelectEndpoint = (spec: ApiEndpointSpec) => {
    setSelectedId(spec.id);
    setQueryInput(spec.defaultQuery || '');
    setBodyInput(spec.defaultBody || '');
    setResponseStatus(null);
    setResponseHeaders({});
    setResponseBody('');
    setLatencyMs(null);
    setRunError(null);
  };

  const resolvedUrl = useMemo(() => {
    const cleanQuery = queryInput.trim().replace(/^\?/, '');
    if (activeSpec.method === 'GET' && cleanQuery) {
      return `${activeSpec.path}?${cleanQuery}`;
    }
    return activeSpec.path;
  }, [activeSpec, queryInput]);

  const codeSnippet = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-sayol-host';
    const fullUrl = `${origin}${resolvedUrl}`;
    if (snippetLang === 'curl') {
      if (activeSpec.method === 'GET') {
        return `curl -X GET "${fullUrl}" \\\n  -H "Authorization: Bearer YOUR_API_KEY"`;
      }
      const compactBody = bodyInput.trim().replace(/\n/g, ' ');
      return `curl -X POST "${fullUrl}" \\\n  -H "Authorization: Bearer YOUR_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '${compactBody}'`;
    }
    if (activeSpec.method === 'GET') {
      return `const res = await fetch("${fullUrl}", {\n  headers: { Authorization: "Bearer YOUR_API_KEY" }\n});\nconst data = await res.json();\nconsole.log(res.headers.get("X-Request-Id"), data);`;
    }
    return `const res = await fetch("${fullUrl}", {\n  method: "POST",\n  headers: {\n    "Authorization": "Bearer YOUR_API_KEY",\n    "Content-Type": "application/json"\n  },\n  body: JSON.stringify(${bodyInput.trim() || '{}'})\n});\nconst data = await res.json();\nconsole.log(res.headers.get("X-Request-Id"), data);`;
  }, [activeSpec, resolvedUrl, snippetLang, bodyInput]);

  const handleRunSandbox = async () => {
    setIsRunning(true);
    setRunError(null);
    const start = performance.now();
    try {
      const options: RequestInit = { method: activeSpec.method };
      if (activeSpec.method === 'POST') {
        // Validate JSON before sending
        JSON.parse(bodyInput || '{}');
        options.headers = { 'Content-Type': 'application/json' };
        options.body = bodyInput || '{}';
      }
      const res = await fetch(resolvedUrl, options);
      const elapsed = Math.round(performance.now() - start);
      const capturedHeaders: Record<string, string> = {};
      [
        'x-request-id',
        'x-sayol-api-version',
        'x-sayol-dictionary-version',
        'x-cache-status',
        'x-ratelimit-limit',
        'x-ratelimit-remaining',
      ].forEach(h => {
        const val = res.headers.get(h);
        if (val) capturedHeaders[h] = val;
      });
      const json = await res.json();
      setLatencyMs(elapsed);
      setResponseStatus(res.status);
      setResponseHeaders(capturedHeaders);
      setResponseBody(JSON.stringify(json, null, 2));
    } catch (e: any) {
      setRunError(e?.message || 'Request failed. Verify valid JSON body and server availability.');
    } finally {
      setIsRunning(false);
    }
  };

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(codeSnippet);
      setCopiedSnippet(true);
      setTimeout(() => setCopiedSnippet(false), 2000);
    } catch {
      // Fallback ignored in restricted clipboard contexts
    }
  };

  const handleCopyReqId = async () => {
    const reqId = responseHeaders['x-request-id'];
    if (!reqId) return;
    try {
      await navigator.clipboard.writeText(reqId);
      setCopiedReqId(true);
      setTimeout(() => setCopiedReqId(false), 2000);
    } catch {
      // Ignored
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#5EC8FF] text-xs font-semibold">
            <Code2 size={14} />
            <span>Developer Access • API v1</span>
          </div>
          <h1 className="text-3xl font-extrabold text-[#142333] dark:text-[#F0F8FF]">
            Unified Knowledge API Docs
          </h1>
          <p className="text-xs md:text-sm text-[#4D657C] dark:text-[#8FB0CE] max-w-2xl">
            Centralized REST API exposing verified English, Romanized Manipuri, and Meitei Mayek dictionary entries,
            consented pronunciation audio, STT vocabulary hints, and 6-tier grounded retrieval.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/v1/openapi.json"
            target="_blank"
            rel="noreferrer"
            className="px-4 py-2.5 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-xs font-bold text-[#142333] dark:text-[#F0F8FF] hover:bg-[#EBF6FE] flex items-center gap-1.5"
          >
            <ExternalLink size={14} />
            <span>OpenAPI 3.1 JSON</span>
          </a>
          {onOpenAdmin && (
            <button
              onClick={onOpenAdmin}
              className="px-4 py-2.5 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-xs font-bold text-[#142333] flex items-center gap-1.5 shadow-xs"
            >
              <KeyRound size={14} />
              <span>Manage API Keys</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Interactive Playground */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Sidebar: 10 Core API Services */}
        <aside className="lg:col-span-4 glass-panel rounded-3xl p-4 border border-[#D4EAF8] dark:border-[#213652] space-y-2">
          <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[#768EA4]">
            10 Core API Services
          </div>
          <div className="space-y-1">
            {CORE_API_ENDPOINTS.map(spec => {
              const active = spec.id === activeSpec.id;
              return (
                <button
                  key={spec.id}
                  onClick={() => handleSelectEndpoint(spec)}
                  className={`w-full text-left px-3 py-2.5 rounded-2xl transition-all flex items-center justify-between gap-2 ${
                    active
                      ? 'bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#F0F8FF] shadow-xs'
                      : 'hover:bg-[#EBF6FE] dark:hover:bg-[#111F33] text-[#4D657C] dark:text-[#A9C1D8]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">{spec.title}</div>
                    <div className="text-[10px] font-mono text-[#768EA4] truncate">{spec.path}</div>
                  </div>
                  <span
                    className={`shrink-0 text-[9px] font-bold px-2 py-0.5 rounded-md ${
                      spec.method === 'GET'
                        ? 'bg-[#3BB273]/15 text-[#227e4c] dark:text-[#6fd99f]'
                        : 'bg-[#4F8EF7]/15 text-[#2e63bd] dark:text-[#89b4fa]'
                    }`}
                  >
                    {spec.method}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Endpoint Details & Live Runner */}
        <section className="lg:col-span-8 space-y-6">
          <div className="glass-panel rounded-3xl p-6 border border-[#D4EAF8] dark:border-[#213652] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E6F3FC] dark:border-[#213652]">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-md ${
                      activeSpec.method === 'GET'
                        ? 'bg-[#3BB273]/20 text-[#227e4c] dark:text-[#6fd99f]'
                        : 'bg-[#4F8EF7]/20 text-[#2e63bd] dark:text-[#89b4fa]'
                    }`}
                  >
                    {activeSpec.method}
                  </span>
                  <code className="text-xs md:text-sm font-mono font-bold text-[#142333] dark:text-[#F0F8FF]">
                    {activeSpec.path}
                  </code>
                </div>
                <p className="text-xs text-[#4D657C] dark:text-[#8FB0CE]">{activeSpec.summary}</p>
              </div>

              <span className="text-[10px] font-mono font-semibold px-2.5 py-1 rounded-lg bg-[#EBF6FE] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#5EC8FF]">
                Scope: {activeSpec.scope}
              </span>
            </div>

            {/* Sandbox Input Controls */}
            <div className="space-y-3">
              {activeSpec.method === 'GET' && (
                <div>
                  <label className="text-xs font-bold text-[#142333] dark:text-[#F0F8FF] block mb-1">
                    Query Parameters
                  </label>
                  <input
                    type="text"
                    value={queryInput}
                    onChange={e => setQueryInput(e.target.value)}
                    placeholder="e.g. q=Khurumjari"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] font-mono text-xs text-[#142333] dark:text-[#F0F8FF]"
                  />
                </div>
              )}

              {activeSpec.method === 'POST' && (
                <div>
                  <label className="text-xs font-bold text-[#142333] dark:text-[#F0F8FF] block mb-1">
                    JSON Request Body
                  </label>
                  <textarea
                    rows={5}
                    value={bodyInput}
                    onChange={e => setBodyInput(e.target.value)}
                    className="w-full p-3.5 rounded-xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] font-mono text-xs text-[#142333] dark:text-[#F0F8FF]"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11px] text-[#768EA4]">{activeSpec.sampleNotes}</p>
                <button
                  onClick={handleRunSandbox}
                  disabled={isRunning}
                  className="px-5 py-2.5 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] active:scale-95 text-[#142333] font-bold text-xs flex items-center gap-2 shadow-xs transition-all"
                >
                  <Play size={14} />
                  <span>{isRunning ? 'Executing...' : 'Try It Out'}</span>
                </button>
              </div>
            </div>

            {runError && (
              <div className="p-3 rounded-xl bg-[#E25D5D]/10 border border-[#E25D5D]/30 text-xs text-[#b83737] dark:text-[#f28b8b] flex items-center gap-2">
                <AlertTriangle size={14} />
                <span>{runError}</span>
              </div>
            )}

            {/* Live Response Inspector */}
            {(responseStatus !== null || responseBody) && (
              <div className="space-y-3 pt-2 border-t border-[#E6F3FC] dark:border-[#213652]">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span
                    className={`font-bold px-2.5 py-1 rounded-lg ${
                      responseStatus && responseStatus < 400
                        ? 'bg-[#3BB273]/20 text-[#227e4c] dark:text-[#6fd99f]'
                        : 'bg-[#E25D5D]/20 text-[#b83737] dark:text-[#f28b8b]'
                    }`}
                  >
                    HTTP {responseStatus}
                  </span>
                  {latencyMs !== null && (
                    <span className="px-2.5 py-1 rounded-lg bg-[#EBF6FE] dark:bg-[#0F1B2E] text-[#4D657C] dark:text-[#A9C1D8] flex items-center gap-1 font-mono">
                      <Clock size={12} /> {latencyMs} ms
                    </span>
                  )}
                  {responseHeaders['x-cache-status'] && (
                    <span className="px-2.5 py-1 rounded-lg bg-[#EBF6FE] dark:bg-[#0F1B2E] text-[#142333] dark:text-[#5EC8FF] font-mono">
                      X-Cache-Status: {responseHeaders['x-cache-status']}
                    </span>
                  )}
                  {responseHeaders['x-sayol-dictionary-version'] && (
                    <span className="px-2.5 py-1 rounded-lg bg-[#EBF6FE] dark:bg-[#0F1B2E] text-[#4D657C] dark:text-[#A9C1D8] font-mono flex items-center gap-1">
                      <Database size={12} /> {responseHeaders['x-sayol-dictionary-version']}
                    </span>
                  )}
                  {responseHeaders['x-request-id'] && (
                    <button
                      onClick={handleCopyReqId}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#A9C1D8] font-mono flex items-center gap-1 hover:bg-[#EBF6FE]"
                    >
                      <span>{responseHeaders['x-request-id']}</span>
                      {copiedReqId ? <Check size={12} className="text-[#3BB273]" /> : <Copy size={12} />}
                    </button>
                  )}
                </div>

                <pre className="p-4 rounded-2xl bg-[#0B1422] text-[#DDF2FF] font-mono text-[11px] leading-relaxed overflow-x-auto max-h-80 overflow-y-auto">
                  {responseBody}
                </pre>
              </div>
            )}
          </div>

          {/* Code Snippet Box */}
          <div className="glass-panel rounded-3xl p-5 border border-[#D4EAF8] dark:border-[#213652] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#142333] dark:text-[#F0F8FF]">
                <Terminal size={15} className="text-[#3BB273]" />
                <span>Authenticated Request Snippet</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setSnippetLang('curl')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                    snippetLang === 'curl' ? 'bg-[#DDF2FF] text-[#142333]' : 'text-[#4D657C] hover:bg-[#EBF6FE]'
                  }`}
                >
                  cURL
                </button>
                <button
                  onClick={() => setSnippetLang('fetch')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                    snippetLang === 'fetch' ? 'bg-[#DDF2FF] text-[#142333]' : 'text-[#4D657C] hover:bg-[#EBF6FE]'
                  }`}
                >
                  JavaScript fetch
                </button>
                <button
                  onClick={handleCopySnippet}
                  className="ml-1 px-2.5 py-1 rounded-lg border border-[#D4EAF8] dark:border-[#213652] text-[11px] font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-1 hover:bg-[#EBF6FE]"
                >
                  {copiedSnippet ? <Check size={12} className="text-[#3BB273]" /> : <Copy size={12} />}
                  <span>{copiedSnippet ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
            <pre className="p-4 rounded-2xl bg-[#0B1422] text-[#B3E1FF] font-mono text-[11px] leading-relaxed overflow-x-auto">
              {codeSnippet}
            </pre>
            <p className="text-[11px] text-[#768EA4]">
              Replace <code className="font-mono font-semibold">YOUR_API_KEY</code> with a key issued in the Admin Console. Keys are stored exclusively as SHA-256 hashes server-side.
            </p>
          </div>
        </section>
      </div>

      {/* Bottom Reference: Retrieval Priority & Auth Scopes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel rounded-3xl p-6 border border-[#D4EAF8] dark:border-[#213652] space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-[#142333] dark:text-[#F0F8FF]">
            <Layers size={16} className="text-[#3BB273]" />
            <span>6-Tier Retrieval Priority Order</span>
          </div>
          <div className="space-y-2">
            {RETRIEVAL_TIERS.map(t => (
              <div
                key={t.key}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0F1B2E] border border-[#E1F1FC] dark:border-[#213652] text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-6 h-6 rounded-lg bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#5EC8FF] font-bold flex items-center justify-center shrink-0">
                    {t.rank}
                  </span>
                  <div className="min-w-0">
                    <div className="font-semibold text-[#142333] dark:text-[#F0F8FF] truncate">{t.label}</div>
                    <div className="text-[10px] font-mono text-[#768EA4]">{t.key}</div>
                  </div>
                </div>
                <span className="shrink-0 text-[10px] font-mono px-2 py-0.5 rounded-md bg-[#EBF6FE] dark:bg-[#142238] text-[#4D657C] dark:text-[#5EC8FF]">
                  {t.status}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="glass-panel rounded-3xl p-6 border border-[#D4EAF8] dark:border-[#213652] space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-[#142333] dark:text-[#F0F8FF]">
            <Shield size={16} className="text-[#4F8EF7]" />
            <span>Permission Scopes & Reliability Guarantees</span>
          </div>
          <div className="space-y-2">
            {SCOPE_DESCRIPTIONS.map(item => (
              <div
                key={item.scope}
                className="p-3 rounded-xl bg-white dark:bg-[#0F1B2E] border border-[#E1F1FC] dark:border-[#213652] text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-1.5"
              >
                <code className="font-mono font-bold text-[#142333] dark:text-[#5EC8FF]">{item.scope}</code>
                <span className="text-[#4D657C] dark:text-[#8FB0CE] sm:text-right">{item.desc}</span>
              </div>
            ))}
          </div>
          <div className="p-3.5 rounded-xl bg-[#EBF6FE]/70 dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] text-[11px] text-[#4D657C] dark:text-[#8FB0CE] space-y-1">
            <div className="font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-1.5">
              <CheckCircle2 size={13} className="text-[#3BB273]" />
              <span>Standard Response Headers</span>
            </div>
            <div>
              Every response includes <code className="font-mono">X-Request-Id</code>,{' '}
              <code className="font-mono">X-Sayol-API-Version</code>,{' '}
              <code className="font-mono">X-Sayol-Dictionary-Version</code>,{' '}
              <code className="font-mono">X-Cache-Status</code>, and rate-limit counters.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
