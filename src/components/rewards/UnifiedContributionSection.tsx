/**
 * SAYOL AI – Unified Contributor Contribution Studio
 * Real-time DB-backed Three-Type Identification (Word, Sentence, Voice/Audio),
 * searchable corpus browser with dedicated Record Audio buttons on existing entries,
 * automatic Add Pronunciation mode on exact matches, and live waveform/loudness metering.
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Mic,
  Square,
  Volume2,
  CheckCircle2,
  AlertTriangle,
  Keyboard,
  Sparkles,
  Upload,
  Search,
  BookOpen,
  MessageSquareText,
  AudioLines,
  Loader2,
  RefreshCw,
  ArrowRight,
  X,
} from 'lucide-react';
import { MANIPURI_DIALECTS, meiteiMayekToRoman, romanToMeiteiMayek } from '../../utils/linguistics';
import { p5Fetch } from '../phase5/phase5Api';
import {
  AudioWaveformMeter,
  analyzeAudioBlob,
  type AudioSignalMetrics,
} from './AudioWaveformMeter';
import {
  CONTRIBUTION_CONSENT_DEFAULT,
  type CorpusSentenceItem,
  type CorpusWordItem,
  type GlobalRewardsConfig,
  type IdentificationResponse,
  formatInr,
} from './RewardsTypes';

interface UnifiedContributionSectionProps {
  authenticated: boolean;
  globalConfig?: GlobalRewardsConfig;
  onRequireSignIn: () => void;
  onOpenKeyboard: () => void;
  onSubmitted: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

type StatusTone = 'green' | 'blue' | 'amber' | 'red' | 'slate';

function getStatusBadgeTone(code?: string): StatusTone {
  switch (code) {
    case 'NEW_WORD':
    case 'NEW_SENTENCE':
    case 'NEW_AUDIO':
    case 'NEW_PRONUNCIATION_RECORDING':
      return 'green';
    case 'EXISTING_WORD':
    case 'EXISTING_SENTENCE':
      return 'blue';
    case 'NEW_MEANING':
    case 'NEW_TRANSLATION':
    case 'DIALECT_VARIATION':
    case 'POSSIBLE_DUPLICATE':
    case 'POSSIBLE_SIMILAR_AUDIO':
    case 'NEEDS_REVIEW':
      return 'amber';
    case 'EXACT_AUDIO_DUPLICATE':
      return 'red';
    default:
      return 'slate';
  }
}

const TONE_CLASSES: Record<StatusTone, string> = {
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
  blue: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800',
  amber: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
  red: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800',
  slate: 'bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-900/40 dark:text-slate-300 dark:border-slate-700',
};

export const UnifiedContributionSection: React.FC<UnifiedContributionSectionProps> = ({
  authenticated,
  globalConfig,
  onRequireSignIn,
  onOpenKeyboard,
  onSubmitted,
  onNotify,
}) => {
  // Entry mode (auto-switches to pronunciation when existing exact match is found)
  const [entryKind, setEntryKind] = useState<'word' | 'sentence'>('word');
  const [pronunciationModeOverride, setPronunciationModeOverride] = useState<'auto' | 'manual_variant' | 'manual_meaning'>('auto');
  const [targetEntryCode, setTargetEntryCode] = useState<string | null>(null);

  // Separate Word & Sentence Fields
  const [wordEnglish, setWordEnglish] = useState('');
  const [wordRomanized, setWordRomanized] = useState('');
  const [wordMeitei, setWordMeitei] = useState('');
  const [meaning, setMeaning] = useState('');
  const [sentenceText, setSentenceText] = useState('');
  const [sentenceMeitei, setSentenceMeitei] = useState('');
  const [sentenceTranslation, setSentenceTranslation] = useState('');
  const [partOfSpeech, setPartOfSpeech] = useState('noun');
  const [dialect, setDialect] = useState('Imphal Central Standard');

  // Audio Recording / File / Waveform State
  const [audioDataUrl, setAudioDataUrl] = useState('');
  const [audioFileName, setAudioFileName] = useState('');
  const [audioMimeType, setAudioMimeType] = useState('audio/webm');
  const [audioDuration, setAudioDuration] = useState(0);
  const [audioMetrics, setAudioMetrics] = useState<AudioSignalMetrics | null>(null);
  const [staticPeaks, setStaticPeaks] = useState<number[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const [activeStream, setActiveStream] = useState<MediaStream | null>(null);
  const [recSec, setRecSec] = useState(0);

  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const recTimerRef = useRef<number | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const audioSectionRef = useRef<HTMLDivElement | null>(null);
  const meaningInputRef = useRef<HTMLTextAreaElement | null>(null);

  // Real-time DB Identification State
  const [identifying, setIdentifying] = useState(false);
  const [identifyError, setIdentifyError] = useState<string | null>(null);
  const [identResult, setIdentResult] = useState<IdentificationResponse | null>(null);

  // Searchable Corpus Browser State
  const [corpusQuery, setCorpusQuery] = useState('');
  const [corpusType, setCorpusType] = useState<'all' | 'words' | 'sentences'>('all');
  const [corpusLoading, setCorpusLoading] = useState(false);
  const [corpusWords, setCorpusWords] = useState<CorpusWordItem[]>([]);
  const [corpusSentences, setCorpusSentences] = useState<CorpusSentenceItem[]>([]);

  // Consent & Submit
  const [consent, setConsent] = useState({ ...CONTRIBUTION_CONSENT_DEFAULT });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    return () => {
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      activeStream?.getTracks().forEach(t => t.stop());
    };
  }, [activeStream]);

  // Fetch existing dictionary words & sentences for quick lookup + Record Audio buttons
  const fetchCorpus = useCallback(async (q: string, type: 'all' | 'words' | 'sentences') => {
    try {
      setCorpusLoading(true);
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      params.set('type', type);
      const res = await p5Fetch(`/api/rewards/corpus/search?${params.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      setCorpusWords(data.words || []);
      setCorpusSentences(data.sentences || []);
    } catch {
      // Non-fatal browser lookup failure
    } finally {
      setCorpusLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetchCorpus(corpusQuery, corpusType);
    }, 240);
    return () => window.clearTimeout(timer);
  }, [corpusQuery, corpusType, fetchCorpus]);

  const hasAnyText = Boolean(
    wordRomanized.trim() ||
    wordMeitei.trim() ||
    wordEnglish.trim() ||
    sentenceText.trim() ||
    sentenceMeitei.trim()
  );

  // Real-time DB-backed Three-Type Identification (debounced)
  useEffect(() => {
    if (!hasAnyText && !audioDataUrl) {
      setIdentResult(null);
      setIdentifyError(null);
      setIdentifying(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        setIdentifying(true);
        setIdentifyError(null);
        const res = await p5Fetch('/api/rewards/contributions/identify', {
          method: 'POST',
          body: JSON.stringify({
            wordRomanized: entryKind === 'word' ? wordRomanized : '',
            wordMeitei: entryKind === 'word' ? wordMeitei : '',
            wordEnglish: entryKind === 'word' ? wordEnglish : '',
            meaning: entryKind === 'word' ? meaning : '',
            sentenceText: entryKind === 'sentence' ? sentenceText : '',
            sentenceMeitei: entryKind === 'sentence' ? sentenceMeitei : '',
            sentenceTranslation: entryKind === 'sentence' ? sentenceTranslation : '',
            dialect,
            hasAudio: Boolean(audioDataUrl),
            audioBase64: audioDataUrl || undefined,
            audioDurationSec: audioMetrics?.durationSec || audioDuration || undefined,
            audioSilenceRatio: audioMetrics?.silenceRatio,
            audioNoiseFloorDb: audioMetrics?.noiseFloorDb,
            audioClippingDetected: audioMetrics?.clippingDetected,
          }),
        });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setIdentifyError(data.error || 'Could not verify against database.');
          return;
        }
        setIdentResult(data);
      } catch {
        if (!cancelled) setIdentifyError('Database check temporarily unavailable.');
      } finally {
        if (!cancelled) setIdentifying(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    entryKind,
    wordRomanized,
    wordMeitei,
    wordEnglish,
    meaning,
    sentenceText,
    sentenceMeitei,
    sentenceTranslation,
    dialect,
    audioDataUrl,
    audioDuration,
    audioMetrics,
    hasAnyText,
  ]);

  const readFileWithAnalysis = async (file: File) => {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read audio file.'));
      reader.readAsDataURL(file);
    });
    const { metrics, peaks } = await analyzeAudioBlob(file);
    setAudioDataUrl(dataUrl);
    setAudioFileName(file.name);
    setAudioMimeType(file.type || 'audio/webm');
    setAudioDuration(metrics.durationSec);
    setAudioMetrics(metrics);
    setStaticPeaks(peaks);
  };

  const handleToggleRecord = async () => {
    if (isRecording) {
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      mediaRecRef.current?.stop();
      setIsRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      setActiveStream(stream);
      const rec = new MediaRecorder(stream);
      mediaRecRef.current = rec;
      recChunksRef.current = [];
      rec.ondataavailable = ev => {
        if (ev.data.size > 0) recChunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        const mime = rec.mimeType || 'audio/webm';
        const blob = new Blob(recChunksRef.current, { type: mime });
        const file = new File([blob], `contrib_rec_${Date.now()}.webm`, { type: mime });
        await readFileWithAnalysis(file);
        stream.getTracks().forEach(t => t.stop());
        setActiveStream(null);
      };
      rec.start();
      setRecSec(0);
      setIsRecording(true);
      recTimerRef.current = window.setInterval(() => {
        setRecSec(s => Number((s + 0.1).toFixed(1)));
      }, 100);
    } catch {
      onNotify('Microphone access unavailable; please upload an audio file instead.', true);
    }
  };

  const handleClearAudio = () => {
    setAudioDataUrl('');
    setAudioFileName('');
    setAudioDuration(0);
    setAudioMetrics(null);
    setStaticPeaks([]);
  };

  const handleResetForm = () => {
    setWordEnglish('');
    setWordRomanized('');
    setWordMeitei('');
    setMeaning('');
    setSentenceText('');
    setSentenceMeitei('');
    setSentenceTranslation('');
    setTargetEntryCode(null);
    setPronunciationModeOverride('auto');
    handleClearAudio();
    setIdentResult(null);
  };

  // Dedicated "Record Audio" button on any existing dictionary word or sentence
  const handleRecordForExistingWord = (item: CorpusWordItem) => {
    setEntryKind('word');
    setWordRomanized(item.romanized || '');
    setWordMeitei(item.meitei || romanToMeiteiMayek(item.romanized || ''));
    setWordEnglish(item.english || '');
    setMeaning(item.meaning || item.english || '');
    setPartOfSpeech(item.partOfSpeech || 'noun');
    setDialect(item.dialect || 'Imphal Central Standard');
    setTargetEntryCode(item.code);
    setPronunciationModeOverride('auto');
    handleClearAudio();
    audioSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    onNotify(`Loaded "${item.romanized || item.meitei}" in Add Pronunciation mode. Record or upload your voice below.`);
  };

  const handleRecordForExistingSentence = (item: CorpusSentenceItem) => {
    setEntryKind('sentence');
    setSentenceText(item.text || '');
    setSentenceMeitei(item.meitei || romanToMeiteiMayek(item.text || ''));
    setSentenceTranslation(item.translation || '');
    setDialect(item.dialect || 'Imphal Central Standard');
    setTargetEntryCode(item.code);
    setPronunciationModeOverride('auto');
    handleClearAudio();
    audioSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    onNotify(`Loaded sentence ${item.code} in Add Pronunciation mode. Record or upload your voice below.`);
  };

  // Auto-switch into "Add Pronunciation Mode" when exact match is found in DB
  const wordMatchExact =
    entryKind === 'word' && identResult?.wordResult?.statusCode === 'EXISTING_WORD';
  const sentenceMatchExact =
    entryKind === 'sentence' && identResult?.sentenceResult?.statusCode === 'EXISTING_SENTENCE';
  const isAddPronunciationMode =
    pronunciationModeOverride === 'auto' && (wordMatchExact || sentenceMatchExact);

  const matchedWord = identResult?.wordResult?.matchedEntry || null;
  const matchedSentence = identResult?.sentenceResult?.matchedSentence || null;

  const decision = identResult?.decision || null;
  const pointToInrRate = identResult?.pointToInrRate ?? globalConfig?.pointToInrRate ?? 0.1;
  const proposedPoints = decision?.isDuplicate ? 0 : (decision?.proposedRewardPoints ?? 0);
  const estimatedInr = proposedPoints * pointToInrRate;
  const isExactAudioDup = identResult?.audioResult?.statusCode === 'EXACT_AUDIO_DUPLICATE';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authenticated) {
      onRequireSignIn();
      return;
    }

    if (!hasAnyText && !audioDataUrl) {
      onNotify('Please enter a Manipuri word or sentence, or attach pronunciation audio.', true);
      return;
    }
    if (!hasAnyText && audioDataUrl) {
      onNotify('Please provide the associated word or sentence text along with your audio.', true);
      return;
    }
    if (isAddPronunciationMode && !audioDataUrl) {
      onNotify('This entry already exists. Record or upload pronunciation audio to earn an audio reward, or choose Dialect Variant / New Meaning.', true);
      audioSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    setSubmitting(true);
    try {
      const resolvedType =
        entryKind === 'sentence'
          ? audioDataUrl
            ? 'sentence_audio'
            : 'sentence'
          : isAddPronunciationMode && audioDataUrl
            ? 'word_audio'
            : identResult?.wordResult?.statusCode === 'DIALECT_VARIATION' || pronunciationModeOverride === 'manual_variant'
              ? 'dialect_variation'
              : wordMeitei && !wordRomanized
                ? 'word_meitei'
                : 'word_romanized';

      const payload = {
        contributionType: resolvedType,
        script: (entryKind === 'word' ? wordMeitei : sentenceMeitei) ? 'meitei_mayek' : 'romanized',
        wordEnglish: entryKind === 'word' ? wordEnglish : '',
        wordRomanized:
          entryKind === 'word'
            ? wordRomanized || meiteiMayekToRoman(wordMeitei)
            : '',
        wordMeitei:
          entryKind === 'word'
            ? wordMeitei || romanToMeiteiMayek(wordRomanized)
            : sentenceMeitei || romanToMeiteiMayek(sentenceText),
        meaning: entryKind === 'word' ? meaning || wordEnglish : '',
        sentenceText:
          entryKind === 'sentence'
            ? sentenceText || meiteiMayekToRoman(sentenceMeitei)
            : '',
        sentenceMeitei:
          entryKind === 'sentence'
            ? sentenceMeitei || romanToMeiteiMayek(sentenceText)
            : '',
        sentenceTranslation: entryKind === 'sentence' ? sentenceTranslation : '',
        partOfSpeech: entryKind === 'sentence' ? 'sentence' : partOfSpeech,
        dialect,
        targetEntryCode: targetEntryCode || matchedWord?.code || matchedSentence?.code || null,
        consent,
        audioBase64: audioDataUrl || undefined,
        audioMimeType: audioDataUrl ? audioMimeType : undefined,
        audioFilename: audioFileName || undefined,
        audioDurationSec: audioMetrics?.durationSec || audioDuration || undefined,
      };

      const res = await p5Fetch('/api/rewards/contributions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Submission failed.', true);
        return;
      }

      const pts = data.estimatedPendingPoints ?? 0;
      const combined = data.identification?.decision?.combinedStatus || '';
      onNotify(
        `Submitted ${data.contribution.contributionCode}${combined ? ` [${combined}]` : ''} — ${pts} pts pending admin approval.`
      );
      handleResetForm();
      fetchCorpus(corpusQuery, corpusType);
      onSubmitted();
    } catch (err: any) {
      onNotify(err?.message || 'Error submitting contribution.', true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Main Unified Studio Card */}
      <div className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5 sm:p-6 space-y-5 shadow-[0_12px_36px_-22px_rgba(41,134,204,0.22)]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#142333] dark:text-white flex items-center gap-2">
              <Sparkles size={18} className="text-[#32A0F2]" />
              Contribute (Words, Sentences & Audio)
            </h2>
            <p className="text-[#5E7B96] dark:text-[#9CB7D1] mt-0.5">
              Live database identification checks your word, sentence, and voice recording separately before you submit.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full bg-[#EAF6FF] dark:bg-[#172A44] p-0.5 border border-[#CBE6F8] dark:border-[#243E5F]">
              <button
                type="button"
                onClick={() => {
                  setEntryKind('word');
                  setPronunciationModeOverride('auto');
                }}
                className={`px-3 py-1.5 rounded-full font-semibold transition-all ${
                  entryKind === 'word'
                    ? 'bg-white dark:bg-[#32A0F2] text-[#142333] dark:text-white shadow-xs'
                    : 'text-[#4D657C] dark:text-[#9CB7D1]'
                }`}
              >
                Word
              </button>
              <button
                type="button"
                onClick={() => {
                  setEntryKind('sentence');
                  setPronunciationModeOverride('auto');
                }}
                className={`px-3 py-1.5 rounded-full font-semibold transition-all ${
                  entryKind === 'sentence'
                    ? 'bg-white dark:bg-[#32A0F2] text-[#142333] dark:text-white shadow-xs'
                    : 'text-[#4D657C] dark:text-[#9CB7D1]'
                }`}
              >
                Sentence
              </button>
            </div>
            <button
              type="button"
              onClick={onOpenKeyboard}
              className="px-3.5 py-2 rounded-full bg-[#EAF6FF] dark:bg-[#172A44] hover:bg-[#D8EEFE] dark:hover:bg-[#1E3759] text-[#1A73C7] dark:text-[#7ED0FF] font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Keyboard size={14} />
              <span>Mayek Keyboard</span>
            </button>
            {(hasAnyText || audioDataUrl) && (
              <button
                type="button"
                onClick={handleResetForm}
                className="px-3 py-2 rounded-full border border-[#D9ECF8] dark:border-[#213652] text-[#5E7B96] hover:text-[#142333] dark:hover:text-white font-semibold inline-flex items-center gap-1"
              >
                <RefreshCw size={13} /> Clear
              </button>
            )}
          </div>
        </div>

        {/* AUTO-SWITCHED ADD PRONUNCIATION MODE BANNER */}
        {isAddPronunciationMode && (
          <div
            data-testid="add-pronunciation-banner"
            className="rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="space-y-1">
              <div className="font-bold text-sky-900 dark:text-sky-100 flex items-center gap-2 text-xs sm:text-sm">
                <Mic size={16} className="text-[#32A0F2]" />
                Add Pronunciation Mode — Existing Entry Detected
              </div>
              <p className="text-sky-800/90 dark:text-sky-200/90">
                {matchedWord
                  ? `"${matchedWord.romanized || matchedWord.meitei}" (${matchedWord.code}) is already in the database. Record or upload a fresh pronunciation to earn the audio reward (${identResult?.rewardRates?.wordAudioOnlyPoints ?? 10} pts).`
                  : matchedSentence
                    ? `Sentence ${matchedSentence.code} is already in the corpus. Record or upload a fresh pronunciation to earn the sentence audio reward (${identResult?.rewardRates?.sentenceAudioOnlyPoints ?? 15} pts).`
                    : 'This entry already exists. Add a new voice recording below.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                onClick={() => audioSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                className="px-3 py-1.5 rounded-full bg-[#32A0F2] text-white font-semibold inline-flex items-center gap-1"
              >
                <Mic size={13} /> Go to Recorder
              </button>
              <button
                type="button"
                onClick={() => {
                  setPronunciationModeOverride('manual_variant');
                  onNotify('Switched to Dialect Variant submission. Select a different dialect region below.');
                }}
                className="px-3 py-1.5 rounded-full border border-sky-300 dark:border-sky-700 text-sky-800 dark:text-sky-200 font-semibold"
              >
                Submit Dialect Variant
              </button>
              <button
                type="button"
                onClick={() => {
                  setPronunciationModeOverride('manual_meaning');
                  meaningInputRef.current?.focus();
                }}
                className="px-3 py-1.5 rounded-full border border-sky-300 dark:border-sky-700 text-sky-800 dark:text-sky-200 font-semibold"
              >
                New Meaning / Translation
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* WORD FIELDS */}
          {entryKind === 'word' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <label className="block space-y-1">
                  <span className="font-semibold text-[#142333] dark:text-white">Romanized Manipuri Word</span>
                  <input
                    type="text"
                    value={wordRomanized}
                    onChange={e => {
                      const rom = e.target.value;
                      setWordRomanized(rom);
                      setPronunciationModeOverride('auto');
                      if (rom && !wordMeitei) setWordMeitei(romanToMeiteiMayek(rom));
                    }}
                    placeholder="e.g. Ishing"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] focus:outline-none focus:ring-2 focus:ring-[#32A0F2]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold text-[#142333] dark:text-white">Meitei Mayek Script</span>
                  <input
                    type="text"
                    value={wordMeitei}
                    onChange={e => {
                      const mayek = e.target.value;
                      setWordMeitei(mayek);
                      setPronunciationModeOverride('auto');
                      if (mayek && !wordRomanized) setWordRomanized(meiteiMayekToRoman(mayek));
                    }}
                    placeholder="e.g. ꯏꯁꯤꯡ"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] font-meetei text-sm focus:outline-none focus:ring-2 focus:ring-[#32A0F2]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold text-[#142333] dark:text-white">English Gloss Term</span>
                  <input
                    type="text"
                    value={wordEnglish}
                    onChange={e => setWordEnglish(e.target.value)}
                    placeholder="e.g. Water"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] focus:outline-none focus:ring-2 focus:ring-[#32A0F2]"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-[1.5fr_1fr] gap-4">
                <label className="block space-y-1">
                  <span className="font-semibold text-[#142333] dark:text-white">Meaning / Definition</span>
                  <textarea
                    ref={meaningInputRef}
                    rows={2}
                    value={meaning}
                    onChange={e => setMeaning(e.target.value)}
                    placeholder="Clear dictionary definition or cultural usage note..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] focus:outline-none focus:ring-2 focus:ring-[#32A0F2]"
                  />
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="font-semibold text-[#142333] dark:text-white">Part of Speech</span>
                    <select
                      value={partOfSpeech}
                      onChange={e => setPartOfSpeech(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                    >
                      <option value="noun">Noun</option>
                      <option value="verb">Verb</option>
                      <option value="adjective">Adjective</option>
                      <option value="adverb">Adverb</option>
                      <option value="pronoun">Pronoun</option>
                      <option value="interjection">Interjection</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="font-semibold text-[#142333] dark:text-white">Dialect Region</span>
                    <select
                      value={dialect}
                      onChange={e => setDialect(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                    >
                      {MANIPURI_DIALECTS.map(d => (
                        <option key={d.id} value={d.name}>{d.name}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            </div>
          ) : (
            /* SENTENCE FIELDS */
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="block space-y-1">
                  <span className="font-semibold text-[#142333] dark:text-white">Manipuri Sentence (Romanized)</span>
                  <textarea
                    rows={2}
                    value={sentenceText}
                    onChange={e => {
                      const val = e.target.value;
                      setSentenceText(val);
                      setPronunciationModeOverride('auto');
                      if (val && !sentenceMeitei) setSentenceMeitei(romanToMeiteiMayek(val));
                    }}
                    placeholder="e.g. Eihak Manipurda leijei."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] focus:outline-none focus:ring-2 focus:ring-[#32A0F2]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold text-[#142333] dark:text-white">Meitei Mayek Sentence</span>
                  <textarea
                    rows={2}
                    value={sentenceMeitei}
                    onChange={e => {
                      const val = e.target.value;
                      setSentenceMeitei(val);
                      setPronunciationModeOverride('auto');
                      if (val && !sentenceText) setSentenceText(meiteiMayekToRoman(val));
                    }}
                    placeholder="e.g. ꯑꯩꯍꯥꯛ ꯃꯅꯤꯄꯨꯔꯗ ꯂꯩꯖꯩ."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] font-meetei text-sm focus:outline-none focus:ring-2 focus:ring-[#32A0F2]"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-[1.5fr_1fr] gap-4">
                <label className="block space-y-1">
                  <span className="font-semibold text-[#142333] dark:text-white">English Translation</span>
                  <textarea
                    ref={meaningInputRef}
                    rows={2}
                    value={sentenceTranslation}
                    onChange={e => setSentenceTranslation(e.target.value)}
                    placeholder="e.g. I reside in Manipur."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] focus:outline-none focus:ring-2 focus:ring-[#32A0F2]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold text-[#142333] dark:text-white">Dialect Region</span>
                  <select
                    value={dialect}
                    onChange={e => setDialect(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                  >
                    {MANIPURI_DIALECTS.map(d => (
                      <option key={d.id} value={d.name}>{d.name}</option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          )}

          {/* AUDIO RECORDER + REAL-TIME WAVEFORM & LOUDNESS METER */}
          <div
            ref={audioSectionRef}
            className={`p-4 rounded-2xl border space-y-3 transition-colors ${
              isAddPronunciationMode
                ? 'bg-sky-50/80 dark:bg-sky-950/30 border-[#32A0F2] ring-1 ring-[#32A0F2]/30'
                : 'bg-[#F2FAFF] dark:bg-[#0E1A2D] border-[#D9ECF8] dark:border-[#213652]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold flex items-center gap-2 text-[#142333] dark:text-white">
                <Mic size={15} className="text-[#32A0F2]" />
                <span>
                  {isAddPronunciationMode
                    ? 'Record New Pronunciation Audio (Primary Action)'
                    : 'Pronunciation Audio Recording (Optional)'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {audioDataUrl && !isRecording && (
                  <button
                    type="button"
                    onClick={handleClearAudio}
                    className="px-2.5 py-1.5 rounded-full border border-[#D9ECF8] dark:border-[#213652] text-[#5E7B96] hover:text-red-600 font-semibold inline-flex items-center gap-1"
                  >
                    <X size={12} /> Remove
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleToggleRecord}
                  className={`px-3.5 py-1.5 rounded-full font-bold flex items-center gap-1.5 transition-colors ${
                    isRecording
                      ? 'bg-red-600 text-white animate-pulse'
                      : 'bg-[#32A0F2] text-white hover:bg-[#1A73C7]'
                  }`}
                >
                  {isRecording ? <Square size={12} fill="white" /> : <Mic size={13} />}
                  <span>{isRecording ? `Stop (${recSec.toFixed(1)}s)` : 'Record Voice'}</span>
                </button>
              </div>
            </div>

            <AudioWaveformMeter
              stream={activeStream}
              isRecording={isRecording}
              staticPeaks={staticPeaks}
              metrics={audioMetrics}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-[#32A0F2] bg-white dark:bg-[#122036] cursor-pointer font-semibold text-[#1A73C7] dark:text-[#7ED0FF]">
                <Upload size={14} />
                <span className="truncate">
                  {audioFileName ? `Attached: ${audioFileName}` : 'Upload Audio File (WAV, MP3, WebM, FLAC)'}
                </span>
                <input
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={async e => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      await readFileWithAnalysis(file);
                    } catch {
                      onNotify('Could not decode audio file.', true);
                    }
                  }}
                />
              </label>
              {audioDataUrl && (
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-emerald-600 flex items-center gap-1">
                    <Volume2 size={13} />
                    <span>Preview Ready ({audioDuration.toFixed(1)}s)</span>
                  </div>
                  <audio controls src={audioDataUrl} className="w-full h-8" />
                </div>
              )}
            </div>
          </div>

          {/* THREE INDEPENDENT LIVE DATABASE IDENTIFICATION CARDS */}
          <div className="space-y-3" data-testid="three-type-id-panel">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-[#142333] dark:text-white flex items-center gap-2">
                {identifying ? (
                  <Loader2 size={14} className="animate-spin text-[#32A0F2]" />
                ) : (
                  <CheckCircle2 size={14} className="text-[#32A0F2]" />
                )}
                <span>Live Database Identification (3 Independent Engines)</span>
              </div>
              {decision && (
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    data-testid="combined-status-badge"
                    className={`px-2.5 py-1 rounded-full border font-mono text-[10px] font-bold ${
                      decision.isDuplicate ? TONE_CLASSES.red : TONE_CLASSES.green
                    }`}
                  >
                    {decision.combinedStatus}
                  </span>
                  <span className="font-mono font-bold text-[#1A73C7] dark:text-[#7ED0FF]">
                    {proposedPoints} pts ({formatInr(estimatedInr)}) ·{' '}
                    <span className="text-amber-600">PENDING Approval</span>
                  </span>
                </div>
              )}
            </div>

            {identifyError && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 flex items-center gap-2">
                <AlertTriangle size={14} /> {identifyError}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* 1. WORD IDENTIFICATION CARD */}
              <div className="rounded-2xl border border-[#D9ECF8] dark:border-[#213652] bg-[#FAFDFE] dark:bg-[#0D192B] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#142333] dark:text-white flex items-center gap-1.5">
                    <BookOpen size={13} className="text-[#32A0F2]" /> Word Status
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full border font-mono text-[10px] font-bold ${
                      TONE_CLASSES[getStatusBadgeTone(identResult?.wordResult?.statusCode)]
                    }`}
                  >
                    {entryKind === 'word' && identResult?.wordResult
                      ? identResult.wordResult.statusCode
                      : 'IDLE'}
                  </span>
                </div>
                <p className="text-[11px] text-[#5E7B96] dark:text-[#9CB7D1]">
                  {entryKind === 'word' && identResult?.wordResult
                    ? identResult.wordResult.explanation
                    : 'Type a Romanized or Meitei Mayek word to check approved, pending, and archived entries.'}
                </p>
                {entryKind === 'word' && matchedWord && (
                  <div className="p-2.5 rounded-xl bg-white dark:bg-[#122036] border border-[#E6F3FC] dark:border-[#213652] space-y-0.5 text-[11px]">
                    <div className="font-bold text-[#142333] dark:text-white flex justify-between gap-2">
                      <span>{matchedWord.romanized}</span>
                      <span className="font-mono text-[10px] text-[#5E7B96]">{matchedWord.code}</span>
                    </div>
                    {matchedWord.meitei && <div className="font-meetei text-[#1A73C7]">{matchedWord.meitei}</div>}
                    <div className="text-[#5E7B96]">{matchedWord.english} — {matchedWord.meaning}</div>
                    <div className="text-[10px] font-mono text-[#5E7B96]">
                      Dialect: {matchedWord.dialect} · Match {Math.round((identResult?.wordResult?.similarityScore || 0) * 100)}%
                    </div>
                  </div>
                )}
              </div>

              {/* 2. SENTENCE IDENTIFICATION CARD */}
              <div className="rounded-2xl border border-[#D9ECF8] dark:border-[#213652] bg-[#FAFDFE] dark:bg-[#0D192B] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#142333] dark:text-white flex items-center gap-1.5">
                    <MessageSquareText size={13} className="text-[#32A0F2]" /> Sentence Status
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full border font-mono text-[10px] font-bold ${
                      TONE_CLASSES[getStatusBadgeTone(identResult?.sentenceResult?.statusCode)]
                    }`}
                  >
                    {entryKind === 'sentence' && identResult?.sentenceResult
                      ? identResult.sentenceResult.statusCode
                      : 'IDLE'}
                  </span>
                </div>
                <p className="text-[11px] text-[#5E7B96] dark:text-[#9CB7D1]">
                  {entryKind === 'sentence' && identResult?.sentenceResult
                    ? identResult.sentenceResult.explanation
                    : 'Switch to Sentence mode to check approved corpus sentences, Meitei Mayek text, and translations.'}
                </p>
                {entryKind === 'sentence' && matchedSentence && (
                  <div className="p-2.5 rounded-xl bg-white dark:bg-[#122036] border border-[#E6F3FC] dark:border-[#213652] space-y-0.5 text-[11px]">
                    <div className="font-bold text-[#142333] dark:text-white flex justify-between gap-2">
                      <span className="truncate">{matchedSentence.text}</span>
                      <span className="font-mono text-[10px] text-[#5E7B96] shrink-0">{matchedSentence.code}</span>
                    </div>
                    {matchedSentence.meitei && <div className="font-meetei text-[#1A73C7]">{matchedSentence.meitei}</div>}
                    <div className="text-[#5E7B96]">{matchedSentence.translation}</div>
                    <div className="text-[10px] font-mono text-[#5E7B96]">
                      Dialect: {matchedSentence.dialect} · Match {Math.round((identResult?.sentenceResult?.similarityScore || 0) * 100)}%
                    </div>
                  </div>
                )}
              </div>

              {/* 3. VOICE / AUDIO IDENTIFICATION CARD */}
              <div className="rounded-2xl border border-[#D9ECF8] dark:border-[#213652] bg-[#FAFDFE] dark:bg-[#0D192B] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#142333] dark:text-white flex items-center gap-1.5">
                    <AudioLines size={13} className="text-[#32A0F2]" /> Voice Recording Status
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full border font-mono text-[10px] font-bold ${
                      TONE_CLASSES[getStatusBadgeTone(identResult?.audioResult?.statusCode)]
                    }`}
                  >
                    {identResult?.audioResult ? identResult.audioResult.statusCode : audioDataUrl ? 'CHECKING' : 'NO AUDIO'}
                  </span>
                </div>
                <p className="text-[11px] text-[#5E7B96] dark:text-[#9CB7D1]">
                  {identResult?.audioResult
                    ? identResult.audioResult.explanation
                    : 'Record or upload audio to check SHA-256 duplicates, acoustic similarity, silence, and clipping.'}
                </p>
                {audioDataUrl && (
                  <div className="p-2.5 rounded-xl bg-white dark:bg-[#122036] border border-[#E6F3FC] dark:border-[#213652] space-y-0.5 text-[10px] font-mono text-[#5E7B96]">
                    {identResult?.audioSha256Prefix && (
                      <div>SHA-256: {identResult.audioSha256Prefix}…</div>
                    )}
                    {identResult?.audioResult?.matchedRecord?.contributionCode && (
                      <div>Matched record: {identResult.audioResult.matchedRecord.contributionCode}</div>
                    )}
                    <div>Audio fingerprint checks duplicates only — never speaker identity.</div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Consent Checkboxes */}
          <div className="pt-2 border-t border-[#E6F3FC] dark:border-[#213652] grid grid-cols-1 md:grid-cols-2 gap-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={consent.publicDictionaryDisplay}
                onChange={e => setConsent({ ...consent, publicDictionaryDisplay: e.target.checked })}
                className="accent-[#32A0F2]"
              />
              <span>Allow verified public dictionary & corpus display</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={consent.aiModelTraining}
                onChange={e => setConsent({ ...consent, aiModelTraining: e.target.checked })}
                className="accent-[#32A0F2]"
              />
              <span>Allow inclusion in Manipuri AI language model training</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="text-[11px] text-[#5E7B96] dark:text-[#9CB7D1]">
              {isExactAudioDup
                ? 'Exact duplicate audio file detected — earns 0 points and cannot be rewarded twice.'
                : decision?.explanation || 'Enter text or select an existing entry below to begin.'}
            </div>
            <button
              type="submit"
              disabled={submitting || !hasAnyText || isExactAudioDup || (isAddPronunciationMode && !audioDataUrl)}
              className="px-6 py-2.5 rounded-full bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] text-white font-bold shadow-md hover:opacity-95 transition-opacity disabled:opacity-50 inline-flex items-center gap-2 whitespace-nowrap"
            >
              <CheckCircle2 size={15} />
              <span>
                {submitting
                  ? 'Submitting...'
                  : isAddPronunciationMode
                    ? audioDataUrl
                      ? `Submit Pronunciation (${proposedPoints} Pts Pending)`
                      : 'Attach Audio to Submit'
                    : `Submit Contribution (${proposedPoints} Pts Pending)`}
              </span>
            </button>
          </div>
        </form>
      </div>

      {/* SEARCHABLE EXISTING WORDS & SENTENCES WITH DEDICATED RECORD AUDIO BUTTONS */}
      <div className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#142333] dark:text-white flex items-center gap-2">
              <Search size={15} className="text-[#32A0F2]" />
              Browse Existing Words & Sentences (Add Pronunciation Audio)
            </h3>
            <p className="text-[11px] text-[#5E7B96] dark:text-[#9CB7D1]">
              Already in the dictionary? Click <strong>Record Audio</strong> on any entry to contribute a fresh voice sample.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#5E7B96]" />
              <input
                type="text"
                value={corpusQuery}
                onChange={e => setCorpusQuery(e.target.value)}
                placeholder="Search Manipuri or English..."
                aria-label="Search existing dictionary words and sentences"
                className="pl-8 pr-3 py-2 rounded-full border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] w-56 focus:outline-none focus:ring-2 focus:ring-[#32A0F2]"
              />
            </div>
            <select
              value={corpusType}
              onChange={e => setCorpusType(e.target.value as any)}
              aria-label="Filter corpus type"
              className="px-3 py-2 rounded-full border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
            >
              <option value="all">All</option>
              <option value="words">Words only</option>
              <option value="sentences">Sentences only</option>
            </select>
          </div>
        </div>

        {corpusLoading ? (
          <div className="py-6 text-center text-[#5E7B96] flex items-center justify-center gap-2">
            <Loader2 size={14} className="animate-spin" /> Searching database...
          </div>
        ) : corpusWords.length === 0 && corpusSentences.length === 0 ? (
          <div className="py-6 text-center text-[#5E7B96]">
            No matching words or sentences found. Submit it above as a brand-new contribution!
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[340px] overflow-y-auto pr-1">
            {corpusWords.map(w => (
              <div
                key={`w-${w.id}`}
                className="rounded-2xl border border-[#E6F3FC] dark:border-[#213652] bg-[#FAFDFE] dark:bg-[#0D192B] p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-bold text-[#142333] dark:text-white flex items-center gap-2 flex-wrap">
                    <span>{w.romanized}</span>
                    {w.meitei && <span className="font-meetei text-[#1A73C7]">{w.meitei}</span>}
                    <span className="font-mono text-[10px] text-[#5E7B96]">{w.code}</span>
                  </div>
                  <div className="text-[11px] text-[#5E7B96] truncate">
                    {w.english} · {w.meaning}
                  </div>
                  <div className="text-[10px] font-mono text-[#5E7B96]">
                    {w.dialect} · {w.audioCount} audio clip{w.audioCount === 1 ? '' : 's'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRecordForExistingWord(w)}
                  aria-label={`Record audio for ${w.romanized}`}
                  className="px-3 py-1.5 rounded-full bg-[#EAF6FF] dark:bg-[#172A44] hover:bg-[#32A0F2] hover:text-white text-[#1A73C7] dark:text-[#7ED0FF] font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  <Mic size={13} /> Record Audio
                </button>
              </div>
            ))}

            {corpusSentences.map(s => (
              <div
                key={`s-${s.id}`}
                className="rounded-2xl border border-[#E6F3FC] dark:border-[#213652] bg-[#FAFDFE] dark:bg-[#0D192B] p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-bold text-[#142333] dark:text-white flex items-center gap-2 flex-wrap">
                    <span className="truncate">{s.text}</span>
                    <span className="font-mono text-[10px] text-[#5E7B96] shrink-0">{s.code}</span>
                  </div>
                  {s.meitei && <div className="font-meetei text-[11px] text-[#1A73C7] truncate">{s.meitei}</div>}
                  <div className="text-[11px] text-[#5E7B96] truncate">{s.translation}</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRecordForExistingSentence(s)}
                  aria-label={`Record audio for sentence ${s.code}`}
                  className="px-3 py-1.5 rounded-full bg-[#EAF6FF] dark:bg-[#172A44] hover:bg-[#32A0F2] hover:text-white text-[#1A73C7] dark:text-[#7ED0FF] font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  <Mic size={13} /> Record Audio
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Subtle shortcut hint to history */}
      <div className="flex items-center justify-end text-[11px] text-[#5E7B96] gap-1">
        <span>All submitted contributions wait in review until approved by an administrator</span>
        <ArrowRight size={12} />
      </div>
    </div>
  );
};
