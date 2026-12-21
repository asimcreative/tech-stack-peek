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

  define('drupal', 'Drupal', 'cms', function (doc, g, s) {
    var h = hit();
    // Drupal's generator tag names the major version only: "Drupal 10 (https://www.drupal.org)".
    var gen = generatorMatching(s, /^Drupal\s*(\d+)?/i);
    if (gen) {
      h.confirm('meta generator: "' + shorten(gen.content, 60) + '"');
      h.setVersion(gen.match[1]);
    }
    if (doc.querySelector('script[data-drupal-selector="drupal-settings-json"]')) h.confirm('drupal-settings-json script block');
    var core = filter(s.scripts, function (u) {
      return /\/core\/misc\/drupal(\.init|SettingsLoader)?\.js$/.test(pathOf(u));
    });
    if (core.length) h.confirm(assetEvidence('Drupal core script', core));
    var files = filter(s.scripts.concat(s.styles, s.media), function (u) {
      return isSameOrigin(u, s) && /\/sites\/(default|[^/]+\.[^/]+)\/files\//.test(pathOf(u));
    });
    if (files.length) h.hint(assetEvidence('Drupal public files path (/sites/.../files/)', files));
    return h;
  });

  define('joomla', 'Joomla', 'cms', function (doc, g, s) {
    var h = hit();
    var gen = generatorMatching(s, /^Joomla!/i);
    if (gen) h.confirm('meta generator: "' + shorten(gen.content, 60) + '"');
    if (doc.querySelector('script.joomla-script-options')) h.confirm('joomla-script-options script block');
    var assets = filter(s.scripts.concat(s.styles), function (u) {
      return isSameOrigin(u, s) && /\/media\/(system\/js|vendor\/joomla-custom-elements|com_[a-z]+\/js)\//.test(pathOf(u));
    });
    if (assets.length) h.hint(assetEvidence('Joomla media path', assets));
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

  // --- JS libraries -------------------------------------------------------

  define('jquery', 'jQuery', 'library', function (doc, g, s) {
    var h = hit();
    if (g.jquery) {
      h.setVersion(g.jquery.version);
      h.confirm('jQuery.fn.jquery = ' + g.jquery.version);
    }
    var files = filter(s.scripts, function (u) {
      return /^jquery(-\d+\.\d+(\.\d+)?)?(\.slim)?(\.min)?\.js$/i.test(fileName(u));
    });
    if (files.length) {
      h.confirm(assetEvidence('jQuery script', files));
      var fromUrl = versionFromUrl(files[0], 'jquery');
      if (!fromUrl) {
        // WordPress loads core jQuery as jquery.min.js?ver=3.7.1
        var parsed = toUrl(files[0]);
        var ver = parsed && parsed.searchParams.get('ver');
        if (ver && /^\d+\.\d+(\.\d+)?$/.test(ver)) fromUrl = ver;
      }
      h.setVersion(fromUrl);
    }
    return h;
  });

  define('alpine', 'Alpine.js', 'library', function (doc, g, s) {
    var h = hit();
    if (g.alpine) {
      h.setVersion(g.alpine.version);
      h.confirm('window.Alpine' + (g.alpine.version ? '.version = ' + g.alpine.version : ' is defined'));
    }
    var files = filter(s.scripts, function (u) {
      return /alpinejs|\/alpine(\.min)?\.js$/i.test(pathOf(u));
    });
    if (files.length) {
      h.confirm(assetEvidence('Alpine.js script', files));
      h.setVersion(versionFromUrl(files[0], 'alpinejs'));
    }
    if (!h.evidence.length && doc.querySelector('[x-data]')) h.hint('x-data attributes in the markup');
    return h;
  });

  define('bootstrap', 'Bootstrap', 'library', function (doc, g, s) {
    var h = hit();
    if (g.bootstrapVersion) {
      h.setVersion(g.bootstrapVersion);
      h.confirm('Bootstrap JS plugin VERSION = ' + g.bootstrapVersion);
    }
    var files = filter(s.scripts.concat(s.styles), function (u) {
      return /^bootstrap(\.bundle)?(\.min)?\.(js|css)$/i.test(fileName(u));
    });
    if (files.length) {
      h.confirm(assetEvidence('Bootstrap file', files));
      for (var i = 0; i < files.length; i++) h.setVersion(versionFromUrl(files[i], 'bootstrap'));
    }
    if (!h.evidence.length) {
      var patterns = [
        /^col-(sm|md|lg|xl|xxl)-\d{1,2}$/,
        /^btn-(primary|secondary|success|danger|warning|info|light|dark|outline-[a-z]+)$/,
        /^navbar-expand(-[a-z]+)?$/,
        /^form-control$/,
        /^dropdown-menu$/,
        /^modal-dialog$/,
        /^card-body$/,
        /^list-group-item$/
      ];
      var matched = [];
      for (var p = 0; p < patterns.length; p++) {
        var c = countClasses(s, patterns[p], 1);
        if (c.count) matched.push(c.examples[0]);
      }
      if (matched.length >= 3) h.hint('Bootstrap class names: ' + matched.slice(0, 5).join(', '));
    }
    return h;
  });

  // Compiled Tailwind leaves no runtime, so outside the Play CDN this is a
  // class-name heuristic and is always reported as "likely".
  define('tailwind', 'Tailwind CSS', 'library', function (doc, g, s) {
    var h = hit();
    var play = filter(s.scripts, function (u) {
      return onHost(u, 'cdn.tailwindcss.com');
    });
    if (play.length) h.confirm(assetEvidence('Tailwind Play CDN script', play));
    // Tailwind CSS 4 replaced the Play CDN with the @tailwindcss/browser package
    // (jsDelivr, unpkg or a self-hosted copy of the same path).
    var browserBuild = filter(s.scripts, function (u) {
      return /\/@tailwindcss\/browser(@[^/]+)?(\/|$)/.test(pathOf(u));
    });
    if (browserBuild.length) {
      h.confirm(assetEvidence('Tailwind CSS 4 browser build', browserBuild));
      var v4 = pathOf(browserBuild[0]).match(/\/@tailwindcss\/browser@(\d+\.\d+(?:\.\d+)?)/);
      if (v4) h.setVersion(v4[1]);
    }

    var colors =
      '(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)';
    var scale = countClasses(
      s,
      new RegExp('^(?:[a-z0-9-]+:)*(text|bg|border|ring|from|to|via|fill|stroke|divide|placeholder)-' + colors + '-(50|[1-9]00|950)(\\/\\d+)?$')
    );
    var variants = countClasses(
      s,
      /^(sm|md|lg|xl|2xl|hover|focus|focus-visible|active|disabled|dark|group-hover|peer-[a-z-]+):[a-z-]+[a-z0-9-./[\]#%]*$/
    );
    var arbitrary = countClasses(s, /^(?:[a-z0-9-]+:)*[a-z]+(-[a-z]+)*-\[[^\]\s]+\]$/);
    var spacing = countClasses(s, /^-?(p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|space-x|space-y)-(\d+(\.5)?|px)$/);
    var cssVars = /--tw-[a-z-]+\s*:/.test(s.styleText);

    var score = 0;
    if (scale.count >= 3) score++;
    if (variants.count >= 3) score++;
    if (arbitrary.count >= 1) score++;
    if (spacing.count >= 5) score++;
    if (cssVars) score += 2;
    // Spacing names (p-2, gap-3) and breakpoint prefixes (md:) also exist in
    // Bootstrap and other utility kits, so at least one Tailwind-specific
    // signal is required: its colour palette, arbitrary values or --tw-* vars.
    var specific = scale.count >= 3 || arbitrary.count >= 1 || cssVars;

    if (score >= 2 && specific) {
      if (cssVars) h.hint('Inline CSS defines --tw-* custom properties');
      if (variants.count >= 3) h.hint(variants.count + ' variant-prefixed utility classes, e.g. ' + variants.examples.join(' '));
      if (scale.count >= 3) h.hint(scale.count + ' palette utility classes, e.g. ' + scale.examples.join(' '));
      if (arbitrary.count) h.hint('Arbitrary-value classes, e.g. ' + arbitrary.examples.join(' '));
      if (spacing.count >= 5) h.hint(spacing.count + ' spacing utility classes, e.g. ' + spacing.examples.join(' '));
    }
    return h;
  });

  define('stripe', 'Stripe.js', 'library', function (doc, g, s) {
    var h = hit();
    var files = filter(s.scripts, function (u) {
      return onHost(u, 'js.stripe.com');
    });
    if (files.length) h.confirm(assetEvidence('Stripe.js loaded from js.stripe.com', files));
    if (g.stripe && files.length) h.confirm('window.Stripe is defined');
    else if (g.stripe) h.hint('window.Stripe is defined');
    return h;
  });

  // --- Analytics & marketing ---------------------------------------------

  function idsFrom(list, re) {
    var ids = [];
    list.forEach(function (u) {
      var m = String(u).match(re);
      if (m && ids.indexOf(m[1]) === -1) ids.push(m[1]);
    });
    return ids;
  }

  define('gtm', 'Google Tag Manager', 'analytics', function (doc, g, s) {
    var h = hit();
    var gtmScripts = filter(s.scripts, function (u) {
      return onHost(u, 'googletagmanager.com') && /\/gtm\.js$/.test(pathOf(u));
    });
    var frames = [];
    var iframes = doc.querySelectorAll('iframe[src*="googletagmanager.com/ns.html"]');
    for (var i = 0; i < iframes.length; i++) frames.push(iframes[i].getAttribute('src'));
    var ids = idsFrom(gtmScripts.concat(frames), /[?&]id=(GTM-[A-Z0-9]+)/);
    (g.gtmContainers || []).forEach(function (id) {
      if (ids.indexOf(id) === -1) ids.push(id);
    });
    if (gtmScripts.length) h.confirm(assetEvidence('gtm.js script', gtmScripts));
    if (frames.length) h.confirm('GTM <noscript> iframe');
    if (g.gtmContainers && g.gtmContainers.length) h.confirm('window.google_tag_manager has container ' + g.gtmContainers.join(', '));
    if (ids.length) h.detail('Container', ids.join(', '));
    return h;
  });

  // Ids of a gtag('config', '...') call in an inline script.
  function inlineConfigs(s, prefixes) {
    var ids = [];
    var re = new RegExp('gtag\\(\\s*[\'"]config[\'"]\\s*,\\s*[\'"]((?:' + prefixes + ')-[A-Z0-9-]+)', 'g');
    var match;
    while ((match = re.exec(s.inline)) && ids.length < 5) {
      if (ids.indexOf(match[1]) === -1) ids.push(match[1]);
    }
    return ids;
  }

  define('google-ads', 'Google Ads', 'analytics', function (doc, g, s) {
    var h = hit();
    var tags = filter(s.scripts, function (u) {
      return onHost(u, 'googletagmanager.com') && /\/gtag\/js$/.test(pathOf(u)) && /[?&]id=AW-/.test(u);
    });
    var configs = inlineConfigs(s, 'AW');
    var ids = idsFrom(tags, /[?&]id=(AW-\d+)/);
    configs.concat(g.adsIds || []).forEach(function (id) {
      if (ids.indexOf(id) === -1) ids.push(id);
    });
    if (tags.length) h.confirm(assetEvidence('gtag.js script with an Ads id', tags));
    if (configs.length) h.confirm("gtag('config') call for " + configs.join(', '));
    if (g.adsIds && g.adsIds.length) h.confirm('Google tag registered for ' + g.adsIds.join(', '));
    if (ids.length) h.detail('Conversion id', ids.join(', '));
    return h;
  });

  // Runs after google-ads, whose result it needs.
  define('google-analytics', 'Google Analytics', 'analytics', function (doc, g, s, ctx) {
    var h = hit();
    var gtagScripts = filter(s.scripts, function (u) {
      return onHost(u, 'googletagmanager.com') && /\/gtag\/js$/.test(pathOf(u)) && /[?&]id=(G|UA)-/.test(u);
    });
    var ua = filter(s.scripts, function (u) {
      return onHost(u, 'google-analytics.com') && /\/(analytics|ga)\.js$/.test(pathOf(u));
    });
    var ids = idsFrom(gtagScripts, /[?&]id=((?:G|UA)-[A-Z0-9-]+)/);
    var configs = inlineConfigs(s, 'G|UA');
    configs.forEach(function (id) {
      if (ids.indexOf(id) === -1) ids.push(id);
    });
    (g.gaIds || []).forEach(function (id) {
      if (ids.indexOf(id) === -1) ids.push(id);
    });
    if (gtagScripts.length) h.confirm(assetEvidence('gtag.js script', gtagScripts));
    if (ua.length) h.confirm(assetEvidence('analytics.js (Universal Analytics, legacy)', ua));
    if (g.gaIds && g.gaIds.length) h.confirm('Google tag registered for ' + g.gaIds.join(', '));
    if (g.universalAnalytics) h.confirm('window.ga tracker API (analytics.js)');
    if (configs.length) h.confirm("gtag('config') call for " + configs.join(', '));
    // The same gtag() function serves Google Ads, so on a page that only loads
    // an Ads tag it says nothing about Analytics.
    if (g.gtag && !h.evidence.length && !ctx.found('google-ads')) {
      h.hint('window.gtag() is defined (may be a GTM template stub)');
    }
    if (ids.length) h.detail('Measurement id', ids.join(', '));
    return h;
  });

  define('meta-pixel', 'Meta Pixel', 'analytics', function (doc, g, s) {
    var h = hit();
    var files = filter(s.scripts, function (u) {
      return onHost(u, 'connect.facebook.net') && /\/fbevents\.js$/.test(pathOf(u));
    });
    if (files.length) h.confirm(assetEvidence('fbevents.js script', files));
    if (g.fbq) {
      h.confirm('window.fbq() is defined' + (g.fbq.version ? ' (v' + g.fbq.version + ')' : ''));
    }
    var pixels = [];
    var imgs = doc.querySelectorAll('noscript');
    for (var i = 0; i < imgs.length; i++) {
      var m = (imgs[i].textContent || '').match(/facebook\.com\/tr\?id=(\d{6,20})/);
      if (m && pixels.indexOf(m[1]) === -1) pixels.push(m[1]);
    }
    var re = /fbq\(\s*['"]init['"]\s*,\s*['"](\d{6,20})['"]/g;
    var match;
    while ((match = re.exec(s.inline)) && pixels.length < 5) {
      if (pixels.indexOf(match[1]) === -1) pixels.push(match[1]);
    }
    if (pixels.length && !h.evidence.length) h.hint('Pixel snippet in the HTML');
    if (pixels.length) h.detail('Pixel id', pixels.join(', '));
    return h;
  });

  define('hotjar', 'Hotjar', 'analytics', function (doc, g, s) {
    var h = hit();
    var files = filter(s.scripts, function (u) {
      return onHost(u, 'static.hotjar.com') || onHost(u, 'script.hotjar.com');
    });
    if (files.length) h.confirm(assetEvidence('Hotjar script', files));
    if (g.hotjar) h.confirm('window.hj() is defined');
    var id = g.hotjar && g.hotjar.id;
    if (!id && files.length) {
      var m = files[0].match(/hotjar-(\d+)\.js/);
      if (m) id = m[1];
    }
    h.detail('Site id', id);
    return h;
  });

  define('clarity', 'Microsoft Clarity', 'analytics', function (doc, g, s) {
    var h = hit();
    var files = filter(s.scripts, function (u) {
      return onHost(u, 'clarity.ms') && /^\/tag\//.test(pathOf(u));
    });
    if (files.length) {
      h.confirm(assetEvidence('Clarity tag script', files));
      var m = pathOf(files[0]).match(/^\/tag\/([a-z0-9]+)/i);
      if (m) h.detail('Project id', m[1]);
    }
    if (g.clarity) (files.length ? h.confirm : h.hint).call(h, 'window.clarity() is defined');
    return h;
  });

  // --- Hosting / CDN hints -----------------------------------------------

  // Cloudflare reserves the /cdn-cgi/ path on proxied zones and injects its
  // own scripts there (email obfuscation, Rocket Loader, challenges, Zaraz).
  define('cloudflare', 'Cloudflare', 'hosting', function (doc, g, s) {
    var h = hit();
    var cdnCgi = filter(s.scripts, function (u) {
      return /^\/cdn-cgi\//.test(pathOf(u));
    });
    var local = filter(cdnCgi, function (u) {
      return isSameOrigin(u, s);
    });
    if (local.length) h.confirm(assetEvidence('Same-origin /cdn-cgi/ script', local));
    else if (cdnCgi.length) h.hint(assetEvidence('/cdn-cgi/ script on another host', cdnCgi));
    if (/\/cdn-cgi\/challenge-platform\//.test(s.inline)) h.confirm('Inline script references /cdn-cgi/challenge-platform/');
    if (doc.querySelector('a[href*="/cdn-cgi/l/email-protection"]')) h.confirm('Cloudflare email-protection links');
    var beacon = filter(s.scripts, function (u) {
      return onHost(u, 'static.cloudflareinsights.com');
    });
    if (beacon.length) h.hint('Cloudflare Web Analytics beacon (works on any host)');
    return h;
  });

  define('vercel', 'Vercel', 'hosting', function (doc, g, s) {
    var h = hit();
    var files = filter(s.scripts, function (u) {
      return isSameOrigin(u, s) && /^\/_vercel\/(insights|speed-insights)\//.test(pathOf(u));
    });
    if (files.length) h.hint(assetEvidence('Vercel Analytics / Speed Insights script path', files));
    return h;
  }, { maxConfidence: 'likely' });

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
