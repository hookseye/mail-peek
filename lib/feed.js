// Gmail Atom feed reader + verification-code detection.
// No DOM APIs here, so the same module runs in the popup and the service worker.

export const MAX_ACCOUNTS = 10;

export function feedUrl(index) {
  return `https://mail.google.com/mail/u/${index}/feed/atom`;
}

export function inboxUrl(index) {
  return `https://mail.google.com/mail/u/${index}/#inbox`;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeXml(s) {
  if (!s) return '';
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function tag(xml, name) {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decodeXml(m[1]) : '';
}

function attr(xml, tagName, attrName) {
  const m = xml.match(new RegExp(`<${tagName}\\b[^>]*\\b${attrName}="([^"]*)"`, 'i'));
  return m ? decodeXml(m[1]) : '';
}

/** Parse a Gmail Atom feed. Returns null if the text is not a Gmail feed. */
export function parseFeed(xml) {
  if (!/<feed[\s>]/i.test(xml)) return null;
  const head = xml.split(/<entry[\s>]/i)[0];
  const title = tag(head, 'title');
  const emailMatch = title.match(/[^\s<>()]+@[^\s<>()]+/);
  const fullcount = parseInt(tag(head, 'fullcount'), 10);

  const entries = [];
  const re = /<entry[\s>]([\s\S]*?)<\/entry>/gi;
  let m;
  while ((m = re.exec(xml))) {
    const e = m[1];
    const author = (e.match(/<author[\s>]([\s\S]*?)<\/author>/i) || [, ''])[1];
    const subject = tag(e, 'title');
    const summary = tag(e, 'summary');
    entries.push({
      id: tag(e, 'id'),
      subject,
      summary,
      link: attr(e, 'link', 'href'),
      date: tag(e, 'issued') || tag(e, 'modified'),
      fromName: tag(author, 'name'),
      fromEmail: tag(author, 'email'),
      code: extractCode(subject, summary),
    });
  }
  return {
    email: emailMatch ? emailMatch[0] : '',
    unread: Number.isFinite(fullcount) ? fullcount : entries.length,
    entries,
  };
}

/**
 * Fetch one account's feed using the browser's existing Google session.
 * Returns { ok: true, feed } or { ok: false, reason: 'signed-out' | 'error', status }.
 */
export async function fetchFeed(index, fetchImpl = fetch) {
  let res;
  try {
    res = await fetchImpl(`${feedUrl(index)}?t=${Date.now()}`, {
      credentials: 'include',
      cache: 'no-store',
    });
  } catch (err) {
    return { ok: false, reason: 'error', message: String(err) };
  }
  if (res.status === 401 || res.status === 403) return { ok: false, reason: 'signed-out', status: res.status };
  if (!res.ok) return { ok: false, reason: 'error', status: res.status };
  const text = await res.text();
  const feed = parseFeed(text);
  if (!feed) return { ok: false, reason: 'signed-out', status: res.status };
  return { ok: true, feed };
}

/**
 * Check every account slot /u/0 ... /u/9. Google signs every account into the
 * same browser session and numbers them; a new account takes the next number.
 *
 * One unreadable slot (an account without Gmail, or one Google wants you to
 * sign in to again) must not hide the accounts after it, so every slot is
 * checked. Slots past the last account either fail or repeat an earlier
 * account, so failures after the last readable slot are not problems.
 *
 * Returns { accounts, problems }; problems are unreadable slots before the
 * last readable one, or slot 0 when nothing at all could be read.
 */
export async function discoverAccounts(fetchImpl = fetch) {
  const results = await Promise.all(
    Array.from({ length: MAX_ACCOUNTS }, (_, i) => fetchFeed(i, fetchImpl)),
  );
  const accounts = [];
  const seen = new Set();
  results.forEach((r, i) => {
    if (!r.ok) return;
    const key = (r.feed.email || `u${i}`).toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    accounts.push({ index: i, email: r.feed.email, feed: r.feed });
  });
  const last = accounts.length ? accounts.at(-1).index : 0;
  const problems = [];
  for (let i = 0; i <= last; i++) {
    const r = results[i];
    if (!r.ok) problems.push({ index: i, reason: r.reason, status: r.status ?? null });
  }
  return { accounts, problems };
}

// ---------------------------------------------------------------------------
// Picking the code to offer on a website

const SECOND_LEVEL = /^(co|com|net|org|gov|edu|ac|or|ne|go)$/;

/** "accounts.google.co.uk" -> "google.co.uk", "mail.instagram.com" -> "instagram.com" */
export function baseDomain(host = '') {
  const parts = host.toLowerCase().replace(/\.$/, '').split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const n = parts.at(-1).length === 2 && SECOND_LEVEL.test(parts.at(-2)) ? 3 : 2;
  return parts.slice(-n).join('.');
}

/** Does this email look like it came from the site at `host`? */
export function senderMatchesSite(entry, host) {
  const site = baseDomain(host);
  if (!site) return false;
  const name = site.split('.')[0];
  const senderDomain = baseDomain((entry.fromEmail || '').split('@')[1] || '');
  if (senderDomain === site) return true;
  // Brand name in the sender's domain or name: "instagram" in mail.instagram.com / "Instagram"
  if (name.length < 4) return false;
  const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
  return re.test(senderDomain.split('.')[0]) || re.test(entry.fromName || '');
}

/**
 * The code to offer on `host`: the newest fresh code from the same site if there is
 * one, otherwise the newest fresh code from anywhere.
 */
export function pickCode(accounts, host, { now = Date.now(), maxAgeMs = 10 * 60 * 1000 } = {}) {
  const fresh = accounts
    .flatMap((a) => (a.feed?.entries || []).map((e) => ({ ...e, account: a.email })))
    .filter((e) => e.code && now - Date.parse(e.date) < maxAgeMs)
    .sort((x, y) => Date.parse(y.date) - Date.parse(x.date));
  if (!fresh.length) return null;
  const matched = fresh.find((e) => senderMatchesSite(e, host));
  const e = matched || fresh[0];
  return {
    code: e.code,
    from: e.fromName || e.fromEmail,
    fromEmail: e.fromEmail,
    subject: e.subject,
    date: e.date,
    account: e.account,
    matched: !!matched,
  };
}

// ---------------------------------------------------------------------------
// Verification-code detection

const KEYWORD =
  /\b(code|codes|otp|pin|passcode|password|verif\w*|confirm\w*|security|sign[- ]?in|log[- ]?in|2fa|mfa|two[- ]?(?:factor|step)|one[- ]?time|authenticat\w*|token)\b|코드|代码|码/i;

// A candidate: "123456", "123 456", "123-456", "G-123456", "AB12CD"
const CANDIDATE = /(?<![\w$€£#@./:,-])((?:[A-Z]{1,3}-)?\d{4,8}|\d{3}[ -]\d{3,4}|[A-Z0-9]{5,8})(?![\w%@/:-]|[.,]\d)/g;

const NEAR = /(code|otp|pin|passcode|verif\w*|confirm\w*|is your|enter|use)/i;

/** Returns { display, copy } for the most likely one-time code, or null. */
export function extractCode(subject = '', summary = '') {
  const text = `${subject} \n ${summary}`;
  if (!KEYWORD.test(text)) return null;

  let best = null;
  let m;
  CANDIDATE.lastIndex = 0;
  while ((m = CANDIDATE.exec(text))) {
    const raw = m[1];
    const digits = raw.replace(/\D/g, '');
    if (!/\d/.test(raw)) continue;
    // Mixed letters/digits only count if they contain at least 2 digits (skip "MP3", "B2B")
    if (/[A-Z]/.test(raw) && !/^[A-Z]{1,3}-\d+$/.test(raw) && digits.length < 2) continue;

    let score = 0;
    if (/^\d{6}$/.test(digits) && digits.length === raw.replace(/[ -]/g, '').length) score += 3;
    else if (/^\d+$/.test(raw)) score += 2;
    else score += 1;

    const before = text.slice(Math.max(0, m.index - 40), m.index);
    const after = text.slice(m.index + raw.length, m.index + raw.length + 25);
    // "code: 1234", "PIN is 1234": right after the label is a strong signal
    const labelled = /\b(code|otp|pin|passcode)\s*(is)?\s*[:：]?\s*$/i.test(before);

    // Years are rarely codes, unless they sit right after "code:"
    if (/^(19|20)\d{2}$/.test(raw) && !labelled) score -= 4;

    if (labelled) score += 2;
    if (NEAR.test(before)) score += 3;
    if (/^\s*(is|as)\b/i.test(after)) score += 2;
    if (m.index < subject.length) score += 1;

    if (!best || score > best.score) best = { score, raw };
  }
  if (!best || best.score < 3) return null;
  const copy = /^[A-Z]{1,3}-\d+$/.test(best.raw) ? best.raw : best.raw.replace(/[ -]/g, '');
  return { display: best.raw, copy };
}
