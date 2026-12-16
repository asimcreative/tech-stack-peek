'use strict';

// The popup writes a short platform label on the toolbar badge after a scan.
// That label belongs to the page that was scanned, so it is cleared as soon
// as the tab starts loading something else. No page is ever scanned here.

const BADGE_COLOR = '#00a67d';

chrome.runtime.onInstalled.addListener(() => {
  chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR });
  if (chrome.action.setBadgeTextColor) {
    chrome.action.setBadgeTextColor({ color: '#ffffff' });
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    chrome.action.setBadgeText({ tabId, text: '' });
    chrome.action.setTitle({ tabId, title: 'Tech Stack Peek' });
  }
});
