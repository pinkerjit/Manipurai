/**
 * SAYOL AI – Approved Manipuri Dictionary Browser (Phase 5)
 * Shows only public approved entries with autocomplete, IPA, pronunciation preview,
 * alternative spellings, dialect info, save-to-vocabulary, and feedback reporting.
 */

import React, { useEffect, useState } from 'react';
import { Search, Volume2, Bookmark, Flag, CheckCircle2, Mic } from 'lucide-react';
import { p5Fetch, playPreviewTts, type FeedbackTarget } from './phase5Api';
import { VoiceEngineCaptureModal } from '../voice-engine/VoiceEngineCaptureModal';

interface DictEntryCard {
  id: string;
  wordEnglish: string;
  wordRomanized: string;
  wordMeitei: string;
  ipa: string;
  meaning: string;
  partOfSpeech: string;
  dialect: string;
  alternativeSpellings: string[];
  examples: { english: string; romanized: string; meiteiMayek: string }[];
  verifiedStatus: string;
}

interface DictionaryTabProps {
  onOpenFeedback: (target: FeedbackTarget) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export const DictionaryTab: React.FC<DictionaryTabProps> = ({ onOpenFeedback, onNotify }) => {
  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState<DictEntryCard[]>([]);
  const [version, setVersion] = useState('');
  const [loading, setLoading] = useState(true);
  const [openVariantsFor, setOpenVariantsFor] = useState<string | null>(null);
  const [pronVariants, setPronVariants] = useState<Record<string, any[]>>({});
  const [communityAudio, setCommunityAudio] = useState<Record<string, any[]>>({});
  const [missingAudioCodes, setMissingAudioCodes] = useState<Set<string>>(new Set());
  const [captureEntry, setCaptureEntry] = useState<DictEntryCard | null>(null);

  useEffect(() => {
    fetch('/api/voice-engine/missing-audio')
      .then(r => r.json())
      .then(j => {
        if (Array.isArray(j.missingEntryCodes)) {
          setMissingAudioCodes(new Set(j.missingEntryCodes));
        }
      })
      .catch(() => {});
  }, []);

  const toggleDialectVariants = async (entry: DictEntryCard) => {
    if (openVariantsFor === entry.id) {
      setOpenVariantsFor(null);
      return;
    }
    setOpenVariantsFor(entry.id);
    try {
      const [vRes, aRes] = await Promise.all([
        !pronVariants[entry.id]
          ? fetch(`/api/pronunciation/records?q=${encodeURIComponent(entry.wordRomanized)}`)
          : Promise.resolve(null),
        fetch(`/api/voice-engine/dictionary-audio/${encodeURIComponent(entry.id)}`),
      ]);
      if (vRes && vRes.ok) {
        const json = await vRes.json();
        setPronVariants(prev => ({ ...prev, [entry.id]: json.records || [] }));
      }
      if (aRes && aRes.ok) {
        const aJson = await aRes.json();
        setCommunityAudio(prev => ({ ...prev, [entry.id]: aJson.recordings || [] }));
      }
    } catch {
      // Ignore network transient
    }
  };

  useEffect(() => {
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/phase5/dictionary/suggest?q=${encodeURIComponent(query.trim())}`);
        const json = await res.json();
        if (res.ok) {
          setEntries(json.entries || []);
          setVersion(json.dictionaryVersion || '');
        }
      } catch {
        // ignore
      } finally {
        setLoading(false);
      }
    }, 180);
    return () => clearTimeout(t);
  }, [query]);

  const handleSaveVocab = async (e: DictEntryCard) => {
    try {
      const res = await p5Fetch('/api/phase5/vocabulary/items', {
        method: 'POST',
        body: JSON.stringify({
          entryCode: e.id,
          wordEnglish: e.wordEnglish,
          wordRomanized: e.wordRomanized,
          wordMeitei: e.wordMeitei,
          ipa: e.ipa,
          dialect: e.dialect,
        }),
      });
      if (res.ok) onNotify(`Saved "${e.wordRomanized}" to My Vocabulary.`);
    } catch {
      onNotify('Failed to save word.', true);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">Verified Manipuri Dictionary</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Approved public entries only ({version || 'Latest'}). Supports English, Romanized & Meitei Mayek.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 rounded-full bg-white dark:bg-[#142238] border border-[#CBE6F8] dark:border-[#D9ECF8] dark:border-[#243E5F] px-4 py-2.5 shadow-xs">
        <Search size={16} className="text-slate-400 shrink-0" />
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search word, phrase, Romanized ('khurumjari'), or Meitei Mayek ('ꯈꯨꯔꯨꯝꯖꯔꯤ')..."
          className="flex-1 bg-transparent text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-hidden"
        />
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="h-44 rounded-3xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="rounded-3xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-10 text-center text-sm text-slate-500">
          No approved dictionary entries matched “{query}”.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {entries.map(entry => (
            <article
              key={entry.id}
              className="rounded-3xl bg-white dark:bg-[#142238] border border-white dark:border-[#213652] dark:border-[#D9ECF8] dark:border-[#213652] p-5 shadow-xs flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                      <span>{entry.wordRomanized}</span>
                      <span className="font-meetei text-blue-600 dark:text-[#7ED0FF] font-normal">{entry.wordMeitei}</span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 mt-0.5">
                      <span className="font-mono">{entry.ipa}</span>
                      <span>·</span>
                      <span className="capitalize">{entry.partOfSpeech}</span>
                      <span>·</span>
                      <span>{entry.dialect}</span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-600 dark:text-sky-300">
                      <CheckCircle2 size={12} /> Verified
                    </span>
                    {missingAudioCodes.has(entry.id) && (
                      <span className="px-2 py-0.5 rounded-lg bg-[#F4B740]/20 text-[#8a600e] dark:text-[#f8cf76] text-[10px] font-semibold">
                        Needs audio
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">{entry.wordEnglish}</div>
                <p className="text-xs text-slate-600 dark:text-slate-300">{entry.meaning}</p>

                {entry.alternativeSpellings.length > 0 && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Alt spellings: {entry.alternativeSpellings.join(', ')}
                  </div>
                )}

                {entry.examples.length > 0 && (
                  <div className="rounded-2xl bg-sky-50/70 dark:bg-[#122238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-3 text-xs space-y-0.5">
                    <div className="font-meetei text-slate-800 dark:text-[#CFEAFF]">{entry.examples[0].meiteiMayek}</div>
                    <div className="italic text-slate-700 dark:text-slate-200">{entry.examples[0].romanized}</div>
                    <div className="text-slate-500 dark:text-slate-400">{entry.examples[0].english}</div>
                  </div>
                )}

                {openVariantsFor === entry.id && (
                  <div className="rounded-2xl bg-[#F4FAFF] dark:bg-[#0E1A2D] border border-[#CBE6F8] dark:border-[#243E5F] p-3 text-[11px] space-y-1.5">
                    <div className="font-semibold text-[#1A73C7] dark:text-[#7ED0FF]">
                      Approved Dialect Pronunciation Variants
                    </div>
                    {(pronVariants[entry.id] || []).length === 0 ? (
                      <div className="text-[#5E7B96]">
                        {entry.dialect}: <span className="font-mono">{entry.ipa}</span> (Regional dialect variations are preserved).
                      </div>
                    ) : (
                      (pronVariants[entry.id] || []).map((v: any) => (
                        <div key={v.id} className="flex items-center justify-between gap-2 text-[#142333] dark:text-[#CFEAFF]">
                          <span>{v.dialect}{v.speakerCode ? ` · ${v.speakerCode}` : ''}</span>
                          <span className="font-mono">{v.approvedPronunciation || v.ipa}</span>
                        </div>
                      ))
                    )}
                    {(communityAudio[entry.id] || []).length > 0 && (
                      <div className="pt-2 border-t border-[#CBE6F8]/60 dark:border-[#243E5F] space-y-1.5">
                        <div className="font-semibold text-[#227e4c] dark:text-[#A6CFA3]">
                          Approved Community Pronunciations ({communityAudio[entry.id].length})
                        </div>
                        {communityAudio[entry.id].map((rec: any) => (
                          <div key={rec.id} className="space-y-1">
                            <div className="text-[10px] text-[#556455] dark:text-[#BCC8BC]">
                              {rec.dialect} · {rec.speakerAnonymousId} · {Number(rec.durationSec || 0).toFixed(1)}s
                            </div>
                            <audio controls src={rec.playbackUrl} className="w-full h-7" />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] text-slate-400">{entry.id}</span>
                  <button
                    type="button"
                    onClick={() => toggleDialectVariants(entry)}
                    className="text-[11px] font-semibold text-[#1A73C7] dark:text-[#7ED0FF] hover:underline"
                  >
                    {openVariantsFor === entry.id ? 'Hide dialects' : 'Dialect variants'}
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCaptureEntry(entry)}
                    className="p-2 rounded-xl hover:bg-[#D8EAD7]/60 dark:hover:bg-[#1D261D] text-[#3BB273] dark:text-[#A6CFA3]"
                    title="Record / Add dialect pronunciation"
                  >
                    <Mic size={15} />
                  </button>
                  <button
                    onClick={() =>
                      playPreviewTts(entry.wordRomanized).catch(err =>
                        onNotify(err instanceof Error ? err.message : 'Playback unavailable.', true)
                      )
                    }
                    className="p-2 rounded-xl hover:bg-sky-50 dark:hover:bg-[#1A314F] text-blue-600 dark:text-[#7ED0FF]"
                    title="Play pronunciation preview"
                  >
                    <Volume2 size={15} />
                  </button>
                  <button
                    onClick={() => handleSaveVocab(entry)}
                    className="p-2 rounded-xl hover:bg-[#F0F9FF] dark:hover:bg-[#1A314F] text-[#2B93E8] dark:text-[#7ED0FF]"
                    title="Save to My Vocabulary"
                  >
                    <Bookmark size={15} />
                  </button>
                  <button
                    onClick={() =>
                      onOpenFeedback({
                        sourceModule: 'dictionary',
                        entityId: entry.id,
                        originalText: `${entry.wordRomanized} (${entry.wordMeitei}) — ${entry.meaning}`,
                        dialect: entry.dialect,
                      })
                    }
                    className="p-2 rounded-xl hover:bg-red-50 dark:hover:bg-red-900/20 text-slate-400 hover:text-red-500"
                    title="Report feedback"
                  >
                    <Flag size={15} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <VoiceEngineCaptureModal
        open={Boolean(captureEntry)}
        onClose={() => setCaptureEntry(null)}
        sourceModule="DICTIONARY_VOICE"
        title={captureEntry ? `Record pronunciation for "${captureEntry.wordRomanized}"` : undefined}
        initialTranscript={captureEntry?.wordRomanized || ''}
        initialMeiteiMayek={captureEntry?.wordMeitei || ''}
        initialEnglish={captureEntry?.wordEnglish || ''}
        initialDialect={captureEntry?.dialect || 'Imphal Central Standard'}
        dictionaryEntryCode={captureEntry?.id}
        onNotify={onNotify}
      />
    </div>
  );
};
