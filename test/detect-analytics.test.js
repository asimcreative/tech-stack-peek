'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { scan } = require('./helpers');

const details = (r) => Object.fromEntries((r.details || []).map((d) => [d.label, d.value]));

test('GTM: script, noscript iframe and container id', () => {
  const { byId } = scan(
    `<head><script async src="https://www.googletagmanager.com/gtm.js?id=GTM-ABC1234"></script></head>
     <body><noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-ABC1234"></iframe></noscript></body>`,
    { setup: "window.dataLayer = []; window.google_tag_manager = { 'GTM-ABC1234': {} };" }
  );
  assert.equal(byId.gtm.confidence, 'confirmed');
  assert.equal(details(byId.gtm).Container, 'GTM-ABC1234');
});

test('GTM: a plain dataLayer array is not GTM', () => {
  assert.equal(scan('<body></body>', { setup: 'window.dataLayer = [];' }).byId.gtm, undefined);
});

test('Google Analytics: gtag.js with GA4 id', () => {
  const { byId } = scan('<head><script async src="https://www.googletagmanager.com/gtag/js?id=G-TEST12345"></script></head>', {
    setup: 'window.gtag = function () {};'
  });
  assert.equal(byId['google-analytics'].confidence, 'confirmed');
  assert.equal(details(byId['google-analytics'])['Measurement id'], 'G-TEST12345');
  assert.equal(byId.gtm, undefined);
});

test('Google Analytics: legacy analytics.js', () => {
  const { byId } = scan('<head><script src="https://www.google-analytics.com/analytics.js"></script></head>');
  assert.equal(byId['google-analytics'].confidence, 'confirmed');
});

test('Google Analytics: a bare gtag() stub is likely only; Ads-only gtag is not GA', () => {
  assert.equal(scan('<body></body>', { setup: 'window.gtag = function () {};' }).byId['google-analytics'].confidence, 'likely');
  assert.equal(
    scan('<head><script src="https://www.googletagmanager.com/gtag/js?id=AW-123456"></script></head>').byId['google-analytics'],
    undefined
  );
});

test('Google Ads: an Ads-only tag is Google Ads and not Google Analytics', () => {
  const { byId } = scan(
    `<head><script async src="https://www.googletagmanager.com/gtag/js?id=AW-123456789"></script>
    <script>window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} gtag('js', new Date()); gtag('config', 'AW-123456789');</script></head>`,
    { setup: "window.gtag = function () {}; window.google_tag_manager = { 'AW-123456789': {} };" }
  );
  assert.equal(byId['google-ads'].confidence, 'confirmed');
  assert.equal(details(byId['google-ads'])['Conversion id'], 'AW-123456789');
  assert.equal(byId['google-analytics'], undefined);
});

test('Google Ads and Google Analytics sharing one tag are both reported', () => {
  const { byId } = scan(
    `<head><script async src="https://www.googletagmanager.com/gtag/js?id=AW-123456789"></script>
    <script>gtag('config', 'AW-123456789'); gtag("config", "G-TEST12345");</script></head>`,
    { setup: 'window.gtag = function () {};' }
  );
  assert.equal(details(byId['google-ads'])['Conversion id'], 'AW-123456789');
  assert.equal(details(byId['google-analytics'])['Measurement id'], 'G-TEST12345');
});

test('Meta Pixel: fbevents.js, fbq and pixel id', () => {
  const { byId } = scan(
    `<head><script async src="https://connect.facebook.net/en_US/fbevents.js"></script>
     <script>fbq('init', '1234567890123'); fbq('track', 'PageView');</script></head>
     <body><noscript><img height="1" width="1" src="https://www.facebook.com/tr?id=1234567890123&ev=PageView&noscript=1"></noscript></body>`,
    { setup: "window.fbq = function () {}; window.fbq.version = '2.9.170';" }
  );
  assert.equal(byId['meta-pixel'].confidence, 'confirmed');
  assert.equal(details(byId['meta-pixel'])['Pixel id'], '1234567890123');
});

test('Meta Pixel: Facebook like-button SDK is not the pixel', () => {
  assert.equal(scan('<head><script src="https://connect.facebook.net/en_US/sdk.js"></script></head>').byId['meta-pixel'], undefined);
});

test('Hotjar: script and site id', () => {
  const { byId } = scan('<head><script async src="https://static.hotjar.com/c/hotjar-3456789.js?sv=6"></script></head>', {
    setup: 'window.hj = function () {}; window._hjSettings = { hjid: 3456789, hjsv: 6 };'
  });
  assert.equal(byId.hotjar.confidence, 'confirmed');
  assert.equal(details(byId.hotjar)['Site id'], '3456789');
});

test('Hotjar: absent on plain pages', () => {
  assert.equal(scan('<body><a href="https://www.hotjar.com">Hotjar</a></body>').byId.hotjar, undefined);
});

test('Microsoft Clarity: tag script and project id', () => {
  const { byId } = scan('<head><script async src="https://www.clarity.ms/tag/abcd1234ef"></script></head>', {
    setup: 'window.clarity = function () {};'
  });
  assert.equal(byId.clarity.confidence, 'confirmed');
  assert.equal(details(byId.clarity)['Project id'], 'abcd1234ef');
});

test('Microsoft Clarity: absent on plain pages', () => {
  assert.equal(scan('<body></body>').byId.clarity, undefined);
});

test('Cloudflare: same-origin /cdn-cgi/ scripts confirm', () => {
  const { byId } = scan(
    `<body><a href="/cdn-cgi/l/email-protection#abc">email</a>
     <script src="/cdn-cgi/scripts/5c5dd728/cloudflare-static/email-decode.min.js"></script></body>`,
    { url: 'https://www.example.com/' }
  );
  assert.equal(byId.cloudflare.confidence, 'confirmed');
  assert.equal(byId.cloudflare.category, 'hosting');
  assert.equal(byId.cloudflare.evidence.length, 2);
});

test('Cloudflare: challenge platform reference in inline script', () => {
  const { byId } = scan(
    "<body><script>(function(){var a=document.createElement('script');a.src='/cdn-cgi/challenge-platform/scripts/jsd/main.js';})();</script></body>"
  );
  assert.equal(byId.cloudflare.confidence, 'confirmed');
});

test('Cloudflare: cdnjs and the analytics beacon do not prove Cloudflare hosting', () => {
  const { byId } = scan(
    '<head><script src="https://cdnjs.cloudflare.com/ajax/libs/lodash.js/4.17.21/lodash.min.js"></script></head>'
  );
  assert.equal(byId.cloudflare, undefined);
  const beacon = scan('<body><script defer src="https://static.cloudflareinsights.com/beacon.min.js"></script></body>');
  assert.equal(beacon.byId.cloudflare.confidence, 'likely');
});

test('Cloudflare: /cdn-cgi/ in an image path does not count', () => {
  assert.equal(scan('<body><img src="/cdn-cgi/image/width=200/a.jpg"></body>').byId.cloudflare, undefined);
});

test('Vercel: insights script path is a likely hint', () => {
  const { byId } = scan('<body><script defer src="/_vercel/insights/script.js"></script></body>');
  assert.equal(byId.vercel.confidence, 'likely');
  assert.equal(scan('<body><script src="/vercel/app.js"></script></body>').byId.vercel, undefined);
});
