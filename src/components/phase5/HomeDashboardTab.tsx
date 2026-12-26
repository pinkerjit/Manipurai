/**
 * SAYOL AI – Phase 5 Home Dashboard
 * Faithfully embodies the airy sky-blue & cloud-white glassmorphic reference UI:
 * glowing frosted sparkle orb hero, pastel circular shortcut tiles,
 * crisp rounded white conversation history rows, and floating pill composer.
 */

import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Mic,
  Languages,
  BookOpen,
  Plus,
  Send,
  ChevronRight,
  Bookmark,
  GraduationCap,
  Volume2,
  AudioWaveform,
  MessageSquare,
  Wrench,
  Users,
  Image as ImageIcon,
  FileText,
} from 'lucide-react';
import { p5Fetch, playPreviewTts, type Phase5AdapterStatus } from './phase5Api';

interface HomeDashboardTabProps {
  userName: string;
  onNavigate: (tab: string) => void;
  onStartChatWithPrompt: (prompt: string) => void;
  onOpenConversation: (conversationId: number) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

interface DashboardData {
  dailyVocabulary: {
    id: number;
    entryCode: string;
    wordEnglish: string;
    wordRomanized: string;
    wordMeitei: string;
    dialect: string;
  }[];
  recentConversations: {
    id: number;
    title: string;
    channel: string;
    updatedAt: string;
  }[];
  recentTranslations: {
    id: number;
    sourceText: string;
    targetText: string;
    sourceLang: string;
    targetLang: string;
    createdAt: string;
  }[];
  savedVocabularyCount: number;
  learningStats: {
    totalXp: number;
    completedLessons: number;
    accuracyPercent: number;
    streakDays: number;
  };
  contributionActivity: {
    recentAudio: { id: number; contributionCode: string; transcriptText: string; status: string }[];
    totalFeedbackOpen: number;
  };
  adapters?: Phase5AdapterStatus;
  dictionaryVersion?: string;
}

function SparkleEmblem({ className = 'w-14 h-14' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <path
        d="M30 8C30 22.5 34.5 29 50 29C34.5 29 30 35.5 30 50C30 35.5 25.5 29 10 29C25.5 29 30 22.5 30 8Z"
        fill="white"
      />
      <path
        d="M47 10C47 14.5 48.5 16.5 53 16.5C48.5 16.5 47 18.5 47 23C47 18.5 45.5 16.5 41 16.5C45.5 16.5 47 14.5 47 10Z"
        fill="white"
        fillOpacity="0.92"
      />
      <circle cx="43" cy="8" r="2" fill="white" fillOpacity="0.75" />
    </svg>
  );
}

export const HomeDashboardTab: React.FC<HomeDashboardTabProps> = ({
  userName,
  onNavigate,
  onStartChatWithPrompt,
  onOpenConversation,
  onNotify,
}) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [showTools, setShowTools] = useState(false);
  const [suggestions, setSuggestions] = useState<
    { id: string; wordEnglish: string; wordRomanized: string; wordMeitei: string; meaning: string }[]
  >([]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await p5Fetch('/api/phase5/dashboard');
        const json = await res.json();
        if (active && res.ok) setData(json);
      } catch {
        // Keep clean empty fallback
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/phase5/dictionary/suggest?q=${encodeURIComponent(searchQuery.trim())}`);
        const json = await res.json();
        if (res.ok) setSuggestions(json.entries || []);
      } catch {
        setSuggestions([]);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handlePlayWord = async (word: string) => {
    try {
      await playPreviewTts(word, 'natural');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Preview playback unavailable.', true);
    }
  };

  const nameParts = (userName || 'Friend').trim().split(/\s+/);
  const firstName =
    /^(dr|prof|mr|mrs|ms)\.?$/i.test(nameParts[0] || '') && nameParts[1]
      ? nameParts[1]
      : nameParts[0] || 'Friend';

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (searchQuery.trim()) {
      onStartChatWithPrompt(searchQuery.trim());
    } else {
      onNavigate('chat');
    }
  };

  return (
    <div className="space-y-6">
      {/* Main Hero Card — Airy Sky-Blue Glowing Orb + Greeting + Tools + Pill Composer */}
      <section className="relative overflow-hidden rounded-[36px] border border-white/90 dark:border-[#213652] bg-gradient-to-b from-[#CBEBFF] via-[#E9F7FF] to-[#FFFFFF] dark:from-[#0E223B] dark:via-[#11243E] dark:to-[#0F1B2E] px-6 py-10 sm:py-14 text-center shadow-[0_20px_54px_-22px_rgba(48,145,219,0.28)]">
        {/* Soft luminous background halo */}
        <div className="pointer-events-none absolute left-1/2 top-16 -translate-x-1/2 w-[320px] h-[320px] rounded-full bg-[#9BDFFF]/35 dark:bg-[#38BDF8]/18 blur-3xl" />

        {/* Signature Frosted Sky-Blue Orb */}
        <div className="relative mx-auto mb-7 w-36 h-36 sm:w-44 sm:h-44 rounded-full sky-orb border border-white/95 dark:border-[#7ED0FF]/35 flex items-center justify-center">
          <SparkleEmblem className="w-16 h-16 sm:w-20 sm:h-20 drop-shadow-[0_4px_16px_rgba(59,166,247,0.3)]" />
        </div>

        <h1 className="relative text-2xl sm:text-4xl font-semibold tracking-tight text-[#142333] dark:text-[#F0F8FF] max-w-xl mx-auto leading-tight [text-wrap:balance]">
          <span className="text-[#5C738A] dark:text-[#96B8D6] font-normal">Hi {firstName},</span>{' '}
          what can I do for you now?
        </h1>

        {/* Clean White Tools Trigger Pill */}
        <div className="relative mt-5 flex flex-col items-center gap-3">
          <button
            onClick={() => setShowTools(v => !v)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/95 dark:bg-[#162842] border border-[#DCEEF9] dark:border-[#243B59] text-xs font-semibold text-[#1E3348] dark:text-[#E5F2FF] shadow-[0_6px_18px_-8px_rgba(48,145,219,0.22)] hover:shadow-md transition-all"
          >
            <Wrench size={13} className="text-[#49B5FF]" />
            <span>Tools</span>
          </button>

          {showTools && (
            <div className="flex flex-wrap items-center justify-center gap-2 max-w-xl pt-1">
              {[
                { label: 'AI Chat', tab: 'chat' },
                { label: 'Voice Assistant', tab: 'voice' },
                { label: 'Translate', tab: 'translate' },
                { label: 'Dictionary', tab: 'dictionary' },
                { label: 'Learn Manipuri', tab: 'learn' },
                { label: 'Pronunciation Coach', tab: 'coach' },
              ].map(item => (
                <button
                  key={item.tab}
                  onClick={() => onNavigate(item.tab)}
                  className="px-3.5 py-1.5 rounded-full bg-white/90 dark:bg-[#1A2F4B] border border-[#D9ECF8] dark:border-[#264163] text-xs font-medium text-[#2A4258] dark:text-[#CFE5FA] hover:border-[#5EC8FF] hover:text-[#1676C2] transition-colors"
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Floating White Pill Composer ("Ask anything...") */}
        <form onSubmit={handleSubmit} className="relative max-w-xl mx-auto mt-8">
          <div className="flex items-center gap-2 rounded-full bg-white/95 dark:bg-[#142339] border border-[#DCEEF9] dark:border-[#243B59] pl-3 pr-2 py-2 shadow-[0_12px_32px_-12px_rgba(45,135,204,0.2)] focus-within:ring-2 focus-within:ring-[#62C7FF]/55">
            <button
              type="button"
              onClick={() => onNavigate('dictionary')}
              title="Browse verified dictionary"
              aria-label="Browse verified dictionary"
              className="w-8 h-8 rounded-full text-[#6B849C] dark:text-[#96B8D6] hover:bg-[#EDF8FF] dark:hover:bg-[#1D324E] flex items-center justify-center shrink-0"
            >
              <Plus size={17} />
            </button>
            <input
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Ask anything..."
              className="flex-1 bg-transparent text-sm text-[#142333] dark:text-[#F0F8FF] placeholder:text-[#8BA3B9] focus:outline-hidden min-w-0"
            />
            <button
              type="button"
              onClick={() => onNavigate('voice')}
              title="Open Voice Assistant"
              aria-label="Open Voice Assistant"
              className="w-9 h-9 rounded-full text-[#6B849C] dark:text-[#96B8D6] hover:bg-[#EDF8FF] dark:hover:bg-[#1D324E] flex items-center justify-center shrink-0"
            >
              <Mic size={17} />
            </button>
            <button
              type="submit"
              aria-label="Send message"
              className="w-10 h-10 rounded-full bg-gradient-to-br from-[#6ACAFF] to-[#36A2F5] text-white flex items-center justify-center shadow-[0_6px_18px_-4px_rgba(54,162,245,0.65)] hover:opacity-95 transition-opacity shrink-0"
            >
              <Send size={16} className="-ml-0.5" />
            </button>
          </div>

          {suggestions.length > 0 && (
            <div className="absolute left-0 right-0 mt-2 rounded-[24px] bg-white/98 dark:bg-[#142238] border border-[#DCEEF9] dark:border-[#243B59] shadow-[0_18px_40px_-14px_rgba(32,110,175,0.22)] z-20 p-2 text-left max-h-60 overflow-y-auto">
              {suggestions.map(s => (
                <button
                  type="button"
                  key={s.id}
                  onClick={() => {
                    setSearchQuery('');
                    setSuggestions([]);
                    onNavigate('dictionary');
                  }}
                  className="w-full px-3.5 py-2.5 rounded-2xl hover:bg-[#EDF8FF] dark:hover:bg-[#1B2F4A] flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-xs font-bold text-[#142333] dark:text-[#F0F8FF]">
                      {s.wordRomanized}{' '}
                      <span className="font-meetei font-normal text-[#2D94E8] dark:text-[#7ED0FF]">{s.wordMeitei}</span>
                    </div>
                    <div className="text-[11px] text-[#6A849E] dark:text-[#8FB0CE]">
                      {s.wordEnglish} · {s.meaning}
                    </div>
                  </div>
                  <ChevronRight size={14} className="text-[#91A8BE] shrink-0" />
                </button>
              ))}
            </div>
          )}
        </form>
      </section>

      {/* Shortcut Tiles matching reference (circular pastel-gradient icons on crisp rounded white cards) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            id: 'chat',
            label: 'AI Chat',
            sub: 'Any script',
            icon: MessageSquare,
            gradient: 'from-[#44DD8A] to-[#22B86A]',
            shadow: 'shadow-[0_8px_20px_-6px_rgba(34,184,106,0.5)]',
          },
          {
            id: 'voice',
            label: 'Voice Studio',
            sub: 'Speak & listen',
            icon: AudioWaveform,
            gradient: 'from-[#FFA36B] to-[#F37645]',
            shadow: 'shadow-[0_8px_20px_-6px_rgba(243,118,69,0.5)]',
          },
          {
            id: 'dictionary',
            label: 'Dictionary',
            sub: 'Verified library',
            icon: BookOpen,
            gradient: 'from-[#A98BFF] to-[#7D5BF5]',
            shadow: 'shadow-[0_8px_20px_-6px_rgba(125,91,245,0.5)]',
          },
          {
            id: 'translate',
            label: 'Translate',
            sub: 'EN · Roman · Mayek',
            icon: Languages,
            gradient: 'from-[#60C6FF] to-[#349FF2]',
            shadow: 'shadow-[0_8px_20px_-6px_rgba(52,159,242,0.5)]',
          },
        ].map(tile => {
          const Icon = tile.icon;
          return (
            <button
              key={tile.id}
              onClick={() => onNavigate(tile.id)}
              className="group rounded-[26px] bg-white/95 dark:bg-[#142238] border border-white dark:border-[#213652] p-6 text-center shadow-[0_10px_28px_-14px_rgba(48,145,219,0.18)] hover:shadow-[0_16px_34px_-14px_rgba(48,145,219,0.26)] hover:-translate-y-0.5 transition-all"
            >
              <div
                className={`mx-auto w-14 h-14 rounded-full bg-gradient-to-br ${tile.gradient} ${tile.shadow} text-white flex items-center justify-center mb-3.5 group-hover:scale-105 transition-transform`}
              >
                <Icon size={24} strokeWidth={2} />
              </div>
              <div className="text-sm font-bold text-[#142333] dark:text-[#F0F8FF]">{tile.label}</div>
              <div className="text-[11px] text-[#768EA4] dark:text-[#7D98B2] mt-0.5">{tile.sub}</div>
            </button>
          );
        })}
      </section>

      {/* Clean Learning Summary Strip */}
      <section className="rounded-[28px] bg-white/92 dark:bg-[#142238] border border-white dark:border-[#213652] p-5 sm:px-7 shadow-[0_10px_28px_-14px_rgba(48,145,219,0.16)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#64CBFF] to-[#32A0F2] text-white flex items-center justify-center shrink-0 shadow-sm">
            <Sparkles size={19} />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#142333] dark:text-[#F0F8FF]">
              Continue learning Manipuri
            </div>
            <div className="text-xs text-[#6A849E] dark:text-[#8FB0CE] tabular-nums">
              {data?.learningStats.totalXp ?? 0} XP · {data?.learningStats.completedLessons ?? 0} lessons completed · {data?.savedVocabularyCount ?? 0} saved words
            </div>
          </div>
        </div>
        <button
          onClick={() => onNavigate('learn')}
          className="px-5 py-2.5 rounded-full bg-[#EDF8FF] dark:bg-[#1D3554] hover:bg-[#DCF1FF] text-[#1E7FD0] dark:text-[#8ED6FF] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <span>Open lessons</span>
          <ChevronRight size={14} />
        </button>
      </section>

      {/* Main Split: Your Chat History (Reference List Style) + Daily Verified Vocabulary */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Your Chat History */}
        <div className="rounded-[28px] bg-white/95 dark:bg-[#142238] border border-white dark:border-[#213652] p-6 shadow-[0_10px_30px_-14px_rgba(48,145,219,0.16)]">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-[#142333] dark:text-[#F0F8FF]">Your chat history</h2>
            <button
              onClick={() => onNavigate('history')}
              className="text-xs font-semibold text-[#3DA8F7] hover:text-[#1F88DA] transition-colors"
            >
              See All
            </button>
          </div>
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-14 rounded-2xl bg-[#EDF8FF] dark:bg-[#1B2D47] animate-pulse" />
              ))}
            </div>
          ) : (data?.recentConversations || []).length === 0 ? (
            <div className="rounded-[22px] bg-[#F2FAFF] dark:bg-[#101D31] p-6 text-center">
              <p className="text-xs text-[#5C738A] dark:text-[#8FB0CE]">
                No conversations yet. Start a Manipuri chat or voice session.
              </p>
              <button
                onClick={() => onNavigate('chat')}
                className="mt-3 px-5 py-2 rounded-full text-xs font-semibold text-white bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] shadow-sm"
              >
                Start AI Chat
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#EDF5FB] dark:divide-[#1F334D]">
              {data!.recentConversations.map((c, idx) => {
                const isVoice = c.channel === 'voice';
                const badgeStyle =
                  idx % 3 === 0
                    ? 'bg-[#FFE7B3] text-[#D9821E] dark:bg-amber-900/40 dark:text-amber-300'
                    : idx % 3 === 1
                    ? 'bg-[#FFD9E2] text-[#DC5176] dark:bg-rose-900/40 dark:text-rose-300'
                    : 'bg-[#D9F1FF] text-[#2B8FE0] dark:bg-sky-900/40 dark:text-sky-300';
                return (
                  <button
                    key={c.id}
                    onClick={() => onOpenConversation(c.id)}
                    className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F5FBFF] dark:hover:bg-[#1A2D46] rounded-2xl px-2 -mx-2 transition-colors"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${badgeStyle}`}>
                        {isVoice ? <Mic size={16} /> : idx % 2 === 0 ? <ImageIcon size={16} /> : <FileText size={16} />}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#142333] dark:text-[#F0F8FF] truncate">{c.title}</div>
                        <div className="text-[11px] text-[#7E96AD] tabular-nums">{new Date(c.updatedAt).toLocaleString()}</div>
                      </div>
                    </div>
                    <ChevronRight size={15} className="text-[#9AB1C7] shrink-0" />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Daily Verified Vocabulary */}
        <div className="rounded-[28px] bg-white/95 dark:bg-[#142238] border border-white dark:border-[#213652] p-6 shadow-[0_10px_30px_-14px_rgba(48,145,219,0.16)]">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-2">
              <GraduationCap size={17} className="text-[#3DA8F7]" />
              Daily vocabulary
            </h2>
            <button
              onClick={() => onNavigate('dictionary')}
              className="text-xs font-semibold text-[#3DA8F7] hover:text-[#1F88DA] transition-colors"
            >
              See All
            </button>
          </div>
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-14 rounded-2xl bg-[#EDF8FF] dark:bg-[#1B2D47] animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="divide-y divide-[#EDF5FB] dark:divide-[#1F334D]">
              {(data?.dailyVocabulary || []).map(word => (
                <div key={word.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-2">
                      <span>{word.wordRomanized}</span>
                      <span className="font-meetei text-[#2D94E8] dark:text-[#7ED0FF] font-normal">
                        {word.wordMeitei}
                      </span>
                    </div>
                    <div className="text-xs text-[#6A849E] dark:text-[#8FB0CE] truncate">
                      {word.wordEnglish} · {word.dialect}
                    </div>
                  </div>
                  <button
                    onClick={() => handlePlayWord(word.wordRomanized)}
                    aria-label={`Play ${word.wordRomanized}`}
                    className="w-9 h-9 rounded-full bg-[#EAF6FF] dark:bg-[#1B314E] text-[#2D94E8] dark:text-[#7ED0FF] flex items-center justify-center hover:bg-[#D8EFFF] shrink-0 transition-colors"
                  >
                    <Volume2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Recent Translations & Community Row */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-[28px] bg-white/95 dark:bg-[#142238] border border-white dark:border-[#213652] p-6 shadow-[0_10px_30px_-14px_rgba(48,145,219,0.16)]">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-[#142333] dark:text-[#F0F8FF]">Recent translations</h2>
            <button onClick={() => onNavigate('translate')} className="text-xs font-semibold text-[#3DA8F7] hover:underline">
              Open Translate
            </button>
          </div>
          {(data?.recentTranslations || []).length === 0 ? (
            <p className="text-xs text-[#6A849E] dark:text-[#8FB0CE] py-4">
              Translate between English, Romanized Manipuri, and Meitei Mayek to see history here.
            </p>
          ) : (
            <div className="divide-y divide-[#EDF5FB] dark:divide-[#1F334D]">
              {data!.recentTranslations.slice(0, 3).map(t => (
                <div key={t.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#142333] dark:text-[#F0F8FF] truncate">{t.sourceText}</div>
                    <div className="text-xs text-[#2D94E8] dark:text-[#7ED0FF] truncate mt-0.5">{t.targetText}</div>
                  </div>
                  <span className="text-[10px] text-[#7E96AD] uppercase shrink-0">
                    {t.sourceLang} → {t.targetLang}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-[28px] bg-white/95 dark:bg-[#142238] border border-white dark:border-[#213652] p-6 shadow-[0_10px_30px_-14px_rgba(48,145,219,0.16)]">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-2">
              <Users size={15} className="text-[#3DA8F7]" />
              Community contributions
            </h2>
            <button onClick={() => onNavigate('contributions')} className="text-xs font-semibold text-[#3DA8F7] hover:underline">
              Contribute
            </button>
          </div>
          <div className="divide-y divide-[#EDF5FB] dark:divide-[#1F334D]">
            {(data?.contributionActivity.recentAudio || []).slice(0, 3).map(a => (
              <div key={a.id} className="flex items-center justify-between gap-3 text-xs py-2.5">
                <div className="min-w-0 truncate">
                  <span className="font-mono text-[11px] text-[#7E96AD] mr-2">{a.contributionCode}</span>
                  <span className="text-[#1E3348] dark:text-[#D9ECFF]">{a.transcriptText}</span>
                </div>
                <span className="text-[11px] text-[#768EA4] capitalize shrink-0">{a.status.replace('_', ' ')}</span>
              </div>
            ))}
          </div>
          <div className="pt-2 text-[11px] text-[#768EA4] dark:text-[#7D98B2] flex items-center justify-between">
            <span>{data?.contributionActivity.totalFeedbackOpen ?? 0} language report(s) awaiting review</span>
            <button onClick={() => onNavigate('vocabulary')} className="inline-flex items-center gap-1 font-semibold text-[#3DA8F7] hover:underline">
              <Bookmark size={12} /> Saved words
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
