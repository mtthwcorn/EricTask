// =============================================================================
// task.js: THE TASK ITSELF, THE JUICE PUMP, THE CLOCKS, AND THE PANEL
// -----------------------------------------------------------------------------
// Overview of one session:
//
//   Start screen  --(experimenter picks a task and taps Start)-->  trials repeat.
//
//   DOT task:
//     [ITI: blank screen] -> [dot appears] -> hit     -> tone + juice -> ITI
//                                          -> miss    -> penalty ITI
//                                          -> timeout -> penalty ITI
//
//   TOUCH-ANYWHERE task (first training step):
//     [whole screen green] -> any touch = hit -> tone + juice -> (optional
//     cooldown) -> next touch rewarded. By default the screen stays green the
//     whole time (CONFIG.anywhereStayGreen). It waits indefinitely: no
//     timeout, no misses.
//
//   BUTTON-CUE task (classical pairing, experimenter-driven):
//     A small green dot sits in the middle of a black screen. Whenever juice
//     is given by hand (the Arduino's physical button, the volume keys, or the
//     panel's "Give one reward now"), the dot grows big for the juice and then
//     shrinks back. Touches give no juice; they are counted. Each hand-given
//     reward is saved as one trial record (outcome 'manualJuice').
//
//   QUICK-RELEASE CUE task: like the touch-or-button cue task (touch
//     anywhere), but the juice comes on RELEASE, and only if the finger was
//     lifted within the release window set on the start screen (default
//     800 ms). Longer holds give nothing and are saved as 'holdTooLong'
//     trials, to discourage long holds.
//
//   TOUCH-THE-CUE-DOT task: like the touch-or-button cue task below, but only
//     a touch ON the dot, within the hit radius set on the start screen,
//     gives juice. Touches farther away are counted as misses.
//
//   TOUCH-OR-BUTTON CUE task: the same dot, but a touch anywhere on the
//     screen ALSO gives juice (mL per hit) and grows the dot. After each
//     reward, touches are counted but not rewarded for the inter-trial
//     interval set on the start screen. Touch rewards are saved with outcome
//     'touchJuice'; hand-given ones with 'manualJuice'.
//
//   Tap the hidden corners (top-left, top-right, top-left) to pause and open
//   the experimenter panel: pump, export data, check the clock, resume, end.
//
// JUICE (same protocol as the lab's Block Fit game):
//   The tablet talks to the Arduino pump directly over Bluetooth, using
//   ble.mjs and rewards.mjs copied unchanged from Block Fit. On each hit, the
//   mL typed in the panel is turned into a pump run time at the fixed
//   90 mL/min rate and sent as ONE timed command. The next trial waits until
//   the Arduino reports the pump has stopped; rewards never queue up.
//
//   Safety rules, also matching Block Fit:
//   - Connecting never starts the motor.
//   - A missed reward is never replayed.
//   - The task never keeps running trials while the pump is disconnected: it
//     goes to a black screen. With CONFIG.autoRecover on (unattended running)
//     it then reconnects to the same pump by itself and resumes; a reward that
//     fails while the pump stays connected is logged and the task continues.
//     With autoRecover off, it waits for the experimenter instead.
//   - Opening the panel, or the app going to the background, stops the pump.
//   - The Arduino also stops by itself if the tablet's heartbeat goes quiet.
//
// PHYSICAL JUICE BUTTON (Eric Pump v3 firmware, see firmware/README.md):
//   A button wired to the Arduino gives the dose saved ON THE ARDUINO, with or
//   without the tablet. The tablet can't trigger or block it, but it sees the
//   pump start and stop, so it (1) logs every button dose as an event, and
//   (2) if the monkey earns a reward while a button dose is running, waits for
//   the pump to finish and then gives the earned reward, instead of stopping.
//
// PUMP SPEED (Eric Pump v4 firmware): the tablet sets the motor's power in
// percent ([6, percent] command, read back from …a104…) for a gentler stream.
// The Arduino resets it to 100% on every connect, so the tablet sends it again
// after each (re)connection and checks it before every reward. Each reward's
// run time is stretched by 100/percent so the estimated mL stays the same.
//
// ABOUT THE TWO CLOCKS (why every record has both):
//
//   Date.now()        "wall clock": milliseconds since 1 Jan 1970 (UTC).
//                     Tells you WHEN something happened in real-world time.
//                     But with no network, nothing corrects it, so it can
//                     drift; and Android may adjust it, making it jump.
//
//   performance.now() "monotonic clock": milliseconds since this page was
//                     opened, with sub-millisecond resolution. It never
//                     jumps, so it is the right clock for reaction times
//                     and intervals. But on its own it doesn't say what
//                     time of day it is.
//
//   Touch events (event.timeStamp) and animation frames (requestAnimationFrame)
//   are reported on the performance.now() clock, so they line up exactly.
//
//   Each trial saves a pair (trialStartWallMs, trialStartPerfMs) read back to
//   back, plus their difference wallMinusPerfMs. Within a session that
//   difference should stay constant. If it changes, the wall clock was
//   adjusted or drifted relative to the monotonic clock, and you can see
//   exactly at which trial. To convert any perf time to wall time, use the
//   pair from the same trial:   wall = perf + wallMinusPerfMs
//
//   The clock checks (in the panel) then compare the tablet's wall clock to
//   an outside reference, so you can correct for the tablet clock being off.
//
// CONFIG, dbPut, exportAllData, etc. come from config.js and storage.js,
// which are loaded before this file (see index.html).
// =============================================================================

import { PumpLink } from './ble.mjs';
import { PUMP_ML_PER_MINUTE, PUMP_ML_PER_SECOND, rewardPlan, PulseRunner } from './rewards.mjs';

// ---------- Grab the page elements we need (defined in index.html) ----------
const $ = (id) => document.getElementById(id);
const els = {
  startScreen: $('start-screen'),
  subjectInput: $('subject-input'),
  taskMode: $('task-mode'),
  itiMin: $('iti-min'),
  itiMax: $('iti-max'),
  itiNote: $('iti-note'),
  dotSizeRow: $('dot-size-row'),
  cueSizeRow: $('cue-size-row'),
  dotDiameter: $('dot-diameter'),
  cueSmall: $('cue-small'),
  cueBig: $('cue-big'),
  cueHitRow: $('cue-hit-row'),
  cueHit: $('cue-hit'),
  releaseRow: $('release-row'),
  maxHold: $('max-hold'),
  releaseNote: $('release-note'),
  itiOpacityRow: $('iti-opacity-row'),
  itiOpacity: $('iti-opacity'),
  itiOpacityNote: $('iti-opacity-note'),
  sizeNote: $('size-note'),
  dotColorRow: $('dot-color-row'),
  dotColor: $('dot-color'),
  dotColorSwatches: $('dot-color-swatches'),
  startJuiceBtn: $('start-juice-btn'),
  startPracticeBtn: $('start-practice-btn'),
  startMsg: $('start-msg'),
  updateNote: $('update-note'),
  updateBtn: $('update-btn'),
  startStatus: $('start-status'),
  startAdminBtn: $('start-admin-btn'),
  arena: $('arena'),
  dot: $('dot'),
  haltMsg: $('halt-msg'),
  cornerTL: $('corner-tl'),
  cornerTR: $('corner-tr'),
  admin: $('admin'),
  adminStatus: $('admin-status'),
  adminMsg: $('admin-msg'),
  exportBtn: $('export-btn'),
  clearBtn: $('clear-btn'),
  tabletClock: $('tablet-clock'),
  refTimeInput: $('ref-time-input'),
  manualClockBtn: $('manual-clock-btn'),
  onlineClockBtn: $('online-clock-btn'),
  clockMsg: $('clock-msg'),
  resumeBtn: $('resume-btn'),
  endBtn: $('end-btn'),
  closeAdminBtn: $('close-admin-btn'),
  version: $('version'),
  // pump controls
  pumpBox: $('pump-box'),
  pumpSlotStart: $('pump-slot-start'),
  pumpSlotAdmin: $('pump-slot-admin'),
  connectBtn: $('connect-btn'),
  disconnectBtn: $('disconnect-btn'),
  pumpLabel: $('pump-label'),
  rewardMl: $('reward-ml'),
  pumpSpeed: $('pump-speed'),
  speedNote: $('speed-note'),
  dosePreview: $('dose-preview'),
  giveRewardBtn: $('give-reward-btn'),
  stopPumpBtn: $('stop-pump-btn'),
  fillRow: $('fill-row'),
  fillPumpBtn: $('fill-pump-btn'),
  fillNote: $('fill-note'),
  pumpNote: $('pump-note'),
  buttonDose: $('button-dose'),
  manualKeys: $('manual-keys'),
  lastKey: $('last-key'),
};

// ---------- The pump ----------
// PumpLink handles the Bluetooth connection and commands; PulseRunner runs one
// timed pulse and only reports success once the Arduino confirms it started
// AND stopped after the full duration.
// For automatic reconnection: once a pump has been chosen in Chrome's
// Bluetooth list, the tablet may reconnect to that same pump without asking
// again. PumpLink asks `bluetooth.requestDevice` for a pump; while
// reconnecting automatically, we hand it the remembered pump instead of
// showing the list. (ble.mjs itself stays identical to Block Fit's.)
let rememberedDevice = null;
let reconnectingAutomatically = false;
const bluetoothForPump = navigator.bluetooth ? {
  requestDevice: (options) => (reconnectingAutomatically && rememberedDevice)
    ? Promise.resolve(rememberedDevice)
    : navigator.bluetooth.requestDevice(options),
} : undefined;
const link = new PumpLink(bluetoothForPump);
const runner = new PulseRunner(link);
const REWARD_ML_KEY = 'nhp-touch-task-reward-ml';
const TASK_MODE_KEY = 'nhp-touch-task-mode';
const itiKey = (mode) => `nhp-touch-task-iti-${mode}`; // remembered per task
const SIZES_KEY = 'nhp-touch-task-dot-sizes';            // dot sizes, remembered
const COLORS_KEY = 'nhp-touch-task-dot-colors';          // dot colors, remembered per task
const MAX_HOLD_KEY = 'nhp-touch-task-max-hold';           // quick-release window, remembered
const ITI_OPACITY_KEY = 'nhp-touch-task-iti-opacity';     // cue dot opacity during the interval, remembered
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

// Remembered settings. localStorage can throw (storage off, private mode);
// the task then just uses its defaults. Strings are stored as-is, anything
// else as JSON, so values saved by older versions still load.
function loadSetting(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
function loadJSON(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } }
function saveSetting(key, value) {
  try { localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value)); } catch (e) { /* optional */ }
}
// A number box's value; NaN when empty (Number('') would be 0).
function fieldNumber(el) { return el.value === '' ? NaN : Number(el.value); }

let dotColors = { dot: CONFIG.dotColor, cue: CONFIG.cueColor }; // current choice per task

// ---------- Task state ----------
let session = null;        // the current session record (null = no session)
let state = 'idle';        // 'idle' | 'iti' | 'dotOn' | 'reward' | 'paused'
let current = null;        // the trial currently on screen
let trialNum = 0;
let itiTimer = null;       // timer that ends the inter-trial interval
let responseTimer = null;  // timer that ends the response window (timeout)
let itiTouchCount = 0;     // touches between the end of one trial and the next dot
let runToken = 0;          // goes up on every pause; lets a finishing reward
                           // know if the task was paused while it ran
let counts = newCounts();
let audioCtx = null;       // for the reward tone
let wakeLock = null;       // keeps the screen from turning off
let clockTimer = null;     // updates the live clock in the panel
let lastPumpPhase = 'offline';
let updateReady = false;   // a new app version is installed; reload when idle (AUTOMATIC UPDATES)
let manualPulse = null;    // a manual reward in progress (a Promise), or null
let physicalStartPerf = null; // when a physical-button dose started, or null
let buttonDoseMs = null;   // dose saved on the Arduino for its button (0 = off,
                           // null = unknown / older firmware without the button)

// The Arduino's button-settings characteristic (Eric Pump v3 firmware):
// byte 0 = protocol version 1, bytes 1-4 = saved button dose in ms (0 = disabled).
const BUTTON_SETTINGS_UUID = '3e61a103-27c5-4b4a-a89d-72b7b1478420';
const PUMP_SERVICE_UUID = '3e61a100-27c5-4b4a-a89d-72b7b1478420';

// Pump speed (Eric Pump v4 firmware): characteristic …a104… = current percent.
const PUMP_SPEED_UUID = '3e61a104-27c5-4b4a-a89d-72b7b1478420';
const PUMP_SPEED_KEY = 'nhp-touch-task-pump-speed';
let speedSupported = null; // null = unknown/not connected, false = older firmware
let deviceSpeedPct = null; // the speed the Arduino last reported
let fillPulse = null;      // a fill/empty run in progress (a Promise), or null

function newCounts() {
  return { hit: 0, miss: 0, timeout: 0, aborted: 0, rewardsDelivered: 0, rewardFailures: 0, manualRewards: 0, physicalRewards: 0, holdTooLong: 0, saveErrors: 0 };
}

// "20261110T140322" style compact time for IDs
function compactIso(ms) { return new Date(ms).toISOString().replace(/[-:]/g, '').slice(0, 15); }

// Record a timestamped event (pump connected, task paused, manual reward...).
function logEvent(type, detail) {
  const wall = Date.now();
  const rec = {
    type,
    detail: detail || '',
    wallMs: wall,
    perfMs: performance.now(),
    iso: new Date(wall).toISOString(),
    sessionId: session ? session.sessionId : null,
    trialNum: session ? trialNum : null,
    exported: 0,
  };
  dbPut('events', rec).catch((e) => { counts.saveErrors++; console.error('Event save failed', e); });
}

// =============================================================================
// STARTUP
// =============================================================================
// Module scripts run after the page has been parsed, so the elements exist.
(async function startup() {
  els.version.textContent = 'v' + CONFIG.appVersion;
  document.documentElement.style.setProperty('--bg', CONFIG.backgroundColor);
  els.dot.style.background = CONFIG.dotColor;

  // Remember the last subject name and reward size between sessions.
  els.subjectInput.value = loadSetting('lastSubject') || '';
  // Saved while typing too, so an automatic update's reload keeps it.
  els.subjectInput.addEventListener('input', () => saveSetting('lastSubject', els.subjectInput.value.trim()));
  els.rewardMl.value = loadSetting(REWARD_ML_KEY) ?? CONFIG.defaultRewardMl;
  els.taskMode.value = loadSetting(TASK_MODE_KEY) || CONFIG.defaultTaskMode;
  els.pumpSpeed.value = loadSetting(PUMP_SPEED_KEY) || CONFIG.defaultPumpSpeedPct;
  if (!els.taskMode.value) els.taskMode.value = 'anywhere';
  els.taskMode.addEventListener('change', () => {
    saveSetting(TASK_MODE_KEY, els.taskMode.value);
    loadItiFields(); // each task remembers its own interval
    showSizeFields();
    showColorField(); // each task remembers its own dot color
    refreshPump();   // the fill/empty button belongs to one task only
  });
  loadItiFields();
  for (const el of [els.itiMin, els.itiMax]) el.addEventListener('input', saveItiFields);
  loadSizeFields();
  for (const el of [els.dotDiameter, els.cueSmall, els.cueBig, els.cueHit]) el.addEventListener('input', saveSizeFields);
  loadColorFields();
  els.dotColor.addEventListener('input', () => setDotColor(els.dotColor.value));
  els.dotColorSwatches.addEventListener('click', (e) => {
    const c = e.target.dataset && e.target.dataset.color;
    if (c) setDotColor(c);
  });
  loadMaxHold();
  els.maxHold.addEventListener('input', saveMaxHold);
  loadItiOpacity();
  els.itiOpacity.addEventListener('input', saveItiOpacity);

  // Web Bluetooth only exists in Chrome (Android/desktop) on an https page.
  if (!window.isSecureContext || !navigator.bluetooth) {
    els.pumpNote.hidden = false;
    els.pumpNote.textContent = !window.isSecureContext
      ? 'Bluetooth needs the https:// address. Practice sessions still work here.'
      : 'This browser has no Bluetooth access. Use Chrome on the Android tablet. Practice sessions still work here.';
  }

  els.manualKeys.textContent = CONFIG.manualRewardKeys.join(', ') || 'none';
  placePumpBox(els.pumpSlotStart);
  refreshPump();

  // Register the service worker: this is what makes the app work offline.
  // It also installs new versions in the background (see AUTOMATIC UPDATES).
  if ('serviceWorker' in navigator) {
    watchForUpdates();
    try { startUpdateChecks(await navigator.serviceWorker.register('./sw.js')); }
    catch (e) { console.error('Service worker registration failed', e); }
  }

  // Ask Android not to delete our stored data when space runs low.
  // Installed apps are usually granted this automatically.
  if (navigator.storage && navigator.storage.persist) {
    try { await navigator.storage.persist(); } catch (e) { /* ignore */ }
  }

  await openDB();
  refreshStartStatus();
})();

// Stop long-press menus, double-tap zoom, text selection, etc.
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

// If the app goes to the background (home button, notification, screen off),
// stop the pump and pause, like Block Fit. The experimenter resumes from the
// panel. With screen pinning on, this should not happen during a session.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    if (session && state !== 'paused') haltTask('The app went to the background.');
    else stopPumpQuietly();
  } else if (session) {
    requestWakeLock();
  }
});

// Closing the app: drop the Bluetooth link. The Arduino stops on disconnect.
window.addEventListener('pagehide', () => { runner.cancel?.(); link.drop('Page closed.'); });

// =============================================================================
// SESSION START / END
// =============================================================================
els.startJuiceBtn.addEventListener('click', () => startSession('juice'));
els.startPracticeBtn.addEventListener('click', () => startSession('practice'));

// ---------- Inter-trial interval (set on the start screen) ----------
// The two boxes give the shortest and longest interval in seconds; each
// interval is drawn uniformly between them (type the same number twice for a
// fixed interval). The values are remembered on the tablet for each task.

function defaultItiMs(mode) {
  return mode === 'anywhere' ? CONFIG.anywhereCooldownMs : isTouchCueMode(mode) ? [1000, 1000] : CONFIG.itiMs;
}
// The two dot-cue tasks (the dot grows while juice flows).
// (A function declaration, so it can be used during startup above.)
function isCueMode(mode) { return mode === 'buttonCue' || isTouchCueMode(mode); }
// The dot-cue tasks where a touch can also give juice.
function isTouchCueMode(mode) { return mode === 'buttonCueTouch' || mode === 'cueDotTouch' || mode === 'releaseCue'; }

// ---------- Release window (quick-release cue task) ----------
function loadMaxHold() {
  els.maxHold.value = loadSetting(MAX_HOLD_KEY) ?? CONFIG.maxHoldMs;
  readMaxHold();
}
function saveMaxHold() {
  const r = readMaxHold();
  if (r.ok) saveSetting(MAX_HOLD_KEY, String(r.ms));
}
// Check the box. Returns { ok, ms, message }.
function readMaxHold() {
  const v = fieldNumber(els.maxHold);
  const ok = Number.isFinite(v) && v >= 50 && v <= 10000;
  const message = ok ? `Juice only if the finger is lifted within ${v} ms (${(v / 1000).toFixed(2)} s). Longer holds give nothing.`
    : 'Release window: enter a number from 50 to 10000 ms.';
  els.releaseNote.textContent = message;
  return { ok, ms: ok ? Math.round(v) : CONFIG.maxHoldMs, message };
}

// ---------- Dot opacity during the interval (touch-cue tasks) ----------
function loadItiOpacity() {
  els.itiOpacity.value = loadSetting(ITI_OPACITY_KEY) ?? CONFIG.cueItiOpacityPct;
  readItiOpacity();
}
function saveItiOpacity() {
  const r = readItiOpacity();
  if (r.ok) saveSetting(ITI_OPACITY_KEY, String(r.pct));
}
// Check the box. Returns { ok, pct, message }.
function readItiOpacity() {
  const v = fieldNumber(els.itiOpacity);
  const ok = Number.isFinite(v) && v >= 0 && v <= 100;
  const message = !ok ? 'Dot opacity: enter a number from 0 to 100.'
    : v >= 100 ? 'The dot looks the same during the interval.'
    : v <= 0 ? 'The dot disappears during the interval.'
    : `The dot is ${v}% opaque during the interval, then back to 100%.`;
  els.itiOpacityNote.textContent = message;
  return { ok, pct: ok ? Math.round(v) : CONFIG.cueItiOpacityPct, message };
}

function loadItiFields() {
  const saved = loadJSON(itiKey(els.taskMode.value));
  const ms = Array.isArray(saved) && saved.length === 2 ? saved : defaultItiMs(els.taskMode.value);
  els.itiMin.value = ms[0] / 1000;
  els.itiMax.value = ms[1] / 1000;
  readIti();
}

function saveItiFields() {
  const r = readIti();
  if (r.ok) saveSetting(itiKey(els.taskMode.value), r.ms);
}

// Check the two boxes. Returns { ok, ms: [min, max] in ms, message }.
function readIti() {
  if (els.taskMode.value === 'buttonCue') {
    els.itiNote.textContent = 'Not used in the button-cue task (juice is given by hand).';
    return { ok: true, ms: [0, 0], message: '' };
  }
  const lo = fieldNumber(els.itiMin);
  const hi = fieldNumber(els.itiMax);
  let message = '', ok = true;
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo < 0 || hi > 60) {
    ok = false; message = 'Enter two numbers from 0 to 60 seconds.';
  } else if (hi < lo) {
    ok = false; message = 'The second number must be at least the first.';
  } else if ((els.taskMode.value === 'anywhere' || isTouchCueMode(els.taskMode.value)) && lo < 1) {
    message = 'Under 1 s makes Bluetooth reward failures more likely.';
  } else {
    message = lo === hi ? `Fixed ${lo} s after each trial.` : `Random ${lo}–${hi} s after each trial.`;
  }
  if (ok && els.taskMode.value === 'dot') message += ` Plus ${CONFIG.errorPenaltyMs / 1000} s after a miss or timeout.`;
  els.itiNote.textContent = message;
  return { ok, ms: ok ? [Math.round(lo * 1000), Math.round(hi * 1000)] : null, message };
}

// ---------- Dot sizes (set on the start screen, in pixels across) ----------
// "Touch the dot" shows one size; "Button cue" shows the waiting and the big
// size. All three are remembered on the tablet and saved with each session.

function loadSizeFields() {
  const s = { dot: 2 * CONFIG.dotRadiusPx, cueSmall: 2 * CONFIG.cueSmallRadiusPx, cueBig: 2 * CONFIG.cueBigRadiusPx, cueHit: CONFIG.cueHitRadiusPx };
  Object.assign(s, loadJSON(SIZES_KEY));
  els.dotDiameter.value = s.dot;
  els.cueSmall.value = s.cueSmall;
  els.cueBig.value = s.cueBig;
  els.cueHit.value = s.cueHit;
  showSizeFields();
}

function showSizeFields() {
  els.dotSizeRow.hidden = els.taskMode.value !== 'dot';
  els.cueSizeRow.hidden = !isCueMode(els.taskMode.value);
  els.cueHitRow.hidden = els.taskMode.value !== 'cueDotTouch';
  els.releaseRow.hidden = els.taskMode.value !== 'releaseCue';
  els.itiOpacityRow.hidden = !isTouchCueMode(els.taskMode.value);
  readSizes();
}

function saveSizeFields() {
  const r = readSizes();
  if (r.ok) saveSetting(SIZES_KEY, r.sizes);
}

// ---------- Dot colors (set on the start screen) ----------
// "Touch the dot" has its own color; all the cue tasks share one. Both are
// remembered on the tablet, and the color used is saved with each session.

function colorKey(mode) { return mode === 'dot' ? 'dot' : isCueMode(mode) ? 'cue' : null; }

function loadColorFields() {
  const saved = loadJSON(COLORS_KEY) || {};
  for (const k of ['dot', 'cue']) if (HEX_COLOR.test(saved[k] || '')) dotColors[k] = saved[k];
  showColorField();
}

function showColorField() {
  const k = colorKey(els.taskMode.value);
  els.dotColorRow.hidden = !k;
  if (k) els.dotColor.value = dotColors[k].toLowerCase();
}

function setDotColor(color) {
  const k = colorKey(els.taskMode.value);
  if (!k || !HEX_COLOR.test(color)) return;
  dotColors[k] = color.toLowerCase();
  els.dotColor.value = dotColors[k];
  saveSetting(COLORS_KEY, dotColors);
}

// Color for the current task's dot (null for touch-anywhere, which has no dot).
function currentDotColor() {
  const k = colorKey(els.taskMode.value);
  return k ? dotColors[k] : null;
}

// Check the size boxes. Returns { ok, sizes: { dot, cueSmall, cueBig } (px across), message }.
function readSizes() {
  const sizes = { dot: fieldNumber(els.dotDiameter), cueSmall: fieldNumber(els.cueSmall), cueBig: fieldNumber(els.cueBig), cueHit: fieldNumber(els.cueHit) };
  const good = (v) => Number.isFinite(v) && v >= 10 && v <= 3000;
  const goodHit = (v) => Number.isFinite(v) && v >= 5 && v <= 3000;
  const shortSide = Math.min(window.innerWidth, window.innerHeight);
  const mode = els.taskMode.value;
  let ok = true, message = '';
  if (mode === 'dot') {
    if (!good(sizes.dot)) { ok = false; message = 'Dot size: enter a number from 10 to 3000 pixels.'; }
    else if (sizes.dot > shortSide) message = `Bigger than the screen's short side (${shortSide} px).`;
    else message = `Screen is ${window.innerWidth} × ${window.innerHeight} px.`;
  } else if (isCueMode(mode)) {
    if (!good(sizes.cueSmall) || !good(sizes.cueBig)) { ok = false; message = 'Dot sizes: enter numbers from 10 to 3000 pixels.'; }
    else if (sizes.cueBig <= sizes.cueSmall) { ok = false; message = 'The "while juice flows" size must be bigger than the "waiting" size.'; }
    else if (mode === 'cueDotTouch' && !goodHit(sizes.cueHit)) {
      ok = false; message = 'Hit radius: enter a number from 5 to 3000 pixels.';
    } else if (mode === 'cueDotTouch') {
      const edge = sizes.cueHit - sizes.cueSmall / 2;
      message = `Touches up to ${sizes.cueHit} px from the center count` +
        (edge >= 0 ? ` (${Math.round(edge)} px beyond the dot's edge).` : ' (inside the dot only: smaller than the dot).') +
        ` Screen is ${window.innerWidth} × ${window.innerHeight} px.`;
    } else message = `Screen is ${window.innerWidth} × ${window.innerHeight} px.`;
  }
  els.sizeNote.textContent = message;
  // Invalid boxes for the other task don't block this one: fall back to defaults.
  if (!good(sizes.dot)) sizes.dot = 2 * CONFIG.dotRadiusPx;
  if (!goodHit(sizes.cueHit)) sizes.cueHit = CONFIG.cueHitRadiusPx;
  if (!good(sizes.cueSmall) || !good(sizes.cueBig) || sizes.cueBig <= sizes.cueSmall) {
    sizes.cueSmall = 2 * CONFIG.cueSmallRadiusPx; sizes.cueBig = 2 * CONFIG.cueBigRadiusPx;
  }
  return { ok, sizes, message };
}

async function startSession(rewardMode) {
  const subject = els.subjectInput.value.trim();
  if (!subject) { els.startMsg.textContent = 'Enter a subject name first.'; return; }
  const iti = readIti();
  if (!iti.ok) { els.startMsg.textContent = 'Inter-trial interval: ' + iti.message; return; }
  saveItiFields();
  const sizeCheck = readSizes();
  if (!sizeCheck.ok) { els.startMsg.textContent = sizeCheck.message; return; }
  const holdCheck = readMaxHold();
  if (els.taskMode.value === 'releaseCue' && !holdCheck.ok) { els.startMsg.textContent = holdCheck.message; return; }
  saveMaxHold();
  const opacityCheck = readItiOpacity();
  if (isTouchCueMode(els.taskMode.value) && !opacityCheck.ok) { els.startMsg.textContent = opacityCheck.message; return; }
  saveItiOpacity();
  saveSizeFields();
  if (rewardMode === 'juice') {
    const problem = juiceProblem();
    if (problem) { els.startMsg.textContent = problem; return; }
  }
  saveSetting('lastSubject', subject);

  // These three must run right inside the tap (browsers require a user
  // gesture for fullscreen and for sound), so they come before any "await".
  enterFullscreen();
  unlockAudio();
  requestWakeLock();
  armBackTrap();

  // The session "anchor": both clocks read back to back at the start.
  const wall = Date.now();
  const perf = performance.now();

  session = {
    sessionId: `${subject}_${compactIso(wall)}`,
    subject,
    appVersion: CONFIG.appVersion,
    taskMode: els.taskMode.value,       // 'anywhere' or 'dot'
    itiMs: iti.ms,                      // inter-trial interval used [min, max] ms
    dotDiameterPx: sizeCheck.sizes.dot,          // dot task
    cueSmallDiameterPx: sizeCheck.sizes.cueSmall, // button-cue task, waiting
    dotColor: currentDotColor(),        // dot color used (null: touch-anywhere)
    cueBigDiameterPx: sizeCheck.sizes.cueBig,     // button-cue task, juice flowing
    cueHitRadiusPx: sizeCheck.sizes.cueHit,       // touch-the-cue-dot task
    maxHoldMs: holdCheck.ms,                      // quick-release cue task: release window
    cueItiOpacityPct: opacityCheck.pct,           // touch-cue tasks: dot opacity during the interval
    rewardMode,                         // 'juice' or 'practice'
    pumpName: rewardMode === 'juice' ? (link.device?.name || 'pump') : null,
    buttonDoseMs,                       // dose saved for the Arduino's physical button
    pumpSpeedPct: speedSupported ? deviceSpeedPct : 100, // at start (per-trial value too)
    pumpMlPerMinute: PUMP_ML_PER_MINUTE,
    startWallMs: wall,
    startPerfMs: perf,
    startIso: new Date(wall).toISOString(),
    // performance.timeOrigin = the wall-clock time (ms) at which perf time 0
    // was. A second, independent anchor between the two clocks.
    perfTimeOrigin: performance.timeOrigin,
    timezoneOffsetMin: new Date(wall).getTimezoneOffset(),
    endWallMs: null,
    endPerfMs: null,
    endIso: null,
    nTrials: 0,
    counts: null,
    screenW: window.innerWidth,
    screenH: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio,
    userAgent: navigator.userAgent,
    config: { ...CONFIG },   // a snapshot of every setting used
    exported: 0,
  };
  trialNum = 0;
  counts = newCounts();
  itiTouchCount = 0;

  await saveSession();
  logEvent('sessionStart', `${session.taskMode}, ${rewardMode}`);

  els.startMsg.textContent = '';
  els.haltMsg.hidden = true;
  els.startScreen.hidden = true;
  els.arena.hidden = false;
  els.cornerTL.hidden = false;
  els.cornerTR.hidden = false;

  if (isCueMode(session.taskMode)) startCueWaiting();
  else scheduleNextTrial(0);
}

async function endSession() {
  if (!session) return;
  pauseTask();
  session.endWallMs = Date.now();
  session.endPerfMs = performance.now();
  session.endIso = new Date(session.endWallMs).toISOString();
  logEvent('sessionEnd');
  await saveSession();
  session = null;

  disarmBackTrap();
  releaseWakeLock();
  exitFullscreen();
  closeAdmin();
  els.arena.hidden = true;
  els.cornerTL.hidden = true;
  els.cornerTR.hidden = true;
  els.startScreen.hidden = false;
  els.startMsg.textContent = 'Session ended and saved.';
  refreshStartStatus();
  applyUpdateIfIdle();
}

// Write the session record. Setting exported = 0 means "this record has
// changed since the last export", so it will be included again next time.
async function saveSession() {
  if (!session) return;
  session.nTrials = trialNum;
  session.counts = { ...counts };
  session.exported = 0;
  try { await dbPut('sessions', session); }
  catch (e) { counts.saveErrors++; console.error('Session save failed', e); }
}

// =============================================================================
// TRIAL LOOP
// =============================================================================

// Blank screen for a random interval, then show the dot.
function scheduleNextTrial(extraDelayMs) {
  clearTimeout(itiTimer);
  state = 'iti';
  setArenaColor(betweenTrialsColor());
  const [lo, hi] = session.itiMs; // set on the start screen
  const delay = lo + Math.random() * (hi - lo) + (extraDelayMs || 0);
  itiTimer = setTimeout(showDot, delay);
}

function pickDotPosition() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (CONFIG.dotPosition === 'center') return { x: w / 2, y: h / 2 };
  // Keep the whole dot on screen and clear of the hidden 100 px corner zones.
  const m = Math.max(CONFIG.edgeMarginPx, session.dotDiameterPx / 2 + 120);
  // If the screen is too small for the margin, fall back to the center.
  const x = w > 2 * m ? m + Math.random() * (w - 2 * m) : w / 2;
  const y = h > 2 * m ? m + Math.random() * (h - 2 * m) : h / 2;
  return { x, y };
}

function setArenaColor(color) { els.arena.style.background = color; }

// Screen color during juice delivery and the inter-trial interval/cooldown.
function betweenTrialsColor() {
  return session && session.taskMode === 'anywhere' && CONFIG.anywhereStayGreen
    ? CONFIG.anywhereColor : CONFIG.backgroundColor;
}

// Starts a trial: shows the dot (dot task) or turns the screen green
// (touch-anywhere task).
function showDot() {
  itiTimer = null;
  const anywhere = session.taskMode === 'anywhere';
  const { x, y } = anywhere ? { x: null, y: null } : pickDotPosition();
  const r = anywhere ? null : session.dotDiameterPx / 2;
  trialNum++;

  // Per-trial clock pair, read back to back (see notes at top of file).
  const wall = Date.now();
  const perf = performance.now();

  current = {
    sessionId: session.sessionId,
    subject: session.subject,
    trialNum,
    taskMode: session.taskMode,        // 'anywhere' or 'dot'
    trialStartIso: new Date(wall).toISOString(),
    trialStartWallMs: wall,
    trialStartPerfMs: perf,
    wallMinusPerfMs: wall - perf,
    dotX: x,
    dotY: y,
    dotRadiusPx: r,
    hitRadiusPx: anywhere ? null : r + CONFIG.hitTolerancePx,
    screenW: window.innerWidth,
    screenH: window.innerHeight,
    itiTouchesBefore: itiTouchCount,   // touches since the previous trial ended
    dotOnsetPerfMs: null,              // dot or green-screen onset
    outcome: null,                     // 'hit' | 'miss' | 'timeout' | 'aborted'
    touchX: null,
    touchY: null,
    touchDistPx: null,
    touchPerfMs: null,
    rtMs: null,                        // reaction time = touch - dot onset
    pointerType: null,                 // 'touch', 'pen' or 'mouse'
    rewardMode: session.rewardMode,    // 'juice' or 'practice'
    rewardPerfMs: null,                // when the reward was triggered (hits)
    rewardRequestedMl: null,           // mL entered at the moment of the hit
    rewardDurationMs: null,            // pump run time sent to the Arduino
    rewardEstimatedMl: null,           // run time x 90 mL/min (an estimate)
    rewardStatus: null,                // 'delivered', 'practice', or 'failed: ...'
    rewardDonePerfMs: null,            // when the Arduino confirmed the stop
    pumpSpeedPct: null,                // pump speed (%) used for this reward
    rewardWaitMs: null,                // time spent waiting for a running button /
                                       // manual dose to finish before this reward
    trialEndWallMs: null,
    trialEndPerfMs: null,
    exported: 0,
  };
  itiTouchCount = 0;

  // Draw the target: the whole screen green, or the dot.
  if (anywhere) {
    setArenaColor(CONFIG.anywhereColor);
  } else {
    drawDot(x, y, r);
  }

  // requestAnimationFrame runs just before the browser paints the next frame;
  // its timestamp (perf clock) is our best estimate of target onset. It
  // physically lights up on the display within about one frame after this.
  const thisTrial = current;
  requestAnimationFrame((t) => { if (current === thisTrial) thisTrial.dotOnsetPerfMs = t; });

  state = 'dotOn';
  // The dot task times out; the touch-anywhere task waits indefinitely.
  if (!anywhere) responseTimer = setTimeout(() => endTrial('timeout', null), CONFIG.responseWindowMs);
}

function drawDot(x, y, r) {
  els.dot.style.transition = 'none'; // (the button-cue task animates the dot)
  els.dot.style.transform = 'none';
  els.dot.style.background = session?.dotColor || CONFIG.dotColor;
  els.dot.style.width = els.dot.style.height = `${2 * r}px`;
  els.dot.style.left = `${x - r}px`;
  els.dot.style.top = `${y - r}px`;
  els.dot.hidden = false;
}

// Quick-release cue task: the finger being timed (null if none).
let heldTouch = null;

// Quick-release cue task: when the timed finger lifts, reward it if the hold
// was short enough; otherwise save a 'holdTooLong' trial. A cancelled touch
// (e.g. the system took over the gesture) counts as too long.
function onTouchRelease(e) {
  if (!heldTouch || e.pointerId !== heldTouch.pointerId) return;
  const h = heldTouch;
  heldTouch = null;
  if (!session || session.taskMode !== 'releaseCue' || state !== 'cue') return;
  if (cueTrial) { cueTrial.touchesDuringCue++; return; } // a hand reward started meanwhile: don't judge it
  const holdMs = e.timeStamp - h.timeStamp;
  if (e.type === 'pointerup' && holdMs <= session.maxHoldMs) {
    touchReward(h, null, { holdMs, releasePerfMs: e.timeStamp });
  } else {
    saveHoldTooLong(h, e, holdMs);
  }
}
els.arena.addEventListener('pointerup', onTouchRelease);
els.arena.addEventListener('pointercancel', onTouchRelease);

function saveHoldTooLong(h, e, holdMs) {
  counts.holdTooLong++;
  counts.miss++;
  trialNum++;
  const wall = Date.now(), perf = performance.now();
  saveTrial({
    sessionId: session.sessionId, subject: session.subject, trialNum,
    taskMode: session.taskMode, outcome: 'holdTooLong', rewardMode: session.rewardMode,
    rewardSource: 'touch', rewardStatus: 'none (held too long)',
    trialStartIso: new Date(wall).toISOString(), trialStartWallMs: wall, trialStartPerfMs: perf,
    wallMinusPerfMs: wall - perf,
    touchX: h.clientX, touchY: h.clientY, touchPerfMs: h.timeStamp, pointerType: h.pointerType,
    releasePerfMs: e.timeStamp, releaseType: e.type === 'pointercancel' ? 'cancelled' : 'lifted',
    holdMs, maxHoldMs: session.maxHoldMs,
    itiTouchesBefore: itiTouchCount,
    screenW: window.innerWidth, screenH: window.innerHeight,
    exported: 0,
  });
  itiTouchCount = 0;
}

// Every touch on the task area comes here.
els.arena.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (state === 'cue') {               // dot-cue tasks
    if (cueTrial) cueTrial.touchesDuringCue++;       // dot already big: just count it
    else if (session.taskMode === 'cueDotTouch' && performance.now() >= touchLockedUntil) {
      // Only a touch within the hit radius of the dot's center counts.
      const d = Math.hypot(e.clientX - window.innerWidth / 2, e.clientY - window.innerHeight / 2);
      if (d <= session.cueHitRadiusPx) touchReward(e, d);
      else { cueMissCount++; counts.miss++; }
    }
    else if (session.taskMode === 'releaseCue' && performance.now() >= touchLockedUntil && !heldTouch) {
      // Start timing the hold; the outcome is decided on release (below).
      heldTouch = { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY, timeStamp: e.timeStamp, pointerType: e.pointerType };
    }
    else if (session.taskMode === 'buttonCueTouch' && performance.now() >= touchLockedUntil) touchReward(e);
    else itiTouchCount++;                             // button-cue task, during the interval, or a 2nd finger
    return;
  }
  if (state === 'dotOn' && current) {
    if (current.taskMode === 'anywhere') { endTrial('hit', e, null); return; }
    const d = Math.hypot(e.clientX - current.dotX, e.clientY - current.dotY);
    endTrial(d <= current.hitRadiusPx ? 'hit' : 'miss', e, d);
  } else if (state === 'iti' || state === 'reward') {
    itiTouchCount++;
    const restart = session && session.taskMode === 'anywhere'
      ? CONFIG.anywhereTouchRestartsCooldown : CONFIG.itiTouchRestartsDelay;
    if (state === 'iti' && restart) scheduleNextTrial(0);
  }
});

// Finish the trial on screen. `e` is the touch event (null for timeout/abort).
function endTrial(outcome, e, dist) {
  if (state !== 'dotOn' || !current) return;
  clearTimeout(responseTimer);
  responseTimer = null;
  els.dot.hidden = true;
  setArenaColor(betweenTrialsColor()); // black during juice, unless staying green

  const t = current;
  current = null;
  t.outcome = outcome;

  if (e) {
    t.touchX = e.clientX;
    t.touchY = e.clientY;
    t.touchDistPx = dist;
    t.touchPerfMs = e.timeStamp;   // when the touch happened (perf clock)
    t.pointerType = e.pointerType;
    if (t.dotOnsetPerfMs !== null) t.rtMs = e.timeStamp - t.dotOnsetPerfMs;
  }
  t.trialEndWallMs = Date.now();
  t.trialEndPerfMs = performance.now();
  counts[outcome]++;

  if (outcome === 'hit') {
    t.rewardPerfMs = performance.now();
    playTone(CONFIG.rewardToneHz, CONFIG.rewardToneMs, CONFIG.rewardToneVolume);
    if (session.rewardMode === 'juice') {
      deliverJuice(t); // saves the trial, waits for the pump, then continues
      return;
    }
    t.rewardStatus = 'practice';
  }

  saveTrial(t);   // runs in the background; the next ITI starts right away
  if (outcome === 'aborted') return; // pausing: don't start another trial
  scheduleNextTrial(outcome === 'hit' ? 0 : CONFIG.errorPenaltyMs);
}

// Save a trial. The first save gives the trial its database key (trialKey);
// saving it again later (with the reward result) overwrites the same record.
async function saveTrial(t) {
  try {
    t.trialKey = await dbPut('trials', t);
  } catch (err) {
    counts.saveErrors++;
    console.error('Trial save failed', err, t);
  }
}

// =============================================================================
// REWARD
// =============================================================================

// Is the pump connected, idle and ready for a command?
function pumpReady() {
  return !!link.device?.gatt.connected && link.phase === 'idle' && !link.pending && !runner.busy;
}

// Returns a message describing why juice can't be given, or '' if all is well.
function juiceProblem() {
  if (!pumpReady()) return link.phase === 'running' || runner.busy
    ? 'Wait for the pump to stop.' : 'Connect the pump first.';
  if (desiredSpeedPct() === null) return 'Pump speed: enter a whole number from 10 to 100.';
  try { pulsePlan(Number(els.rewardMl.value), previewSpeedPct()); } catch (e) { return e.message; }
  return '';
}

// ---------- Pump speed ----------
// The speed typed in the box (10–100), or null if invalid.
function desiredSpeedPct() {
  const v = fieldNumber(els.pumpSpeed);
  return Number.isInteger(v) && v >= 10 && v <= 100 ? v : null;
}
// The speed rewards will actually run at: what the Arduino reports, or full
// speed if it has older firmware without speed control.
function rewardSpeedPct() { return speedSupported ? (deviceSpeedPct || 100) : 100; }
// For previews: the typed speed, unless the Arduino can't do speed control.
function previewSpeedPct() { return speedSupported === false ? 100 : (desiredSpeedPct() || 100); }

// mL -> pump run time at a given speed. rewardPlan() (shared with Block Fit)
// checks the mL limits and gives the full-speed time; at lower speed the
// pump runs proportionally longer so about the same mL comes out, gently.
function pulsePlan(ml, speedPct) {
  const plan = rewardPlan(ml);
  const durationMs = Math.round(plan.durationMs * 100 / speedPct);
  if (durationMs > 60000) throw new Error(`At ${speedPct}% speed, ${ml} mL needs over 60 s. Lower the mL or raise the speed.`);
  return { requestedMl: plan.requestedMl, durationMs, seconds: durationMs / 1000, speedPct,
    estimatedMl: (durationMs / 1000) * PUMP_ML_PER_SECOND * speedPct / 100 };
}

// Send a speed to the Arduino (by default the typed one) and read back what it
// accepted. Older firmware has no speed characteristic: then nothing is sent.
async function applySpeed(want = desiredSpeedPct()) {
  if (!link.device?.gatt.connected || ['offline', 'connecting'].includes(link.phase)) return;
  if (want === null) return;
  try {
    const value = await link.enqueue(async () => {
      const service = await link.device.gatt.getPrimaryService(PUMP_SERVICE_UUID);
      const characteristic = await service.getCharacteristic(PUMP_SPEED_UUID); // throws on older firmware
      await link.command.writeValueWithResponse(Uint8Array.of(6, want));
      return characteristic.readValue();
    });
    const before = deviceSpeedPct;
    speedSupported = true;
    deviceSpeedPct = value.getUint8(0);
    if (deviceSpeedPct !== before) logEvent('pumpSpeedSet', `${deviceSpeedPct}%` + (deviceSpeedPct !== want ? ` (asked for ${want}%)` : ''));
  } catch (e) {
    if (e.name === 'NotFoundError') { speedSupported = false; deviceSpeedPct = null; }
    else logEvent('pumpSpeedFailed', e.message || String(e));
  }
  refreshPump();
}
// Before each reward: make sure the Arduino is at the typed speed (it resets
// to 100% on every reconnect). Does nothing if it already is.
async function ensureSpeed() {
  if (fillPulse) await fillPulse; // a fill/empty run restores the typed speed when it ends
  if (speedSupported !== false && desiredSpeedPct() !== null && deviceSpeedPct !== desiredSpeedPct()) await applySpeed();
}

// Give juice for one hit, then start the next trial only once the pump has
// confirmed it stopped. The mL value is read at the moment of the hit, so
// editing it later affects the next hit, never the one being delivered.
async function deliverJuice(t) {
  state = 'reward';
  const token = runToken;
  const ml = fieldNumber(els.rewardMl);
  t.rewardRequestedMl = Number.isFinite(ml) ? ml : null;

  let plan;
  try {
    await ensureSpeed();
    if (token !== runToken) { // paused while setting the speed: record it, give nothing
      t.rewardStatus = 'failed: task paused before the reward started';
      saveTrial(t);
      return;
    }
    // throws if the amount is empty, outside 0.15–90 mL, or too long at this speed
    plan = pulsePlan(ml, rewardSpeedPct());
  } catch (err) {
    t.rewardStatus = 'failed: ' + err.message;
    counts.rewardFailures++;
    saveTrial(t);
    haltTask('No juice sent: ' + err.message);
    return;
  }
  t.rewardDurationMs = plan.durationMs;
  t.rewardEstimatedMl = plan.estimatedMl;
  t.pumpSpeedPct = plan.speedPct;

  const firstSave = saveTrial(t); // save now, in case the battery dies mid-reward
  try {
    // If a manual reward or a physical-button dose is running, let it finish
    // first: the pump runs one reward at a time.
    const waitStart = performance.now();
    await waitForPumpFree();
    t.rewardWaitMs = performance.now() - waitStart;
    if (token !== runToken) throw new Error('Task paused before the reward started.');
    await runner.pulse(plan.seconds);
    t.rewardStatus = 'delivered';
    t.rewardDonePerfMs = performance.now();
    counts.rewardsDelivered++;
  } catch (err) {
    t.rewardStatus = 'failed: ' + err.message;
    counts.rewardFailures++;
  }
  await firstSave;
  await saveTrial(t); // update the same record with the reward result

  if (token !== runToken) return; // the task was paused during the reward
  if (t.rewardStatus === 'delivered') {
    scheduleNextTrial(0);
  } else if (CONFIG.autoRecover && link.phase !== 'offline') {
    // Unattended: log it, make sure the pump is stopped, and carry on after
    // the usual interval. (If the pump disconnected instead, the disconnect
    // handler has already paused the task and started reconnecting.)
    logEvent('rewardFailedContinuing', t.rewardStatus);
    stopPumpQuietly();
    scheduleNextTrial(session.taskMode === 'anywhere' ? 0 : CONFIG.errorPenaltyMs);
  } else {
    haltTask('Reward failed: ' + t.rewardStatus.slice(8));
  }
}

// Resolves once no other dose is running (manual reward from the panel or keys,
// or the Arduino's physical button). Rejects if the pump disconnects, or if it
// stays busy longer than the longest possible dose (60 s) plus a margin.
async function waitForPumpFree() {
  if (fillPulse) await fillPulse;
  if (manualPulse) await manualPulse;
  if (pumpReady()) return;
  await new Promise((resolve, reject) => {
    const done = (fn, arg) => { link.removeEventListener('change', check); clearTimeout(timer); fn(arg); };
    const check = () => {
      if (link.phase === 'offline') done(reject, new Error(link.message || 'Pump disconnected.'));
      else if (pumpReady()) done(resolve);
    };
    const timer = setTimeout(() => done(reject, new Error('The pump stayed busy too long.')), 65000);
    link.addEventListener('change', check);
    check();
  });
}

// Read the dose saved for the Arduino's physical button, right after connecting.
// Older firmware has no button: that's fine, the task works the same without it.
async function readButtonDose() {
  try {
    const value = await link.enqueue(async () => {
      const service = await link.device.gatt.getPrimaryService(PUMP_SERVICE_UUID);
      const characteristic = await service.getCharacteristic(BUTTON_SETTINGS_UUID);
      return characteristic.readValue();
    });
    if (!value || value.byteLength !== 5 || value.getUint8(0) !== 1) throw new Error('unsupported');
    buttonDoseMs = value.getUint32(1, true);
    logEvent('buttonDoseRead', `${buttonDoseMs} ms (${(buttonDoseMs * PUMP_ML_PER_MINUTE / 60000).toFixed(3)} mL)`);
  } catch (e) {
    buttonDoseMs = null; // older firmware, or the read failed; the button may still work
  }
  refreshPump();
}

// Stop the pump if it is connected; never throws.
function stopPumpQuietly() {
  if (link.device?.gatt.connected) runner.stop().catch(() => {});
}

function unlockAudio() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch (e) { console.warn('Audio unavailable', e); }
}

// A short beep made by the browser's built-in synthesizer (no sound file).
function playTone(freqHz, durMs, volume) {
  if (!audioCtx) return;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  const t0 = audioCtx.currentTime;
  const t1 = t0 + durMs / 1000;
  osc.frequency.value = freqHz;
  gain.gain.setValueAtTime(volume, t0);
  gain.gain.exponentialRampToValueAtTime(0.001, t1); // fade out to avoid a click
  osc.connect(gain).connect(audioCtx.destination);
  osc.start(t0);
  osc.stop(t1);
}

// =============================================================================
// PUMP CONTROLS (shared by the start screen and the panel)
// =============================================================================

// There is one set of pump controls; move it into whichever screen is showing.
function placePumpBox(slot) { slot.appendChild(els.pumpBox); refreshPump(); }

// requestDevice (the Bluetooth chooser) must run directly inside the tap.
els.connectBtn.addEventListener('click', () => { link.connect(); });
els.disconnectBtn.addEventListener('click', async () => {
  if (session && session.rewardMode === 'juice') pauseTask();
  await link.disconnect();
});
els.stopPumpBtn.addEventListener('click', () => { runner.stop().catch(() => {}); });

els.rewardMl.addEventListener('input', () => {
  saveSetting(REWARD_ML_KEY, els.rewardMl.value);
  refreshPump();
});

els.pumpSpeed.addEventListener('input', refreshPump);
els.pumpSpeed.addEventListener('change', () => {
  if (desiredSpeedPct() !== null) {
    saveSetting(PUMP_SPEED_KEY, els.pumpSpeed.value);
    applySpeed(); // takes effect from the next reward
  }
  refreshPump();
});

// Hand reward: one pulse of the current amount (also handy for priming the line).
els.giveRewardBtn.addEventListener('click', () => giveManualReward('panel button'));

// ---------- Fill / empty pump (touch-or-button cue task) ----------
// One run of CONFIG.fillPumpMl at CONFIG.fillPumpSpeedPct, to fill the line or
// run it out. Then the Arduino goes back to the speed typed in the box, so
// rewards keep using the task's own mL per hit and pump speed. Stop pump ends
// it early. Not a reward: logged as a 'pumpFill' event only.
function fillSpeedPct() {
  const v = CONFIG.fillPumpSpeedPct;
  return Number.isInteger(v) && v >= 10 && v <= 100 ? v : null;
}
function fillPlanPreview() {
  const pct = fillSpeedPct();
  if (pct === null) throw new Error('fillPumpSpeedPct in config.js must be a whole number from 10 to 100.');
  return pulsePlan(CONFIG.fillPumpMl, speedSupported === false ? 100 : pct);
}

els.fillPumpBtn.addEventListener('click', async () => {
  const note = (msg) => { els.pumpNote.hidden = false; els.pumpNote.textContent = msg; };
  if (fillPulse || manualPulse || !pumpReady()) { note('Fill/empty skipped: the pump is busy or not connected.'); return; }
  let plan;
  let status = 'delivered';
  let finish;
  fillPulse = new Promise((resolve) => { finish = resolve; }); // blocks other rewards meanwhile
  refreshPump();
  try {
    const want = fillSpeedPct();
    fillPlanPreview(); // checks the config values before touching the speed
    await applySpeed(want);
    // Older firmware runs at full speed whatever we ask.
    plan = pulsePlan(CONFIG.fillPumpMl, speedSupported ? deviceSpeedPct : 100);
    logEvent('pumpFillStart', `${plan.requestedMl} mL, ${plan.durationMs} ms at ${plan.speedPct}% speed`);
    note(`Filling/emptying: ${plan.requestedMl} mL (${plan.seconds.toFixed(1)} s at ${plan.speedPct}%). Stop pump ends it early.`);
    await runner.pulse(plan.seconds);
  } catch (e) {
    status = /^Pulse stopped/.test(e.message) ? 'stopped early (Stop pump)' : 'failed: ' + e.message;
  }
  // Back to the task's own speed (the box), whatever happened.
  try { if (speedSupported && deviceSpeedPct !== desiredSpeedPct()) await applySpeed(); } catch (e) { /* logged by applySpeed */ }
  fillPulse = null;
  finish();
  logEvent('pumpFill', plan
    ? `${plan.requestedMl} mL, ${plan.durationMs} ms at ${plan.speedPct}% speed, ${status}`
    : status);
  note(status === 'delivered'
    ? `Fill/empty done (${plan.requestedMl} mL). Pump back to ${speedSupported ? deviceSpeedPct + '%' : 'full speed'} for rewards.`
    : 'Fill/empty ' + status);
  refreshPump();
});

// Manual juice from hardware keys (volume buttons, or a Bluetooth remote).
document.addEventListener('keydown', (e) => {
  els.lastKey.textContent = `${e.key || '?'} (code ${e.keyCode})`;
  const isRewardKey = CONFIG.manualRewardKeys.includes(e.key) || CONFIG.manualRewardKeyCodes.includes(e.keyCode);
  if (!isRewardKey) return;
  e.preventDefault(); // stop the tablet changing its volume, where the browser allows
  if (e.repeat) return; // holding the button down gives one reward, not many
  giveManualReward('key ' + e.key);
});

// One manual reward of the current mL per hit. Skipped (and logged) if the
// pump isn't ready or a reward is already running: rewards never queue up.
// Touch-or-button cue task: a touch gives juice (mL per hit) and grows the dot.
async function touchReward(e, dist, hold) {
  const touch = { touchX: e.clientX, touchY: e.clientY, touchPerfMs: e.timeStamp, pointerType: e.pointerType,
    touchDistPx: dist ?? null, holdMs: hold?.holdMs ?? null, releasePerfMs: hold?.releasePerfMs ?? null };
  touchLockedUntil = Infinity; // no second touch reward until this one has finished
  counts.hit++;
  if (session.rewardMode !== 'juice') { // practice: grow the dot, no juice
    cueJuiceStarted('touch', null, null, touch);
    cueJuiceEnded('practice');
    return;
  }
  await giveManualReward('touch', touch);
  if (!cueTrial && touchLockedUntil === Infinity) touchLockedUntil = 0; // (reward was skipped)
}

async function giveManualReward(source, touch) {
  const note = (msg) => { els.pumpNote.hidden = false; els.pumpNote.textContent = msg; };
  if (manualPulse || fillPulse || state === 'reward' || !pumpReady()) {
    const why = !link.device?.gatt.connected ? 'pump not connected' : 'a reward is already running';
    logEvent('manualRewardSkipped', `${source}: ${why}`);
    note(`Manual reward skipped (${why}).`);
    return;
  }
  let plan;
  try { await ensureSpeed(); plan = pulsePlan(Number(els.rewardMl.value), rewardSpeedPct()); }
  catch (e) { logEvent('manualRewardSkipped', `${source}: ${e.message}`); note(e.message); return; }

  let status = 'delivered';
  manualPulse = runner.pulse(plan.seconds).catch((e) => { status = 'failed: ' + e.message; });
  cueJuiceStarted(source, plan.durationMs, plan.speedPct, touch); // dot-cue tasks: grow the dot
  refreshPump();
  await manualPulse;
  manualPulse = null;
  cueJuiceEnded(status);
  if (status === 'delivered') { if (source === 'touch') counts.rewardsDelivered++; else counts.manualRewards++; }
  logEvent('manualReward', `${source}: ${plan.requestedMl} mL, ${plan.durationMs} ms at ${plan.speedPct}% speed, ${status}`);
  note(status === 'delivered' ? `Manual reward delivered (${source}).` : 'Manual reward ' + status);
  refreshPump();
}

// Called whenever the pump's state changes.
link.addEventListener('change', () => {
  const phase = link.phase;
  if (phase === 'idle' && ['offline', 'connecting', 'checking'].includes(lastPumpPhase)) {
    logEvent('pumpConnected', link.device?.name || '');
    rememberedDevice = link.device;
    readButtonDose();
    applySpeed(); // the Arduino resets to 100% on every connect
    if (autoRecovering) finishAutoRecovery();
  }
  // The pump started without the tablet asking: the Arduino's physical button.
  if (phase === 'running' && lastPumpPhase !== 'running' && !runner.busy && link.pending !== 'run') {
    physicalStartPerf = performance.now();
    logEvent('physicalButtonStart', buttonDoseMs ? `saved dose ${buttonDoseMs} ms` : '');
    cueJuiceStarted('physical button', buttonDoseMs || null); // button-cue task: grow the dot
  }
  if (phase !== 'running' && physicalStartPerf !== null) {
    const ms = performance.now() - physicalStartPerf;
    physicalStartPerf = null;
    counts.physicalRewards++;
    const pct = rewardSpeedPct();
    logEvent('physicalButtonReward', `ran ~${Math.round(ms)} ms at ${pct}% speed, ~${(ms * PUMP_ML_PER_MINUTE / 60000 * pct / 100).toFixed(2)} mL estimated` +
      (phase === 'offline' ? ' (pump disconnected during it)' : ''));
    cueJuiceEnded(phase === 'offline' ? 'pump disconnected during it' : 'delivered', ms);
  }
  if (phase === 'offline') { buttonDoseMs = null; speedSupported = null; deviceSpeedPct = null; }
  // A failed automatic reconnection attempt isn't a new disconnect: the next
  // attempt follows in a few seconds, so don't log each one.
  if (phase === 'offline' && lastPumpPhase !== 'offline' && !(autoRecovering && lastPumpPhase === 'connecting')) {
    logEvent('pumpDisconnected', link.message || '');
    // A juice session cannot continue without the pump.
    if (session && session.rewardMode === 'juice' && state !== 'paused') {
      haltTask('Pump disconnected' + (link.message ? ': ' + link.message : '.'), true);
    }
  }
  lastPumpPhase = phase;
  refreshPump();
  if (phase === 'offline') applyUpdateIfIdle();
});

function refreshPump() {
  const connected = !!link.device?.gatt.connected && !['offline', 'connecting'].includes(link.phase);
  els.buttonDose.textContent = !connected ? ''
    : buttonDoseMs === null ? '· Physical button: not detected (older firmware?)'
    : buttonDoseMs === 0 ? '· Physical button: off (set a dose at /pump/#settings)'
    : `· Physical button: ${(buttonDoseMs * PUMP_ML_PER_MINUTE / 60000).toFixed(2)} mL (${buttonDoseMs} ms), saved on Arduino`;
  els.pumpLabel.textContent =
    link.phase === 'connecting' ? 'Connecting…'
    : link.phase === 'running' ? `${link.device?.name || 'Pump'}: running`
    : connected ? `${link.device?.name || 'Pump'} connected`
    : (link.message || 'Not connected');
  els.connectBtn.hidden = connected;
  els.connectBtn.disabled = !navigator.bluetooth || !window.isSecureContext || link.phase === 'connecting';
  els.disconnectBtn.hidden = !connected;

  let planOK = false;
  try {
    const plan = pulsePlan(Number(els.rewardMl.value), previewSpeedPct());
    planOK = els.rewardMl.value !== '' && desiredSpeedPct() !== null;
    els.dosePreview.textContent = `= ${plan.seconds.toFixed(2)} s pump run at ${plan.speedPct === 100 ? 'full speed' : plan.speedPct + '% speed'}` +
      ` (estimate; ${PUMP_ML_PER_MINUTE} mL/min at full speed)`;
  } catch (e) {
    els.dosePreview.textContent = e.message;
  }
  els.speedNote.textContent = desiredSpeedPct() === null ? 'Enter a whole number from 10 to 100.'
    : !connected || speedSupported === null ? (desiredSpeedPct() < 100 ? 'Lower = gentler, longer stream. Sent when the pump connects.' : '')
    : speedSupported === false ? 'Speed control not available on this Arduino: upload the v4 firmware. Running at full speed.'
    : deviceSpeedPct === desiredSpeedPct() ? `Arduino set to ${deviceSpeedPct}%.`
    : `Arduino at ${deviceSpeedPct}%; sending ${desiredSpeedPct()}%…`;
  // Manual reward only while no trial is running (the task is paused, or no session).
  const taskIdle = !session || state === 'paused' || state === 'cue';
  els.giveRewardBtn.disabled = !pumpReady() || !planOK || !taskIdle;
  els.stopPumpBtn.disabled = !connected;
  els.startJuiceBtn.disabled = !pumpReady() || !planOK || !!fillPulse;

  // Fill/empty button: touch-or-button cue task only, while no trial is running.
  els.fillRow.hidden = !isTouchCueMode(els.taskMode.value);
  let fillOK = false;
  try {
    const f = fillPlanPreview();
    fillOK = true;
    els.fillNote.textContent = fillPulse ? 'running…'
      : `${f.requestedMl} mL at ${f.speedPct}% speed (${f.seconds.toFixed(1)} s). Rewards keep mL per hit and the speed above.`;
  } catch (e) { els.fillNote.textContent = e.message; }
  els.fillPumpBtn.disabled = !pumpReady() || !fillOK || !!fillPulse || !!manualPulse || (session && state !== 'paused');
}

// =============================================================================
// SCREEN: FULLSCREEN AND WAKE LOCK
// =============================================================================
function enterFullscreen() {
  const el = document.documentElement;
  if (!document.fullscreenElement && el.requestFullscreen) {
    el.requestFullscreen({ navigationUI: 'hide' }).catch(() => { /* already fullscreen as installed app */ });
  }
}
function exitFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

// =============================================================================
// BACK BUTTON TRAP: during a session, Android's Back button does nothing
// -----------------------------------------------------------------------------
// A web page can't switch Back off, but it can absorb it: the task keeps one
// extra history entry, so Back uses that up instead of leaving the page, and
// the task adds it back right away. Chrome ignores history entries added
// without a touch, so the entry is also re-added on every touch, and
// fullscreen (which the first Back press exits) is restored on the next touch.
// Each Back press is logged as a 'backPressed' event. Use screen pinning too:
// two Back presses with no touch in between can still get through.
// =============================================================================
function armBackTrap() {
  // Called at session start (before the session record exists) and on touches.
  if (!(history.state && history.state.backTrap)) history.pushState({ backTrap: true }, '');
}
function disarmBackTrap() {
  // Drop our extra entry so Back works normally on the start screen.
  if (history.state && history.state.backTrap) history.back();
}
window.addEventListener('popstate', () => {
  if (!session) return;
  history.pushState({ backTrap: true }, '');
  logEvent('backPressed');
});
document.addEventListener('fullscreenchange', () => {
  if (session && !document.fullscreenElement) logEvent('fullscreenExited');
});
// Capture phase, so this runs before the task's own touch handling.
document.addEventListener('pointerdown', () => {
  if (!session) return;
  armBackTrap();
  if (!document.fullscreenElement) enterFullscreen();
}, true);
async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
  } catch (e) { console.warn('Wake lock failed', e); }
}
function releaseWakeLock() {
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
}

// =============================================================================
// PAUSE / HALT / RESUME
// =============================================================================

// =============================================================================
// BUTTON-CUE TASK
// =============================================================================
// The dot is drawn at its big size and scaled down with a CSS transform, so
// growing and shrinking is a smooth animation.
let cueTrial = null;      // the reward currently shown by the big dot, or null
let touchLockedUntil = 0; // touch-cue tasks: touches don't pay before this (perf time)
let cueMissCount = 0;     // touch-the-cue-dot task: touches outside the hit radius since the last reward
let cueShrinkTimer = null;
let cueItiTimer = null;   // touch-cue tasks: ends the faded dot of the inter-trial interval

// Touch-cue tasks: fade the dot (session.cueItiOpacityPct) while touches
// don't pay, and bring it back to full when they pay again. ms <= 0 = no interval.
function showCueIti(ms) {
  endCueIti();
  const pct = session?.cueItiOpacityPct ?? 100;
  if (!(ms > 0) || pct >= 100) return;
  els.dot.style.opacity = String(pct / 100);
  cueItiTimer = setTimeout(endCueIti, ms);
}
function endCueIti() {
  clearTimeout(cueItiTimer);
  cueItiTimer = null;
  els.dot.style.opacity = '';
}

function startCueWaiting() {
  state = 'cue';
  touchLockedUntil = 0;
  cueMissCount = 0;
  endCueIti();
  setArenaColor(CONFIG.backgroundColor);
  const r = session.cueBigDiameterPx / 2;
  els.dot.style.transition = 'none';
  els.dot.style.background = session?.dotColor || CONFIG.cueColor;
  els.dot.style.width = els.dot.style.height = `${2 * r}px`;
  els.dot.style.left = `${window.innerWidth / 2 - r}px`;
  els.dot.style.top = `${window.innerHeight / 2 - r}px`;
  els.dot.style.transform = `scale(${session.cueSmallDiameterPx / session.cueBigDiameterPx})`;
  els.dot.hidden = false;
}

function setCueBig(big) {
  els.dot.style.transition = `transform ${CONFIG.cueGrowMs}ms ease-out`;
  els.dot.style.transform = big ? 'scale(1)' : `scale(${session.cueSmallDiameterPx / session.cueBigDiameterPx})`;
}

// Juice given by hand has started: grow the dot and open a trial record.
// `source` = 'physical button', 'key AudioVolumeUp', 'panel button', ...
function cueJuiceStarted(source, plannedMs, speedPct, touch) {
  if (!session || !isCueMode(session.taskMode) || state !== 'cue') return;
  if (cueTrial) finishCueTrial('superseded'); // (shouldn't happen: one dose at a time)
  clearTimeout(cueShrinkTimer);
  trialNum++;
  const wall = Date.now(), perf = performance.now();
  cueTrial = {
    sessionId: session.sessionId, subject: session.subject, trialNum,
    taskMode: session.taskMode, outcome: source === 'touch' ? 'touchJuice' : 'manualJuice',
    rewardMode: session.rewardMode,
    rewardSource: source,
    touchX: touch?.touchX ?? null,      // touch rewards: where and when the touch was
    touchY: touch?.touchY ?? null,
    touchPerfMs: touch?.touchPerfMs ?? null,
    pointerType: touch?.pointerType ?? null,
    touchDistPx: touch?.touchDistPx ?? null, // touch-the-cue-dot task: distance from the dot's center
    holdMs: touch?.holdMs ?? null,               // quick-release cue task: how long the finger was down
    releasePerfMs: touch?.releasePerfMs ?? null, // quick-release cue task: when it was lifted
    maxHoldMs: session.taskMode === 'releaseCue' ? session.maxHoldMs : null,
    hitRadiusPx: session.taskMode === 'cueDotTouch' ? session.cueHitRadiusPx : null,
    missesBefore: session.taskMode === 'cueDotTouch' ? cueMissCount : null, // touches outside the hit radius since the last reward
    trialStartIso: new Date(wall).toISOString(), trialStartWallMs: wall, trialStartPerfMs: perf,
    wallMinusPerfMs: wall - perf,
    rewardStartPerfMs: perf,            // pump start sent (hand rewards) or seen (physical button)
    cueGrowPerfMs: null,                // frame where the dot started growing
    cueShrinkPerfMs: null,
    rewardEndPerfMs: null,
    rewardDurationMs: plannedMs ?? null,
    pumpSpeedPct: speedPct ?? rewardSpeedPct(),
    rewardEstimatedMl: null,
    rewardStatus: null,
    itiTouchesBefore: itiTouchCount,    // touches since the previous hand reward
    touchesDuringCue: 0,                // touches while the dot was big
    screenW: window.innerWidth, screenH: window.innerHeight,
    exported: 0,
  };
  itiTouchCount = 0;
  cueMissCount = 0;
  const t = cueTrial;
  endCueIti(); // a hand reward during the interval: the big dot is at full opacity
  setCueBig(true);
  requestAnimationFrame((ts) => { t.cueGrowPerfMs = ts; });
  saveTrial(t);
}

// The juice stopped: shrink the dot (after cueMinBigMs at the earliest) and
// complete the trial record.
function cueJuiceEnded(status, measuredMs) {
  const t = cueTrial;
  if (!t) return;
  t.rewardEndPerfMs = performance.now();
  t.rewardStatus = status;
  if (measuredMs != null) t.rewardDurationMs = Math.round(measuredMs);
  if (t.rewardDurationMs != null) t.rewardEstimatedMl = t.rewardDurationMs / 1000 * PUMP_ML_PER_SECOND * t.pumpSpeedPct / 100;
  const shownMs = performance.now() - t.trialStartPerfMs;
  cueShrinkTimer = setTimeout(() => finishCueTrial(), Math.max(0, CONFIG.cueMinBigMs - shownMs));
}

function finishCueTrial(note) {
  const t = cueTrial;
  if (!t) return;
  cueTrial = null;
  clearTimeout(cueShrinkTimer);
  if (note) t.rewardStatus = t.rewardStatus || note;
  t.cueShrinkPerfMs = performance.now();
  t.trialEndWallMs = Date.now();
  t.trialEndPerfMs = t.cueShrinkPerfMs;
  if (state === 'cue') setCueBig(false);
  // Touch-or-button cue task: touches pay again only after the interval.
  if (session && isTouchCueMode(session.taskMode)) {
    const [lo, hi] = session.itiMs;
    const itiMs = lo + Math.random() * (hi - lo);
    touchLockedUntil = performance.now() + itiMs;
    t.itiAfterMs = Math.round(itiMs); // touches didn't pay for this long after the trial
    if (state === 'cue') showCueIti(itiMs);
  }
  saveTrial(t);
}

// Pause: stop everything (including the pump) and wait.
function pauseTask() {
  runToken++;                                       // cancels any reward in progress
  heldTouch = null;                                 // a hold in progress is not judged
  if (cueTrial) { if (!cueTrial.rewardStatus) cueTrial.rewardStatus = 'interrupted (task paused)'; finishCueTrial(); }
  if (state === 'dotOn') endTrial('aborted', null); // record the interrupted trial
  clearTimeout(itiTimer);
  clearTimeout(responseTimer);
  endCueIti(); // (the dot task shares the dot: never leave it faded)
  itiTimer = responseTimer = null;
  els.dot.hidden = true;
  setArenaColor(CONFIG.backgroundColor);
  stopPumpQuietly();
  if (session) state = 'paused';
  refreshPump();
}

// Halt: the task stopped ITSELF (pump problem, app hidden). It stays on a
// black screen with a dim note, and does NOT open the panel, so the monkey
// can't press panel buttons. The experimenter opens the panel with the
// corner taps, fixes the problem, and taps Resume.
// For a lost pump with CONFIG.autoRecover on, the task instead reconnects
// and resumes by itself (see AUTOMATIC RECOVERY below).
function haltTask(reason, pumpLost) {
  pauseTask();
  logEvent('taskHalted', reason);
  const recover = pumpLost && CONFIG.autoRecover && rememberedDevice;
  els.haltMsg.textContent = recover
    ? `Paused: ${reason} Reconnecting to the pump automatically…`
    : `Paused: ${reason} Experimenter: tap corners top-left, top-right, top-left.`;
  els.haltMsg.hidden = false;
  if (recover) startAutoRecovery();
}

// =============================================================================
// AUTOMATIC RECOVERY (CONFIG.autoRecover): reconnect to the same pump, resume
// =============================================================================
let autoRecovering = false;
let reconnectTimer = null;
let reconnectAttempts = 0;

function startAutoRecovery() {
  autoRecovering = true;
  reconnectAttempts = 0;
  clearInterval(reconnectTimer);
  reconnectTimer = setInterval(tryAutoReconnect, CONFIG.autoReconnectEveryMs);
  tryAutoReconnect();
}
function stopAutoRecovery() {
  autoRecovering = false;
  clearInterval(reconnectTimer);
  reconnectTimer = null;
}
async function tryAutoReconnect() {
  if (!autoRecovering || !session) { stopAutoRecovery(); return; }
  if (link.phase !== 'offline') return; // an attempt is already under way
  reconnectAttempts++;
  reconnectingAutomatically = true;
  try { await link.connect(); } finally { reconnectingAutomatically = false; }
}
// Called once the pump is connected again.
function finishAutoRecovery() {
  const attempts = reconnectAttempts;
  stopAutoRecovery();
  logEvent('autoReconnected', `after ${attempts} attempt(s)`);
  // Give the connection a moment to settle, then resume if nothing else changed.
  setTimeout(() => {
    if (!session || state !== 'paused' || !els.admin.hidden) return;
    if (session.rewardMode === 'juice' && juiceProblem()) return;
    logEvent('autoResumed');
    resumeTask();
  }, 1000);
}

function resumeTask() {
  if (!session) return;
  if (session.rewardMode === 'juice') {
    const problem = juiceProblem();
    if (problem) { els.adminMsg.textContent = 'Can\'t resume a juice session yet: ' + problem; return; }
  }
  logEvent('taskResumed');
  els.haltMsg.hidden = true;
  closeAdmin();
  enterFullscreen();
  requestWakeLock();
  if (isCueMode(session.taskMode)) startCueWaiting();
  else scheduleNextTrial(0);
}

// =============================================================================
// HIDDEN GESTURE: top-left, top-right, top-left within adminTapWindowMs
// =============================================================================
let cornerTaps = [];
function onCornerTap(corner, e) {
  e.preventDefault();
  e.stopPropagation();
  const now = performance.now();
  cornerTaps = cornerTaps.filter((c) => now - c.t < CONFIG.adminTapWindowMs);
  cornerTaps.push({ corner, t: now });
  const lastThree = cornerTaps.slice(-3).map((c) => c.corner).join(',');
  if (lastThree === 'TL,TR,TL') { cornerTaps = []; openAdmin(); }
}
els.cornerTL.addEventListener('pointerdown', (e) => onCornerTap('TL', e));
els.cornerTR.addEventListener('pointerdown', (e) => onCornerTap('TR', e));

// =============================================================================
// EXPERIMENTER PANEL
// =============================================================================
els.startAdminBtn.addEventListener('click', openAdmin);
els.closeAdminBtn.addEventListener('click', closeAdmin);
els.resumeBtn.addEventListener('click', resumeTask);
els.endBtn.addEventListener('click', () => {
  if (confirm('End this session?')) endSession();
});

async function openAdmin() {
  if (autoRecovering) { stopAutoRecovery(); logEvent('autoRecoveryStopped', 'panel opened'); }
  if (session && state !== 'paused') { pauseTask(); logEvent('taskPaused', 'panel opened'); }
  if (session) await saveSession(); // keep the session record current
  placePumpBox(els.pumpSlotAdmin);
  els.admin.hidden = false;
  els.adminMsg.textContent = '';
  els.clockMsg.textContent = '';
  // Buttons that only make sense during a session vs. on the start screen
  els.resumeBtn.hidden = !session;
  els.endBtn.hidden = !session;
  els.closeAdminBtn.hidden = !!session;
  // Live tablet clock, so you can compare it against a reference by eye.
  clearInterval(clockTimer);
  clockTimer = setInterval(updateTabletClock, 50);
  refreshAdminStatus();
}
function closeAdmin() {
  els.admin.hidden = true;
  clearInterval(clockTimer);
  placePumpBox(els.pumpSlotStart);
  refreshStartStatus();
}
function updateTabletClock() {
  const d = new Date();
  const p = (n, k = 2) => String(n).padStart(k, '0');
  els.tabletClock.textContent = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

// ---------- Export / clear ----------
els.exportBtn.addEventListener('click', async () => {
  els.exportBtn.disabled = true;
  els.adminMsg.textContent = 'Exporting…';
  try {
    const r = await exportAllData();
    els.adminMsg.textContent = r.files.length === 0
      ? 'Nothing to export.'
      : `Saved to Downloads: ${r.files.join(' and ')} (${r.nTrials} trials, ${r.nSessions} sessions, ${r.nClockChecks} clock checks). Check both files are there before clearing.`;
  } catch (e) {
    els.adminMsg.textContent = 'Export FAILED: ' + e;
  }
  els.exportBtn.disabled = false;
  refreshAdminStatus();
});

els.clearBtn.addEventListener('click', async () => {
  if (!confirm('Delete all ALREADY-EXPORTED data from the tablet\'s database?\n\n' +
               'Only do this after checking the exported files are in Downloads (or copied off the tablet). ' +
               'Data that has not been exported is kept.')) return;
  try {
    const r = await clearExportedData();
    els.adminMsg.textContent = `Cleared ${r.nTrials} trials, ${r.nSessions} sessions, ${r.nClockChecks} clock checks, ${r.nEvents} events.`;
    if (session) await saveSession(); // put the running session's record back
  } catch (e) {
    els.adminMsg.textContent = 'Clear FAILED: ' + e;
  }
  refreshAdminStatus();
});

// ---------- Clock checks ----------
// Each check saves: the tablet's wall clock, the perf clock, the reference
// time, and offsetMs = tablet - reference (positive = tablet is ahead).

async function saveClockCheck(rec) {
  rec.sessionId = session ? session.sessionId : null;
  rec.exported = 0;
  await dbPut('clockChecks', rec);
  refreshAdminStatus();
}

// MANUAL check (works offline):
// 1. Look at a trusted clock showing seconds (e.g. a phone with automatic
//    network time, or time.gov on a computer).
// 2. Type a time a few seconds in the future, e.g. 14:05:30.
// 3. Tap "Log manual check" exactly as the reference clock reaches that time.
// Accuracy is limited by your reaction time (a few hundred ms), which is fine
// for tracking drift over days.
els.manualClockBtn.addEventListener('click', async () => {
  // Read the clocks FIRST, before anything else, to minimise delay.
  const wall = Date.now();
  const perf = performance.now();
  const txt = els.refTimeInput.value.trim();
  const m = txt.match(/^(\d{1,2}):(\d{2}):(\d{2})$/);
  if (!m) { els.clockMsg.textContent = 'Type the reference time as HH:MM:SS (24-hour), e.g. 14:05:30.'; return; }

  // Build the reference time on today's date (local time). If that is more
  // than 12 h away from the tablet's time, assume it was across midnight.
  const ref = new Date(wall);
  ref.setHours(+m[1], +m[2], +m[3], 0);
  let refMs = ref.getTime();
  if (refMs - wall > 12 * 3600e3) refMs -= 24 * 3600e3;
  if (wall - refMs > 12 * 3600e3) refMs += 24 * 3600e3;

  const offsetMs = wall - refMs;
  await saveClockCheck({
    method: 'manual',
    referenceText: txt,
    referenceMs: refMs,
    tabletWallMs: wall,
    tabletPerfMs: perf,
    tabletIso: new Date(wall).toISOString(),
    offsetMs,
    uncertaintyMs: null, // human reaction time; typically ~200–400 ms
  });
  els.clockMsg.textContent = `Logged. Tablet is ${fmtOffset(offsetMs)} the reference.`;
  els.refTimeInput.value = '';
});

// ONLINE check (only when on Wi-Fi, e.g. when you are exporting):
// asks the web server for its time (the HTTP "Date" header).
// That header has 1-second resolution, so the result is good to roughly
// ±0.5 s plus half the network round trip, with no typing needed.
els.onlineClockBtn.addEventListener('click', async () => {
  els.clockMsg.textContent = 'Asking the server for the time…';
  try {
    const perf0 = performance.now();
    const wall0 = Date.now();
    // "?clockcheck" tells the service worker to skip its cache (see sw.js).
    const resp = await fetch(`./manifest.json?clockcheck=${wall0}`, { cache: 'no-store' });
    const perf1 = performance.now();
    const dateHeader = resp.headers.get('Date');
    if (!dateHeader) throw new Error('no Date header in reply');

    // The server stamped its time somewhere between our request and its reply;
    // assume the midpoint. The header drops fractions of a second, so the true
    // server time is, on average, 500 ms later than the header says.
    const rttMs = perf1 - perf0;
    const tabletWallMid = wall0 + rttMs / 2;
    const serverMs = Date.parse(dateHeader) + 500;
    const offsetMs = tabletWallMid - serverMs;

    await saveClockCheck({
      method: 'online',
      referenceText: dateHeader,
      referenceMs: serverMs,
      tabletWallMs: tabletWallMid,
      tabletPerfMs: perf0 + rttMs / 2,
      tabletIso: new Date(tabletWallMid).toISOString(),
      offsetMs,
      uncertaintyMs: 500 + rttMs / 2,
      roundTripMs: rttMs,
    });
    els.clockMsg.textContent = `Logged. Tablet is ${fmtOffset(offsetMs)} the server (±${Math.round(500 + rttMs / 2)} ms).`;
  } catch (e) {
    els.clockMsg.textContent = 'Online check failed (no Wi-Fi?): ' + e.message;
  }
});

function fmtOffset(ms) {
  const s = (Math.abs(ms) / 1000).toFixed(2);
  return ms >= 0 ? `${s} s ahead of` : `${s} s behind`;
}

// ---------- Status displays ----------
async function storageSummary() {
  const [nTrials, nUnexported, nSessions, nChecks] = await Promise.all([
    dbCount('trials'), dbCount('trials', 0), dbCount('sessions'), dbCount('clockChecks'),
  ]);
  let used = '?', quota = '?', persisted = '?';
  try {
    const est = await navigator.storage.estimate();
    used = (est.usage / 1e6).toFixed(1);
    quota = (est.quota / 1e6).toFixed(0);
    persisted = (await navigator.storage.persisted()) ? 'yes' : 'NO';
  } catch (e) { /* ignore */ }
  const lastExport = loadSetting('lastExportIso') || 'never';
  const offline = navigator.serviceWorker && navigator.serviceWorker.controller ? 'yes' : 'NOT YET (reload once on Wi-Fi)';
  const installed = matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: standalone)').matches;
  return { nTrials, nUnexported, nSessions, nChecks, used, quota, persisted, lastExport, offline, installed };
}

async function refreshStartStatus() {
  try {
    const s = await storageSummary();
    els.startStatus.innerHTML =
      `Stored: ${s.nTrials} trials (${s.nUnexported} not yet exported), ${s.nSessions} sessions<br>` +
      `Storage used: ${s.used} MB of ${s.quota} MB · Protected from auto-deletion: ${s.persisted}<br>` +
      `Ready offline: ${s.offline} · Installed as app: ${s.installed ? 'yes' : 'NO (use "Add to Home screen")'}<br>` +
      `Last export: ${s.lastExport}`;
  } catch (e) { els.startStatus.textContent = 'Storage error: ' + e; }
}

async function refreshAdminStatus() {
  try {
    const s = await storageSummary();
    const c = counts;
    const sessionLine = session
      ? `<b>Session:</b> ${session.sessionId} (${session.taskMode === 'anywhere' ? 'touch anywhere' : 'dot'}, ${session.rewardMode === 'juice' ? 'juice' : 'practice, no juice'})<br>` +
        `Trials ${trialNum}: ${c.hit} hit, ${c.miss} miss, ${c.timeout} timeout, ${c.aborted} aborted · ` +
        `juice delivered ${c.rewardsDelivered} (+${c.manualRewards} manual, +${c.physicalRewards} physical button)` +
        (session.taskMode === 'releaseCue' ? ` · held too long ${c.holdTooLong}` : '') +
        (c.rewardFailures ? ` · <span class="warn">${c.rewardFailures} reward failures</span>` : '') +
        (c.saveErrors ? `<br><span class="warn">${c.saveErrors} SAVE ERRORS: export now</span>` : '') + '<br>'
      : '<b>No session running.</b><br>';
    els.adminStatus.innerHTML = sessionLine +
      `<b>Stored on tablet:</b> ${s.nTrials} trials (${s.nUnexported} not exported), ${s.nSessions} sessions, ${s.nChecks} clock checks<br>` +
      `Storage used: ${s.used} MB of ${s.quota} MB · Protected: ${s.persisted}<br>` +
      `Last export: ${s.lastExport}`;
  } catch (e) { els.adminStatus.textContent = 'Storage error: ' + e; }
  refreshPump();
}

// =============================================================================
// AUTOMATIC UPDATES
// =============================================================================
// sw.js installs a new version in the background and takes over the page
// ("controllerchange"). The page is still running the old code, so it
// reloads itself, but only when that can't disturb anything: no session,
// and the pump disconnected (a reload drops the Bluetooth link). Until then
// the start screen offers "Update now".

function watchForUpdates() {
  // On the very first visit the service worker takes over a page that is
  // already the newest version: nothing to reload for.
  let controlled = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!controlled) { controlled = true; return; }
    if (updateReady) return;
    updateReady = true;
    logEvent('updateReady', 'running v' + CONFIG.appVersion);
    applyUpdateIfIdle();
  });
  els.updateBtn.addEventListener('click', () => { if (!session) location.reload(); });
}

function startUpdateChecks(registration) {
  if (!(CONFIG.updateCheckMinutes > 0)) return;
  const check = () => { if (!session && !updateReady) registration.update().catch(() => { /* offline */ }); };
  setInterval(check, CONFIG.updateCheckMinutes * 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
}

function applyUpdateIfIdle() {
  if (!updateReady) return;
  const pumpConnected = link.phase !== 'offline';
  els.updateNote.hidden = !!session || !pumpConnected;
  if (!session && !pumpConnected) location.reload();
}
