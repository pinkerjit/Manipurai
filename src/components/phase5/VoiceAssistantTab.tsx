/**
 * SAYOL AI – Voice Assistant (Phase 5)
 * Directly inspired by IMG_6460 (Voicely): deep plum-violet ambient canvas,
 * glowing concentric orbital ring reacting to real microphone AnalyserNode energy,
 * live waveform bars, centered purple mic control, and honest STT/TTS workflow.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  Square,
  X,
  Volume2,
  Send,
  AlertCircle,
  MessageSquare,
  RotateCcw,
  Loader2,
  Play,
  ShieldCheck,
} from 'lucide-react';
import { p5Fetch, playPreviewTts, type Phase5AdapterStatus } from './phase5Api';
import { VoiceEngineCaptureModal } from '../voice-engine/VoiceEngineCaptureModal';

interface VoiceAssistantTabProps {
  onNotify: (msg: string, isError?: boolean) => void;
}

const VOICE_TOPICS = [
  'Khurumjari',
  'Thagatchari',
  'How do I say thank you?',
  'Eikhoi Manipurda leijei',
];

export const VoiceAssistantTab: React.FC<VoiceAssistantTabProps> = ({ onNotify }) => {
  const [phase, setPhase] = useState<'idle' | 'recording' | 'review' | 'thinking' | 'answered' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [transcript, setTranscript] = useState('');
  const [aiReply, setAiReply] = useState<string | null>(null);
  const [voiceStyle, setVoiceStyle] = useState<'natural' | 'calm' | 'serious'>('natural');
  const [speechRate, setSpeechRate] = useState(1.0);
  const [micLevel, setMicLevel] = useState(0);
  const [adapters, setAdapters] = useState<Phase5AdapterStatus | null>(null);
  const [history, setHistory] = useState<{ user: string; assistant: string; time: string }[]>([]);
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null);
  const [contributeOpen, setContributeOpen] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    p5Fetch('/api/phase5/dashboard')
      .then(r => r.json())
      .then(j => setAdapters(j.adapters || null))
      .catch(() => {});
    return () => {
      cleanupAudio();
    };
  }, []);

  const cleanupAudio = () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach(t => t.stop());
    audioCtxRef.current?.close().catch(() => {});
    streamRef.current = null;
    audioCtxRef.current = null;
    timerRef.current = null;
    rafRef.current = null;
    setMicLevel(0);
  };

  const startWaveformLoop = (stream: MediaStream) => {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    audioCtxRef.current = ctx;
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 64;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);

    const draw = () => {
      analyser.getByteFrequencyData(data);
      const avg = data.reduce((a, b) => a + b, 0) / data.length / 255;
      setMicLevel(avg);

      const canvas = canvasRef.current;
      if (canvas) {
        const g = canvas.getContext('2d');
        if (g) {
          g.clearRect(0, 0, canvas.width, canvas.height);
          const bars = 24;
          const barW = 4;
          const gap = 5;
          const startX = (canvas.width - bars * (barW + gap)) / 2;
          for (let i = 0; i < bars; i++) {
            const val = data[i % data.length] / 255;
            const h = Math.max(6, val * (canvas.height - 6));
            const grad = g.createLinearGradient(0, 0, 0, canvas.height);
            grad.addColorStop(0, '#64CBFF');
            grad.addColorStop(1, '#2B93E8');
            g.fillStyle = grad;
            g.beginPath();
            g.roundRect(startX + i * (barW + gap), (canvas.height - h) / 2, barW, h, 3);
            g.fill();
          }
        }
      }
      rafRef.current = window.requestAnimationFrame(draw);
    };
    draw();
  };

  const startRecording = async () => {
    setErrorMsg('');
    setAiReply(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setPhase('error');
      setErrorMsg('Browser microphone access is not available in this context. You can type your transcript below to test the voice assistant response.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const rec = new MediaRecorder(stream);
      mediaRecorderRef.current = rec;
      rec.ondataavailable = e => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        setCapturedBlob(blob);
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        setAudioUrl(URL.createObjectURL(blob));
        cleanupAudio();
        setPhase('review');
      };

      rec.start();
      setSeconds(0);
      setPhase('recording');
      startWaveformLoop(stream);
      timerRef.current = window.setInterval(() => setSeconds(s => s + 1), 1000);
    } catch {
      setPhase('error');
      setErrorMsg('Microphone permission was denied. Allow microphone access in your browser settings or type a transcript directly below.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupAudio();
      setPhase('review');
    }
  };

  const cancelRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.onstop = null;
      mediaRecorderRef.current.stop();
    }
    cleanupAudio();
    setAudioUrl(null);
    setTranscript('');
    setSeconds(0);
    setPhase('idle');
  };

  const submitTranscript = async (textOverride?: string) => {
    const clean = (textOverride ?? transcript).trim();
    if (!clean) {
      onNotify('Review or enter a transcript first before sending.', true);
      return;
    }
    setTranscript(clean);
    setPhase('thinking');
    try {
      const res = await p5Fetch('/api/phase5/voice/respond', {
        method: 'POST',
        body: JSON.stringify({ transcript: clean, style: voiceStyle, speechRate }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Voice response failed.');
      const replyText = data.assistantMessage?.content || '';
      setAiReply(replyText);
      setHistory(prev => [{ user: clean, assistant: replyText, time: new Date().toLocaleTimeString() }, ...prev]);
      setPhase('answered');
    } catch (err) {
      setPhase('error');
      setErrorMsg(err instanceof Error ? err.message : 'Voice response failed.');
    }
  };

  const handlePlayReply = async () => {
    if (!aiReply) return;
    try {
      await playPreviewTts(aiReply.replace(/[*_`#]/g, '').slice(0, 350), voiceStyle, speechRate);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'TTS preview playback failed.', true);
    }
  };

  const ringScale = 1 + Math.min(0.28, micLevel * 0.65);

  return (
    <div className="space-y-5">
      {/* Main airy icy sky-blue luminous voice orb chamber */}
      <section className="relative overflow-hidden rounded-[36px] bg-gradient-to-b from-[#CBEBFF] via-[#EAF7FF] to-[#FFFFFF] dark:from-[#0E223B] dark:via-[#11243E] dark:to-[#0C1728] text-[#142333] dark:text-[#F0F8FF] p-6 sm:p-10 shadow-[0_20px_54px_-22px_rgba(48,145,219,0.28)] border border-white/90 dark:border-[#213652]">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Voice Assistant</h1>
            <p className="text-xs text-[#5C738A] dark:text-[#8FB0CE] mt-0.5">
              Speak, review transcript honestly, and hear grounded Manipuri replies.
            </p>
          </div>
          <div className="flex items-center gap-2 text-[11px] bg-white/85 dark:bg-[#172B47] backdrop-blur-md border border-[#DCEEF9] dark:border-[#254063] px-3.5 py-1.5 rounded-full text-[#3D5770] dark:text-[#CFE5FA]">
            <AlertCircle size={13} className="text-[#32A0F2] shrink-0" />
            <span>
              {adapters?.stt.configured ? 'Live STT connected' : 'Manual transcript review enabled'}
            </span>
          </div>
        </div>

        {/* Glowing Concentric Sky-Blue Orbital Ring */}
        <div className="flex flex-col items-center justify-center py-4 sm:py-6">
          <div className="relative w-52 h-52 sm:w-60 sm:h-60 flex items-center justify-center">
            <div
              className="absolute inset-0 rounded-full border border-[#7ED0FF]/55 dark:border-[#38BDF8]/35 transition-transform duration-150"
              style={{ transform: `scale(${ringScale})` }}
            />
            <div
              className="absolute inset-4 rounded-full border-2 border-[#5EC8FF]/65 dark:border-[#5CC2FF]/50 shadow-[0_0_48px_rgba(73,181,255,0.32)] transition-transform duration-150"
              style={{ transform: `scale(${1 + micLevel * 0.35}) rotate(${seconds * 8}deg)` }}
            />
            <div className="absolute inset-8 rounded-full sky-orb border border-white/95 dark:border-[#7ED0FF]/40 flex flex-col items-center justify-center px-3">
              <div className="text-[11px] uppercase tracking-wider text-[#2674B8] dark:text-[#D5EEFF] font-bold">
                {phase === 'recording'
                  ? `Listening · ${seconds}s`
                  : phase === 'thinking'
                  ? 'Thinking…'
                  : phase === 'review'
                  ? 'Review speech'
                  : phase === 'answered'
                  ? 'Ready'
                  : 'Tap to speak'}
              </div>
              <canvas ref={canvasRef} width={140} height={40} className="mx-auto mt-1.5" />
            </div>
          </div>

          {/* Prompt suggestion pills */}
          {phase === 'idle' && (
            <div className="mt-5 flex flex-wrap justify-center gap-2 max-w-lg">
              {VOICE_TOPICS.map(chip => (
                <button
                  key={chip}
                  onClick={() => submitTranscript(chip)}
                  className="px-4 py-1.5 rounded-full bg-white/92 dark:bg-[#172B47] hover:border-[#5EC8FF] border border-[#DCEEF9] dark:border-[#243E5F] text-xs font-medium text-[#2A4258] dark:text-[#CFE5FA] shadow-xs transition-colors"
                >
                  {chip}
                </button>
              ))}
            </div>
          )}

          {/* Review / Editable Transcript Step */}
          {(phase === 'review' || phase === 'answered' || phase === 'error') && (
            <div className="w-full max-w-xl mt-6 space-y-3">
              {audioUrl && (
                <div className="rounded-2xl bg-white/90 dark:bg-[#162943] border border-[#DCEEF9] dark:border-[#243E5F] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-medium text-[#2A4258] dark:text-[#CFE5FA] inline-flex items-center gap-1.5">
                    <Play size={13} className="text-[#32A0F2]" /> Private clip ({seconds}s)
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <audio src={audioUrl} controls className="h-8 max-w-[200px]" />
                    <button
                      type="button"
                      onClick={() => setContributeOpen(true)}
                      className="px-3 py-1.5 rounded-xl bg-[#D8EAD7] hover:bg-[#CDE4CB] text-[#1F2A1F] text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <ShieldCheck size={12} /> Contribute clip
                    </button>
                  </div>
                </div>
              )}

              {phase === 'error' && (
                <div className="rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/50 px-4 py-3 text-xs text-red-700 dark:text-red-200 flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="rounded-[24px] bg-white/95 dark:bg-[#142339] border border-[#DCEEF9] dark:border-[#243B59] p-3.5 shadow-xs">
                <label className="block text-[11px] font-medium text-[#5C738A] dark:text-[#8FB0CE] mb-2">
                  Review or edit transcript
                </label>
                <div className="flex gap-2">
                  <input
                    value={transcript}
                    onChange={e => setTranscript(e.target.value)}
                    placeholder="Type what you spoke in English, Romanized, or Meitei Mayek..."
                    className="flex-1 rounded-full bg-[#F4FAFF] dark:bg-[#0E1A2D] border border-[#DCEEF9] dark:border-[#243B59] px-4 py-2 text-xs sm:text-sm text-[#142333] dark:text-white placeholder:text-[#8BA3B9] focus:outline-hidden focus:ring-2 focus:ring-[#5EC8FF]/50"
                  />
                  <button
                    onClick={() => submitTranscript()}
                    className="px-5 py-2 rounded-full bg-gradient-to-r from-[#64CBFF] to-[#32A0F2] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm hover:opacity-95"
                  >
                    <Send size={13} /> Send
                  </button>
                </div>
              </div>

              {aiReply && (
                <div className="rounded-[24px] bg-white/95 dark:bg-[#162943] border border-[#DCEEF9] dark:border-[#243E5F] p-5 text-left space-y-2.5 shadow-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#2B93E8] dark:text-[#7ED0FF]">
                      SAYOL AI Response
                    </span>
                    <button
                      onClick={handlePlayReply}
                      className="px-3.5 py-1.5 rounded-full bg-[#EAF6FF] dark:bg-[#1F3A5E] text-[#1A73C7] dark:text-[#8ED6FF] hover:bg-[#D8EFFF] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Volume2 size={13} /> Play preview
                    </button>
                  </div>
                  <p className="text-xs sm:text-sm text-[#142333] dark:text-[#EBF5FF] leading-relaxed whitespace-pre-wrap">
                    {aiReply}
                  </p>
                  <p className="text-[10px] text-[#7E96AD]">
                    Speech output uses local formant preview until a neural Manipuri TTS worker is configured.
                  </p>
                </div>
              )}
            </div>
          )}

          {phase === 'thinking' && (
            <div className="mt-4 inline-flex items-center gap-2 text-xs text-[#4D657C] dark:text-[#96B8D6]">
              <Loader2 size={15} className="animate-spin text-[#32A0F2]" /> Grounding response with verified Manipuri dictionary...
            </div>
          )}

          {/* Centered Circular Mic Control */}
          <div className="mt-8 flex items-center justify-center gap-6">
            <button
              onClick={() => {
                setPhase('review');
                if (!transcript) setTranscript('Khurumjari');
              }}
              title="Type / Edit transcript"
              className="w-12 h-12 rounded-full bg-white/95 dark:bg-[#172B47] hover:bg-[#EAF6FF] border border-[#DCEEF9] dark:border-[#243E5F] flex items-center justify-center text-[#4D657C] dark:text-[#CFE5FA] shadow-xs transition-colors"
            >
              <MessageSquare size={18} />
            </button>

            <button
              onClick={phase === 'recording' ? stopRecording : startRecording}
              aria-label={phase === 'recording' ? 'Stop recording' : 'Start voice recording'}
              className={`w-20 h-20 rounded-full text-white flex items-center justify-center transition-all ${
                phase === 'recording'
                  ? 'bg-red-500 hover:bg-red-600 scale-105 shadow-[0_14px_34px_-6px_rgba(239,68,68,0.55)]'
                  : 'bg-gradient-to-br from-[#6ACAFF] to-[#2B93E8] hover:scale-105 shadow-[0_14px_36px_-6px_rgba(43,147,232,0.55)]'
              }`}
            >
              {phase === 'recording' ? <Square size={26} fill="white" /> : <Mic size={30} />}
            </button>

            <button
              onClick={cancelRecording}
              title="Cancel / Reset"
              className="w-12 h-12 rounded-full bg-white/95 dark:bg-[#172B47] hover:bg-[#EAF6FF] border border-[#DCEEF9] dark:border-[#243E5F] flex items-center justify-center text-[#4D657C] dark:text-[#CFE5FA] shadow-xs transition-colors"
            >
              {phase === 'recording' ? <X size={18} /> : <RotateCcw size={18} />}
            </button>
          </div>

          {/* Supported TTS Voice Settings */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-4 text-[11px] text-[#5C738A] dark:text-[#96B8D6]">
            <div className="flex items-center gap-1.5">
              <span>Supported style:</span>
              {(['natural', 'calm', 'serious'] as const).map(st => (
                <button
                  key={st}
                  onClick={() => setVoiceStyle(st)}
                  className={`px-3 py-1 rounded-full capitalize border transition-colors ${
                    voiceStyle === st
                      ? 'bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] text-white border-transparent font-semibold shadow-xs'
                      : 'bg-white/80 dark:bg-[#172B47] border-[#DCEEF9] dark:border-[#243E5F] hover:border-[#5EC8FF]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2">
              <span className="tabular-nums">Speed: {speechRate.toFixed(2)}x</span>
              <input
                type="range"
                min={0.7}
                max={1.4}
                step={0.05}
                value={speechRate}
                onChange={e => setSpeechRate(Number(e.target.value))}
                className="w-24 accent-[#32A0F2]"
              />
            </label>
          </div>
        </div>
      </section>

      {/* Voice Session History */}
      {history.length > 0 && (
        <section className="rounded-[28px] bg-white/95 dark:bg-[#142238] border border-white dark:border-[#213652] p-5 space-y-3 shadow-[0_10px_28px_-14px_rgba(48,145,219,0.16)]">
          <h3 className="text-sm font-bold text-[#142333] dark:text-white">Recent voice turns</h3>
          {history.map((h, i) => (
            <div key={i} className="rounded-2xl bg-[#F2FAFF] dark:bg-[#101D31] p-3.5 text-xs space-y-1">
              <div className="flex justify-between text-[#6A849E] dark:text-[#8FB0CE]">
                <span className="font-semibold text-[#1E7FD0] dark:text-[#7ED0FF]">You: {h.user}</span>
                <span className="tabular-nums">{h.time}</span>
              </div>
              <div className="text-[#142333] dark:text-[#E5F2FF]">{h.assistant}</div>
            </div>
          ))}
        </section>
      )}

      <VoiceEngineCaptureModal
        open={contributeOpen}
        onClose={() => setContributeOpen(false)}
        sourceModule="VOICE_ASSISTANT"
        title="Opt in to contribute this Voice Assistant clip"
        initialTranscript={transcript}
        existingBlob={capturedBlob}
        existingDurationSec={seconds}
        onNotify={onNotify}
      />
    </div>
  );
};
