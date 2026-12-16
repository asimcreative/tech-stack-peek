'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { scan } = require('./helpers');

test('Next.js: Pages Router via __NEXT_DATA__ script and /_next/ assets', () => {
  const { byId } = scan(
    `<head><script src="/_next/static/chunks/main-abc.js" defer></script></head>
     <body><div id="__next"></div><script id="__NEXT_DATA__" type="application/json">{"buildId":"b1"}</script></body>`,
    { setup: `window.__NEXT_DATA__ = { buildId: 'b1' }; window.next = { version: '14.2.3' };` }
  );
  const r = byId.nextjs;
  assert.equal(r.confidence, 'confirmed');
  assert.equal(r.version, '14.2.3');
  assert.deepEqual(
    Object.fromEntries(r.details.map((d) => [d.label, d.value])),
    { 'Build id': 'b1', Router: 'Pages Router' }
  );
  // React is implied by Next.js even when no fiber markers were sampled.
  assert.equal(byId.react.confidence, 'likely');
});

test('Next.js: App Router flight data', () => {
  const { byId } = scan('<body></body>', { setup: 'self.__next_f = [[1, "x"]];' });
  assert.equal(byId.nextjs.confidence, 'confirmed');
  assert.ok(byId.nextjs.evidence[0].includes('App Router'));
});

test('Next.js: a folder named "next" is not Next.js', () => {
  const { byId } = scan('<head><script src="/next/static/app.js"></script></head><body><div id="next"></div></body>');
  assert.equal(byId.nextjs, undefined);
});

test('Nuxt: Nuxt 3 payload, assets and version', () => {
  const { byId } = scan(
    `<head><link rel="modulepreload" href="/_nuxt/entry.abc.js"></head>
     <body><div id="__nuxt"></div><script type="application/json" id="__NUXT_DATA__">[]</script></body>`,
    {
      setup: `document.getElementById('__nuxt').__vue_app__ = { version: '3.4.27', $nuxt: { versions: { nuxt: '3.11.2' } } };`
    }
  );
  assert.equal(byId.nuxt.confidence, 'confirmed');
  assert.equal(byId.nuxt.version, '3.11.2');
  assert.equal(byId.vue.confidence, 'confirmed');
  assert.equal(byId.vue.version, '3.4.27');
});

test('Nuxt: mount element alone is likely; nothing on plain pages', () => {
  assert.equal(scan('<body><div id="__nuxt"></div></body>').byId.nuxt.confidence, 'likely');
  assert.equal(scan('<body><div id="nuxt-like"></div></body>').byId.nuxt, undefined);
});

test('React: fiber markers confirm', () => {
  const { byId } = scan('<body><div id="root"><span>x</span></div></body>', {
    setup: `document.getElementById('root')['__reactContainer$r4nd0m'] = {};`
  });
  assert.equal(byId.react.confidence, 'confirmed');
  assert.ok(byId.react.evidence[0].includes('__reactContainer$'));
});

test('React: data-reactroot confirms', () => {
  assert.equal(scan('<body><div data-reactroot=""></div></body>').byId.react.confidence, 'confirmed');
});

test('React: a #root div by itself is not React', () => {
  assert.equal(scan('<body><div id="root"></div></body>').byId.react, undefined);
});

test('Vue: Vue 2 instance marker with version', () => {
  const { byId } = scan('<body><div id="app"></div></body>', {
    setup: `function Vue() {} Vue.version = '2.6.14'; var vm = new Vue(); vm.$root = vm;
      document.getElementById('app').__vue__ = vm;`
  });
  assert.equal(byId.vue.confidence, 'confirmed');
  assert.equal(byId.vue.version, '2.6.14');
});

test('Vue: scoped-style attributes alone are likely', () => {
  const { byId } = scan('<body><div data-v-1a2b3c4d class="card"></div></body>');
  assert.equal(byId.vue.confidence, 'likely');
});

test('Vue: v- text and unrelated data attributes are not Vue', () => {
  const { byId } = scan('<body><div data-v-name="x" data-view="grid">v-if v-for</div></body>');
  assert.equal(byId.vue, undefined);
});

test('Angular: ng-version attribute', () => {
  const { byId } = scan('<body><app-root ng-version="17.3.4"></app-root></body>', {
    setup: 'window.getAllAngularTestabilities = function () { return []; };'
  });
  assert.equal(byId.angular.confidence, 'confirmed');
  assert.equal(byId.angular.version, '17.3.4');
  assert.equal(byId.angular.evidence.length, 2);
});

test('Angular: AngularJS markup is reported separately, not as Angular', () => {
  const { byId } = scan('<body ng-app="shop"><div class="ng-scope"></div></body>', {
    setup: "window.angular = { version: { full: '1.8.2' } };"
  });
  assert.equal(byId.angular, undefined);
  assert.equal(byId.angularjs.confidence, 'confirmed');
  assert.equal(byId.angularjs.version, '1.8.2');
});

test('AngularJS: absent on plain pages', () => {
  assert.equal(scan('<body><div class="scope"></div></body>').byId.angularjs, undefined);
});

test('Inertia: #app data-page JSON', () => {
  const page = JSON.stringify({ component: 'Dashboard/Index', props: { user: null }, url: '/dashboard', version: 'a1b2' });
  const { byId } = scan(`<body><div id="app" data-page='${page}'></div></body>`);
  assert.equal(byId.inertia.confidence, 'confirmed');
  assert.deepEqual(
    Object.fromEntries(byId.inertia.details.map((d) => [d.label, d.value])),
    { 'Page component': 'Dashboard/Index', 'Asset version': 'a1b2' }
  );
});

test('Inertia: data-page that is not an Inertia page object is ignored', () => {
  assert.equal(scan('<body><div id="app" data-page="home"></div></body>').byId.inertia, undefined);
  assert.equal(scan(`<body><div id="app" data-page='{"title":"x"}'></div></body>`).byId.inertia, undefined);
});

test('Livewire: global, wire:id and script', () => {
  const { byId } = scan(
    `<body><div wire:id="abc123"></div><script src="/livewire/livewire.min.js?id=239a5c52"></script></body>`,
    { setup: 'window.Livewire = { start() {} };' }
  );
  assert.equal(byId.livewire.confidence, 'confirmed');
  assert.equal(byId.livewire.evidence.length, 3);
  assert.equal(byId.laravel.confidence, 'likely');
});

test('Livewire: absent on plain pages', () => {
  assert.equal(scan('<body><div data-wire="x"></div></body>').byId.livewire, undefined);
});

test('Laravel: XSRF-TOKEN plus csrf-token meta is likely, never confirmed', () => {
  const { byId } = scan('<head><meta name="csrf-token" content="t"></head><body></body>', {
    cookies: ['XSRF-TOKEN=secretvalue']
  });
  assert.equal(byId.laravel.confidence, 'likely');
  assert.equal(byId.laravel.evidence.length, 2);
  // Cookie values must never leak into evidence.
  assert.ok(!JSON.stringify(byId.laravel).includes('secretvalue'));
});

test('Laravel: Inertia plus XSRF-TOKEN is likely', () => {
  const page = JSON.stringify({ component: 'Home', props: {}, url: '/' });
  const { byId } = scan(`<body><div id="app" data-page='${page}'></div></body>`, { cookies: ['XSRF-TOKEN=x'] });
  assert.equal(byId.laravel.confidence, 'likely');
});

test('Laravel: a lone XSRF-TOKEN cookie is not enough', () => {
  assert.equal(scan('<body></body>', { cookies: ['XSRF-TOKEN=x'] }).byId.laravel, undefined);
});

test('Laravel: Rails csrf meta tags are not Laravel', () => {
  const { byId } = scan(
    '<head><meta name="csrf-param" content="authenticity_token"><meta name="csrf-token" content="t"></head>',
    { cookies: ['XSRF-TOKEN=x'] }
  );
  assert.equal(byId.laravel, undefined);
});
