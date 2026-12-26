import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deleteLastCodePoint,
  findQwertyKey,
  getQwertyKeyboardRows,
} from './meiteiKeyboardLayout';

test('QWERTY base layout maintains standard 10 / 10 / 9 / 7 row counts', () => {
  const { numberRow, alphaRows } = getQwertyKeyboardRows('base');
  assert.equal(numberRow.length, 10);
  assert.equal(alphaRows[0].length, 10);
  assert.equal(alphaRows[1].length, 9);
  assert.equal(alphaRows[2].length, 7);
  assert.equal(alphaRows[0].map(k => k.qwerty).join(''), 'QWERTYUIOP');
  assert.equal(alphaRows[1].map(k => k.qwerty).join(''), 'ASDFGHJKL');
  assert.equal(alphaRows[2].map(k => k.qwerty).join(''), 'ZXCVBNM');
});

test('QWERTY shift and symbols layers provide full Cheitap and Lonsum sets', () => {
  const shift = getQwertyKeyboardRows('shift');
  assert.equal(shift.alphaRows[0].length, 10);
  assert.equal(shift.alphaRows[1].length, 9);
  assert.equal(shift.alphaRows[2].length, 7);

  const shiftLonsumM = shift.alphaRows[2].find(k => k.qwerty === 'M');
  assert.equal(shiftLonsumM?.mayek, 'ꯝ');

  const symbols = getQwertyKeyboardRows('symbols');
  assert.equal(symbols.alphaRows[0].length, 10);
  assert.equal(symbols.alphaRows[1].length, 9);
  assert.equal(symbols.alphaRows[2].length, 7);
});

test('findQwertyKey maps physical QWERTY keys accurately across base and shift', () => {
  assert.equal(findQwertyKey('k', false)?.mayek, 'ꯀ');
  assert.equal(findQwertyKey('k', true)?.mayek, 'ꯛ');
  assert.equal(findQwertyKey('t', false)?.mayek, 'ꯇ');
  assert.equal(findQwertyKey('t', true)?.mayek, 'ꯊ');
  assert.equal(findQwertyKey('1', false)?.mayek, '꯱');
  assert.equal(findQwertyKey('1', true)?.mayek, 'ꯥ');
  assert.equal(findQwertyKey('Enter', false), null);
});

test('deleteLastCodePoint cleanly removes one Meitei Mayek character or diacritic', () => {
  assert.equal(deleteLastCodePoint('ꯀꯣꯛ'), 'ꯀꯣ');
  assert.equal(deleteLastCodePoint('ꯀꯣ'), 'ꯀ');
  assert.equal(deleteLastCodePoint('ꯀ'), '');
  assert.equal(deleteLastCodePoint(''), '');
});
