// Mail Peek: offer the latest code from Gmail when you focus a verification-code box.
// Runs in the extension's isolated world. The code goes into the page only when you
// click "Fill" (or press the fill shortcut).
(() => {
  if (globalThis.__mailPeekFill) return;
  globalThis.__mailPeekFill = true;

  const POLL_MS = 4000;
  const POLL_FOR_MS = 3 * 60 * 1000;

  const HINT =
    /\b(one ?time|otp|totp|verif\w*|security code|auth\w* code|passcode|2fa|mfa|two (factor|step)|confirm\w* code|sms code|log ?in code|sign ?in code|access code|code|pin|token)\b/i;
  const NOT_OTP =
    /\b(promo|coupon|zip|postal|post ?code|discount|gift|voucher|country|area|captcha|referral|invite|invitation|search|card|cvv|cvc|csc|expir\w*|phone|tracking)\b/i;
  const CONTEXT =
    /(verification code|security code|confirmation code|one[- ]time|enter (the|your|this)? ?(\d+[- ]digit )?code|we('ve| have)? sent|sent (you )?a code|code (was|has been) sent|2-step|two-step|two-factor|authenticat)/i;
  const TEXT_TYPES = new Set(['', 'text', 'tel', 'number']);

  let enabled = true;
  let active = null;       // { kind: 'single'|'split', el, boxes, strong }
  let offer = null;        // last answer from the service worker
  let pollTimer = null;
  let pollUntil = 0;
  const dismissed = new WeakSet();

  // -------------------------------------------------------------------------
  // settings

  try {
    chrome.storage.sync.get('settings').then(({ settings }) => { enabled = settings?.autofill !== false; });
    chrome.storage.onChanged.addListener((c) => {
      if (c.settings) {
        enabled = c.settings.newValue?.autofill !== false;
        if (!enabled) hide();
      }
    });
  } catch { /* extension reloaded */ }

  // -------------------------------------------------------------------------
  // field detection

  const words = (s) => (s || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-[\].:]+/g, ' ');

  function visible(el) {
    if (!el.isConnected || el.disabled || el.readOnly) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0';
  }

  function labelText(el) {
    const parts = [];
    if (el.labels) for (const l of el.labels) parts.push(l.textContent);
    const ids = el.getAttribute('aria-labelledby');
    if (ids) for (const id of ids.split(/\s+/)) parts.push(el.ownerDocument.getElementById(id)?.textContent);
    parts.push(el.getAttribute('aria-label'), el.title);
    return parts.filter(Boolean).join(' ');
  }

  function isCardForm(el) {
    const scope = el.form || el.closest('form, [role=form], section, div') || el.ownerDocument;
    return !!scope.querySelector('input[autocomplete^="cc-"], input[name*="card" i][name*="number" i], input[id*="cardnumber" i]');
  }

  function splitGroup(el) {
    if (el.maxLength !== 1) return null;
    let node = el.parentElement;
    for (let depth = 0; node && depth < 4; depth++, node = node.parentElement) {
      const boxes = [...node.querySelectorAll('input')].filter(
        (i) => i.maxLength === 1 && TEXT_TYPES.has(i.type) && visible(i));
      if (boxes.length >= 4 && boxes.length <= 8 && boxes.includes(el)) return boxes;
      if (boxes.length > 8) return null;
    }
    return null;
  }

  /** Returns a field descriptor if `el` looks like a one-time-code box. */
  function classify(el) {
    if (!(el instanceof HTMLInputElement)) return null;
    const ac = (el.autocomplete || el.getAttribute('autocomplete') || '').toLowerCase();
    if (ac.startsWith('cc-')) return null;
    if (ac.includes('one-time-code') && (TEXT_TYPES.has(el.type) || el.type === 'password') && visible(el)) {
      const boxes = splitGroup(el);
      return boxes ? { kind: 'split', el, boxes, strong: true } : { kind: 'single', el, boxes: [el], strong: true };
    }
    if (!TEXT_TYPES.has(el.type) || !visible(el)) return null;

    const boxes = splitGroup(el);
    if (boxes) return { kind: 'split', el: boxes[0], boxes, strong: true };

    const hint = words([el.name, el.id, el.placeholder, ac, labelText(el)].join(' '));
    if (NOT_OTP.test(hint) || isCardForm(el)) return null;
    if (HINT.test(hint)) return { kind: 'single', el, boxes: [el], strong: /\b(otp|one ?time|verif|2fa|mfa|totp)/i.test(hint) };

    // Unlabelled box: use the surrounding text ("Enter the 6-digit code we sent you")
    const short = (el.maxLength >= 4 && el.maxLength <= 10) || /numeric/.test(el.inputMode) || /^[\d\s•·*_-]{4,}$/.test(el.placeholder);
    if (short) {
      let node = el.parentElement;
      for (let depth = 0; node && depth < 5; depth++, node = node.parentElement) {
        const text = (node.innerText || '').slice(0, 600);
        if (CONTEXT.test(text)) return { kind: 'single', el, boxes: [el], strong: false };
      }
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // talking to the service worker

  async function ask() {
    try {
      return await chrome.runtime.sendMessage({ type: 'latest-code', host: location.hostname });
    } catch {
      stopPolling();
      return null;
    }
  }

  function stopPolling() {
    clearTimeout(pollTimer);
    pollTimer = null;
  }

  function isEmpty(field) {
    return field.boxes.every((b) => !b.value.trim());
  }

  async function poll() {
    if (!active || !enabled) return stopPolling();
    const field = active;
    const res = await ask();
    if (field !== active) return;
    offer = res?.offer || null;
    if (offer) render('ready');
    else if (field.strong) render('waiting');
    else hide(false);
    if (!offer && isEmpty(field) && Date.now() < pollUntil) {
      pollTimer = setTimeout(poll, POLL_MS);
    } else {
      stopPolling();
      if (!offer && field.strong && Date.now() >= pollUntil) render('none');
    }
  }

  function activate(field) {
    if (active && active.el === field.el) return;
    stopPolling();
    active = field;
    offer = null;
    if (dismissed.has(field.el) || !isEmpty(field)) { hide(false); return; }
    pollUntil = Date.now() + POLL_FOR_MS;
    poll();
  }

  // -------------------------------------------------------------------------
  // filling

  const nativeSet = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;

  function setValue(input, value) {
    input.focus();
    nativeSet.call(input, value);
    input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: value }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function codeFor(input, code) {
    let v = code.copy;
    const numeric = input.type === 'number' || /numeric/.test(input.inputMode) || /^\[?0-9|\\d/.test(input.pattern || '');
    if ((numeric || (input.maxLength > 0 && v.length > input.maxLength)) && /\d/.test(v)) {
      const digits = v.replace(/\D/g, '');
      if (numeric || digits.length <= input.maxLength) v = digits;
    }
    return v;
  }

  function fill(field, code) {
    if (field.kind === 'split') {
      const chars = [...code.copy.replace(/[^0-9A-Za-z]/g, '')];
      const start = chars.length > field.boxes.length ? chars.length - field.boxes.length : 0;
      field.boxes.forEach((box, i) => { if (chars[start + i] != null) setValue(box, chars[start + i]); });
      field.boxes[Math.min(chars.length, field.boxes.length) - 1]?.focus();
    } else {
      setValue(field.el, codeFor(field.el, code));
    }
  }

  // -------------------------------------------------------------------------
  // the little "Fill code" bubble

  let host, root, raf;

  function mask(s) {
    if (s.length <= 4) return s[0] + '•'.repeat(s.length - 1);
    const keep = s.length >= 6 ? 2 : 1;
    return s.slice(0, keep) + '•'.repeat(s.length - keep * 2) + s.slice(-keep);
  }

  function ago(iso) {
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    return m < 1 ? 'just now' : `${m} min ago`;
  }

  function ensureHost() {
    if (host?.isConnected) return;
    host = document.createElement('mail-peek-fill');
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;top:0;left:0;';
    root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>
      .b{font:13px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;display:flex;align-items:center;gap:10px;
        background:#fff;color:#1d2125;border:1px solid #dadce0;border-radius:10px;padding:7px 8px 7px 10px;
        box-shadow:0 4px 18px rgba(0,0,0,.16);max-width:360px;animation:in .14s ease-out}
      @media (prefers-color-scheme:dark){.b{background:#2a2d31;color:#e8eaed;border-color:#3a3e44}}
      @keyframes in{from{opacity:0;transform:translateY(-4px)}}
      .i{width:18px;height:18px;flex:none}
      .t{flex:1;min-width:0}
      .t b{font-weight:650}
      .s{color:#6b7280;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .c{font-family:ui-monospace,"Cascadia Mono",Consolas,monospace;letter-spacing:.06em}
      button{font:inherit;cursor:pointer;border:0;border-radius:7px}
      .f{background:#1a73e8;color:#fff;font-weight:650;padding:6px 12px}
      .f:hover{background:#1765cc}
      .x{background:none;color:#6b7280;width:24px;height:24px;font-size:16px;line-height:1}
      .x:hover{background:rgba(0,0,0,.06)}
      .sp{width:14px;height:14px;border:2px solid #c6dafc;border-top-color:#1a73e8;border-radius:50%;animation:r .8s linear infinite;flex:none}
      @keyframes r{to{transform:rotate(360deg)}}
      .ok{color:#188038;font-weight:650}
    </style><div class="b"></div>`;
    // keep focus in the code box when the bubble is clicked
    root.querySelector('.b').addEventListener('mousedown', (ev) => ev.preventDefault());
    (document.body || document.documentElement).append(host);
  }

  const ICON = '<svg class="i" viewBox="0 0 24 24"><rect x="1" y="1" width="22" height="22" rx="5" fill="#1a73e8"/><rect x="5" y="7" width="14" height="10" rx="1.5" fill="#fff"/><path d="M6 8.2l6 4.6 6-4.6" fill="none" stroke="#1a73e8" stroke-width="1.6"/></svg>';

  function render(state) {
    if (!active || !enabled) return hide();
    ensureHost();
    const box = root.querySelector('.b');
    const close = () => { dismissed.add(active.el); stopPolling(); hide(); };

    if (state === 'waiting') {
      box.innerHTML = `<span class="sp"></span><div class="t"><b>Waiting for your code…</b><div class="s">Mail Peek is checking Gmail</div></div><button class="x" title="Dismiss">×</button>`;
    } else if (state === 'none') {
      box.innerHTML = `${ICON}<div class="t"><b>No new code in Gmail</b><div class="s">Nothing arrived in the last few minutes</div></div><button class="x" title="Dismiss">×</button>`;
    } else if (state === 'filled') {
      box.innerHTML = `${ICON}<div class="t ok">Code filled ✓</div>`;
      setTimeout(() => hide(), 1600);
    } else {
      box.innerHTML = `${ICON}<div class="t"><b>Fill code <span class="c"></span></b><div class="s"></div></div><button class="f">Fill</button><button class="x" title="Dismiss">×</button>`;
      box.querySelector('.c').textContent = mask(offer.code.copy);
      box.querySelector('.s').textContent = `From ${offer.from} · ${ago(offer.date)}`;
      box.querySelector('.s').title = `${offer.subject}\n${offer.account}`;
      box.querySelector('.f').addEventListener('click', (ev) => {
        if (!ev.isTrusted || !active || !offer) return;
        fill(active, offer.code);
        render('filled');
      });
    }
    box.querySelector('.x')?.addEventListener('click', (ev) => { if (ev.isTrusted) close(); });
    place();
  }

  function place() {
    cancelAnimationFrame(raf);
    if (!host?.isConnected || !active) return;
    if (!active.el.isConnected) return hide();
    const rects = active.boxes.map((b) => b.getBoundingClientRect());
    const left = Math.min(...rects.map((r) => r.left));
    const top = Math.min(...rects.map((r) => r.top));
    const bottom = Math.max(...rects.map((r) => r.bottom));
    const h = host.getBoundingClientRect().height || 48;
    const below = bottom + 6 + h < innerHeight;
    host.style.left = `${Math.max(6, Math.min(left, innerWidth - 370))}px`;
    host.style.top = `${below ? bottom + 6 : Math.max(6, top - h - 6)}px`;
    raf = requestAnimationFrame(place);
  }

  function hide(clearActive = true) {
    cancelAnimationFrame(raf);
    host?.remove();
    host = null;
    if (clearActive) { stopPolling(); active = null; }
  }

  // -------------------------------------------------------------------------
  // events

  function targetOf(ev) {
    const t = ev.composedPath?.()[0] || ev.target;
    return t instanceof HTMLInputElement ? t : null;
  }

  document.addEventListener('focusin', (ev) => {
    if (!enabled) return;
    if (ev.target === host) return;
    const input = targetOf(ev);
    if (!input) return;
    if (active && active.boxes.includes(input)) return;
    const field = classify(input);
    if (field) activate(field);
    else hide();
  }, true);

  // User typed or pasted something themselves: get out of the way
  document.addEventListener('input', (ev) => {
    if (active && ev.isTrusted && active.boxes.includes(targetOf(ev)) && !isEmpty(active)) hide();
  }, true);

  // Keyboard shortcut (from the service worker): fill whatever box has focus
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type !== 'fill-now' || !document.hasFocus()) return;
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    if (!(el instanceof HTMLInputElement)) return;
    const field = classify(el) || { kind: 'single', el, boxes: [el], strong: true };
    ask().then((res) => {
      if (!res?.offer) { active = field; render('none'); return; }
      active = field;
      offer = res.offer;
      fill(field, res.offer.code);
      render('filled');
    });
  });

  // A code box that already had focus when the page finished loading
  if (document.activeElement instanceof HTMLInputElement) {
    const field = classify(document.activeElement);
    if (field) activate(field);
  }
})();
