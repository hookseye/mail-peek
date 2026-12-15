<p align="center"><img src="icons/icon128.png" width="96" alt="Mail Peek icon"></p>

<h1 align="center">Mail Peek</h1>
<p align="center"><i>a browser extension forged in the basement so you never have to open a Gmail tab again (｀・ω・´)ゞ</i></p>

---

## the origin arc

It's 3am. I'm 14 energy drinks deep. Some website goes "we sent a code to your email uwu." Fine, so I open a new tab, go to Gmail, and it's the wrong account. Switch accounts, nope, that's the alt I made for a gacha game in 2019. Yahoo? Do I even have Yahoo? I do, apparently, three of them.

By the time I found the code it had expired. I sat there in the blue glow of my monitor and swore an oath: **never again.**

This is that oath, in JavaScript. 

## what it does (the power system)

### 📬 Technique #1: Inbox Peek no Jutsu
Click the toolbar button (or press **Alt+Shift+M** like the keyboard warrior you are) and every Gmail account you're signed into shows up in one popup. All of them, the main, the alt, the alt's alt. It finds them **automatically**, no setup, no config file, no 47-step OAuth ritual.

- The badge on the icon shows total unread, refreshed every minute
- Click a message and it opens in a small pop-out window instead of yet another tab. Move or resize that window and it **remembers**, unlike everyone in my life

### 🔢 Technique #2: Code Sniffer Mode
It scans your new mail for one-time codes. The freshest one (last 30 min) appears at the top in **big chungus monospace font**. One click copies it. Every email with a code also gets its own little copy button.

It knows the difference between `482913 is your code` and `Order #482913 has shipped`. It even knows a year isn't a code. I'm proud of it, honestly. It's the most emotionally stable thing I've ever made.

### ⚡ Technique #3: Auto-Fill (final form)
Click into a verification-code box on *any* website and a little bubble pops up:

> 🔵 **Fill code 48••13** · From Instagram · 1 min ago  `[Fill]`

- Code still on its way? It says **"Waiting for your code…"** and checks Gmail every few seconds for up to 3 minutes. Just sit there. Like you do anyway.
- **It picks the right code:** on instagram.com it offers the Instagram code first, even if Netflix sent you one more recently.
- **It handles the cursed six-tiny-boxes-one-per-digit layout** *and* the one-big-box layout. It even works on React apps, where a careless fill makes the digits *look* filled but the site silently ignores them. Not here.
- **Alt+Shift+C** skips the bubble entirely and fills the box you're in. Speedrun strats.
- **It keeps its hands off** promo-code boxes, card CVV boxes and email fields. It has *some* social awareness. More than me.

### 🌸 Side characters: Yahoo, Outlook, iCloud, Proton
Add them in Settings and they show up as buttons that open straight into the pop-out window. Sadly they don't offer a feed I can read the way Gmail does, so they can't show messages inside the popup. They're the side characters of this story. They get one episode. 

## installation (character creation screen)

1. Clone this repo, or Code → Download ZIP and extract it. Yes, extract it. I know you.
2. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge, no judgment... okay, some judgment).
3. Flip on **Developer mode** in the corner. You're a developer now. Put it in your bio.
4. Click **Load unpacked** and pick this folder.
5. Pin the envelope icon to your toolbar.
6. Sign in to your Google accounts once in that browser. Settings has a "Sign in to another Google account" button for adding your whole harem of alts.

You get a fully armed and operational Mail Peek. No server, no account, no subscription, no "Pro tier." It's **free**. I am not a corporation, I am one person and a futon.

> If the browser pops a "disable developer mode extensions?" nag at startup, smash that dismiss button. It's just being dramatic.

## settings (the stat allocation menu)

| Option | What it does |
|---|---|
| Google accounts | Untick an account to hide it. We don't talk about that account. |
| Other mailboxes | Add Yahoo / Outlook / iCloud / Proton / any webmail URL |
| Fill codes on websites | Turn the auto-fill bubble on or off |
| Only offer codes from the last… | 5 / 10 / 15 / 30 min. Default 10. |
| Open mail in | Compact pop-out window (based) or a new tab (cringe, but your call) |

Rebind the shortcuts at `chrome://extensions/shortcuts`.

## "is this safe?" (the serious arc, I put the headband on)

Fair question. Here's the actual truth, no bit:

- **It never sees your password.** It piggybacks on the Google sign-in your browser already has and reads Gmail's built-in unread-mail feed.
- **No server exists.** Everything runs in your browser. Your mail goes nowhere. I couldn't read it even if I wanted to, and believe me, I have enough unread mail of my own.
- **The browser will warn that it can "read and change all your data on all websites."** That's because the auto-fill part has to run on every site to notice code boxes. Password managers get the same warning. The website part only looks at input boxes and never sends anything off the page.
- **Websites can't see your codes.** The bubble shows the code partly hidden (`48••13`), and nothing goes into the page until *you* click Fill or press the shortcut. Fake clicks from the page are ignored.
- The whole thing is ~1,300 lines with zero dependencies. Read it yourself. Trust no one. Not even me. *Especially* not me.

## known limitations (my tragic backstory)

- **Gmail only lists unread inbox mail,** up to 20 per account, with a short preview. If you already opened the email on your phone, Mail Peek can't see it. The code is almost always in the subject or preview anyway.
- **Yahoo/Outlook can't be shown in the popup.** No feed. Pain.
- **Some sites build their code boxes in deeply cursed ways.** If the bubble doesn't show up, Alt+Shift+C still works. Or open an issue and I'll teach it that site.
- **You still have to stay signed in.** If your browser wipes cookies every time it closes, that's a you problem. Respectfully.

## project layout

```
manifest.json    the sacred scroll (Manifest V3)
background.js    service worker: polls Gmail, badge, pop-out window, shortcuts
popup.html/css/js   the popup UI, dark mode included because obviously
content.js       the auto-fill bubble that lives on websites
lib/feed.js      Gmail feed parsing + code detection + "which code for this site"
lib/store.js     settings and cache
icons/           a blue envelope. I'm not an artist, I'm a programmer, look at me
```

## contributing

PRs welcome. Especially if you find a site where it breaks, or a code format it misses. Bonus points if your commit messages are in all lowercase at 4am.

## license

Do whatever you want with it. Just don't use it to read someone else's email, you absolute gremlin.

---

<p align="center"><i>made with 🍜 instant ramen, ☕ questionable caffeine, and a deep personal grudge against new tabs</i><br>
<sub>no grass was touched in the making of this extension</sub></p>
