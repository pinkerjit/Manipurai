/**
 * SAYOL AI – Manipuri Linguistic Engine
 * Accurate transliteration, script detection, IPA phonetics, and text normalization.
 */

// Meitei Mayek Unicode Constants
// Core 18 Iyek (Iyek Ipi)
export interface MeiteiLetterInfo {
  mayek: string;
  name: string;
  sound: string;
  meaning: string;
}

export const BASE_MEITEI_LETTERS: MeiteiLetterInfo[] = [
  { mayek: 'ꯀ', name: 'Kok', sound: 'k', meaning: 'Head' },
  { mayek: 'ꯁ', name: 'Sam', sound: 's', meaning: 'Hair' },
  { mayek: 'ꯂ', name: 'Lai', sound: 'l', meaning: 'Forehead' },
  { mayek: 'ꯃ', name: 'Mit', sound: 'm', meaning: 'Eye' },
  { mayek: 'ꯄ', name: 'Pa', sound: 'p', meaning: 'Eyelash / Lip' },
  { mayek: 'ꯅ', name: 'Na', sound: 'n', meaning: 'Ear' },
  { mayek: 'ꯆ', name: 'Chil', sound: 'ch', meaning: 'Lips' },
  { mayek: 'ꯇ', name: 'Til', sound: 't', meaning: 'Saliva / Throat' },
  { mayek: 'ꯈ', name: 'Khou', sound: 'kh', meaning: 'Throat cavity' },
  { mayek: 'ꯉ', name: 'Ngou', sound: 'ng', meaning: 'Throat' },
  { mayek: 'ꯊ', name: 'Thou', sound: 'th', meaning: 'Breast / Chest' },
  { mayek: 'ꯋ', name: 'Wai', sound: 'w', meaning: 'Navel' },
  { mayek: 'ꯌ', name: 'Yang', sound: 'y', meaning: 'Spine' },
  { mayek: 'ꯍ', name: 'Huk', sound: 'h', meaning: 'Rib cage' },
  { mayek: 'ꯎ', name: 'Un', sound: 'u', meaning: 'Skin' },
  { mayek: 'ꯏ', name: 'I', sound: 'i', meaning: 'Blood' },
  { mayek: 'ꯐ', name: 'Pham', sound: 'ph', meaning: 'Pelvis / Anus' },
  { mayek: 'ꯑ', name: 'Atiya', sound: 'a', meaning: 'Sky / Body space' },
];

export const MEITEI_CORE_LETTERS: Record<string, string> = {
  k: 'ꯀ', // Kok
  s: 'ꯁ', // Sam
  l: 'ꯂ', // Lai
  m: 'ꯃ', // Mit
  p: 'ꯄ', // Pa
  n: 'ꯅ', // Na
  ch: 'ꯆ', // Chil
  c: 'ꯆ',
  t: 'ꯇ', // Til
  kh: 'ꯈ', // Khou
  ng: 'ꯉ', // Ngou
  th: 'ꯊ', // Thou
  w: 'ꯋ', // Wai
  y: 'ꯌ', // Yang
  h: 'ꯍ', // Huk
  u: 'ꯎ', // Un
  i: 'ꯏ', // I
  ph: 'ꯐ', // Pham
  f: 'ꯐ',
  a: 'ꯑ', // Atiya
  b: 'ꯕ', // Bok (extended)
  g: 'ꯒ', // Gok
  d: 'ꯗ', // Dho
  j: 'ꯖ', // Jham
  r: 'ꯔ', // Rai
};

// Cheitap (Vowel Diacritics on consonants)
export const MEITEI_CHEITAP: Record<string, string> = {
  aa: 'ꯥ',
  a: '', // inherent vowel
  ee: 'ꯤ',
  i: 'ꯤ',
  u: 'ꯨ',
  oo: 'ꯨ',
  e: 'ꯦ',
  o: 'ꯣ',
  ou: 'ꯧ',
  ei: 'ꯩ',
  ng: 'ꯪ', // Nung diacritic
};

// Lonsum Letters (coda consonants at the end of syllables)
export const MEITEI_LONSUM: Record<string, string> = {
  k: 'ꯛ',
  l: 'ꯜ',
  m: 'ꯃ',
  p: 'ꯞ',
  n: 'ꯟ',
  t: 'ꯠ',
  ng: 'ꯡ',
  i: 'ꯢ',
};

// Digits (Cheising)
export const MEITEI_DIGITS: Record<string, string> = {
  '0': '꯰',
  '1': '꯱',
  '2': '꯲',
  '3': '꯳',
  '4': '꯴',
  '5': '꯵',
  '6': '꯶',
  '7': '꯷',
  '8': '꯸',
  '9': '꯹',
};

// Reverse map for Meitei Mayek -> Romanized
const REVERSE_MAYEK_MAP: Record<string, string> = {
  'ꯀ': 'k',
  'ꯁ': 's',
  'ꯂ': 'l',
  'ꯃ': 'm',
  'ꯄ': 'p',
  'ꯅ': 'n',
  'ꯆ': 'ch',
  'ꯇ': 't',
  'ꯈ': 'kh',
  'ꯉ': 'ng',
  'ꯊ': 'th',
  'ꯋ': 'w',
  'ꯌ': 'y',
  'ꯍ': 'h',
  'ꯎ': 'u',
  'ꯏ': 'i',
  'ꯐ': 'ph',
  'ꯑ': 'a',
  'ꯕ': 'b',
  'ꯒ': 'g',
  'ꯗ': 'd',
  'ꯖ': 'j',
  'ꯔ': 'r',
  // Cheitap
  'ꯥ': 'a',
  'ꯤ': 'i',
  'ꯨ': 'u',
  'ꯦ': 'e',
  'ꯣ': 'o',
  'ꯧ': 'ou',
  'ꯩ': 'ei',
  'ꯪ': 'ng',
  '꯭': '',
  // Lonsum
  'ꯛ': 'k',
  'ꯜ': 'l',
  'ꯞ': 'p',
  'ꯟ': 'n',
  'ꯠ': 't',
  'ꯡ': 'ng',
  'ꯢ': 'i',
  // Digits
  '꯰': '0',
  '꯱': '1',
  '꯲': '2',
  '꯳': '3',
  '꯴': '4',
  '꯵': '5',
  '꯶': '6',
  '꯷': '7',
  '꯸': '8',
  '꯹': '9',
  '꯫': '.',
  '꯬': ',',
};

// Verified common Manipuri words lexicon for deterministic and exact transliteration
export const VERIFIED_LEXICON: Record<string, { romanized: string; meitei: string; ipa: string; english: string }> = {
  khurumjari: {
    romanized: 'Khurumjari',
    meitei: 'ꯈꯨꯔꯨꯝꯖꯔꯤ',
    ipa: '/kʰu.ɾum.ɟə.ɾi/',
    english: 'Greetings / Respectful Hello',
  },
  yamna: {
    romanized: 'Yamna',
    meitei: 'ꯌꯥꯝꯅ',
    ipa: '/jam.nə/',
    english: 'Very / A lot',
  },
  fajei: {
    romanized: 'Fajei',
    meitei: 'ꯐꯖꯩ',
    ipa: '/pʰə.ɟɛi/',
    english: 'Beautiful / Nice',
  },
  thabak: {
    romanized: 'Thabak',
    meitei: 'ꯊꯕꯛ',
    ipa: '/tʰə.bək/',
    english: 'Work / Task',
  },
  eikhoi: {
    romanized: 'Eikhoi',
    meitei: 'ꯑꯩꯈꯣꯏ',
    ipa: '/əi.kʰoi/',
    english: 'We / Us',
  },
  nangi: {
    romanized: 'Nangi',
    meitei: 'ꯅꯪꯒꯤ',
    ipa: '/nəŋ.ɡi/',
    english: 'Your / Yours',
  },
  ming: {
    romanized: 'Ming',
    meitei: 'ꯃꯤꯡ',
    ipa: '/miŋ/',
    english: 'Name',
  },
  kari: {
    romanized: 'Kari',
    meitei: 'ꯀꯔꯤ',
    ipa: '/kə.ɾi/',
    english: 'What',
  },
  kourige: {
    romanized: 'Kourige',
    meitei: 'ꯀꯧꯔꯤꯒꯦ',
    ipa: '/kou.ɾi.ɡe/',
    english: 'Is called / Calling',
  },
  chaoba: {
    romanized: 'Chaoba',
    meitei: 'ꯆꯥꯎꯕ',
    ipa: '/tʃau.bə/',
    english: 'Big / Great / Elder',
  },
  yum: {
    romanized: 'Yum',
    meitei: 'ꯌꯨꯝ',
    ipa: '/jum/',
    english: 'House / Home',
  },
  thagatchari: {
    romanized: 'Thagatchari',
    meitei: 'ꯊꯥꯒꯠꯆꯔꯤ',
    ipa: '/tʰa.ɡət.tʃə.ɾi/',
    english: 'Thank you',
  },
  nungshiba: {
    romanized: 'Nungshiba',
    meitei: 'ꯅꯨꯡꯁꯤꯕ',
    ipa: '/nuŋ.ʃi.bə/',
    english: 'Love / Beloved / Affection',
  },
  manipur: {
    romanized: 'Manipur',
    meitei: 'ꯃꯅꯤꯄꯨꯔ',
    ipa: '/mə.ni.puɾ/',
    english: 'Manipur',
  },
  sayol: {
    romanized: 'Sayol',
    meitei: 'ꯁꯥꯌꯣꯜ',
    ipa: '/sa.jol/',
    english: 'Rebirth / Incarnation / Awakening',
  },
  lon: {
    romanized: 'Lon',
    meitei: 'ꯂꯣꯟ',
    ipa: '/lon/',
    english: 'Language / Dialect',
  },
  meeteilon: {
    romanized: 'Meeteilon',
    meitei: 'ꯃꯤꯇꯩꯂꯣꯟ',
    ipa: '/mi.tɛi.lon/',
    english: 'Manipuri Language',
  },
  mayek: {
    romanized: 'Mayek',
    meitei: 'ꯃꯌꯦꯛ',
    ipa: '/mə.jek/',
    english: 'Script / Character',
  },
};

/**
 * Detect script representation
 */
export function detectScript(text: string): 'meitei_mayek' | 'romanized' | 'english' {
  if (!text || text.trim() === '') return 'english';
  
  // Unicode range for Meetei Mayek is \uABC0-\uABFF
  const mayekRegex = /[\uABC0-\uABFF]/;
  if (mayekRegex.test(text)) {
    return 'meitei_mayek';
  }

  const lower = text.toLowerCase().trim();
  // Check known Manipuri romanized words or characteristic syllable patterns
  const words = lower.split(/\s+/);
  const manipuriMarkers = ['khurumjari', 'thagatchari', 'eikhoi', 'nangi', 'chaoba', 'thabak', 'fajei', 'yamna', 'ming', 'meetei', 'lon', 'sayol', 'kari', 'nungshi', 'leibak', 'houbi'];
  const hasMarker = words.some(w => manipuriMarkers.some(m => w.includes(m)));
  if (hasMarker) {
    return 'romanized';
  }

  // Look for Manipuri phonotactic combinations like kh, th, ph, ng, ei, ou
  const phonotacticMatch = (lower.match(/(kh|th|ph|ng|ei|ou|iba|uba|eiba)/g) || []).length;
  if (phonotacticMatch >= Math.max(1, words.length)) {
    return 'romanized';
  }

  return 'english';
}

/**
 * Transliterate Romanized Manipuri text to Meitei Mayek script
 */
export function romanToMeiteiMayek(input: string): string {
  if (!input) return '';

  const words = input.split(' ');
  const convertedWords = words.map(word => {
    // Check lexicon first for gold standard accuracy
    const cleanWord = word.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (VERIFIED_LEXICON[cleanWord]) {
      return VERIFIED_LEXICON[cleanWord].meitei;
    }

    let result = '';
    let i = 0;
    const len = word.length;

    while (i < len) {
      const char = word[i].toLowerCase();
      const nextChar = i + 1 < len ? word[i + 1].toLowerCase() : '';
      const nextTwo = i + 2 < len ? word.slice(i, i + 3).toLowerCase() : '';
      const two = (char + nextChar).toLowerCase();

      // Check digits
      if (MEITEI_DIGITS[char]) {
        result += MEITEI_DIGITS[char];
        i++;
        continue;
      }

      // Check punctuation
      if (char === '.' || char === '!') {
        result += '꯫';
        i++;
        continue;
      }
      if (char === ',' || char === ';') {
        result += '꯬';
        i++;
        continue;
      }

      // Check 3-char clusters (like 'kha', 'tha')
      let matchedConsonant = '';
      let consLen = 0;

      if (MEITEI_CORE_LETTERS[two]) {
        matchedConsonant = MEITEI_CORE_LETTERS[two];
        consLen = 2;
      } else if (MEITEI_CORE_LETTERS[char]) {
        matchedConsonant = MEITEI_CORE_LETTERS[char];
        consLen = 1;
      }

      if (matchedConsonant) {
        result += matchedConsonant;
        i += consLen;

        // Check following vowel/diacritic
        if (i < len) {
          const vTwo = i + 1 < len ? word.slice(i, i + 2).toLowerCase() : '';
          const vOne = word[i].toLowerCase();

          if (MEITEI_CHEITAP[vTwo]) {
            result += MEITEI_CHEITAP[vTwo];
            i += 2;
          } else if (MEITEI_CHEITAP[vOne] !== undefined) {
            result += MEITEI_CHEITAP[vOne];
            i += 1;
          }
        }
      } else {
        // Unmatched character, keep as is
        result += word[i];
        i++;
      }
    }

    return result;
  });

  return convertedWords.join(' ');
}

/**
 * Transliterate Meitei Mayek script to Romanized Manipuri
 */
export function meiteiMayekToRoman(input: string): string {
  if (!input) return '';

  // Check lexicon reverse
  for (const item of Object.values(VERIFIED_LEXICON)) {
    if (input.trim() === item.meitei) {
      return item.romanized;
    }
  }

  let result = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (REVERSE_MAYEK_MAP[ch] !== undefined) {
      result += REVERSE_MAYEK_MAP[ch];
    } else {
      result += ch;
    }
  }

  // Capitalize first letter of sentences
  return result.replace(/(^\s*|\.\s+)([a-z])/g, (_, p1, p2) => p1 + p2.toUpperCase());
}

/**
 * Generate International Phonetic Alphabet (IPA) representation
 */
export function generateIPA(romanOrMeitei: string): string {
  const clean = romanOrMeitei.toLowerCase().trim();
  if (VERIFIED_LEXICON[clean]) {
    return VERIFIED_LEXICON[clean].ipa;
  }

  // Fallback IPA approximation for Manipuri
  let ipa = clean
    .replace(/kh/g, 'kʰ')
    .replace(/th/g, 'tʰ')
    .replace(/ph/g, 'pʰ')
    .replace(/ng/g, 'ŋ')
    .replace(/ch/g, 'tʃ')
    .replace(/j/g, 'ɟ')
    .replace(/y/g, 'j')
    .replace(/aa/g, 'aː')
    .replace(/a/g, 'ə')
    .replace(/ei/g, 'ɛi')
    .replace(/ou/g, 'ou')
    .replace(/r/g, 'ɾ');

  return `/${ipa}/`;
}

/**
 * Levenshtein distance for duplicate detection in submissions
 */
export function calculateStringDistance(a: string, b: string): number {
  const s1 = a.toLowerCase().trim();
  const s2 = b.toLowerCase().trim();
  if (s1 === s2) return 0;
  if (!s1.length) return s2.length;
  if (!s2.length) return s1.length;

  const matrix: number[][] = [];
  for (let i = 0; i <= s2.length; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= s1.length; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= s2.length; i++) {
    for (let j = 1; j <= s1.length; j++) {
      if (s2.charAt(i - 1) === s1.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1, // substitution
          matrix[i][j - 1] + 1,     // insertion
          matrix[i - 1][j] + 1      // deletion
        );
      }
    }
  }

  return matrix[s2.length][s1.length];
}

/**
 * Similarity score between 0.0 and 1.0
 */
export function calculateSimilarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1.0;
  const dist = calculateStringDistance(a, b);
  return Math.max(0, 1 - dist / maxLen);
}

/**
 * Audio Quality Assessment heuristic from raw audio parameters
 */
export function assessAudioQuality(params: {
  durationSeconds: number;
  noiseLevelDb: number;
  silenceRatio: number;
  clippingDetected: boolean;
  expectedMinDuration?: number;
  expectedMaxDuration?: number;
}): {
  qualityScore: number;
  warnings: string[];
  isEligibleForTraining: boolean;
} {
  const warnings: string[] = [];
  let score = 100;

  const minDuration = params.expectedMinDuration || 0.8;
  const maxDuration = params.expectedMaxDuration || 30.0;

  // Duration check
  if (params.durationSeconds < minDuration) {
    score -= 30;
    warnings.push(`Recording is too short (${params.durationSeconds.toFixed(1)}s, minimum required is ${minDuration}s).`);
  } else if (params.durationSeconds > maxDuration) {
    score -= 20;
    warnings.push(`Recording exceeds recommended duration (${params.durationSeconds.toFixed(1)}s).`);
  }

  // Noise check
  if (params.noiseLevelDb > -30) {
    score -= 25;
    warnings.push(`High background noise level detected (${params.noiseLevelDb.toFixed(1)} dB). Please record in a quieter space.`);
  } else if (params.noiseLevelDb > -40) {
    score -= 10;
    warnings.push(`Moderate ambient noise detected (${params.noiseLevelDb.toFixed(1)} dB).`);
  }

  // Silence ratio
  if (params.silenceRatio > 0.45) {
    score -= 20;
    warnings.push(`Excessive silence/lead-in time (${(params.silenceRatio * 100).toFixed(0)}%). Consider trimming.`);
  } else if (params.silenceRatio < 0.02 && params.durationSeconds > 2) {
    score -= 10;
    warnings.push('Audio lacks natural pause boundaries.');
  }

  // Clipping check
  if (params.clippingDetected) {
    score -= 35;
    warnings.push('Audio clipping / peak distortion detected. Please lower your input volume.');
  }

  score = Math.max(0, Math.min(100, score));

  return {
    qualityScore: score,
    warnings,
    isEligibleForTraining: score >= 65 && !params.clippingDetected && params.durationSeconds >= minDuration,
  };
}

/**
 * Supported Manipuri Dialects catalog
 */
export const MANIPURI_DIALECTS = [
  {
    id: 'imphal_central',
    code: 'MNI-IMP',
    name: 'Imphal Central Standard',
    nativeName: 'ꯏꯝꯐꯥꯜ ꯃꯌꯥꯏ ꯂꯣꯟ',
    region: 'Imphal West & Imphal East',
    speakersEstimate: '1,200,000+',
    description: 'The standard prestigious dialect used in education, literature, broadcasting, and government administration.',
    samplePhrase: {
      meitei: 'ꯅꯈꯣꯏ ꯀꯗꯥꯏꯗ ꯆꯠꯂꯤ?',
      romanized: 'Nakhoi kadaida chatli?',
      english: 'Where are you all going?',
    },
  },
  {
    id: 'bishnupur',
    code: 'MNI-BIS',
    name: 'Bishnupur & Loktak Basin',
    nativeName: 'ꯕꯤꯁ꯭ꯅꯨꯄꯨꯔ ꯂꯣꯟ',
    region: 'Bishnupur District & Loktak Lake environs',
    speakersEstimate: '250,000+',
    description: 'Distinctive tonal cadences with preserved archaic verb morphology and Loktak wetland vocabulary.',
    samplePhrase: {
      meitei: 'ꯑꯩꯈꯣꯏ ꯏꯁꯤꯡ ꯂꯥꯎꯅ ꯂꯩꯔꯤ꯫',
      romanized: 'Eikhoi ishing laona leiri.',
      english: 'We live near the open waters.',
    },
  },
  {
    id: 'thoubal',
    code: 'MNI-THB',
    name: 'Thoubal & Kakching',
    nativeName: 'ꯊꯧꯕꯥꯜ-ꯀꯥꯛꯆꯤꯡ ꯂꯣꯟ',
    region: 'Thoubal & Kakching Districts',
    speakersEstimate: '380,000+',
    description: 'Fast rhythmic tempo, high pitch variance, and rich agricultural and artisan idioms.',
    samplePhrase: {
      meitei: 'ꯂꯧ ꯊꯥꯕ ꯂꯣꯏꯔꯕ꯭ꯔꯥ?',
      romanized: 'Lou thaba loirabra?',
      english: 'Has the paddy planting finished?',
    },
  },
  {
    id: 'barak_valley',
    code: 'MNI-BRK',
    name: 'Barak Valley (Cachar / Assam)',
    nativeName: 'ꯕꯔꯥꯛ ꯇꯝꯄꯥꯛ ꯃꯤꯇꯩꯂꯣꯟ',
    region: 'Cachar, Karimganj & Hailakandi (Assam)',
    speakersEstimate: '180,000+',
    description: 'Meetei diaspora dialect with unique loanwords, melodic question intonations, and preserved classical idioms.',
    samplePhrase: {
      meitei: 'ꯑꯩꯈꯣꯏ ꯁꯤꯜꯆꯔ ꯆꯠꯅꯤꯡꯉꯤ꯫',
      romanized: 'Eikhoi Silchar chatning-i.',
      english: 'We wish to go to Silchar.',
    },
  },
  {
    id: 'mandalay',
    code: 'MNI-MDY',
    name: 'Kathe / Mandalay Meitei (Myanmar)',
    nativeName: 'ꯀꯊꯦ ꯃꯤꯇꯩꯂꯣꯟ',
    region: 'Mandalay & Sagaing Division, Myanmar',
    speakersEstimate: '45,000+',
    description: 'Historical royal diaspora variety holding 18th-century syntactic archaisms and traditional weaving terms.',
    samplePhrase: {
      meitei: 'ꯃꯤꯇꯩ ꯍꯧꯔꯛꯐꯝ ꯅꯤꯡꯁꯤꯡꯉꯤ꯫',
      romanized: 'Meetei hourakfam ningshing-i.',
      english: 'Remembering the Meetei roots.',
    },
  },
];
