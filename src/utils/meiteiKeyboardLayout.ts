/**
 * Pure QWERTY-mapped Meitei Mayek keyboard layout & editing helpers.
 * Mirrors physical/mobile QWERTY key positions so users can type Meitei Mayek naturally.
 */

export type KeyboardLayer = 'base' | 'shift' | 'symbols';

export interface QwertyKeyDef {
  /** Primary physical QWERTY keycap label (e.g. 'Q', '1') */
  qwerty: string;
  /** Meitei Mayek character inserted when pressed */
  mayek: string;
  /** Short phonetic/roman cue shown under/beside the Mayek glyph */
  roman: string;
  /** Accessible full description */
  name: string;
  /** Optional width multiplier for special layout styling */
  isDiacritic?: boolean;
}

export const QWERTY_NUMBER_ROW_BASE: QwertyKeyDef[] = [
  { qwerty: '1', mayek: '꯱', roman: '1', name: 'Ama (1)' },
  { qwerty: '2', mayek: '꯲', roman: '2', name: 'Ani (2)' },
  { qwerty: '3', mayek: '꯳', roman: '3', name: 'Ahum (3)' },
  { qwerty: '4', mayek: '꯴', roman: '4', name: 'Mari (4)' },
  { qwerty: '5', mayek: '꯵', roman: '5', name: 'Manga (5)' },
  { qwerty: '6', mayek: '꯶', roman: '6', name: 'Taruk (6)' },
  { qwerty: '7', mayek: '꯷', roman: '7', name: 'Taret (7)' },
  { qwerty: '8', mayek: '꯸', roman: '8', name: 'Nipan (8)' },
  { qwerty: '9', mayek: '꯹', roman: '9', name: 'Mapan (9)' },
  { qwerty: '0', mayek: '꯰', roman: '0', name: 'Phun (0)' },
];

export const QWERTY_NUMBER_ROW_SHIFT: QwertyKeyDef[] = [
  { qwerty: '1', mayek: 'ꯥ', roman: 'aa', name: 'Aatap (aa)', isDiacritic: true },
  { qwerty: '2', mayek: 'ꯤ', roman: 'i', name: 'Inap (i)', isDiacritic: true },
  { qwerty: '3', mayek: 'ꯨ', roman: 'u', name: 'Unap (u)', isDiacritic: true },
  { qwerty: '4', mayek: 'ꯦ', roman: 'e', name: 'Yetnap (e)', isDiacritic: true },
  { qwerty: '5', mayek: 'ꯣ', roman: 'o', name: 'Otnap (o)', isDiacritic: true },
  { qwerty: '6', mayek: 'ꯧ', roman: 'ou', name: 'Sounap (ou)', isDiacritic: true },
  { qwerty: '7', mayek: 'ꯩ', roman: 'ei', name: 'Cheinap (ei)', isDiacritic: true },
  { qwerty: '8', mayek: 'ꯪ', roman: 'ng', name: 'Nung (ng)', isDiacritic: true },
  { qwerty: '9', mayek: '꯭', roman: 'apun', name: 'Apun Iyek (conjunct)', isDiacritic: true },
  { qwerty: '0', mayek: '꯫', roman: '.', name: 'Cheikhei (Full Stop)' },
];

export const QWERTY_ALPHA_ROWS_BASE: [QwertyKeyDef[], QwertyKeyDef[], QwertyKeyDef[]] = [
  // Row 1: Q W E R T Y U I O P
  [
    { qwerty: 'Q', mayek: 'ꯈ', roman: 'kh', name: 'Khou (kh)' },
    { qwerty: 'W', mayek: 'ꯋ', roman: 'w', name: 'Wai (w)' },
    { qwerty: 'E', mayek: 'ꯦ', roman: 'e', name: 'Yetnap (e)', isDiacritic: true },
    { qwerty: 'R', mayek: 'ꯔ', roman: 'r', name: 'Rai (r)' },
    { qwerty: 'T', mayek: 'ꯇ', roman: 't', name: 'Til (t)' },
    { qwerty: 'Y', mayek: 'ꯌ', roman: 'y', name: 'Yang (y)' },
    { qwerty: 'U', mayek: 'ꯎ', roman: 'u', name: 'Un (u)' },
    { qwerty: 'I', mayek: 'ꯏ', roman: 'i', name: 'I (i)' },
    { qwerty: 'O', mayek: 'ꯣ', roman: 'o', name: 'Otnap (o)', isDiacritic: true },
    { qwerty: 'P', mayek: 'ꯄ', roman: 'p', name: 'Pa (p)' },
  ],
  // Row 2: A S D F G H J K L
  [
    { qwerty: 'A', mayek: 'ꯑ', roman: 'a', name: 'Atiya (a)' },
    { qwerty: 'S', mayek: 'ꯁ', roman: 's', name: 'Sam (s)' },
    { qwerty: 'D', mayek: 'ꯗ', roman: 'd', name: 'Dil (d)' },
    { qwerty: 'F', mayek: 'ꯐ', roman: 'ph', name: 'Pham (ph)' },
    { qwerty: 'G', mayek: 'ꯒ', roman: 'g', name: 'Gok (g)' },
    { qwerty: 'H', mayek: 'ꯍ', roman: 'h', name: 'Huk (h)' },
    { qwerty: 'J', mayek: 'ꯖ', roman: 'j', name: 'Jil (j)' },
    { qwerty: 'K', mayek: 'ꯀ', roman: 'k', name: 'Kok (k)' },
    { qwerty: 'L', mayek: 'ꯂ', roman: 'l', name: 'Lai (l)' },
  ],
  // Row 3: Z X C V B N M
  [
    { qwerty: 'Z', mayek: 'ꯓ', roman: 'jh', name: 'Jham (jh)' },
    { qwerty: 'X', mayek: 'ꯉ', roman: 'ng', name: 'Ngou (ng)' },
    { qwerty: 'C', mayek: 'ꯆ', roman: 'ch', name: 'Chil (ch)' },
    { qwerty: 'V', mayek: 'ꯚ', roman: 'bh', name: 'Bham (bh)' },
    { qwerty: 'B', mayek: 'ꯕ', roman: 'b', name: 'Ba (b)' },
    { qwerty: 'N', mayek: 'ꯅ', roman: 'n', name: 'Na (n)' },
    { qwerty: 'M', mayek: 'ꯃ', roman: 'm', name: 'Mit (m)' },
  ],
];

export const QWERTY_ALPHA_ROWS_SHIFT: [QwertyKeyDef[], QwertyKeyDef[], QwertyKeyDef[]] = [
  // Row 1 Shift: aspirated + vowel diacritics
  [
    { qwerty: 'Q', mayek: 'ꯘ', roman: 'gh', name: 'Ghou (gh)' },
    { qwerty: 'W', mayek: 'ꯙ', roman: 'dh', name: 'Dhou (dh)' },
    { qwerty: 'E', mayek: 'ꯩ', roman: 'ei', name: 'Cheinap (ei)', isDiacritic: true },
    { qwerty: 'R', mayek: '꯭', roman: 'apun', name: 'Apun Iyek', isDiacritic: true },
    { qwerty: 'T', mayek: 'ꯊ', roman: 'th', name: 'Thou (th)' },
    { qwerty: 'Y', mayek: 'ꯪ', roman: 'ng', name: 'Nung (ng)', isDiacritic: true },
    { qwerty: 'U', mayek: 'ꯨ', roman: 'u', name: 'Unap (u)', isDiacritic: true },
    { qwerty: 'I', mayek: 'ꯤ', roman: 'i', name: 'Inap (i)', isDiacritic: true },
    { qwerty: 'O', mayek: 'ꯧ', roman: 'ou', name: 'Sounap (ou)', isDiacritic: true },
    { qwerty: 'P', mayek: 'ꯞ', roman: 'p·', name: 'Pa Lonsum (final p)' },
  ],
  // Row 2 Shift: diacritics + Lonsum codas
  [
    { qwerty: 'A', mayek: 'ꯥ', roman: 'aa', name: 'Aatap (aa)', isDiacritic: true },
    { qwerty: 'S', mayek: '꯬', roman: ',', name: 'Lum Iyek (,)' },
    { qwerty: 'D', mayek: 'ꯙ', roman: 'dh', name: 'Dhou (dh)' },
    { qwerty: 'F', mayek: 'ꯐ', roman: 'ph', name: 'Pham (ph)' },
    { qwerty: 'G', mayek: 'ꯉ', roman: 'ng', name: 'Ngou (ng)' },
    { qwerty: 'H', mayek: 'ꯘ', roman: 'gh', name: 'Ghou (gh)' },
    { qwerty: 'J', mayek: 'ꯓ', roman: 'jh', name: 'Jham (jh)' },
    { qwerty: 'K', mayek: 'ꯛ', roman: 'k·', name: 'Kok Lonsum (final k)' },
    { qwerty: 'L', mayek: 'ꯜ', roman: 'l·', name: 'Lai Lonsum (final l)' },
  ],
  // Row 3 Shift: Lonsum codas
  [
    { qwerty: 'Z', mayek: 'ꯢ', roman: 'i·', name: 'I Lonsum (final i)' },
    { qwerty: 'X', mayek: 'ꯡ', roman: 'ng·', name: 'Ngou Lonsum (final ng)' },
    { qwerty: 'C', mayek: 'ꯆ', roman: 'ch', name: 'Chil (ch)' },
    { qwerty: 'V', mayek: 'ꯚ', roman: 'bh', name: 'Bham (bh)' },
    { qwerty: 'B', mayek: 'ꯠ', roman: 't·', name: 'Til Lonsum (final t)' },
    { qwerty: 'N', mayek: 'ꯟ', roman: 'n·', name: 'Na Lonsum (final n)' },
    { qwerty: 'M', mayek: 'ꯝ', roman: 'm·', name: 'Mit Lonsum (final m)' },
  ],
];

export const SYMBOLS_ROWS: [QwertyKeyDef[], QwertyKeyDef[], QwertyKeyDef[]] = [
  // All Cheitap diacritics on top row
  [
    { qwerty: '1', mayek: 'ꯥ', roman: 'aa', name: 'Aatap (aa)', isDiacritic: true },
    { qwerty: '2', mayek: 'ꯤ', roman: 'i', name: 'Inap (i)', isDiacritic: true },
    { qwerty: '3', mayek: 'ꯨ', roman: 'u', name: 'Unap (u)', isDiacritic: true },
    { qwerty: '4', mayek: 'ꯦ', roman: 'e', name: 'Yetnap (e)', isDiacritic: true },
    { qwerty: '5', mayek: 'ꯣ', roman: 'o', name: 'Otnap (o)', isDiacritic: true },
    { qwerty: '6', mayek: 'ꯧ', roman: 'ou', name: 'Sounap (ou)', isDiacritic: true },
    { qwerty: '7', mayek: 'ꯩ', roman: 'ei', name: 'Cheinap (ei)', isDiacritic: true },
    { qwerty: '8', mayek: 'ꯪ', roman: 'ng', name: 'Nung (ng)', isDiacritic: true },
    { qwerty: '9', mayek: '꯭', roman: 'apun', name: 'Apun Iyek', isDiacritic: true },
    { qwerty: '0', mayek: '꯫', roman: '.', name: 'Cheikhei (.)' },
  ],
  // All 8 Lonsum final codas + lum iyek
  [
    { qwerty: 'A', mayek: 'ꯛ', roman: 'k·', name: 'Kok Lonsum' },
    { qwerty: 'S', mayek: 'ꯜ', roman: 'l·', name: 'Lai Lonsum' },
    { qwerty: 'D', mayek: 'ꯝ', roman: 'm·', name: 'Mit Lonsum' },
    { qwerty: 'F', mayek: 'ꯞ', roman: 'p·', name: 'Pa Lonsum' },
    { qwerty: 'G', mayek: 'ꯟ', roman: 'n·', name: 'Na Lonsum' },
    { qwerty: 'H', mayek: 'ꯠ', roman: 't·', name: 'Til Lonsum' },
    { qwerty: 'J', mayek: 'ꯡ', roman: 'ng·', name: 'Ngou Lonsum' },
    { qwerty: 'K', mayek: 'ꯢ', roman: 'i·', name: 'I Lonsum' },
    { qwerty: 'L', mayek: '꯬', roman: ',', name: 'Lum Iyek (,)' },
  ],
  // Extended consonants & punctuation
  [
    { qwerty: 'Z', mayek: 'ꯘ', roman: 'gh', name: 'Ghou (gh)' },
    { qwerty: 'X', mayek: 'ꯙ', roman: 'dh', name: 'Dhou (dh)' },
    { qwerty: 'C', mayek: 'ꯚ', roman: 'bh', name: 'Bham (bh)' },
    { qwerty: 'V', mayek: 'ꯓ', roman: 'jh', name: 'Jham (jh)' },
    { qwerty: 'B', mayek: '?', roman: '?', name: 'Question Mark' },
    { qwerty: 'N', mayek: '!', roman: '!', name: 'Exclamation Mark' },
    { qwerty: 'M', mayek: '-', roman: '-', name: 'Hyphen' },
  ],
];

export function getQwertyKeyboardRows(layer: KeyboardLayer): {
  numberRow: QwertyKeyDef[];
  alphaRows: [QwertyKeyDef[], QwertyKeyDef[], QwertyKeyDef[]];
} {
  if (layer === 'shift') {
    return {
      numberRow: QWERTY_NUMBER_ROW_SHIFT,
      alphaRows: QWERTY_ALPHA_ROWS_SHIFT,
    };
  }
  if (layer === 'symbols') {
    return {
      numberRow: QWERTY_NUMBER_ROW_BASE,
      alphaRows: SYMBOLS_ROWS,
    };
  }
  return {
    numberRow: QWERTY_NUMBER_ROW_BASE,
    alphaRows: QWERTY_ALPHA_ROWS_BASE,
  };
}

/**
 * Look up a physical key press (e.g. 'k', 'K', '1') on the QWERTY Meitei Mayek layout.
 */
export function findQwertyKey(physicalKey: string, useShift: boolean): QwertyKeyDef | null {
  if (!physicalKey || physicalKey.length !== 1) return null;
  const upper = physicalKey.toUpperCase();
  const { numberRow, alphaRows } = getQwertyKeyboardRows(useShift ? 'shift' : 'base');
  for (const keyDef of [...numberRow, ...alphaRows[0], ...alphaRows[1], ...alphaRows[2]]) {
    if (keyDef.qwerty === upper) return keyDef;
  }
  return null;
}

/**
 * Unicode-safe backspace helper: removes the last code point cleanly.
 */
export function deleteLastCodePoint(text: string): string {
  if (!text) return '';
  const chars = Array.from(text);
  chars.pop();
  return chars.join('');
}
