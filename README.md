# Tech Stack Peek: Chrome extension to see what a website is built with

Tech Stack Peek is a free, open-source Chrome extension for developers, agencies and curious clients that shows which platforms, frameworks, libraries and analytics tools a website uses, in one click, without sending anything anywhere. Built by [Muhammad Asim Saleem](https://www.asimsaleem.dev).

**Install:** `git clone https://github.com/asimcreative/tech-stack-peek.git`, then load the `extension` folder unpacked ([steps below](#install)). It is not on the Chrome Web Store yet.

[![CI](https://github.com/asimcreative/tech-stack-peek/actions/workflows/ci.yml/badge.svg)](https://github.com/asimcreative/tech-stack-peek/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![Manifest V3](https://img.shields.io/badge/manifest-v3-00a67d.svg)](extension/manifest.json) [![Permissions: activeTab + scripting](https://img.shields.io/badge/permissions-activeTab%20%2B%20scripting-00dca0.svg)](#permissions)

| Popup, light theme | Popup, dark theme |
| --- | --- |
| ![Tech Stack Peek popup in light theme listing Livewire, React, Laravel, Alpine.js, jQuery, Tailwind CSS and Cloudflare with confirmed or likely labels and the evidence for Livewire expanded](docs/popup-light.png) | ![Tech Stack Peek popup in dark theme](docs/popup-dark.png) |

The screenshots show the real popup after scanning the test page used by the smoke test.

Tech Stack Peek is a Chrome extension (also works in Edge and Brave) for developers, agencies and curious clients. Click the toolbar button on any site and it tells you whether the site runs on Shopify or WordPress, whether it is a Next.js or Livewire app, which version of jQuery it ships, and which trackers it loads. Every finding shows the evidence behind it, and each one is marked as **confirmed** or **likely** so you know how much to trust it.

- **Evidence, not guesses.** Click any finding to see exactly what was found: a global variable, a script path, a meta tag, an attribute.
- **Honest confidence.** Signals that only that technology produces are "confirmed". Heuristics (Tailwind class names, Laravel hints) are "likely", never more.
- **Private by design.** Runs only when you click it, only on that tab, and makes no network requests. No analytics, no remote code, no accounts.
- **Small permission footprint.** `activeTab` and `scripting` only. No "read and change all your data on all websites".

## Contents

- [What it detects](#what-it-detects)
- [What the popup shows](#what-the-popup-shows)
- [Install](#install)
- [Permissions](#permissions)
- [Privacy](#privacy)
- [How detection works](#how-detection-works)
- [Limitations](#limitations)
- [FAQ](#faq)
- [Development](#development)
- [Packaging](#packaging)
- [Roadmap](#roadmap)
- [License](#license)

## What it detects

| Category | Technologies |
| --- | --- |
| CMS / E-commerce | Shopify (theme name and id, theme base, shop domain, currency), WordPress (version from the generator tag when exposed), WooCommerce, Drupal (major version), Joomla, Magento / Adobe Commerce, Wix, Squarespace, Webflow |
| Frameworks | Next.js (version, Pages or App Router, build id), Nuxt, React, Vue.js, Angular (version from `ng-version`), AngularJS 1.x, Inertia.js (page component), Livewire, Laravel (always "likely") |
| JS libraries | jQuery (version), Alpine.js, Bootstrap (version), Tailwind CSS ("likely" unless the Play CDN or the v4 browser build is used), Stripe.js |
| Analytics & marketing | Google Tag Manager (container id), Google Analytics (GA4 / Universal Analytics, measurement id), Google Ads (conversion id), Meta Pixel (pixel id), Hotjar (site id), Microsoft Clarity (project id) |
| Hosting / CDN hints | Cloudflare (from `/cdn-cgi/` scripts and email-protection links only), Vercel (from `/_vercel/` analytics script paths, "likely") |

### Confidence rules in short

- **Shopify** is confirmed by `window.Shopify` with shop or theme data, Shopify CDN scripts or stylesheets, or the store's `/cdn/shop/` asset path. A product image hotlinked from `cdn.shopify.com` alone is only "likely".
- **WordPress** is confirmed by its generator tag, the REST API discovery link or same-origin `/wp-content/` paths. `/wp-content/` on another host is "likely".
- **Drupal** is confirmed by its generator tag, the `drupal-settings-json` block or its core scripts; a same-site `/sites/default/files/` path alone is "likely". **Joomla** is confirmed by its generator tag or the `joomla-script-options` block.
- **Magento** is confirmed by `text/x-magento-init` blocks, `data-mage-init` or loaded `mage/` RequireJS modules. A `/static/version…/frontend/` path alone is "likely".
- **React** is confirmed by React's own properties on DOM nodes (`__reactFiber$…`, `__reactContainer$…`, `_reactRootContainer`) or `data-reactroot`. The devtools hook is not used, because the React DevTools extension creates it on every page.
- **Vue** is confirmed by `__vue_app__` / `__vue__` on DOM nodes or `data-v-app`. Scoped-style attributes alone are "likely".
- **Laravel** leaves no reliable browser fingerprint, so it is only reported as "likely", and only when signals add up: Livewire on the page, a readable `laravel_session` cookie, or two of the `XSRF-TOKEN` cookie, a `csrf-token` meta tag (ignored when Rails' `csrf-param` is present) and Inertia.
- **Tailwind CSS** is a class-name heuristic (variant prefixes like `md:` and `hover:`, palette utilities like `bg-emerald-600`, arbitrary values like `w-[42rem]`, `--tw-*` custom properties). It is "likely" unless the page loads the Tailwind Play CDN (`cdn.tailwindcss.com`) or the Tailwind CSS 4 browser build (`@tailwindcss/browser`).
- **Cloudflare** is reported only from `/cdn-cgi/` script paths, the challenge-platform script and email-protection links. Using cdnjs or the Cloudflare analytics beacon does not mean a site is behind Cloudflare, and the extension does not claim it is.

## What the popup shows

- The host name of the scanned tab.
- A summary line: how many technologies were found, and how many are confirmed or likely.
- Findings grouped under **CMS / E-commerce**, **Frameworks**, **JS libraries**, **Analytics & marketing** and **Hosting / CDN hints**. Each row shows the name, the version when one is exposed, and a confidence pill.
- Click (or press Enter on) a row to expand it. You see details such as the Shopify theme or the GTM container id, followed by the evidence list.
- **Copy as text** copies a plain-text report you can paste into a ticket, chat or audit doc.
- **Rescan** runs the scan again, for example after the page has finished loading more scripts.
- **Open in a tab** (the arrow icon) moves the results into a full browser tab.
- A light/dark theme toggle. By default the popup follows your system theme, and your choice is remembered.
- After a scan, the toolbar badge shows a short label for the main platform on that tab (for example `SHOP`, `WP`, `NEXT`, `LW`). It clears as soon as the tab navigates.

On pages that browsers protect from extensions (such as `chrome://` pages and the extension stores) the popup explains why it cannot scan instead of failing silently.

## Install

The extension is not on a web store yet. Load it unpacked:

### Chrome or Brave

1. Download or clone this repository.
2. Open `chrome://extensions` (Brave: `brave://extensions`).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the `extension` folder.
5. Pin **Tech Stack Peek** from the puzzle-piece menu so the button is always visible.

### Microsoft Edge

1. Open `edge://extensions`.
2. Turn on **Developer mode** (left sidebar).
3. Click **Load unpacked** and select the `extension` folder.

To update, pull the latest code and click the reload icon on the extension's card.

## Permissions

| Permission | Why it is needed |
| --- | --- |
| `activeTab` | Gives the extension temporary access to the tab you are looking at, only when you click the toolbar button. The access ends when the tab navigates or closes. |
| `scripting` | Lets the popup run the detector in that tab. One small read-only function reads page globals such as `window.Shopify` or `jQuery.fn.jquery`; the detector then reads the page's HTML. |

There are no host permissions and no content scripts, so the extension cannot see any page you have not clicked it on. It does not use `tabs`, `storage`, `cookies`, `webRequest` or any other permission. The theme preference is kept in the popup's own `localStorage`.

## Privacy

- Nothing leaves your browser. The extension makes no network requests of its own, has no analytics, and loads no remote code.
- It only runs when you click the toolbar button, and only on the current tab.
- Cookie **names** are checked (for example `XSRF-TOKEN`); cookie values are never read into the results, shown or copied. HttpOnly cookies are invisible to page scripts and therefore to the extension.
- Results live in the popup and disappear when it closes. Nothing is stored except your light/dark theme choice.

Full details are in [PRIVACY.md](PRIVACY.md).

## How detection works

When you open the popup:

1. **Page globals.** A self-contained probe runs in the page's own JavaScript world (`chrome.scripting.executeScript` with `world: 'MAIN'`). Global variables like `window.Shopify` and properties frameworks attach to DOM nodes (React fibers, Vue app instances) are only visible there. The probe only reads values, never calls page functions, and returns a small JSON snapshot of names, ids and version strings.
2. **DOM signals.** `lib/detect.js` is injected into the extension's isolated world, where it reads script and stylesheet URLs, meta generator tags, characteristic attributes (`ng-version`, `data-wf-page`, `wire:id`, `#app[data-page]`), a sample of class names and readable cookie names.
3. **Rules.** A pure function, `detect(document, snapshot)`, combines both into findings with evidence and a confidence level. The same function runs in the unit tests against jsdom documents.

The source is in [`extension/lib/probe.js`](extension/lib/probe.js), [`extension/lib/detect.js`](extension/lib/detect.js) and [`extension/lib/report.js`](extension/lib/report.js).

## Limitations

- **Only what the page exposes.** HTTP response headers (`Server`, `X-Powered-By`, CDN headers) are not available to extensions using `activeTab`, so server software, PHP versions and most hosting providers cannot be detected and are not claimed.
- **Bundled code is anonymous.** A library compiled into an app bundle without globals or recognisable file names cannot be seen. Absence of a finding does not mean absence of the technology.
- **Single frame.** Only the top-level page is scanned, not iframes.
- **Point in time.** Scripts loaded later (after consent banners, for example) appear when you press **Rescan**.
- **Spoofable.** A site can fake any client-side signal. Treat findings as strong hints, which is why the evidence is always shown.

## FAQ

### How can I find out what a website is built with?

Open the site, click the Tech Stack Peek toolbar button, and the popup lists the CMS, frameworks, JavaScript libraries, analytics tools and CDN hints it found, each with its evidence and a confirmed or likely label.

### What data does the extension read, and does it send anything?

It reads the current tab's HTML, script and stylesheet URLs, a few page globals and readable cookie names (never cookie values), only when you click the toolbar button. It makes no network requests, has no analytics and stores nothing except your light or dark theme choice.

### How do I install it from GitHub?

It is not on the Chrome Web Store yet. Clone or download this repository, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the `extension` folder. Full steps are in [Install](#install).

### Is there a keyboard shortcut?

No shortcut is set by default. You can assign one to open the popup at `chrome://extensions/shortcuts` (Edge: `edge://extensions/shortcuts`).

### Which browsers are supported?

Google Chrome, Microsoft Edge, Brave and other Chromium browsers, version 102 or newer (Manifest V3). Firefox and Safari are not supported.

### Can it detect the server, PHP version or hosting provider?

Mostly no. Extensions using `activeTab` cannot read HTTP response headers, so server software and PHP versions are not detected. Only Cloudflare and Vercel are reported, from script paths the page itself loads.

## Development

Requirements: Node 22 or newer.

```bash
npm install
npm test          # unit tests (node:test + jsdom)
npm run smoke     # end-to-end test in Chromium via Playwright
npm run icons     # re-render extension/icons from assets/icon.svg
npm run zip       # build dist/tech-stack-peek-<version>.zip
```

There is no build step: the files in `extension/` are what the browser loads.

### Project layout

```text
extension/
  manifest.json       Manifest V3
  background.js       clears the badge when a tab navigates
  lib/probe.js        MAIN-world globals probe (self-contained function)
  lib/detect.js       signal collection + detectors, pure detect(document, snapshot)
  lib/report.js       grouping, text export, badge label, restricted-page check
  popup/              popup.html, popup.css, popup.js, theme-init.js
  icons/              16, 32, 48, 128 px PNGs
assets/icon.svg       icon source
scripts/              build-icons.js, zip.js, smoke.js
test/                 unit tests and the smoke-test fixture page
```

### Tests

`npm test` runs the probe through `Function.prototype.toString()` inside a jsdom window, exactly as Chrome serialises it, and then runs the detector on the same document. Every detector has positive fixtures and negative "lookalike" fixtures (a folder named `next`, `jquery-migrate.js`, Rails CSRF tags, a hotlinked Shopify image, `/cdn-cgi/` image paths and so on). Further tests check that the manifest keeps its two permissions, that every referenced file exists, and that the extension code contains no network calls.

`npm run smoke` serves a local fixture page, loads the unpacked extension in Playwright's Chromium, opens the popup for that tab, and checks the rendered findings, the toolbar badge, keyboard expansion, the theme toggle, badge reset on navigation and the restricted-page message. Because automation cannot click the toolbar button, the smoke test grants a host permission for `http://127.0.0.1/*` in a temporary copy of the extension in place of the click's `activeTab` grant; the shipped manifest is unchanged. Set `HEADED=1` to watch it, `SMOKE_SCREENSHOTS=<dir>` to save popup screenshots, or `CHROMIUM_PATH` to use a specific Chromium build. Branded Google Chrome no longer accepts `--load-extension`, so use Playwright's Chromium (`npx playwright install chromium`).

### Adding a detector

1. Add a `define(id, name, category, run)` block to `extension/lib/detect.js`. Use `h.confirm()` only for signals that are specific to the technology and `h.hint()` for anything weaker.
2. If it needs a page global, add a read-only entry to the probe in `extension/lib/probe.js`. Keep the function self-contained.
3. Add a badge label in `extension/lib/report.js` if it is a primary platform.
4. Add at least one positive and one negative fixture under `test/`.

## Packaging

```bash
npm run zip
```

Creates `dist/tech-stack-peek-<version>.zip` containing the contents of `extension/`, ready to upload to the Chrome Web Store or Microsoft Edge Add-ons. The script uses only Node built-ins.

## Roadmap

- More detectors: PrestaShop, OpenCart, Ghost, HubSpot, Klaviyo, TikTok Pixel, Svelte/SvelteKit, Astro, Remix, HTMX.
- Optional automatic badge on every page you visit. This would need a host permission, so it would be off by default and only requested when you turn it on.
- Scan same-origin iframes.
- Export as JSON and Markdown.
- Firefox build.

Suggestions and pull requests are welcome. Please include fixtures for new detectors.

## License

[MIT](LICENSE) © 2026 Muhammad Asim Saleem. Developed by [Asim Saleem](https://www.asimsaleem.dev).
