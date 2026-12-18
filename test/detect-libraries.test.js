'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { scan } = require('./helpers');

test('jQuery: runtime version wins over file name', () => {
  const { byId } = scan('<head><script src="https://code.jquery.com/jquery-3.6.0.min.js"></script></head>', {
    setup: `function jQuery() {} jQuery.fn = { jquery: '3.7.1' }; window.jQuery = jQuery;`
  });
  assert.equal(byId.jquery.confidence, 'confirmed');
  assert.equal(byId.jquery.version, '3.7.1');
  assert.equal(byId.jquery.evidence.length, 2);
});

test('jQuery: version from CDN path and from WordPress ?ver=', () => {
  const cdn = scan('<head><script src="https://cdnjs.cloudflare.com/ajax/libs/jquery/3.5.1/jquery.min.js"></script></head>');
  assert.equal(cdn.byId.jquery.version, '3.5.1');
  const wp = scan('<head><script src="/wp-includes/js/jquery/jquery.min.js?ver=3.7.1"></script></head>');
  assert.equal(wp.byId.jquery.version, '3.7.1');
});

test('jQuery: plugins and migrate are not jQuery itself', () => {
  const { byId } = scan(
    '<head><script src="/js/jquery-migrate.min.js"></script><script src="/js/jquery.validate.min.js"></script><script src="/js/jquery-ui.min.js"></script></head>'
  );
  assert.equal(byId.jquery, undefined);
});

test('Alpine.js: global and CDN script', () => {
  const { byId } = scan(
    '<head><script defer src="https://cdn.jsdelivr.net/npm/alpinejs@3.13.5/dist/cdn.min.js"></script></head><body><div x-data="{open:false}"></div></body>',
    { setup: "window.Alpine = { version: '3.13.5' };" }
  );
  assert.equal(byId.alpine.confidence, 'confirmed');
  assert.equal(byId.alpine.version, '3.13.5');
});

test('Alpine.js: x-data markup alone is likely; nothing otherwise', () => {
  assert.equal(scan('<body><div x-data="{}"></div></body>').byId.alpine.confidence, 'likely');
  assert.equal(scan('<body><div data-x="1"></div></body>').byId.alpine, undefined);
});

test('Bootstrap: CSS file with version in path', () => {
  const { byId } = scan(
    '<head><link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css"></head>'
  );
  assert.equal(byId.bootstrap.confidence, 'confirmed');
  assert.equal(byId.bootstrap.version, '5.3.3');
});

test('Bootstrap: runtime plugin VERSION', () => {
  const { byId } = scan('<body></body>', { setup: "window.bootstrap = { Tooltip: { VERSION: '5.2.0' } };" });
  assert.equal(byId.bootstrap.confidence, 'confirmed');
  assert.equal(byId.bootstrap.version, '5.2.0');
});

test('Bootstrap: class-name heuristic is likely and needs several patterns', () => {
  const html = `<body><nav class="navbar navbar-expand-lg"></nav><div class="row"><div class="col-md-6">
    <input class="form-control"><a class="btn btn-primary">Go</a></div></div></body>`;
  assert.equal(scan(html).byId.bootstrap.confidence, 'likely');
  assert.equal(scan('<body><div class="row"><div class="col-md-6 card"></div></div></body>').byId.bootstrap, undefined);
});

test('Tailwind: Play CDN is confirmed', () => {
  assert.equal(scan('<head><script src="https://cdn.tailwindcss.com"></script></head>').byId.tailwind.confidence, 'confirmed');
});

test('Tailwind: the v4 @tailwindcss/browser build is confirmed, with a version when the URL pins one', () => {
  const major = scan('<head><script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script></head>').byId.tailwind;
  assert.equal(major.confidence, 'confirmed');
  assert.equal(major.version, undefined, 'a bare major tag is not reported as a version');
  const pinned = scan('<head><script src="https://unpkg.com/@tailwindcss/browser@4.1.11/dist/index.global.js"></script></head>').byId.tailwind;
  assert.equal(pinned.confidence, 'confirmed');
  assert.equal(pinned.version, '4.1.11');
  assert.equal(scan('<head><script src="https://cdn.jsdelivr.net/npm/@tailwindcss/typography@0.5.16"></script></head>').byId.tailwind, undefined);
});

test('Tailwind: utility-heavy markup is likely', () => {
  const html = `<body class="bg-gray-50 text-slate-900">
    <div class="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <h1 class="text-3xl font-bold tracking-tight text-gray-900 md:text-4xl">Title</h1>
      <button class="rounded-md bg-emerald-600 px-3 py-2 text-white hover:bg-emerald-500 focus-visible:outline-2">Go</button>
      <p class="mt-4 w-[42rem] text-gray-600">Body</p>
    </div></body>`;
  const r = scan(html).byId.tailwind;
  assert.equal(r.confidence, 'likely');
  assert.ok(r.evidence.length >= 2);
});

test('Tailwind: --tw- custom properties plus a few classes are likely', () => {
  const html = `<head><style>*,::before{--tw-ring-offset-width:0px;--tw-shadow:0 0 #0000}</style></head>
    <body><div class="flex px-4 py-2 mt-4 mb-2 gap-3"></div></body>`;
  assert.equal(scan(html).byId.tailwind.confidence, 'likely');
});

test('Tailwind: a few generic class names are not enough', () => {
  const html = '<body><div class="container flex text-center hidden mt-4 p-2"><span class="bg-blue-500">x</span></div></body>';
  assert.equal(scan(html).byId.tailwind, undefined);
});

test('Tailwind: Bootstrap-style spacing and breakpoint prefixes are not Tailwind', () => {
  const html = `<body><div class="xl:container lg:flex-nowrap md:d-flex lg:navbar-expand 2xl:container">
    <div class="p-2 m-1 gap-2 p-0 px-3 py-2 mt-3 mb-4"><a class="btn btn-primary">Go</a></div></div></body>`;
  assert.equal(scan(html).byId.tailwind, undefined);
});

test('Stripe.js: script from js.stripe.com', () => {
  const { byId } = scan('<head><script src="https://js.stripe.com/v3/"></script></head>', {
    setup: 'window.Stripe = function () {};'
  });
  assert.equal(byId.stripe.confidence, 'confirmed');
});

test('Stripe.js: a lookalike host is ignored', () => {
  assert.equal(scan('<head><script src="https://js.stripe.com.evil.example/v3/"></script></head>').byId.stripe, undefined);
});
