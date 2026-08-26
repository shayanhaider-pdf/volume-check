# Volume Check

A playful, installable iPhone web app for keeping conversations at a calmer volume.

## What it does

- Uses the microphone only while **Start Listening** is active.
- Shows a live estimated dB reading and animated sound meter.
- Lets the user set a loudness threshold from 40–110 dB.
- Supports separate configurable delays for **too loud** and **quiet again**.
- Runs multiple actions together: original classical-style tones, horn-style alert, vibration, screen pulse, and named iPhone Shortcuts.
- Shortcut actions can optionally run a second Shortcut when the room becomes quiet again.
- Stores settings locally in the browser. Audio is analyzed locally and is not recorded or uploaded.

## Important measurement note

Browser microphone levels are not calibrated sound-pressure-level measurements. The app converts microphone amplitude to an **estimated dB** value using a configurable calibration offset. For closer SPL estimates, compare the phone against a trusted sound meter and adjust the calibration setting.

## iPhone installation

1. Deploy the site over HTTPS (GitHub Pages works well).
2. Open it in Safari on iPhone.
3. Share → **Add to Home Screen** → enable **Open as Web App**.
4. Open Volume Check from the Home Screen and allow microphone access.

## iPhone Shortcuts

Add an **iPhone Shortcut** action and enter the exact Shortcut name. Volume Check launches it through Apple's `shortcuts://run-shortcut` URL scheme. iOS may switch to the Shortcuts app or require user interaction depending on system/browser behavior. Arbitrary shortcuts cannot be forcibly stopped by a web app, so a separate optional **quiet again** Shortcut is supported.

## Local testing

Microphone access requires HTTPS or localhost. A simple local server is enough for desktop testing, for example:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`.
