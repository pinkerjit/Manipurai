import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateWordUpload,
  validateSentenceUpload,
  validateAudioUpload,
  parseCsvLine,
  parseBulkUploadInput,
  formatBytes,
} from './adminUploadUtils';

test('validateWordUpload requires English and at least one Manipuri script', () => {
  assert.equal(validateWordUpload({ wordEnglish: '', wordRomanized: 'Ishing' }).valid, false);
  assert.equal(validateWordUpload({ wordEnglish: 'Water', wordRomanized: '', wordMeitei: '' }).valid, false);
  assert.equal(validateWordUpload({ wordEnglish: 'Water', wordRomanized: 'Ishing' }).valid, true);
  assert.equal(validateWordUpload({ wordEnglish: 'Water', wordMeitei: 'ꯏꯁꯤꯡ' }).valid, true);
});

test('validateSentenceUpload requires English and Manipuri text', () => {
  assert.equal(validateSentenceUpload({ english: '', romanized: 'Khurumjari' }).valid, false);
  assert.equal(validateSentenceUpload({ english: 'Hello', romanized: '' }).valid, false);
  assert.equal(validateSentenceUpload({ english: 'Hello', romanized: 'Khurumjari' }).valid, true);
});

test('validateAudioUpload requires transcript and audio data', () => {
  assert.equal(validateAudioUpload({ transcript: '', audioDataUrl: 'data:audio/wav;base64,AA==' }).valid, false);
  assert.equal(validateAudioUpload({ transcript: 'Khurumjari', audioDataUrl: '' }).valid, false);
  assert.equal(validateAudioUpload({ transcript: 'Khurumjari', audioDataUrl: 'data:audio/wav;base64,AA==' }).valid, true);
});

test('parseCsvLine handles quoted commas', () => {
  const cols = parseCsvLine('"Water, fresh",Ishing,ꯏꯁꯤꯡ,"Clear drinking water",noun,Nature');
  assert.deepEqual(cols, ['Water, fresh', 'Ishing', 'ꯏꯁꯤꯡ', 'Clear drinking water', 'noun', 'Nature']);
});

test('parseBulkUploadInput parses JSON words and auto-fills Meitei Mayek', () => {
  const res = parseBulkUploadInput(
    JSON.stringify([{ wordEnglish: 'Water', wordRomanized: 'Ishing', meaning: 'H2O' }]),
    'word'
  );
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].wordEnglish, 'Water');
    assert.ok(res.items[0].wordMeitei.length > 0);
  }
});

test('parseBulkUploadInput parses CSV with headers for sentences', () => {
  const csv = [
    'english,romanized,category',
    '"Good morning",Ayukki khurumjari,Greetings',
    '"Thank you",Thagatchari,Politeness',
  ].join('\n');
  const res = parseBulkUploadInput(csv, 'sentence');
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.items.length, 2);
    assert.equal(res.items[0].english, 'Good morning');
    assert.equal(res.items[1].category, 'Politeness');
    assert.ok(res.items[0].meiteiMayek.length > 0);
  }
});

test('formatBytes formats byte sizes cleanly', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(1048576), '1.00 MB');
});
