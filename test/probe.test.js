'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { makeDom, runProbe } = require('./helpers');

test('probe on an empty page reports nothing', () => {
  const snap = runProbe(makeDom('<!doctype html><html><body><p>Hello</p></body></html>'));
  assert.equal(snap.ok, true);
  assert.equal(snap.shopify, null);
  assert.equal(snap.next, null);
  assert.equal(snap.react, null);
  assert.equal(snap.vue, null);
  assert.equal(snap.jquery, null);
  assert.equal(snap.livewire, false);
  assert.deepEqual(snap.gtmContainers, []);
  assert.equal(snap.fbq, null);
});

test('probe reads Shopify theme, currency and shop', () => {
  const snap = runProbe(
    makeDom('<body></body>', {
      setup: `window.Shopify = { shop: 'demo.myshopify.com', country: 'PK', locale: 'en',
        currency: { active: 'PKR', rate: '1.0' },
        theme: { name: 'Dawn', id: 123456789, role: 'main', schema_name: 'Dawn', schema_version: '15.0.0' },
        routes: { root: '/' } };`
    })
  );
  assert.deepEqual(snap.shopify, {
    shop: 'demo.myshopify.com',
    theme: { name: 'Dawn', id: '123456789', role: 'main', schemaName: 'Dawn', schemaVersion: '15.0.0' },
    currency: 'PKR',
    country: 'PK',
    locale: 'en',
    hasRoutes: true
  });
});

test('probe finds React fiber keys and legacy root container on elements', () => {
  const dom = makeDom('<body><div id="root"><main><button>Go</button></main></div></body>');
  dom.window.eval(`
    document.getElementById('root')['__reactContainer$abc123'] = {};
    document.querySelector('main')['__reactFiber$abc123'] = {};
  `);
  const snap = runProbe(dom);
  assert.deepEqual(snap.react.markers.sort(), ['__reactContainer$', '__reactFiber$']);

  const legacy = makeDom('<body><div id="app"></div></body>', {
    setup: `document.getElementById('app')._reactRootContainer = {}; window.React = { version: '16.14.0' };`
  });
  const legacySnap = runProbe(legacy);
  assert.deepEqual(legacySnap.react, { markers: ['_reactRootContainer'], version: '16.14.0' });
});

test('probe reads Vue 3 app version and Vue 2 constructor version', () => {
  const v3 = runProbe(
    makeDom('<body><div id="app" data-v-app></div></body>', {
      setup: `document.getElementById('app').__vue_app__ = { version: '3.4.21' };`
    })
  );
  assert.deepEqual(v3.vue, { markers: ['__vue_app__'], version: '3.4.21' });

  const v2 = runProbe(
    makeDom('<body><div id="app"></div></body>', {
      setup: `function Vue() {} Vue.version = '2.7.16';
        var vm = new Vue(); vm.$root = vm;
        document.getElementById('app').__vue__ = vm;`
    })
  );
  assert.deepEqual(v2.vue, { markers: ['__vue__'], version: '2.7.16' });
});

test('probe reads Next.js and Nuxt globals', () => {
  const next = runProbe(
    makeDom('<body><div id="__next"></div></body>', {
      setup: `window.__NEXT_DATA__ = { buildId: 'abc', props: {} }; window.next = { version: '14.2.3' };`
    })
  );
  assert.deepEqual(next.next, { version: '14.2.3', buildId: 'abc', pagesRouter: true, appRouter: false });

  const app = runProbe(makeDom('<body></body>', { setup: `self.__next_f = [[0]];` }));
  assert.equal(app.next.appRouter, true);

  const nuxt = runProbe(
    makeDom('<body><div id="__nuxt"></div></body>', {
      setup: `window.__NUXT__ = {}; document.getElementById('__nuxt').__vue_app__ =
        { version: '3.4.0', $nuxt: { versions: { nuxt: '3.11.2' } } };`
    })
  );
  assert.deepEqual(nuxt.nuxt, { nuxtGlobal: true, nuxtInstance: false, version: '3.11.2' });
});

test('probe reads library versions', () => {
  const snap = runProbe(
    makeDom('<body></body>', {
      setup: `
        function jQuery() {} jQuery.fn = { jquery: '3.7.1' };
        jQuery.fn.tooltip = function () {}; jQuery.fn.tooltip.Constructor = { VERSION: '4.6.2' };
        window.jQuery = jQuery;
        window.Alpine = { version: '3.13.5' };
        window.Livewire = {};
        window.Stripe = function () {};
        window.angular = { version: { full: '1.8.3' } };
        window.getAllAngularTestabilities = function () { return []; };
      `
    })
  );
  assert.deepEqual(snap.jquery, { version: '3.7.1' });
  assert.equal(snap.bootstrapVersion, '4.6.2');
  assert.deepEqual(snap.alpine, { version: '3.13.5' });
  assert.equal(snap.livewire, true);
  assert.equal(snap.stripe, true);
  assert.deepEqual(snap.angularjs, { version: '1.8.3' });
  assert.deepEqual(snap.angular, { testability: true, ngDebug: false });
});

test('probe ignores a "$" or "jQuery" that is not jQuery', () => {
  const snap = runProbe(makeDom('<body></body>', { setup: `window.jQuery = function () {};` }));
  assert.equal(snap.jquery, null);
});

test('probe reads analytics globals', () => {
  const snap = runProbe(
    makeDom('<body></body>', {
      setup: `
        window.dataLayer = [];
        window.google_tag_manager = { 'GTM-ABC123': {}, 'G-XYZ789': {}, dataLayer: {} };
        window.gtag = function () {};
        window.fbq = function () {}; window.fbq.version = '2.9.150';
        window.hj = function () {}; window._hjSettings = { hjid: 1234567 };
        window.clarity = function () {};
        window.ga = function () {}; window.ga.create = function () {};
      `
    })
  );
  assert.deepEqual(snap.gtmContainers, ['GTM-ABC123']);
  assert.deepEqual(snap.gaIds, ['G-XYZ789']);
  assert.equal(snap.dataLayer, true);
  assert.equal(snap.gtag, true);
  assert.equal(snap.universalAnalytics, true);
  assert.deepEqual(snap.fbq, { version: '2.9.150' });
  assert.deepEqual(snap.hotjar, { id: '1234567' });
  assert.equal(snap.clarity, true);
});

test('probe survives hostile getters', () => {
  const snap = runProbe(
    makeDom('<body></body>', {
      setup: `Object.defineProperty(window, 'Shopify', { get() { throw new Error('nope'); } });`
    })
  );
  assert.equal(snap.ok, true);
  assert.equal(snap.shopify, null);
});
