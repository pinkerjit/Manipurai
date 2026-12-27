/**
 * SAYOL AI – Centralized Voice Data Engine Capture Modal
 * Reusable across Dictionary & Voice, Voice Assistant, Pronunciation Coach,
 * My Vocabulary, and Community Contributions.
 *
 * Guarantees:
 * - Supports live microphone capture (preferring browser Opus when available) + file upload
 * - Automatic server-side Xiph Opus compression fallback & real size-savings summary
 * - 5 separate explicit consents (aiTraining, publicSharing, datasetExport UNCHECKED by default)
 * - Dedicated 3-option mode selector for My Vocabulary (Keep Private / Public Dictionary / AI Training)
 * - Keeps technical codec tuning hidden from regular users
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  Square,
  Upload,
  X,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Volume2,
} from 'lucide-react';
import { getPhase5SessionKey, p5Fetch } from '../phase5/phase5Api';
import {
  evaluateBrowserOpusSupport,
  formatBytesCompact,
  prepareBrowserAudioForUpload,
} from '../../utils/browserAudioCompressor';

export type VoiceEngineSource =
  | 'DICTIONARY_VOICE'
  | 'VOICE_ASSISTANT'
  | 'PRONUNCIATION_COACH'
  | 'MY_VOCABULARY'
  | 'COMMUNITY_CONTRIBUTION';

export interface VoiceEngineCaptureModalProps {
  open: boolean;
  onClose: () => void;
  sourceModule: VoiceEngineSource;
  title?: string;
  initialTranscript?: string;
  initialMeiteiMayek?: string;
  initialEnglish?: string;
  initialDialect?: string;
  dictionaryEntryCode?: string;
  vocabularyItemId?: number;
  conversationId?: number;
  pronunciationAttemptId?: number;
  isAttemptSuccessful?: boolean;
  existingBlob?: Blob | null;
  existingDurationSec?: number;
  onSuccess?: (record: any) => void;
  onNotify?: (msg: string, isError?: boolean) => void;
}

const DIALECTS = [
  'Imphal Central Standard',
  'Thoubal Variety',
  'Bishnupur Variety',
  'Kakching Variety',
  'Moirang Variety',
  'Cachar / Barak Valley Variety',
  'Other Regional Variant',
];

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export const VoiceEngineCaptureModal: React.FC<VoiceEngineCaptureModalProps> = ({
  open,
  onClose,
  sourceModule,
  title,
  initialTranscript = '',
  initialMeiteiMayek = '',
  initialEnglish = '',
  initialDialect = 'Imphal Central Standard',
  dictionaryEntryCode,
  vocabularyItemId,
  conversationId,
  pronunciationAttemptId,
  isAttemptSuccessful,
  existingBlob = null,
  existingDurationSec = 0,
  onSuccess,
  onNotify,
}) => {
  const [transcript, setTranscript] = useState(initialTranscript);
  const [meiteiMayek, setMeiteiMayek] = useState(initialMeiteiMayek);
  const [englishTranslation, setEnglishTranslation] = useState(initialEnglish);
  const [dialect, setDialect] = useState(initialDialect);
  const [accentNotes, setAccentNotes] = useState('');

  // Audio state
  const [recording, setRecording] = useState(false);
  const [durationSec, setDurationSec] = useState(existingDurationSec);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(existingBlob);
  const [audioFilename, setAudioFilename] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploadStage, setUploadStage] = useState<string>('');

  // Explicit 5-flag consent — STRICTLY unchecked by default for sharing/training/export
  const [personalLearning, setPersonalLearning] = useState(true);
  const [publicSharing, setPublicSharing] = useState(false);
  const [aiTraining, setAiTraining] = useState(false);
  const [datasetExport, setDatasetExport] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<any | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const recRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (open) {
      setTranscript(initialTranscript);
      setMeiteiMayek(initialMeiteiMayek);
      setEnglishTranslation(initialEnglish);
      setDialect(initialDialect || 'Imphal Central Standard');
      setAccentNotes('');
      setPublicSharing(false);
      setAiTraining(false);
      setDatasetExport(false);
      setResult(null);
      setErrorMsg('');
      setUploadStage('');
      if (existingBlob) {
        setAudioBlob(existingBlob);
        setDurationSec(existingDurationSec || 1);
      } else {
        setAudioBlob(null);
        setDurationSec(0);
      }
      setAudioFilename('');
    }
  }, [open, initialTranscript, initialMeiteiMayek, initialEnglish, initialDialect, existingBlob, existingDurationSec]);

  useEffect(() => {
    if (audioBlob) {
      const url = URL.createObjectURL(audioBlob);
      setPreviewUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    setPreviewUrl(null);
    return undefined;
  }, [audioBlob]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (recRef.current && recRef.current.state === 'recording') {
        recRef.current.stop();
      }
    };
  }, []);

  if (!open) return null;

  const startRecording = async () => {
    setErrorMsg('');
    try {
      const opusCap = await evaluateBrowserOpusSupport();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = opusCap.preferredCaptureMimeType
        ? new MediaRecorder(stream, { mimeType: opusCap.preferredCaptureMimeType })
        : new MediaRecorder(stream);
      recRef.current = rec;
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        const chosenMime = rec.mimeType || opusCap.preferredCaptureMimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: chosenMime });
        setAudioBlob(blob);
        setAudioFilename(chosenMime.includes('ogg') ? 'mic-recording.ogg' : 'mic-recording.webm');
        stream.getTracks().forEach((t) => t.stop());
      };
      rec.start();
      setDurationSec(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => setDurationSec((d) => Number((d + 0.1).toFixed(1))), 100);
    } catch {
      setErrorMsg('Microphone permission unavailable. Upload a WAV, FLAC, MP3, M4A, WebM, or Opus file instead.');
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recRef.current && recRef.current.state === 'recording') {
      recRef.current.stop();
    }
    setRecording(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setAudioBlob(file);
    setAudioFilename(file.name);
    if (!durationSec) setDurationSec(1.5);
  };

  const applyVocabMode = (mode: 'private' | 'public' | 'training') => {
    if (mode === 'private') {
      setPersonalLearning(true);
      setPublicSharing(false);
      setAiTraining(false);
      setDatasetExport(false);
    } else if (mode === 'public') {
      setPersonalLearning(true);
      setPublicSharing(true);
      setAiTraining(false);
      setDatasetExport(false);
    } else {
      setPersonalLearning(true);
      setAiTraining(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!audioBlob) {
      setErrorMsg('Please record audio or choose an audio file first.');
      return;
    }
    setSubmitting(true);
    setUploadStage('Preparing and optimizing speech audio...');
    try {
      const prepared = await prepareBrowserAudioForUpload(audioBlob, audioFilename);
      setUploadStage('Uploading & compressing securely...');
      const audioBase64 = await blobToBase64(prepared.blob);
      const res = await p5Fetch('/api/voice-engine/ingest', {
        method: 'POST',
        headers: {
          'x-sayol-session-key': getPhase5SessionKey(),
        },
        body: JSON.stringify({
          sourceModule,
          audioBase64,
          mimeType: prepared.mimeType,
          filename: prepared.filename,
          durationSec: Math.max(0.4, durationSec || 1),
          transcript: transcript.trim(),
          meiteiMayek: meiteiMayek.trim(),
          englishTranslation: englishTranslation.trim(),
          dialect,
          accentNotes: accentNotes.trim(),
          dictionaryEntryCode,
          vocabularyItemId,
          conversationId,
          pronunciationAttemptId,
          isAttemptSuccessful,
          consent: {
            serviceProcessing: true,
            personalLearning,
            publicSharing,
            aiTraining,
            datasetExport: aiTraining && datasetExport,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not save recording.');
      setResult(json.record);
      onSuccess?.(json.record);
      onNotify?.(`Saved to Voice Data Engine (${json.record.recordCode}).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed.';
      setErrorMsg(msg);
      onNotify?.(msg, true);
    } finally {
      setSubmitting(false);
      setUploadStage('');
    }
  };

  const sourceLabel: Record<VoiceEngineSource, string> = {
    DICTIONARY_VOICE: 'Dictionary & Voice',
    VOICE_ASSISTANT: 'Voice Assistant',
    PRONUNCIATION_COACH: 'Pronunciation Coach',
    MY_VOCABULARY: 'My Vocabulary',
    COMMUNITY_CONTRIBUTION: 'Community Contribution',
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-[28px] bg-[#F7FBF7] dark:bg-[#141B14] border border-[#DCE8DC] dark:border-[#2D3B2D] shadow-2xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#556455] dark:text-[#A6CFA3]">
              {sourceLabel[sourceModule]} · Voice Data Engine
            </span>
            <h2 className="text-lg font-bold text-[#1F2A1F] dark:text-[#F4FFF4]">
              {title || 'Record or Upload Manipuri Pronunciation'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-[#EEF6EE] dark:hover:bg-[#1D261D] text-[#556455] dark:text-[#A6CFA3]"
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>

        {sourceModule === 'VOICE_ASSISTANT' && (
          <div className="rounded-2xl bg-[#EEF6EE] dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-3 text-xs text-[#1F2A1F] dark:text-[#F4FFF4] flex items-start gap-2">
            <AlertTriangle size={16} className="shrink-0 text-[#F4B740] mt-0.5" />
            <span>
              Your Voice Assistant conversations stay <strong>private by default</strong>. Please avoid contributing clips containing passwords, OTPs, payment cards, UPI IDs, phone numbers, or emails. The server automatically screens and blocks sensitive transcripts.
            </span>
          </div>
        )}

        {result ? (
          <div className="rounded-2xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-5 space-y-3 text-xs">
            <div className="flex items-center gap-2 text-sm font-bold text-[#1F2A1F] dark:text-[#F4FFF4]">
              <CheckCircle2 size={18} className="text-[#3BB273]" />
              Recording saved ({result.recordCode})
            </div>
            <div className="grid grid-cols-2 gap-2 text-[#556455] dark:text-[#BCC8BC]">
              <div>Status: <strong className="text-[#1F2A1F] dark:text-[#F4FFF4]">{result.status}</strong></div>
              <div>Privacy: <strong className="text-[#1F2A1F] dark:text-[#F4FFF4]">{result.privacyScope}</strong></div>
              <div>Language: <strong>{result.detectedLanguage} ({result.detectedScript})</strong></div>
              <div>QA Score: <strong>{result.qualityScore}/100</strong></div>
              <div>Voice check: <strong>{result.voiceStatus}</strong></div>
              <div>Reward eligible: <strong>{result.rewardEligible ? 'Yes (after review)' : 'No'}</strong></div>
              {result.compression && (
                <>
                  <div>
                    Original size: <strong>{formatBytesCompact(result.compression.originalSizeBytes)}</strong>
                  </div>
                  <div>
                    Optimized size:{' '}
                    <strong className="text-[#3BB273]">
                      {formatBytesCompact(result.compression.compressedSizeBytes)}
                      {result.compression.savedPercent > 0 ? ` (${result.compression.savedPercent}% saved)` : ''}
                    </strong>
                  </div>
                </>
              )}
            </div>
            {result.sensitiveContentFlag && (
              <div className="rounded-xl bg-[#E25D5D]/10 border border-[#E25D5D]/30 p-3 text-[#b83737] dark:text-[#f28b8b]">
                <strong>Sensitive content blocked:</strong> {result.sensitiveReasons?.join(' ')} Public sharing and AI training permissions were automatically turned off.
              </div>
            )}
            {result.playbackUrl && (
              <div className="pt-1">
                <div className="text-[11px] font-medium text-[#556455] mb-1 flex items-center gap-1">
                  <Volume2 size={12} /> Signed private playback preview
                </div>
                <audio controls src={result.playbackUrl} className="w-full h-9" />
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-2xl bg-[#D8EAD7] hover:bg-[#CDE4CB] text-[#1F2A1F] font-semibold"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Capture Controls */}
            <div className="rounded-2xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={recording ? stopRecording : startRecording}
                  className={`px-4 py-2.5 rounded-2xl text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
                    recording
                      ? 'bg-[#E25D5D] text-white'
                      : 'bg-[#D8EAD7] hover:bg-[#CDE4CB] text-[#1F2A1F]'
                  }`}
                >
                  {recording ? <Square size={14} fill="white" /> : <Mic size={14} />}
                  {recording ? `Stop (${durationSec.toFixed(1)}s)` : 'Record audio'}
                </button>

                <label className="px-4 py-2.5 rounded-2xl bg-[#F4F9F4] dark:bg-[#182018] border border-[#DCE8DC] dark:border-[#2D3B2D] text-xs font-semibold text-[#1F2A1F] dark:text-[#F4FFF4] inline-flex items-center gap-2 cursor-pointer hover:bg-[#EEF6EE]">
                  <Upload size={14} />
                  Upload audio
                  <input
                    type="file"
                    accept="audio/wav,audio/flac,audio/mpeg,audio/mp4,audio/x-m4a,audio/webm,audio/ogg,.wav,.flac,.mp3,.m4a,.webm,.opus,.ogg"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>

                <span className="text-[11px] text-[#7A8A7A]">
                  WAV · FLAC · MP3 · M4A · WebM · Opus
                </span>
              </div>

              {previewUrl && (
                <div className="space-y-1">
                  <div className="text-[11px] text-[#556455] dark:text-[#A6CFA3]">
                    Preview ({audioFilename || `${durationSec.toFixed(1)}s clip`}
                    {audioBlob ? ` · ${formatBytesCompact(audioBlob.size)}` : ''})
                  </div>
                  <audio controls src={previewUrl} className="w-full h-9" />
                </div>
              )}
            </div>

            {/* Metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="block font-medium text-[#1F2A1F] dark:text-[#F4FFF4] sm:col-span-2">
                Romanized Manipuri transcript
                <input
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  placeholder="e.g. Khurumjari"
                  className="mt-1 w-full rounded-2xl border border-[#DCE8DC] dark:border-[#2D3B2D] bg-white dark:bg-[#182018] px-3.5 py-2.5 text-[#1F2A1F] dark:text-[#F4FFF4]"
                />
              </label>

              <label className="block font-medium text-[#1F2A1F] dark:text-[#F4FFF4]">
                Meitei Mayek (optional)
                <input
                  value={meiteiMayek}
                  onChange={(e) => setMeiteiMayek(e.target.value)}
                  placeholder="ꯈꯨꯔꯨꯝꯖꯔꯤ"
                  className="mt-1 w-full rounded-2xl border border-[#DCE8DC] dark:border-[#2D3B2D] bg-white dark:bg-[#182018] px-3.5 py-2.5 font-meetei text-[#1F2A1F] dark:text-[#F4FFF4]"
                />
              </label>

              <label className="block font-medium text-[#1F2A1F] dark:text-[#F4FFF4]">
                Dialect / Regional variety
                <select
                  value={dialect}
                  onChange={(e) => setDialect(e.target.value)}
                  className="mt-1 w-full rounded-2xl border border-[#DCE8DC] dark:border-[#2D3B2D] bg-white dark:bg-[#182018] px-3.5 py-2.5 text-[#1F2A1F] dark:text-[#F4FFF4]"
                >
                  {DIALECTS.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </label>

              <label className="block font-medium text-[#1F2A1F] dark:text-[#F4FFF4]">
                English meaning / translation (optional)
                <input
                  value={englishTranslation}
                  onChange={(e) => setEnglishTranslation(e.target.value)}
                  placeholder="Hello / Greetings"
                  className="mt-1 w-full rounded-2xl border border-[#DCE8DC] dark:border-[#2D3B2D] bg-white dark:bg-[#182018] px-3.5 py-2.5 text-[#1F2A1F] dark:text-[#F4FFF4]"
                />
              </label>

              <label className="block font-medium text-[#1F2A1F] dark:text-[#F4FFF4]">
                Pronunciation / accent notes (optional)
                <input
                  value={accentNotes}
                  onChange={(e) => setAccentNotes(e.target.value)}
                  placeholder="Regional tone or alternative stress"
                  className="mt-1 w-full rounded-2xl border border-[#DCE8DC] dark:border-[#2D3B2D] bg-white dark:bg-[#182018] px-3.5 py-2.5 text-[#1F2A1F] dark:text-[#F4FFF4]"
                />
              </label>
            </div>

            {/* My Vocabulary explicit 3-option quick choice */}
            {sourceModule === 'MY_VOCABULARY' && (
              <div className="rounded-2xl bg-[#EEF6EE] dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-3.5 space-y-2 text-xs">
                <div className="font-bold text-[#1F2A1F] dark:text-[#F4FFF4]">Choose privacy option</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => applyVocabMode('private')}
                    className={`p-2.5 rounded-xl border text-left font-semibold ${
                      !publicSharing && !aiTraining
                        ? 'bg-[#D8EAD7] border-[#8CCB89] text-[#1F2A1F]'
                        : 'bg-white dark:bg-[#182018] border-[#DCE8DC] dark:border-[#2D3B2D] text-[#556455]'
                    }`}
                  >
                    Keep Private
                  </button>
                  <button
                    type="button"
                    onClick={() => applyVocabMode('public')}
                    className={`p-2.5 rounded-xl border text-left font-semibold ${
                      publicSharing && !aiTraining
                        ? 'bg-[#D8EAD7] border-[#8CCB89] text-[#1F2A1F]'
                        : 'bg-white dark:bg-[#182018] border-[#DCE8DC] dark:border-[#2D3B2D] text-[#556455]'
                    }`}
                  >
                    Share to Public Dictionary
                  </button>
                  <button
                    type="button"
                    onClick={() => applyVocabMode('training')}
                    className={`p-2.5 rounded-xl border text-left font-semibold ${
                      aiTraining
                        ? 'bg-[#D8EAD7] border-[#8CCB89] text-[#1F2A1F]'
                        : 'bg-white dark:bg-[#182018] border-[#DCE8DC] dark:border-[#2D3B2D] text-[#556455]'
                    }`}
                  >
                    Contribute to AI Training
                  </button>
                </div>
              </div>
            )}

            {/* 5 Separate Explicit Consents (Training/Sharing/Export NEVER preselected) */}
            <div className="rounded-2xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-4 space-y-2.5 text-xs">
              <div className="font-bold text-[#1F2A1F] dark:text-[#F4FFF4] flex items-center gap-1.5">
                <ShieldCheck size={15} className="text-[#3BB273]" />
                Explicit Voice Data Permissions (manage anytime in Consent Center)
              </div>

              <label className="flex items-start gap-2.5 text-[#556455] dark:text-[#BCC8BC]">
                <input type="checkbox" checked disabled className="mt-0.5 accent-[#3BB273]" />
                <span><strong>Service processing (required):</strong> Store securely and validate audio format/quality.</span>
              </label>

              <label className="flex items-start gap-2.5 text-[#1F2A1F] dark:text-[#F4FFF4] cursor-pointer">
                <input
                  type="checkbox"
                  checked={personalLearning}
                  onChange={(e) => setPersonalLearning(e.target.checked)}
                  className="mt-0.5 accent-[#3BB273]"
                />
                <span><strong>Personal learning:</strong> Keep in my personal recordings history.</span>
              </label>

              <label className="flex items-start gap-2.5 text-[#1F2A1F] dark:text-[#F4FFF4] cursor-pointer">
                <input
                  type="checkbox"
                  checked={publicSharing}
                  onChange={(e) => setPublicSharing(e.target.checked)}
                  className="mt-0.5 accent-[#3BB273]"
                />
                <span><strong>Public dictionary playback (optional):</strong> Allow reviewers to publish this pronunciation in the Manipuri dictionary.</span>
              </label>

              <label className="flex items-start gap-2.5 text-[#1F2A1F] dark:text-[#F4FFF4] cursor-pointer">
                <input
                  type="checkbox"
                  checked={aiTraining}
                  onChange={(e) => {
                    setAiTraining(e.target.checked);
                    if (!e.target.checked) setDatasetExport(false);
                  }}
                  className="mt-0.5 accent-[#3BB273]"
                />
                <span><strong>AI model training (optional, unchecked by default):</strong> Allow SAYOL AI to include this verified recording in Manipuri speech AI training.</span>
              </label>

              <label className="flex items-start gap-2.5 text-[#1F2A1F] dark:text-[#F4FFF4] cursor-pointer">
                <input
                  type="checkbox"
                  checked={datasetExport}
                  disabled={!aiTraining}
                  onChange={(e) => setDatasetExport(e.target.checked)}
                  className="mt-0.5 accent-[#3BB273]"
                />
                <span className={!aiTraining ? 'opacity-50' : ''}>
                  <strong>Dataset export (optional):</strong> Allow anonymized inclusion in versioned STT/TTS training exports.
                </span>
              </label>
            </div>

            {uploadStage && (
              <div className="rounded-2xl bg-[#EEF6EE] dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-3 text-xs text-[#1F2A1F] dark:text-[#F4FFF4] flex items-center gap-2">
                <Loader2 size={14} className="animate-spin text-[#3BB273]" />
                <span>{uploadStage}</span>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-2xl bg-[#E25D5D]/10 border border-[#E25D5D]/30 p-3 text-xs text-[#b83737] dark:text-[#f28b8b]">
                {errorMsg}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-2xl border border-[#DCE8DC] dark:border-[#2D3B2D] bg-white dark:bg-[#182018] text-xs font-semibold text-[#1F2A1F] dark:text-[#F4FFF4]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !audioBlob}
                className="px-5 py-2.5 rounded-2xl bg-[#D8EAD7] hover:bg-[#CDE4CB] disabled:opacity-50 text-xs font-semibold text-[#1F2A1F] inline-flex items-center gap-2 shadow-sm"
              >
                {submitting && <Loader2 size={14} className="animate-spin" />}
                Save Recording
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
