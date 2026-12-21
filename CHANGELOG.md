# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [1.1.0] - 2026-12-21

### Added

- Tailwind CSS is confirmed when the page loads the Tailwind CSS 4 browser build (`@tailwindcss/browser` from jsDelivr, unpkg or the same path self-hosted), which replaced the `cdn.tailwindcss.com` Play CDN in version 4. A pinned version such as `@tailwindcss/browser@4.1.11` is shown.
- Drupal and Joomla detection. Drupal is confirmed by its generator tag (which also gives the major version), the `drupal-settings-json` block or its core scripts; Joomla by its generator tag or the `joomla-script-options` block. Both get a toolbar badge.

### Fixed

- A page with only a Google Ads tag (`gtag/js?id=AW-...`) was listed as "likely" Google Analytics, because both use `window.gtag()`. It is now reported as Google Ads with its conversion id. An Analytics id that is only set with `gtag('config', 'G-...')` in an inline script is now found too.

## [1.0.0] - 2026-12-16

### Added

- One-click detection of the current tab's technologies using only `activeTab` and `scripting`.
- MAIN-world probe for page globals and framework markers on DOM nodes (React fibers, Vue apps).
- Detectors for Shopify (theme, shop domain, currency), WordPress, WooCommerce, Magento / Adobe Commerce, Wix, Squarespace and Webflow.
- Detectors for Next.js, Nuxt, React, Vue.js, Angular, AngularJS, Inertia.js, Livewire and Laravel ("likely" only).
- Detectors for jQuery, Alpine.js, Bootstrap, Tailwind CSS (heuristic) and Stripe.js.
- Detectors for Google Tag Manager, Google Analytics, Meta Pixel, Hotjar and Microsoft Clarity, with their ids.
- Hosting hints for Cloudflare (`/cdn-cgi/` only) and Vercel.
- Confirmed / likely confidence with the evidence for every finding.
- Popup grouped by category, keyboard accessible, light and dark themes, copy as text, rescan and open-in-tab.
- Toolbar badge with the main platform label, cleared when the tab navigates.
- Unit tests with jsdom fixtures, a Playwright smoke test and a dependency-free `npm run zip` packager.
