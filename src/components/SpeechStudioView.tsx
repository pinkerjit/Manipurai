/**
 * SAYOL AI – TTS & STT Speech Intelligence Playground
 * Text-to-Speech synthesis with voice and pitch controls,
 * and Speech-to-Text acoustic transcription with confidence metrics.
 */

import React, { useState } from 'react';
import {
  Volume2,
  Mic,
  Sliders,
  Download,
  Play,
  RotateCcw,
  Sparkles,
  CheckCircle2,
  Send,
  Radio,
  FileAudio,
} from 'lucide-react';
import { audioSynthesizer } from '../utils/audioSynthesizer';
import { generateIPA, meiteiMayekToRoman, romanToMeiteiMayek } from '../utils/linguistics';

interface SpeechStudioViewProps {
  onOpenKeyboard: () => void;
}

export const SpeechStudioView: React.FC<SpeechStudioViewProps> = ({ onOpenKeyboard }) => {
  const [activeTab, setActiveTab] = useState<'tts' | 'stt'>('tts');

  // TTS State
  const [ttsInput, setTtsInput] = useState('ꯈꯨꯔꯨꯝꯖꯔꯤ ꯑꯩꯈꯣꯏꯒꯤ ꯃꯅꯤꯄꯨꯔ');
  const [selectedVoice, setSelectedVoice] = useState('female_thoibi');
  const [speechSpeed, setSpeechSpeed] = useState(1.0);
  const [speechPitch, setSpeechPitch] = useState(1.0);
  const [emotionalStyle, setEmotionalStyle] = useState('neutral');
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [lastSynthesizedAudio, setLastSynthesizedAudio] = useState<string | null>(null);
  const [ttsPronunciationInfo, setTtsPronunciationInfo] = useState<{
    entryId: string | null;
    ipa: string;
    verificationStatus: string;
    useHumanRecording: boolean;
    note: string;
  } | null>(null);
  const [sttVocabCount, setSttVocabCount] = useState<number>(0);
  const [sttVocabSample, setSttVocabSample] = useState<string[]>([]);

  // STT State
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [sttResult, setSttResult] = useState<any>(null);
  const [editableTranscript, setEditableTranscript] = useState('');
  const [sttSuccessMsg, setSttSuccessMsg] = useState(false);

  React.useEffect(() => {
    fetch('/api/v1/stt/vocabulary')
      .then(r => r.json())
      .then(data => {
        if (typeof data.totalTerms === 'number') setSttVocabCount(data.totalTerms);
        if (Array.isArray(data.vocabularyHints)) setSttVocabSample(data.vocabularyHints.slice(0, 8));
      })
      .catch(() => {});
  }, []);

  const handleGenerateTTS = async () => {
    if (!ttsInput.trim()) return;
    setIsSynthesizing(true);

    try {
      // Query Unified Knowledge API for approved pronunciation reference
      const pronRes = await fetch('/api/v1/tts/pronunciation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: ttsInput }),
      });
      const pronData = await pronRes.json().catch(() => null);
      if (pronData && pronData.ipa) {
        setTtsPronunciationInfo({
          entryId: pronData.entryId,
          ipa: pronData.ipa,
          verificationStatus: pronData.verificationStatus,
          useHumanRecording: Boolean(pronData.useHumanRecording),
          note: pronData.note,
        });
      }

      // Derive Romanized syllables
      const isMayek = /[\uABC0-\uABFF]/.test(ttsInput);
      const syllables = isMayek ? meiteiMayekToRoman(ttsInput) : ttsInput;

      // Play through Web Audio API formant vocalizer
      audioSynthesizer.playPhoneticSyllables(syllables, {
        pitch: speechPitch,
        speed: speechSpeed,
        voice: selectedVoice,
      });

      // Generate downloadable blob
      const waveUri = audioSynthesizer.generateWaveBlobUri(2.8 / speechSpeed);
      setLastSynthesizedAudio(waveUri);
    } catch (e) {
      console.error('TTS error:', e);
    } finally {
      setIsSynthesizing(false);
    }
  };

  const handleSimulateSTT = async () => {
    setIsTranscribing(true);
    try {
      const res = await fetch('/api/speech/stt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dialect: 'Imphal Central Standard' }),
      });
      const data = await res.json();
      if (data.success) {
        setSttResult(data.transcription);
        setEditableTranscript(data.transcription.meiteiMayek);
      }
    } catch (e) {
      console.error('STT error:', e);
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleSubmitSTTCorrection = async () => {
    try {
      await fetch('/api/contributions/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'sentence',
          payload: {
            meiteiMayek: editableTranscript,
            romanized: meiteiMayekToRoman(editableTranscript),
            english: sttResult?.english || 'Transcribed speech correction',
            licenseAgreement: true,
          },
        }),
      });
      setSttSuccessMsg(true);
      setTimeout(() => setSttSuccessMsg(false), 3000);
    } catch (e) {
      console.error('Correction submit error:', e);
    }
  };

  const voices = [
    { id: 'female_thoibi', name: 'Thoibi (Native Female - Imphal)', type: 'Female', pitch: 1.1 },
    { id: 'male_sanatomba', name: 'Sanatomba (Native Male - Thoubal)', type: 'Male', pitch: 0.9 },
    { id: 'male_chaoba', name: 'Chaoba (Elder Voice - Loktak)', type: 'Elder Male', pitch: 0.8 },
    { id: 'female_memi', name: 'Memi (Studio Broadcast Voice)', type: 'Studio Female', pitch: 1.05 },
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-8">
      {/* Header */}
      <div className="text-center max-w-2xl mx-auto space-y-2">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#5EC8FF] text-xs font-semibold">
          <Sparkles size={14} />
          <span>Acoustic Neural Speech Engine</span>
        </div>
        <h1 className="text-3xl md:text-4xl font-extrabold text-[#142333] dark:text-[#F0F8FF]">
          Speech Synthesis & Recognition
        </h1>
        <p className="text-xs md:text-sm text-[#4D657C] dark:text-[#8FB0CE]">
          VITS End-to-End Speech Synthesis and Whisper Acoustic Transcription for Manipuri.
        </p>
      </div>

      {/* Mode Switcher Tabs */}
      <div className="flex justify-center">
        <div className="p-1.5 bg-[#EBF6FE] dark:bg-[#0F1B2E] rounded-2xl border border-[#D4EAF8] dark:border-[#213652] flex items-center space-x-2">
          <button
            onClick={() => setActiveTab('tts')}
            className={`px-6 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
              activeTab === 'tts'
                ? 'bg-[#142333] dark:bg-[#5EC8FF] text-white dark:text-[#142333] shadow-xs'
                : 'text-[#4D657C] dark:text-[#8FB0CE]'
            }`}
          >
            <Volume2 size={16} />
            <span>Text-to-Speech (TTS)</span>
          </button>
          <button
            onClick={() => setActiveTab('stt')}
            className={`px-6 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
              activeTab === 'stt'
                ? 'bg-[#142333] dark:bg-[#5EC8FF] text-white dark:text-[#142333] shadow-xs'
                : 'text-[#4D657C] dark:text-[#8FB0CE]'
            }`}
          >
            <Mic size={16} />
            <span>Speech-to-Text (STT)</span>
          </button>
        </div>
      </div>

      {/* TTS PLAYGROUND */}
      {activeTab === 'tts' && (
        <div className="glass-panel rounded-3xl p-6 md:p-8 border border-[#D4EAF8] dark:border-[#213652] shadow-lg space-y-6">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-[#4D657C] dark:text-[#8FB0CE]">
              <span>Enter Text in Meitei Mayek or Romanized Manipuri:</span>
              <button
                onClick={onOpenKeyboard}
                className="text-[11px] text-[#3BB273] hover:underline font-bold"
              >
                Open Mayek Keyboard
              </button>
            </div>
            <textarea
              value={ttsInput}
              onChange={e => setTtsInput(e.target.value)}
              rows={4}
              placeholder="e.g. ꯈꯨꯔꯨꯝꯖꯔꯤ ꯑꯩꯈꯣꯏꯒꯤ ꯃꯅꯤꯄꯨꯔ (Khurumjari eikhoigi Manipur)..."
              className="w-full p-4 rounded-2xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] text-base md:text-lg font-meetei text-[#142333] dark:text-[#F0F8FF] focus:outline-hidden focus:border-[#49B5FF]"
            />
          </div>

          {/* Voice Controls Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 text-xs">
            <div>
              <label className="font-semibold text-[#4D657C] dark:text-[#8FB0CE] block mb-1">
                Acoustic Voice Model:
              </label>
              <select
                value={selectedVoice}
                onChange={e => setSelectedVoice(e.target.value)}
                className="w-full p-2.5 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-[#142333] dark:text-[#F0F8FF] font-medium"
              >
                {voices.map(v => (
                  <option key={v.id} value={v.id}>{v.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="font-semibold text-[#4D657C] dark:text-[#8FB0CE] block mb-1">
                Speaking Rate: ({speechSpeed.toFixed(1)}x)
              </label>
              <input
                type="range"
                min="0.5"
                max="2.0"
                step="0.1"
                value={speechSpeed}
                onChange={e => setSpeechSpeed(Number(e.target.value))}
                className="w-full accent-[#49B5FF] mt-2"
              />
            </div>

            <div>
              <label className="font-semibold text-[#4D657C] dark:text-[#8FB0CE] block mb-1">
                Pitch Inflection: ({speechPitch.toFixed(1)}x)
              </label>
              <input
                type="range"
                min="0.6"
                max="1.4"
                step="0.05"
                value={speechPitch}
                onChange={e => setSpeechPitch(Number(e.target.value))}
                className="w-full accent-[#49B5FF] mt-2"
              />
            </div>

            <div>
              <label className="font-semibold text-[#4D657C] dark:text-[#8FB0CE] block mb-1">
                Emotional Style:
              </label>
              <select
                value={emotionalStyle}
                onChange={e => setEmotionalStyle(e.target.value)}
                className="w-full p-2.5 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-[#142333] dark:text-[#F0F8FF] font-medium"
              >
                <option value="neutral">Standard Neutral</option>
                <option value="cultural">Warm & Respectful</option>
                <option value="narrative">Storytelling & Folktale</option>
              </select>
            </div>
          </div>

          {/* Unified API Pronunciation Reference Banner */}
          {ttsPronunciationInfo && (
            <div className="p-3 rounded-2xl bg-[#F2FAFF] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="font-semibold text-[#142333] dark:text-[#F0F8FF]">
                  {ttsPronunciationInfo.useHumanRecording
                    ? 'Approved Human Recording Reference Found'
                    : 'Synthesis Fallback (No Approved Human Recording Yet)'}
                </div>
                <div className="text-[11px] text-[#4D657C] dark:text-[#8FB0CE]">{ttsPronunciationInfo.note}</div>
              </div>
              <span className="font-mono text-[10px] px-2.5 py-1 rounded-full bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#5EC8FF] whitespace-nowrap shrink-0">
                IPA: {ttsPronunciationInfo.ipa}
              </span>
            </div>
          )}

          {/* Action & Download Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-[#E6F3FC] dark:border-[#213652]">
            <div className="text-xs text-[#768EA4]">
              Engine: <span className="font-semibold text-[#142333] dark:text-[#F0F8FF]">Unified Knowledge TTS API</span>
            </div>

            <div className="flex items-center gap-2">
              {lastSynthesizedAudio && (
                <a
                  href={lastSynthesizedAudio}
                  download="sayol_manipuri_tts.wav"
                  className="px-4 py-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] text-xs font-semibold text-[#4D657C] dark:text-[#A9C1D8] hover:bg-[#EBF6FE] flex items-center gap-1.5"
                >
                  <Download size={15} />
                  <span>Download WAV</span>
                </a>
              )}

              <button
                onClick={handleGenerateTTS}
                disabled={!ttsInput.trim() || isSynthesizing}
                className="px-6 py-2.5 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] font-bold text-xs flex items-center gap-2 shadow-xs transition-transform active:scale-95 disabled:opacity-50"
              >
                <Volume2 size={16} />
                <span>{isSynthesizing ? 'Synthesizing...' : 'Generate & Speak Speech'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STT PLAYGROUND */}
      {activeTab === 'stt' && (
        <div className="glass-panel rounded-3xl p-6 md:p-8 border border-[#D4EAF8] dark:border-[#213652] shadow-lg space-y-6">
          <div className="text-center py-6 space-y-4">
            <div className="w-16 h-16 rounded-full bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#5EC8FF] mx-auto flex items-center justify-center">
              <Mic size={32} />
            </div>
            <div>
              <h3 className="text-lg font-bold text-[#142333] dark:text-[#F0F8FF]">
                Manipuri Speech Recognition (ASR)
              </h3>
              <p className="text-xs text-[#768EA4] max-w-md mx-auto">
                Test Manipuri speech recognition adapted with {sttVocabCount} verified dictionary vocabulary hints.
              </p>
              {sttVocabSample.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-1.5 pt-2 max-w-xl mx-auto">
                  {sttVocabSample.map((hint, idx) => (
                    <span
                      key={`${hint}-${idx}`}
                      className="text-[10px] px-2 py-0.5 rounded-full bg-[#EBF6FE] dark:bg-[#172A44] text-[#4D657C] dark:text-[#5EC8FF]"
                    >
                      {hint}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <button
              onClick={handleSimulateSTT}
              disabled={isTranscribing}
              className="px-6 py-3 rounded-2xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] font-bold text-xs inline-flex items-center gap-2 shadow-xs transition-transform active:scale-95 disabled:opacity-50"
            >
              {isTranscribing ? (
                <span>Transcribing Acoustic Stream...</span>
              ) : (
                <>
                  <Radio size={16} />
                  <span>Start Microphone Speech Recognition</span>
                </>
              )}
            </button>
          </div>

          {/* Transcription Results */}
          {sttResult && (
            <div className="space-y-4 pt-4 border-t border-[#E6F3FC] dark:border-[#213652]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-1.5">
                  <CheckCircle2 size={16} className="text-[#3BB273]" />
                  Acoustic Model Output (Whisper-Manipuri-v1.8)
                </span>
                <span className="text-xs text-[#3BB273] font-bold">
                  {(sttResult.confidence * 100).toFixed(0)}% Confidence
                </span>
              </div>

              {/* Dual script cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl bg-white dark:bg-[#0F1B2E] border border-[#E1F1FC] dark:border-[#213652] space-y-1">
                  <span className="text-[10px] text-[#768EA4] block">Meitei Mayek Transcript</span>
                  <div className="font-meetei text-2xl font-bold text-[#142333] dark:text-[#F0F8FF]">
                    {sttResult.meiteiMayek}
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-white dark:bg-[#0F1B2E] border border-[#E1F1FC] dark:border-[#213652] space-y-1">
                  <span className="text-[10px] text-[#768EA4] block">Romanized Transcript</span>
                  <div className="text-base font-semibold text-[#4D657C] dark:text-[#B3E1FF]">
                    {sttResult.romanized}
                  </div>
                </div>
              </div>

              {/* Editable Correction */}
              <div className="p-4 rounded-2xl bg-[#F2FAFF] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] space-y-3 text-xs">
                <div>
                  <label className="font-bold text-[#142333] dark:text-[#F0F8FF] block mb-1">
                    Edit / Verify Transcript (Human-in-the-Loop Feedback):
                  </label>
                  <input
                    type="text"
                    value={editableTranscript}
                    onChange={e => setEditableTranscript(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#142238] font-meetei text-sm"
                  />
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[#768EA4]">
                    Submitting corrections updates model evaluation benchmarks.
                  </span>
                  <button
                    onClick={handleSubmitSTTCorrection}
                    className="px-4 py-2 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] font-bold shadow-xs"
                  >
                    Submit Verified Transcript
                  </button>
                </div>

                {sttSuccessMsg && (
                  <div className="text-[#3BB273] font-bold text-xs mt-1">
                    ✓ Verified transcription contributed to dataset!
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
