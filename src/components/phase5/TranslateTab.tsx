/**
 * SAYOL AI – Translation Studio (Phase 5)
 * Full 6-direction Manipuri translation & script conversion preserving dialects
 * and spelling variants, with word-by-word verified token breakdown and feedback.
 */

import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Copy,
  Bookmark,
  Volume2,
  Flag,
  CheckCircle2,
  Loader2,
  History,
  Trash2,
} from 'lucide-react';
import { p5Fetch, playPreviewTts, type FeedbackTarget } from './phase5Api';

interface TranslationItem {
  id: number;
  sourceText: string;
  targetText: string;
  sourceLang: string;
  targetLang: string;
  dialect: string;
  preservedVariants?: string[];
  alternatives?: string[];
  wordByWord?: { source: string; romanized: string; meiteiMayek: string; english: string; entryCode?: string; verified: boolean }[];
  grammarNotes?: string;
  sourceClassification?: string;
  dictionaryRefCodes?: string[];
  createdAt: string;
}

interface TranslateTabProps {
  onOpenFeedback: (target: FeedbackTarget) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const LANG_OPTIONS = [
  { id: 'auto', label: 'Auto detect' },
  { id: 'english', label: 'English' },
  { id: 'romanized', label: 'Romanized Manipuri' },
  { id: 'meitei_mayek', label: 'Meitei Mayek' },
];

export const TranslateTab: React.FC<TranslateTabProps> = ({ onOpenFeedback, onNotify }) => {
  const [sourceLang, setSourceLang] = useState('auto');
  const [targetLang, setTargetLang] = useState('meitei_mayek');
  const [dialect, setDialect] = useState('Imphal Central Standard');
  const [sourceText, setSourceText] = useState('');
  const [result, setResult] = useState<TranslationItem | null>(null);
  const [detected, setDetected] = useState('');
  const [loading, setLoading] = useState(false);
  const [subView, setSubView] = useState<'history' | 'saved'>('history');
  const [history, setHistory] = useState<TranslationItem[]>([]);
  const [saved, setSaved] = useState<{ id: number; sourceText: string; targetText: string; sourceLang: string; targetLang: string }[]>([]);

  const loadLists = async () => {
    try {
      const [hRes, sRes] = await Promise.all([
        p5Fetch('/api/phase5/translations/history'),
        p5Fetch('/api/phase5/translations/saved'),
      ]);
      const h = await hRes.json();
      const s = await sRes.json();
      if (hRes.ok) setHistory(h.items || []);
      if (sRes.ok) setSaved(s.items || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadLists();
  }, []);

  const handleTranslate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!sourceText.trim()) return;
    setLoading(true);
    try {
      const res = await p5Fetch('/api/phase5/translate', {
        method: 'POST',
        body: JSON.stringify({ sourceText, sourceLang, targetLang, dialect }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Translation failed.');
      setResult(data.translation);
      setDetected(data.detectedSourceLang || '');
      loadLists();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Translation failed.', true);
    } finally {
      setLoading(false);
    }
  };

  const handleSwap = () => {
    if (sourceLang === 'auto') {
      setSourceLang(targetLang);
      setTargetLang(detected && detected !== 'mixed' ? detected : 'english');
    } else {
      setSourceLang(targetLang);
      setTargetLang(sourceLang);
    }
    if (result?.targetText) {
      setSourceText(result.targetText);
    }
  };

  const handleSaveTranslation = async () => {
    if (!result) return;
    try {
      const res = await p5Fetch('/api/phase5/translations/save', {
        method: 'POST',
        body: JSON.stringify({
          translationHistoryId: result.id,
          sourceText: result.sourceText,
          targetText: result.targetText,
          sourceLang: result.sourceLang,
          targetLang: result.targetLang,
          dialect: result.dialect,
        }),
      });
      if (res.ok) {
        onNotify('Saved translation to your collection.');
        loadLists();
      }
    } catch {
      onNotify('Could not save translation.', true);
    }
  };

  const handleDeleteSaved = async (id: number) => {
    await p5Fetch(`/api/phase5/translations/saved/${id}`, { method: 'DELETE' });
    loadLists();
    onNotify('Removed saved translation.');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">Translation Studio</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            6-direction English, Romanized Manipuri & Meitei Mayek translation preserving dialect variants.
          </p>
        </div>
        <select
          value={dialect}
          onChange={e => setDialect(e.target.value)}
          className="rounded-xl border border-[#CBE6F8] dark:border-[#D9ECF8] dark:border-[#243E5F] bg-white dark:bg-[#142238] px-3 py-2 text-xs text-slate-800 dark:text-white"
        >
          <option>Imphal Central Standard</option>
          <option>Thoubal Variety</option>
          <option>Bishnupur Variety</option>
          <option>Kakching Variety</option>
        </select>
      </div>

      {/* Controls Bar */}
      <div className="rounded-3xl bg-white dark:bg-[#142238] border border-white dark:border-[#213652] dark:border-[#D9ECF8] dark:border-[#213652] p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <select
            value={sourceLang}
            onChange={e => setSourceLang(e.target.value)}
            className="flex-1 min-w-[140px] rounded-xl bg-sky-50/70 dark:bg-slate-900 border border-[#D9ECF8] dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
          >
            {LANG_OPTIONS.map(l => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>

          <button
            onClick={handleSwap}
            aria-label="Swap languages"
            className="p-2.5 rounded-full bg-sky-100 dark:bg-[#1B3554] text-blue-600 dark:text-[#7ED0FF] hover:bg-sky-200 transition-colors"
          >
            <ArrowLeftRight size={15} />
          </button>

          <select
            value={targetLang}
            onChange={e => setTargetLang(e.target.value)}
            className="flex-1 min-w-[140px] rounded-xl bg-[#F0F9FF]/70 dark:bg-slate-900 border border-purple-100 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
          >
            {LANG_OPTIONS.filter(l => l.id !== 'auto').map(l => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </div>

        <form onSubmit={handleTranslate} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="flex flex-col">
            <textarea
              rows={5}
              value={sourceText}
              onChange={e => setSourceText(e.target.value)}
              placeholder="Enter text (e.g. Khurumjari, Thank you, or ꯈꯨꯔꯨꯝꯖꯔꯤ)..."
              className="w-full flex-1 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-900/50 p-4 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 resize-none focus:outline-hidden focus:ring-2 focus:ring-sky-400/50"
            />
            <div className="mt-2.5 flex items-center justify-between">
              <span className="text-[11px] text-slate-400">
                {detected ? `Detected: ${detected}` : 'Auto-detection ready'}
              </span>
              <button
                type="submit"
                disabled={loading || !sourceText.trim()}
                className="px-5 py-2 rounded-full bg-gradient-to-r from-sky-500 to-[#32A0F2] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-95 disabled:opacity-50"
              >
                {loading && <Loader2 size={13} className="animate-spin" />}
                Translate
              </button>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-[#D9ECF8] dark:border-purple-800/30 bg-gradient-to-br from-sky-50/60 via-white to-purple-50/40 dark:from-[#1F1534] dark:to-[#130E21] p-4 min-h-[168px]">
            {result ? (
              <>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2 text-[10px]">
                    <span className="font-semibold text-blue-600 dark:text-[#7ED0FF] inline-flex items-center gap-1">
                      <CheckCircle2 size={11} />
                      {result.sourceClassification === 'verified_dictionary'
                        ? 'Verified dictionary match'
                        : result.sourceClassification === 'partially_supported'
                        ? 'Partially verified'
                        : 'AI-generated suggestion'}
                    </span>
                    <span className="text-slate-400">{result.dialect}</span>
                  </div>
                  <div
                    className={`text-lg font-bold text-slate-900 dark:text-white leading-relaxed ${
                      result.targetLang === 'meitei_mayek' ? 'font-meetei text-xl' : ''
                    }`}
                  >
                    {result.targetText}
                  </div>
                  {result.alternatives && result.alternatives.length > 0 && (
                    <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                      Alternatives: {result.alternatives.join(', ')}
                    </div>
                  )}
                </div>

                <div className="mt-4 pt-2 border-t border-[#D9ECF8]/70 dark:border-[#D9ECF8] dark:border-[#213652] flex items-center gap-1 text-slate-500">
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(result.targetText);
                      onNotify('Copied translation.');
                    }}
                    className="p-1.5 rounded-lg hover:bg-white/80 dark:hover:bg-slate-800"
                    title="Copy"
                  >
                    <Copy size={14} />
                  </button>
                  <button
                    onClick={() =>
                      playPreviewTts(result.targetText).catch(err =>
                        onNotify(err instanceof Error ? err.message : 'Preview unavailable.', true)
                      )
                    }
                    className="p-1.5 rounded-lg hover:bg-white/80 dark:hover:bg-slate-800"
                    title="Play audio preview"
                  >
                    <Volume2 size={14} />
                  </button>
                  <button
                    onClick={handleSaveTranslation}
                    className="p-1.5 rounded-lg hover:bg-white/80 dark:hover:bg-slate-800"
                    title="Save translation"
                  >
                    <Bookmark size={14} />
                  </button>
                  <button
                    onClick={() =>
                      onOpenFeedback({
                        sourceModule: 'translation',
                        entityId: `trans_${result.id}`,
                        originalText: `${result.sourceText} -> ${result.targetText}`,
                        dialect: result.dialect,
                      })
                    }
                    className="p-1.5 rounded-lg hover:bg-white/80 dark:hover:bg-slate-800 hover:text-red-500"
                    title="Report incorrect translation"
                  >
                    <Flag size={14} />
                  </button>
                </div>
              </>
            ) : (
              <div className="text-xs text-slate-400 my-auto text-center py-6">
                Translated output, verified dictionary references, and grammar notes appear here.
              </div>
            )}
          </div>
        </form>

        {/* Word-by-word & Grammar Breakdown */}
        {result && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">Word-by-word breakdown</h3>
              <div className="flex flex-wrap gap-2">
                {(result.wordByWord || []).map((tok, i) => (
                  <div
                    key={i}
                    className={`rounded-xl border px-3 py-1.5 text-[11px] ${
                      tok.verified
                        ? 'bg-sky-50/70 dark:bg-sky-950/30 border-[#CBE6F8] dark:border-sky-800/40'
                        : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <div className="font-bold text-slate-900 dark:text-white">{tok.romanized}</div>
                    <div className="font-meetei text-blue-600 dark:text-[#7ED0FF]">{tok.meiteiMayek}</div>
                    <div className="text-[10px] text-slate-500">
                      {tok.english || 'Unverified token'} {tok.verified && tok.entryCode ? `· ${tok.entryCode}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <h3 className="font-bold text-slate-700 dark:text-slate-200">Grammar & Dialect Notes</h3>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{result.grammarNotes}</p>
              {result.preservedVariants && result.preservedVariants.length > 0 && (
                <div className="rounded-xl bg-[#F0F9FF]/70 dark:bg-[#122238] border border-purple-100 dark:border-[#D9ECF8] dark:border-[#213652] p-2.5 text-[11px] text-purple-800 dark:text-[#A7DFFF]">
                  Preserved variants: {result.preservedVariants.join(' · ')}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* History & Saved Translations */}
      <div className="rounded-3xl bg-white dark:bg-[#142238] border border-white dark:border-[#213652] dark:border-[#D9ECF8] dark:border-[#213652] p-5 shadow-xs">
        <div className="flex items-center gap-4 border-b border-slate-100 dark:border-slate-800 pb-3 mb-3">
          <button
            onClick={() => setSubView('history')}
            className={`text-xs font-bold inline-flex items-center gap-1.5 ${
              subView === 'history' ? 'text-blue-600 dark:text-[#7ED0FF]' : 'text-slate-400'
            }`}
          >
            <History size={14} /> History ({history.length})
          </button>
          <button
            onClick={() => setSubView('saved')}
            className={`text-xs font-bold inline-flex items-center gap-1.5 ${
              subView === 'saved' ? 'text-blue-600 dark:text-[#7ED0FF]' : 'text-slate-400'
            }`}
          >
            <Bookmark size={14} /> Saved ({saved.length})
          </button>
        </div>

        {subView === 'history' ? (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
            {history.length === 0 ? (
              <p className="text-xs text-slate-400 py-4">No translation history yet.</p>
            ) : (
              history.map(item => (
                <div key={item.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white truncate">{item.sourceText}</div>
                    <div className="text-blue-600 dark:text-[#7ED0FF] truncate">{item.targetText}</div>
                  </div>
                  <span className="text-[10px] text-slate-400 uppercase shrink-0">
                    {item.sourceLang} → {item.targetLang}
                  </span>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
            {saved.length === 0 ? (
              <p className="text-xs text-slate-400 py-4">No saved translations yet.</p>
            ) : (
              saved.map(item => (
                <div key={item.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white truncate">{item.sourceText}</div>
                    <div className="text-blue-600 dark:text-[#7ED0FF] truncate">{item.targetText}</div>
                  </div>
                  <button onClick={() => handleDeleteSaved(item.id)} className="text-slate-400 hover:text-red-500 p-1">
                    <Trash2 size={13} />
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};
