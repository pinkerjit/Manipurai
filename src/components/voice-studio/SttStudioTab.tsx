/**
 * STT Studio – Speech-to-Text Workspace
 * Live microphone waveform capture via Web Audio AnalyserNode, timer, pause/resume,
 * playback, delete/re-record, file upload validation, noise warning, optional dictionary
 * hints (never forcing unfamiliar words), script conversion, and separate optional translation.
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  Mic,
  Square,
  Pause,
  Play,
  Upload,
  Trash2,
  Copy,
  Download,
  ArrowRightLeft,
  Languages,
  AlertTriangle,
  Check,
} from 'lucide-react';
import { romanToMeiteiMayek, meiteiMayekToRoman, detectScript } from '../../utils/linguistics';
import type { SttAdapterView } from './StudioTypes';

interface SttStudioTabProps {
  adapters: SttAdapterView[];
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const SttStudioTab: React.FC<SttStudioTabProps> = ({ adapters, onToast }) => {
  const [selectedAdapterId, setSelectedAdapterId] = useState(
    adapters.find(a => a.status === 'ready')?.id || 'sayol_browser_qa_adapter'
  );
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioMeta, setAudioMeta] = useState<{ mimeType: string; sizeBytes: number; durationSec: number } | null>(null);
  const [noiseWarning, setNoiseWarning] = useState(false);
  const [useDictHints, setUseDictHints] = useState(true);
  const [transcript, setTranscript] = useState('');
  const [translationOut, setTranslationOut] = useState('');
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [hintsLoaded, setHintsLoaded] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [history, setHistory] = useState<{ id: string; text: string; dur: number; time: string }[]>([]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach(t => t.stop());
      audioCtxRef.current?.close().catch(() => {});
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const drawWaveform = () => {
    const canvas = canvasRef.current;
    const analyser = analyserRef.current;
    if (!canvas || !analyser) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const data = new Uint8Array(analyser.frequencyBinCount);
    const render = () => {
      analyser.getByteTimeDomainData(data);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = 'rgba(79, 70, 229, 0.06)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      let sumSq = 0;
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#4F46E5';
      ctx.beginPath();
      const slice = canvas.width / data.length;
      let x = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sumSq += v * v;
        const y = canvas.height / 2 + v * (canvas.height * 0.42);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        x += slice;
      }
      ctx.stroke();

      const rms = Math.sqrt(sumSq / data.length);
      if (rms > 0.35) setNoiseWarning(true);
      rafRef.current = window.requestAnimationFrame(render);
    };
    render();
  };

  const startRecording = async () => {
    try {
      setNoiseWarning(false);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      const src = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      analyserRef.current = analyser;

      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = e => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const url = URL.createObjectURL(blob);
        setAudioUrl(url);
        setAudioMeta({
          mimeType: blob.type || 'audio/webm',
          sizeBytes: blob.size,
          durationSec: Math.max(0.5, elapsedSec),
        });
        stream.getTracks().forEach(t => t.stop());
        if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      };

      recorder.start();
      setIsRecording(true);
      setIsPaused(false);
      setElapsedSec(0);
      timerRef.current = window.setInterval(() => setElapsedSec(s => s + 1), 1000);
      drawWaveform();
    } catch {
      onToast('Microphone permission denied or unavailable. You can upload an audio file instead.', 'error');
    }
  };

  const togglePause = () => {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (isPaused) {
      rec.resume();
      setIsPaused(false);
      timerRef.current = window.setInterval(() => setElapsedSec(s => s + 1), 1000);
    } else {
      rec.pause();
      setIsPaused(true);
      if (timerRef.current) window.clearInterval(timerRef.current);
    }
  };

  const stopRecording = () => {
    mediaRecorderRef.current?.stop();
    setIsRecording(false);
    setIsPaused(false);
    if (timerRef.current) window.clearInterval(timerRef.current);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('audio/')) {
      onToast('Please select a valid audio file (WAV, MP3, OGG, WebM, FLAC, M4A).', 'error');
      return;
    }
    const url = URL.createObjectURL(file);
    const probe = new Audio(url);
    probe.onloadedmetadata = () => {
      setAudioUrl(url);
      setAudioMeta({
        mimeType: file.type,
        sizeBytes: file.size,
        durationSec: Number.isFinite(probe.duration) ? Number(probe.duration.toFixed(1)) : 2.0,
      });
      onToast(`Loaded ${file.name} (${(file.size / 1024).toFixed(0)} KB).`, 'info');
    };
    probe.onerror = () => {
      setAudioUrl(url);
      setAudioMeta({ mimeType: file.type, sizeBytes: file.size, durationSec: 2.0 });
    };
  };

  const handleClearAudio = () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl(null);
    setAudioMeta(null);
    setNoiseWarning(false);
    setElapsedSec(0);
  };

  const handleProcessStt = async () => {
    if (!audioMeta) {
      onToast('Record or upload an audio clip first.', 'error');
      return;
    }
    setSubmitting(true);
    setStatusNote(null);
    try {
      const res = await fetch('/api/stt/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mimeType: audioMeta.mimeType,
          fileSizeBytes: audioMeta.sizeBytes,
          durationSeconds: audioMeta.durationSec,
          useDictionaryHints: useDictHints,
          adapterId: selectedAdapterId,
          manualDraftTranscript: transcript,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusNote(data.error || data.setupHint || 'STT worker not configured.');
        onToast(data.error || 'Selected STT worker requires setup.', 'error');
        return;
      }
      setHintsLoaded(data.vocabularyHintsSample || []);
      setStatusNote(data.note);
      if (transcript.trim()) {
        setHistory(prev => [
          {
            id: data.requestId,
            text: transcript.trim(),
            dur: audioMeta.durationSec,
            time: new Date().toLocaleTimeString(),
          },
          ...prev.slice(0, 7),
        ]);
      }
      onToast('Audio validated and dictionary hints prepared.', 'success');
    } catch {
      onToast('Transcription request failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConvertScript = () => {
    if (!transcript.trim()) return;
    setTranscript(
      detectScript(transcript) === 'meitei_mayek'
        ? meiteiMayekToRoman(transcript)
        : romanToMeiteiMayek(transcript)
    );
  };

  const handleTranslateOptional = async () => {
    if (!transcript.trim()) return;
    try {
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: transcript, targetScript: 'english' }),
      });
      const data = await res.json();
      setTranslationOut(data.translatedText || 'No verified English translation returned.');
    } catch {
      onToast('Translation request failed.', 'error');
    }
  };

  const handleCopy = async () => {
    if (!transcript.trim()) return;
    await navigator.clipboard.writeText(transcript).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadTxt = () => {
    if (!transcript.trim()) return;
    const blob = new Blob([transcript], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sayol-transcript-${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const formatTime = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          Speech-to-Text Studio
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Capture or upload Manipuri speech with format validation, optional dictionary hints, and human-editable transcripts. Unfamiliar words are preserved.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Recorder & Upload */}
        <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">STT Adapter</label>
            <select
              value={selectedAdapterId}
              onChange={e => setSelectedAdapterId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
            >
              {adapters.map(a => (
                <option key={a.id} value={a.id}>
                  {a.name} — {a.status === 'ready' ? 'Ready' : 'Setup required'}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-2">
            <canvas ref={canvasRef} width={520} height={84} className="w-full h-20 rounded-lg" />
            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
              <span>{isRecording ? (isPaused ? 'Paused' : 'Recording') : audioMeta ? 'Ready' : 'Idle'}</span>
              <span>{formatTime(elapsedSec)}</span>
            </div>
          </div>

          {noiseWarning && (
            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
              <AlertTriangle size={14} />
              <span>High input level detected — reduce background noise or mic gain.</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {!isRecording ? (
              <button
                onClick={startRecording}
                className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Mic size={14} />
                <span>Record</span>
              </button>
            ) : (
              <>
                <button
                  onClick={togglePause}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5"
                >
                  {isPaused ? <Play size={14} /> : <Pause size={14} />}
                  <span>{isPaused ? 'Resume' : 'Pause'}</span>
                </button>
                <button
                  onClick={stopRecording}
                  className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Square size={14} />
                  <span>Stop</span>
                </button>
              </>
            )}

            <label className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer flex items-center gap-1.5">
              <Upload size={14} />
              <span>Upload audio</span>
              <input type="file" accept="audio/*" onChange={handleFileUpload} className="hidden" />
            </label>

            {audioUrl && (
              <button
                onClick={handleClearAudio}
                className="px-3 py-2.5 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 text-xs font-semibold flex items-center gap-1"
              >
                <Trash2 size={13} />
                <span>Delete</span>
              </button>
            )}
          </div>

          {audioUrl && (
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <audio src={audioUrl} controls className="w-full h-9" />
              {audioMeta && (
                <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {audioMeta.mimeType} · {(audioMeta.sizeBytes / 1024).toFixed(1)} KB · {audioMeta.durationSec}s
                </div>
              )}
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 pt-1">
            <input
              type="checkbox"
              checked={useDictHints}
              onChange={e => setUseDictHints(e.target.checked)}
              className="accent-indigo-600"
            />
            <span>Use approved dictionary vocabulary as optional recognition hints</span>
          </label>

          <button
            onClick={handleProcessStt}
            disabled={submitting || !audioMeta}
            className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white text-xs font-semibold transition-colors"
          >
            {submitting ? 'Validating audio...' : 'Validate & run transcription adapter'}
          </button>

          {statusNote && (
            <p className="text-xs text-slate-600 dark:text-slate-400 p-3 rounded-xl bg-slate-50 dark:bg-slate-800">
              {statusNote}
            </p>
          )}
        </div>

        {/* Editable Transcript & Hints */}
        <div className="lg:col-span-6 space-y-5">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">Editable transcript</span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={handleConvertScript}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <ArrowRightLeft size={12} /> Convert
                </button>
                <button
                  onClick={handleCopy}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {copied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  onClick={handleDownloadTxt}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Download size={12} /> Download
                </button>
              </div>
            </div>

            <textarea
              rows={5}
              value={transcript}
              onChange={e => setTranscript(e.target.value)}
              placeholder="Review, correct, or manually type uncertain Manipuri speech..."
              className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            />

            <button
              onClick={handleTranslateOptional}
              className="px-3.5 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-xs font-semibold flex items-center gap-1.5"
            >
              <Languages size={14} />
              <span>Translate to English (optional)</span>
            </button>

            {translationOut && (
              <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900 text-xs text-slate-800 dark:text-slate-200">
                <div className="font-semibold mb-0.5">English translation</div>
                <div>{translationOut}</div>
              </div>
            )}

            {hintsLoaded.length > 0 && (
              <div className="text-[11px] text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
                Optional dictionary hints loaded: {hintsLoaded.join(' · ')}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
            <div className="text-xs font-semibold text-slate-900 dark:text-white">Transcription history</div>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500">Validated transcripts appear here.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {history.map(h => (
                  <div key={h.id} className="py-2 flex justify-between gap-2">
                    <span className="truncate text-slate-800 dark:text-slate-200">{h.text}</span>
                    <span className="font-mono text-slate-500 shrink-0 tabular-nums">{h.dur}s · {h.time}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
