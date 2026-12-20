import { refresh, getSettings, getCache } from './lib/store.js';
import { pickCode } from './lib/feed.js';

const POLL = 'poll';

async function ensureAlarm() {
  if (!(await chrome.alarms.get(POLL))) {
    await chrome.alarms.create(POLL, { periodInMinutes: 1 });
  }
}

chrome.runtime.onInstalled.addListener(() => { ensureAlarm(); refresh().catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { ensureAlarm(); refresh().catch(() => {}); });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === POLL) refresh().catch(() => {}); });

// ---------------------------------------------------------------------------
// Quick window: one compact pop-out window that is reused for every mailbox.
// The popup closes as soon as another window takes focus, so it asks the
// service worker to open it.

async function quickWindowId() {
  const { quickWin } = await chrome.storage.session.get('quickWin');
  if (quickWin == null) return null;
  try {
    await chrome.windows.get(quickWin);
    return quickWin;
  } catch {
    return null;
  }
}

async function openMail(url, fallbackBounds) {
  const settings = await getSettings();
  if (settings.openIn === 'tab') {
    await chrome.tabs.create({ url });
    return;
  }

  const existing = await quickWindowId();
  if (existing != null) {
    const [tab] = await chrome.tabs.query({ windowId: existing });
    if (tab) await chrome.tabs.update(tab.id, { url });
    await chrome.windows.update(existing, { focused: true, state: 'normal' });
    return;
  }

  const { quickBounds } = await chrome.storage.local.get('quickBounds');
  const bounds = quickBounds || fallbackBounds || { width: 520, height: 780 };
  const win = await chrome.windows.create({ url, type: 'popup', focused: true, ...bounds });
  await chrome.storage.session.set({ quickWin: win.id });
}

chrome.windows.onBoundsChanged.addListener(async (win) => {
  if (win.id === (await quickWindowId())) {
    const { left, top, width, height } = win;
    await chrome.storage.local.set({ quickBounds: { left, top, width, height } });
  }
});

chrome.windows.onRemoved.addListener(async (id) => {
  const { quickWin } = await chrome.storage.session.get('quickWin');
  if (id === quickWin) {
    await chrome.storage.session.remove('quickWin');
    soonRefresh(); // an account may have just been added in it
  }
});

// A Gmail page finishing loading usually means an account was just signed in
// to or added, so check right away instead of waiting for the next poll.
// Tab URLs are only visible for mail.google.com (the one host we have).
let soonTimer = null;
function soonRefresh() {
  clearTimeout(soonTimer);
  soonTimer = setTimeout(() => refresh().catch(() => {}), 1500);
}

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status === 'complete' && tab.url?.startsWith('https://mail.google.com/')) soonRefresh();
});

// ---------------------------------------------------------------------------
// Code filling on websites. A page waiting for a code asks every few seconds;
// Gmail is checked at most once every few seconds however many pages ask.

const FRESH_FOR_MS = 4000;
let inflight = null;

async function freshCache() {
  const cache = await getCache();
  if (cache && Date.now() - cache.at < FRESH_FOR_MS) return cache;
  if (!inflight) inflight = refresh().finally(() => { inflight = null; });
  return inflight;
}

async function latestCode(host) {
  const settings = await getSettings();
  if (settings.autofill === false) return null;
  const cache = await freshCache();
  const accounts = (cache?.accounts || []).filter((a) => !settings.hidden.includes(a.email));
  return pickCode(accounts, host, { maxAgeMs: settings.codeMinutes * 60 * 1000 });
}

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'fill-code' && tab?.id != null) {
    chrome.tabs.sendMessage(tab.id, { type: 'fill-now' }).catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'latest-code' && sender.tab) {
    latestCode(String(msg.host || '')).then((offer) => sendResponse({ offer }), () => sendResponse({ offer: null }));
    return true;
  }
  // Everything below is for the popup only, never for scripts running in web pages
  if (sender.tab) return;
  if (msg?.type === 'open') {
    openMail(msg.url, msg.bounds).then(() => sendResponse({ ok: true }), (e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (msg?.type === 'refresh') {
    refresh().then((cache) => sendResponse({ ok: true, cache }), (e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
});
