import { inboxUrl } from './lib/feed.js';
import { PRESETS, getCache, getSettings, saveSettings } from './lib/store.js';

const COLORS = ['#1a73e8', '#d93025', '#188038', '#a142f4', '#e37400', '#007b83', '#c5221f', '#5f6368', '#b31412', '#1967d2'];
const CODE_FRESH_MS = 30 * 60 * 1000;
const ADD_GOOGLE = 'https://accounts.google.com/AddSession?continue=' + encodeURIComponent('https://mail.google.com/mail/');

const $ = (id) => document.getElementById(id);
let settings;
let cache;
let selected = 'all';

// ---------------------------------------------------------------------------
// helpers

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'style') node.style.cssText = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) node.append(c);
  return node;
}

function colorFor(index) { return COLORS[index % COLORS.length]; }

/** Why an account slot could not be read, in plain words. */
function problemText(p) {
  if (p.reason === 'error') return "Couldn't reach Gmail for this account.";
  if (p.status === 401) return 'Google says this account is signed out. Open it and sign in again.';
  if (p.status === 403) return 'Google refused to share this mailbox. Open it once to check.';
  return 'No Gmail inbox, or Google wants you to sign in again. Open it to check.';
}

function problems() { return cache?.problems || []; }

/** Nothing readable and slot 0 just says "signed out": truly not signed in. */
function notSignedIn() {
  const p = problems();
  return !p.length || (p.length === 1 && p[0].index === 0 && p[0].status === 401);
}

function initial(s) {
  const ch = (s || '?').replace(/^[^\p{L}\p{N}]+/u, '')[0] || '?';
  return ch.toUpperCase();
}

function timeAgo(iso) {
  const t = Date.parse(iso);
  if (!t) return '';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  const d = new Date(t);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, sameYear ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' });
}

let toastTimer;
function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1400);
}

async function copy(code, sourceEl) {
  try {
    await navigator.clipboard.writeText(code);
    toast(`Copied ${code}`);
    if (sourceEl) {
      sourceEl.classList.add('copied');
      setTimeout(() => sourceEl.classList.remove('copied'), 1200);
    }
  } catch {
    toast('Could not copy');
  }
}

function defaultBounds() {
  const width = 520;
  const height = Math.min(820, screen.availHeight - 80);
  return {
    width,
    height,
    left: Math.max(screen.availLeft ?? 0, (screen.availLeft ?? 0) + screen.availWidth - width - 24),
    top: (screen.availTop ?? 0) + 60,
  };
}

async function openMail(url) {
  await chrome.runtime.sendMessage({ type: 'open', url, bounds: defaultBounds() });
  window.close();
}

function visibleAccounts() {
  return (cache?.accounts || []).filter((a) => !settings.hidden.includes(a.email));
}

// ---------------------------------------------------------------------------
// inbox view

function renderAccounts() {
  const nav = $('accounts');
  nav.replaceChildren();
  const accounts = visibleAccounts();
  const total = accounts.reduce((n, a) => n + (a.feed?.unread || 0), 0);

  if (accounts.length > 1) {
    nav.append(el('button', { class: 'chip all', 'aria-pressed': String(selected === 'all'), onclick: () => select('all') },
      el('span', { class: 'name' }, 'All'), total ? el('span', { class: 'count' }, String(total)) : null));
  }
  for (const a of accounts) {
    nav.append(el('button', {
      class: 'chip', title: a.email, 'aria-pressed': String(selected === a.email || accounts.length === 1),
      onclick: () => select(a.email),
    },
      el('span', { class: 'dot', style: `background:${colorFor(a.index)}` }, initial(a.email)),
      el('span', { class: 'name' }, a.email.split('@')[0]),
      a.feed?.unread ? el('span', { class: 'count' }, String(a.feed.unread)) : null));
  }
  settings.mailboxes.forEach((mb, i) => {
    nav.append(el('button', { class: 'chip', title: `Open ${mb.label}`, onclick: () => openMail(mb.url) },
      el('span', { class: 'dot', style: `background:${COLORS[(i + 3) % COLORS.length]}` }, initial(mb.label)),
      el('span', { class: 'name' }, mb.label),
      el('span', { class: 'ext' }, '↗')));
  });
  const bad = accounts.length ? problems().length : 0;
  if (bad) {
    nav.append(el('button', { class: 'chip warn', title: 'Some signed-in accounts could not be read', onclick: () => showSettings(true) },
      el('span', { class: 'name' }, `⚠ ${bad} can't be read`)));
  }
  nav.hidden = !nav.childElementCount;
}

function currentEntries() {
  const accounts = visibleAccounts().filter((a) => selected === 'all' || a.email === selected);
  return accounts
    .flatMap((a) => (a.feed?.entries || []).map((e) => ({ ...e, account: a })))
    .sort((x, y) => Date.parse(y.date) - Date.parse(x.date));
}

function renderHero(entries) {
  const hero = $('hero');
  const latest = entries.find((e) => e.code && Date.now() - Date.parse(e.date) < CODE_FRESH_MS);
  if (!latest) { hero.hidden = true; return; }
  const hint = el('span', { class: 'copy-hint' }, 'Copy');
  const btn = el('button', {
    class: 'hero', title: `${latest.subject}\nClick to copy`,
    onclick: () => { copy(latest.code.copy, hint); hint.textContent = 'Copied ✓'; },
  },
    el('div', { class: 'meta' },
      el('div', { class: 'label' }, 'Latest code'),
      el('div', { class: 'code' }, latest.code.display),
      el('div', { class: 'from' }, `${latest.fromName || latest.fromEmail} · ${timeAgo(latest.date)} ago`)),
    hint);
  hero.replaceWith(btn);
  btn.id = 'hero';
}

function renderList(entries) {
  const list = $('list');
  list.replaceChildren();
  const multi = visibleAccounts().length > 1 && selected === 'all';
  for (const e of entries) {
    const from = e.fromName || e.fromEmail || '(unknown sender)';
    const li = el('li', { class: 'msg', title: `${from} <${e.fromEmail}>\n${e.subject}`, onclick: () => openMail(e.link || inboxUrl(e.account.index)) },
      el('div', { class: 'avatar', style: `background:${colorFor(e.account.index)}` }, initial(from)),
      el('div', { class: 'from' }, from),
      el('div', { class: 'when' }, timeAgo(e.date)),
      el('div', { class: 'subject' }, e.subject || '(no subject)'),
      el('div', { class: 'snippet' }, multi ? el('span', { class: 'acct' }, `${e.account.email.split('@')[0]} · `) : null, e.summary),
      e.code
        ? el('button', { class: 'code-pill', title: 'Copy code', onclick: (ev) => { ev.stopPropagation(); copy(e.code.copy, ev.currentTarget); } }, e.code.display)
        : null);
    list.append(li);
  }
}

function renderStatus(entries) {
  const status = $('status');
  status.replaceChildren();
  status.hidden = true;
  if (!cache) {
    status.append(el('strong', {}, 'Checking your mail…'));
  } else if (!cache.accounts.length && !notSignedIn()) {
    const p = problems()[0];
    status.append(
      el('strong', {}, "Signed in, but Mail Peek can't read the mail"),
      problemText(p),
      el('div', {}, el('button', { class: 'btn primary', onclick: () => openMail(inboxUrl(p.index)) }, 'Open this account')));
  } else if (!cache.accounts.length) {
    status.append(
      el('strong', {}, 'Not signed in to Google'),
      'Sign in once in this browser and Mail Peek finds every account you add.',
      el('div', {}, el('button', { class: 'btn primary', onclick: () => openMail(ADD_GOOGLE) }, 'Sign in to Google')));
  } else if (!visibleAccounts().length) {
    status.append(el('strong', {}, 'All Google accounts are hidden'), 'Turn them back on in Settings.');
  } else if (!entries.length) {
    status.append(el('strong', {}, 'No unread mail'), 'New messages and their codes show up here.');
  } else {
    return;
  }
  status.hidden = false;
}

function render() {
  if (selected !== 'all' && !visibleAccounts().some((a) => a.email === selected)) selected = 'all';
  renderAccounts();
  const entries = currentEntries();
  renderHero(entries);
  renderStatus(entries);
  renderList(entries);
  $('updated').textContent = cache?.at ? `Updated ${timeAgo(new Date(cache.at).toISOString()) === 'now' ? 'just now' : timeAgo(new Date(cache.at).toISOString()) + ' ago'}` : '';
  const acct = visibleAccounts().find((a) => a.email === selected) || visibleAccounts()[0];
  $('open-inbox').hidden = !acct;
  $('open-inbox').onclick = () => acct && openMail(inboxUrl(acct.index));
}

function select(email) {
  selected = email;
  render();
}

async function refresh() {
  const btn = $('refresh');
  btn.classList.add('spinning');
  try {
    const res = await chrome.runtime.sendMessage({ type: 'refresh' });
    if (res?.ok) cache = res.cache;
  } finally {
    btn.classList.remove('spinning');
    render();
  }
}

// ---------------------------------------------------------------------------
// settings view

function renderSettings() {
  const gl = $('gmail-list');
  gl.replaceChildren();
  const accounts = cache?.accounts || [];
  if (!accounts.length && notSignedIn()) gl.append(el('li', { class: 'empty' }, 'No signed-in Google accounts found.'));
  for (const a of accounts) {
    const box = el('input', { type: 'checkbox', checked: !settings.hidden.includes(a.email) });
    box.addEventListener('change', async () => {
      settings.hidden = box.checked ? settings.hidden.filter((x) => x !== a.email) : [...settings.hidden, a.email];
      await saveSettings(settings);
    });
    gl.append(el('li', {}, el('label', { class: 'grow radio' }, box,
      el('span', { class: 'dot', style: `width:10px;height:10px;border-radius:50%;background:${colorFor(a.index)}` }),
      a.email)));
  }

  if (!notSignedIn()) {
    for (const p of problems()) {
      gl.append(el('li', { class: 'problem' },
        el('span', { class: 'grow' }, `⚠ Account #${p.index + 1}`, el('span', { class: 'muted small' }, `  ${problemText(p)}`)),
        el('button', { class: 'link-btn', onclick: () => openMail(inboxUrl(p.index)) }, 'Open')));
    }
  }

  const ml = $('mailbox-list');
  ml.replaceChildren();
  if (!settings.mailboxes.length) ml.append(el('li', { class: 'empty' }, 'None yet.'));
  for (const mb of settings.mailboxes) {
    ml.append(el('li', {},
      el('span', { class: 'grow', title: mb.url }, mb.label, el('span', { class: 'muted small' }, `  ${new URL(mb.url).host}`)),
      el('button', { class: 'link-btn', onclick: () => openMail(mb.url) }, 'Open'),
      el('button', {
        class: 'link-btn', style: 'color:var(--muted)', onclick: async () => {
          settings.mailboxes = settings.mailboxes.filter((x) => x.id !== mb.id);
          await saveSettings(settings);
          renderSettings();
        },
      }, 'Remove')));
  }

  for (const r of document.querySelectorAll('input[name=openIn]')) r.checked = r.value === settings.openIn;
  $('autofill').checked = settings.autofill !== false;
  $('code-minutes').value = String(settings.codeMinutes);
}

function setupSettings() {
  const type = $('mb-type');
  for (const [key, p] of Object.entries(PRESETS)) type.append(el('option', { value: key }, p.label));
  const syncUrlField = () => { $('mb-url').hidden = type.value !== 'custom'; $('mb-url').required = type.value === 'custom'; };
  type.addEventListener('change', syncUrlField);
  syncUrlField();

  $('add-mailbox').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const preset = PRESETS[type.value];
    let url = type.value === 'custom' ? $('mb-url').value.trim() : preset.url;
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error();
      url = u.href;
    } catch {
      toast('Enter a full web address');
      return;
    }
    const label = $('mb-label').value.trim() || (type.value === 'custom' ? new URL(url).host : preset.label);
    settings.mailboxes = [...settings.mailboxes, { id: crypto.randomUUID(), type: type.value, label, url }];
    await saveSettings(settings);
    $('mb-label').value = '';
    $('mb-url').value = '';
    renderSettings();
    toast(`Added ${label}`);
  });

  for (const r of document.querySelectorAll('input[name=openIn]')) {
    r.addEventListener('change', async () => {
      settings.openIn = r.value;
      await saveSettings(settings);
    });
  }

  $('autofill').addEventListener('change', async () => {
    settings.autofill = $('autofill').checked;
    await saveSettings(settings);
  });
  $('code-minutes').addEventListener('change', async () => {
    settings.codeMinutes = Number($('code-minutes').value);
    await saveSettings(settings);
  });

  $('add-google').addEventListener('click', () => openMail(ADD_GOOGLE));
  $('settings-btn').addEventListener('click', () => showSettings(true));
  $('back').addEventListener('click', () => showSettings(false));
}

function showSettings(on) {
  $('inbox-view').hidden = on;
  $('settings-view').hidden = !on;
  if (on) renderSettings();
  else render();
}

// ---------------------------------------------------------------------------

async function init() {
  [settings, cache] = await Promise.all([getSettings(), getCache()]);
  setupSettings();
  $('refresh').addEventListener('click', refresh);
  render();
  chrome.storage.onChanged.addListener(async (changes) => {
    if (changes.cache) cache = changes.cache.newValue;
    if (changes.settings) settings = await getSettings();
    if ($('settings-view').hidden) render();
  });
  refresh();
}

init();
