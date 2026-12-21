/*
 * Tech Stack Peek - report helpers shared by the popup and the tests:
 * grouping findings by category, a plain-text export, and the toolbar
 * badge label.
 */
(function (root) {
  'use strict';

  var CATEGORY_ORDER = [
    { id: 'cms', label: 'CMS / E-commerce' },
    { id: 'framework', label: 'Frameworks' },
    { id: 'library', label: 'JS libraries' },
    { id: 'analytics', label: 'Analytics & marketing' },
    { id: 'hosting', label: 'Hosting / CDN hints' }
  ];

  // Badge priority: the first match wins. Labels must fit the badge (4 chars).
  var BADGE = [
    ['shopify', 'SHOP'],
    ['woocommerce', 'WOO'],
    ['magento', 'MAG'],
    ['wordpress', 'WP'],
    ['drupal', 'DRPL'],
    ['joomla', 'JOOM'],
    ['wix', 'WIX'],
    ['squarespace', 'SQSP'],
    ['webflow', 'WF'],
    ['nextjs', 'NEXT'],
    ['nuxt', 'NUXT'],
    ['livewire', 'LW'],
    ['inertia', 'INRT'],
    ['angular', 'NG'],
    ['angularjs', 'NGJS'],
    ['vue', 'VUE'],
    ['react', 'RCT'],
    ['laravel', 'LRVL'],
    ['alpine', 'ALP'],
    ['jquery', 'JQ']
  ];

  function groupByCategory(results) {
    return CATEGORY_ORDER.map(function (cat) {
      var items = (results || []).filter(function (r) {
        return r.category === cat.id;
      });
      items.sort(function (a, b) {
        if (a.confidence !== b.confidence) return a.confidence === 'confirmed' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      return { id: cat.id, label: cat.label, items: items };
    }).filter(function (group) {
      return group.items.length > 0;
    });
  }

  function summary(results) {
    var confirmed = 0;
    (results || []).forEach(function (r) {
      if (r.confidence === 'confirmed') confirmed++;
    });
    return { total: (results || []).length, confirmed: confirmed, likely: (results || []).length - confirmed };
  }

  function badgeFor(results) {
    var list = results || [];
    var pick = function (confidence) {
      for (var i = 0; i < BADGE.length; i++) {
        for (var j = 0; j < list.length; j++) {
          if (list[j].id === BADGE[i][0] && (!confidence || list[j].confidence === confidence)) {
            return { text: BADGE[i][1], name: list[j].name };
          }
        }
      }
      return null;
    };
    var main = pick('confirmed') || pick(null);
    if (main) return { text: main.text, title: 'Tech Stack Peek: ' + main.name };
    if (list.length) return { text: String(Math.min(list.length, 99)), title: 'Tech Stack Peek: ' + list.length + ' found' };
    return { text: '', title: 'Tech Stack Peek' };
  }

  function label(r) {
    return r.name + (r.version ? ' ' + r.version : '');
  }

  function toText(results, meta) {
    meta = meta || {};
    var lines = [];
    lines.push('Tech Stack Peek report');
    if (meta.url) lines.push('URL: ' + meta.url);
    if (meta.date) lines.push('Scanned: ' + meta.date);
    var s = summary(results);
    lines.push(s.total + ' found (' + s.confirmed + ' confirmed, ' + s.likely + ' likely)');
    groupByCategory(results).forEach(function (group) {
      lines.push('');
      lines.push(group.label);
      group.items.forEach(function (r) {
        lines.push('- ' + label(r) + ' [' + r.confidence + ']');
        (r.details || []).forEach(function (d) {
          lines.push('    ' + d.label + ': ' + d.value);
        });
        r.evidence.forEach(function (e) {
          lines.push('    evidence: ' + e);
        });
      });
    });
    if (!s.total) {
      lines.push('');
      lines.push('No known technologies were detected on this page.');
    }
    return lines.join('\n');
  }

  var RESTRICTED = [
    /^chrome:/i,
    /^chrome-extension:/i,
    /^chrome-untrusted:/i,
    /^devtools:/i,
    /^edge:/i,
    /^brave:/i,
    /^opera:/i,
    /^vivaldi:/i,
    /^about:/i,
    /^view-source:/i,
    /^data:/i,
    /^https:\/\/chrome\.google\.com\/webstore/i,
    /^https:\/\/chromewebstore\.google\.com/i,
    /^https:\/\/microsoftedge\.microsoft\.com\/addons/i
  ];

  /** Returns a reason string when the browser will not let extensions read the page. */
  function restrictedReason(url) {
    if (!url) return null;
    for (var i = 0; i < RESTRICTED.length; i++) {
      if (RESTRICTED[i].test(url)) {
        return /webstore|chromewebstore|addons/i.test(url)
          ? 'Browser extension stores do not allow extensions to read their pages.'
          : 'Browser and extension pages cannot be scanned.';
      }
    }
    return null;
  }

  var api = {
    CATEGORY_ORDER: CATEGORY_ORDER,
    groupByCategory: groupByCategory,
    summary: summary,
    badgeFor: badgeFor,
    toText: toText,
    restrictedReason: restrictedReason
  };

  root.TechStackPeekReport = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
