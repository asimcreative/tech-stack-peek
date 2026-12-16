'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const report = require('../extension/lib/report.js');
const { scan } = require('./helpers');

const sample = [
  { id: 'jquery', name: 'jQuery', category: 'library', confidence: 'confirmed', version: '3.7.1', evidence: ['jQuery.fn.jquery = 3.7.1'] },
  { id: 'laravel', name: 'Laravel', category: 'framework', confidence: 'likely', evidence: ['XSRF-TOKEN cookie'] },
  { id: 'livewire', name: 'Livewire', category: 'framework', confidence: 'confirmed', evidence: ['window.Livewire is defined'] },
  {
    id: 'shopify',
    name: 'Shopify',
    category: 'cms',
    confidence: 'confirmed',
    details: [{ label: 'Theme', value: 'Dawn (id 1)' }],
    evidence: ['window.Shopify is defined']
  }
];

test('groupByCategory keeps category order, confirmed first, and drops empty groups', () => {
  const groups = report.groupByCategory(sample);
  assert.deepEqual(groups.map((g) => g.id), ['cms', 'framework', 'library']);
  assert.deepEqual(groups[1].items.map((i) => i.id), ['livewire', 'laravel']);
});

test('summary counts confirmed and likely', () => {
  assert.deepEqual(report.summary(sample), { total: 4, confirmed: 3, likely: 1 });
  assert.deepEqual(report.summary([]), { total: 0, confirmed: 0, likely: 0 });
});

test('badgeFor picks the main platform by priority', () => {
  assert.deepEqual(report.badgeFor(sample), { text: 'SHOP', title: 'Tech Stack Peek: Shopify' });
  assert.equal(report.badgeFor(sample.slice(0, 3)).text, 'LW');
});

test('badgeFor prefers a confirmed platform over a likely one', () => {
  const list = [
    { id: 'wordpress', name: 'WordPress', category: 'cms', confidence: 'likely', evidence: ['x'] },
    { id: 'nextjs', name: 'Next.js', category: 'framework', confidence: 'confirmed', evidence: ['x'] }
  ];
  assert.equal(report.badgeFor(list).text, 'NEXT');
});

test('badgeFor falls back to a count, then to empty', () => {
  const list = [{ id: 'gtm', name: 'Google Tag Manager', category: 'analytics', confidence: 'confirmed', evidence: ['x'] }];
  assert.equal(report.badgeFor(list).text, '1');
  assert.deepEqual(report.badgeFor([]), { text: '', title: 'Tech Stack Peek' });
  assert.ok(report.badgeFor(sample).text.length <= 4);
});

test('toText produces a readable grouped report', () => {
  const text = report.toText(sample, { url: 'https://example.com/', date: '2026-12-16' });
  assert.equal(
    text,
    [
      'Tech Stack Peek report',
      'URL: https://example.com/',
      'Scanned: 2026-12-16',
      '4 found (3 confirmed, 1 likely)',
      '',
      'CMS / E-commerce',
      '- Shopify [confirmed]',
      '    Theme: Dawn (id 1)',
      '    evidence: window.Shopify is defined',
      '',
      'Frameworks',
      '- Livewire [confirmed]',
      '    evidence: window.Livewire is defined',
      '- Laravel [likely]',
      '    evidence: XSRF-TOKEN cookie',
      '',
      'JS libraries',
      '- jQuery 3.7.1 [confirmed]',
      '    evidence: jQuery.fn.jquery = 3.7.1'
    ].join('\n')
  );
});

test('toText says so when nothing was found', () => {
  assert.ok(report.toText([], {}).endsWith('No known technologies were detected on this page.'));
});

test('restrictedReason flags browser pages and extension stores only', () => {
  assert.ok(report.restrictedReason('chrome://extensions/'));
  assert.ok(report.restrictedReason('edge://settings'));
  assert.ok(report.restrictedReason('about:blank'));
  assert.match(report.restrictedReason('https://chromewebstore.google.com/detail/x'), /stores/);
  assert.match(report.restrictedReason('https://microsoftedge.microsoft.com/addons/detail/x'), /stores/);
  assert.equal(report.restrictedReason('https://example.com/'), null);
  assert.equal(report.restrictedReason('http://127.0.0.1:8080/'), null);
  assert.equal(report.restrictedReason(undefined), null);
});

test('every detector maps to a category the popup knows', () => {
  const known = new Set(report.CATEGORY_ORDER.map((c) => c.id));
  const html = `<html data-wf-page="1"><head>
    <meta name="generator" content="WordPress 6.5">
    <script src="https://cdn.tailwindcss.com"></script>
    <script src="https://www.googletagmanager.com/gtm.js?id=GTM-X1"></script>
    <script src="/cdn-cgi/scripts/x/cloudflare-static/rocket-loader.min.js"></script>
    </head><body><app-root ng-version="17.0.0"></app-root></body></html>`;
  const { results } = scan(html);
  assert.ok(results.length >= 5);
  for (const r of results) assert.ok(known.has(r.category), `${r.id} has unknown category ${r.category}`);
});
