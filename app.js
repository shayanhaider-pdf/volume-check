import { ThresholdEngine } from './threshold-engine.js';

const $ = (id) => document.getElementById(id);
const els = {
  meterCard: $('meterCard'), dbMeter: $('dbMeter'), dbValue: $('dbValue'), statePill: $('statePill'), statusText: $('statusText'),
  levelFill: $('levelFill'), thresholdMarker: $('thresholdMarker'), thresholdLabel: $('thresholdLabel'), thresholdBadge: $('thresholdBadge'),
  thresholdRange: $('thresholdRange'), thresholdValue: $('thresholdValue'), loudDelay: $('loudDelay'), quietDelay: $('quietDelay'),
  listenBtn: $('listenBtn'), actionsList: $('actionsList'), addActionBtn: $('addActionBtn'), actionsLockNote: $('actionsLockNote'), actionDialog: $('actionDialog'),
  shortcutDialog: $('shortcutDialog'), shortcutLoudName: $('shortcutLoudName'), shortcutQuietName: $('shortcutQuietName'), saveShortcutBtn: $('saveShortcutBtn'),
  settingsBtn: $('settingsBtn'), settingsDialog: $('settingsDialog'), calibrationRange: $('calibrationRange'), calibrationValue: $('calibrationValue'),
  alertVolumeRange: $('alertVolumeRange'), alertVolumeValue: $('alertVolumeValue'), face: $('face')
};

const ACTION_TYPES = new Set(['classical', 'horn', 'vibrate', 'flash', 'shortcut']);
const BUILTIN_TYPES = new Set(['classical', 'horn', 'vibrate', 'flash']);
const defaults = {
  threshold: 70,
  loudDelay: 1,
  quietDelay: 1.5,
  calibration: 94,
  alertVolume: 0.55,
  actions: [{ type: 'classical' }, { type: 'flash' }]
};

const supportsVibration = typeof navigator.vibrate === 'function';
const engine = new ThresholdEngine();
let settings = loadSettings();
let audioContext = null;
let analyser = null;
let micStream = null;
let sourceNode = null;
let meterBuffer = null;
let frameId = null;
let monitoring = false;
let starting = false;
let alertActionsRunning = false;
let alertCycleTimer = null;
let activeAudioNodes = new Set();
let flashEl = null;
let internalAudioIgnoreUntil = 0;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function finiteOr(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function sanitizeActions(actions) {
  if (!Array.isArray(actions)) return defaults.actions.map((action) => ({ ...action }));
  const seenBuiltins = new Set();
  let seenShortcut = false;
  const clean = [];

  for (const action of actions) {
    if (!action || !ACTION_TYPES.has(action.type)) continue;
    if (BUILTIN_TYPES.has(action.type)) {
      if (seenBuiltins.has(action.type)) continue;
      seenBuiltins.add(action.type);
      clean.push({ type: action.type });
      continue;
    }

    if (action.type === 'shortcut' && !seenShortcut) {
      const loudName = String(action.loudName || '').trim();
      const quietName = String(action.quietName || '').trim();
      if (!loudName) continue;
      seenShortcut = true;
      clean.push({ type: 'shortcut', loudName, quietName });
    }
  }
  return clean;
}

function sanitizeSettings(raw = {}) {
  return {
    threshold: clamp(finiteOr(raw.threshold, defaults.threshold), 40, 110),
    loudDelay: clamp(finiteOr(raw.loudDelay, defaults.loudDelay), 0, 10),
    quietDelay: clamp(finiteOr(raw.quietDelay, defaults.quietDelay), 0, 10),
    calibration: clamp(finiteOr(raw.calibration, defaults.calibration), 75, 110),
    alertVolume: clamp(finiteOr(raw.alertVolume, defaults.alertVolume), 0.1, 0.75),
    actions: sanitizeActions(raw.actions)
  };
}

function loadSettings() {
  try {
    return sanitizeSettings(JSON.parse(localStorage.getItem('volumeCheckSettings') || '{}'));
  } catch {
    return sanitizeSettings(defaults);
  }
}

function saveSettings() {
  localStorage.setItem('volumeCheckSettings', JSON.stringify(settings));
}

function applySettings() {
  els.thresholdRange.value = settings.threshold;
  els.thresholdValue.textContent = settings.threshold;
  els.thresholdBadge.textContent = `${settings.threshold} dB`;
  els.loudDelay.value = String(settings.loudDelay);
  els.quietDelay.value = String(settings.quietDelay);
  els.calibrationRange.value = settings.calibration;
  els.calibrationValue.textContent = settings.calibration;
  els.alertVolumeRange.value = Math.round(settings.alertVolume * 100);
  els.alertVolumeValue.textContent = Math.round(settings.alertVolume * 100);
  updateThresholdVisual();
  renderActions();
}

function updateThresholdVisual() {
  const min = 40;
  const max = 110;
  const pct = ((settings.threshold - min) / (max - min)) * 100;
  els.thresholdMarker.style.left = `${pct}%`;
  els.thresholdLabel.textContent = `limit ${settings.threshold} dB`;
  els.thresholdBadge.textContent = `${settings.threshold} dB`;
}

const actionMeta = {
  classical: ['🎻', 'Classical calm', 'Short original melody with quiet listening gaps'],
  horn: ['📣', 'Horn alert', 'Repeating two-tone alert with quiet listening gaps'],
  vibrate: ['📳', 'Vibrate', 'Haptic pattern where supported'],
  flash: ['✨', 'Screen pulse', 'Animated visual cue'],
  shortcut: ['⚡️', 'iPhone Shortcut', 'Launches one named Shortcut']
};

function actionIsSupported(action) {
  return action.type !== 'vibrate' || supportsVibration;
}

function renderActions() {
  els.actionsList.innerHTML = '';
  els.addActionBtn.disabled = alertActionsRunning;
  els.actionsLockNote.hidden = !alertActionsRunning;

  if (!settings.actions.length) {
    els.actionsList.innerHTML = '<p class="helper">No actions yet. Add one or more things to happen together.</p>';
    updateActionPicker();
    return;
  }

  settings.actions.forEach((action, index) => {
    const [emoji, title, sub] = actionMeta[action.type];
    const supported = actionIsSupported(action);
    const row = document.createElement('div');
    row.className = `action-row${supported ? '' : ' unsupported'}`;
    const detail = action.type === 'shortcut'
      ? `${action.loudName}${action.quietName ? ` → quiet: ${action.quietName}` : ''}`
      : sub;

    row.innerHTML = `
      <div class="action-emoji" aria-hidden="true">${emoji}</div>
      <div class="action-copy">
        <strong>${title}</strong>
        <small>${escapeHtml(detail)}</small>
        ${supported ? '' : '<small class="support-badge">Unavailable on this device</small>'}
      </div>
      <button class="remove-action" type="button" aria-label="Remove ${escapeHtml(title)}" ${alertActionsRunning ? 'disabled' : ''}>×</button>`;

    row.querySelector('.remove-action').addEventListener('click', () => {
      if (alertActionsRunning) return;
      settings.actions.splice(index, 1);
      saveSettings();
      renderActions();
    });
    els.actionsList.appendChild(row);
  });
  updateActionPicker();
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>'"]/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  }[char]));
}

function updateActionPicker() {
  document.querySelectorAll('.picker-option').forEach((button) => {
    const type = button.dataset.action;
    const alreadyAdded = settings.actions.some((action) => action.type === type);
    const unsupported = type === 'vibrate' && !supportsVibration;
    button.disabled = alertActionsRunning || alreadyAdded || unsupported;
    button.title = unsupported
      ? 'Vibration is not supported by this browser.'
      : alreadyAdded
        ? 'Already added.'
        : '';
  });
}

els.thresholdRange.addEventListener('input', (event) => {
  settings.threshold = Number(event.target.value);
  els.thresholdValue.textContent = settings.threshold;
  updateThresholdVisual();
  saveSettings();
});
els.loudDelay.addEventListener('change', (event) => {
  settings.loudDelay = Number(event.target.value);
  saveSettings();
});
els.quietDelay.addEventListener('change', (event) => {
  settings.quietDelay = Number(event.target.value);
  saveSettings();
});
els.calibrationRange.addEventListener('input', (event) => {
  settings.calibration = Number(event.target.value);
  els.calibrationValue.textContent = settings.calibration;
  saveSettings();
});
els.alertVolumeRange.addEventListener('input', (event) => {
  settings.alertVolume = Number(event.target.value) / 100;
  els.alertVolumeValue.textContent = event.target.value;
  saveSettings();
});
els.settingsBtn.addEventListener('click', () => els.settingsDialog.showModal());
els.addActionBtn.addEventListener('click', () => {
  if (alertActionsRunning) return;
  updateActionPicker();
  els.actionDialog.showModal();
});

document.querySelectorAll('.picker-option').forEach((button) => button.addEventListener('click', () => {
  const type = button.value;
  if (button.disabled || alertActionsRunning) return;
  els.actionDialog.close();

  if (type === 'shortcut') {
    els.shortcutLoudName.value = '';
    els.shortcutQuietName.value = '';
    els.shortcutDialog.showModal();
    return;
  }

  if (settings.actions.some((action) => action.type === type)) return;
  settings.actions.push({ type });
  saveSettings();
  renderActions();
}));

els.saveShortcutBtn.addEventListener('click', (event) => {
  const loudName = els.shortcutLoudName.value.trim();
  if (!loudName) {
    event.preventDefault();
    els.shortcutLoudName.focus();
    return;
  }
  if (settings.actions.some((action) => action.type === 'shortcut')) return;
  settings.actions.push({ type: 'shortcut', loudName, quietName: els.shortcutQuietName.value.trim() });
  saveSettings();
  renderActions();
});

els.listenBtn.addEventListener('click', () => {
  if (starting) return;
  monitoring ? stopListening() : startListening();
});

async function startListening() {
  if (starting || monitoring) return;
  if (!navigator.mediaDevices?.getUserMedia) {
    setState('alert', 'Microphone unavailable', 'This browser does not expose microphone access. Open Volume Check in Safari over HTTPS.');
    return;
  }

  starting = true;
  setListenButton('starting');
  setState('idle', 'One moment', 'Requesting microphone access…');

  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: false
    });
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    await audioContext.resume();
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.3;
    meterBuffer = new Float32Array(analyser.fftSize);
    sourceNode = audioContext.createMediaStreamSource(micStream);
    sourceNode.connect(analyser);

    engine.reset();
    monitoring = true;
    starting = false;
    internalAudioIgnoreUntil = 0;
    setListenButton('listening');
    setState('listening', 'Listening', 'We’re measuring sound level only. No conversation audio is recorded.');
    tick();
  } catch (error) {
    console.error(error);
    await cleanupAudioResources();
    monitoring = false;
    starting = false;
    engine.reset();
    setListenButton('idle');
    const denied = error?.name === 'NotAllowedError' || error?.name === 'SecurityError';
    setState('alert', denied ? 'Microphone blocked' : 'Couldn’t start', denied
      ? 'Allow microphone access for this site in Safari, then try again.'
      : 'Microphone access failed. Check the browser permission and try again.');
  }
}

async function stopListening() {
  if (!monitoring && !starting) return;
  monitoring = false;
  starting = false;
  if (frameId !== null) cancelAnimationFrame(frameId);
  frameId = null;
  engine.reset();
  stopAlertActions(false);
  await cleanupAudioResources();
  els.dbValue.textContent = '--';
  els.dbMeter.removeAttribute('aria-valuenow');
  els.dbMeter.setAttribute('aria-valuetext', 'Not listening');
  els.levelFill.style.width = '0%';
  setListenButton('idle');
  setState('idle', 'Ready', 'Tap Start Listening when you want a calm-volume check.');
}

async function cleanupAudioResources() {
  micStream?.getTracks().forEach((track) => track.stop());
  try { sourceNode?.disconnect(); } catch {}
  if (audioContext && audioContext.state !== 'closed') {
    try { await audioContext.close(); } catch {}
  }
  audioContext = null;
  analyser = null;
  micStream = null;
  sourceNode = null;
  meterBuffer = null;
}

function setListenButton(mode) {
  const states = {
    idle: ['🎧 Start Listening', false, false],
    starting: ['🎙️ Requesting microphone…', true, false],
    listening: ['⏹ Stop Listening', false, true]
  };
  const [label, disabled, pressed] = states[mode];
  els.listenBtn.textContent = label;
  els.listenBtn.disabled = disabled;
  els.listenBtn.classList.toggle('stop', mode === 'listening');
  els.listenBtn.setAttribute('aria-pressed', String(pressed));
}

function tick(now = performance.now()) {
  if (!monitoring || !analyser || !meterBuffer) return;
  analyser.getFloatTimeDomainData(meterBuffer);
  let sum = 0;
  for (const sample of meterBuffer) sum += sample * sample;
  const rms = Math.sqrt(sum / meterBuffer.length);
  const dbfs = rms > 0 ? 20 * Math.log10(rms) : -100;
  const estimatedDb = clamp(Math.round(dbfs + settings.calibration), 30, 120);

  updateMeter(estimatedDb);
  processThreshold(estimatedDb, now);
  frameId = requestAnimationFrame(tick);
}

function updateMeter(db) {
  els.dbValue.textContent = db;
  els.dbMeter.setAttribute('aria-valuenow', String(db));
  els.dbMeter.setAttribute('aria-valuetext', `Approximately ${db} decibels`);
  const pct = clamp(((db - 40) / (110 - 40)) * 100, 0, 100);
  els.levelFill.style.width = `${pct}%`;
  const energy = clamp((db - 40) / 60, 0, 1);
  document.querySelector('.orb-1').style.transform = `scale(${1 + energy * 0.16})`;
  document.querySelector('.orb-2').style.transform = `scale(${1 + energy * 0.11})`;
  document.querySelector('.orb-3').style.transform = `scale(${1 + energy * 0.07})`;
}

function processThreshold(db, now) {
  const result = engine.update({
    db,
    now,
    threshold: settings.threshold,
    loudDelayMs: settings.loudDelay * 1000,
    quietDelayMs: settings.quietDelay * 1000,
    ignoreQuietSample: alertActionsRunning && now < internalAudioIgnoreUntil
  });

  if (result.event === 'trigger') {
    startAlertActions();
    return;
  }
  if (result.event === 'clear') {
    stopAlertActions(true);
    return;
  }

  if (result.phase === 'warning-loud') {
    const elapsed = result.loudElapsedMs / 1000;
    setState('warning', 'Getting loud', `Above your ${settings.threshold} dB limit for ${elapsed.toFixed(1)}s of ${settings.loudDelay}s.`);
  } else if (result.phase === 'quieting') {
    const remaining = Math.max(0, settings.quietDelay - result.quietElapsedMs / 1000);
    setState('warning', 'Almost calm', `Stay below the limit for ${remaining.toFixed(1)}s more. Alert sounds pause briefly so the microphone can check the room.`);
  } else if (result.phase === 'alerting') {
    setState('alert', 'Too loud', result.ignored
      ? 'Calm actions are running. Listening again in the quiet gap.'
      : 'Calm actions are running. Bring the room below your limit.');
  } else {
    setState('listening', 'Nice & calm', 'You’re below the selected volume limit.');
  }
}

function setState(cssClass, label, text) {
  els.statePill.className = `state-pill ${cssClass}`;
  els.statePill.textContent = label;
  els.statusText.textContent = text;
  els.face.textContent = cssClass === 'alert' ? '⌢' : cssClass === 'warning' ? '•ᴗ•' : '◡';
  els.meterCard.classList.toggle('alerting', alertActionsRunning);
}

function startAlertActions() {
  if (alertActionsRunning) return;
  alertActionsRunning = true;
  closeConfigurationDialogs();
  renderActions();
  setState('alert', 'Too loud', 'Volume stayed above your limit. Calm actions are running.');

  const hasAudioAction = settings.actions.some((action) => action.type === 'classical' || action.type === 'horn');
  if (hasAudioAction) {
    runAudioAlertCycle();
    alertCycleTimer = setInterval(runAudioAlertCycle, 1800);
  }

  if (settings.actions.some((action) => action.type === 'vibrate') && supportsVibration) {
    navigator.vibrate([160, 100, 160]);
  }
  if (settings.actions.some((action) => action.type === 'flash')) startFlash();

  const shortcut = settings.actions.find((action) => action.type === 'shortcut' && action.loudName);
  if (shortcut) setTimeout(() => runShortcut(shortcut.loudName, 'too-loud'), 80);
}

function stopAlertActions(runQuietShortcut = true) {
  if (!alertActionsRunning && !activeAudioNodes.size && !flashEl) return;
  alertActionsRunning = false;
  if (alertCycleTimer !== null) clearInterval(alertCycleTimer);
  alertCycleTimer = null;
  internalAudioIgnoreUntil = 0;

  for (const node of activeAudioNodes) {
    try { node.stop?.(); } catch {}
    try { node.disconnect?.(); } catch {}
  }
  activeAudioNodes.clear();
  if (supportsVibration) navigator.vibrate(0);
  flashEl?.remove();
  flashEl = null;
  renderActions();

  if (runQuietShortcut) {
    const shortcut = settings.actions.find((action) => action.type === 'shortcut' && action.quietName);
    if (shortcut) setTimeout(() => runShortcut(shortcut.quietName, 'quiet-again'), 80);
  }
  if (monitoring) setState('listening', 'Nice & calm', 'Back below the limit. Calm actions stopped.');
}

function closeConfigurationDialogs() {
  [els.actionDialog, els.shortcutDialog].forEach((dialog) => {
    if (dialog?.open) dialog.close();
  });
}

function runAudioAlertCycle() {
  if (!audioContext || !alertActionsRunning) return;
  const now = audioContext.currentTime + 0.03;
  let soundWindowMs = 0;

  if (settings.actions.some((action) => action.type === 'classical')) {
    const notes = [523.25, 659.25, 783.99, 659.25];
    notes.forEach((frequency, index) => makeTone(frequency, now + index * 0.18, 0.24, 0.10, 'sine'));
    soundWindowMs = Math.max(soundWindowMs, 900);
  }

  if (settings.actions.some((action) => action.type === 'horn')) {
    makeTone(392, now, 0.18, 0.15, 'square');
    makeTone(523.25, now + 0.28, 0.18, 0.13, 'square');
    soundWindowMs = Math.max(soundWindowMs, 650);
  }

  if (soundWindowMs > 0) {
    internalAudioIgnoreUntil = Math.max(internalAudioIgnoreUntil, performance.now() + soundWindowMs);
  }
}

function makeTone(frequency, start, duration, gain = 0.12, type = 'sine') {
  if (!audioContext) return;
  const oscillator = audioContext.createOscillator();
  const amp = audioContext.createGain();
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.linearRampToValueAtTime(gain * settings.alertVolume, start + 0.025);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(amp).connect(audioContext.destination);

  activeAudioNodes.add(oscillator);
  activeAudioNodes.add(amp);
  oscillator.onended = () => {
    activeAudioNodes.delete(oscillator);
    activeAudioNodes.delete(amp);
    try { oscillator.disconnect(); } catch {}
    try { amp.disconnect(); } catch {}
  };
  oscillator.start(start);
  oscillator.stop(start + duration + 0.03);
}

function startFlash() {
  if (flashEl) return;
  flashEl = document.createElement('div');
  flashEl.className = 'screen-flash';
  flashEl.setAttribute('aria-hidden', 'true');
  document.body.appendChild(flashEl);
}

function runShortcut(name, state) {
  const url = `shortcuts://run-shortcut?name=${encodeURIComponent(name)}&input=text&text=${encodeURIComponent(`Volume Check: ${state}`)}`;
  const link = document.createElement('a');
  link.href = url;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => link.remove(), 1000);
}

function stopWhenBackgrounded() {
  if (document.hidden && (monitoring || starting)) stopListening();
}
document.addEventListener('visibilitychange', stopWhenBackgrounded);
window.addEventListener('pagehide', () => {
  if (monitoring || starting) stopListening();
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(console.warn));
}

applySettings();
setListenButton('idle');
