/**
 * SAYOL AI – My Vocabulary Collections & Practice (Phase 5)
 */

import React, { useEffect, useState } from 'react';
import { FolderPlus, Volume2, Trash2, BookMarked, Sparkles, Mic } from 'lucide-react';
import { p5Fetch, playPreviewTts } from './phase5Api';
import { VoiceEngineCaptureModal } from '../voice-engine/VoiceEngineCaptureModal';

interface VocabItem {
  id: number;
  collectionId: number;
  entryCode: string;
  wordEnglish: string;
  wordRomanized: string;
  wordMeitei: string;
  ipa: string;
  dialect: string;
  personalNote: string;
  masteryScore: number;
  practiceCount: number;
}

interface VocabCollection {
  id: number;
  name: string;
  description: string;
  items: VocabItem[];
}

interface VocabularyTabProps {
  onNotify: (msg: string, isError?: boolean) => void;
}

export const VocabularyTab: React.FC<VocabularyTabProps> = ({ onNotify }) => {
  const [collections, setCollections] = useState<VocabCollection[]>([]);
  const [allItems, setAllItems] = useState<VocabItem[]>([]);
  const [newColName, setNewColName] = useState('');
  const [quizIndex, setQuizIndex] = useState<number | null>(null);
  const [revealQuiz, setRevealQuiz] = useState(false);
  const [recordItem, setRecordItem] = useState<VocabItem | null>(null);

  const loadVocab = async () => {
    try {
      const res = await p5Fetch('/api/phase5/vocabulary/collections');
      const data = await res.json();
      if (res.ok) {
        setCollections(data.collections || []);
        setAllItems(data.allItems || []);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadVocab();
  }, []);

  const createCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newColName.trim()) return;
    try {
      const res = await p5Fetch('/api/phase5/vocabulary/collections', {
        method: 'POST',
        body: JSON.stringify({ name: newColName.trim() }),
      });
      if (res.ok) {
        setNewColName('');
        loadVocab();
        onNotify('Created vocabulary collection.');
      }
    } catch {
      onNotify('Could not create collection.', true);
    }
  };

  const practiceMastery = async (item: VocabItem, delta: number) => {
    await p5Fetch(`/api/phase5/vocabulary/items/${item.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ masteryDelta: delta }),
    });
    loadVocab();
  };

  const removeItem = async (id: number) => {
    await p5Fetch(`/api/phase5/vocabulary/items/${id}`, { method: 'DELETE' });
    loadVocab();
    onNotify('Removed word from vocabulary.');
  };

  const activeQuizItem = quizIndex !== null ? allItems[quizIndex] : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">My Vocabulary</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Organize saved Manipuri words, add personal notes, and quiz yourself.
          </p>
        </div>
        {allItems.length > 0 && (
          <button
            onClick={() => {
              setQuizIndex(0);
              setRevealQuiz(false);
            }}
            className="px-4 py-2 rounded-full bg-gradient-to-r from-sky-500 to-[#32A0F2] text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Sparkles size={14} /> Practice Saved Words
          </button>
        )}
      </div>

      {/* Create Collection */}
      <form onSubmit={createCollection} className="flex gap-2">
        <input
          value={newColName}
          onChange={e => setNewColName(e.target.value)}
          placeholder="New collection name (e.g. Travel Phrases)..."
          className="flex-1 rounded-xl border border-[#CBE6F8] dark:border-[#D9ECF8] dark:border-[#243E5F] bg-white dark:bg-[#142238] px-4 py-2 text-xs text-slate-900 dark:text-white"
        />
        <button
          type="submit"
          className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-[#32A0F2] text-white text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <FolderPlus size={14} /> Create
        </button>
      </form>

      {/* Instant Flashcard Practice Stage */}
      {activeQuizItem && (
        <div className="rounded-3xl bg-gradient-to-br from-sky-50 via-white to-purple-50 dark:from-[#261642] dark:to-[#130D22] border border-[#CBE6F8] dark:border-purple-700/50 p-8 text-center space-y-4">
          <div className="text-[11px] font-bold uppercase tracking-wide text-[#2B93E8] dark:text-[#7ED0FF]">
            Practice Card {(quizIndex ?? 0) + 1} of {allItems.length}
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white">
            {revealQuiz ? activeQuizItem.wordEnglish : activeQuizItem.wordRomanized}
          </div>
          {!revealQuiz && <div className="text-xl font-meetei text-blue-600 dark:text-[#7ED0FF]">{activeQuizItem.wordMeitei}</div>}
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            {!revealQuiz ? (
              <button onClick={() => setRevealQuiz(true)} className="px-5 py-2 rounded-full bg-blue-600 text-white text-xs font-semibold">
                Reveal meaning
              </button>
            ) : (
              <>
                <button
                  onClick={async () => {
                    await practiceMastery(activeQuizItem, 20);
                    setRevealQuiz(false);
                    setQuizIndex((quizIndex ?? 0) + 1 < allItems.length ? (quizIndex ?? 0) + 1 : null);
                  }}
                  className="px-4 py-2 rounded-full bg-blue-600 text-white text-xs font-semibold"
                >
                  Got it (+20%)
                </button>
                <button
                  onClick={() => {
                    setRevealQuiz(false);
                    setQuizIndex((quizIndex ?? 0) + 1 < allItems.length ? (quizIndex ?? 0) + 1 : null);
                  }}
                  className="px-4 py-2 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-white text-xs font-semibold"
                >
                  Practice again
                </button>
              </>
            )}
            <button onClick={() => setQuizIndex(null)} className="px-4 py-2 rounded-full text-xs text-slate-500">
              Exit
            </button>
          </div>
        </div>
      )}

      {collections.length === 0 && allItems.length === 0 ? (
        <div className="rounded-3xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-10 text-center space-y-2">
          <BookMarked size={28} className="mx-auto text-sky-400" />
          <p className="text-sm font-semibold text-slate-800 dark:text-white">No saved vocabulary yet</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Bookmark any verified word from the Dictionary tab to build your personal study deck.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {collections.map(col => (
            <div key={col.id} className="rounded-3xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">{col.name}</h2>
                <span className="text-xs text-slate-400">{col.items.length} words</span>
              </div>
              {col.items.length === 0 ? (
                <p className="text-xs text-slate-400">Empty collection. Save words from Dictionary to fill it.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {col.items.map(item => (
                    <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                          <span>{item.wordRomanized}</span>
                          <span className="font-meetei text-blue-600 dark:text-[#7ED0FF] font-normal">{item.wordMeitei}</span>
                        </div>
                        <div className="text-xs text-slate-500">
                          {item.wordEnglish} · Mastery {item.masteryScore}%
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setRecordItem(item)}
                          title="Record pronunciation (Private / Public Dictionary / AI Training)"
                          className="p-2 rounded-xl hover:bg-[#D8EAD7]/60 text-[#3BB273] dark:text-[#A6CFA3]"
                        >
                          <Mic size={14} />
                        </button>
                        <button
                          onClick={() => playPreviewTts(item.wordRomanized).catch(() => {})}
                          className="p-2 rounded-xl hover:bg-sky-50 dark:hover:bg-[#1A314F] text-blue-600 dark:text-[#7ED0FF]"
                        >
                          <Volume2 size={14} />
                        </button>
                        <button
                          onClick={() => removeItem(item.id)}
                          className="p-2 rounded-xl hover:bg-red-50 text-slate-400 hover:text-red-500"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <VoiceEngineCaptureModal
        open={Boolean(recordItem)}
        onClose={() => setRecordItem(null)}
        sourceModule="MY_VOCABULARY"
        title={recordItem ? `Record "${recordItem.wordRomanized}" (Private by default)` : undefined}
        initialTranscript={recordItem?.wordRomanized || ''}
        initialMeiteiMayek={recordItem?.wordMeitei || ''}
        initialEnglish={recordItem?.wordEnglish || ''}
        initialDialect={recordItem?.dialect || 'Imphal Central Standard'}
        dictionaryEntryCode={recordItem?.entryCode}
        vocabularyItemId={recordItem?.id}
        onNotify={onNotify}
      />
    </div>
  );
};
