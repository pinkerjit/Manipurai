/**
 * SAYOL AI – Unified Contributor Contribution Studio with Automatic Identification
 * Automatically detects contribution type (WORD_ONLY, WORD_WITH_AUDIO, SENTENCE_ONLY,
 * SENTENCE_WITH_AUDIO, WORD_WITH_AUDIO_AND_TRANSLATION, SENTENCE_WITH_AUDIO_AND_TRANSLATION, etc.)
 * in real-time as users type or record audio, displaying estimated points pending admin approval.
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  BookPlus,
  Mic,
  Square,
  Volume2,
  CheckCircle2,
  AlertCircle,
  Keyboard,
  Sparkles,
  Upload,
  Layers,
  Cpu,
} from 'lucide-react';
import { MANIPURI_DIALECTS, meiteiMayekToRoman, romanToMeiteiMayek } from '../../utils/linguistics';
import { CONTRIBUTION_CONSENT_DEFAULT } from './RewardsTypes';

interface UnifiedContributionSectionProps {
  authenticated: boolean;
  onRequireSignIn: () => void;
  onOpenKeyboard: () => void;
  onSubmitted: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export const UnifiedContributionSection: React.FC<UnifiedContributionSectionProps> = ({
  authenticated,
  onRequireSignIn,
  onOpenKeyboard,
  onSubmitted,
  onNotify,
}) => {
  // Unified Input States
  const [inputText, setInputText] = useState('');
  const [wordEnglish, setWordEnglish] = useState('');
  const [wordRomanized, setWordRomanized] = useState('');
  const [wordMeitei, setWordMeitei] = useState('');
  const [meaning, setMeaning] = useState('');
  const [sentenceTranslation, setSentenceTranslation] = useState('');
  const [partOfSpeech, setPartOfSpeech] = useState('noun');
  const [dialect, setDialect] = useState('Imphal Central Standard');

  // Audio Recording / File State
  const [audioDataUrl, setAudioDataUrl] = useState('');
  const [audioFileName, setAudioFileName] = useState('');
  const [audioDuration, setAudioDuration] = useState(3.0);
  const [isRecording, setIsRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);

  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const recTimerRef = useRef<number | null>(null);
  const recChunksRef = useRef<Blob[]>([]);

  // Shared Consent
  const [consent, setConsent] = useState({ ...CONTRIBUTION_CONSENT_DEFAULT });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    return () => {
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
    };
  }, []);

  const readFileAsDataUrl = (file: File): Promise<{ dataUrl: string; duration: number }> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const objUrl = URL.createObjectURL(file);
        const probe = new Audio(objUrl);
        probe.onloadedmetadata = () => {
          const dur = Number.isFinite(probe.duration) && probe.duration > 0 ? Number(probe.duration.toFixed(1)) : 3.0;
          URL.revokeObjectURL(objUrl);
          resolve({ dataUrl, duration: dur });
        };
        probe.onerror = () => {
          URL.revokeObjectURL(objUrl);
          resolve({ dataUrl, duration: 3.0 });
        };
      };
      reader.onerror = () => reject(new Error('Could not read audio file.'));
      reader.readAsDataURL(file);
    });

  const handleToggleRecord = async () => {
    if (isRecording) {
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      mediaRecRef.current?.stop();
      setIsRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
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
        const { dataUrl, duration } = await readFileAsDataUrl(file);
        setAudioDataUrl(dataUrl);
        setAudioDuration(duration);
        setAudioFileName(file.name);
        stream.getTracks().forEach(t => t.stop());
      };
      rec.start();
      setRecSec(0);
      setIsRecording(true);
      recTimerRef.current = window.setInterval(() => {
        setRecSec(s => Number((s + 0.1).toFixed(1)));
      }, 100);
    } catch {
      onNotify('Microphone access unavailable; please upload an audio file.', true);
    }
  };

  // Real-time client classification preview
  const getComputedClassification = () => {
    const textVal = String(wordRomanized || wordMeitei || wordEnglish || inputText).trim();
    const meaningVal = String(meaning || wordEnglish).trim();
    const transVal = String(sentenceTranslation || '').trim();
    const hasAudio = Boolean(audioDataUrl);

    const isSentence = textVal.length > 25 || textVal.includes(' ') && textVal.split(/\s+/).length >= 3;
    const hasMeaning = Boolean(meaningVal);
    const hasTrans = Boolean(transVal || (hasMeaning && isSentence));

    if (!textVal && !hasAudio) {
      return { type: 'INCOMPLETE_SUBMISSION', points: 0, label: 'Incomplete Submission' };
    }

    if (isSentence) {
      if (hasAudio && (hasTrans || meaningVal)) {
        return { type: 'SENTENCE_WITH_AUDIO_AND_TRANSLATION', points: 30, label: 'Sentence with Audio & Translation' };
      }
      if (hasAudio) {
        return { type: 'SENTENCE_WITH_AUDIO', points: 30, label: 'Sentence with Pronunciation Audio' };
      }
      return { type: 'SENTENCE_ONLY', points: 15, label: 'Sentence with Meaning/Translation' };
    } else {
      if (hasAudio && hasMeaning) {
        return { type: 'WORD_WITH_AUDIO_AND_TRANSLATION', points: 20, label: 'Word with Meaning & Audio' };
      }
      if (hasAudio) {
        return { type: 'WORD_WITH_AUDIO', points: 20, label: 'Word with Pronunciation Audio' };
      }
      return { type: 'WORD_ONLY', points: 10, label: 'Word with Meaning' };
    }
  };

  const classification = getComputedClassification();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authenticated) {
      onRequireSignIn();
      return;
    }

    const primaryText = String(wordRomanized || wordMeitei || wordEnglish || inputText).trim();
    if (!primaryText && !audioDataUrl) {
      onNotify('Please provide contribution text or pronunciation audio.', true);
      return;
    }

    setSubmitting(true);
    try {
      const isSentence = primaryText.length > 25 || (primaryText.includes(' ') && primaryText.split(/\s+/).length >= 3);
      const endpointPayload = {
        contributionType: isSentence ? 'sentence' : 'word_romanized',
        script: wordMeitei ? 'meitei_mayek' : 'romanized',
        wordEnglish: wordEnglish || (!isSentence ? primaryText : ''),
        wordRomanized: wordRomanized || (!isSentence ? primaryText : romanToMeiteiMayek(wordMeitei)),
        wordMeitei: wordMeitei || (!isSentence ? romanToMeiteiMayek(primaryText) : ''),
        meaning: meaning || (!isSentence ? primaryText : ''),
        sentenceText: isSentence ? primaryText : '',
        sentenceTranslation: sentenceTranslation || (isSentence ? primaryText : ''),
        partOfSpeech,
        dialect,
        consent,
        audioBase64: audioDataUrl || undefined,
        audioFilename: audioFileName || undefined,
        audioDurationSec: audioDuration,
      };

      const res = await fetch('/api/rewards/contributions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(endpointPayload),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Submission failed.', true);
        return;
      }

      onNotify(`Successfully submitted (${classification.label})! Earned ${data.estimatedPendingPoints || classification.points} pending points.`);
      // Reset form
      setInputText('');
      setWordEnglish('');
      setWordRomanized('');
      setWordMeitei('');
      setMeaning('');
      setSentenceTranslation('');
      setAudioDataUrl('');
      setAudioFileName('');
      onSubmitted();
    } catch (err: any) {
      onNotify(err?.message || 'Error submitting contribution.', true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-6 space-y-6 text-xs">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-[#142333] dark:text-white flex items-center gap-2">
            <Sparkles size={18} className="text-[#32A0F2]" />
            SAYOL AI – Unified Community Contribution Studio
          </h2>
          <p className="text-[#5E7B96] dark:text-[#9CB7D1] mt-0.5">
            Contribute words, sentences, meanings, translations, and audio pronunciations. SAYOL AI automatically identifies your contribution type and calculates rewards.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenKeyboard}
            className="px-3.5 py-2 rounded-xl bg-[#EAF6FF] dark:bg-[#172A44] hover:bg-[#D8EEFE] dark:hover:bg-[#1E3759] text-[#1A73C7] dark:text-[#7ED0FF] font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Keyboard size={15} />
            <span>Mayek Keyboard</span>
          </button>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5 pt-1">
        {/* Unified Input Fields */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="font-semibold block mb-1">English Word / Glossary Term</label>
            <input
              type="text"
              value={wordEnglish}
              onChange={e => setWordEnglish(e.target.value)}
              placeholder="e.g. Water or Greeting"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
            />
          </div>
          <div>
            <label className="font-semibold block mb-1">Romanized Manipuri</label>
            <input
              type="text"
              value={wordRomanized}
              onChange={e => {
                const rom = e.target.value;
                setWordRomanized(rom);
                if (rom && !wordMeitei) setWordMeitei(romanToMeiteiMayek(rom));
              }}
              placeholder="e.g. Ishing or Khurumjari"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
            />
          </div>
          <div>
            <label className="font-semibold block mb-1">Meitei Mayek (Script)</label>
            <input
              type="text"
              value={wordMeitei}
              onChange={e => {
                const mayek = e.target.value;
                setWordMeitei(mayek);
                if (mayek && !wordRomanized) setWordRomanized(meiteiMayekToRoman(mayek));
              }}
              placeholder="e.g. ꯏꯁꯤꯡ"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] font-meetei text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="font-semibold block mb-1">Meaning / Definition / Sentence Translation</label>
            <textarea
              rows={2}
              value={meaning || sentenceTranslation}
              onChange={e => {
                setMeaning(e.target.value);
                setSentenceTranslation(e.target.value);
              }}
              placeholder="Provide clear definition or English sentence translation..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold block mb-1">Part of Speech</label>
              <select
                value={partOfSpeech}
                onChange={e => setPartOfSpeech(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
              >
                <option value="noun">Noun</option>
                <option value="verb">Verb</option>
                <option value="adjective">Adjective</option>
                <option value="adverb">Adverb</option>
                <option value="sentence">Sentence / Phrase</option>
                <option value="pronoun">Pronoun</option>
                <option value="interjection">Interjection</option>
              </select>
            </div>
            <div>
              <label className="font-semibold block mb-1">Dialect Region</label>
              <select
                value={dialect}
                onChange={e => setDialect(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
              >
                {MANIPURI_DIALECTS.map(d => (
                  <option key={d.id} value={d.name}>{d.name}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Audio Recording / Upload Box */}
        <div className="p-4 rounded-2xl bg-[#F2FAFF] dark:bg-[#0E1A2D] border border-[#D9ECF8] dark:border-[#213652] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold flex items-center gap-2 text-xs">
              <Mic size={15} className="text-[#32A0F2]" />
              <span>Pronunciation Audio Recording (Optional Sound)</span>
            </span>
            <button
              type="button"
              onClick={handleToggleRecord}
              className={`px-3.5 py-1.5 rounded-xl font-bold flex items-center gap-1.5 text-xs transition-colors ${
                isRecording
                  ? 'bg-red-600 text-white animate-pulse'
                  : 'bg-white dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] text-[#142333] dark:text-white hover:bg-[#EAF6FF]'
              }`}
            >
              {isRecording ? <Square size={13} fill="white" /> : <Mic size={13} />}
              <span>{isRecording ? `Stop (${recSec.toFixed(1)}s)` : 'Record Voice'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-[#32A0F2] bg-white dark:bg-[#122036] cursor-pointer font-semibold text-[#1A73C7] dark:text-[#7ED0FF] text-xs">
              <Upload size={14} />
              <span className="truncate">
                {audioFileName ? `Attached: ${audioFileName}` : 'Choose Audio File (WAV, MP3, WebM)'}
              </span>
              <input
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={async e => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const { dataUrl, duration } = await readFileAsDataUrl(file);
                  setAudioDataUrl(dataUrl);
                  setAudioDuration(duration);
                  setAudioFileName(file.name);
                }}
              />
            </label>
            {audioDataUrl && (
              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-emerald-600 flex items-center gap-1">
                  <Volume2 size={13} />
                  <span>Audio Ready ({audioDuration.toFixed(1)}s)</span>
                </div>
                <audio controls src={audioDataUrl} className="w-full h-7" />
              </div>
            )}
          </div>
        </div>

        {/* Real-time AI Classification & Reward Preview Box */}
        <div className="p-4 rounded-2xl bg-gradient-to-r from-[#F0F9FF] to-[#E2F4FF] dark:from-[#0E1A2D] dark:to-[#172B47] border border-[#CBE6F8] dark:border-[#243E5F] flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#32A0F2] text-white flex items-center justify-center shadow-sm shrink-0">
              <Cpu size={20} />
            </div>
            <div>
              <div className="text-[11px] font-semibold text-[#5E7B96] dark:text-[#8FB0CE]">
                SAYOL AI Automatic Classification & Points Engine
              </div>
              <div className="font-bold text-sm text-[#142333] dark:text-white flex items-center gap-2">
                <span>{classification.label}</span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 text-[10px] font-mono">
                  {classification.type}
                </span>
              </div>
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="font-mono text-base font-extrabold text-[#1A73C7] dark:text-[#7ED0FF]">
              {classification.points} Points
            </div>
            <div className="text-[10px] text-[#5E7B96] dark:text-[#9CB7D1]">
              Estimated Reward · <span className="text-amber-600 font-semibold">PENDING Admin Approval</span>
            </div>
          </div>
        </div>

        {/* Shared Consent Checkboxes */}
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

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={submitting || classification.type === 'INCOMPLETE_SUBMISSION'}
            className="px-6 py-3 rounded-full bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] text-white font-bold shadow-md hover:opacity-95 transition-opacity disabled:opacity-50 flex items-center gap-2"
          >
            <CheckCircle2 size={16} />
            <span>{submitting ? 'Submitting...' : `Submit Contribution (${classification.points} Pts Pending)`}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
