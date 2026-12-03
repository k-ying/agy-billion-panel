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

test('UI copy uses agy-billion-panel brand, Billion Context status pill, and clear third-party sync labels', () => {
  const html = readFileSync(join(WEB_DIR, 'index.html'), 'utf8');
  const js = readFileSync(join(WEB_DIR, 'app.js'), 'utf8');
  assert.match(html, /<title>agy-billion-panel<\/title>/);
  assert.match(html, /<span class="title">agy-billion-panel<\/span>/);
  assert.match(html, /第三方上下文插件同步（免改源码注入）/);
  assert.match(html, /第三方上下文插件注入设置/);
  assert.match(js, /Billion Context v\$\{esc\(st\.version \|\| '\?'\)\} · 在线/);
  assert.match(js, /CDP调试端口 :\$\{sync\.cdpPort\}/);
  assert.match(js, /CDP端口 :\$\{sync\.cdpPort\}/);
});
