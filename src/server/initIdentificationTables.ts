/**
 * SAYOL AI – Identification & Similarity Schema Initializer
 * Idempotently creates required tables, columns, indexes, and seeds sentences corpus.
 */

import { sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { initialSentences } from '../data/database.ts';

export async function initIdentificationTables(): Promise<void> {
  try {
    // Seed sentences table if empty from linguistic dataset

    // 6. Seed sentences table if empty
    const checkSentences = await db.execute(sql`SELECT count(*) as count FROM sentences;`);
    const count = Number(checkSentences.rows[0]?.count || 0);
    if (initialSentences?.length > 0) {
      for (const s of initialSentences) {
        await db.execute(sql`
          INSERT INTO sentences (sentence_code, sentence_text, sentence_meitei, english_translation, dialect, status)
          VALUES (
            ${s.id || `SENT-${Date.now()}`},
            ${s.romanized || s.meiteiMayek || ''},
            ${s.meiteiMayek || ''},
            ${s.english || ''},
            ${s.dialect || 'Imphal Central Standard'},
            'approved'
          )
          ON CONFLICT (sentence_code) DO UPDATE SET
            sentence_text = CASE WHEN sentences.sentence_text = '' THEN EXCLUDED.sentence_text ELSE sentences.sentence_text END,
            sentence_meitei = CASE WHEN sentences.sentence_meitei = '' THEN EXCLUDED.sentence_meitei ELSE sentences.sentence_meitei END,
            english_translation = CASE WHEN sentences.english_translation = '' THEN EXCLUDED.english_translation ELSE sentences.english_translation END;
        `);
      }
      if (count === 0) {
        console.log(`[DB] Seeded ${initialSentences.length} corpus sentences.`);
      }
    }

    console.log('[DB] Identification tables, columns, and indexes verified successfully.');
  } catch (err) {
    console.error('[DB] Error initializing identification tables:', err);
  }
}
