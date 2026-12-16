/*
 * Tech Stack Peek - detector.
 *
 * detect(document, globalsSnapshot) is a pure function: it reads the DOM it
 * is given plus the snapshot produced by probe.js and returns a list of
 * findings. In the extension it runs in the page's isolated content-script
 * world; in tests it runs against jsdom documents.
 *
 * Every finding carries its evidence. "confirmed" means a signal that is
 * specific to the technology was found; "likely" means only weaker or
 * heuristic signals were found. HTTP response headers are not visible from
 * page context, so nothing here is based on them.
 */
(function (root) {
  'use strict';

  var CATEGORIES = [
    { id: 'cms', label: 'CMS / E-commerce' },
    { id: 'framework', label: 'Frameworks' },
    { id: 'library', label: 'JS libraries' },
    { id: 'analytics', label: 'Analytics & marketing' },
    { id: 'hosting', label: 'Hosting / CDN hints' }
  ];

  var MAX_EVIDENCE = 6;

  // ---------------------------------------------------------------------
  // Signal collection
  // ---------------------------------------------------------------------

  function toUrl(value, base) {
    try {
      return new URL(value, base);
    } catch (e) {
      return null;
    }
  }

  function shorten(text, max) {
    max = max || 110;
    text = String(text);
    return text.length > max ? text.slice(0, max - 1) + '…' : text;
  }

  function collectSignals(doc) {
    var base = doc.baseURI || (doc.location && doc.location.href) || 'about:blank';
    var pageUrl = toUrl((doc.location && doc.location.href) || base);
    var origin = pageUrl ? pageUrl.origin : '';

    var scripts = [];
    var inline = '';
    var nodes = doc.getElementsByTagName('script');
    for (var i = 0; i < nodes.length; i++) {
      var src = nodes[i].getAttribute('src');
      if (src) {
        var u = toUrl(src, base);
        if (u) scripts.push(u.href);
      } else if (inline.length < 300000) {
        inline += '\n' + (nodes[i].textContent || '').slice(0, 50000);
      }
    }

    var styles = [];
    var links = doc.querySelectorAll('link[href]');
    for (var j = 0; j < links.length; j++) {
      var rel = (links[j].getAttribute('rel') || '').toLowerCase();
      var as = (links[j].getAttribute('as') || '').toLowerCase();
      var href = toUrl(links[j].getAttribute('href'), base);
      if (!href) continue;
      if (rel.indexOf('stylesheet') !== -1 || as === 'style') styles.push(href.href);
      else if (rel.indexOf('preload') !== -1 || rel.indexOf('modulepreload') !== -1) {
        if (as === 'script' || rel.indexOf('modulepreload') !== -1) scripts.push(href.href);
      }
    }

    var media = [];
    var imgs = doc.querySelectorAll('img[src], source[srcset], img[srcset]');
    for (var k = 0; k < imgs.length && k < 300; k++) {
      var raw = imgs[k].getAttribute('src') || (imgs[k].getAttribute('srcset') || '').split(/[\s,]/)[0];
      var mu = raw ? toUrl(raw, base) : null;
      if (mu) media.push(mu.href);
    }

    var generators = [];
    var metas = doc.querySelectorAll('meta[name="generator" i]');
    for (var m = 0; m < metas.length; m++) {
      var content = (metas[m].getAttribute('content') || '').trim();
      if (content) generators.push(content);
    }

    var cookieNames = [];
    try {
      String(doc.cookie || '')
        .split(';')
        .forEach(function (pair) {
          var name = pair.split('=')[0].trim();
          if (name) cookieNames.push(name);
        });
    } catch (e) {
      /* cookies may be blocked for this document */
    }

    // Class sample for CSS framework heuristics.
    var classes = {};
    var classCount = 0;
    var all = doc.body ? doc.body.getElementsByTagName('*') : [];
    for (var c = 0; c < all.length && c < 3000; c++) {
      var cls = all[c].getAttribute('class');
      if (!cls) continue;
      var parts = cls.split(/\s+/);
      for (var p = 0; p < parts.length; p++) {
        if (parts[p] && !classes[parts[p]]) {
          classes[parts[p]] = true;
          classCount++;
        }
      }
    }
    if (doc.body) {
      (doc.body.getAttribute('class') || '').split(/\s+/).forEach(function (name) {
        if (name && !classes[name]) {
          classes[name] = true;
          classCount++;
        }
      });
    }

    var styleText = '';
    var styleNodes = doc.getElementsByTagName('style');
    for (var s = 0; s < styleNodes.length && styleText.length < 300000; s++) {
      styleText += '\n' + (styleNodes[s].textContent || '').slice(0, 100000);
    }

    return {
      url: pageUrl ? pageUrl.href : '',
      origin: origin,
      host: pageUrl ? pageUrl.hostname : '',
      scripts: scripts,
      styles: styles,
      media: media,
      inline: inline,
      styleText: styleText,
      generators: generators,
      cookieNames: cookieNames,
      classes: classes,
      classCount: classCount
    };
  }

  // ---------------------------------------------------------------------
  // Helpers used by detectors
  // ---------------------------------------------------------------------

  function hit() {
    return {
      strong: false,
      evidence: [],
      version: null,
      details: [],
      confirm: function (text) {
        this.strong = true;
        this.evidence.push(text);
        return this;
      },
      hint: function (text) {
        this.evidence.push(text);
        return this;
      },
      detail: function (label, value) {
        if (value !== null && value !== undefined && value !== '') {
          this.details.push({ label: label, value: String(value) });
        }
        return this;
      },
      setVersion: function (value) {
        if (!this.version && value) this.version = String(value);
        return this;
      }
    };
  }

  function pathOf(href) {
    var u = toUrl(href);
    return u ? u.pathname : '';
  }

  function hostOf(href) {
    var u = toUrl(href);
    return u ? u.hostname.toLowerCase() : '';
  }

  function isSameOrigin(href, s) {
    var u = toUrl(href);
    return !!u && u.origin === s.origin;
  }

  function onHost(href, hostSuffix) {
    var h = hostOf(href);
    return h === hostSuffix || h.slice(-hostSuffix.length - 1) === '.' + hostSuffix;
  }

  function fileName(href) {
    var path = pathOf(href);
    return path.slice(path.lastIndexOf('/') + 1);
  }

  function filter(list, fn) {
    var out = [];
    for (var i = 0; i < list.length; i++) if (fn(list[i])) out.push(list[i]);
    return out;
  }

  function assetEvidence(label, list) {
    var text = label + ': ' + shorten(list[0]);
    if (list.length > 1) text += ' (+' + (list.length - 1) + ' more)';
    return text;
  }

  function generatorMatching(s, re) {
    for (var i = 0; i < s.generators.length; i++) {
      var m = s.generators[i].match(re);
      if (m) return { content: s.generators[i], match: m };
    }
    return null;
  }

  function hasClass(s, name) {
    return Object.prototype.hasOwnProperty.call(s.classes, name);
  }

  function countClasses(s, re, limit) {
    var n = 0;
    var examples = [];
    for (var name in s.classes) {
      if (re.test(name)) {
        n++;
        if (examples.length < (limit || 4)) examples.push(name);
      }
    }
    return { count: n, examples: examples };
  }

  function versionFromUrl(href, name) {
    var re = new RegExp(name + '[@/-]v?(\\d+\\.\\d+(?:\\.\\d+)?)', 'i');
    var m = String(href).match(re);
    return m ? m[1] : null;
  }

  // ---------------------------------------------------------------------
  // Detectors
  // ---------------------------------------------------------------------

  var detectors = [];

  function define(id, name, category, run, opts) {
    detectors.push({ id: id, name: name, category: category, run: run, maxConfidence: opts && opts.maxConfidence });
  }

  // --- CMS / E-commerce ------------------------------------------------

  define('shopify', 'Shopify', 'cms', function (doc, g, s) {
    var h = hit();
    var S = g.shopify;
    if (S && (S.shop || S.theme || S.hasRoutes)) {
      h.confirm('window.Shopify is defined' + (S.shop ? ' (shop: ' + S.shop + ')' : ''));
    } else if (S) {
      h.hint('window.Shopify is defined');
    }
    var cdn = filter(s.scripts.concat(s.styles), function (u) {
      return onHost(u, 'cdn.shopify.com') || (isSameOrigin(u, s) && /^\/cdn\/shop\//.test(pathOf(u)));
    });
    if (cdn.length) {
      // Shopify-hosted script or theme asset; a lone image could be a hotlink.
      h.confirm(assetEvidence('Shopify CDN asset', cdn));
    } else {
      var images = filter(s.media, function (u) {
        return onHost(u, 'cdn.shopify.com');
      });
      if (images.length) h.hint(assetEvidence('Image served from cdn.shopify.com', images));
    }
    if (doc.querySelector('meta[name="shopify-digital-wallet"], meta[name="shopify-checkout-api-token"]')) {
      h.confirm('Shopify checkout meta tag present');
    }
    if (S) {
      if (S.theme) {
        var theme = S.theme.name || 'unnamed';
        if (S.theme.id) theme += ' (id ' + S.theme.id + ')';
        h.detail('Theme', theme);
        if (S.theme.schemaName) {
          h.detail('Theme base', S.theme.schemaName + (S.theme.schemaVersion ? ' ' + S.theme.schemaVersion : ''));
        }
        if (S.theme.role && S.theme.role !== 'main') h.detail('Theme role', S.theme.role);
      }
      h.detail('Shop domain', S.shop);
      h.detail('Currency', S.currency);
      h.detail('Country', S.country);
    }
    return h;
  });

  define('wordpress', 'WordPress', 'cms', function (doc, g, s) {
    var h = hit();
    var gen = generatorMatching(s, /^WordPress\s*([\d.]+)?/i);
    if (gen) {
      h.confirm('meta generator: "' + shorten(gen.content, 60) + '"');
      h.setVersion(gen.match[1]);
    }
    var assets = filter(s.scripts.concat(s.styles, s.media), function (u) {
      return /\/wp-(content|includes)\//.test(pathOf(u));
    });
    var local = filter(assets, function (u) {
      return isSameOrigin(u, s);
    });
    if (local.length) h.confirm(assetEvidence('Same-origin /wp-content/ or /wp-includes/ path', local));
    else if (assets.length) h.hint(assetEvidence('/wp-content/ path on another host (CDN or hotlink)', assets));
    if (doc.querySelector('link[rel="https://api.w.org/"]')) h.confirm('WordPress REST API discovery link');
    return h;
  });

  define('woocommerce', 'WooCommerce', 'cms', function (doc, g, s) {
    var h = hit();
    var gen = generatorMatching(s, /^WooCommerce\s*([\d.]+)?/i);
    if (gen) {
      h.confirm('meta generator: "' + shorten(gen.content, 60) + '"');
      h.setVersion(gen.match[1]);
    }
    var assets = filter(s.scripts.concat(s.styles), function (u) {
      return /\/plugins\/woocommerce\//.test(pathOf(u));
    });
    if (assets.length) h.confirm(assetEvidence('WooCommerce plugin asset', assets));
    if (g.wooParams) h.confirm('WooCommerce script parameters (woocommerce_params / wc_add_to_cart_params)');
    if (hasClass(s, 'woocommerce') || hasClass(s, 'woocommerce-page') || hasClass(s, 'woocommerce-no-js')) {
      h.hint('"woocommerce" CSS classes in the page');
    }
    return h;
  });

  define('magento', 'Magento / Adobe Commerce', 'cms', function (doc, g, s) {
    var h = hit();
    var M = g.magento;
    if (M && M.requireMageModules) h.confirm(M.requireMageModules + ' RequireJS modules under mage/ or Magento_*');
    if (doc.querySelector('script[type="text/x-magento-init"]')) h.confirm('<script type="text/x-magento-init"> block');
    if (doc.querySelector('[data-mage-init]')) h.confirm('data-mage-init attributes');
    var staticPaths = filter(s.scripts.concat(s.styles), function (u) {
      return /\/static\/(version\d+\/)?(frontend|adminhtml)\/[^/]+\/[^/]+\/[a-z]{2}_[A-Z]{2}\//.test(pathOf(u));
    });
    if (staticPaths.length) h.hint(assetEvidence('Magento 2 static asset path', staticPaths));
    if (M && M.mageGlobal) h.hint('window.Mage.Cookies is defined (Magento 1 style)');
    var m1 = filter(s.scripts.concat(s.styles), function (u) {
      return /\/skin\/frontend\/[^/]+\/[^/]+\//.test(pathOf(u));
    });
    if (m1.length) h.hint(assetEvidence('Magento 1 /skin/frontend/ path', m1));
    return h;
  });

  define('wix', 'Wix', 'cms', function (doc, g, s) {
    var h = hit();
    if (generatorMatching(s, /Wix\.com/i)) h.confirm('meta generator: Wix.com Website Builder');
    var runtime = filter(s.scripts, function (u) {
      return onHost(u, 'parastorage.com');
    });
    if (runtime.length) h.confirm(assetEvidence('Wix runtime script', runtime));
    if (g.wix) h.confirm('Wix viewer globals present');
    var media = filter(s.media.concat(s.styles), function (u) {
      return onHost(u, 'wixstatic.com');
    });
    if (media.length) h.hint(assetEvidence('Media from wixstatic.com', media));
    return h;
  });

  define('squarespace', 'Squarespace', 'cms', function (doc, g, s) {
    var h = hit();
    if (g.squarespace) h.confirm('Static.SQUARESPACE_CONTEXT is defined');
    var assets = filter(s.scripts.concat(s.styles), function (u) {
      return onHost(u, 'assets.squarespace.com') || onHost(u, 'static1.squarespace.com');
    });
    if (assets.length) h.confirm(assetEvidence('Squarespace asset', assets));
    var images = filter(s.media, function (u) {
      return onHost(u, 'images.squarespace-cdn.com');
    });
    if (images.length) h.hint(assetEvidence('Image from images.squarespace-cdn.com', images));
    return h;
  });

  define('webflow', 'Webflow', 'cms', function (doc, g, s) {
    var h = hit();
    var html = doc.documentElement;
    if (html && (html.hasAttribute('data-wf-page') || html.hasAttribute('data-wf-site'))) {
      h.confirm('<html data-wf-page / data-wf-site> attributes');
    } else if (doc.querySelector('[data-wf-page], [data-wf-site]')) {
      h.confirm('data-wf-page / data-wf-site attributes');
    }
    if (generatorMatching(s, /^Webflow/i)) h.confirm('meta generator: Webflow');
    if (g.webflow) h.confirm('window.Webflow is defined');
    return h;
  });

  // --- Frameworks --------------------------------------------------------

  define('nextjs', 'Next.js', 'framework', function (doc, g, s) {
    var h = hit();
    var N = g.next;
    if (N) {
      h.setVersion(N.version);
      if (N.version) h.confirm('window.next.version = ' + N.version);
      if (N.pagesRouter) h.confirm('window.__NEXT_DATA__ is defined (Pages Router)');
      if (N.appRouter) h.confirm('self.__next_f flight data (App Router)');
      if (N.buildId) h.detail('Build id', N.buildId);
      h.detail('Router', N.appRouter ? 'App Router' : N.pagesRouter ? 'Pages Router' : null);
    }
    if (doc.querySelector('script#__NEXT_DATA__')) h.confirm('<script id="__NEXT_DATA__"> in the HTML');
    var assets = filter(s.scripts.concat(s.styles), function (u) {
      return /\/_next\/static\//.test(pathOf(u));
    });
    if (assets.length) h.confirm(assetEvidence('/_next/static/ asset', assets));
    return h;
  });

  define('nuxt', 'Nuxt', 'framework', function (doc, g, s) {
    var h = hit();
    var N = g.nuxt;
    if (N) {
      h.setVersion(N.version);
      if (N.nuxtGlobal) h.confirm('window.__NUXT__ is defined');
      if (N.nuxtInstance) h.confirm('window.$nuxt is defined (Nuxt 2)');
      if (N.version) h.confirm('Nuxt app reports version ' + N.version);
    }
    if (doc.querySelector('script#__NUXT_DATA__')) h.confirm('<script id="__NUXT_DATA__"> payload (Nuxt 3)');
    var assets = filter(s.scripts.concat(s.styles), function (u) {
      return /\/_nuxt\//.test(pathOf(u));
    });
    if (assets.length) h.confirm(assetEvidence('/_nuxt/ asset', assets));
    if (doc.getElementById('__nuxt')) h.hint('<div id="__nuxt"> mount element');
    return h;
  });

  define('react', 'React', 'framework', function (doc, g, s, ctx) {
    var h = hit();
    var R = g.react;
    if (R) {
      h.setVersion(R.version);
      if (R.markers && R.markers.length) h.confirm('React internals on DOM nodes: ' + R.markers.join(', '));
      if (R.version) h.confirm('window.React.version = ' + R.version);
    }
    if (doc.querySelector('[data-reactroot]')) h.confirm('[data-reactroot] attribute (server-rendered React)');
    if (!h.evidence.length && ctx.found('nextjs')) h.hint('Next.js is built on React');
    if (!h.evidence.length && doc.getElementById('___gatsby')) h.hint('Gatsby mount element (#___gatsby)');
    return h;
  });

  define('vue', 'Vue.js', 'framework', function (doc, g, s, ctx) {
    var h = hit();
    var V = g.vue;
    if (V) {
      h.setVersion(V.version);
      if (V.markers && V.markers.length) h.confirm('Vue internals on DOM nodes: ' + V.markers.join(', '));
      else if (V.version) h.confirm('window.Vue.version = ' + V.version);
    }
    if (doc.querySelector('[data-v-app]')) h.confirm('[data-v-app] mount attribute (Vue 3)');
    if (!h.evidence.length) {
      // Scoped-style attributes look like data-v-1a2b3c4d.
      var scoped = null;
      var all = doc.body ? doc.body.getElementsByTagName('*') : [];
      for (var i = 0; i < all.length && i < 1500 && !scoped; i++) {
        var attrs = all[i].attributes;
        for (var a = 0; a < attrs.length; a++) {
          if (/^data-v-[0-9a-f]{8}$/.test(attrs[a].name)) {
            scoped = attrs[a].name;
            break;
          }
        }
      }
      if (scoped) h.hint('Vue scoped-style attribute (' + scoped + ')');
    }
    if (!h.evidence.length && ctx.found('nuxt')) h.hint('Nuxt is built on Vue');
    return h;
  });

  define('angular', 'Angular', 'framework', function (doc, g) {
    var h = hit();
    var el = doc.querySelector('[ng-version]');
    if (el) {
      var version = el.getAttribute('ng-version');
      h.setVersion(version);
      h.confirm('ng-version="' + shorten(version, 20) + '" on <' + el.tagName.toLowerCase() + '>');
    }
    if (g.angular && g.angular.testability) h.confirm('getAllAngularTestabilities() is defined');
    if (g.angular && g.angular.ngDebug) h.confirm('window.ng debug API (development build)');
    return h;
  });

  define('angularjs', 'AngularJS (1.x)', 'framework', function (doc, g) {
    var h = hit();
    if (g.angularjs) {
      h.setVersion(g.angularjs.version);
      h.confirm('window.angular.version' + (g.angularjs.version ? ' = ' + g.angularjs.version : ''));
    }
    if (doc.querySelector('.ng-scope, [ng-app], [data-ng-app]')) h.hint('ng-app / ng-scope markup');
    return h;
  });

  function inertiaPage(doc) {
    var candidates = [];
    var app = doc.querySelector('#app[data-page]');
    if (app) candidates.push({ raw: app.getAttribute('data-page'), where: '<div id="app" data-page>' });
    var script = doc.querySelector('script[data-page][type="application/json"]');
    if (script) candidates.push({ raw: script.textContent, where: '<script data-page type="application/json">' });
    for (var i = 0; i < candidates.length; i++) {
      try {
        var page = JSON.parse(candidates[i].raw);
        if (page && typeof page === 'object' && typeof page.component === 'string' && 'props' in page) {
          return { page: page, where: candidates[i].where };
        }
      } catch (e) {
        /* not Inertia JSON */
      }
    }
    return null;
  }

  define('inertia', 'Inertia.js', 'framework', function (doc) {
    var h = hit();
    var found = inertiaPage(doc);
    if (found) {
      h.confirm(found.where + ' with an Inertia page object');
      h.detail('Page component', shorten(found.page.component, 60));
      if (typeof found.page.version === 'string' && found.page.version) h.detail('Asset version', shorten(found.page.version, 40));
    }
    return h;
  });

  define('livewire', 'Livewire', 'framework', function (doc, g, s) {
    var h = hit();
    if (g.livewire) h.confirm('window.Livewire is defined');
    if (doc.querySelector('[wire\\:id], [wire\\:snapshot]')) h.confirm('wire:id / wire:snapshot component attributes');
    var assets = filter(s.scripts, function (u) {
      return /\/livewire(-[0-9a-f]+)?\/livewire(\.min)?(\.esm)?\.js$/.test(pathOf(u));
    });
    if (assets.length) h.confirm(assetEvidence('Livewire script', assets));
    return h;
  });

  // Laravel itself leaves no reliable client-side fingerprint, so this is
  // always reported as "likely" and only when signals add up.
  define(
    'laravel',
    'Laravel',
    'framework',
    function (doc, g, s, ctx) {
      var h = hit();
      var livewire = ctx.found('livewire');
      var inertia = ctx.found('inertia');
      var xsrf = s.cookieNames.indexOf('XSRF-TOKEN') !== -1;
      var session = s.cookieNames.indexOf('laravel_session') !== -1;
      var railsMeta = !!doc.querySelector('meta[name="csrf-param"]');
      var csrfMeta = !railsMeta && !!doc.querySelector('meta[name="csrf-token"]');
      var weak = 0;
      if (xsrf) weak++;
      if (csrfMeta) weak++;
      if (inertia) weak++;
      if (livewire || session || weak >= 2) {
        if (livewire) h.hint('Livewire is a Laravel package');
        if (session) h.hint('laravel_session cookie is readable');
        if (inertia) h.hint('Inertia.js (commonly paired with Laravel)');
        if (xsrf) h.hint('XSRF-TOKEN cookie (Laravel sets this by default)');
        if (csrfMeta) h.hint('<meta name="csrf-token"> (Laravel layout convention)');
      }
      return h;
    },
    { maxConfidence: 'likely' }
  );

  // ---------------------------------------------------------------------
  // Runner
  // ---------------------------------------------------------------------

  function finish(def, h) {
    if (!h || !h.evidence.length) return null;
    var seen = {};
    var evidence = [];
    for (var i = 0; i < h.evidence.length && evidence.length < MAX_EVIDENCE; i++) {
      if (!seen[h.evidence[i]]) {
        seen[h.evidence[i]] = true;
        evidence.push(h.evidence[i]);
      }
    }
    var confidence = h.strong && def.maxConfidence !== 'likely' ? 'confirmed' : 'likely';
    var result = {
      id: def.id,
      name: def.name,
      category: def.category,
      confidence: confidence,
      evidence: evidence
    };
    if (h.version) result.version = h.version;
    if (h.details.length) result.details = h.details;
    return result;
  }

  function detect(doc, globals) {
    var g = globals && typeof globals === 'object' ? globals : {};
    var s = collectSignals(doc);
    var results = [];
    var byId = {};
    var ctx = {
      found: function (id) {
        return byId[id] || null;
      }
    };
    for (var i = 0; i < detectors.length; i++) {
      var def = detectors[i];
      var h;
      try {
        h = def.run(doc, g, s, ctx);
      } catch (e) {
        h = null;
      }
      var result = finish(def, h);
      if (result) {
        results.push(result);
        byId[result.id] = result;
      }
    }
    return results;
  }

  var api = {
    CATEGORIES: CATEGORIES,
    detect: detect,
    collectSignals: collectSignals,
    detectorIds: function () {
      return detectors.map(function (d) {
        return d.id;
      });
    }
  };

  root.TechStackPeek = Object.assign(root.TechStackPeek || {}, api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
