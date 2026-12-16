/*
 * Tech Stack Peek popup.
 *
 * Flow when the popup opens (or "Rescan" is pressed):
 *   1. Find the tab to scan (the active tab, or ?tabId= in the pop-out view).
 *   2. Run the globals probe in the page's MAIN world.
 *   3. Inject lib/detect.js into the isolated world and run detect() there
 *      with the probe snapshot.
 *   4. Render the findings and put a short label on the toolbar badge.
 *
 * Access comes from the activeTab permission, which Chrome grants for the
 * current tab when the toolbar button is clicked. Nothing runs on other pages.
 */
(function () {
  'use strict';

  var Report = globalThis.TechStackPeekReport;
  var probe = globalThis.TechStackPeekProbe;
  var THEME_KEY = 'tsp-theme';

  var $ = function (id) {
    return document.getElementById(id);
  };
  var params = new URLSearchParams(location.search);
  var isPopout = params.has('tabId');

  var state = { tabId: null, url: '', results: [], scannedAt: null };

  // ---------------------------------------------------------------------
  // Theme
  // ---------------------------------------------------------------------

  function currentTheme() {
    var attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'light' || attr === 'dark') return attr;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function syncThemeButton() {
    var next = currentTheme() === 'dark' ? 'light' : 'dark';
    var label = 'Switch to ' + next + ' theme';
    $('theme-toggle').setAttribute('aria-label', label);
    $('theme-toggle').title = label;
  }

  function toggleTheme() {
    var next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch (e) {
      /* storage unavailable: the choice lasts for this view only */
    }
    syncThemeButton();
  }

  // ---------------------------------------------------------------------
  // UI helpers
  // ---------------------------------------------------------------------

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function setStatus(text, kind) {
    var status = $('status');
    status.className = 'status' + (kind ? ' ' + kind : '');
    status.textContent = text || '';
  }

  function hostLabel(url) {
    try {
      var u = new URL(url);
      return u.host || u.protocol.replace(':', '') + ' page';
    } catch (e) {
      return 'Current tab';
    }
  }

  function renderItem(r) {
    var li = el('li');
    var details = el('details', 'tech');
    var summary = el('summary');
    summary.appendChild(el('span', 'tech-name', r.name));
    if (r.version) summary.appendChild(el('span', 'tech-ver', r.version));
    summary.appendChild(el('span', 'spacer'));
    var pill = el('span', 'pill ' + r.confidence, r.confidence === 'confirmed' ? 'Confirmed' : 'Likely');
    summary.appendChild(pill);
    details.appendChild(summary);

    var body = el('div', 'tech-body');
    if (r.details && r.details.length) {
      var dl = el('dl', 'kv');
      r.details.forEach(function (d) {
        dl.appendChild(el('dt', null, d.label));
        dl.appendChild(el('dd', null, d.value));
      });
      body.appendChild(dl);
    }
    body.appendChild(el('p', 'ev-title', 'Evidence'));
    var ul = el('ul', 'ev');
    r.evidence.forEach(function (e) {
      ul.appendChild(el('li', null, e));
    });
    body.appendChild(ul);
    details.appendChild(body);
    li.appendChild(details);
    return li;
  }

  function render(results) {
    var container = $('results');
    container.textContent = '';
    var sum = Report.summary(results);
    var summaryBox = $('summary');
    summaryBox.textContent = '';

    if (!sum.total) {
      summaryBox.hidden = true;
      $('legend').hidden = true;
      var empty = el('div', 'empty');
      empty.appendChild(el('strong', null, 'No known technologies detected'));
      empty.appendChild(
        document.createTextNode(
          'Only what the page exposes in the browser can be seen. Server-side software and response headers are not visible to extensions.'
        )
      );
      container.appendChild(empty);
      return;
    }

    [
      [sum.total, sum.total === 1 ? 'technology' : 'technologies'],
      [sum.confirmed, 'confirmed'],
      [sum.likely, 'likely']
    ].forEach(function (pair) {
      var chip = el('span', 'chip');
      chip.appendChild(el('strong', null, String(pair[0])));
      chip.appendChild(document.createTextNode(' ' + pair[1]));
      summaryBox.appendChild(chip);
    });
    summaryBox.hidden = false;

    Report.groupByCategory(results).forEach(function (group) {
      var section = el('section', 'group');
      var headingId = 'group-' + group.id;
      section.setAttribute('aria-labelledby', headingId);
      var h2 = el('h2');
      h2.id = headingId;
      h2.appendChild(el('span', null, group.label));
      h2.appendChild(el('span', 'count', String(group.items.length)));
      section.appendChild(h2);
      var ul = el('ul', 'items');
      group.items.forEach(function (r) {
        ul.appendChild(renderItem(r));
      });
      section.appendChild(ul);
      container.appendChild(section);
    });
    $('legend').hidden = false;
  }

  // ---------------------------------------------------------------------
  // Badge
  // ---------------------------------------------------------------------

  function updateBadge(tabId, results) {
    var badge = Report.badgeFor(results);
    try {
      chrome.action.setBadgeBackgroundColor({ tabId: tabId, color: '#00a67d' });
      if (chrome.action.setBadgeTextColor) chrome.action.setBadgeTextColor({ tabId: tabId, color: '#ffffff' });
      chrome.action.setBadgeText({ tabId: tabId, text: badge.text });
      chrome.action.setTitle({ tabId: tabId, title: badge.title });
    } catch (e) {
      /* badge is cosmetic */
    }
  }

  // ---------------------------------------------------------------------
  // Scanning
  // ---------------------------------------------------------------------

  async function getTargetTab() {
    if (isPopout) {
      var id = Number(params.get('tabId'));
      try {
        return await chrome.tabs.get(id);
      } catch (e) {
        return null;
      }
    }
    var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs[0] || null;
  }

  function detectInPage(globals) {
    // Runs in the page's isolated world, where lib/detect.js was injected.
    return {
      results: globalThis.TechStackPeek.detect(document, globals),
      url: location.href
    };
  }

  function friendlyError(err) {
    var msg = String((err && err.message) || err || '');
    if (/Cannot access contents of url|Missing host permission|Cannot access a chrome|cannot be scripted|extensions gallery/i.test(msg)) {
      return isPopout
        ? 'That tab cannot be scanned. Either it is a page browsers protect from extensions, or access ended because the tab was reloaded or navigated. Open the page and click the toolbar button again.'
        : 'This page cannot be scanned. Browsers block extensions on some pages, such as settings, the extension store and local files.';
    }
    if (/No tab with id|tab was closed/i.test(msg)) return 'That tab is no longer open.';
    if (/Frame with ID 0 was removed|showing error page/i.test(msg)) return 'The page is still loading or showed an error. Try again in a moment.';
    return 'Scan failed: ' + msg;
  }

  async function scan() {
    $('copy').disabled = true;
    $('rescan').disabled = true;
    $('results').textContent = '';
    $('summary').hidden = true;
    $('legend').hidden = true;
    setStatus('Scanning this page…', 'busy');

    try {
      var tab = await getTargetTab();
      if (!tab || typeof tab.id !== 'number') {
        setStatus(isPopout ? 'That tab is no longer open.' : 'No active tab found.', 'error');
        return;
      }
      state.tabId = tab.id;
      if (tab.url) {
        state.url = tab.url;
        $('page-host').textContent = hostLabel(tab.url);
      }
      var reason = Report.restrictedReason(tab.url);
      if (reason) {
        setStatus(reason + ' Open a regular website and try again.', 'note');
        updateBadge(tab.id, []);
        return;
      }

      var target = { tabId: tab.id };
      var globals = {};
      try {
        var probeRun = await chrome.scripting.executeScript({ target: target, world: 'MAIN', func: probe });
        globals = (probeRun && probeRun[0] && probeRun[0].result) || {};
      } catch (probeErr) {
        // Fall back to DOM-only detection, but surface access errors.
        if (/Cannot access|Missing host permission|cannot be scripted|extensions gallery/i.test(String(probeErr && probeErr.message))) {
          throw probeErr;
        }
        globals = {};
      }

      await chrome.scripting.executeScript({ target: target, files: ['lib/detect.js'] });
      var run = await chrome.scripting.executeScript({ target: target, func: detectInPage, args: [globals] });
      var payload = run && run[0] && run[0].result;
      if (!payload || !Array.isArray(payload.results)) throw new Error('The page did not return any results.');

      state.results = payload.results;
      state.url = payload.url || state.url;
      state.scannedAt = new Date();
      $('page-host').textContent = hostLabel(state.url);
      $('page-host').title = state.url;

      setStatus('');
      render(state.results);
      updateBadge(tab.id, state.results);
      $('copy').disabled = false;
    } catch (err) {
      setStatus(friendlyError(err), 'error');
    } finally {
      $('rescan').disabled = false;
    }
  }

  // ---------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------

  async function copyReport() {
    var text = Report.toText(state.results, {
      url: state.url,
      date: state.scannedAt ? state.scannedAt.toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : ''
    });
    var ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch (e) {
      var area = el('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        ok = document.execCommand('copy');
      } catch (e2) {
        ok = false;
      }
      area.remove();
    }
    var btn = $('copy');
    btn.textContent = ok ? 'Copied' : 'Copy failed';
    setTimeout(function () {
      btn.textContent = 'Copy as text';
    }, 1600);
  }

  function popOut() {
    if (state.tabId === null) return;
    chrome.tabs.create({ url: chrome.runtime.getURL('popup/popup.html?tabId=' + state.tabId) });
    window.close();
  }

  // ---------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------

  document.addEventListener('DOMContentLoaded', function () {
    $('version').textContent = chrome.runtime.getManifest().version;
    if (isPopout) {
      document.body.classList.add('popout');
      $('popout').hidden = true;
    }
    syncThemeButton();
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncThemeButton);
    $('theme-toggle').addEventListener('click', toggleTheme);
    $('popout').addEventListener('click', popOut);
    $('rescan').addEventListener('click', scan);
    $('copy').addEventListener('click', copyReport);
    scan();
  });
})();
