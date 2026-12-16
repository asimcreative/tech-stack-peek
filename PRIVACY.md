# Privacy Policy

**Tech Stack Peek** - last updated 16 December 2026

Tech Stack Peek is a browser extension that shows which technologies a website uses. It is built to work entirely inside your browser.

## Summary

Tech Stack Peek does not collect, store, sell or transmit any personal data or browsing data.

## What the extension accesses

When you click the toolbar button, and only then, the extension reads the page in the current tab:

- page JavaScript globals that identify technologies, such as `window.Shopify`, `jQuery.fn.jquery` or `window.__NEXT_DATA__` (only names, ids and version strings are kept);
- the URLs of scripts, stylesheets and images, meta generator tags, a sample of CSS class names and certain HTML attributes;
- the **names** of cookies that page scripts can read (for example `XSRF-TOKEN`). Cookie values are not included in results, displayed or copied.

This access is granted by the browser's `activeTab` permission. It applies to that one tab and ends when the tab navigates or closes. The extension has no host permissions and no content scripts, so it cannot read pages you have not clicked it on.

## What happens to that information

- It is processed locally and shown in the popup.
- It is discarded when the popup closes.
- It is copied to your clipboard only when you press **Copy as text**.
- It is never sent to the developer or to any third party. The extension makes no network requests.

## What is stored

Only your light/dark theme preference, kept in the popup's local storage on your device. You can clear it by removing the extension.

## Third parties

The extension contains no analytics, advertising, tracking or remote code, and does not share data with anyone.

## Changes

If this policy changes, the new version will be published in this repository with an updated date.

## Contact

Questions or concerns: open an issue at https://github.com/asimcreative/tech-stack-peek/issues or visit https://www.asimsaleem.dev.
