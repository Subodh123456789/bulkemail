# Mailflow

Mailflow is an offline-first Windows and Linux desktop workspace for permission-based email campaigns. It includes a campaign composer, CSV audience import, contact personalization, reusable templates, local campaign history, authenticated SMTP delivery, a Windows NSIS installer, and Linux AppImage and Debian packages.

## Run from source

1. Install Node.js 22.12 or later.
2. From this folder, run `npm install`.
3. Run `npm start`.

## Build for Windows and Linux

Run `npm run build` on the target operating system to create its native package in `dist`. Alternatively, run `npm run build:win` on Windows for the NSIS installer, or `npm run build:linux` on Linux for AppImage and Debian packages. `npm run build:dir` and `npm run build:linux:dir` create unpacked builds for quick checks.

The **Build desktop installers** GitHub Actions workflow packages both platforms on each push to `main`. Download the Windows installer or Linux AppImage/`.deb` from the successful workflow run’s **Artifacts** section.

## First use

1. Open **Email settings** and enter the SMTP host, port, account email, sender display name, app password, and postal address. The sender email must match the authenticated SMTP account. For providers such as Gmail, use an app password.
2. Select **Test connection**, then save settings.
3. Import a UTF-8 CSV with an `email` column and, ideally, `name`, `opted_in`, and `unsubscribed` columns. Only `true`, `yes`, `1`, or `subscribed` in `opted_in` qualifies a contact. `true`, `yes`, or `1` in `unsubscribed` excludes them.
4. Write a message. Use `{{name}}` for first-name personalization. Every message includes the configured postal address and a mailto unsubscribe link. Replies to unsubscribe must be handled promptly; mark the address `unsubscribed` in your audience source before importing again. Existing local unsubscribe flags are preserved during imports.
5. Confirm that recipients opted in, review the campaign, and send. Mailflow sends individually with at least one second between messages and caps each send at 500 recipients.

Templates, contacts, drafts, and activity history are stored locally in the app profile. SMTP credentials use the operating system's secure credential store. On Linux, GNOME Keyring/Libsecret or KDE Wallet must be available; Mailflow will not save a password using Electron's insecure `basic_text` fallback. The app does not provide a hosted unsubscribe endpoint, delivery analytics, or scheduled/background campaigns; keep the app open while a campaign is sending.

## CSV example

```csv
email,name,opted_in,unsubscribed
alex@example.com,Alex,true,false
sam@example.com,Sam,false,false
```

Mailflow is a sending client, not a substitute for applicable email, privacy, and provider policies. Send only to people who have explicitly requested your messages, honor opt-outs, and use an SMTP provider that permits your intended sending volume.
