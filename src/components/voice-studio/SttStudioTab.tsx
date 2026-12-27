/**
 * STT Studio – Speech-to-Text Workspace
 * Live microphone waveform + RMS level meter via Web Audio AnalyserNode,
 * CPU-side FFmpeg acoustic health checks (SNR / dB / clipping / silence ratio),
 * optional Gemini Audio STT experimental draft generation, script consistency warnings,
 * human-editable transcripts, and optional English translation.
 */

import React, { useState, useRef, useEffect, useMemo } from 'react';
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
  Activity,
  Sparkles,
} from 'lucide-react';
import { romanToMeiteiMayek, meiteiMayekToRoman, detectScript } from '../../utils/linguistics';
import type { SttAdapterView } from './StudioTypes';

interface SttStudioTabProps {
  adapters: SttAdapterView[];
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result);
    };
    reader.onerror = () => reject(new Error('Failed to read audio bytes.'));
    reader.readAsDataURL(blob);
  });
}

function analyzeTranscriptClient(text: string) {
  const trimmed = text.trim();
  if (!trimmed) {
    return { script: 'empty', meiteiCount: 0, latinCount: 0, warnings: [] as string[] };
  }
  const meiteiMatches = trimmed.match(/[\uABC0-\uABFF]/g) || [];
  const latinMatches = trimmed.match(/[A-Za-z]/g) || [];
  const digitMatches = trimmed.match(/[0-9]/g) || [];
  const warnings: string[] = [];
  if (meiteiMatches.length > 0 && latinMatches.length > 0) {
    warnings.push('Mixed Meitei Mayek + Romanized characters detected. Consider standardizing to one script.');
  }
  if (digitMatches.length > 0) {
    warnings.push('Numeric digits detected — spell numbers in Manipuri words for cleaner STT/TTS alignment.');
  }
  const script =
    meiteiMatches.length > latinMatches.length
      ? 'meitei_mayek'
      : latinMatches.length > 0
      ? 'romanized'
      : 'unknown';
  return { script, meiteiCount: meiteiMatches.length, latinCount: latinMatches.length, warnings };
}

export const SttStudioTab: React.FC<SttStudioTabProps> = ({ adapters, onToast }) => {
  const [selectedAdapterId, setSelectedAdapterId] = useState(
    adapters.find(a => a.status === 'ready')?.id || 'sayol_browser_qa_adapter'
  );
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [liveLevelPct, setLiveLevelPct] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioMeta, setAudioMeta] = useState<{ mimeType: string; sizeBytes: number; durationSec: number } | null>(null);
  const [noiseWarning, setNoiseWarning] = useState(false);
  const [useDictHints, setUseDictHints] = useState(true);
  const [transcript, setTranscript] = useState('');
  const [translationOut, setTranslationOut] = useState('');
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [sttStatusTag, setSttStatusTag] = useState<string | null>(null);
  const [modelUsed, setModelUsed] = useState<string | null>(null);
  const [acousticReport, setAcousticReport] = useState<any>(null);
  const [serverWarnings, setServerWarnings] = useState<string[]>([]);
  const [hintsLoaded, setHintsLoaded] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [history, setHistory] = useState<{ id: string; text: string; dur: number; time: string }[]>([]);

  const audioBlobRef = useRef<Blob | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    if (!adapters.some(a => a.id === selectedAdapterId)) {
      const fallback = adapters.find(a => a.status === 'ready')?.id || 'sayol_browser_qa_adapter';
      setSelectedAdapterId(fallback);
    }
  }, [adapters, selectedAdapterId]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach(t => t.stop());
      audioCtxRef.current?.close().catch(() => {});
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const clientScriptStats = useMemo(() => analyzeTranscriptClient(transcript), [transcript]);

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

      const palette = document.documentElement.getAttribute('data-palette');
      const strokeColor = palette === 'green' ? '#3BB273' : '#32A0F2';
      const fillBg = palette === 'green' ? 'rgba(59, 178, 115, 0.08)' : 'rgba(50, 160, 242, 0.07)';

      ctx.fillStyle = fillBg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      let sumSq = 0;
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = strokeColor;
      ctx.beginPath();
      const slice = canvas.width / data.length;
      let x = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sumSq += v * v;
        const y = canvas.height / 2 + v * (canvas.height * 0.44);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        x += slice;
      }
      ctx.stroke();

      const rms = Math.sqrt(sumSq / data.length);
      setLiveLevelPct(Math.min(100, Math.round(rms * 240)));
      if (rms > 0.35) setNoiseWarning(true);
      rafRef.current = window.requestAnimationFrame(render);
    };
    render();
  };

  const startRecording = async () => {
    try {
      setNoiseWarning(false);
      setAcousticReport(null);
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
        audioBlobRef.current = blob;
        const url = URL.createObjectURL(blob);
        setAudioUrl(url);
        setAudioMeta({
          mimeType: blob.type || 'audio/webm',
          sizeBytes: blob.size,
          durationSec: Math.max(0.5, elapsedSec),
        });
        setLiveLevelPct(0);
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
    audioBlobRef.current = file;
    setAcousticReport(null);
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
    audioBlobRef.current = null;
    setAudioUrl(null);
    setAudioMeta(null);
    setAcousticReport(null);
    setNoiseWarning(false);
    setLiveLevelPct(0);
    setElapsedSec(0);
  };

  const handleProcessStt = async () => {
    if (!audioMeta) {
      onToast('Record or upload an audio clip first.', 'error');
      return;
    }
    setSubmitting(true);
    setStatusNote(null);
    setServerWarnings([]);
    try {
      let audioBase64 = '';
      if (audioBlobRef.current) {
        audioBase64 = await blobToBase64(audioBlobRef.current);
      }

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
          audioBase64,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.acousticReport) setAcousticReport(data.acousticReport);
        setStatusNote(data.error || data.setupHint || 'STT worker not configured.');
        onToast(data.error || 'Selected STT worker requires setup.', 'error');
        return;
      }

      setHintsLoaded(data.vocabularyHintsSample || []);
      setAcousticReport(data.acousticReport || null);
      setSttStatusTag(data.status || null);
      setModelUsed(data.modelUsed || null);
      setServerWarnings(data.scriptValidation?.warnings || []);
      setStatusNote(data.note || null);

      const finalTranscript =
        typeof data.transcript === 'string' && data.transcript.trim()
          ? data.transcript.trim()
          : transcript.trim();

      if (typeof data.transcript === 'string' && data.transcript.trim()) {
        setTranscript(data.transcript.trim());
      }

      if (finalTranscript) {
        setHistory(prev => [
          {
            id: data.requestId,
            text: finalTranscript,
            dur: Number(data.acousticReport?.durationSeconds || audioMeta.durationSec),
            time: new Date().toLocaleTimeString(),
          },
          ...prev.slice(0, 7),
        ]);
      }

      onToast(
        data.status === 'gemini_experimental_draft'
          ? 'Experimental Gemini draft & CPU acoustic check complete — verify transcript manually.'
          : data.status === 'worker_transcribed'
          ? 'FastAPI Whisper draft & CPU acoustic check complete.'
          : 'CPU acoustic check & dictionary hints prepared.',
        'success'
      );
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
          CPU-first audio QA (SNR, clipping, silence ratio), optional experimental Gemini Audio STT draft, dual-script checks, and human transcript correction.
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

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-2.5">
            <canvas ref={canvasRef} width={520} height={84} className="w-full h-20 rounded-lg" />
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                <span>{isRecording ? (isPaused ? 'Paused' : 'Recording') : audioMeta ? 'Clip ready' : 'Idle'}</span>
                <span>Input RMS: {liveLevelPct}% · {formatTime(elapsedSec)}</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-75 ${
                    liveLevelPct > 80 ? 'bg-amber-500' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${liveLevelPct}%` }}
                />
              </div>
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
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5"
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

          {acousticReport && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                  <Activity size={13} className="text-emerald-600" /> CPU Acoustic Health Check
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                    acousticReport.acousticHealth?.tier === 'tts_studio_clean'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : acousticReport.acousticHealth?.tier === 'stt_acceptable'
                      ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                      : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                  }`}
                >
                  {String(acousticReport.acousticHealth?.tier || 'checked').replace(/_/g, ' ')}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                <div>SNR: {acousticReport.acousticHealth?.snrDb ?? '--'} dB</div>
                <div>RMS: {acousticReport.rmsDbfs ?? '--'} dBFS</div>
                <div>Dur: {acousticReport.durationSeconds}s</div>
                <div>Noise: {acousticReport.noiseFloorDb} dB</div>
                <div>Silence: {Math.round((acousticReport.silenceRatio || 0) * 100)}%</div>
                <div>Clip: {acousticReport.clippingDetected ? 'Yes' : 'Clean'}</div>
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 pt-1">
            <input
              type="checkbox"
              checked={useDictHints}
              onChange={e => setUseDictHints(e.target.checked)}
              className="accent-emerald-600"
            />
            <span>Use approved dictionary vocabulary as optional recognition hints</span>
          </label>

          <button
            onClick={handleProcessStt}
            disabled={submitting || !audioMeta}
            className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white text-xs font-semibold transition-colors"
          >
            {submitting ? 'Running CPU QA & STT adapter...' : 'Run CPU QA & transcription adapter'}
          </button>

          {statusNote && (
            <div className="text-xs text-slate-700 dark:text-slate-300 p-3 rounded-xl bg-slate-50 dark:bg-slate-800 space-y-1">
              {sttStatusTag === 'gemini_experimental_draft' && (
                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                  <Sparkles size={11} /> Experimental Draft ({modelUsed || 'gemini-3.5-transcribe'}) — Verify Manually
                </div>
              )}
              <p>{statusNote}</p>
            </div>
          )}
        </div>

        {/* Editable Transcript & Hints */}
        <div className="lg:col-span-6 space-y-5">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">Editable transcript</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  {clientScriptStats.script} · R:{clientScriptStats.latinCount} M:{clientScriptStats.meiteiCount}
                </span>
              </div>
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
              className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
            />

            {(clientScriptStats.warnings.length > 0 || serverWarnings.length > 0) && (
              <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-300 space-y-0.5">
                {Array.from(new Set([...clientScriptStats.warnings, ...serverWarnings])).map((w, idx) => (
                  <div key={idx} className="flex items-start gap-1.5">
                    <AlertTriangle size={12} className="shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            <button
              onClick={handleTranslateOptional}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5"
            >
              <Languages size={14} />
              <span>Translate to English (optional)</span>
            </button>

            {translationOut && (
              <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900 text-xs text-slate-800 dark:text-slate-200">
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
