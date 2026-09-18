# Volume Check test

Volume Check is a playful, installable iPhone web app for keeping conversations at a calmer volume. It monitors estimated sound level only while you explicitly choose **Start Listening**.

## What it does

- Uses the microphone only while **Start Listening** is active and stops when the app is backgrounded.
- Shows a live estimated dB reading and animated sound meter.
- Lets you set a loudness threshold from 40–110 dB.
- Supports separate configurable delays for **too loud** and **quiet again**.
- Runs multiple calm actions together: an original classical-style melody, a horn-style alert, screen pulse, supported vibration, and one named iPhone Shortcut.
- Gives app-generated sounds short quiet gaps so the microphone can re-check the room instead of the alert feeding itself indefinitely.
- Stores settings locally. Conversation audio is analyzed locally and is not recorded or uploaded.

## Important measurement note

Browser microphone levels are not calibrated sound-pressure-level measurements. The app converts microphone amplitude to an **estimated dB** value using a configurable calibration offset. For closer SPL estimates, compare the phone against a trusted sound meter and adjust the calibration setting.

## iPhone installation with GitHub Pages

This repository uses GitHub Actions to test and publish the app. GitHub Pages must be enabled once for the repository before the deployment action can publish anything.

1. In this repository, open **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Open **Actions** and run **Test and deploy Volume Check to Pages**, or push a new commit to `main`.
4. Once the Pages deployment succeeds, open the published URL in Safari on iPhone.
5. Tap **Share → Add to Home Screen** and open Volume Check from the Home Screen.
6. Tap **Start Listening** and allow microphone access when Safari asks.

The first deployment attempt for this repository failed because GitHub Pages had not yet been enabled. The workflow's normal `GITHUB_TOKEN` cannot perform that one-time repository Pages setup itself.

## iPhone Shortcuts

Add an **iPhone Shortcut** action and enter the exact Shortcut name. Volume Check launches it through Apple's `shortcuts://run-shortcut` URL scheme. iOS may switch to the Shortcuts app or require user interaction. Because switching apps backgrounds the web app and Volume Check deliberately stops listening when backgrounded, the app allows one Shortcut action with an optional second **quiet again** Shortcut rather than pretending it can reliably run an unlimited chain of Shortcuts.

## Development and checks

No runtime dependencies are required. Run the regression suite and syntax checks with:

```bash
npm test
npm run check
```

Microphone access requires HTTPS or localhost. For a local browser check:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`.
