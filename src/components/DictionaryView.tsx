/**
 * SAYOL AI – Public Manipuri Community Dictionary View
 * Searchable by English, Romanized Manipuri, and Meitei Mayek script.
 * Verified entries, IPA phonetic keys, dialect markers, and audio pronunciation.
 */

import React, { useState, useEffect } from 'react';
import {
  Search,
  Volume2,
  BookOpen,
  Sparkles,
  Filter,
  PlusCircle,
  ExternalLink,
  Tag,
  CheckCircle2,
  Copy,
  Check,
} from 'lucide-react';
import { DictionaryEntry } from '../types';
import { audioSynthesizer } from '../utils/audioSynthesizer';

interface DictionaryViewProps {
  onOpenSubmitWord: () => void;
  onOpenTranslator: (text: string) => void;
}

export const DictionaryView: React.FC<DictionaryViewProps> = ({
  onOpenSubmitWord,
  onOpenTranslator,
}) => {
  const [entries, setEntries] = useState<DictionaryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedPartOfSpeech, setSelectedPartOfSpeech] = useState<string>('all');
  const [selectedEntry, setSelectedEntry] = useState<DictionaryEntry | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [wordOfTheDay, setWordOfTheDay] = useState<DictionaryEntry | null>(null);

  // Fetch dictionary entries
  const fetchEntries = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/dictionary');
      const data = await res.json();
      setEntries(data.data || []);

      const wotdRes = await fetch('/api/dictionary/word-of-the-day');
      const wotdData = await wotdRes.json();
      setWordOfTheDay(wotdData.wordOfTheDay || data.data?.[0]);
    } catch (err) {
      console.error('Error loading dictionary:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEntries();
  }, []);

  const categories = ['all', ...Array.from(new Set(entries.map(e => e.category)))];
  const partsOfSpeech = ['all', 'noun', 'verb', 'adjective', 'adverb', 'interjection'];

  const filteredEntries = entries.filter(e => {
    if (selectedCategory !== 'all' && e.category !== selectedCategory) return false;
    if (selectedPartOfSpeech !== 'all' && e.partOfSpeech !== selectedPartOfSpeech) return false;

    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      e.wordEnglish.toLowerCase().includes(q) ||
      e.wordRomanized.toLowerCase().includes(q) ||
      e.wordMeitei.includes(q) ||
      e.meaning.toLowerCase().includes(q) ||
      e.alternativeSpellings.some(alt => alt.toLowerCase().includes(q))
    );
  });

  const handlePlayAudio = (entry: DictionaryEntry) => {
    audioSynthesizer.playPhoneticSyllables(entry.wordRomanized, { pitch: 1.0, speed: 0.95 });
  };

  const handleCopyMayek = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-8">
      {/* Hero Header */}
      <div className="text-center max-w-3xl mx-auto space-y-3">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#5EC8FF] text-xs font-semibold">
          <Sparkles size={14} />
          <span>Verified Manipuri Corpus & Lexicon</span>
        </div>
        <h1 className="text-3xl md:text-5xl font-extrabold text-[#142333] dark:text-[#F0F8FF] tracking-tight">
          Manipuri Living Dictionary
        </h1>
        <p className="text-sm md:text-base text-[#4D657C] dark:text-[#8FB0CE]">
          Search across <span className="font-semibold text-[#142333] dark:text-[#F0F8FF]">English</span>,{' '}
          <span className="font-semibold text-[#142333] dark:text-[#F0F8FF]">Romanized Manipuri</span>, and{' '}
          <span className="font-meetei font-semibold text-[#142333] dark:text-[#F0F8FF]">ꯃꯤꯇꯩ ꯃꯌꯦꯛ</span> (Meitei Mayek) script.
        </p>
      </div>

      {/* Word of the Day Banner */}
      {wordOfTheDay && (
        <div className="glass-panel rounded-3xl p-6 md:p-8 border border-[#D4EAF8] dark:border-[#213652] bg-gradient-to-br from-white/90 via-[#F2FAFF]/90 to-[#EBF6FE]/70 dark:from-[#142238]/90 dark:to-[#0F1B2E]/90 shadow-md">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="space-y-3 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#5EC8FF]">
                  Word of the Day
                </span>
                <span className="text-xs text-[#768EA4]">Verified Standard</span>
              </div>
              <div className="flex flex-wrap items-baseline gap-3">
                <h2 className="font-meetei text-4xl md:text-5xl font-bold text-[#142333] dark:text-[#F0F8FF]">
                  {wordOfTheDay.wordMeitei}
                </h2>
                <span className="text-2xl md:text-3xl font-semibold text-[#4D657C] dark:text-[#B3E1FF]">
                  {wordOfTheDay.wordRomanized}
                </span>
                <span className="font-mono text-xs text-[#768EA4] px-2 py-0.5 rounded-md bg-white dark:bg-[#111F33] border border-[#E1F1FC] dark:border-[#213652]">
                  {wordOfTheDay.ipa}
                </span>
              </div>
              <p className="text-base font-medium text-[#142333] dark:text-[#F0F8FF]">
                {wordOfTheDay.wordEnglish} &mdash; <span className="text-sm font-normal text-[#4D657C] dark:text-[#8FB0CE]">{wordOfTheDay.meaning}</span>
              </p>
              {wordOfTheDay.examples?.[0] && (
                <div className="text-xs p-3 rounded-xl bg-white/70 dark:bg-[#0F1B2E]/70 border border-[#E1F1FC] dark:border-[#213652] space-y-1">
                  <div className="font-meetei text-sm text-[#142333] dark:text-[#F0F8FF]">
                    {wordOfTheDay.examples[0].meiteiMayek}
                  </div>
                  <div className="italic text-[#4D657C] dark:text-[#8FB0CE]">
                    "{wordOfTheDay.examples[0].romanized}" ({wordOfTheDay.examples[0].english})
                  </div>
                </div>
              )}
            </div>
            <div className="flex flex-row md:flex-col gap-2 w-full md:w-auto">
              <button
                onClick={() => handlePlayAudio(wordOfTheDay)}
                className="flex-1 md:flex-none px-4 py-2.5 rounded-2xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] font-semibold text-xs flex items-center justify-center gap-2 shadow-sm transition-all"
              >
                <Volume2 size={16} />
                <span>Listen Pronunciation</span>
              </button>
              <button
                onClick={() => onOpenTranslator(wordOfTheDay.wordRomanized)}
                className="flex-1 md:flex-none px-4 py-2.5 rounded-2xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-[#142333] dark:text-[#F0F8FF] hover:bg-[#EBF6FE] font-semibold text-xs flex items-center justify-center gap-2 transition-all"
              >
                <ExternalLink size={14} />
                <span>Open in Translator</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="glass-card rounded-2xl p-4 border border-[#D4EAF8] dark:border-[#213652] space-y-4">
        <div className="flex flex-col md:flex-row gap-3 items-center">
          <div className="relative flex-1 w-full">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-[#768EA4]" size={18} />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search words by English, Romanized ('khurumjari'), or Meitei Mayek ('ꯈꯨꯔꯨꯝꯖꯔꯤ')..."
              className="w-full pl-11 pr-4 py-3 rounded-xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] focus:border-[#49B5FF] focus:outline-hidden text-sm text-[#142333] dark:text-[#F0F8FF] placeholder-[#90A6BA]"
            />
          </div>
          <button
            onClick={onOpenSubmitWord}
            className="w-full md:w-auto px-5 py-3 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] font-bold text-xs flex items-center justify-center gap-2 whitespace-nowrap shadow-xs transition-transform active:scale-95"
          >
            <PlusCircle size={16} />
            <span>Contribute Word</span>
          </button>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E6F3FC] dark:border-[#213652]">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[#768EA4] flex items-center gap-1 font-medium">
              <Filter size={13} /> Category:
            </span>
            {categories.slice(0, 5).map(cat => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1 rounded-full capitalize transition-colors ${
                  selectedCategory === cat
                    ? 'bg-[#142333] dark:bg-[#5EC8FF] text-white dark:text-[#142333] font-semibold'
                    : 'bg-[#EAF6FF] dark:bg-[#111F33] text-[#4D657C] dark:text-[#8FB0CE] hover:bg-[#DCF0FD]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="text-xs text-[#768EA4]">
            Showing <span className="font-semibold text-[#142333] dark:text-[#F0F8FF]">{filteredEntries.length}</span> verified entries
          </div>
        </div>
      </div>

      {/* Dictionary Entries Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map(n => (
            <div key={n} className="h-44 rounded-2xl bg-[#EBF6FE]/50 dark:bg-[#142238]/50 animate-pulse" />
          ))}
        </div>
      ) : filteredEntries.length === 0 ? (
        <div className="glass-card rounded-3xl p-12 text-center max-w-md mx-auto space-y-4">
          <BookOpen size={48} className="mx-auto text-[#768EA4]" />
          <h3 className="text-lg font-bold text-[#142333] dark:text-[#F0F8FF]">No dictionary entries found</h3>
          <p className="text-xs text-[#768EA4]">
            We could not find any word matching "{searchQuery}". Would you like to contribute it to the community training pipeline?
          </p>
          <button
            onClick={onOpenSubmitWord}
            className="px-4 py-2.5 rounded-xl bg-[#DDF2FF] text-[#142333] font-semibold text-xs shadow-xs"
          >
            Submit this Word
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredEntries.map(entry => (
            <div
              key={entry.id}
              className="glass-card rounded-2xl p-5 border border-[#D9ECF8] dark:border-[#213652] hover:border-[#49B5FF] transition-all hover:shadow-md flex flex-col justify-between space-y-4 group"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-[#EAF6FF] dark:bg-[#111F33] text-[#4D657C] dark:text-[#8FB0CE]">
                    {entry.partOfSpeech}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleCopyMayek(entry.wordMeitei, entry.id)}
                      title="Copy Meitei Mayek"
                      className="p-1 rounded-md hover:bg-[#EBF6FE] dark:hover:bg-[#172A44] text-[#768EA4]"
                    >
                      {copiedId === entry.id ? <Check size={14} className="text-[#3BB273]" /> : <Copy size={14} />}
                    </button>
                    <button
                      onClick={() => handlePlayAudio(entry)}
                      title="Play Pronunciation"
                      className="p-1.5 rounded-full bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] transition-transform active:scale-90"
                    >
                      <Volume2 size={14} />
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="font-meetei text-2xl font-bold text-[#142333] dark:text-[#F0F8FF]">
                      {entry.wordMeitei}
                    </span>
                    <span className="text-base font-semibold text-[#4D657C] dark:text-[#B3E1FF]">
                      {entry.wordRomanized}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-[#768EA4] mt-0.5">{entry.ipa}</div>
                </div>

                <div className="text-sm font-semibold text-[#142333] dark:text-[#F0F8FF]">
                  {entry.wordEnglish}
                </div>
                <p className="text-xs text-[#4D657C] dark:text-[#8FB0CE] line-clamp-2">
                  {entry.meaning}
                </p>

                {entry.examples?.[0] && (
                  <div className="text-[11px] p-2.5 rounded-xl bg-[#F2FAFF] dark:bg-[#0F1B2E] border border-[#E1F1FC] dark:border-[#213652] space-y-0.5">
                    <div className="font-meetei text-xs text-[#142333] dark:text-[#F0F8FF]">
                      {entry.examples[0].meiteiMayek}
                    </div>
                    <div className="text-[#768EA4] italic truncate">
                      {entry.examples[0].english}
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-[#E6F3FC] dark:border-[#213652] flex items-center justify-between text-[11px] text-[#768EA4]">
                <span className="truncate">{entry.dialect}</span>
                <button
                  onClick={() => setSelectedEntry(entry)}
                  className="font-semibold text-[#142333] dark:text-[#5EC8FF] hover:underline"
                >
                  View Details
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Word Details Modal */}
      {selectedEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="glass-panel max-w-xl w-full rounded-3xl p-6 md:p-8 space-y-6 shadow-2xl border border-[#D4EAF8] dark:border-[#213652] max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between pb-3 border-b border-[#E6F3FC] dark:border-[#213652]">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#5EC8FF]">
                  {selectedEntry.category} • {selectedEntry.partOfSpeech}
                </span>
                <div className="flex items-baseline gap-3 mt-2">
                  <h2 className="font-meetei text-3xl font-bold text-[#142333] dark:text-[#F0F8FF]">
                    {selectedEntry.wordMeitei}
                  </h2>
                  <span className="text-xl font-bold text-[#4D657C] dark:text-[#B3E1FF]">
                    {selectedEntry.wordRomanized}
                  </span>
                </div>
                <div className="font-mono text-xs text-[#768EA4] mt-1">{selectedEntry.ipa}</div>
              </div>
              <button
                onClick={() => setSelectedEntry(null)}
                className="p-2 rounded-xl hover:bg-[#EBF6FE] dark:hover:bg-[#172A44] text-[#4D657C]"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4 text-xs md:text-sm">
              <div>
                <h4 className="font-bold text-[#142333] dark:text-[#F0F8FF] mb-1">English Translation & Definition</h4>
                <p className="text-base font-semibold text-[#142333] dark:text-[#5EC8FF] mb-1">
                  {selectedEntry.wordEnglish}
                </p>
                <p className="text-[#4D657C] dark:text-[#8FB0CE]">{selectedEntry.definition}</p>
              </div>

              {selectedEntry.examples && selectedEntry.examples.length > 0 && (
                <div>
                  <h4 className="font-bold text-[#142333] dark:text-[#F0F8FF] mb-2">Example Usages</h4>
                  <div className="space-y-2">
                    {selectedEntry.examples.map((ex, idx) => (
                      <div key={idx} className="p-3 rounded-xl bg-white dark:bg-[#0F1B2E] border border-[#E1F1FC] dark:border-[#213652] space-y-1">
                        <div className="font-meetei text-sm font-medium text-[#142333] dark:text-[#F0F8FF]">
                          {ex.meiteiMayek}
                        </div>
                        <div className="italic text-[#4D657C] dark:text-[#8FB0CE]">
                          "{ex.romanized}"
                        </div>
                        <div className="text-[#768EA4]">{ex.english}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-[#F2FAFF] dark:bg-[#0F1B2E]">
                  <span className="text-[11px] text-[#768EA4] block">Dialect Variant</span>
                  <span className="font-semibold text-[#142333] dark:text-[#F0F8FF]">{selectedEntry.dialect}</span>
                </div>
                <div className="p-3 rounded-xl bg-[#F2FAFF] dark:bg-[#0F1B2E]">
                  <span className="text-[11px] text-[#768EA4] block">Verified By</span>
                  <span className="font-semibold text-[#142333] dark:text-[#F0F8FF]">{selectedEntry.verifiedBy}</span>
                </div>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                onClick={() => handlePlayAudio(selectedEntry)}
                className="flex-1 py-3 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] font-bold text-xs flex items-center justify-center gap-2"
              >
                <Volume2 size={16} />
                <span>Play Pronunciation</span>
              </button>
              <button
                onClick={() => {
                  onOpenTranslator(selectedEntry.wordRomanized);
                  setSelectedEntry(null);
                }}
                className="flex-1 py-3 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-[#142333] dark:text-[#F0F8FF] font-bold text-xs flex items-center justify-center gap-2 hover:bg-[#EBF6FE]"
              >
                <ExternalLink size={14} />
                <span>Translate in Context</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
