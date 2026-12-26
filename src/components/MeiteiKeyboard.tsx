/**
 * SAYOL AI – Meitei Mayek QWERTY Virtual Keyboard
 * Authentic staggered QWERTY layout with Base, Shift (aspirated/diacritics/Lonsum),
 * and ?123 layers, physical keyboard mapping, active-input insertion, and Back option.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  Check,
  Copy,
  Delete,
  RotateCcw,
  Space,
  X,
} from 'lucide-react';
import { meiteiMayekToRoman } from '../utils/linguistics';
import {
  KeyboardLayer,
  QwertyKeyDef,
  deleteLastCodePoint,
  findQwertyKey,
  getQwertyKeyboardRows,
} from '../utils/meiteiKeyboardLayout';

interface MeiteiKeyboardProps {
  onInsert?: (char: string) => void;
  onClose?: () => void;
  onBack?: () => void;
  initialTarget?: HTMLInputElement | HTMLTextAreaElement | null;
}

function setNativeInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor?.set) {
    descriptor.set.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export const MeiteiKeyboard: React.FC<MeiteiKeyboardProps> = ({
  onInsert,
  onClose,
  onBack,
  initialTarget = null,
}) => {
  const [layer, setLayer] = useState<KeyboardLayer>('base');
  const [capsLock, setCapsLock] = useState(false);
  const [typedBuffer, setTypedBuffer] = useState('');
  const [copied, setCopied] = useState(false);
  const [activePhysicalKey, setActivePhysicalKey] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastExternalInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(initialTarget);

  useEffect(() => {
    if (initialTarget && document.body.contains(initialTarget)) {
      lastExternalInputRef.current = initialTarget;
    }
  }, [initialTarget]);

  useEffect(() => {
    const captureActiveEditable = (el: Element | null) => {
      if (
        (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
        !containerRef.current?.contains(el) &&
        el.type !== 'file' &&
        el.type !== 'checkbox' &&
        el.type !== 'radio' &&
        !el.readOnly &&
        !el.disabled
      ) {
        lastExternalInputRef.current = el;
      }
    };

    captureActiveEditable(document.activeElement);

    const onFocusIn = (e: FocusEvent) => {
      captureActiveEditable(e.target as Element | null);
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, []);

  const handleBackAction = () => {
    if (onBack) {
      onBack();
    } else if (onClose) {
      onClose();
    }
  };

  const insertIntoExternalInput = (text: string) => {
    const target = lastExternalInputRef.current;
    if (!target || !document.body.contains(target)) return;
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? target.value.length;
    const nextValue = target.value.slice(0, start) + text + target.value.slice(end);
    setNativeInputValue(target, nextValue);
    const nextCaret = start + text.length;
    try {
      target.setSelectionRange(nextCaret, nextCaret);
    } catch {
      // ignore inputs that do not support selectionRange
    }
  };

  const backspaceExternalInput = () => {
    const target = lastExternalInputRef.current;
    if (!target || !document.body.contains(target)) return;
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? target.value.length;
    if (start === 0 && end === 0) return;

    let nextValue: string;
    let nextCaret: number;
    if (start !== end) {
      nextValue = target.value.slice(0, start) + target.value.slice(end);
      nextCaret = start;
    } else {
      const before = deleteLastCodePoint(target.value.slice(0, start));
      nextValue = before + target.value.slice(end);
      nextCaret = before.length;
    }
    setNativeInputValue(target, nextValue);
    try {
      target.setSelectionRange(nextCaret, nextCaret);
    } catch {
      // ignore
    }
  };

  const handleKeyClick = (char: string, qwertyHint?: string) => {
    if (qwertyHint) {
      setActivePhysicalKey(qwertyHint);
      window.setTimeout(() => setActivePhysicalKey(null), 130);
    }
    setTypedBuffer(prev => prev + char);
    if (onInsert) {
      onInsert(char);
    } else {
      insertIntoExternalInput(char);
    }
    if (layer === 'shift' && !capsLock) {
      setLayer('base');
    }
  };

  const handleBackspace = () => {
    setTypedBuffer(prev => deleteLastCodePoint(prev));
    if (!onInsert) {
      backspaceExternalInput();
    }
  };

  const handleClear = () => {
    setTypedBuffer('');
  };

  const handleCopy = async () => {
    if (!typedBuffer) return;
    try {
      await navigator.clipboard.writeText(typedBuffer);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard denial in restricted frames
    }
  };

  const handleShiftToggle = () => {
    if (layer === 'base') {
      setLayer('shift');
      setCapsLock(false);
    } else if (layer === 'shift' && !capsLock) {
      setCapsLock(true);
    } else {
      setLayer('base');
      setCapsLock(false);
    }
  };

  const handleComposeKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Backspace') {
      e.preventDefault();
      handleBackspace();
      return;
    }
    if (e.key === ' ') {
      e.preventDefault();
      handleKeyClick(' ');
      return;
    }
    if (e.key === '.') {
      e.preventDefault();
      handleKeyClick('꯫');
      return;
    }
    if (e.key === ',') {
      e.preventDefault();
      handleKeyClick('꯬');
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      handleBackAction();
      return;
    }

    const mapped = findQwertyKey(e.key, e.shiftKey || layer === 'shift');
    if (mapped) {
      e.preventDefault();
      handleKeyClick(mapped.mayek, mapped.qwerty);
    }
  };

  const { numberRow, alphaRows } = getQwertyKeyboardRows(layer);
  const romanPreview = typedBuffer ? meiteiMayekToRoman(typedBuffer) : '';

  const renderKeycap = (keyDef: QwertyKeyDef, compact = false) => {
    const isPressed = activePhysicalKey === keyDef.qwerty;
    return (
      <button
        key={`${layer}-${keyDef.qwerty}-${keyDef.mayek}`}
        type="button"
        onMouseDown={e => e.preventDefault()}
        onClick={() => handleKeyClick(keyDef.mayek, keyDef.qwerty)}
        title={`${keyDef.name} — QWERTY [${keyDef.qwerty}]`}
        aria-label={`${keyDef.name} (${keyDef.qwerty})`}
        className={`relative select-none rounded-xl border transition-all flex flex-col items-center justify-center pb-0.5 shadow-[0_2px_0_0_rgba(148,184,214,0.65)] dark:shadow-[0_2px_0_0_rgba(15,28,46,0.9)] active:translate-y-[1px] active:shadow-none ${
          compact ? 'h-11 sm:h-12' : 'h-[52px] sm:h-[56px]'
        } ${
          isPressed
            ? 'bg-[#DDF2FF] dark:bg-[#1E3B61] border-[#49B5FF] scale-95'
            : keyDef.isDiacritic
              ? 'bg-[#F2FAFF] dark:bg-[#162742] hover:bg-[#E1F3FF] dark:hover:bg-[#1D3456] border-[#CBE5F7] dark:border-[#274063]'
              : 'bg-white dark:bg-[#132238] hover:bg-[#EAF6FF] dark:hover:bg-[#1B314E] border-[#D4EAF8] dark:border-[#243B5C]'
        }`}
      >
        <span className="absolute top-0.5 left-1 text-[9px] font-bold tracking-tight text-[#7A94AD] dark:text-[#7D9BB8] leading-none">
          {keyDef.qwerty}
        </span>
        <span className="font-meetei text-base sm:text-xl font-semibold text-[#142333] dark:text-[#F0F8FF] leading-none mt-1.5">
          {keyDef.mayek}
        </span>
        <span className="text-[9px] font-medium text-[#5A7590] dark:text-[#8FB0CE] leading-tight mt-0.5 truncate max-w-[90%]">
          {keyDef.roman}
        </span>
      </button>
    );
  };

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-label="Meitei Mayek QWERTY Keyboard"
      className="glass-panel rounded-2xl p-3 sm:p-4 shadow-2xl border border-[#CBE4F6] dark:border-[#213652] w-full max-w-[660px]"
    >
      {/* Header with explicit Back option */}
      <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-[#E6F3FC] dark:border-[#213652]">
        <div className="flex items-center gap-2 min-w-0">
          {(onBack || onClose) && (
            <button
              type="button"
              onClick={handleBackAction}
              aria-label="Back"
              className="px-2.5 py-1.5 rounded-xl bg-[#EAF6FF] dark:bg-[#172A44] hover:bg-[#D8EEFE] dark:hover:bg-[#1E3759] text-[#142333] dark:text-[#F0F8FF] text-xs font-bold flex items-center gap-1 transition-colors shrink-0"
            >
              <ArrowLeft size={14} />
              <span>Back</span>
            </button>
          )}
          <div className="min-w-0">
            <h4 className="text-xs sm:text-sm font-extrabold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-1.5 truncate">
              <span>Meitei Mayek QWERTY</span>
              <span className="hidden sm:inline text-[11px] font-normal px-2 py-0.5 rounded-full bg-[#EBF6FE] dark:bg-[#142238] text-[#4D657C] dark:text-[#8FB0CE]">
                ꯃꯤꯇꯩ ꯃꯌꯦꯛ
              </span>
            </h4>
            <p className="text-[11px] text-[#6E88A1] dark:text-[#8FB0CE] truncate">
              Tap QWERTY keys or type directly on your keyboard
            </p>
          </div>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Keyboard"
            className="p-1.5 rounded-xl hover:bg-[#EBF6FE] dark:hover:bg-[#1B304D] text-[#4D657C] dark:text-[#A9C1D8] transition-colors shrink-0"
          >
            <X size={17} />
          </button>
        )}
      </div>

      {/* Compose Input + Quick Buffer Actions */}
      <div className="mb-2.5 bg-white dark:bg-[#0F1B2E] p-2 rounded-xl border border-[#D4EAF8] dark:border-[#213652] space-y-1">
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={typedBuffer}
            onChange={e => setTypedBuffer(e.target.value)}
            onKeyDown={handleComposeKeyDown}
            aria-label="Meitei Mayek compose box"
            placeholder="Tap QWERTY keys or type here (e.g. k h u r u m j a r i)..."
            className="flex-1 min-w-0 bg-transparent font-meetei text-lg sm:text-xl px-2 py-1 text-[#142333] dark:text-[#F0F8FF] placeholder:text-[#90A6BA] placeholder:text-xs placeholder:font-sans focus:outline-none"
          />
          {typedBuffer && (
            <button
              type="button"
              onMouseDown={e => e.preventDefault()}
              onClick={handleClear}
              aria-label="Clear text"
              title="Clear"
              className="p-1.5 rounded-lg text-[#6E88A1] hover:bg-[#EAF6FF] dark:hover:bg-[#182B45] transition-colors"
            >
              <RotateCcw size={14} />
            </button>
          )}
          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            onClick={handleCopy}
            disabled={!typedBuffer}
            aria-label="Copy text"
            className="px-2.5 py-1.5 rounded-lg bg-[#DDF2FF] dark:bg-[#17304F] hover:bg-[#CBEAFF] text-[#142333] dark:text-[#F0F8FF] font-semibold transition-colors text-xs flex items-center gap-1 disabled:opacity-45 shrink-0"
          >
            {copied ? <Check size={13} className="text-[#3BB273]" /> : <Copy size={13} />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>

        {romanPreview && (
          <div className="px-2 text-[11px] text-[#5C7894] dark:text-[#8FB0CE] truncate">
            Romanized: <span className="font-semibold text-[#142333] dark:text-[#E2F2FF]">{romanPreview}</span>
          </div>
        )}
      </div>

      {/* QWERTY Staggered Keyboard Deck */}
      <div className="bg-[#EAF5FD]/90 dark:bg-[#0D1829]/95 rounded-2xl p-1.5 sm:p-2 border border-[#D4EAF8] dark:border-[#213652] space-y-1.5">
        {/* Row 0: Numbers (1-0) or Cheitap Diacritics */}
        <div className="grid grid-cols-10 gap-1 sm:gap-1.5">
          {numberRow.map(k => renderKeycap(k, true))}
        </div>

        {/* Row 1: Q W E R T Y U I O P */}
        <div className="grid grid-cols-10 gap-1 sm:gap-1.5">
          {alphaRows[0].map(k => renderKeycap(k))}
        </div>

        {/* Row 2: A S D F G H J K L (classic QWERTY stagger) */}
        <div className="px-3 sm:px-6 grid grid-cols-9 gap-1 sm:gap-1.5">
          {alphaRows[1].map(k => renderKeycap(k))}
        </div>

        {/* Row 3: Shift + Z X C V B N M + Backspace */}
        <div className="grid grid-cols-[1.35fr_repeat(7,1fr)_1.45fr] gap-1 sm:gap-1.5">
          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            onClick={handleShiftToggle}
            aria-label="Shift layer"
            aria-pressed={layer === 'shift'}
            title="Shift: Aspirated consonants, Cheitap vowels & Lonsum codas"
            className={`h-12 sm:h-[52px] rounded-xl border font-bold text-xs flex flex-col items-center justify-center transition-all shadow-[0_2px_0_0_rgba(148,184,214,0.65)] dark:shadow-[0_2px_0_0_rgba(15,28,46,0.9)] active:translate-y-[1px] ${
              layer === 'shift'
                ? 'bg-gradient-to-b from-[#5EC8FF] to-[#3DA8F7] text-white border-[#3DA8F7]'
                : 'bg-[#DCEEFB] dark:bg-[#162742] hover:bg-[#CDE6F9] text-[#142333] dark:text-[#F0F8FF] border-[#C6E1F5] dark:border-[#243B5C]'
            }`}
          >
            <ArrowUp size={16} strokeWidth={2.4} />
            <span className="text-[9px] mt-0.5 leading-none">
              {capsLock ? 'LOCK' : 'SHIFT'}
            </span>
          </button>

          {alphaRows[2].map(k => renderKeycap(k))}

          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            onClick={handleBackspace}
            aria-label="Backspace"
            title="Backspace (Delete last character)"
            className="h-12 sm:h-[52px] rounded-xl border bg-[#DCEEFB] dark:bg-[#162742] hover:bg-[#CBE4F8] dark:hover:bg-[#1E3557] text-[#142333] dark:text-[#F0F8FF] border-[#C6E1F5] dark:border-[#243B5C] font-bold flex flex-col items-center justify-center transition-all shadow-[0_2px_0_0_rgba(148,184,214,0.65)] dark:shadow-[0_2px_0_0_rgba(15,28,46,0.9)] active:translate-y-[1px]"
          >
            <Delete size={16} />
            <span className="text-[9px] mt-0.5 leading-none">Back</span>
          </button>
        </div>

        {/* Row 4: Bottom QWERTY Control Row (?123, Comma, Spacebar, Cheikhei Period, Back/Done) */}
        <div className="grid grid-cols-[1.45fr_0.9fr_3.8fr_0.9fr_1.45fr] gap-1 sm:gap-1.5">
          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            onClick={() => setLayer(prev => (prev === 'symbols' ? 'base' : 'symbols'))}
            aria-label="Toggle Cheitap and Lonsum symbols layer"
            aria-pressed={layer === 'symbols'}
            className={`h-10 sm:h-11 rounded-xl border text-xs font-extrabold flex items-center justify-center transition-all shadow-[0_2px_0_0_rgba(148,184,214,0.65)] dark:shadow-[0_2px_0_0_rgba(15,28,46,0.9)] active:translate-y-[1px] ${
              layer === 'symbols'
                ? 'bg-gradient-to-b from-[#5EC8FF] to-[#3DA8F7] text-white border-[#3DA8F7]'
                : 'bg-[#DCEEFB] dark:bg-[#162742] hover:bg-[#CDE6F9] text-[#142333] dark:text-[#F0F8FF] border-[#C6E1F5] dark:border-[#243B5C]'
            }`}
          >
            {layer === 'symbols' ? 'ABC' : '?123'}
          </button>

          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            onClick={() => handleKeyClick('꯬')}
            title="Lum Iyek (,)"
            aria-label="Comma (Lum Iyek)"
            className="h-10 sm:h-11 rounded-xl border bg-white dark:bg-[#132238] hover:bg-[#EAF6FF] border-[#D4EAF8] dark:border-[#243B5C] flex flex-col items-center justify-center shadow-[0_2px_0_0_rgba(148,184,214,0.65)] dark:shadow-[0_2px_0_0_rgba(15,28,46,0.9)] active:translate-y-[1px]"
          >
            <span className="font-meetei text-base leading-none text-[#142333] dark:text-[#F0F8FF]">꯬</span>
            <span className="text-[9px] text-[#768EA4] leading-none">,</span>
          </button>

          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            onClick={() => handleKeyClick(' ')}
            aria-label="Space"
            className="h-10 sm:h-11 rounded-xl border bg-white dark:bg-[#132238] hover:bg-[#EAF6FF] dark:hover:bg-[#1B314E] border-[#D4EAF8] dark:border-[#243B5C] text-xs font-semibold text-[#4D657C] dark:text-[#A9C1D8] flex items-center justify-center gap-1.5 shadow-[0_2px_0_0_rgba(148,184,214,0.65)] dark:shadow-[0_2px_0_0_rgba(15,28,46,0.9)] active:translate-y-[1px]"
          >
            <Space size={14} />
            <span className="sm:hidden">Space</span>
            <span className="hidden sm:inline">Meitei Mayek · Space</span>
          </button>

          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            onClick={() => handleKeyClick('꯫')}
            title="Cheikhei (.)"
            aria-label="Period (Cheikhei)"
            className="h-10 sm:h-11 rounded-xl border bg-white dark:bg-[#132238] hover:bg-[#EAF6FF] border-[#D4EAF8] dark:border-[#243B5C] flex flex-col items-center justify-center shadow-[0_2px_0_0_rgba(148,184,214,0.65)] dark:shadow-[0_2px_0_0_rgba(15,28,46,0.9)] active:translate-y-[1px]"
          >
            <span className="font-meetei text-base leading-none text-[#142333] dark:text-[#F0F8FF]">꯫</span>
            <span className="text-[9px] text-[#768EA4] leading-none">.</span>
          </button>

          <button
            type="button"
            onClick={handleBackAction}
            aria-label="Return back"
            className="h-10 sm:h-11 rounded-xl border bg-gradient-to-r from-[#5EC8FF] to-[#3DA8F7] text-white border-[#3DA8F7] text-xs font-bold flex items-center justify-center gap-1 shadow-[0_2px_0_0_rgba(37,128,196,0.65)] active:translate-y-[1px]"
          >
            <ArrowLeft size={13} />
            <span>Back</span>
          </button>
        </div>
      </div>
    </div>
  );
};
