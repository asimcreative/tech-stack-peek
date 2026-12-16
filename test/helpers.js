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
