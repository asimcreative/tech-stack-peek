'use strict';

const { JSDOM } = require('jsdom');
const { techStackPeekProbe } = require('../extension/lib/probe.js');

/**
 * Builds a jsdom window that can evaluate code "inside the page", the same
 * way the MAIN-world injection does in Chrome.
 */
function makeDom(html, { url = 'https://example.com/', setup = '', cookies = [] } = {}) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: false });
  for (const cookie of cookies) dom.window.document.cookie = cookie;
  if (setup) dom.window.eval(setup);
  return dom;
}

/** Runs the real probe through toString(), proving it is self-contained. */
function runProbe(dom) {
  const source = `(${techStackPeekProbe.toString()})()`;
  return JSON.parse(JSON.stringify(dom.window.eval(source)));
}

module.exports = { makeDom, runProbe };

const { detect } = require('../extension/lib/detect.js');

/**
 * End-to-end helper: build the page, run the probe in it (MAIN world
 * stand-in), then run the detector on the document (isolated world stand-in).
 */
function scan(html, options = {}) {
  const dom = makeDom(html, options);
  const snapshot = runProbe(dom);
  const results = detect(dom.window.document, snapshot);
  const byId = Object.fromEntries(results.map((r) => [r.id, r]));
  return { results, byId, snapshot };
}

module.exports.scan = scan;
