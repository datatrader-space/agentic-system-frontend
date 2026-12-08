import test from 'node:test';
import assert from 'node:assert/strict';
import { U } from './uuid.mjs';
import { dataCount, toCard } from '../src/api/training.js';

const row = extra => ({ ref: 'p1', id: U(1), name: 'P', created_at: '2026-12-01T00:00:00Z', ...extra });
const photoWords = { one: 'photo', many: 'photos' };

test('a photo project card still counts Images (its items is null)', () => {
  assert.equal(dataCount(row({ photos: 3, items: null, item_words: photoWords })), '3 Images');
  assert.equal(dataCount(row({ photos: 1 })), '1 Image');
  assert.equal(dataCount(row({ photos: null, items: null })), '0 Images');
});

test('an item project card counts its items in their own words, never its 0 photos', () => {
  assert.equal(dataCount(row({ photos: 0, items: 12, item_words: { one: 'recording', many: 'recordings' } })), '12 Recordings');
  assert.equal(dataCount(row({ photos: 0, items: 1, item_words: { one: 'clip', many: 'clips' } })), '1 Clip');
  assert.equal(dataCount(row({ photos: 0, items: 0, item_words: { one: 'table', many: 'tables' } })), '0 Tables');
  assert.equal(dataCount(row({ photos: 0, items: 4, item_words: { one: 'photo or clip', many: 'photos and clips' } })), '4 Photos and clips');
  assert.equal(toCard(row({ photos: 0, items: 2, item_words: { one: 'text', many: 'texts' } })).data, '2 Texts');
});

test('a language-model or data-only project card keeps its count (items null)', () => {
  assert.equal(dataCount(row({ family: 'llm', examples: 5, items: null, item_words: { one: 'text', many: 'texts' } })), '5 Examples');
  assert.equal(dataCount(row({ family: 'llm', examples: 1 })), '1 Example');
  assert.equal(dataCount(row({ photos: 0, items: null, item_words: photoWords })), '0 Images');
});
