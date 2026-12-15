# Mail Peek

Click the toolbar button to see new mail from every Gmail account you're signed in to, with one-time codes picked out so you can copy them in one click. Yahoo, Outlook and other webmail open in a small pop-out window instead of a new tab.

## Install (Chrome or Edge)

1. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and pick this `mail-peek` folder.
4. Pin the envelope icon to the toolbar. Shortcut: **Alt+Shift+M**.

## Using it

- **Gmail:** sign in to each of your Google accounts once in this browser (Settings → "Sign in to another Google account"). Mail Peek finds them all automatically and refreshes every minute. The badge shows your total unread count.
- **Codes:** the newest code from the last 30 minutes appears at the top in large type. Click it to copy. Each message with a code also gets a small code button.
- **Click a message** to open it in the compact window. Move or resize that window and it stays that way next time.
- **Yahoo / Outlook / iCloud / Proton / other:** add them in Settings. They show up as chips that open the compact window.

## Filling codes on websites

When you click into a verification-code box on any site, a small bubble appears under it:

- **"Waiting for your code…"** means Mail Peek is checking Gmail every few seconds for up to 3 minutes while the code is on its way.
- **"Fill code 48••13 · From Instagram"** means a code arrived. Click **Fill** to put it in. The code is partly hidden on purpose: the page never sees it unless you click Fill.
- Codes from the site you're on come first, so a Netflix code won't be offered on Instagram if an Instagram code is there too.
- It works with a single box and with the "one box per digit" style.
- **Alt+Shift+C** fills the latest code into whatever box you're typing in, even one Mail Peek didn't recognise.
- It stays out of promo-code, card security-code and email boxes. Turn the whole feature off, or change how recent a code must be (default 10 minutes), in Settings.

You can change either shortcut at `chrome://extensions/shortcuts` (or `edge://extensions/shortcuts`).

## Limits

- Gmail's feed only lists **unread** inbox mail (up to 20 per account) and gives a short preview. If you've already read the email on your phone, it won't appear here.
- Yahoo and Outlook offer no feed a browser extension can read, so for those Mail Peek only opens the mailbox quickly. It can't show messages in the popup.
- To spot code boxes, Mail Peek has to run on every website, so the browser will warn that it can "read and change data on all websites". The part that runs on websites only looks at input boxes, and it never sends anything from the page anywhere.
- You still have to stay signed in. Mail Peek uses your browser's existing sign-in and never sees or stores your password.
