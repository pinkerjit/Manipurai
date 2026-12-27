/**
 * SAYOL AI – Pronunciation Coach (Phase 5)
 * Select verified dictionary word/sentence -> play reference preview -> record speech
 * -> honest word-level comparison. Never fabricates phoneme-level pronunciation scores.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Volume2, AlertCircle, CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';
import { p5Fetch, playPreviewTts } from './phase5Api';
import { VoiceEngineCaptureModal } from '../voice-engine/VoiceEngineCaptureModal';

interface PracticeItem {
  id: string;
  wordRomanized: string;
  wordMeitei: string;
  wordEnglish: string;
  ipa: string;
}

interface AttemptResult {
  id: number;
  targetText: string;
  recognizedText: string;
  missingWords: string[];
  extraWords: string[];
  wordDifferences: { expected: string; heard: string; status: string }[];
  speechClarityLabel: string;
  durationSeconds: number;
  wordsPerMinute: number;
  phonemeScoringSupported: boolean;
  confidenceSupported: boolean;
  feedbackSummary: string;
  createdAt: string;
}

interface PronunciationCoachTabProps {
  onNotify: (msg: string, isError?: boolean) => void;
}

export const PronunciationCoachTab: React.FC<PronunciationCoachTabProps> = ({ onNotify }) => {
  const [items, setItems] = useState<PracticeItem[]>([]);
  const [selected, setSelected] = useState<PracticeItem | null>(null);
  const [recording, setRecording] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [heardText, setHeardText] = useState('');
  const [allowConsent, setAllowConsent] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [attempts, setAttempts] = useState<AttemptResult[]>([]);
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null);
  const [contributeOpen, setContributeOpen] = useState(false);

  const recRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    fetch('/api/phase5/dictionary/suggest')
      .then(r => r.json())
      .then(j => {
        const list = j.entries || [];
        setItems(list);
        if (list[0]) setSelected(list[0]);
      })
      .catch(() => {});

    p5Fetch('/api/phase5/pronunciation/attempts')
      .then(r => r.json())
      .then(j => setAttempts(j.attempts || []))
      .catch(() => {});

    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, []);

  const startRec = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      recRef.current = rec;
      chunksRef.current = [];
      rec.ondataavailable = e => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        setCapturedBlob(blob);
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        setAudioUrl(URL.createObjectURL(blob));
        stream.getTracks().forEach(t => t.stop());
      };
      rec.start();
      setDurationSec(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => setDurationSec(d => Number((d + 0.1).toFixed(1))), 100);
    } catch {
      onNotify('Microphone permission denied. You can still type heard words for word-level comparison.', true);
    }
  };

  const stopRec = () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    recRef.current?.stop();
    setRecording(false);
  };

  const analyze = async () => {
    if (!selected) return;
    setAnalyzing(true);
    try {
      const res = await p5Fetch('/api/phase5/pronunciation/analyze', {
        method: 'POST',
        body: JSON.stringify({
          entryCode: selected.id,
          targetText: selected.wordRomanized,
          recognizedText: heardText,
          durationSeconds: Math.max(0.5, durationSec || 1.5),
          allowTrainingConsent: allowConsent,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Analysis failed.');
      setResult(data.attempt);
      setAttempts(prev => [data.attempt, ...prev].slice(0, 12));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Analysis failed.', true);
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">Pronunciation Coach</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Practice verified Manipuri words with reference playback and honest word-level pacing analysis.
        </p>
      </div>

      <div className="rounded-2xl bg-[#F0F9FF]/70 dark:bg-[#122238] border border-purple-200/60 dark:border-[#D9ECF8] dark:border-[#243E5F] px-4 py-3 text-xs text-purple-900 dark:text-[#CFEAFF] flex items-start gap-2">
        <AlertCircle size={15} className="shrink-0 mt-0.5 text-[#2B93E8] dark:text-[#7ED0FF]" />
        <span>
          <strong>Honest capability note:</strong> Precise phoneme-level pronunciation scoring is disabled because no forced-alignment model is currently connected. This coach provides recognized/missing words, speech pacing (WPM), and audio self-comparison against approved references.
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-4">
        {/* Phrase Selector */}
        <aside className="rounded-3xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-3.5 max-h-[520px] overflow-y-auto space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400 px-2 pb-1">Verified Words</div>
          {items.map(item => (
            <button
              key={item.id}
              onClick={() => {
                setSelected(item);
                setResult(null);
              }}
              className={`w-full text-left px-3 py-2.5 rounded-2xl transition-colors ${
                selected?.id === item.id
                  ? 'bg-sky-50 dark:bg-[#1B3554] border border-[#CBE6F8] dark:border-purple-600/50'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 border border-transparent'
              }`}
            >
              <div className="text-xs font-bold text-slate-900 dark:text-white">{item.wordRomanized}</div>
              <div className="text-[11px] text-blue-600 dark:text-[#7ED0FF] font-meetei">{item.wordMeitei}</div>
              <div className="text-[10px] text-slate-500">{item.wordEnglish}</div>
            </button>
          ))}
        </aside>

        {/* Practice Stage */}
        <section className="rounded-3xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-6 space-y-5">
          {selected && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-2xl font-bold text-slate-900 dark:text-white">{selected.wordRomanized}</div>
                  <div className="text-xl font-meetei text-blue-600 dark:text-[#7ED0FF] mt-1">{selected.wordMeitei}</div>
                  <div className="text-xs text-slate-500 mt-1">
                    {selected.wordEnglish} · <span className="font-mono">{selected.ipa}</span>
                  </div>
                </div>
                <button
                  onClick={() =>
                    playPreviewTts(selected.wordRomanized, 'calm', 0.9).catch(err =>
                      onNotify(err instanceof Error ? err.message : 'Preview unavailable.', true)
                    )
                  }
                  className="px-4 py-2 rounded-full bg-sky-50 dark:bg-[#1B3554] text-blue-700 dark:text-[#A7DFFF] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Volume2 size={14} /> Reference preview
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={recording ? stopRec : startRec}
                  className={`px-5 py-2.5 rounded-full text-xs font-semibold text-white inline-flex items-center gap-2 ${
                    recording ? 'bg-red-500' : 'bg-gradient-to-r from-sky-500 to-[#32A0F2]'
                  }`}
                >
                  {recording ? <Square size={14} fill="white" /> : <Mic size={14} />}
                  {recording ? `Stop (${durationSec.toFixed(1)}s)` : 'Record your pronunciation'}
                </button>
                {audioUrl && <audio src={audioUrl} controls className="h-8" />}
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Heard / transcribed text for word comparison (optional when STT worker isn’t connected)
                  <input
                    value={heardText}
                    onChange={e => setHeardText(e.target.value)}
                    placeholder={`e.g. ${selected.wordRomanized}`}
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                </label>

                <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                  <input
                    type="checkbox"
                    checked={allowConsent}
                    onChange={e => setAllowConsent(e.target.checked)}
                    className="rounded border-slate-300 text-[#2B93E8]"
                  />
                  Optional: Allow this practice attempt to be reviewed for model training.
                </label>
              </div>

              <button
                onClick={analyze}
                disabled={analyzing}
                className="px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-[#32A0F2] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {analyzing && <Loader2 size={14} className="animate-spin" />}
                Analyze Pronunciation
              </button>

              {result && (
                <div className="rounded-2xl bg-sky-50/70 dark:bg-slate-900/70 border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                      <CheckCircle2 size={14} className="text-blue-600 dark:text-[#5EC8FF]" />
                      Clarity status: {result.speechClarityLabel.replace('_', ' ')}
                    </span>
                    <span className="text-slate-500">{result.wordsPerMinute} WPM · {result.durationSeconds}s</span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{result.feedbackSummary}</p>
                  {result.missingWords.length > 0 && (
                    <div className="text-amber-700 dark:text-amber-300">Missing words: {result.missingWords.join(', ')}</div>
                  )}
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setContributeOpen(true)}
                      className="px-3.5 py-2 rounded-xl bg-[#D8EAD7] hover:bg-[#CDE4CB] text-[#1F2A1F] text-[11px] font-semibold inline-flex items-center gap-1.5"
                    >
                      <ShieldCheck size={13} /> Contribute attempt to AI training dataset (optional)
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {attempts.length > 0 && (
        <div className="rounded-3xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Recent practice attempts</h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {attempts.slice(0, 5).map(a => (
              <div key={a.id} className="py-2 flex items-center justify-between gap-3">
                <div>
                  <span className="font-bold text-slate-900 dark:text-white">{a.targetText}</span>
                  <span className="text-slate-500 ml-2">{a.recognizedText || '(no transcript)'}</span>
                </div>
                <span className="text-slate-400 capitalize">{a.speechClarityLabel.replace('_', ' ')}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <VoiceEngineCaptureModal
        open={contributeOpen}
        onClose={() => setContributeOpen(false)}
        sourceModule="PRONUNCIATION_COACH"
        title={selected ? `Contribute practice attempt for "${selected.wordRomanized}"` : undefined}
        initialTranscript={heardText || selected?.wordRomanized || ''}
        initialMeiteiMayek={selected?.wordMeitei || ''}
        initialEnglish={selected?.wordEnglish || ''}
        dictionaryEntryCode={selected?.id}
        pronunciationAttemptId={result?.id}
        isAttemptSuccessful={result ? result.missingWords.length === 0 : undefined}
        existingBlob={capturedBlob}
        existingDurationSec={durationSec}
        onNotify={onNotify}
      />
    </div>
  );
};
