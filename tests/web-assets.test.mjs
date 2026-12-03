import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const WEB_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'sidecars', 'panel', 'web');

test('index.html loads /preload.js and loads /app.js as classic script for plugin:// compatibility', () => {
  const html = readFileSync(join(WEB_DIR, 'index.html'), 'utf8');
  assert.match(html, /<script\s+src="\/preload\.js"><\/script>/);
  assert.match(html, /<script\s+src="\/app\.js"><\/script>/);
  assert.doesNotMatch(html, /<script[^>]*type=["']module["'][^>]*src=["']\/app\.js["']/);
});
