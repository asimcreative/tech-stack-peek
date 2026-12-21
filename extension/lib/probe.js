/*
 * Tech Stack Peek - page globals probe.
 *
 * `techStackPeekProbe` is handed to chrome.scripting.executeScript with
 * world: 'MAIN', so it runs with the page's own JavaScript globals in scope.
 * Chrome serialises the function with toString(), which means it must be
 * completely self-contained: no references to anything outside its body.
 *
 * It only reads. It returns a small, JSON-safe snapshot (strings, numbers,
 * booleans, arrays) that the isolated-world detector combines with DOM
 * signals. It never calls page functions and never returns page data beyond
 * names, ids and version strings.
 */
(function (root) {
  'use strict';

  function techStackPeekProbe() {
    var w = window;
    var d = document;

    function safe(fn, fallback) {
      try {
        var value = fn();
        return value === undefined ? fallback : value;
      } catch (e) {
        return fallback;
      }
    }

    function str(value) {
      if (typeof value === 'string' && value) return value.slice(0, 200);
      if (typeof value === 'number' && isFinite(value)) return String(value);
      return null;
    }

    function isObj(value) {
      return value !== null && (typeof value === 'object' || typeof value === 'function');
    }

    var out = { ok: true };

    // --- E-commerce / CMS -------------------------------------------------
    out.shopify = safe(function () {
      var S = w.Shopify;
      if (!isObj(S)) return null;
      var t = isObj(S.theme) ? S.theme : null;
      return {
        shop: str(S.shop),
        theme: t
          ? {
              name: str(t.name),
              id: str(t.id),
              role: str(t.role),
              schemaName: str(t.schema_name),
              schemaVersion: str(t.schema_version)
            }
          : null,
        currency: isObj(S.currency) ? str(S.currency.active) : null,
        country: str(S.country),
        locale: str(S.locale),
        hasRoutes: isObj(S.routes)
      };
    }, null);

    out.wooParams = safe(function () {
      return !!(w.woocommerce_params || w.wc_add_to_cart_params || w.wc_cart_fragments_params);
    }, false);

    out.magento = safe(function () {
      var mageModules = 0;
      var req = w.require || w.requirejs;
      if (isObj(req) && isObj(req.s) && isObj(req.s.contexts) && isObj(req.s.contexts._)) {
        var defined = req.s.contexts._.defined || {};
        Object.keys(defined).forEach(function (name) {
          if (/^(mage\/|Magento_)/.test(name)) mageModules++;
        });
      }
      var mageGlobal = isObj(w.Mage) && isObj(w.Mage.Cookies);
      if (!mageModules && !mageGlobal) return null;
      return { requireMageModules: mageModules, mageGlobal: mageGlobal };
    }, null);

    out.wix = safe(function () {
      return !!(w.wixBiSession || w.wixPerformanceMeasurements);
    }, false);

    out.squarespace = safe(function () {
      return !!(isObj(w.Static) && w.Static.SQUARESPACE_CONTEXT);
    }, false);

    out.webflow = safe(function () {
      return isObj(w.Webflow) && typeof w.Webflow.push === 'function';
    }, false);

    // --- Meta-frameworks --------------------------------------------------
    out.next = safe(function () {
      var data = isObj(w.__NEXT_DATA__) ? w.__NEXT_DATA__ : null;
      var appRouter = Array.isArray(w.__next_f);
      var version = isObj(w.next) ? str(w.next.version) : null;
      if (!data && !appRouter && !version) return null;
      return {
        version: version,
        buildId: data ? str(data.buildId) : null,
        pagesRouter: !!data,
        appRouter: appRouter
      };
    }, null);

    out.nuxt = safe(function () {
      var nuxtGlobal = isObj(w.__NUXT__);
      var nuxtInstance = isObj(w.$nuxt);
      var version = null;
      var el = d.getElementById('__nuxt');
      var app = el && isObj(el.__vue_app__) ? el.__vue_app__ : null;
      if (app && isObj(app.$nuxt) && isObj(app.$nuxt.versions)) {
        version = str(app.$nuxt.versions.nuxt);
      }
      if (!nuxtGlobal && !nuxtInstance && !version) return null;
      return { nuxtGlobal: nuxtGlobal, nuxtInstance: nuxtInstance, version: version };
    }, null);

    // --- Element expando markers (React fibers, Vue apps) ------------------
    // These properties are set by the frameworks on DOM nodes and are only
    // visible from the page's own JavaScript world.
    var markers = safe(function () {
      var seen = [];
      var push = function (el) {
        if (el && seen.indexOf(el) === -1) seen.push(el);
      };
      ['root', '__next', 'app', '__nuxt', '___gatsby'].forEach(function (id) {
        push(d.getElementById(id));
      });
      push(d.querySelector('[data-reactroot]'));
      push(d.querySelector('[data-v-app]'));
      if (d.body) {
        push(d.body);
        var kids = d.body.children;
        for (var i = 0; i < kids.length && i < 50; i++) push(kids[i]);
        var all = d.body.getElementsByTagName('*');
        for (var j = 0; j < all.length && j < 400; j++) push(all[j]);
      }

      var react = [];
      var vue = [];
      var vueVersion = null;
      var addOnce = function (list, value) {
        if (list.indexOf(value) === -1) list.push(value);
      };

      seen.forEach(function (el) {
        var keys = Object.keys(el);
        for (var k = 0; k < keys.length; k++) {
          var key = keys[k];
          if (key.indexOf('__reactFiber$') === 0) addOnce(react, '__reactFiber$');
          else if (key.indexOf('__reactContainer$') === 0) addOnce(react, '__reactContainer$');
          else if (key.indexOf('__reactInternalInstance$') === 0) addOnce(react, '__reactInternalInstance$');
          else if (key === '_reactRootContainer') addOnce(react, '_reactRootContainer');
          else if (key === '__vue_app__') {
            addOnce(vue, '__vue_app__');
            if (!vueVersion && isObj(el.__vue_app__)) vueVersion = str(el.__vue_app__.version);
          } else if (key === '__vueParentComponent') addOnce(vue, '__vueParentComponent');
          else if (key === '__vue__') {
            addOnce(vue, '__vue__');
            if (!vueVersion && isObj(el.__vue__)) {
              var vm = el.__vue__.$root || el.__vue__;
              var ctor = vm && vm.constructor;
              vueVersion = ctor ? str(ctor.version) || (ctor.super ? str(ctor.super.version) : null) : null;
            }
          }
        }
      });
      return { react: react, vue: vue, vueVersion: vueVersion, sampled: seen.length };
    }, { react: [], vue: [], vueVersion: null, sampled: 0 });

    var reactGlobalVersion = safe(function () {
      return isObj(w.React) ? str(w.React.version) : null;
    }, null);
    out.react =
      markers.react.length || reactGlobalVersion
        ? { markers: markers.react, version: reactGlobalVersion }
        : null;

    var vueGlobalVersion = safe(function () {
      return isObj(w.Vue) ? str(w.Vue.version) : null;
    }, null);
    out.vue =
      markers.vue.length || vueGlobalVersion
        ? { markers: markers.vue, version: markers.vueVersion || vueGlobalVersion }
        : null;
    out.sampledElements = markers.sampled;

    out.angular = safe(function () {
      var testability = typeof w.getAllAngularTestabilities === 'function';
      var ngDebug = isObj(w.ng) && typeof w.ng.getComponent === 'function';
      if (!testability && !ngDebug) return null;
      return { testability: testability, ngDebug: ngDebug };
    }, null);

    out.angularjs = safe(function () {
      var a = w.angular;
      if (!isObj(a) || !isObj(a.version)) return null;
      return { version: str(a.version.full) };
    }, null);

    // --- JS libraries -----------------------------------------------------
    out.jquery = safe(function () {
      var jq = w.jQuery;
      if (typeof jq !== 'function' || !isObj(jq.fn)) return null;
      var version = str(jq.fn.jquery);
      return version ? { version: version } : null;
    }, null);

    out.alpine = safe(function () {
      var A = w.Alpine;
      if (!isObj(A)) return null;
      return { version: str(A.version) };
    }, null);

    out.livewire = safe(function () {
      return isObj(w.Livewire);
    }, false);

    out.bootstrapVersion = safe(function () {
      var bs = w.bootstrap;
      if (isObj(bs)) {
        var comp = bs.Tooltip || bs.Modal || bs.Collapse || bs.Dropdown;
        if (comp && str(comp.VERSION)) return str(comp.VERSION);
      }
      var jq = w.jQuery;
      if (typeof jq === 'function' && isObj(jq.fn)) {
        var plugin = jq.fn.tooltip || jq.fn.modal || jq.fn.collapse;
        if (plugin && isObj(plugin.Constructor) && str(plugin.Constructor.VERSION)) {
          return str(plugin.Constructor.VERSION);
        }
      }
      return null;
    }, null);

    out.stripe = safe(function () {
      return typeof w.Stripe === 'function';
    }, false);

    // --- Analytics & marketing -------------------------------------------
    var gtmKeys = safe(function () {
      return isObj(w.google_tag_manager) ? Object.keys(w.google_tag_manager) : [];
    }, []);
    out.gtmContainers = gtmKeys.filter(function (k) {
      return /^GTM-[A-Z0-9]+$/.test(k);
    });
    out.gaIds = gtmKeys.filter(function (k) {
      return /^(G|UA)-[A-Z0-9-]+$/.test(k);
    });
    out.adsIds = gtmKeys.filter(function (k) {
      return /^AW-\d+$/.test(k);
    });
    out.dataLayer = safe(function () {
      return Array.isArray(w.dataLayer);
    }, false);
    out.gtag = safe(function () {
      return typeof w.gtag === 'function';
    }, false);
    out.universalAnalytics = safe(function () {
      var name = typeof w.GoogleAnalyticsObject === 'string' ? w.GoogleAnalyticsObject : 'ga';
      var ga = w[name];
      return typeof ga === 'function' && typeof ga.create === 'function';
    }, false);
    out.fbq = safe(function () {
      if (typeof w.fbq !== 'function') return null;
      return { version: str(w.fbq.version) };
    }, null);
    out.hotjar = safe(function () {
      if (typeof w.hj !== 'function') return null;
      return { id: isObj(w._hjSettings) ? str(w._hjSettings.hjid) : null };
    }, null);
    out.clarity = safe(function () {
      return typeof w.clarity === 'function';
    }, false);

    return out;
  }

  var api = { techStackPeekProbe: techStackPeekProbe };
  root.TechStackPeekProbe = techStackPeekProbe;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
