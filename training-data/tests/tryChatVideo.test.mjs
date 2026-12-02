// ADM-1365 phase 2c, on AADML's embedded chat (ADM-1419): a video-understanding model's Try chat takes one MP4 (up to
// 20 MB) beside up to four photos; every other chat takes photos only; a text-only model's Try takes nothing. The chat
// applies these limits (src/composables/useComposerAttachments.js allowedFiles, tested in AADML's own suite).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const chatVue = readFileSync(new URL('../src/components/AssistantChat.vue', import.meta.url), 'utf8');

test('Training Data\'s chat is AADML\'s embedded chat, never a chat of its own', () => {
  assert.match(chatVue, /import\('\.\/embeddedChat\.js'\)/);
  const loader = readFileSync(new URL('../src/components/embeddedChat.js', import.meta.url), 'utf8');
  assert.match(loader, /import EmbeddedChat from '..\/..\/..\/src\/components\/chat\/EmbeddedChat.vue'/);
  assert.doesNotMatch(chatVue, /ChatConnection|applyEvent|sendHitlResponse/);
});

test('photos are JPEG, PNG or WebP, four at most, and a chat that watches video takes one MP4 beside them', () => {
  assert.match(chatVue, /const PHOTO_TYPES = \['image\/jpeg', 'image\/png', 'image\/webp'\]/);
  assert.match(chatVue, /const MAX_PHOTOS = 4/);
  assert.match(chatVue, /const MAX_BYTES = 20 \* 1024 \* 1024/);
  assert.match(chatVue, /props\.acceptsVideo \? \{ 'image\/\*': MAX_PHOTOS, \[VIDEO_TYPE\]: 1 \}/);
});

test('a chat that takes no photos offers no attachment at all', () => {
  assert.match(chatVue, /:allow-attachments="acceptsPhotos"/);
});
