'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { scan } = require('./helpers');

const BLANK = '<!doctype html><html><head><title>Plain</title></head><body><h1>Hi</h1></body></html>';

test('blank page detects nothing', () => {
  assert.deepEqual(scan(BLANK).results, []);
});

test('Shopify: confirmed from globals with theme details', () => {
  const { byId } = scan(
    '<html><head><script src="//cdn.shopify.com/s/files/1/0001/t/1/assets/theme.js"></script></head><body></body></html>',
    {
      url: 'https://shop.example.pk/',
      setup: `window.Shopify = { shop: 'example-pk.myshopify.com', currency: { active: 'PKR' },
        theme: { name: 'Dawn', id: 1357, role: 'main', schema_name: 'Dawn', schema_version: '15.0.0' } };`
    }
  );
  const r = byId.shopify;
  assert.equal(r.confidence, 'confirmed');
  assert.equal(r.category, 'cms');
  assert.ok(r.evidence.some((e) => e.includes('window.Shopify')));
  assert.ok(r.evidence.some((e) => e.includes('cdn.shopify.com')));
  const details = Object.fromEntries(r.details.map((d) => [d.label, d.value]));
  assert.equal(details.Theme, 'Dawn (id 1357)');
  assert.equal(details['Theme base'], 'Dawn 15.0.0');
  assert.equal(details['Shop domain'], 'example-pk.myshopify.com');
  assert.equal(details.Currency, 'PKR');
});

test('Shopify: same-origin /cdn/shop/ assets confirm without globals', () => {
  const { byId } = scan('<head><link rel="stylesheet" href="/cdn/shop/t/4/assets/base.css"></head>', {
    url: 'https://store.example.com/'
  });
  assert.equal(byId.shopify.confidence, 'confirmed');
});

test('Shopify: a hotlinked product image alone is only likely', () => {
  const { byId } = scan('<body><img src="https://cdn.shopify.com/s/files/1/0001/products/a.jpg"></body>');
  assert.equal(byId.shopify.confidence, 'likely');
});

test('Shopify: unrelated CDNs are not Shopify', () => {
  const { byId } = scan('<head><script src="https://cdn.shopifyfans.example/x.js"></script></head>');
  assert.equal(byId.shopify, undefined);
});

test('WordPress: generator version and same-origin wp-content', () => {
  const { byId } = scan(
    `<head><meta name="generator" content="WordPress 6.5.2">
     <link rel="https://api.w.org/" href="https://blog.example.com/wp-json/">
     <link rel="stylesheet" href="/wp-content/themes/twentytwentyfour/style.css"></head>`,
    { url: 'https://blog.example.com/' }
  );
  assert.equal(byId.wordpress.confidence, 'confirmed');
  assert.equal(byId.wordpress.version, '6.5.2');
  assert.equal(byId.wordpress.evidence.length, 3);
});

test('WordPress: wp-content only on a foreign host is likely', () => {
  const { byId } = scan('<body><img src="https://other-site.com/wp-content/uploads/a.png"></body>', {
    url: 'https://example.com/'
  });
  assert.equal(byId.wordpress.confidence, 'likely');
});

test('WordPress: the words in page text do not count', () => {
  const { byId } = scan('<body><p>We moved off /wp-content/ and WordPress last year.</p></body>');
  assert.equal(byId.wordpress, undefined);
});

test('WooCommerce: plugin assets and params', () => {
  const { byId } = scan(
    `<head><meta name="generator" content="WooCommerce 8.9.1">
     <script src="/wp-content/plugins/woocommerce/assets/js/frontend/add-to-cart.min.js"></script></head>
     <body class="woocommerce woocommerce-page"></body>`,
    { setup: 'window.wc_add_to_cart_params = { ajax_url: "/wp-admin/admin-ajax.php" };' }
  );
  assert.equal(byId.woocommerce.confidence, 'confirmed');
  assert.equal(byId.woocommerce.version, '8.9.1');
  assert.equal(byId.wordpress.confidence, 'confirmed');
});

test('WooCommerce: body class alone is likely; absent otherwise', () => {
  assert.equal(scan('<body class="woocommerce-page"></body>').byId.woocommerce.confidence, 'likely');
  assert.equal(scan('<body class="shop-page"></body>').byId.woocommerce, undefined);
});

test('Magento: x-magento-init and mage RequireJS modules confirm', () => {
  const { byId } = scan(
    `<head><script src="/static/version1712345678/frontend/Magento/luma/en_US/requirejs/require.js"></script></head>
     <body><script type="text/x-magento-init">{"*":{}}</script></body>`,
    { setup: `window.require = { s: { contexts: { _: { defined: { 'mage/cookies': {}, 'Magento_Ui/js/core/app': {}, jquery: {} } } } } };` }
  );
  assert.equal(byId.magento.confidence, 'confirmed');
  assert.ok(byId.magento.evidence[0].startsWith('2 RequireJS modules'));
});

test('Magento: static path alone is only likely', () => {
  const { byId } = scan(
    '<head><link rel="stylesheet" href="/static/version1712345678/frontend/Vendor/theme/en_US/css/styles-m.css"></head>'
  );
  assert.equal(byId.magento.confidence, 'likely');
});

test('Magento: a generic RequireJS site or /static/ folder is not Magento', () => {
  const { byId } = scan('<head><script src="/static/js/main.js"></script></head>', {
    setup: `window.require = { s: { contexts: { _: { defined: { jquery: {}, app: {} } } } } };`
  });
  assert.equal(byId.magento, undefined);
});

test('Wix: generator and parastorage runtime', () => {
  const { byId } = scan(
    `<head><meta name="generator" content="Wix.com Website Builder">
     <script src="https://static.parastorage.com/services/wix-thunderbolt/dist/main.js"></script></head>`
  );
  assert.equal(byId.wix.confidence, 'confirmed');
  assert.equal(byId.wix.evidence.length, 2);
});

test('Wix: wixstatic image alone is likely; nothing otherwise', () => {
  assert.equal(scan('<body><img src="https://static.wixstatic.com/media/a.jpg"></body>').byId.wix.confidence, 'likely');
  assert.equal(scan('<head><meta name="generator" content="Hugo 0.125"></head>').byId.wix, undefined);
});

test('Squarespace: context global and asset hosts', () => {
  const { byId } = scan('<head><script src="https://assets.squarespace.com/universal/scripts-compressed/common.js"></script></head>', {
    setup: 'window.Static = { SQUARESPACE_CONTEXT: { website: {} } };'
  });
  assert.equal(byId.squarespace.confidence, 'confirmed');
  assert.equal(byId.squarespace.evidence.length, 2);
});

test('Squarespace: unrelated Static global is ignored', () => {
  const { byId } = scan('<body></body>', { setup: 'window.Static = { config: {} };' });
  assert.equal(byId.squarespace, undefined);
});

test('Webflow: data-wf-page on html', () => {
  const { byId } = scan(
    '<html data-wf-page="65a1b2" data-wf-site="65a1b0"><head><meta name="generator" content="Webflow"></head><body></body></html>'
  );
  assert.equal(byId.webflow.confidence, 'confirmed');
  assert.equal(byId.webflow.evidence.length, 2);
});

test('Webflow: lookalike attributes do not count', () => {
  const { byId } = scan('<html data-wf-theme="x"><body data-page-id="1"></body></html>');
  assert.equal(byId.webflow, undefined);
});
