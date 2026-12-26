/**
 * SAYOL AI – Grounded Conversational Chatbot
 * Powered directly by the Centralized Manipuri Knowledge Engine.
 * Explicit source classification badge, dictionary citations, audio playback,
 * and user correction reporting.
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Sparkles,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Info,
  Volume2,
  ExternalLink,
  Flag,
  RotateCcw,
  BookOpen,
  MessageSquare,
  Copy,
  Check,
} from 'lucide-react';
import { ResponseSourceClassification, GroundingCitation } from '../utils/knowledgeEngine';
import { audioSynthesizer } from '../utils/audioSynthesizer';

interface ChatMessage {
  id: string;
  sender: 'user' | 'ai';
  text: string;
  classification?: ResponseSourceClassification;
  confidence?: number;
  citations?: GroundingCitation[];
  dictionaryVersion?: string;
  timestamp: string;
}

interface AiChatbotViewProps {
  onOpenWordInDictionary?: (word: string) => void;
  onOpenKeyboard?: () => void;
}

export const AiChatbotView: React.FC<AiChatbotViewProps> = ({
  onOpenWordInDictionary,
  onOpenKeyboard,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'msg_welcome',
      sender: 'ai',
      text: 'Khurumjari! I am SAYOL AI, your grounded Manipuri conversational intelligence partner. Every response is strictly anchored in our community-verified dictionary database, with provenance citations, pronunciation keys, and Meitei Mayek scripts.',
      classification: 'verified_dictionary',
      confidence: 0.99,
      citations: [
        {
          id: 'dict_001',
          wordEnglish: 'Greetings / Respectful Hello',
          wordRomanized: 'Khurumjari',
          wordMeitei: 'ꯈꯨꯔꯨꯝꯖꯔꯤ',
          partOfSpeech: 'interjection',
          meaning: 'Formal salutation conveying humility and folding of hands.',
          dialect: 'Imphal Central Standard',
          ipa: '/kʰu.ɾum.ɟə.ɾi/',
          matchType: 'exact',
        },
      ],
      dictionaryVersion: 'DICT-v2.1.0',
      timestamp: new Date().toISOString(),
    },
  ]);

  const [inputPrompt, setInputPrompt] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Feedback / Report Modal State
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [feedbackTargetMessage, setFeedbackTargetMessage] = useState<ChatMessage | null>(null);
  const [feedbackReason, setFeedbackReason] = useState('');
  const [feedbackCorrection, setFeedbackCorrection] = useState('');
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isThinking]);

  const handleSendMessage = async (textToSend = inputPrompt) => {
    if (!textToSend.trim() || isThinking) return;

    const userMsg: ChatMessage = {
      id: `usr_${Date.now()}`,
      sender: 'user',
      text: textToSend,
      timestamp: new Date().toISOString(),
    };

    setMessages(prev => [...prev, userMsg]);
    setInputPrompt('');
    setIsThinking(true);

    try {
      const res = await fetch('/api/v1/knowledge/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: textToSend }),
      });

      const data = await res.json();
      if (data.success) {
        const aiMsg: ChatMessage = {
          id: `ai_${Date.now()}`,
          sender: 'ai',
          text: data.answer.replyText,
          classification: data.answer.classification,
          confidence: data.answer.confidence,
          citations: data.answer.citations,
          dictionaryVersion: data.dictionaryVersion,
          timestamp: new Date().toISOString(),
        };
        setMessages(prev => [...prev, aiMsg]);
      }
    } catch (e) {
      console.error('Chat error:', e);
    } finally {
      setIsThinking(false);
    }
  };

  const handleCopyText = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleReportFeedback = async () => {
    if (!feedbackTargetMessage || !feedbackReason.trim()) return;

    try {
      await fetch('/api/v1/dictionary/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceText: feedbackTargetMessage.text.slice(0, 200),
          targetText: feedbackTargetMessage.citations?.[0]?.wordRomanized || '',
          suggestedCorrection: feedbackCorrection,
          reason: feedbackReason,
        }),
      });

      setFeedbackSubmitted(true);
      setTimeout(() => {
        setFeedbackSubmitted(false);
        setFeedbackModalOpen(false);
        setFeedbackReason('');
        setFeedbackCorrection('');
      }, 2000);
    } catch (e) {
      console.error('Feedback error:', e);
    }
  };

  const starterPrompts = [
    'Explain the cultural meaning of Khurumjari',
    'How do I say thank you very much in Manipuri?',
    'What does Sayol mean in Meitei philosophy?',
    'Tell me about Loktak Lake and related words',
  ];

  const getBadgeStyle = (classification?: ResponseSourceClassification) => {
    switch (classification) {
      case 'verified_dictionary':
        return {
          bg: 'bg-[#3BB273]/15 text-[#3BB273] border-[#3BB273]/30',
          label: 'Verified Dictionary Grounded',
          icon: ShieldCheck,
        };
      case 'partially_supported':
        return {
          bg: 'bg-[#4F8EF7]/15 text-[#4F8EF7] border-[#4F8EF7]/30',
          label: 'Partially Dictionary Supported',
          icon: Info,
        };
      case 'ai_generated_suggestion':
        return {
          bg: 'bg-[#F4B740]/15 text-[#b5801c] border-[#F4B740]/30',
          label: 'AI-Generated Suggestion',
          icon: AlertTriangle,
        };
      default:
        return {
          bg: 'bg-gray-100 text-gray-700 border-gray-200',
          label: 'Unverified Provisional',
          icon: Info,
        };
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
      {/* Header */}
      <div className="text-center max-w-2xl mx-auto space-y-2">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#5EC8FF] text-xs font-semibold">
          <Sparkles size={14} />
          <span>Central Knowledge Engine Grounded AI</span>
        </div>
        <h1 className="text-3xl md:text-4xl font-extrabold text-[#142333] dark:text-[#F0F8FF]">
          Sayol AI Assistant
        </h1>
        <p className="text-xs md:text-sm text-[#4D657C] dark:text-[#8FB0CE]">
          Answers anchored exclusively in approved Manipuri dictionary records, phonetics, and native sentence corpora.
        </p>
      </div>

      {/* Main Chat Frame */}
      <div className="glass-panel rounded-3xl border border-[#D4EAF8] dark:border-[#213652] shadow-xl overflow-hidden flex flex-col h-[650px]">
        {/* Chat Header Status */}
        <div className="px-6 py-3.5 bg-white/70 dark:bg-[#111F33]/70 border-b border-[#E6F3FC] dark:border-[#213652] flex items-center justify-between text-xs">
          <div className="flex items-center space-x-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#3BB273] animate-pulse" />
            <span className="font-bold text-[#142333] dark:text-[#F0F8FF]">
              Knowledge Engine Active (DICT-v2.1.0)
            </span>
          </div>
          <span className="text-[11px] text-[#768EA4]">
            Zero-hallucination dictionary grounding
          </span>
        </div>

        {/* Message Stream */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {messages.map(msg => {
            const isAi = msg.sender === 'ai';
            const badge = getBadgeStyle(msg.classification);
            const BadgeIcon = badge.icon;

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isAi ? 'items-start' : 'items-end'}`}
              >
                <div
                  className={`max-w-[85%] rounded-3xl p-5 space-y-3 transition-all ${
                    isAi
                      ? 'bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-[#142333] dark:text-[#F0F8FF] shadow-sm'
                      : 'bg-[#DDF2FF] text-[#142333] font-medium rounded-tr-xs'
                  }`}
                >
                  {/* AI Metadata Badge */}
                  {isAi && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6F3FC] dark:border-[#213652]">
                      <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border ${badge.bg}`}>
                        <BadgeIcon size={12} />
                        <span>{badge.label}</span>
                      </div>
                      {msg.confidence && (
                        <span className="text-[10px] text-[#768EA4]">
                          Confidence: {(msg.confidence * 100).toFixed(0)}%
                        </span>
                      )}
                    </div>
                  )}

                  {/* Body Text (Safe JSX Markdown Renderer) */}
                  <div className="text-xs md:text-sm leading-relaxed space-y-1.5">
                    {msg.text.split('\n').map((line, lineIdx) => {
                      const trimmed = line.trim();
                      if (!trimmed) return <div key={lineIdx} className="h-1" />;

                      const renderInline = (text: string) => {
                        const tokens = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g);
                        return tokens.map((tok, i) => {
                          if (tok.startsWith('**') && tok.endsWith('**')) {
                            return <strong key={i} className="font-bold text-[#142333] dark:text-[#F0F8FF]">{tok.slice(2, -2)}</strong>;
                          }
                          if (tok.startsWith('*') && tok.endsWith('*')) {
                            return <em key={i} className="italic text-[#3D4F3D] dark:text-[#C5DAC5]">{tok.slice(1, -1)}</em>;
                          }
                          if (tok.startsWith('`') && tok.endsWith('`')) {
                            return <code key={i} className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[#EBF6FE] dark:bg-[#0F1B2E] text-[#142333] dark:text-[#5EC8FF]">{tok.slice(1, -1)}</code>;
                          }
                          return <React.Fragment key={i}>{tok}</React.Fragment>;
                        });
                      };

                      if (trimmed.startsWith('> ')) {
                        return (
                          <div key={lineIdx} className="border-l-2 border-[#49B5FF] pl-3 py-0.5 bg-[#F2FAFF] dark:bg-[#0F1B2E] rounded-r-lg text-xs">
                            {renderInline(trimmed.slice(2))}
                          </div>
                        );
                      }
                      if (trimmed.startsWith('• ')) {
                        return (
                          <div key={lineIdx} className="flex items-start gap-2 pl-1">
                            <span className="text-[#3BB273] font-bold">•</span>
                            <span>{renderInline(trimmed.slice(2))}</span>
                          </div>
                        );
                      }
                      return <p key={lineIdx}>{renderInline(line)}</p>;
                    })}
                  </div>

                  {/* Grounding Citation Cards */}
                  {isAi && msg.citations && msg.citations.length > 0 && (
                    <div className="pt-2 border-t border-[#E6F3FC] dark:border-[#213652] space-y-2">
                      <span className="text-[10px] uppercase font-bold text-[#768EA4] tracking-wider block">
                        Verified Dictionary Sources ({msg.citations.length}):
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {msg.citations.map(cit => (
                          <div
                            key={cit.id}
                            className="p-3 rounded-2xl bg-[#F2FAFF] dark:bg-[#0F1B2E] border border-[#E1F1FC] dark:border-[#213652] space-y-1.5"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-meetei text-lg font-bold text-[#142333] dark:text-[#F0F8FF]">
                                {cit.wordMeitei}
                              </span>
                              <button
                                onClick={() => audioSynthesizer.playPhoneticSyllables(cit.wordRomanized)}
                                title="Listen verified pronunciation"
                                className="p-1 rounded-full bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333]"
                              >
                                <Volume2 size={13} />
                              </button>
                            </div>
                            <div className="text-xs font-semibold text-[#4D657C] dark:text-[#B3E1FF]">
                              {cit.wordRomanized} <span className="font-mono text-[10px] text-[#768EA4]">({cit.ipa})</span>
                            </div>
                            <div className="text-[11px] text-[#142333] dark:text-[#F0F8FF] truncate font-medium">
                              {cit.wordEnglish}
                            </div>
                            <div className="text-[10px] text-[#768EA4] truncate">
                              Dialect: {cit.dialect}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Message Action Footer */}
                  {isAi && (
                    <div className="flex items-center justify-between pt-1 text-[11px] text-[#768EA4]">
                      <span className="font-mono text-[10px]">
                        {msg.dictionaryVersion || 'DICT-v2.1.0'}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleCopyText(msg.text, msg.id)}
                          className="hover:text-[#142333] dark:hover:text-[#F0F8FF] flex items-center gap-1"
                        >
                          {copiedId === msg.id ? <Check size={12} className="text-[#3BB273]" /> : <Copy size={12} />}
                          <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          onClick={() => {
                            setFeedbackTargetMessage(msg);
                            setFeedbackModalOpen(true);
                          }}
                          className="hover:text-[#E25D5D] flex items-center gap-1"
                        >
                          <Flag size={12} />
                          <span>Report Anomaly</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {isThinking && (
            <div className="flex items-center gap-2 p-4 rounded-2xl bg-white dark:bg-[#142238] max-w-sm text-xs text-[#768EA4] animate-pulse border border-[#E1F1FC] dark:border-[#213652]">
              <div className="w-3.5 h-3.5 rounded-full border-2 border-[#49B5FF] border-t-transparent animate-spin" />
              <span>Querying verified dictionary knowledge engine...</span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Starter Chips Bar */}
        <div className="px-6 py-2 bg-[#F2FAFF]/80 dark:bg-[#0F1B2E]/80 border-t border-[#E6F3FC] dark:border-[#213652] flex items-center gap-2 overflow-x-auto whitespace-nowrap">
          <span className="text-[10px] font-bold text-[#768EA4] uppercase">Suggested:</span>
          {starterPrompts.map((prompt, pIdx) => (
            <button
              key={pIdx}
              onClick={() => handleSendMessage(prompt)}
              className="text-[11px] px-3 py-1 rounded-full bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#A9C1D8] hover:bg-[#DDF2FF] hover:text-[#142333] transition-colors"
            >
              {prompt}
            </button>
          ))}
        </div>

        {/* Input Bar */}
        <div className="p-4 bg-white dark:bg-[#111F33] border-t border-[#D4EAF8] dark:border-[#213652]">
          <form
            onSubmit={e => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="flex items-center gap-3"
          >
            {onOpenKeyboard && (
              <button
                type="button"
                onClick={onOpenKeyboard}
                title="Open Meitei Mayek Keyboard"
                className="px-3 py-3 rounded-2xl bg-[#EBF6FE] dark:bg-[#142238] text-[#142333] dark:text-[#5EC8FF] text-xs font-bold hover:bg-[#DDF2FF] transition-colors hidden sm:block font-meetei"
              >
                ꯃꯌꯦꯛ
              </button>
            )}

            <input
              type="text"
              value={inputPrompt}
              onChange={e => setInputPrompt(e.target.value)}
              placeholder="Ask anything about Manipuri words, grammar, idioms, or sentences..."
              className="flex-1 px-4 py-3 rounded-2xl bg-[#F2FAFF] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] focus:border-[#49B5FF] focus:outline-hidden text-sm text-[#142333] dark:text-[#F0F8FF]"
            />

            <button
              type="submit"
              disabled={!inputPrompt.trim() || isThinking}
              className="p-3.5 rounded-2xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] font-bold transition-transform active:scale-95 disabled:opacity-50 shadow-xs"
            >
              <Send size={16} />
            </button>
          </form>
        </div>
      </div>

      {/* Report Anomaly / Feedback Modal */}
      {feedbackModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="glass-panel max-w-lg w-full rounded-3xl p-6 md:p-8 space-y-4 shadow-2xl border border-[#D4EAF8] dark:border-[#213652]">
            <div className="flex items-center justify-between pb-2 border-b border-[#E6F3FC] dark:border-[#213652]">
              <h3 className="text-base font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-2">
                <Flag size={18} className="text-[#E25D5D]" />
                Report Translation or Language Anomaly
              </h3>
              <button onClick={() => setFeedbackModalOpen(false)}>✕</button>
            </div>

            <p className="text-xs text-[#768EA4]">
              Your feedback is audited by native linguists and directly updates the verified knowledge repository.
            </p>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">What was incorrect or imprecise?</label>
                <textarea
                  value={feedbackReason}
                  onChange={e => setFeedbackReason(e.target.value)}
                  rows={2}
                  placeholder="e.g. Inaccurate tonal representation or obsolete dialect form..."
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">Suggested Better Translation / Mayek Spelling:</label>
                <input
                  type="text"
                  value={feedbackCorrection}
                  onChange={e => setFeedbackCorrection(e.target.value)}
                  placeholder="e.g. ꯈꯨꯔꯨꯝꯖꯔꯤ"
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E] font-meetei"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setFeedbackModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl border text-xs"
              >
                Cancel
              </button>
              <button
                onClick={handleReportFeedback}
                disabled={!feedbackReason.trim()}
                className="flex-1 py-2.5 rounded-xl bg-[#E25D5D] hover:bg-[#d44848] text-white font-bold text-xs disabled:opacity-50"
              >
                {feedbackSubmitted ? 'Feedback Logged!' : 'Submit to Moderation Queue'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
