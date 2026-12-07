import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEB_DIR = join(REPO_ROOT, 'sidecars', 'panel', 'web');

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

test('Overview session open button switches to embedded Console tab using #/session/ hash route', () => {
  const js = readFileSync(join(WEB_DIR, 'app.js'), 'utf8');
  const mainJs = readFileSync(join(REPO_ROOT, 'sidecars', 'panel', 'main.mjs'), 'utf8');
  assert.match(js, /function openSessionInConsole\(sessionId\)/);
  assert.match(js, /#\/session\/\$\{encodeURIComponent\(sid\)\}/);
  assert.match(js, /openSessionInConsole\(sid\)/);
  assert.match(mainJs, /#\/session\/\$\{encodeURIComponent\(rawId\)\}/);
});

test('AInstall.md defines interactive dialog installation flow and READMEs reference it', () => {
  const ainstall = readFileSync(join(REPO_ROOT, 'AInstall.md'), 'utf8');
  const readmeEn = readFileSync(join(REPO_ROOT, 'README.md'), 'utf8');
  const readmeZh = readFileSync(join(REPO_ROOT, 'README.zh-CN.md'), 'utf8');
  assert.match(ainstall, /ask_question/);
  assert.match(ainstall, /18789/);
  assert.match(ainstall, /512000/);
  assert.match(ainstall, /outputTokens.*32768/);
  assert.match(ainstall, /maxSummaryBytes.*262144/);
  assert.match(readmeEn, /AInstall\.md/);
  assert.match(readmeZh, /AInstall\.md/);
});

test('Settings view exposes mode-aware plugin self-updater card and backend routes', () => {
  const html = readFileSync(join(WEB_DIR, 'index.html'), 'utf8');
  const js = readFileSync(join(WEB_DIR, 'app.js'), 'utf8');
  const mainJs = readFileSync(join(REPO_ROOT, 'sidecars', 'panel', 'main.mjs'), 'utf8');
  assert.match(html, /agy-billion-panel 插件本体更新/);
  assert.match(html, /id="plugin-install-mode"/);
  assert.match(html, /id="btn-plugin-check"/);
  assert.match(html, /id="btn-plugin-update"/);
  assert.match(html, /id="btn-plugin-reload"/);
  assert.match(js, /\/api\/plugin\/info/);
  assert.match(js, /\/api\/plugin\/update/);
  assert.match(js, /\/api\/plugin\/reload/);
  assert.match(mainJs, /app\.api\('\/api\/plugin\/update'/);
  assert.match(mainJs, /app\.api\('\/api\/plugin\/reload'/);
});

test('Settings view exposes cross-platform launcher generator card and AInstall covers Win/Linux', () => {
  const html = readFileSync(join(WEB_DIR, 'index.html'), 'utf8');
  const js = readFileSync(join(WEB_DIR, 'app.js'), 'utf8');
  const mainJs = readFileSync(join(REPO_ROOT, 'sidecars', 'panel', 'main.mjs'), 'utf8');
  const ainstall = readFileSync(join(REPO_ROOT, 'AInstall.md'), 'utf8');

  assert.match(html, /按需代理与 CDP 独立启动器/);
  assert.match(html, /id="btn-create-launcher"/);
  assert.match(html, /id="btn-reveal-launcher"/);
  assert.match(js, /\/api\/launcher\/create/);
  assert.match(js, /data\.launcherHint/);
  assert.match(mainJs, /app\.api\('\/api\/launcher\/create'/);
  assert.match(mainJs, /app\.api\('\/api\/launcher\/info'/);
  assert.match(ainstall, /install\.ps1/);
  assert.match(ainstall, /create-windows-launcher\.ps1/);
  assert.match(ainstall, /create-linux-launcher\.sh/);
  assert.match(ainstall, /Invoke-RestMethod/);
});

test('Settings view orders the 5 cards as requested and renders them as collapsible sections', () => {
  const html = readFileSync(join(WEB_DIR, 'index.html'), 'utf8');
  const css = readFileSync(join(WEB_DIR, 'styles.css'), 'utf8');
  const js = readFileSync(join(WEB_DIR, 'app.js'), 'utf8');

  const titlesInOrder = [
    '按需代理与 CDP 独立启动器',
    '第三方上下文插件注入设置',
    'Antigravity 压缩配置与防踩坑自检',
    'agy-billion-panel 插件本体更新',
    'Billion Context 本体安装与更新',
  ];
  let prevIdx = -1;
  for (const title of titlesInOrder) {
    const idx = html.indexOf(`<span class="settings-head-title">${title}</span>`);
    assert.ok(idx > prevIdx, `Expected "${title}" after index ${prevIdx}, got ${idx}`);
    prevIdx = idx;
  }

  const collapsedMatches = html.match(/class="card settings-section is-collapsed"/g) || [];
  assert.equal(collapsedMatches.length, 5);
  assert.match(css, /\.settings-section\.is-collapsed\s+\.settings-body\s*\{\s*display:\s*none;/);
  assert.match(css, /\.settings-section\.is-collapsed\s+\.settings-chevron\s*\{\s*transform:\s*rotate\(-90deg\);/);
  assert.match(js, /function setSectionExpanded\(/);
  assert.match(js, /SETTINGS_EXPANDED_KEY/);
});

test('Settings config save & reload trigger bili POST /__bili/config/reload and AInstall documents it', () => {
  const html = readFileSync(join(WEB_DIR, 'index.html'), 'utf8');
  const js = readFileSync(join(WEB_DIR, 'app.js'), 'utf8');
  const mainJs = readFileSync(join(REPO_ROOT, 'sidecars', 'panel', 'main.mjs'), 'utf8');
  const ainstall = readFileSync(join(REPO_ROOT, 'AInstall.md'), 'utf8');

  assert.match(html, /id="btn-reload-config"/);
  assert.match(js, /function formatReloadToast\(/);
  assert.match(js, /\/api\/bili\/config\/reload/);
  assert.match(mainJs, /reloadBiliConfig\(paths\.biliBase\)/);
  assert.match(mainJs, /app\.api\('\/api\/bili\/config\/reload'/);
  assert.match(ainstall, /\/__bili\/config\/reload/);
});

test('Settings tab renders subtle orange update indicator dots and daily auto-check toggle', () => {
  const html = readFileSync(join(WEB_DIR, 'index.html'), 'utf8');
  const css = readFileSync(join(WEB_DIR, 'styles.css'), 'utf8');
  const js = readFileSync(join(WEB_DIR, 'app.js'), 'utf8');
  const mainJs = readFileSync(join(REPO_ROOT, 'sidecars', 'panel', 'main.mjs'), 'utf8');

  assert.match(html, /id="tab-settings-dot"/);
  assert.match(html, /id="dot-plugin-update"/);
  assert.match(html, /id="dot-bili-core"/);
  assert.match(html, /id="toggle-auto-update"/);
  assert.match(css, /\.tab-update-dot\s*\{/);
  assert.match(css, /\.update-dot\s*\{/);
  assert.match(js, /function renderUpdateIndicators\(/);
  assert.match(js, /autoCheckUpdates/);
  assert.match(mainJs, /createUpdateScheduler/);
  assert.match(mainJs, /autoCheckUpdates/);
});

test('READMEs, AInstall.md consent gate, and plugin UI prominently disclose upstream thought_signature bug', () => {
  const readmeEn = readFileSync(join(REPO_ROOT, 'README.md'), 'utf8');
  const readmeZh = readFileSync(join(REPO_ROOT, 'README.zh-CN.md'), 'utf8');
  const ainstall = readFileSync(join(REPO_ROOT, 'AInstall.md'), 'utf8');
  const html = readFileSync(join(WEB_DIR, 'index.html'), 'utf8');
  const css = readFileSync(join(WEB_DIR, 'styles.css'), 'utf8');
  const js = readFileSync(join(WEB_DIR, 'app.js'), 'utf8');
  const mainJs = readFileSync(join(REPO_ROOT, 'sidecars', 'panel', 'main.mjs'), 'utf8');

  // Bilingual README warnings
  assert.match(readmeEn, /\[!WARNING\]/);
  assert.match(readmeEn, /thought_signature/);
  assert.match(readmeEn, /original \(stock\) Antigravity/);
  assert.match(readmeEn, /issues\/7977/);
  assert.match(readmeZh, /\[!WARNING\]/);
  assert.match(readmeZh, /thought_signature/);
  assert.match(readmeZh, /原版 Antigravity/);
  assert.match(readmeZh, /issues\/7977/);

  // AInstall.md Phase 0 mandatory blocking consent dialog precedes Phase 1
  const phase0Idx = ainstall.indexOf('## Phase 0 — Mandatory Upstream Bug Consent Dialog');
  const phase1Idx = ainstall.indexOf('## Phase 1 — Silent Pre-Flight Probe');
  assert.ok(phase0Idx > 0 && phase1Idx > phase0Idx, 'Phase 0 consent gate must precede Phase 1');
  assert.match(ainstall, /thought_signature/);
  assert.match(ainstall, /原版 Antigravity/);
  assert.match(ainstall, /不同意 \/ 暂不安装/);
  assert.match(ainstall, /IMMEDIATELY STOP/);

  // Plugin UI prominent banner & Settings warning + backend issue opener
  assert.match(html, /id="upstream-bug-notice"/);
  assert.match(html, /id="bili-upstream-bug-notice"/);
  assert.match(html, /id="btn-upstream-issue"/);
  assert.match(html, /id="btn-toggle-upstream-notice"/);
  assert.match(html, /thought_signature/);
  assert.match(html, /原版 Antigravity/);
  assert.match(css, /\.upstream-alert\s*\{/);
  assert.match(js, /UPSTREAM_NOTICE_COLLAPSED_KEY/);
  assert.match(js, /\/api\/open-upstream-issue/);
  assert.match(mainJs, /app\.api\('\/api\/open-upstream-issue'/);
});
