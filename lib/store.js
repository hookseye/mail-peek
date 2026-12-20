// Shared state for the popup and the service worker.
import { discoverAccounts } from './feed.js';

export const PRESETS = {
  yahoo: { label: 'Yahoo Mail', url: 'https://mail.yahoo.com/' },
  outlook: { label: 'Outlook.com', url: 'https://outlook.live.com/mail/0/' },
  icloud: { label: 'iCloud Mail', url: 'https://www.icloud.com/mail' },
  proton: { label: 'Proton Mail', url: 'https://mail.proton.me/' },
  custom: { label: 'Other webmail', url: '' },
};

const DEFAULT_SETTINGS = {
  hidden: [],        // Gmail addresses the user chose to hide
  mailboxes: [],     // [{ id, type, label, url }] other webmail, opened in the quick window
  openIn: 'window',  // 'window' = compact pop-out window, 'tab' = normal tab
  autofill: true,    // offer codes in verification boxes on websites
  codeMinutes: 10,   // how recent a code must be to be offered
};

export async function getSettings() {
  const { settings } = await chrome.storage.sync.get('settings');
  return { ...DEFAULT_SETTINGS, ...settings };
}

export async function saveSettings(settings) {
  await chrome.storage.sync.set({ settings });
  await updateBadge();
}

export async function getCache() {
  const { cache } = await chrome.storage.local.get('cache');
  return cache || null;
}

/** Re-read every signed-in Gmail account and update the cache and badge. */
export async function refresh() {
  const { accounts, problems } = await discoverAccounts();
  const cache = { accounts, problems, at: Date.now() };
  await chrome.storage.local.set({ cache });
  await updateBadge(cache);
  return cache;
}

export async function updateBadge(cache) {
  cache = cache || (await getCache());
  const settings = await getSettings();
  const unread = (cache?.accounts || [])
    .filter((a) => !settings.hidden.includes(a.email))
    .reduce((n, a) => n + (a.feed?.unread || 0), 0);
  await chrome.action.setBadgeBackgroundColor({ color: '#d93025' });
  await chrome.action.setBadgeText({ text: unread ? (unread > 99 ? '99+' : String(unread)) : '' });
}
