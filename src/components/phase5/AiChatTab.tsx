/**
 * SAYOL AI – Manipuri AI Chat (Phase 5)
 * Directly inspired by IMG_6459: glowing sky-blue orb empty state, clean bubbles,
 * compact action icons (copy, save, speak, regenerate, report feedback), and pill composer.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  Send,
  Mic,
  Plus,
  Trash2,
  Copy,
  Bookmark,
  Volume2,
  RotateCcw,
  Flag,
  CheckCircle2,
  MessageSquare,
  Loader2,
} from 'lucide-react';
import { p5Fetch, playPreviewTts, type FeedbackTarget } from './phase5Api';

interface MsgRef {
  id?: number;
  entryCode: string;
  wordEnglish: string;
  wordRomanized: string;
  wordMeitei: string;
  ipa?: string | null;
  verificationStatus: string;
}

interface ChatMsg {
  id: number;
  role: 'user' | 'assistant' | 'system';
  content: string;
  detectedLanguage: string;
  sourceClassification: string;
  modelAdapter: string;
  savedByUser: boolean;
  createdAt: string;
  references: MsgRef[];
}

interface ConvSummary {
  id: number;
  title: string;
  channel: string;
  updatedAt: string;
}

interface AiChatTabProps {
  userName: string;
  initialPrompt?: string;
  initialConversationId?: number | null;
  onPromptConsumed: () => void;
  onOpenVoice: () => void;
  onOpenFeedback: (target: FeedbackTarget) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const STARTER_PROMPTS = [
  'What does Khurumjari mean?',
  'Teach me a polite greeting in Meitei Mayek',
  'Translate "We live in Manipur" into Manipuri',
  'Explain Manipuri SOV sentence order',
];

export const AiChatTab: React.FC<AiChatTabProps> = ({
  userName,
  initialPrompt,
  initialConversationId,
  onPromptConsumed,
  onOpenVoice,
  onOpenFeedback,
  onNotify,
}) => {
  const [conversations, setConversations] = useState<ConvSummary[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingConv, setLoadingConv] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadConversations = async () => {
    try {
      const res = await p5Fetch('/api/phase5/conversations');
      const json = await res.json();
      if (res.ok) setConversations(json.conversations || []);
    } catch {
      // ignore
    }
  };

  const openConversation = async (id: number) => {
    setLoadingConv(true);
    try {
      const res = await p5Fetch(`/api/phase5/conversations/${id}`);
      const json = await res.json();
      if (res.ok) {
        setActiveConvId(id);
        setMessages(json.messages || []);
      }
    } catch {
      onNotify('Could not load conversation.', true);
    } finally {
      setLoadingConv(false);
    }
  };

  useEffect(() => {
    loadConversations();
  }, []);

  useEffect(() => {
    if (initialConversationId) {
      openConversation(initialConversationId);
    }
  }, [initialConversationId]);

  useEffect(() => {
    if (initialPrompt && initialPrompt.trim()) {
      sendMessage(initialPrompt.trim());
      onPromptConsumed();
    }
  }, [initialPrompt]);

  useEffect(() => {
    if (messages.length > 0 || sending) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [messages, sending]);

  const startNewChat = () => {
    setActiveConvId(null);
    setMessages([]);
    setInput('');
  };

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;
    setSending(true);
    setInput('');

    try {
      let convId = activeConvId;
      if (!convId) {
        const cRes = await p5Fetch('/api/phase5/conversations', {
          method: 'POST',
          body: JSON.stringify({ title: text.slice(0, 54), channel: 'chat' }),
        });
        const cData = await cRes.json();
        if (!cRes.ok) throw new Error(cData.error || 'Could not start chat.');
        convId = cData.conversation.id;
        setActiveConvId(convId);
      }

      const res = await p5Fetch(`/api/phase5/conversations/${convId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: text }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate reply.');

      setMessages(prev => [...prev, data.userMessage, data.assistantMessage]);
      loadConversations();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Message failed.', true);
      setInput(text);
    } finally {
      setSending(false);
    }
  };

  const handleDeleteConv = async (id: number) => {
    try {
      await p5Fetch(`/api/phase5/conversations/${id}`, { method: 'DELETE' });
      if (activeConvId === id) startNewChat();
      loadConversations();
      onNotify('Conversation cleared.');
    } catch {
      onNotify('Failed to delete conversation.', true);
    }
  };

  const handleSaveMessage = async (msg: ChatMsg) => {
    try {
      const nextSaved = !msg.savedByUser;
      const res = await p5Fetch(`/api/phase5/messages/${msg.id}/save`, {
        method: 'POST',
        body: JSON.stringify({ saved: nextSaved }),
      });
      if (res.ok) {
        setMessages(prev => prev.map(m => (m.id === msg.id ? { ...m, savedByUser: nextSaved } : m)));
        onNotify(nextSaved ? 'Answer saved.' : 'Removed from saved answers.');
      }
    } catch {
      onNotify('Could not update saved state.', true);
    }
  };

  const handleRegenerate = async (msgId: number) => {
    try {
      setSending(true);
      const res = await p5Fetch(`/api/phase5/messages/${msgId}/regenerate`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Regeneration failed.');
      setMessages(prev => prev.map(m => (m.id === msgId ? data.message : m)));
      onNotify('Response regenerated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to regenerate.', true);
    } finally {
      setSending(false);
    }
  };

  const handleSpeak = async (text: string) => {
    try {
      await playPreviewTts(text.replace(/[*_`#]/g, '').slice(0, 350), 'natural');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Speech playback unavailable.', true);
    }
  };

  const nameParts = (userName || 'Friend').trim().split(/\s+/);
  const firstName = /^(dr|prof|mr|mrs|ms)\.?$/i.test(nameParts[0] || '') && nameParts[1]
    ? nameParts[1]
    : nameParts[0] || 'Friend';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-5 min-h-[680px]">
      {/* Left Conversation History Drawer */}
      <aside className="rounded-[28px] bg-white/92 dark:bg-[#142238] border border-white dark:border-[#213652] p-4 flex flex-col max-h-[680px] shadow-[0_12px_34px_-16px_rgba(48,145,219,0.18)]">
        <button
          onClick={startNewChat}
          className="w-full py-2.5 px-4 rounded-full bg-gradient-to-r from-[#64CBFF] to-[#32A0F2] text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-[0_6px_16px_-4px_rgba(50,160,242,0.55)] hover:opacity-95 transition-opacity"
        >
          <Plus size={15} />
          New Chat
        </button>

        <div className="mt-5 text-[11px] font-semibold text-[#7E96AD] px-2">Conversations</div>
        <div className="mt-2 flex-1 overflow-y-auto space-y-1">
          {conversations.length === 0 ? (
            <p className="text-xs text-[#7E96AD] px-2 py-4">Your chat history will appear here.</p>
          ) : (
            conversations.map(c => (
              <div
                key={c.id}
                className={`group flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl text-xs cursor-pointer transition-colors ${
                  activeConvId === c.id
                    ? 'bg-[#EAF6FF] dark:bg-[#1D3554] text-[#1A73C7] dark:text-[#8ED6FF] font-semibold'
                    : 'text-[#4D657C] dark:text-[#A9C1D8] hover:bg-[#F3FAFF] dark:hover:bg-[#1A2C44]'
                }`}
                onClick={() => openConversation(c.id)}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <MessageSquare size={13} className="shrink-0 opacity-75" />
                  <span className="truncate">{c.title}</span>
                </div>
                <button
                  onClick={e => {
                    e.stopPropagation();
                    handleDeleteConv(c.id);
                  }}
                  aria-label="Delete conversation"
                  className="opacity-0 group-hover:opacity-100 p-1 rounded-lg hover:bg-red-50 hover:text-red-500"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Main Chat Canvas — Airy Sky-Blue Mist matching reference Panels 2 & 3 */}
      <section className="rounded-[32px] border border-white/90 dark:border-[#213652] bg-gradient-to-b from-[#D2F0FF] via-[#EFF9FF] to-[#FFFFFF] dark:from-[#0E223B] dark:via-[#101F35] dark:to-[#0C1626] flex flex-col max-h-[680px] overflow-hidden shadow-[0_18px_46px_-20px_rgba(48,145,219,0.24)]">
        {/* Compact Header */}
        <div className="px-6 py-4 border-b border-white/75 dark:border-[#213652] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-gradient-to-br from-[#64CBFF] to-[#32A0F2] text-white inline-flex items-center justify-center">
                <Sparkles size={12} />
              </span>
              SAYOL AI
            </h2>
            <p className="text-[11px] text-[#6A849E] dark:text-[#8FB0CE] mt-0.5">
              Verified Manipuri dictionary · Romanized, Meitei Mayek & English
            </p>
          </div>
          {messages.length > 0 && (
            <button
              onClick={startNewChat}
              className="px-3 py-1.5 rounded-full bg-white/80 dark:bg-[#192B44] text-xs font-medium text-[#5C738A] hover:text-red-500 inline-flex items-center gap-1 transition-colors"
            >
              <Trash2 size={13} />
              Clear
            </button>
          )}
        </div>

        {/* Messages / Luminous Orb Empty State */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-6 space-y-6">
          {loadingConv ? (
            <div className="flex items-center justify-center py-20 text-[#5C738A] text-xs gap-2">
              <Loader2 size={16} className="animate-spin text-[#3DA8F7]" /> Loading conversation...
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-8">
              <div className="relative w-32 h-32 sm:w-36 sm:h-36 mb-6 rounded-full sky-orb border border-white/95 dark:border-[#7ED0FF]/35 flex items-center justify-center">
                <Sparkles className="w-12 h-12 text-white drop-shadow-sm" strokeWidth={1.8} />
              </div>
              <h3 className="text-2xl sm:text-3xl font-semibold text-[#142333] dark:text-[#F0F8FF] tracking-tight [text-wrap:balance]">
                <span className="text-[#5C738A] dark:text-[#96B8D6] font-normal">Hi {firstName},</span> what can I do for you now?
              </h3>
              <p className="text-xs text-[#6A849E] dark:text-[#8FB0CE] mt-2 max-w-md">
                Ask grammar questions, translate phrases, or look up verified Manipuri vocabulary.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2 max-w-xl">
                {STARTER_PROMPTS.map(prompt => (
                  <button
                    key={prompt}
                    onClick={() => sendMessage(prompt)}
                    className="px-4 py-2 rounded-full bg-white/92 dark:bg-[#172B47] border border-[#DCEEF9] dark:border-[#243E5F] text-xs font-medium text-[#2A4258] dark:text-[#CFE5FA] hover:border-[#5EC8FF] hover:text-[#1676C2] transition-colors shadow-xs"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map(msg => {
              const isUser = msg.role === 'user';
              return (
                <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] flex gap-3 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}>
                    {!isUser && (
                      <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#6ACAFF] to-[#32A0F2] text-white flex items-center justify-center shrink-0 mt-0.5 shadow-[0_6px_16px_-4px_rgba(50,160,242,0.5)]">
                        <Sparkles size={15} />
                      </div>
                    )}
                    <div className="space-y-1.5 min-w-0">
                      <div
                        className={
                          isUser
                            ? 'rounded-[22px] rounded-tr-md bg-white/96 dark:bg-[#1B3554] text-[#142333] dark:text-[#F0F8FF] border border-white dark:border-[#28486E] px-4 py-3 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap shadow-[0_8px_22px_-12px_rgba(48,145,219,0.2)]'
                            : 'text-[#142333] dark:text-[#EBF5FF] px-1 py-0.5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap'
                        }
                      >
                        {!isUser && (
                          <div className="flex flex-wrap items-center gap-2 mb-1.5 text-[11px]">
                            <span className="font-bold text-[#142333] dark:text-white tracking-tight">SAYOL AI</span>
                            <span
                              className={`font-medium ${
                                msg.sourceClassification === 'verified_dictionary'
                                  ? 'text-[#248BE0] dark:text-[#7ED0FF]'
                                  : msg.sourceClassification === 'partially_supported'
                                  ? 'text-[#7D5BF5] dark:text-[#B8A5FF]'
                                  : 'text-[#D9821E] dark:text-amber-300'
                              }`}
                            >
                              ·{' '}
                              {msg.sourceClassification === 'verified_dictionary'
                                ? 'Verified dictionary'
                                : msg.sourceClassification === 'partially_supported'
                                ? 'Partially verified'
                                : 'AI suggestion'}
                            </span>
                            <span className="text-[#7E96AD]">· {msg.detectedLanguage}</span>
                          </div>
                        )}
                        <div>{msg.content}</div>

                        {/* Verified Dictionary References */}
                        {!isUser && msg.references && msg.references.length > 0 && (
                          <div className="mt-3 pt-3 border-t border-[#DCEDF8] dark:border-[#213652] space-y-2">
                            <div className="text-[11px] font-semibold text-[#248BE0] dark:text-[#7ED0FF] flex items-center gap-1">
                              <CheckCircle2 size={12} />
                              Verified dictionary references
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {msg.references.map((r, idx) => (
                                <div
                                  key={`${r.entryCode}-${idx}`}
                                  className="rounded-2xl bg-white/85 dark:bg-[#162943] border border-[#DCEEF9] dark:border-[#243E5F] px-3 py-1.5 text-[11px]"
                                >
                                  <span className="font-bold text-[#142333] dark:text-white">{r.wordRomanized}</span>{' '}
                                  <span className="font-meetei text-[#2D94E8] dark:text-[#7ED0FF]">{r.wordMeitei}</span>{' '}
                                  <span className="text-[#6A849E] dark:text-[#9CB7D1]">— {r.wordEnglish}</span>
                                  {r.ipa && <span className="ml-1.5 font-mono text-[10px] text-[#7E96AD]">{r.ipa}</span>}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Subtle Action Icons beneath AI and User messages matching reference Panel 3 */}
                      {isUser ? (
                        <div className="flex items-center justify-end gap-1 pr-1 text-[#7E96AD]">
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(msg.content);
                              onNotify('Copied message.');
                            }}
                            title="Copy message"
                            className="p-1 rounded-lg hover:bg-white/75 hover:text-[#142333]"
                          >
                            <Copy size={12} />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1 pl-0.5 text-[#6E89A3]">
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(msg.content);
                              onNotify('Copied response.');
                            }}
                            title="Copy response"
                            className="p-1.5 rounded-lg hover:bg-white/85 dark:hover:bg-[#1C304A] hover:text-[#142333] dark:hover:text-white"
                          >
                            <Copy size={13} />
                          </button>
                          <button
                            onClick={() => handleSpeak(msg.content)}
                            title="Listen to preview speech"
                            className="p-1.5 rounded-lg hover:bg-white/85 dark:hover:bg-[#1C304A] hover:text-[#2D94E8]"
                          >
                            <Volume2 size={13} />
                          </button>
                          <button
                            onClick={() => handleSaveMessage(msg)}
                            title="Save answer"
                            className={`p-1.5 rounded-lg hover:bg-white/85 dark:hover:bg-[#1C304A] ${
                              msg.savedByUser ? 'text-[#2D94E8] dark:text-[#7ED0FF]' : 'hover:text-[#2D94E8]'
                            }`}
                          >
                            <Bookmark size={13} className={msg.savedByUser ? 'fill-current' : ''} />
                          </button>
                          <button
                            onClick={() => handleRegenerate(msg.id)}
                            title="Regenerate response"
                            className="p-1.5 rounded-lg hover:bg-white/85 dark:hover:bg-[#1C304A] hover:text-[#142333] dark:hover:text-white"
                          >
                            <RotateCcw size={13} />
                          </button>
                          <button
                            onClick={() =>
                              onOpenFeedback({
                                sourceModule: 'chat',
                                entityId: `msg_${msg.id}`,
                                originalText: msg.content,
                              })
                            }
                            title="Report incorrect language"
                            className="p-1.5 rounded-lg hover:bg-white/85 dark:hover:bg-[#1C304A] hover:text-red-500"
                          >
                            <Flag size={13} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          {sending && (
            <div className="flex items-center gap-2 text-xs text-[#5C738A] dark:text-[#96B8D6]">
              <Loader2 size={14} className="animate-spin text-[#3DA8F7]" />
              Checking verified Manipuri dictionary & crafting response...
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Floating White Pill Composer matching reference Panel 3 */}
        <form
          onSubmit={e => {
            e.preventDefault();
            sendMessage();
          }}
          className="p-4 pt-2"
        >
          <div className="flex items-center gap-2 rounded-full bg-white/96 dark:bg-[#142339] border border-[#DCEEF9] dark:border-[#243B59] pl-3.5 pr-2 py-2 shadow-[0_10px_28px_-12px_rgba(45,135,204,0.22)] focus-within:ring-2 focus-within:ring-[#62C7FF]/55">
            <input
              value={input}
              onChange={e => setInput(e.target.value)}
              placeholder="Ask anything..."
              className="flex-1 bg-transparent text-xs sm:text-sm text-[#142333] dark:text-[#F0F8FF] placeholder:text-[#8BA3B9] focus:outline-hidden"
            />
            <button
              type="button"
              onClick={onOpenVoice}
              title="Switch to Voice Assistant"
              className="w-9 h-9 rounded-full text-[#6B849C] dark:text-[#96B8D6] hover:bg-[#EDF8FF] dark:hover:bg-[#1D324E] flex items-center justify-center"
            >
              <Mic size={16} />
            </button>
            <button
              type="submit"
              disabled={!input.trim() || sending}
              aria-label="Send message"
              className="w-10 h-10 rounded-full bg-gradient-to-br from-[#6ACAFF] to-[#36A2F5] text-white flex items-center justify-center shadow-[0_6px_16px_-4px_rgba(54,162,245,0.65)] hover:opacity-95 disabled:opacity-45 shrink-0"
            >
              <Send size={15} className="-ml-0.5" />
            </button>
          </div>
        </form>
      </section>
    </div>
  );
};
