import { romanToMeiteiMayek, meiteiMayekToRoman } from './linguistics';

export interface WordUploadInput {
  wordEnglish: string;
  wordRomanized: string;
  wordMeitei: string;
  meaning: string;
  definition: string;
  partOfSpeech: string;
  category: string;
  dialect: string;
  exampleEnglish: string;
  audioUrl: string;
}

export interface SentenceUploadInput {
  english: string;
  romanized: string;
  meiteiMayek: string;
  category: string;
  dialect: string;
  audioUrl: string;
}

export interface AudioUploadInput {
  title: string;
  transcript: string;
  meiteiMayek?: string;
  dialect: string;
  speakerName: string;
  audioDataUrl: string;
  durationSeconds: number;
  mimeType?: string;
  fileName?: string;
}

export function validateWordUpload(input: Partial<WordUploadInput>): { valid: boolean; error?: string } {
  const eng = (input.wordEnglish || '').trim();
  const rom = (input.wordRomanized || '').trim();
  const mayek = (input.wordMeitei || '').trim();

  if (!eng) {
    return { valid: false, error: 'English word is required.' };
  }
  if (!rom && !mayek) {
    return { valid: false, error: 'Provide either Romanized Manipuri or Meitei Mayek script.' };
  }
  return { valid: true };
}

export function validateSentenceUpload(input: Partial<SentenceUploadInput>): { valid: boolean; error?: string } {
  const eng = (input.english || '').trim();
  const rom = (input.romanized || '').trim();
  const mayek = (input.meiteiMayek || '').trim();

  if (!eng) {
    return { valid: false, error: 'English sentence translation is required.' };
  }
  if (!rom && !mayek) {
    return { valid: false, error: 'Provide either Romanized Manipuri or Meitei Mayek sentence.' };
  }
  return { valid: true };
}

export function validateAudioUpload(input: Partial<AudioUploadInput>): { valid: boolean; error?: string } {
  const transcript = (input.transcript || '').trim();
  const audioDataUrl = (input.audioDataUrl || '').trim();

  if (!transcript) {
    return { valid: false, error: 'Transcript text for the audio recording is required.' };
  }
  if (!audioDataUrl) {
    return { valid: false, error: 'Please record audio or upload an audio file (WAV, MP3, FLAC, WebM, OGG, M4A).' };
  }
  return { valid: true };
}

export function parseCsvLine(line: string, delimiter = ','): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseBulkUploadInput(
  rawText: string,
  type: 'word' | 'sentence'
): { ok: true; items: Record<string, string>[] } | { ok: false; error: string } {
  const trimmed = (rawText || '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Please paste JSON or CSV content, or select a .json / .csv file.' };
  }

  // Attempt JSON first if it starts with '[' or '{'
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray((parsed as any)?.items)
          ? (parsed as any).items
          : Array.isArray((parsed as any)?.data)
            ? (parsed as any).data
            : [parsed];
      if (arr.length === 0) {
        return { ok: false, error: 'JSON array is empty.' };
      }
      const normalized: Record<string, string>[] = arr
        .filter((item: any) => item && typeof item === 'object')
        .map((item: any): Record<string, string> => {
          if (type === 'word') {
            const rom = String(item.wordRomanized || item.romanized || item.manipuri || item.word || '').trim();
            const mayek = String(item.wordMeitei || item.meiteiMayek || item.meitei || '').trim();
            return {
              wordEnglish: String(item.wordEnglish || item.english || '').trim(),
              wordRomanized: rom || (mayek ? meiteiMayekToRoman(mayek) : ''),
              wordMeitei: mayek || (rom ? romanToMeiteiMayek(rom) : ''),
              meaning: String(item.meaning || item.definition || '').trim(),
              partOfSpeech: String(item.partOfSpeech || item.pos || 'noun').trim(),
              category: String(item.category || 'General').trim(),
              dialect: String(item.dialect || 'Imphal Central Standard').trim(),
            };
          }
          const rom = String(item.romanized || item.sentence || item.text || '').trim();
          const mayek = String(item.meiteiMayek || item.meitei || '').trim();
          return {
            english: String(item.english || item.translation || '').trim(),
            romanized: rom || (mayek ? meiteiMayekToRoman(mayek) : ''),
            meiteiMayek: mayek || (rom ? romanToMeiteiMayek(rom) : ''),
            category: String(item.category || 'General').trim(),
            dialect: String(item.dialect || 'Imphal Central Standard').trim(),
          };
        })
        .filter((item: Record<string, string>) =>
          type === 'word'
            ? Boolean(item.wordEnglish || item.wordRomanized || item.wordMeitei)
            : Boolean(item.english || item.romanized || item.meiteiMayek)
        );

      if (normalized.length === 0) {
        return { ok: false, error: 'No valid items found in JSON payload.' };
      }
      return { ok: true, items: normalized };
    } catch {
      return { ok: false, error: 'Invalid JSON syntax. Check brackets and quotes.' };
    }
  }

  // Otherwise parse as CSV / TSV
  const lines = trimmed
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { ok: false, error: 'No rows found in CSV input.' };
  }

  const delimiter = lines[0].includes('\t') && !lines[0].includes(',') ? '\t' : ',';
  const firstCells = parseCsvLine(lines[0], delimiter).map(c => c.toLowerCase());
  const hasHeader = firstCells.some(c =>
    ['english', 'wordenglish', 'romanized', 'wordromanized', 'meitei', 'wordmeitei', 'meiteimayek'].includes(c)
  );

  const dataLines = hasHeader ? lines.slice(1) : lines;
  const headers = hasHeader
    ? parseCsvLine(lines[0], delimiter).map(h => h.trim())
    : type === 'word'
      ? ['wordEnglish', 'wordRomanized', 'wordMeitei', 'meaning', 'partOfSpeech', 'category', 'dialect']
      : ['english', 'romanized', 'meiteiMayek', 'category', 'dialect'];

  const items: Record<string, string>[] = [];
  for (const line of dataLines) {
    const cols = parseCsvLine(line, delimiter);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h.toLowerCase()] = cols[idx] ?? '';
    });

    if (type === 'word') {
      const wordEnglish = row['wordenglish'] || row['english'] || cols[0] || '';
      const rawRom = row['wordromanized'] || row['romanized'] || cols[1] || '';
      const rawMayek = row['wordmeitei'] || row['meiteimayek'] || row['meitei'] || cols[2] || '';
      if (!wordEnglish && !rawRom && !rawMayek) continue;
      items.push({
        wordEnglish,
        wordRomanized: rawRom || (rawMayek ? meiteiMayekToRoman(rawMayek) : ''),
        wordMeitei: rawMayek || (rawRom ? romanToMeiteiMayek(rawRom) : ''),
        meaning: row['meaning'] || row['definition'] || cols[3] || '',
        partOfSpeech: row['partofspeech'] || row['pos'] || cols[4] || 'noun',
        category: row['category'] || cols[5] || 'General',
        dialect: row['dialect'] || cols[6] || 'Imphal Central Standard',
      });
    } else {
      const english = row['english'] || cols[0] || '';
      const rawRom = row['romanized'] || cols[1] || '';
      const rawMayek = row['meiteimayek'] || row['meitei'] || cols[2] || '';
      if (!english && !rawRom && !rawMayek) continue;
      items.push({
        english,
        romanized: rawRom || (rawMayek ? meiteiMayekToRoman(rawMayek) : ''),
        meiteiMayek: rawMayek || (rawRom ? romanToMeiteiMayek(rawRom) : ''),
        category: row['category'] || cols[3] || 'General',
        dialect: row['dialect'] || cols[4] || 'Imphal Central Standard',
      });
    }
  }

  if (items.length === 0) {
    return { ok: false, error: 'No valid rows found in CSV/TSV input.' };
  }
  return { ok: true, items };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
