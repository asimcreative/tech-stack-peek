'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const extDir = path.join(__dirname, '..', 'extension');
const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
const pkg = require('../package.json');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

test('manifest is MV3 with only activeTab and scripting', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'scripting']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
});

test('manifest metadata matches package.json', () => {
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.author, 'Muhammad Asim Saleem');
  assert.equal(manifest.homepage_url, 'https://github.com/asimcreative/tech-stack-peek');
});

test('every file the manifest references exists', () => {
  const files = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon)
  ];
  for (const file of files) assert.ok(fs.existsSync(path.join(extDir, file)), `missing ${file}`);
});

test('popup references existing scripts and the files injected at runtime exist', () => {
  const html = fs.readFileSync(path.join(extDir, 'popup', 'popup.html'), 'utf8');
  const refs = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 5);
  for (const ref of refs) assert.ok(fs.existsSync(path.join(extDir, 'popup', ref)), `missing ${ref}`);
  const popupJs = fs.readFileSync(path.join(extDir, 'popup', 'popup.js'), 'utf8');
  for (const m of popupJs.matchAll(/files:\s*\[([^\]]+)\]/g)) {
    for (const f of m[1].match(/'([^']+)'/g).map((s) => s.slice(1, -1))) {
      assert.ok(fs.existsSync(path.join(extDir, f)), `missing injected ${f}`);
    }
  }
});

test('extension code makes no network requests and loads no remote code', () => {
  const code = walk(extDir).filter((f) => /\.(js|html)$/.test(f));
  for (const file of code) {
    const src = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|new\s+WebSocket|importScripts\s*\(/, file);
    assert.doesNotMatch(src, /<script[^>]+src="https?:/i, file);
    assert.doesNotMatch(src, /\beval\s*\(|new Function\s*\(/, file);
  }
});

test('icons exist in all required sizes', () => {
  for (const size of [16, 32, 48, 128]) {
    const file = path.join(extDir, 'icons', `icon-${size}.png`);
    const buf = fs.readFileSync(file);
    assert.equal(buf.readUInt32BE(16), size, `icon-${size}.png width`);
    assert.equal(buf.readUInt32BE(20), size, `icon-${size}.png height`);
  }
});
