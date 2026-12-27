/**
 * SAYOL AI – Unified Admin Storage Database & Cross-Module History Hub
 * Displays ALL live user-contributed & platform storage records from the single
 * PostgreSQL (Cloud SQL) database inside the Admin Panel across all 9 modules:
 * 1. Dictionary & Voice (words, variants, sentences, voice recordings, speakers, consents)
 * 2. AI Chat (conversations & full message threads)
 * 3. Voice Assistant (voice sessions & full message threads)
 * 4. Translate (history & saved phrases)
 * 5. Learn Manipuri (courses, lessons, exercises, progress & quizzes)
 * 6. Pronunciation Coach (reference records & user practice attempts)
 * 7. My Vocabulary (collections & saved items)
 * 8. Contributions & Storage (submissions, audio files, language feedback, users & wallets)
 * 9. Unified History (cross-module activity timeline, audit logs & API usage logs)
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  Award,
  Banknote,
  BookMarked,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Database,
  Flag,
  GraduationCap,
  History,
  Languages,
  Lock,
  MessageSquare,
  Mic,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Square,
  Upload,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { p5Fetch } from './phase5/phase5Api';
import { isPlayableAudioUrl, useAdminAudioPlayer } from '../utils/adminAudioPlayer';

type ModuleSection =
  | 'history'
  | 'dictionary'
  | 'ai_chat'
  | 'voice_assistant'
  | 'translate'
  | 'learning'
  | 'pronunciation'
  | 'vocabulary'
  | 'contributions';

type HistoryFilter =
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

interface UnifiedCounts {
  users: number;
  dictionaryWords: number;
  dictionaryVariants?: number;
  dictionarySentences: number;
  pronunciationRecords: number;
  audioContributions: number;
  speakers?: number;
  consents?: number;
  aiChatConversations: number;
  aiChatMessages?: number;
  voiceAssistantConversations: number;
  voiceAssistantMessages?: number;
  totalMessages: number;
  translations: number;
  savedTranslations: number;
  learningCourses: number;
  learningLessons: number;
  learningExercises?: number;
  learningProgress: number;
  quizAttempts: number;
  pronunciationAttempts: number;
  vocabularyCollections: number;
  vocabularyItems: number;
  contributions: number;
  contributionAudio?: number;
  feedback: number;
  auditLogs: number;
  usageLogs?: number;
}

interface UnifiedHistoryItem {
  id: string;
  module: Exclude<HistoryFilter, 'all'>;
  action: string;
  title: string;
  subtitle: string;
  actor: string;
  status: string;
  createdAt: string;
}

interface ConversationMessageRow {
  id: number;
  role: string;
  content: string;
  createdAt: string;
}

interface ConversationRow {
  id: number;
  code: string;
  title: string;
  script: string;
  actor: string;
  messageCount: number;
  lastMessage: string;
  messages?: ConversationMessageRow[];
  updatedAt: string;
}

interface UnifiedHubResponse {
  database: string;
  actorRole: string;
  counts: UnifiedCounts;
  dictionary: {
    words: any[];
    variants?: any[];
    sentences: any[];
    pronunciations: any[];
    audioRecordings: any[];
    speakers?: any[];
    consents?: any[];
  };
  aiChat: {
    conversations: ConversationRow[];
    recentMessages: any[];
  };
  voiceAssistant: {
    conversations: ConversationRow[];
    recentMessages: any[];
  };
  translate: {
    history: any[];
    saved: any[];
  };
  learning: {
    courses: any[];
    lessons: any[];
    exercises?: any[];
    progress: any[];
    quizAttempts: any[];
  };
  pronunciation: {
    references?: any[];
    attempts: any[];
  };
  vocabulary: {
    collections: any[];
    items: any[];
  };
  contributions: any[];
  contributionAudio?: any[];
  userAccounts?: any[];
  feedback: any[];
  usageLogs?: any[];
  history: UnifiedHistoryItem[];
}

interface UnifiedAdminHubProps {
  onSwitchTab?: (tab: 'upload' | 'rewards' | 'moderation' | 'audit' | 'reviews') => void;
  onOpenModule?: (moduleId: string) => void;
}

const HISTORY_MODULE_LABELS: Record<HistoryFilter, string> = {
  all: 'All Modules',
  dictionary: 'Dictionary & Voice',
  ai_chat: 'AI Chat',
  voice_assistant: 'Voice Assistant',
  translate: 'Translate',
  learning: 'Learn Manipuri',
  pronunciation: 'Pronunciation',
  vocabulary: 'My Vocabulary',
  contributions: 'Contributions',
  feedback: 'Feedback',
  audit: 'Audit Logs',
};

function formatDateTime(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isSafeAudioUrl(url?: string | null): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (trimmed.startsWith('/api/') || trimmed.startsWith('/uploads/') || trimmed.startsWith('data:audio/')) {
    return trimmed;
  }
  return null;
}

function badgeClassForModule(mod: string): string {
  switch (mod) {
    case 'dictionary':
      return 'bg-[#3BB273]/15 text-[#227a4d] dark:text-[#6EE7A8]';
    case 'ai_chat':
      return 'bg-[#4F8EF7]/15 text-[#2563EB] dark:text-[#93C5FD]';
    case 'voice_assistant':
      return 'bg-[#8B5CF6]/15 text-[#6D28D9] dark:text-[#C4B5FD]';
    case 'translate':
      return 'bg-[#0EA5E9]/15 text-[#0369A1] dark:text-[#7DD3FC]';
    case 'learning':
      return 'bg-[#F4B740]/20 text-[#9A6700] dark:text-[#FCD34D]';
    case 'pronunciation':
      return 'bg-[#EC4899]/15 text-[#BE185D] dark:text-[#F9A8D4]';
    case 'vocabulary':
      return 'bg-[#14B8A6]/15 text-[#0F766E] dark:text-[#5EEAD4]';
    case 'contributions':
      return 'bg-[#F97316]/15 text-[#C2410C] dark:text-[#FDBA74]';
    case 'feedback':
      return 'bg-[#E25D5D]/15 text-[#B91C1C] dark:text-[#FCA5A5]';
    default:
      return 'bg-[#EBF6FE] text-[#4D657C] dark:bg-[#172A44] dark:text-[#93C5FD]';
  }
}

export const UnifiedAdminHub: React.FC<UnifiedAdminHubProps> = ({ onSwitchTab, onOpenModule }) => {
  const [data, setData] = useState<UnifiedHubResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [authState, setAuthState] = useState<'ok' | 'unauthenticated' | 'forbidden'>('ok');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [activeSection, setActiveSection] = useState<ModuleSection>('dictionary');
  const [dictSubTab, setDictSubTab] = useState<'words' | 'variants' | 'sentences' | 'audio' | 'speakers' | 'consents'>('words');
  const [translateSubTab, setTranslateSubTab] = useState<'history' | 'saved'>('history');
  const [learningSubTab, setLearningSubTab] = useState<'courses' | 'lessons' | 'exercises' | 'progress' | 'quizzes'>('courses');
  const [pronSubTab, setPronSubTab] = useState<'references' | 'attempts'>('references');
  const [vocabSubTab, setVocabSubTab] = useState<'collections' | 'items'>('items');
  const [contribSubTab, setContribSubTab] = useState<'feedback' | 'submissions' | 'audio' | 'users'>('feedback');
  const [historyViewTab, setHistoryViewTab] = useState<'timeline' | 'usage' | 'users'>('timeline');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');

  const [expandedConvIds, setExpandedConvIds] = useState<number[]>([]);
  const [selectedHistoryItem, setSelectedHistoryItem] = useState<UnifiedHistoryItem | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const recordsPanelRef = useRef<HTMLDivElement | null>(null);
  const { playingId, togglePlay } = useAdminAudioPlayer();

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(searchQuery.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const loadHub = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMsg(null);
      const params = new URLSearchParams();
      params.set('module', historyFilter);
      if (debouncedQuery) params.set('q', debouncedQuery);
      params.set('limit', '60');

      const res = await p5Fetch(`/api/admin/unified-hub?${params.toString()}`);
      if (res.status === 401) {
        setAuthState('unauthenticated');
        setData(null);
        return;
      }
      if (res.status === 403) {
        setAuthState('forbidden');
        setData(null);
        const err = await res.json().catch(() => ({ error: 'Administrator access required.' }));
        setErrorMsg(err.error || 'Administrator access required.');
        return;
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Failed to load unified database.' }));
        setErrorMsg(err.error || 'Failed to load unified database.');
        return;
      }

      const json = (await res.json()) as UnifiedHubResponse;
      setAuthState('ok');
      setData(json);
      // Auto-expand the first conversation in AI Chat & Voice so messages are immediately readable
      const initialExpanded = [
        ...(json.aiChat?.conversations?.slice(0, 2).map(c => c.id) || []),
        ...(json.voiceAssistant?.conversations?.slice(0, 2).map(c => c.id) || []),
      ];
      setExpandedConvIds(prev => (prev.length > 0 ? prev : initialExpanded));
      // Pick the non-empty sub-tab for Contributions automatically
      if (json.contributions.length > 0) {
        setContribSubTab(prev => (prev === 'feedback' && json.feedback.length === 0 ? 'submissions' : prev));
      }
    } catch {
      setErrorMsg('Unable to reach the unified database endpoint. Please retry.');
    } finally {
      setLoading(false);
    }
  }, [historyFilter, debouncedQuery]);

  useEffect(() => {
    void loadHub();
  }, [loadHub]);

  const handleSelectSection = (id: ModuleSection) => {
    setActiveSection(id);
    window.setTimeout(() => {
      recordsPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const toggleConversation = (convId: number) => {
    setExpandedConvIds(prev =>
      prev.includes(convId) ? prev.filter(id => id !== convId) : [...prev, convId]
    );
  };

  const qLower = searchQuery.trim().toLowerCase();
  const matchesSearch = useCallback(
    (...fields: (string | number | null | undefined)[]) => {
      if (!qLower) return true;
      return fields.some(f => String(f ?? '').toLowerCase().includes(qLower));
    },
    [qLower]
  );

  const moduleCards = useMemo(() => {
    const c = data?.counts;
    const chatMsgs = c?.aiChatMessages ?? 0;
    const voiceMsgs = c?.voiceAssistantMessages ?? 0;
    return [
      {
        id: 'dictionary' as ModuleSection,
        label: 'Dictionary & Voice',
        icon: BookOpen,
        primary: (c?.dictionaryWords ?? 0) + (c?.dictionarySentences ?? 0) + (c?.audioContributions ?? 0),
        detail: `${c?.dictionaryWords ?? 0} words · ${c?.dictionarySentences ?? 0} sent · ${c?.audioContributions ?? 0} voice · ${c?.dictionaryVariants ?? 0} var`,
      },
      {
        id: 'ai_chat' as ModuleSection,
        label: 'AI Chat',
        icon: MessageSquare,
        primary: c?.aiChatConversations ?? 0,
        detail: `${chatMsgs} stored messages`,
      },
      {
        id: 'voice_assistant' as ModuleSection,
        label: 'Voice Assistant',
        icon: Mic,
        primary: c?.voiceAssistantConversations ?? 0,
        detail: `${voiceMsgs} stored voice messages`,
      },
      {
        id: 'translate' as ModuleSection,
        label: 'Translate',
        icon: Languages,
        primary: c?.translations ?? 0,
        detail: `${c?.savedTranslations ?? 0} saved phrases`,
      },
      {
        id: 'learning' as ModuleSection,
        label: 'Learn Manipuri',
        icon: GraduationCap,
        primary: c?.learningCourses ?? 0,
        detail: `${c?.learningLessons ?? 0} lessons · ${c?.learningExercises ?? 0} exercises · ${c?.quizAttempts ?? 0} quizzes`,
      },
      {
        id: 'pronunciation' as ModuleSection,
        label: 'Pronunciation Coach',
        icon: Volume2,
        primary: (c?.pronunciationAttempts ?? 0) + (c?.pronunciationRecords ?? 0),
        detail: `${c?.pronunciationRecords ?? 0} reference records · ${c?.pronunciationAttempts ?? 0} attempts`,
      },
      {
        id: 'vocabulary' as ModuleSection,
        label: 'My Vocabulary',
        icon: BookMarked,
        primary: c?.vocabularyItems ?? 0,
        detail: `${c?.vocabularyCollections ?? 0} collections`,
      },
      {
        id: 'contributions' as ModuleSection,
        label: 'Contributions & Storage',
        icon: Award,
        primary: (c?.contributions ?? 0) + (c?.feedback ?? 0),
        detail: `${c?.contributions ?? 0} submissions · ${c?.contributionAudio ?? 0} audio · ${c?.feedback ?? 0} feedback · ${c?.users ?? 0} users`,
      },
      {
        id: 'history' as ModuleSection,
        label: 'Unified History',
        icon: History,
        primary: data?.history.length ?? 0,
        detail: `${c?.auditLogs ?? 0} audit · ${c?.usageLogs ?? 0} API logs · ${c?.users ?? 0} users`,
      },
    ];
  }, [data]);

  const activeCardLabel = moduleCards.find(m => m.id === activeSection)?.label || 'Records';

  const pillBtn = (active: boolean) =>
    `px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors ${
      active
        ? 'bg-[#142333] text-white dark:bg-[#5EC8FF] dark:text-[#0F1B2E]'
        : 'bg-[#EBF6FE] text-[#4D657C] hover:bg-[#DCF0FD] dark:bg-[#142238] dark:text-[#8FB0CE]'
    }`;

  if (authState === 'unauthenticated' || authState === 'forbidden') {
    return (
      <div className="glass-panel rounded-3xl p-8 md:p-12 border border-[#D4EAF8] dark:border-[#213652] text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#5EC8FF] mx-auto flex items-center justify-center">
          <Lock size={22} />
        </div>
        <h2 className="text-xl font-extrabold text-[#142333] dark:text-[#F0F8FF]">
          {authState === 'unauthenticated' ? 'Administrator Sign-In Required' : 'Reviewer or Admin Role Required'}
        </h2>
        <p className="text-xs text-[#4D657C] dark:text-[#8FB0CE] max-w-md mx-auto">
          {authState === 'unauthenticated'
            ? 'Please sign in with an authorized administrator account to inspect all connected PostgreSQL storage records and activity history.'
            : errorMsg || 'Your account does not have permission to access the unified platform database.'}
        </p>
        <button
          onClick={() => void loadHub()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] text-xs font-bold"
        >
          <RefreshCw size={14} />
          <span>Retry Connection</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Record Inspector Modal */}
      {selectedHistoryItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] rounded-3xl p-6 max-w-lg w-full shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${badgeClassForModule(selectedHistoryItem.module)}`}>
                  {HISTORY_MODULE_LABELS[selectedHistoryItem.module]}
                </span>
                <h3 className="text-base font-extrabold text-[#142333] dark:text-[#F0F8FF] break-words">
                  {selectedHistoryItem.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedHistoryItem(null)}
                className="p-1.5 rounded-lg text-[#768EA4] hover:bg-[#EBF6FE] dark:hover:bg-[#172A44]"
                aria-label="Close details"
              >
                <X size={16} />
              </button>
            </div>
            <div className="space-y-2 text-xs text-[#4D657C] dark:text-[#8FB0CE] bg-[#F2FAFF] dark:bg-[#142238] rounded-2xl p-4">
              <div><strong className="text-[#142333] dark:text-[#F0F8FF]">Action:</strong> {selectedHistoryItem.action}</div>
              <div><strong className="text-[#142333] dark:text-[#F0F8FF]">Details:</strong> {selectedHistoryItem.subtitle}</div>
              <div><strong className="text-[#142333] dark:text-[#F0F8FF]">Actor:</strong> {selectedHistoryItem.actor}</div>
              <div><strong className="text-[#142333] dark:text-[#F0F8FF]">Status:</strong> {selectedHistoryItem.status}</div>
              <div><strong className="text-[#142333] dark:text-[#F0F8FF]">Timestamp:</strong> {formatDateTime(selectedHistoryItem.createdAt)}</div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {selectedHistoryItem.module === 'feedback' && onSwitchTab && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedHistoryItem(null);
                    onSwitchTab('moderation');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-[#DDF2FF] text-[#142333] text-xs font-bold"
                >
                  Open Moderation
                </button>
              )}
              {selectedHistoryItem.module === 'audit' && onSwitchTab && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedHistoryItem(null);
                    onSwitchTab('audit');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-[#DDF2FF] text-[#142333] text-xs font-bold"
                >
                  Open Audit Logs
                </button>
              )}
              {onOpenModule && !['feedback', 'audit'].includes(selectedHistoryItem.module) && (
                <button
                  type="button"
                  onClick={() => {
                    const mod = selectedHistoryItem.module;
                    setSelectedHistoryItem(null);
                    onOpenModule(mod);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-[#142333] text-white dark:bg-[#5EC8FF] dark:text-[#0F1B2E] text-xs font-bold inline-flex items-center gap-1"
                >
                  <span>Open {HISTORY_MODULE_LABELS[selectedHistoryItem.module]} Page</span>
                  <ArrowUpRight size={13} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedHistoryItem(null)}
                className="px-3.5 py-2 rounded-xl border border-[#D4EAF8] dark:border-[#213652] text-xs font-bold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unified DB Header */}
      <div className="glass-panel rounded-3xl p-5 md:p-6 border border-[#D4EAF8] dark:border-[#213652] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#3BB273]/15 text-[#227a4d] dark:text-[#6EE7A8] text-[11px] font-bold">
              <Database size={13} />
              <span>{data?.database || 'PostgreSQL (Cloud SQL)'}</span>
            </span>
            {data?.actorRole && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#5EC8FF] text-[11px] font-semibold">
                <ShieldCheck size={12} />
                <span>{data.actorRole.replace(/_/g, ' ')}</span>
              </span>
            )}
          </div>
          <h2 className="text-xl md:text-2xl font-extrabold text-[#142333] dark:text-[#F0F8FF]">
            Unified User Contributions & Storage Database
          </h2>
          <p className="text-xs text-[#4D657C] dark:text-[#8FB0CE]">
            Click any of the 9 cards below to inspect every stored record from PostgreSQL right inside the Admin Panel—words, sentences, voice recordings, full chat threads, lessons, feedback, wallets, and history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onSwitchTab && (
            <>
              <button
                onClick={() => onSwitchTab('upload')}
                className="px-3 py-2 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-[11px] font-bold text-[#142333] dark:text-[#F0F8FF] hover:bg-[#EBF6FE] inline-flex items-center gap-1.5"
              >
                <Upload size={13} />
                <span>Upload Hub</span>
              </button>
              <button
                onClick={() => onSwitchTab('rewards')}
                className="px-3 py-2 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-[11px] font-bold text-[#142333] dark:text-[#F0F8FF] hover:bg-[#EBF6FE] inline-flex items-center gap-1.5"
              >
                <Banknote size={13} />
                <span>Rewards</span>
              </button>
              <button
                onClick={() => onSwitchTab('moderation')}
                className="px-3 py-2 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-[11px] font-bold text-[#142333] dark:text-[#F0F8FF] hover:bg-[#EBF6FE] inline-flex items-center gap-1.5"
              >
                <Flag size={13} />
                <span>Moderation</span>
              </button>
            </>
          )}
          <button
            onClick={() => void loadHub()}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Refresh DB</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-[#E25D5D]/10 border border-[#E25D5D]/40 text-xs text-[#B91C1C] dark:text-[#FCA5A5] flex items-center gap-2">
          <AlertCircle size={16} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 9-Module Live Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {moduleCards.map(card => {
          const Icon = card.icon;
          const isActive = activeSection === card.id;
          return (
            <div
              key={card.id}
              className={`rounded-2xl border transition-all flex flex-col justify-between ${
                isActive
                  ? 'bg-[#DDF2FF]/85 dark:bg-[#172A44] border-[#49B5FF] shadow-md ring-2 ring-[#49B5FF]/25'
                  : 'bg-white dark:bg-[#0F1B2E] border-[#D4EAF8] dark:border-[#213652] hover:border-[#49B5FF]/70'
              }`}
            >
              <button
                type="button"
                onClick={() => handleSelectSection(card.id)}
                className="w-full text-left p-4 pb-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        isActive
                          ? 'bg-[#49B5FF]/25 text-[#0B5A94] dark:text-[#5EC8FF]'
                          : 'bg-[#EBF6FE] dark:bg-[#142238] text-[#4D657C] dark:text-[#8FB0CE]'
                      }`}
                    >
                      <Icon size={16} />
                    </div>
                    <span className="text-xs font-bold text-[#142333] dark:text-[#F0F8FF] truncate">
                      {card.label}
                    </span>
                  </div>
                  <span className="text-xl font-black text-[#142333] dark:text-[#F0F8FF] tabular-nums shrink-0">
                    {loading && !data ? '…' : card.primary.toLocaleString()}
                  </span>
                </div>
                <p className="text-[11px] text-[#4D657C] dark:text-[#8FB0CE] mt-2 truncate">
                  {card.detail}
                </p>
              </button>

              <div className="px-4 py-2 border-t border-[#D4EAF8]/70 dark:border-[#213652] flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => handleSelectSection(card.id)}
                  className={`text-[11px] font-bold transition-colors ${
                    isActive
                      ? 'text-[#0B5A94] dark:text-[#5EC8FF]'
                      : 'text-[#4D657C] hover:text-[#142333] dark:text-[#8FB0CE] dark:hover:text-[#F0F8FF]'
                  }`}
                >
                  {isActive ? '● Viewing database records' : 'Inspect stored records →'}
                </button>
                {onOpenModule && (
                  <button
                    type="button"
                    onClick={() => onOpenModule(card.id)}
                    className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#768EA4] hover:text-[#142333] dark:hover:text-[#5EC8FF] shrink-0"
                    title={`Open live ${card.label} app view`}
                  >
                    <span>Live app</span>
                    <ArrowUpRight size={11} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Search & Sub-Tab Toolbar */}
      <div
        ref={recordsPanelRef}
        className="glass-card rounded-2xl p-4 border border-[#D4EAF8] dark:border-[#213652] space-y-3 scroll-mt-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1 min-w-0">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#768EA4]" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={`Search inside ${activeCardLabel}...`}
              className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] text-xs text-[#142333] dark:text-[#F0F8FF]"
            />
          </div>
          <span className="text-[11px] font-bold px-3 py-1.5 rounded-xl bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#5EC8FF] shrink-0">
            {activeCardLabel}
          </span>
        </div>

        {activeSection === 'dictionary' && (
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setDictSubTab('words')} className={pillBtn(dictSubTab === 'words')}>
              Words ({data?.counts.dictionaryWords ?? 0})
            </button>
            <button type="button" onClick={() => setDictSubTab('variants')} className={pillBtn(dictSubTab === 'variants')}>
              Variants ({data?.counts.dictionaryVariants ?? 0})
            </button>
            <button type="button" onClick={() => setDictSubTab('sentences')} className={pillBtn(dictSubTab === 'sentences')}>
              Sentences ({data?.counts.dictionarySentences ?? 0})
            </button>
            <button type="button" onClick={() => setDictSubTab('audio')} className={pillBtn(dictSubTab === 'audio')}>
              Voice Recordings ({data?.counts.audioContributions ?? 0})
            </button>
            <button type="button" onClick={() => setDictSubTab('speakers')} className={pillBtn(dictSubTab === 'speakers')}>
              Speakers ({data?.counts.speakers ?? 0})
            </button>
            <button type="button" onClick={() => setDictSubTab('consents')} className={pillBtn(dictSubTab === 'consents')}>
              Consents ({data?.counts.consents ?? 0})
            </button>
          </div>
        )}

        {activeSection === 'translate' && (
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setTranslateSubTab('history')} className={pillBtn(translateSubTab === 'history')}>
              Translation History ({data?.counts.translations ?? 0})
            </button>
            <button type="button" onClick={() => setTranslateSubTab('saved')} className={pillBtn(translateSubTab === 'saved')}>
              Saved Translations ({data?.counts.savedTranslations ?? 0})
            </button>
          </div>
        )}

        {activeSection === 'learning' && (
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setLearningSubTab('courses')} className={pillBtn(learningSubTab === 'courses')}>
              Courses ({data?.counts.learningCourses ?? 0})
            </button>
            <button type="button" onClick={() => setLearningSubTab('lessons')} className={pillBtn(learningSubTab === 'lessons')}>
              Lessons ({data?.counts.learningLessons ?? 0})
            </button>
            <button type="button" onClick={() => setLearningSubTab('exercises')} className={pillBtn(learningSubTab === 'exercises')}>
              Exercises ({data?.counts.learningExercises ?? 0})
            </button>
            <button type="button" onClick={() => setLearningSubTab('progress')} className={pillBtn(learningSubTab === 'progress')}>
              Progress ({data?.counts.learningProgress ?? 0})
            </button>
            <button type="button" onClick={() => setLearningSubTab('quizzes')} className={pillBtn(learningSubTab === 'quizzes')}>
              Quiz Attempts ({data?.counts.quizAttempts ?? 0})
            </button>
          </div>
        )}

        {activeSection === 'pronunciation' && (
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setPronSubTab('references')} className={pillBtn(pronSubTab === 'references')}>
              Reference Records ({data?.counts.pronunciationRecords ?? 0})
            </button>
            <button type="button" onClick={() => setPronSubTab('attempts')} className={pillBtn(pronSubTab === 'attempts')}>
              Practice Attempts ({data?.counts.pronunciationAttempts ?? 0})
            </button>
          </div>
        )}

        {activeSection === 'vocabulary' && (
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setVocabSubTab('items')} className={pillBtn(vocabSubTab === 'items')}>
              Saved Words ({data?.counts.vocabularyItems ?? 0})
            </button>
            <button type="button" onClick={() => setVocabSubTab('collections')} className={pillBtn(vocabSubTab === 'collections')}>
              Collections ({data?.counts.vocabularyCollections ?? 0})
            </button>
          </div>
        )}

        {activeSection === 'contributions' && (
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setContribSubTab('feedback')} className={pillBtn(contribSubTab === 'feedback')}>
              Language Feedback ({data?.counts.feedback ?? 0})
            </button>
            <button type="button" onClick={() => setContribSubTab('submissions')} className={pillBtn(contribSubTab === 'submissions')}>
              Submissions ({data?.counts.contributions ?? 0})
            </button>
            <button type="button" onClick={() => setContribSubTab('audio')} className={pillBtn(contribSubTab === 'audio')}>
              Audio Storage Files ({data?.counts.contributionAudio ?? 0})
            </button>
            <button type="button" onClick={() => setContribSubTab('users')} className={pillBtn(contribSubTab === 'users')}>
              Users & Wallets ({data?.counts.users ?? 0})
            </button>
          </div>
        )}

        {activeSection === 'history' && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => setHistoryViewTab('timeline')} className={pillBtn(historyViewTab === 'timeline')}>
                Activity Timeline ({data?.history.length ?? 0})
              </button>
              <button type="button" onClick={() => setHistoryViewTab('usage')} className={pillBtn(historyViewTab === 'usage')}>
                API Usage Logs ({data?.counts.usageLogs ?? 0})
              </button>
              <button type="button" onClick={() => setHistoryViewTab('users')} className={pillBtn(historyViewTab === 'users')}>
                Registered Users ({data?.counts.users ?? 0})
              </button>
            </div>
            {historyViewTab === 'timeline' && (
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(HISTORY_MODULE_LABELS) as HistoryFilter[]).map(mod => (
                  <button
                    key={mod}
                    type="button"
                    onClick={() => setHistoryFilter(mod)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-colors ${
                      historyFilter === mod
                        ? 'bg-[#49B5FF] text-white'
                        : 'bg-[#F2FAFF] text-[#4D657C] hover:bg-[#DCF0FD] dark:bg-[#0F1B2E] dark:text-[#8FB0CE]'
                    }`}
                  >
                    {HISTORY_MODULE_LABELS[mod]}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Active Module PostgreSQL Records Panel */}
      <div className="glass-panel rounded-3xl border border-[#D4EAF8] dark:border-[#213652] overflow-hidden">
        {loading && !data ? (
          <div className="p-12 text-center text-xs text-[#768EA4] flex items-center justify-center gap-2">
            <Activity size={16} className="animate-pulse" />
            <span>Loading live PostgreSQL storage records...</span>
          </div>
        ) : activeSection === 'dictionary' ? (
          <div className="overflow-x-auto">
            {dictSubTab === 'words' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                    <th className="p-3.5 font-bold uppercase text-[10px]">Code</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Romanized</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Meitei Mayek</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">English / Meaning</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Dialect</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Audio</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(data?.dictionary.words || [])
                    .filter(w => matchesSearch(w.entryCode, w.wordRomanized, w.wordMeitei, w.wordEnglish, w.meaning, w.dialect))
                    .map(w => {
                      const playKey = `dict_word_${w.id}`;
                      const isPlaying = playingId === playKey;
                      return (
                        <tr key={w.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                          <td className="p-3.5 font-mono text-[11px] text-[#768EA4]">{w.entryCode}</td>
                          <td className="p-3.5 font-bold text-[#142333] dark:text-[#F0F8FF]">{w.wordRomanized}</td>
                          <td className="p-3.5 font-meetei text-sm text-[#142333] dark:text-[#F0F8FF]">{w.wordMeitei || '—'}</td>
                          <td className="p-3.5 text-[#4D657C] dark:text-[#8FB0CE]">{w.wordEnglish || w.meaning}</td>
                          <td className="p-3.5 text-[11px] text-[#768EA4]">{w.dialect}</td>
                          <td className="p-3.5">
                            <button
                              type="button"
                              onClick={() => togglePlay(playKey, w.audioStorageKey, w.wordRomanized || w.wordEnglish)}
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 transition-colors ${
                                isPlaying
                                  ? 'bg-[#3BB273] text-white'
                                  : 'bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333]'
                              }`}
                            >
                              {isPlaying ? <Square size={10} fill="currentColor" /> : <Play size={10} fill="currentColor" />}
                              <span>{isPlaying ? 'Stop' : 'Play'}</span>
                            </button>
                          </td>
                          <td className="p-3.5">
                            <span className="px-2 py-0.5 rounded-lg bg-[#3BB273]/15 text-[#227a4d] dark:text-[#6EE7A8] text-[10px] font-bold">{w.status}</span>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            )}

            {dictSubTab === 'variants' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                    <th className="p-3.5 font-bold uppercase text-[10px]">Base Word</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Variant Text</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Script</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Dialect</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(data?.dictionary.variants || [])
                    .filter(v => matchesSearch(v.wordRomanized, v.variantText, v.script, v.dialect))
                    .map(v => (
                      <tr key={v.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                        <td className="p-3.5 font-bold text-[#142333] dark:text-[#F0F8FF]">{v.wordRomanized}</td>
                        <td className="p-3.5 text-[#142333] dark:text-[#F0F8FF]">{v.variantText}</td>
                        <td className="p-3.5 text-[#768EA4]">{v.script}</td>
                        <td className="p-3.5 text-[#768EA4]">{v.dialect || 'Standard'}</td>
                        <td className="p-3.5">
                          <span className="px-2 py-0.5 rounded-lg bg-[#3BB273]/15 text-[#227a4d] dark:text-[#6EE7A8] text-[10px] font-bold">{v.status}</span>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            )}

            {dictSubTab === 'sentences' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                    <th className="p-3.5 font-bold uppercase text-[10px]">Code</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Romanized</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Meitei Mayek</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">English Translation</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Audio</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(data?.dictionary.sentences || [])
                    .filter(s => matchesSearch(s.sentenceCode, s.sentenceText, s.sentenceMeitei, s.englishTranslation, s.dialect))
                    .map(s => {
                      const playKey = `dict_sent_${s.id}`;
                      const isPlaying = playingId === playKey;
                      return (
                        <tr key={s.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                          <td className="p-3.5 font-mono text-[11px] text-[#768EA4]">{s.sentenceCode}</td>
                          <td className="p-3.5 font-bold text-[#142333] dark:text-[#F0F8FF]">{s.sentenceText}</td>
                          <td className="p-3.5 font-meetei text-sm text-[#142333] dark:text-[#F0F8FF]">{s.sentenceMeitei || '—'}</td>
                          <td className="p-3.5 text-[#4D657C] dark:text-[#8FB0CE]">{s.englishTranslation}</td>
                          <td className="p-3.5">
                            <button
                              type="button"
                              onClick={() => togglePlay(playKey, s.audioStorageKey, s.sentenceText || s.englishTranslation)}
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 transition-colors ${
                                isPlaying
                                  ? 'bg-[#3BB273] text-white'
                                  : 'bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333]'
                              }`}
                            >
                              {isPlaying ? <Square size={10} fill="currentColor" /> : <Play size={10} fill="currentColor" />}
                              <span>{isPlaying ? 'Stop' : 'Play'}</span>
                            </button>
                          </td>
                          <td className="p-3.5">
                            <span className="px-2 py-0.5 rounded-lg bg-[#3BB273]/15 text-[#227a4d] dark:text-[#6EE7A8] text-[10px] font-bold">{s.status}</span>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            )}

            {dictSubTab === 'audio' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                    <th className="p-3.5 font-bold uppercase text-[10px]">Code / Speaker</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Transcript</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Dialect / Duration</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Storage / Playback</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(data?.dictionary.audioRecordings || [])
                    .filter(a => matchesSearch(a.contributionCode, a.transcriptText, a.dialect, a.speakerCode, a.status))
                    .map(a => {
                      const playableUrl = isPlayableAudioUrl(a.audioStorageKey) || isSafeAudioUrl(a.audioStorageKey);
                      const playKey = `dict_audio_${a.id}`;
                      const isPlaying = playingId === playKey;
                      return (
                        <tr key={a.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                          <td className="p-3.5">
                            <div className="font-mono text-[11px] font-bold text-[#142333] dark:text-[#F0F8FF]">{a.contributionCode}</div>
                            <div className="text-[10px] text-[#768EA4]">{a.speakerCode}</div>
                          </td>
                          <td className="p-3.5">
                            <div className="font-bold text-[#142333] dark:text-[#F0F8FF]">{a.transcriptText}</div>
                            <div className="text-[10px] text-[#768EA4]">{a.contributionType} · {a.mimeType}</div>
                          </td>
                          <td className="p-3.5 text-[11px] text-[#4D657C] dark:text-[#8FB0CE]">
                            <div>{a.dialect || 'Imphal Central Standard'}</div>
                            <div className="tabular-nums text-[#768EA4]">{Number(a.durationSeconds || 0).toFixed(1)}s</div>
                          </td>
                          <td className="p-3.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => togglePlay(playKey, playableUrl || a.audioStorageKey, a.transcriptText || a.contributionCode)}
                                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 transition-colors shrink-0 ${
                                  isPlaying
                                    ? 'bg-[#3BB273] text-white'
                                    : 'bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333]'
                                }`}
                              >
                                {isPlaying ? <Square size={11} fill="currentColor" /> : <Play size={11} fill="currentColor" />}
                                <span>{isPlaying ? 'Stop' : playableUrl ? 'Play' : 'Play Sample'}</span>
                              </button>
                              {playableUrl && <audio controls src={playableUrl} className="h-8 max-w-[180px]" />}
                            </div>
                          </td>
                          <td className="p-3.5">
                            <span className="px-2 py-0.5 rounded-lg bg-[#3BB273]/15 text-[#227a4d] dark:text-[#6EE7A8] text-[10px] font-bold">{a.status}</span>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            )}

            {dictSubTab === 'speakers' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                    <th className="p-3.5 font-bold uppercase text-[10px]">Speaker Code</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Dialect</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Region</th>
                    <th className="p-3.5 font-bold uppercase text-[10px] text-right">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(data?.dictionary.speakers || [])
                    .filter(s => matchesSearch(s.speakerCode, s.dialect, s.region))
                    .map(s => (
                      <tr key={s.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                        <td className="p-3.5 font-mono font-bold text-[#142333] dark:text-[#F0F8FF]">{s.speakerCode}</td>
                        <td className="p-3.5">{s.dialect}</td>
                        <td className="p-3.5 text-[#768EA4]">{s.region || 'Manipur'}</td>
                        <td className="p-3.5 text-right text-[11px] text-[#768EA4]">{formatDateTime(s.createdAt)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            )}

            {dictSubTab === 'consents' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                    <th className="p-3.5 font-bold uppercase text-[10px]">Audio / Speaker</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Public Dictionary</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Audio Playback</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">AI Training</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(data?.dictionary.consents || []).map(c => (
                    <tr key={c.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                      <td className="p-3.5">
                        <div className="font-mono font-bold text-[#142333] dark:text-[#F0F8FF]">{c.contributionCode}</div>
                        <div className="text-[10px] text-[#768EA4]">{c.speakerCode} · {c.transcriptText}</div>
                      </td>
                      <td className="p-3.5">{c.publicDictionaryDisplay ? 'Yes' : 'No'}</td>
                      <td className="p-3.5">{c.publicAudioPlayback ? 'Yes' : 'No'}</td>
                      <td className="p-3.5">{c.aiModelTraining ? 'Yes' : 'No'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : activeSection === 'ai_chat' || activeSection === 'voice_assistant' ? (
          <div className="p-5 space-y-4">
            {(() => {
              const bucket = activeSection === 'ai_chat' ? data?.aiChat : data?.voiceAssistant;
              const convs = (bucket?.conversations || []).filter(c =>
                matchesSearch(
                  c.title,
                  c.actor,
                  c.lastMessage,
                  c.code,
                  ...(c.messages || []).map(m => m.content)
                )
              );
              if (convs.length === 0) {
                return (
                  <p className="py-8 text-center text-xs text-[#768EA4]">
                    No {activeSection === 'ai_chat' ? 'AI Chat' : 'Voice Assistant'} conversations saved yet.
                  </p>
                );
              }
              return convs.map(c => {
                const isExpanded = expandedConvIds.includes(c.id);
                const msgs = c.messages || [];
                return (
                  <div
                    key={c.id}
                    className="rounded-2xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => toggleConversation(c.id)}
                      className="w-full p-4 text-left flex items-start justify-between gap-3 hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm text-[#142333] dark:text-[#F0F8FF]">{c.title}</span>
                          <span className="px-2 py-0.5 rounded-lg bg-[#EBF6FE] dark:bg-[#172A44] text-[10px] font-bold text-[#4D657C] dark:text-[#5EC8FF]">
                            {c.messageCount} messages
                          </span>
                        </div>
                        <div className="text-[11px] text-[#768EA4]">
                          {c.actor} · Script: {c.script} · Updated {formatDateTime(c.updatedAt)}
                        </div>
                      </div>
                      <span className="text-[#768EA4] shrink-0 pt-1">
                        {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                      </span>
                    </button>

                    {isExpanded && (
                      <div className="p-4 pt-2 border-t border-[#E6F3FC] dark:border-[#213652] space-y-2.5 bg-[#F8FCFF] dark:bg-[#0B1422]">
                        {msgs.length === 0 ? (
                          <p className="text-xs text-[#768EA4] italic">No messages stored in this session yet.</p>
                        ) : (
                          msgs.map(m => (
                            <div
                              key={m.id}
                              className={`p-3 rounded-2xl text-xs whitespace-pre-wrap break-words border ${
                                m.role === 'user'
                                  ? 'bg-[#DDF2FF]/70 dark:bg-[#172A44] border-[#B6E2FF] dark:border-[#24446B] ml-0 sm:ml-8'
                                  : 'bg-white dark:bg-[#0F1B2E] border-[#D4EAF8] dark:border-[#213652] mr-0 sm:mr-8'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 mb-1 text-[10px] font-bold uppercase text-[#768EA4]">
                                <span>{m.role === 'user' ? 'User' : 'SAYOL AI Assistant'}</span>
                                <span className="font-normal normal-case">{formatDateTime(m.createdAt)}</span>
                              </div>
                              <div className="text-[#142333] dark:text-[#F0F8FF]">{m.content}</div>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              });
            })()}
          </div>
        ) : activeSection === 'translate' ? (
          <div className="overflow-x-auto">
            {translateSubTab === 'history' ? (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                    <th className="p-3.5 font-bold uppercase text-[10px]">Direction</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Source</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Translation</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Actor</th>
                    <th className="p-3.5 font-bold uppercase text-[10px] text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(data?.translate.history || []).filter(t => matchesSearch(t.sourceText, t.targetText, t.actor, t.dialect)).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-10 text-center text-[#768EA4]">No translation history recorded yet.</td>
                    </tr>
                  ) : (
                    (data?.translate.history || [])
                      .filter(t => matchesSearch(t.sourceText, t.targetText, t.actor, t.dialect))
                      .map(t => (
                        <tr key={t.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                          <td className="p-3.5 whitespace-nowrap font-semibold">{t.sourceLang} → {t.targetLang}</td>
                          <td className="p-3.5 text-[#142333] dark:text-[#F0F8FF]">{t.sourceText}</td>
                          <td className="p-3.5 font-bold text-[#142333] dark:text-[#F0F8FF]">{t.targetText}</td>
                          <td className="p-3.5 text-[#768EA4]">{t.actor}</td>
                          <td className="p-3.5 text-right text-[11px] text-[#768EA4]">{formatDateTime(t.createdAt)}</td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                    <th className="p-3.5 font-bold uppercase text-[10px]">Source</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Saved Translation</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Actor</th>
                    <th className="p-3.5 font-bold uppercase text-[10px] text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(data?.translate.saved || []).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-10 text-center text-[#768EA4]">No saved translations yet.</td>
                    </tr>
                  ) : (
                    (data?.translate.saved || []).map(s => (
                      <tr key={s.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                        <td className="p-3.5">{s.sourceText}</td>
                        <td className="p-3.5 font-bold">{s.targetText}</td>
                        <td className="p-3.5 text-[#768EA4]">{s.actor}</td>
                        <td className="p-3.5 text-right text-[11px] text-[#768EA4]">{formatDateTime(s.createdAt)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        ) : activeSection === 'learning' ? (
          <div className="p-5">
            {learningSubTab === 'courses' && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {(data?.learning.courses || [])
                  .filter(c => matchesSearch(c.title, c.description, c.difficulty, c.courseCode))
                  .map(c => (
                    <div key={c.id} className="p-4 rounded-2xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] space-y-1.5">
                      <div className="flex items-center justify-between text-[10px] font-bold uppercase text-[#768EA4]">
                        <span>{c.difficulty}</span>
                        <span>{c.courseCode}</span>
                      </div>
                      <div className="text-sm font-bold text-[#142333] dark:text-[#F0F8FF]">{c.title}</div>
                      <p className="text-[11px] text-[#4D657C] dark:text-[#8FB0CE]">{c.description}</p>
                    </div>
                  ))}
              </div>
            )}

            {learningSubTab === 'lessons' && (
              <div className="overflow-x-auto -m-5">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                      <th className="p-3.5 font-bold uppercase text-[10px]">Code</th>
                      <th className="p-3.5 font-bold uppercase text-[10px]">Lesson Title</th>
                      <th className="p-3.5 font-bold uppercase text-[10px]">Summary</th>
                      <th className="p-3.5 font-bold uppercase text-[10px]">XP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                    {(data?.learning.lessons || [])
                      .filter(l => matchesSearch(l.lessonCode, l.title, l.summary))
                      .map(l => (
                        <tr key={l.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                          <td className="p-3.5 font-mono text-[11px] text-[#768EA4]">{l.lessonCode}</td>
                          <td className="p-3.5 font-bold text-[#142333] dark:text-[#F0F8FF]">{l.title}</td>
                          <td className="p-3.5 text-[#4D657C] dark:text-[#8FB0CE]">{l.summary}</td>
                          <td className="p-3.5 tabular-nums font-bold">{l.xpReward ?? 0} XP</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}

            {learningSubTab === 'exercises' && (
              <div className="overflow-x-auto -m-5">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                      <th className="p-3.5 font-bold uppercase text-[10px]">Lesson</th>
                      <th className="p-3.5 font-bold uppercase text-[10px]">Type</th>
                      <th className="p-3.5 font-bold uppercase text-[10px]">Prompt</th>
                      <th className="p-3.5 font-bold uppercase text-[10px]">Correct Answer</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                    {(data?.learning.exercises || [])
                      .filter(e => matchesSearch(e.lessonTitle, e.exerciseType, e.prompt, e.correctAnswer))
                      .map(e => (
                        <tr key={e.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                          <td className="p-3.5 text-[#4D657C] dark:text-[#8FB0CE]">{e.lessonTitle}</td>
                          <td className="p-3.5">
                            <span className="px-2 py-0.5 rounded-lg bg-[#EBF6FE] dark:bg-[#142238] text-[10px] font-bold">{e.exerciseType}</span>
                          </td>
                          <td className="p-3.5 font-bold text-[#142333] dark:text-[#F0F8FF]">{e.prompt}</td>
                          <td className="p-3.5 text-[#227a4d] dark:text-[#6EE7A8] font-semibold">{e.correctAnswer}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}

            {learningSubTab === 'progress' && (
              (data?.learning.progress || []).length === 0 ? (
                <p className="py-8 text-center text-xs text-[#768EA4]">No learner progress records yet.</p>
              ) : (
                <div className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(data?.learning.progress || []).map(p => (
                    <div key={p.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[#142333] dark:text-[#F0F8FF]">{p.lessonTitle}</span>
                      <span className="text-[#4D657C] dark:text-[#8FB0CE]">{p.actor} · {p.masteryPercent}% · {p.xpEarned} XP</span>
                    </div>
                  ))}
                </div>
              )
            )}

            {learningSubTab === 'quizzes' && (
              (data?.learning.quizAttempts || []).length === 0 ? (
                <p className="py-8 text-center text-xs text-[#768EA4]">No quiz attempts recorded yet.</p>
              ) : (
                <div className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(data?.learning.quizAttempts || []).map(q => (
                    <div key={q.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[#142333] dark:text-[#F0F8FF]">{q.lessonTitle}</span>
                      <span className="text-[#4D657C] dark:text-[#8FB0CE]">{q.actor} · {formatDateTime(q.createdAt)}</span>
                    </div>
                  ))}
                </div>
              )
            )}
          </div>
        ) : activeSection === 'pronunciation' ? (
          <div className="overflow-x-auto">
            {pronSubTab === 'references' ? (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                    <th className="p-3.5 font-bold uppercase text-[10px]">Word</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">IPA</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Approved Pronunciation</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Dialect</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Play</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(data?.pronunciation.references || data?.dictionary.pronunciations || [])
                    .filter(p => matchesSearch(p.wordRomanized, p.wordMeitei, p.ipa, p.approvedPronunciation, p.dialect))
                    .map(p => {
                      const playKey = `pron_ref_${p.id}`;
                      const isPlaying = playingId === playKey;
                      return (
                        <tr key={p.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                          <td className="p-3.5">
                            <div className="font-bold text-[#142333] dark:text-[#F0F8FF]">{p.wordRomanized}</div>
                            {p.wordMeitei && <div className="font-meetei text-[11px] text-[#768EA4]">{p.wordMeitei}</div>}
                          </td>
                          <td className="p-3.5 font-mono text-[11px] text-[#4D657C] dark:text-[#8FB0CE]">{p.ipa || '—'}</td>
                          <td className="p-3.5">{p.approvedPronunciation || '—'}</td>
                          <td className="p-3.5 text-[11px] text-[#768EA4]">{p.dialect || 'Imphal Central Standard'}</td>
                          <td className="p-3.5">
                            <button
                              type="button"
                              onClick={() => togglePlay(playKey, p.audioStorageKey, p.wordRomanized)}
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 transition-colors ${
                                isPlaying
                                  ? 'bg-[#3BB273] text-white'
                                  : 'bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333]'
                              }`}
                            >
                              {isPlaying ? <Square size={10} fill="currentColor" /> : <Play size={10} fill="currentColor" />}
                              <span>{isPlaying ? 'Stop' : 'Play'}</span>
                            </button>
                          </td>
                          <td className="p-3.5">
                            <span className="px-2 py-0.5 rounded-lg bg-[#3BB273]/15 text-[#227a4d] dark:text-[#6EE7A8] text-[10px] font-bold">{p.status}</span>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                    <th className="p-3.5 font-bold uppercase text-[10px]">Target Phrase</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Heard</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Clarity</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Actor</th>
                    <th className="p-3.5 font-bold uppercase text-[10px] text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(data?.pronunciation.attempts || []).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-10 text-center text-[#768EA4]">No pronunciation practice attempts recorded yet.</td>
                    </tr>
                  ) : (
                    (data?.pronunciation.attempts || [])
                      .filter(p => matchesSearch(p.targetText, p.recognizedText, p.actor, p.speechClarityLabel))
                      .map(p => (
                        <tr key={p.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                          <td className="p-3.5 font-bold text-[#142333] dark:text-[#F0F8FF]">{p.targetText}</td>
                          <td className="p-3.5 text-[#4D657C] dark:text-[#8FB0CE]">{p.recognizedText || '—'}</td>
                          <td className="p-3.5">{p.speechClarityLabel}</td>
                          <td className="p-3.5 text-[#768EA4]">{p.actor}</td>
                          <td className="p-3.5 text-right text-[11px] text-[#768EA4]">{formatDateTime(p.createdAt)}</td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        ) : activeSection === 'vocabulary' ? (
          <div className="overflow-x-auto">
            {vocabSubTab === 'items' ? (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                    <th className="p-3.5 font-bold uppercase text-[10px]">Word</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Meaning</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Collection</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Mastery</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Actor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(data?.vocabulary.items || []).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-10 text-center text-[#768EA4]">No saved vocabulary items yet.</td>
                    </tr>
                  ) : (
                    (data?.vocabulary.items || [])
                      .filter(v => matchesSearch(v.wordRomanized, v.wordMeitei, v.wordEnglish, v.collectionName, v.actor))
                      .map(v => (
                        <tr key={v.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                          <td className="p-3.5 font-bold text-[#142333] dark:text-[#F0F8FF]">
                            {v.wordRomanized} {v.wordMeitei ? `(${v.wordMeitei})` : ''}
                          </td>
                          <td className="p-3.5 text-[#4D657C] dark:text-[#8FB0CE]">{v.wordEnglish}</td>
                          <td className="p-3.5">{v.collectionName}</td>
                          <td className="p-3.5">{v.masteryScore}%</td>
                          <td className="p-3.5 text-[#768EA4]">{v.actor}</td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                    <th className="p-3.5 font-bold uppercase text-[10px]">Collection Name</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Description</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Actor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(data?.vocabulary.collections || []).length === 0 ? (
                    <tr>
                      <td colSpan={3} className="p-10 text-center text-[#768EA4]">No vocabulary collections created yet.</td>
                    </tr>
                  ) : (
                    (data?.vocabulary.collections || []).map(c => (
                      <tr key={c.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                        <td className="p-3.5 font-bold">{c.name}</td>
                        <td className="p-3.5 text-[#768EA4]">{c.description || '—'}</td>
                        <td className="p-3.5 text-[#768EA4]">{c.actor}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        ) : activeSection === 'contributions' ? (
          <div className="overflow-x-auto">
            {contribSubTab === 'feedback' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                    <th className="p-3.5 font-bold uppercase text-[10px]">Module / Type</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Original</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Suggested Correction</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Actor</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Status</th>
                    <th className="p-3.5 font-bold uppercase text-[10px] text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(data?.feedback || []).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-10 text-center text-[#768EA4]">No language feedback reports submitted yet.</td>
                    </tr>
                  ) : (
                    (data?.feedback || [])
                      .filter(f => matchesSearch(f.sourceModule, f.feedbackType, f.originalText, f.suggestedText, f.actor, f.status))
                      .map(f => (
                        <tr key={f.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                          <td className="p-3.5">
                            <div className="font-bold text-[#142333] dark:text-[#F0F8FF]">{f.sourceModule}</div>
                            <div className="text-[10px] text-[#768EA4]">{f.feedbackType}</div>
                          </td>
                          <td className="p-3.5 font-bold text-[#142333] dark:text-[#F0F8FF]">{f.originalText}</td>
                          <td className="p-3.5 text-[#227a4d] dark:text-[#6EE7A8] font-medium">{f.suggestedText || f.notes || '—'}</td>
                          <td className="p-3.5 text-[#768EA4]">{f.actor}</td>
                          <td className="p-3.5">
                            <span className="px-2 py-0.5 rounded-lg bg-[#F4B740]/20 text-[#9A6700] dark:text-[#FCD34D] text-[10px] font-bold">{f.status}</span>
                          </td>
                          <td className="p-3.5 text-right text-[11px] text-[#768EA4]">{formatDateTime(f.createdAt)}</td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            )}

            {contribSubTab === 'submissions' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                    <th className="p-3.5 font-bold uppercase text-[10px]">Code</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Content</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Classification</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Points</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Audio</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Status</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Actor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(data?.contributions || []).length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-10 text-center text-[#768EA4]">
                        No community word/sentence/audio submissions recorded yet in PostgreSQL.
                      </td>
                    </tr>
                  ) : (
                    (data?.contributions || [])
                      .filter(c => matchesSearch(c.contributionCode, c.wordRomanized, c.sentenceText, c.actor, c.status, c.detectedContributionType))
                      .map(c => {
                        const matchedAudio = (data?.contributionAudio || []).find((a: any) => a.contributionCode === c.contributionCode);
                        const playKey = `contrib_sub_${c.id}`;
                        const isPlaying = playingId === playKey;
                        return (
                          <tr key={c.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                            <td className="p-3.5 font-mono text-[11px] text-[#768EA4]">{c.contributionCode}</td>
                            <td className="p-3.5">
                              <div className="font-bold text-[#142333] dark:text-[#F0F8FF]">
                                {c.wordRomanized || c.sentenceText || 'Audio submission'}
                              </div>
                              <div className="text-[11px] text-[#768EA4]">
                                {c.wordEnglish || c.sentenceTranslation || c.dialect}
                              </div>
                            </td>
                            <td className="p-3.5">
                              <div className="font-semibold">{c.detectedContributionType || c.contributionType}</div>
                              {c.combinedStatus && <div className="text-[10px] text-[#768EA4]">{c.combinedStatus}</div>}
                            </td>
                            <td className="p-3.5 tabular-nums font-bold">{c.assignedPoints} pts</td>
                            <td className="p-3.5">
                              <button
                                type="button"
                                onClick={() =>
                                  togglePlay(
                                    playKey,
                                    matchedAudio?.storageKey,
                                    c.wordRomanized || c.sentenceText || c.wordEnglish || 'Khurumjari'
                                  )
                                }
                                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 transition-colors ${
                                  isPlaying
                                    ? 'bg-[#3BB273] text-white'
                                    : 'bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333]'
                                }`}
                              >
                                {isPlaying ? <Square size={10} fill="currentColor" /> : <Play size={10} fill="currentColor" />}
                                <span>{isPlaying ? 'Stop' : 'Play'}</span>
                              </button>
                            </td>
                            <td className="p-3.5">
                              <span className="px-2 py-0.5 rounded-lg bg-[#EBF6FE] dark:bg-[#142238] text-[10px] font-bold">{c.status}</span>
                            </td>
                            <td className="p-3.5 text-[#768EA4]">{c.actor}</td>
                          </tr>
                        );
                      })
                  )}
                </tbody>
              </table>
            )}

            {contribSubTab === 'audio' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                    <th className="p-3.5 font-bold uppercase text-[10px]">Contribution</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Format / Duration</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">SHA-256</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Storage Key / Play</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(data?.contributionAudio || []).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-10 text-center text-[#768EA4]">No uploaded contributor audio files yet.</td>
                    </tr>
                  ) : (
                    (data?.contributionAudio || []).map(a => {
                      const playable = isPlayableAudioUrl(a.storageKey) || isSafeAudioUrl(a.storageKey);
                      const playKey = `contrib_audio_${a.id}`;
                      const isPlaying = playingId === playKey;
                      return (
                        <tr key={a.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                          <td className="p-3.5 font-mono text-[11px] font-bold">{a.contributionCode}</td>
                          <td className="p-3.5">
                            {a.mimeType} · {Number(a.durationSeconds ?? a.durationSec ?? 0).toFixed(1)}s
                            {typeof a.qualityScore === 'number' && (
                              <span className="ml-1.5 text-[10px] text-[#768EA4]">QA {a.qualityScore}/100</span>
                            )}
                          </td>
                          <td className="p-3.5 font-mono text-[10px] text-[#768EA4]">{String(a.sha256Hash || a.sha256 || '').slice(0, 16) || '—'}</td>
                          <td className="p-3.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => togglePlay(playKey, playable || a.storageKey, a.contributionCode)}
                                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 transition-colors shrink-0 ${
                                  isPlaying
                                    ? 'bg-[#3BB273] text-white'
                                    : 'bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333]'
                                }`}
                              >
                                {isPlaying ? <Square size={11} fill="currentColor" /> : <Play size={11} fill="currentColor" />}
                                <span>{isPlaying ? 'Stop' : 'Play'}</span>
                              </button>
                              {playable && <audio controls src={playable} className="h-8 max-w-[180px]" />}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}

            {contribSubTab === 'users' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                    <th className="p-3.5 font-bold uppercase text-[10px]">User</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Roles</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Points</th>
                    <th className="p-3.5 font-bold uppercase text-[10px]">Cash Wallet (INR)</th>
                    <th className="p-3.5 font-bold uppercase text-[10px] text-right">Joined</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(data?.userAccounts || [])
                    .filter(u => matchesSearch(u.email, u.displayName, ...(u.roles || [])))
                    .map(u => (
                      <tr key={u.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                        <td className="p-3.5">
                          <div className="font-bold text-[#142333] dark:text-[#F0F8FF]">{u.displayName}</div>
                          <div className="text-[11px] text-[#768EA4]">{u.email}</div>
                        </td>
                        <td className="p-3.5">
                          <div className="flex flex-wrap gap-1">
                            {(u.roles || []).map((r: string) => (
                              <span key={r} className="px-2 py-0.5 rounded-lg bg-[#DDF2FF] dark:bg-[#172A44] text-[10px] font-bold text-[#142333] dark:text-[#5EC8FF]">
                                {r.replace(/_/g, ' ')}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="p-3.5 tabular-nums">
                          {u.totalEarnedPoints} earned · {u.approvedPoints} approved
                        </td>
                        <td className="p-3.5 tabular-nums">
                          ₹{Number(u.availableBalanceInr || 0).toFixed(2)} avail · ₹{Number(u.totalPaidInr || 0).toFixed(2)} paid
                        </td>
                        <td className="p-3.5 text-right text-[11px] text-[#768EA4]">{formatDateTime(u.createdAt)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            )}
          </div>
        ) : historyViewTab === 'usage' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                  <th className="p-3.5 font-bold uppercase text-[10px]">Method</th>
                  <th className="p-3.5 font-bold uppercase text-[10px]">Endpoint</th>
                  <th className="p-3.5 font-bold uppercase text-[10px]">Status</th>
                  <th className="p-3.5 font-bold uppercase text-[10px]">Latency</th>
                  <th className="p-3.5 font-bold uppercase text-[10px] text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                {(data?.usageLogs || [])
                  .filter(u => matchesSearch(u.method, u.endpoint, u.statusCode, u.taskType, u.actor))
                  .map(u => (
                    <tr key={u.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                      <td className="p-3.5 font-mono font-bold text-[11px]">{u.method}</td>
                      <td className="p-3.5 font-mono text-[11px] text-[#142333] dark:text-[#F0F8FF]">{u.endpoint}</td>
                      <td className="p-3.5">
                        <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${u.statusCode >= 400 ? 'bg-[#E25D5D]/15 text-[#B91C1C]' : 'bg-[#3BB273]/15 text-[#227a4d]'}`}>
                          {u.statusCode}
                        </span>
                      </td>
                      <td className="p-3.5 tabular-nums text-[#768EA4]">{u.latencyMs} ms</td>
                      <td className="p-3.5 text-right text-[11px] text-[#768EA4]">{formatDateTime(u.createdAt)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ) : historyViewTab === 'users' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                  <th className="p-3.5 font-bold uppercase text-[10px]">Account</th>
                  <th className="p-3.5 font-bold uppercase text-[10px]">Assigned Roles</th>
                  <th className="p-3.5 font-bold uppercase text-[10px]">Reward Points</th>
                  <th className="p-3.5 font-bold uppercase text-[10px] text-right">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                {(data?.userAccounts || [])
                  .filter(u => matchesSearch(u.email, u.displayName, ...(u.roles || [])))
                  .map(u => (
                    <tr key={u.id} className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33]">
                      <td className="p-3.5">
                        <div className="flex items-center gap-2">
                          <Users size={14} className="text-[#4D657C]" />
                          <div>
                            <div className="font-bold text-[#142333] dark:text-[#F0F8FF]">{u.displayName}</div>
                            <div className="text-[11px] text-[#768EA4]">{u.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3.5">{(u.roles || []).join(', ')}</td>
                      <td className="p-3.5 tabular-nums">{u.totalEarnedPoints} pts</td>
                      <td className="p-3.5 text-right text-[11px] text-[#768EA4]">{formatDateTime(u.createdAt)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                  <th className="p-3.5 font-bold uppercase text-[10px]">Module</th>
                  <th className="p-3.5 font-bold uppercase text-[10px]">Activity</th>
                  <th className="p-3.5 font-bold uppercase text-[10px]">Actor</th>
                  <th className="p-3.5 font-bold uppercase text-[10px]">Status</th>
                  <th className="p-3.5 font-bold uppercase text-[10px] text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                {(data?.history || []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-10 text-center text-[#768EA4]">
                      No activity records match the current filter.
                    </td>
                  </tr>
                ) : (
                  (data?.history || []).map(item => (
                    <tr
                      key={item.id}
                      onClick={() => setSelectedHistoryItem(item)}
                      className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33] cursor-pointer transition-colors"
                    >
                      <td className="p-3.5 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${badgeClassForModule(item.module)}`}>
                          {HISTORY_MODULE_LABELS[item.module]}
                        </span>
                      </td>
                      <td className="p-3.5 max-w-md">
                        <div className="font-bold text-[#142333] dark:text-[#F0F8FF] break-words">{item.title}</div>
                        <div className="text-[11px] text-[#768EA4] break-words">{item.subtitle}</div>
                      </td>
                      <td className="p-3.5 text-[#4D657C] dark:text-[#8FB0CE] whitespace-nowrap">{item.actor}</td>
                      <td className="p-3.5 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-lg bg-[#EBF6FE] dark:bg-[#142238] text-[#142333] dark:text-[#F0F8FF] text-[10px] font-semibold">
                          {item.status}
                        </span>
                      </td>
                      <td className="p-3.5 text-right text-[11px] text-[#768EA4] whitespace-nowrap">
                        {formatDateTime(item.createdAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
