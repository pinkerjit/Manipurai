/**
 * SAYOL AI – Multi-Directional Translation & Transliteration Studio
 * Supports 6 translation pathways between English, Romanized Manipuri, and Meitei Mayek.
 * Explicit model attribution: Dictionary fallback vs trained models.
 */

import React, { useState, useEffect } from 'react';
import {
  ArrowRightLeft,
  Volume2,
  Copy,
  Check,
  Download,
  Send,
  History,
  Sparkles,
  Info,
  CheckCircle2,
  RotateCcw,
} from 'lucide-react';
import { ScriptType, TranslationRecord } from '../types';
import { audioSynthesizer } from '../utils/audioSynthesizer';
import { detectScript, generateIPA } from '../utils/linguistics';

interface TranslatorViewProps {
  initialText?: string;
  onOpenKeyboard?: () => void;
  onSubmitCorrection?: (correction: { original: string; suggested: string; sourceScript: string; targetScript: string }) => void;
}

export const TranslatorView: React.FC<TranslatorViewProps> = ({
  initialText = '',
  onOpenKeyboard,
  onSubmitCorrection,
}) => {
  const [sourceScript, setSourceScript] = useState<ScriptType>('english');
  const [targetScript, setTargetScript] = useState<ScriptType>('meitei_mayek');
  const [sourceText, setSourceText] = useState(initialText);
  const [translatedText, setTranslatedText] = useState('');
  const [ipaPhonetic, setIpaPhonetic] = useState('');
  const [detectedScript, setDetectedScript] = useState<ScriptType | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [modelType, setModelType] = useState<string>('sayol_v1_fine_tuned');
  const [confidence, setConfidence] = useState<number>(0.92);
  const [copied, setCopied] = useState(false);
  const [correctionModalOpen, setCorrectionModalOpen] = useState(false);
  const [suggestedCorrection, setSuggestedCorrection] = useState('');
  const [history, setHistory] = useState<TranslationRecord[]>([]);
  const [contextInfo, setContextInfo] = useState<{
    entryId: string | null;
    retrievalTier: string;
    verificationStatus: string;
    dictionaryVersion: string;
  } | null>(null);

  useEffect(() => {
    if (initialText) {
      setSourceText(initialText);
      handleTranslate(initialText, sourceScript, targetScript);
    }
    loadHistory();
  }, [initialText]);

  const loadHistory = async () => {
    try {
      const res = await fetch('/api/translate/history');
      const data = await res.json();
      setHistory(data.history || []);
    } catch (e) {
      console.warn('History load error:', e);
    }
  };

  const handleSourceChange = (text: string) => {
    setSourceText(text);
    if (!text.trim()) {
      setTranslatedText('');
      setIpaPhonetic('');
      setDetectedScript(null);
      return;
    }

    const detected = detectScript(text);
    setDetectedScript(detected);
  };

  const handleTranslate = async (textToTranslate = sourceText, src = sourceScript, tgt = targetScript) => {
    if (!textToTranslate.trim()) return;

    try {
      setIsTranslating(true);
      const [res, ctxRes] = await Promise.all([
        fetch('/api/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: textToTranslate,
            sourceScript: src,
            targetScript: tgt,
          }),
        }),
        fetch('/api/v1/translation/context', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: textToTranslate, targetScript: tgt }),
        }),
      ]);

      const data = await res.json();
      const ctxData = await ctxRes.json().catch(() => null);
      if (ctxData?.entry) {
        setContextInfo({
          entryId: ctxData.entry.entryId,
          retrievalTier: ctxData.retrievalTier,
          verificationStatus: ctxData.verificationStatus,
          dictionaryVersion: ctxData.dictionaryVersion,
        });
      }
      if (data.success) {
        setTranslatedText(data.result.translatedText);
        setIpaPhonetic(data.phoneticIPA);
        setModelType(data.result.modelType);
        setConfidence(data.result.confidence);
        loadHistory();
      }
    } catch (err) {
      console.error('Translation error:', err);
    } finally {
      setIsTranslating(false);
    }
  };

  const handleSwapScripts = () => {
    const tempSrc = sourceScript;
    const tempTgt = targetScript;
    setSourceScript(tempTgt);
    setTargetScript(tempSrc);

    if (translatedText) {
      setSourceText(translatedText);
      setTranslatedText(sourceText);
      handleTranslate(translatedText, tempTgt, tempSrc);
    }
  };

  const handleCopy = () => {
    if (!translatedText) return;
    navigator.clipboard.writeText(translatedText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePlayVoice = (text: string) => {
    audioSynthesizer.playPhoneticSyllables(text, { speed: 1.0, pitch: 1.0 });
  };

  const handleDownloadTranslation = () => {
    const content = `SAYOL AI – Manipuri Translation Export
Source (${sourceScript}):
${sourceText}

Target (${targetScript}):
${translatedText}

IPA Phonetics: ${ipaPhonetic}
Model: ${modelType} (Confidence: ${(confidence * 100).toFixed(1)}%)
Generated: ${new Date().toISOString()}
`;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sayol_translation_${Date.now()}.txt`;
    link.click();
  };

  const handleSendCorrection = () => {
    if (!suggestedCorrection.trim()) return;
    if (onSubmitCorrection) {
      onSubmitCorrection({
        original: translatedText,
        suggested: suggestedCorrection,
        sourceScript,
        targetScript,
      });
    }
    setCorrectionModalOpen(false);
    setSuggestedCorrection('');
  };

  const scriptLabels: Record<ScriptType, { title: string; subtitle: string }> = {
    english: { title: 'English', subtitle: 'Standard English' },
    romanized: { title: 'Romanized Manipuri', subtitle: 'Latin alphabet (Meeteilon)' },
    meitei_mayek: { title: 'Meitei Mayek', subtitle: 'ꯃꯤꯇꯩ ꯃꯌꯦꯛ Indigenous script' },
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-8">
      {/* Header */}
      <div className="text-center max-w-2xl mx-auto space-y-2">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#5EC8FF] text-xs font-semibold">
          <Sparkles size={14} />
          <span>Bi-directional 6-Way Manipuri Linguistic Translation</span>
        </div>
        <h1 className="text-3xl md:text-4xl font-extrabold text-[#142333] dark:text-[#F0F8FF]">
          Sayol Translation Studio
        </h1>
        <p className="text-xs md:text-sm text-[#4D657C] dark:text-[#8FB0CE]">
          High precision script transliteration and contextual translation across English, Romanized Meeteilon, and Meitei Mayek.
        </p>
      </div>

      {/* Main Translation Box */}
      <div className="glass-panel rounded-3xl p-6 md:p-8 border border-[#D4EAF8] dark:border-[#213652] shadow-lg space-y-6">
        {/* Language Selectors & Swap */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pb-4 border-b border-[#E6F3FC] dark:border-[#213652]">
          {/* Source Selector */}
          <div className="flex items-center space-x-2 w-full sm:w-auto">
            <span className="text-xs font-semibold text-[#768EA4]">From:</span>
            <select
              value={sourceScript}
              onChange={e => setSourceScript(e.target.value as ScriptType)}
              className="px-3 py-2 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-xs font-semibold text-[#142333] dark:text-[#F0F8FF] focus:outline-hidden focus:border-[#49B5FF]"
            >
              <option value="english">English (Latin)</option>
              <option value="romanized">Romanized Manipuri</option>
              <option value="meitei_mayek">Meitei Mayek (ꯃꯤꯇꯩ ꯃꯌꯦꯛ)</option>
            </select>
            {detectedScript && detectedScript !== sourceScript && (
              <button
                onClick={() => setSourceScript(detectedScript)}
                className="text-[10px] px-2 py-1 rounded-md bg-[#EBF6FE] dark:bg-[#1B304D] text-[#3BB273] font-semibold"
              >
                Switch to detected ({detectedScript})
              </button>
            )}
          </div>

          {/* Swap Button */}
          <button
            onClick={handleSwapScripts}
            title="Swap source and target scripts"
            className="p-2.5 rounded-full bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] transition-transform active:scale-90 shadow-xs"
          >
            <ArrowRightLeft size={16} />
          </button>

          {/* Target Selector */}
          <div className="flex items-center space-x-2 w-full sm:w-auto justify-end">
            <span className="text-xs font-semibold text-[#768EA4]">To:</span>
            <select
              value={targetScript}
              onChange={e => setTargetScript(e.target.value as ScriptType)}
              className="px-3 py-2 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-xs font-semibold text-[#142333] dark:text-[#F0F8FF] focus:outline-hidden focus:border-[#49B5FF]"
            >
              <option value="meitei_mayek">Meitei Mayek (ꯃꯤꯇꯩ ꯃꯌꯦꯛ)</option>
              <option value="romanized">Romanized Manipuri</option>
              <option value="english">English (Latin)</option>
            </select>
          </div>
        </div>

        {/* Translation Panes: Side by Side */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Source Pane */}
          <div className="space-y-3 flex flex-col justify-between">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-[#4D657C] dark:text-[#8FB0CE]">
                <span>{scriptLabels[sourceScript].title}</span>
                <span className="text-[11px] font-normal">{sourceText.length} chars</span>
              </div>
              <textarea
                value={sourceText}
                onChange={e => handleSourceChange(e.target.value)}
                placeholder={
                  sourceScript === 'english'
                    ? "Enter English text (e.g., 'Greetings, how are you?')..."
                    : sourceScript === 'romanized'
                    ? "Enter Romanized Manipuri (e.g., 'Khurumjari, nang kari tourige?')..."
                    : "Enter Meitei Mayek text (e.g., 'ꯈꯨꯔꯨꯝꯖꯔꯤ')..."
                }
                rows={6}
                className={`w-full p-4 rounded-2xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] focus:border-[#49B5FF] focus:outline-hidden text-sm md:text-base text-[#142333] dark:text-[#F0F8FF] placeholder-[#90A6BA] resize-none ${
                  sourceScript === 'meitei_mayek' ? 'font-meetei text-lg' : ''
                }`}
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center space-x-1.5">
                {sourceText && (
                  <button
                    onClick={() => handlePlayVoice(sourceText)}
                    title="Speak Input"
                    className="p-2 rounded-xl hover:bg-[#EBF6FE] dark:hover:bg-[#142238] text-[#4D657C] dark:text-[#A9C1D8]"
                  >
                    <Volume2 size={16} />
                  </button>
                )}
                {onOpenKeyboard && (
                  <button
                    onClick={onOpenKeyboard}
                    className="text-xs px-2.5 py-1.5 rounded-xl bg-[#EAF6FF] dark:bg-[#142238] text-[#4D657C] dark:text-[#A9C1D8] hover:bg-[#DCF0FD]"
                  >
                    Meitei Keyboard
                  </button>
                )}
              </div>

              <button
                onClick={() => handleTranslate()}
                disabled={!sourceText.trim() || isTranslating}
                className="px-5 py-2.5 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] font-bold text-xs flex items-center gap-1.5 shadow-xs disabled:opacity-50 transition-all active:scale-95"
              >
                {isTranslating ? (
                  <span>Translating...</span>
                ) : (
                  <>
                    <Sparkles size={15} />
                    <span>Translate</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Target Output Pane */}
          <div className="space-y-3 flex flex-col justify-between">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-[#4D657C] dark:text-[#8FB0CE]">
                <span>{scriptLabels[targetScript].title} Output</span>
                {translatedText && (
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                    modelType === 'dictionary_fallback'
                      ? 'bg-[#3BB273]/15 text-[#3BB273]'
                      : 'bg-[#4F8EF7]/15 text-[#4F8EF7]'
                  }`}>
                    {modelType === 'dictionary_fallback' ? 'Verified Lexicon' : 'Sayol NMT Model'}
                  </span>
                )}
              </div>

              <div
                className={`w-full min-h-[160px] p-4 rounded-2xl bg-[#F6FBFF] dark:bg-[#111F33] border border-[#D4EAF8] dark:border-[#213652] text-sm md:text-base text-[#142333] dark:text-[#F0F8FF] flex flex-col justify-between ${
                  targetScript === 'meitei_mayek' ? 'font-meetei text-xl font-medium' : ''
                }`}
              >
                <div>
                  {isTranslating ? (
                    <div className="flex items-center gap-2 text-[#768EA4] py-8">
                      <div className="w-4 h-4 rounded-full border-2 border-[#49B5FF] border-t-transparent animate-spin" />
                      <span>Generating contextual translation...</span>
                    </div>
                  ) : translatedText ? (
                    <div>{translatedText}</div>
                  ) : (
                    <div className="text-[#90A6BA] font-sans text-sm italic">
                      Translation result will appear here...
                    </div>
                  )}
                </div>

                {ipaPhonetic && !isTranslating && (
                  <div className="mt-3 pt-2 border-t border-[#E6F3FC] dark:border-[#213652] space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs text-[#768EA4]">IPA: {ipaPhonetic}</span>
                      <span className="text-[10px] text-[#768EA4]">Confidence: {(confidence * 100).toFixed(0)}%</span>
                    </div>
                    {contextInfo && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-sans">
                        <span className="px-2 py-0.5 rounded-full bg-[#EBF6FE] dark:bg-[#172A44] text-[#4D657C] dark:text-[#5EC8FF] font-semibold">
                          Tier: {contextInfo.retrievalTier.replace(/_/g, ' ')}
                        </span>
                        <span className="font-mono text-[#768EA4]">
                          {contextInfo.entryId ? `ID: ${contextInfo.entryId}` : 'Unverified (no ID)'} • {contextInfo.dictionaryVersion}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Target Actions */}
            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center space-x-1.5">
                {translatedText && (
                  <>
                    <button
                      onClick={() => handlePlayVoice(translatedText)}
                      title="Speak Output"
                      className="p-2 rounded-xl hover:bg-[#EBF6FE] dark:hover:bg-[#142238] text-[#4D657C] dark:text-[#A9C1D8]"
                    >
                      <Volume2 size={16} />
                    </button>
                    <button
                      onClick={handleCopy}
                      title="Copy to Clipboard"
                      className="p-2 rounded-xl hover:bg-[#EBF6FE] dark:hover:bg-[#142238] text-[#4D657C] dark:text-[#A9C1D8]"
                    >
                      {copied ? <Check size={16} className="text-[#3BB273]" /> : <Copy size={16} />}
                    </button>
                    <button
                      onClick={handleDownloadTranslation}
                      title="Download Translation Card"
                      className="p-2 rounded-xl hover:bg-[#EBF6FE] dark:hover:bg-[#142238] text-[#4D657C] dark:text-[#A9C1D8]"
                    >
                      <Download size={16} />
                    </button>
                  </>
                )}
              </div>

              {translatedText && (
                <button
                  onClick={() => setCorrectionModalOpen(true)}
                  className="text-xs px-3 py-1.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE] hover:bg-[#EBF6FE] dark:hover:bg-[#142238] font-medium"
                >
                  Suggest Correction
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Translation History */}
      {history.length > 0 && (
        <div className="glass-card rounded-2xl p-6 border border-[#D4EAF8] dark:border-[#213652] space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-2">
              <History size={16} /> Recent Translations
            </h3>
            <span className="text-xs text-[#768EA4]">Synced session log</span>
          </div>

          <div className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
            {history.slice(0, 5).map(item => (
              <div
                key={item.id}
                onClick={() => {
                  setSourceText(item.sourceText);
                  setTranslatedText(item.translatedText);
                  setSourceScript(item.sourceScript);
                  setTargetScript(item.targetScript);
                }}
                className="py-3 flex items-center justify-between hover:bg-[#F2FAFF] dark:hover:bg-[#111F33] px-2 rounded-xl cursor-pointer transition-colors"
              >
                <div className="space-y-1">
                  <div className="text-xs font-medium text-[#142333] dark:text-[#F0F8FF] truncate max-w-md">
                    {item.sourceText}
                  </div>
                  <div className={`text-xs text-[#4D657C] dark:text-[#B3E1FF] truncate max-w-md ${
                    item.targetScript === 'meitei_mayek' ? 'font-meetei' : ''
                  }`}>
                    {item.translatedText}
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-[#768EA4] block">
                    {item.sourceScript} → {item.targetScript}
                  </span>
                  <span className="text-[10px] text-[#3BB273] font-semibold">
                    {(item.confidence * 100).toFixed(0)}% Match
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Suggest Correction Modal */}
      {correctionModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="glass-panel max-w-lg w-full rounded-3xl p-6 space-y-4 shadow-2xl border border-[#D4EAF8] dark:border-[#213652]">
            <h3 className="text-base font-bold text-[#142333] dark:text-[#F0F8FF]">
              Suggest Translation Correction
            </h3>
            <p className="text-xs text-[#4D657C] dark:text-[#8FB0CE]">
              Help train SAYOL AI models by providing an authentic native correction.
            </p>

            <div className="p-3 rounded-xl bg-white dark:bg-[#0F1B2E] border border-[#E1F1FC] dark:border-[#213652] space-y-1 text-xs">
              <span className="text-[#768EA4]">Original AI Translation:</span>
              <div className="font-semibold text-[#142333] dark:text-[#F0F8FF]">{translatedText}</div>
            </div>

            <div>
              <label className="text-xs font-semibold text-[#4D657C] dark:text-[#8FB0CE] block mb-1">
                Your Suggested Translation:
              </label>
              <textarea
                value={suggestedCorrection}
                onChange={e => setSuggestedCorrection(e.target.value)}
                rows={3}
                placeholder="Enter corrected text..."
                className="w-full p-3 rounded-xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] focus:border-[#49B5FF] focus:outline-hidden text-sm text-[#142333] dark:text-[#F0F8FF]"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setCorrectionModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] text-xs font-semibold text-[#4D657C]"
              >
                Cancel
              </button>
              <button
                onClick={handleSendCorrection}
                disabled={!suggestedCorrection.trim()}
                className="flex-1 py-2.5 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] font-bold text-xs shadow-xs disabled:opacity-50"
              >
                Submit for Model Training
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
