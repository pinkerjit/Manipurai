/**
 * SAYOL AI – Writing Assistant & Grammar/Spell Checker
 * Real-time dictionary verification, typo detection,
 * automatic Meitei Mayek transliteration, and vocabulary enrichment.
 */

import React, { useState } from 'react';
import {
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  RotateCcw,
  Volume2,
  ArrowRight,
  BookCheck,
} from 'lucide-react';
import { SpellCheckResult } from '../utils/knowledgeEngine';
import { romanToMeiteiMayek, meiteiMayekToRoman } from '../utils/linguistics';
import { audioSynthesizer } from '../utils/audioSynthesizer';

interface WritingAssistantViewProps {
  onOpenKeyboard?: () => void;
}

export const WritingAssistantView: React.FC<WritingAssistantViewProps> = ({ onOpenKeyboard }) => {
  const [inputText, setInputText] = useState('Khurumzari miyam pumnamakpu, eikhoigi thabak yamna fajei.');
  const [spellResults, setSpellResults] = useState<SpellCheckResult[]>([]);
  const [isChecking, setIsChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [meiteiOutput, setMeiteiOutput] = useState('');

  const handleAnalyzeText = async (text = inputText) => {
    if (!text.trim()) return;
    setIsChecking(true);

    try {
      const res = await fetch('/api/v1/knowledge/spellcheck', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      const data = await res.json();
      if (data.success) {
        setSpellResults(data.results);
      }
      // Generate synchronous transliteration
      setMeiteiOutput(romanToMeiteiMayek(text));
    } catch (e) {
      console.error('Spellcheck error:', e);
    } finally {
      setIsChecking(false);
    }
  };

  const handleApplySuggestion = (originalToken: string, suggestedWord: string) => {
    const updated = inputText.replace(new RegExp(`\\b${originalToken}\\b`, 'i'), suggestedWord);
    setInputText(updated);
    handleAnalyzeText(updated);
  };

  const handleCopyMayek = () => {
    navigator.clipboard.writeText(meiteiOutput);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const unrecognizedCount = spellResults.filter(r => !r.isRecognized).length;

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
      {/* Header */}
      <div className="text-center max-w-2xl mx-auto space-y-2">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#5EC8FF] text-xs font-semibold">
          <BookCheck size={14} />
          <span>Verified Lexicon Grammar & Orthography Suite</span>
        </div>
        <h1 className="text-3xl md:text-4xl font-extrabold text-[#142333] dark:text-[#F0F8FF]">
          AI Writing & Spelling Assistant
        </h1>
        <p className="text-xs md:text-sm text-[#4D657C] dark:text-[#8FB0CE]">
          Validate your Manipuri composition against standardized dictionary spellings and convert instantly to Meitei Mayek.
        </p>
      </div>

      {/* Editor Container */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Source Writing Pane */}
        <div className="glass-panel rounded-3xl p-6 border border-[#D4EAF8] dark:border-[#213652] space-y-4 flex flex-col justify-between">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-[#4D657C] dark:text-[#8FB0CE]">
              <span>Compose in Romanized Manipuri:</span>
              {onOpenKeyboard && (
                <button
                  onClick={onOpenKeyboard}
                  className="text-[11px] text-[#3BB273] hover:underline font-bold"
                >
                  Meitei Keyboard
                </button>
              )}
            </div>

            <textarea
              value={inputText}
              onChange={e => {
                setInputText(e.target.value);
                setMeiteiOutput(romanToMeiteiMayek(e.target.value));
              }}
              rows={8}
              placeholder="Write your Manipuri sentence or paragraph here..."
              className="w-full p-4 rounded-2xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] text-sm text-[#142333] dark:text-[#F0F8FF] focus:outline-hidden focus:border-[#49B5FF]"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-[#768EA4]">
              {inputText.split(/\s+/).filter(Boolean).length} words
            </span>
            <button
              onClick={() => handleAnalyzeText()}
              disabled={!inputText.trim() || isChecking}
              className="px-5 py-2.5 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] font-bold text-xs flex items-center gap-2 shadow-xs transition-transform active:scale-95 disabled:opacity-50"
            >
              <Sparkles size={15} />
              <span>{isChecking ? 'Checking Lexicon...' : 'Analyze & Check Spellings'}</span>
            </button>
          </div>
        </div>

        {/* Real-time Meitei Mayek Transliteration */}
        <div className="glass-panel rounded-3xl p-6 border border-[#D4EAF8] dark:border-[#213652] space-y-4 flex flex-col justify-between">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-[#4D657C] dark:text-[#8FB0CE]">
              <span>Meitei Mayek Script (ꯃꯤꯇꯩ ꯃꯌꯦꯛ):</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#3BB273]/20 text-[#3BB273] font-bold">
                Standard Cheitap Output
              </span>
            </div>

            <div className="w-full h-48 p-4 rounded-2xl bg-[#F6FBFF] dark:bg-[#111F33] border border-[#D4EAF8] dark:border-[#213652] font-meetei text-2xl font-bold text-[#142333] dark:text-[#F0F8FF] overflow-y-auto leading-relaxed">
              {meiteiOutput || <span className="text-sm font-sans font-normal text-[#90A6BA]">Transliteration will appear here as you type...</span>}
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              onClick={() => audioSynthesizer.playPhoneticSyllables(inputText)}
              className="p-2 rounded-xl hover:bg-[#EBF6FE] dark:hover:bg-[#142238] text-[#4D657C] dark:text-[#A9C1D8] flex items-center gap-1.5 text-xs font-semibold"
            >
              <Volume2 size={16} />
              <span>Read Aloud</span>
            </button>

            <button
              onClick={handleCopyMayek}
              className="px-4 py-2 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-xs font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-1.5 hover:bg-[#EBF6FE]"
            >
              {copied ? <Check size={14} className="text-[#3BB273]" /> : <Copy size={14} />}
              <span>{copied ? 'Copied' : 'Copy Mayek Text'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Spelling & Vocabulary Diagnostics Box */}
      {spellResults.length > 0 && (
        <div className="glass-card rounded-2xl p-6 border border-[#D4EAF8] dark:border-[#213652] space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-2">
              <CheckCircle2 size={16} className="text-[#3BB273]" />
              Lexicon Orthography Inspection
            </h3>
            <span className="text-xs text-[#768EA4]">
              {unrecognizedCount === 0 ? (
                <span className="text-[#3BB273] font-bold">All tokens verified in dictionary!</span>
              ) : (
                <span className="text-[#E25D5D] font-bold">{unrecognizedCount} tokens need verification</span>
              )}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {spellResults.map((item, idx) => (
              <div
                key={idx}
                className={`p-3.5 rounded-2xl border text-xs space-y-2 ${
                  item.isRecognized
                    ? 'bg-[#F2FAFF] dark:bg-[#0F1B2E] border-[#E1F1FC] dark:border-[#213652]'
                    : 'bg-[#FFF8F8] dark:bg-[#261818] border-[#E25D5D]/40'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#142333] dark:text-[#F0F8FF]">{item.token}</span>
                  <span className={`text-[10px] uppercase font-bold px-1.5 py-0.2 rounded-md ${
                    item.isRecognized ? 'bg-[#3BB273]/20 text-[#3BB273]' : 'bg-[#E25D5D]/20 text-[#E25D5D]'
                  }`}>
                    {item.isRecognized ? 'Verified' : 'Anomaly'}
                  </span>
                </div>

                {!item.isRecognized && item.suggestions.length > 0 && (
                  <div className="space-y-1 pt-1 border-t border-[#E6F3FC] dark:border-[#213652]">
                    <span className="text-[10px] text-[#768EA4] block">Suggested correction:</span>
                    {item.suggestions.map((sug, sIdx) => (
                      <button
                        key={sIdx}
                        onClick={() => handleApplySuggestion(item.token, sug.romanized)}
                        className="w-full text-left p-1.5 rounded-lg bg-white dark:bg-[#142238] hover:bg-[#DDF2FF] flex items-center justify-between transition-colors group"
                      >
                        <span className="font-semibold text-[#142333] dark:text-[#F0F8FF]">
                          {sug.romanized} <span className="font-meetei font-bold text-xs ml-1">({sug.meiteiMayek})</span>
                        </span>
                        <span className="text-[10px] text-[#3BB273] font-bold group-hover:underline">Replace</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
