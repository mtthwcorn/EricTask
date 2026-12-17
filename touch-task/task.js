// =============================================================================
// task.js: THE TASK ITSELF, THE JUICE PUMP, THE CLOCKS, AND THE PANEL
// -----------------------------------------------------------------------------
// Overview of one session:
//
//   Start screen  --(experimenter picks a task and taps Start)-->  trials repeat.
//
//   All four tasks show a small dot on a black screen (in the middle, or in
//   the middle of one half for the lateralized task). It grows big while
//   juice flows, then shrinks back.
//
//   TOUCH-ANYWHERE task: a touch anywhere gives juice (mL per hit) and grows
//     the dot. Its RELEASE option on the start screen:
//       - no release needed: the juice starts on the touch;
//       - quick release: the juice comes when the finger is LIFTED, and only
//         if it was lifted within the release window (default 800 ms).
//         Longer holds give nothing and are saved as 'holdTooLong' trials.
//       Both release options also have a MINIMUM hold (default 0 = none):
//         shorter holds give nothing and are saved as 'holdTooShort' trials.
//       And a STAY-LIFTED time (default 0 = none): a lift counts only once
//         the finger has stayed off that long; a touch sooner continues the
//         same hold (the screen briefly lost the paw). Counted as reTouches.
//       - any release: the juice comes when the finger is LIFTED, however
//         long it was held. A touch the system cancels gives nothing and is
//         saved as a 'touchCancelled' trial.
//     The waiting dot has the pre-touch opacity set on the start screen;
//     with quick or any release it goes to full while the finger is down.
//     After each reward, touches are counted but not rewarded for the
//     inter-trial interval set on the start screen (the dot is faded then).
//     Touch rewards are saved with outcome 'touchJuice'.
//
//   LATERALIZED TOUCH task: exactly like touch anywhere (release options,
//     minimum hold, stay lifted, opacities), but the dot is in the middle of
//     the LEFT or RIGHT half, and only a touch on that half pays. Touches on
//     the other half give nothing and are counted ('wrongSideBefore'). The
//     side setting: left or right every trial; blocked (left for N rewarded
//     trials, then right for N, ...); or random (50/50 each trial). The next
//     trial's side is chosen at each touch reward; the dot moves there when
//     the inter-trial interval ends.
//
//   BUTTON-CUE task (classical pairing, experimenter-driven): juice only by
//     hand. Touches give no juice; they are counted.
//
//   TOUCH-THE-CUE-DOT task: the dot waits faded (the pre-touch opacity set on
//     the start screen). A touch ON the dot, within the hit radius, brings it
//     to full opacity; when that finger is LIFTED (however long it was held),
//     juice is given and the dot grows. Touches farther away are counted as
//     misses. A touch the system cancels gives nothing ('touchCancelled').
//
//   In all four, juice given by hand (the Arduino's physical button, the
//   volume keys, or the panel's "Give one reward now") also grows the dot,
//   and is saved as a trial with outcome 'manualJuice'.
//
//   Tap the hidden corners (top-left, top-right, top-left) to END the session
//   (saved) and return to the start screen. The experimenter panel (pump,
//   export data, check the clock) opens from the start screen's button.
//
// JUICE (same protocol as the lab's Block Fit game):
//   The tablet talks to the Arduino pump directly over Bluetooth, using
//   ble.mjs and rewards.mjs copied unchanged from Block Fit. On each reward,
//   the mL typed in the panel is turned into a pump run time at the fixed
//   90 mL/min rate and sent as ONE timed command. Rewards never queue up:
//   one that comes while the pump is busy is skipped and logged.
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
//   pump start and stop, so it logs every button dose and grows the dot. A
//   touch that comes while a button dose is running gives no extra juice.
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
  cueSizeRow: $('cue-size-row'),
  cueSmall: $('cue-small'),
  cueBig: $('cue-big'),
  cueHitRow: $('cue-hit-row'),
  cueHit: $('cue-hit'),
  releaseRow: $('release-row'),
  releaseMode: $('release-mode'),
  maxHoldBox: $('max-hold-box'),
  maxHold: $('max-hold'),
  minHoldBox: $('min-hold-box'),
  minHold: $('min-hold'),
  minHoldMax: $('min-hold-max'),
  lastLevel: $('last-level'),
  levelLadder: $('level-ladder'),
  levelDesc: $('level-desc'),
  levelSettingsBtn: $('level-settings-btn'),
  levelSettings: $('level-settings'),
  releaseSettle: $('release-settle'),
  releaseSettleBox: $('release-settle-box'),
  releaseNote: $('release-note'),
  sideRow: $('side-row'),
  sideType: $('side-type'),
  blockTrialsBox: $('block-trials-box'),
  blockTrials: $('block-trials'),
  sideNote: $('side-note'),
  touchTrace: $('touch-trace'),
  itiOpacityRow: $('iti-opacity-row'),
  itiOpacity: $('iti-opacity'),
  preTouchOpacity: $('pre-touch-opacity'),
  preTouchOpacityBox: $('pre-touch-opacity-box'),
  itiOpacityNote: $('iti-opacity-note'),
  sizeNote: $('size-note'),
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
  fillSettingsBtn: $('fill-settings-btn'),
  fillSettings: $('fill-settings'),
  fillSpeed: $('fill-speed'),
  fillMl: $('fill-ml'),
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
// The four tasks (see "Which task" below), and their names for the panel.
const TASK_MODES = ['touchAnywhere', 'lateralTouch', 'buttonCue', 'cueDotTouch'];
const TASK_NAMES = { touchAnywhere: 'touch anywhere', lateralTouch: 'lateralized touch', buttonCue: 'button cue', cueDotTouch: 'touch the cue dot' };
const SIDE_TYPE_KEY = 'nhp-touch-task-side-type';         // lateralized task: 'left', 'right', 'blocked' or 'random', remembered
const SIDE_TYPES = ['left', 'right', 'blocked', 'random'];
const TOUCH_TRACE_KEY = 'nhp-touch-task-touch-trace';     // record the touch trace: '1' or '0', remembered
const BLOCK_TRIALS_KEY = 'nhp-touch-task-block-trials';   // lateralized task, blocked: rewarded trials per block, remembered
const RELEASE_MODE_KEY = 'nhp-touch-task-release-mode';   // touch-anywhere task: 'none', 'quick' or 'any', remembered
const RELEASE_MODES = ['none', 'quick', 'any'];
const COLORS_KEY = 'nhp-touch-task-dot-colors';          // dot colors, remembered per task
const MAX_HOLD_KEY = 'nhp-touch-task-max-hold';           // quick-release window, remembered
const MIN_HOLD_KEY = 'nhp-touch-task-min-hold';           // quick/any release: minimum hold (lowest), remembered
const MIN_HOLD_MAX_KEY = 'nhp-touch-task-min-hold-max';   // quick/any release: minimum hold (highest), remembered
const LAST_LEVEL_KEY = 'nhp-touch-task-last-level';       // { subject: { level, name, iso } } of each subject's last juice session
const RELEASE_SETTLE_KEY = 'nhp-touch-task-release-settle'; // quick/any release: stay-lifted time, remembered
const ITI_OPACITY_KEY = 'nhp-touch-task-iti-opacity';     // cue dot opacity during the interval, remembered
const PRE_TOUCH_OPACITY_KEY = 'nhp-touch-task-pre-touch-opacity'; // touch-the-cue-dot: opacity before a touch, remembered
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
let levelSettingsOpen = false; // start screen: "Adjust settings" open? (here, before startup uses it)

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

let dotColor = CONFIG.cueColor; // the dot color chosen on the start screen

// ---------- Task state ----------
let session = null;        // the current session record (null = no session)
let state = 'idle';        // 'idle' | 'cue' (running) | 'paused'
let trialNum = 0;
let itiTouchCount = 0;     // touches that gave no juice since the last trial
let counts = newCounts();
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
const FILL_SPEED_KEY = 'nhp-touch-task-fill-speed';     // fill/empty run: speed (%), remembered
const FILL_ML_KEY = 'nhp-touch-task-fill-ml';           // fill/empty run: mL, remembered
let speedSupported = null; // null = unknown/not connected, false = older firmware
let deviceSpeedPct = null; // the speed the Arduino last reported
let fillPulse = null;      // a fill/empty run in progress (a Promise), or null

function newCounts() {
  return { hit: 0, miss: 0, wrongSide: 0, rewardsDelivered: 0, rewardFailures: 0, manualRewards: 0, physicalRewards: 0, holdTooLong: 0, holdTooShort: 0, saveErrors: 0 };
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

  // Remember the last subject name and reward size between sessions.
  els.subjectInput.value = loadSetting('lastSubject') || '';
  // Saved while typing too, so an automatic update's reload keeps it.
  els.subjectInput.addEventListener('input', () => saveSetting('lastSubject', els.subjectInput.value.trim()));
  els.rewardMl.value = loadSetting(REWARD_ML_KEY) ?? CONFIG.defaultRewardMl;
  els.pumpSpeed.value = loadSetting(PUMP_SPEED_KEY) || CONFIG.defaultPumpSpeedPct;
  els.fillSpeed.value = loadSetting(FILL_SPEED_KEY) || CONFIG.fillPumpSpeedPct;
  els.fillMl.value = loadSetting(FILL_ML_KEY) || CONFIG.fillPumpMl;
  loadTaskChoice();
  els.taskMode.addEventListener('change', () => {
    saveSetting(TASK_MODE_KEY, els.taskMode.value);
    loadItiFields(); // each task remembers its own interval
    showSizeFields();
    refreshPump();   // the fill/empty button belongs to the touch tasks only
  });
  els.releaseMode.addEventListener('change', () => {
    saveSetting(RELEASE_MODE_KEY, els.releaseMode.value);
    showSizeFields();
  });
  loadItiFields();
  for (const el of [els.itiMin, els.itiMax]) el.addEventListener('input', saveItiFields);
  loadSizeFields();
  for (const el of [els.cueSmall, els.cueBig, els.cueHit]) el.addEventListener('input', saveSizeFields);
  loadColorFields();
  els.dotColor.addEventListener('input', () => setDotColor(els.dotColor.value));
  els.dotColorSwatches.addEventListener('click', (e) => {
    const c = e.target.dataset && e.target.dataset.color;
    if (c) setDotColor(c);
  });
  loadSideFields();
  const trace = loadSetting(TOUCH_TRACE_KEY);
  els.touchTrace.checked = trace === null ? CONFIG.recordTouchTrace !== false : trace === '1';
  els.touchTrace.addEventListener('change', () => saveSetting(TOUCH_TRACE_KEY, els.touchTrace.checked ? '1' : '0'));
  els.sideType.addEventListener('change', saveSideFields);
  els.blockTrials.addEventListener('input', saveSideFields);
  loadMaxHold();
  for (const el of [els.maxHold, els.minHold, els.minHoldMax, els.releaseSettle]) el.addEventListener('input', saveMaxHold);
  setupLevels();
  loadItiOpacity();
  for (const el of [els.itiOpacity, els.preTouchOpacity]) el.addEventListener('input', saveItiOpacity);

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

// If the app goes to the background (screen locked with the power button,
// Home, a notification), stop the pump and END the session, saving it. When
// the screen comes back, the start screen is showing, ready for a new one.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    if (session) endSession('the screen turned off or the app went to the background');
    else stopPumpQuietly();
  }
});

// Closing the app: drop the Bluetooth link. The Arduino stops on disconnect.
window.addEventListener('pagehide', () => { flushTouches(); runner.cancel?.(); link.drop('Page closed.'); });

// =============================================================================
// SESSION START / END
// =============================================================================
els.startJuiceBtn.addEventListener('click', () => startSession('juice'));
els.startPracticeBtn.addEventListener('click', () => startSession('practice'));

// ---------- Inter-trial interval (set on the start screen) ----------
// The two boxes give the shortest and longest interval in seconds; each
// interval is drawn uniformly between them (type the same number twice for a
// fixed interval). The values are remembered on the tablet for each task.

// ---------- Which task ----------
// All four tasks show the dot, which grows while juice flows:
//   'touchAnywhere' — a touch anywhere gives juice; with the quick-release
//                     option, only if the finger is lifted in time
//   'lateralTouch'  — the same, but the dot is on one half and only a touch
//                     on that half gives juice
//   'buttonCue'     — juice only by hand; touches are just counted
//   'cueDotTouch'   — a touch on the dot gives juice
// Hand rewards (physical button, volume keys, panel) work in all of them.
// (Function declarations, so they can be used during startup above.)
// (TASK_MODES and TASK_NAMES are with the other settings near the top.)

// The tasks where a touch can give juice.
function isTouchCueMode(mode) { return isAnywhereMode(mode) || mode === 'cueDotTouch'; }
// Touch anywhere and the lateralized task share everything (release options,
// minimum hold, stay lifted, opacity); the lateralized one adds the side.
function isAnywhereMode(mode) { return mode === 'touchAnywhere' || mode === 'lateralTouch'; }
// Start screen: is the touch-anywhere task's quick-release option chosen?
function quickReleaseChosen() { return isAnywhereMode(els.taskMode.value) && els.releaseMode.value === 'quick'; }
// During a session: does a touch pay only on a quick release?
function isQuickRelease() { return !!session && isAnywhereMode(session.taskMode) && session.quickRelease; }
// During a session: does a touch pay only when the finger is lifted? (Touch
// anywhere with quick or any release; touch the cue dot always, any release.)
function needsRelease() {
  if (!session) return false;
  if (session.taskMode === 'cueDotTouch') return true;
  return isAnywhereMode(session.taskMode) && (session.releaseMode === 'quick' || session.releaseMode === 'any');
}

// Restore the remembered task (an unknown or removed one falls back to the default).
function loadTaskChoice() {
  const mode = loadSetting(TASK_MODE_KEY);
  els.taskMode.value = TASK_MODES.includes(mode) ? mode : CONFIG.defaultTaskMode;
  const release = loadSetting(RELEASE_MODE_KEY);
  els.releaseMode.value = RELEASE_MODES.includes(release) ? release : 'none';
}

// ---------- Release (touch-anywhere task) ----------
// Start screen: is quick or any release chosen (juice when the finger is lifted)?
function releaseChosen() { return isAnywhereMode(els.taskMode.value) && els.releaseMode.value !== 'none'; }
function loadMaxHold() {
  els.maxHold.value = loadSetting(MAX_HOLD_KEY) ?? CONFIG.maxHoldMs;
  els.minHold.value = loadSetting(MIN_HOLD_KEY) ?? CONFIG.minHoldMs;
  els.minHoldMax.value = loadSetting(MIN_HOLD_MAX_KEY) ?? els.minHold.value;
  els.releaseSettle.value = loadSetting(RELEASE_SETTLE_KEY) ?? CONFIG.releaseSettleMs;
  readMaxHold();
}
function saveMaxHold() {
  const r = readMaxHold();
  if (r.maxOk) saveSetting(MAX_HOLD_KEY, String(r.ms));
  if (r.minOk) { saveSetting(MIN_HOLD_KEY, String(r.minMs)); saveSetting(MIN_HOLD_MAX_KEY, String(r.minMaxMs)); }
  if (r.settleOk) saveSetting(RELEASE_SETTLE_KEY, String(r.settleMs));
}
// Check the release boxes (minimum hold range, stay-lifted time; quick release: the window).
// The minimum hold is a range [min, minMax]: each hold draws its own minimum
// uniformly between the two (the same number twice = fixed).
// Returns { ok, ms (window), minMs, minMaxMs, settleMs, maxOk, minOk, settleOk, message }.
function readMaxHold() {
  const v = fieldNumber(els.maxHold), min = fieldNumber(els.minHold), minMax = fieldNumber(els.minHoldMax), settle = fieldNumber(els.releaseSettle);
  const maxOk = Number.isFinite(v) && v >= 50 && v <= 10000;
  const inRange = (x) => Number.isFinite(x) && x >= 0 && x <= 10000;
  const minOk = inRange(min) && inRange(minMax) && minMax >= min;
  const settleOk = Number.isFinite(settle) && settle >= 0 && settle <= 2000;
  const quick = quickReleaseChosen();
  const ok = minOk && settleOk && (!quick || (maxOk && minMax < v));
  const range = min === minMax ? `${min} ms` : `${min}–${minMax} ms (a new random minimum each trial)`;
  const atLeast = minMax > 0 ? ` after holding at least ${range}` : '';
  const message = !releaseChosen() ? 'Juice as soon as a finger touches the screen.'
    : !minOk ? 'Minimum hold: enter two numbers from 0 to 10000 ms, the second at least the first (0 to 0 = none).'
    : !settleOk ? 'Stay lifted: enter a number from 0 to 2000 ms (0 = none).'
    : !quick ? `Juice when the finger is lifted${atLeast || ', however long it was held'}.${minMax > 0 ? ' Shorter holds give nothing.' : ''}`
    : !maxOk ? 'Release window: enter a number from 50 to 10000 ms.'
    : !ok ? 'The minimum hold must be shorter than the release window.'
    : minMax > 0 ? `Juice only if the finger is lifted after holding at least ${range} and within ${v} ms. Shorter and longer holds give nothing.`
    : `Juice only if the finger is lifted within ${v} ms (${(v / 1000).toFixed(2)} s). Longer holds give nothing.`;
  const settleNote = ok && releaseChosen() && settle > 0
    ? ` A lift counts once the finger has stayed off ${settle} ms (the juice comes that much later); a touch sooner continues the hold.` : '';
  els.releaseNote.textContent = message + settleNote;
  return { ok, maxOk, minOk, settleOk, ms: maxOk ? Math.round(v) : CONFIG.maxHoldMs,
    minMs: minOk ? Math.round(min) : CONFIG.minHoldMs, minMaxMs: minOk ? Math.round(minMax) : CONFIG.minHoldMs,
    settleMs: settleOk ? Math.round(settle) : CONFIG.releaseSettleMs, message };
}

// ---------- Training levels (the tile ladder on the start screen) ----------
// CONFIG.levels lists them. Tapping a tile sets the task, release option, side
// and minimum hold boxes (under "Adjust settings"), and saves them as if typed.
// The selected tile is whichever level the boxes match, so editing a box by
// hand shows "Custom settings". The level is saved with the session; each
// subject's last juice session's level is shown under the subject name.
function setupLevels() {
  CONFIG.levels.forEach((lv, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'level-tile';
    b.innerHTML = `<b>${i + 1}</b>`;
    b.append(lv.name);
    b.addEventListener('click', () => applyLevel(i + 1));
    els.levelLadder.appendChild(b);
  });
  els.levelSettingsBtn.addEventListener('click', () => { levelSettingsOpen = !levelSettingsOpen; refreshLevels(); });
  // Any edit on the start screen may change which level matches (the boxes' own handlers run first).
  for (const type of ['input', 'change']) els.startScreen.addEventListener(type, refreshLevels);
  els.subjectInput.addEventListener('input', () => {
    const last = lastLevelOf(els.subjectInput.value.trim());
    if (last?.level && last.level <= CONFIG.levels.length && last.level !== matchLevel()) applyLevel(last.level);
  });
  levelSettingsOpen = !matchLevel(); // custom settings: show them
  refreshLevels();
}
// The level (1, 2, ...) the start-screen boxes match, or null (custom).
function matchLevel() {
  const i = CONFIG.levels.findIndex((lv) => {
    if (els.taskMode.value !== lv.taskMode || els.releaseMode.value !== lv.releaseMode) return false;
    if (lv.taskMode === 'lateralTouch' && els.sideType.value !== lv.sideType) return false;
    if (lv.sideType === 'blocked' && fieldNumber(els.blockTrials) !== lv.blockTrials) return false;
    if (lv.releaseMode !== 'none') {
      const [lo, hi] = lv.minHoldMs || [0, 0];
      if (fieldNumber(els.minHold) !== lo || fieldNumber(els.minHoldMax) !== hi) return false;
    }
    return true;
  });
  return i < 0 ? null : i + 1;
}
function applyLevel(n) {
  const lv = CONFIG.levels[n - 1];
  els.taskMode.value = lv.taskMode;
  els.releaseMode.value = lv.releaseMode;
  if (lv.sideType) els.sideType.value = lv.sideType;
  if (lv.blockTrials) els.blockTrials.value = lv.blockTrials;
  if (lv.minHoldMs) [els.minHold.value, els.minHoldMax.value] = lv.minHoldMs;
  saveSetting(TASK_MODE_KEY, lv.taskMode);
  saveSetting(RELEASE_MODE_KEY, lv.releaseMode);
  loadItiFields(); // each task remembers its own interval
  saveSideFields();
  saveMaxHold();
  showSizeFields();
  refreshPump();
  els.startMsg.textContent = '';
  refreshLevels();
}
function levelDescription(lv) {
  const [lo, hi] = lv.minHoldMs || [0, 0];
  const hold = lv.releaseMode === 'none' ? 'Juice as soon as a finger touches.'
    : `Lift any time after holding at least ${lo === hi ? `${lo} ms` : `${lo}–${hi} ms (new random value each trial)`}.`;
  const where = lv.taskMode !== 'lateralTouch' ? 'Dot in the center.'
    : lv.sideType === 'blocked' ? `Dot switches sides every ${lv.blockTrials} rewarded trials, starting on the left.`
    : lv.sideType === 'random' ? 'Dot on a random side each trial.'
    : `Dot on the ${lv.sideType} half only.`;
  return `${where} ${hold}`;
}
function refreshLevels() {
  const n = matchLevel();
  [...els.levelLadder.children].forEach((b, i) => b.classList.toggle('selected', i + 1 === n));
  els.levelDesc.innerHTML = '';
  const title = document.createElement('b');
  title.textContent = n ? `Level ${n} · ${CONFIG.levels[n - 1].name}` : 'Custom settings';
  els.levelDesc.append(title, ' — ', n ? levelDescription(CONFIG.levels[n - 1]) : 'the boxes below match no level.');
  if (!n) levelSettingsOpen = true;
  els.levelSettings.hidden = !levelSettingsOpen;
  els.levelSettingsBtn.textContent = levelSettingsOpen ? 'Hide settings ▾' : 'Adjust settings ▸';
  showLastLevel();
}
function lastLevelOf(subject) { return subject ? (loadJSON(LAST_LEVEL_KEY) || {})[subject] : null; }
function saveLastLevel(subject, level) {
  const all = loadJSON(LAST_LEVEL_KEY) || {};
  all[subject] = { level, name: level ? CONFIG.levels[level - 1].name : 'Custom settings', iso: new Date().toISOString() };
  saveSetting(LAST_LEVEL_KEY, all);
}
function showLastLevel() {
  const subject = els.subjectInput.value.trim();
  const last = lastLevelOf(subject);
  if (!subject) { els.lastLevel.textContent = ''; return; }
  if (!last) { els.lastLevel.textContent = `Last session: none recorded yet for ${subject}.`; return; }
  const date = new Date(last.iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  els.lastLevel.textContent = `Last session: ${last.level ? `Level ${last.level} · ${last.name}` : last.name} on ${date}`;
}

// ---------- Side of the dot (lateralized touch task) ----------
// 'left' / 'right': the dot is in the middle of that half every trial.
// 'blocked': the first block is on the left; after the set number of
//   REWARDED trials the dot moves to the right for the next block, and so on.
// 'random': each trial's side is drawn 50/50, independently.
// A trial ends with a touch reward; the next trial's side is chosen then, and
// the dot moves there when the inter-trial interval ends. Touches on the other
// half give nothing (counted as wrong-side touches, 'wrongSideBefore').
function loadSideFields() {
  const type = loadSetting(SIDE_TYPE_KEY);
  els.sideType.value = SIDE_TYPES.includes(type) ? type : CONFIG.lateralSideType;
  els.blockTrials.value = loadSetting(BLOCK_TRIALS_KEY) ?? CONFIG.lateralBlockTrials;
  readSideFields();
}
function saveSideFields() {
  const r = readSideFields();
  saveSetting(SIDE_TYPE_KEY, els.sideType.value);
  if (r.blockOk) saveSetting(BLOCK_TRIALS_KEY, String(r.blockTrials));
}
// Returns { ok, type, blockTrials, blockOk, message }.
function readSideFields() {
  const type = els.sideType.value;
  const n = fieldNumber(els.blockTrials);
  const blockOk = Number.isInteger(n) && n >= 1 && n <= 1000;
  const ok = type !== 'blocked' || blockOk;
  els.blockTrialsBox.hidden = type !== 'blocked';
  const message = type === 'left' ? 'The dot is on the left half every trial; only touches on the left half pay.'
    : type === 'right' ? 'The dot is on the right half every trial; only touches on the right half pay.'
    : type === 'random' ? 'Each trial the dot is on the left or right half at random (50/50); only touches on that half pay.'
    : !blockOk ? 'Block: enter a whole number of trials from 1 to 1000.'
    : `Left for ${n} rewarded trial${n === 1 ? '' : 's'}, then right for ${n}, and so on; only touches on the dot's half pay.`;
  els.sideNote.textContent = message;
  return { ok, type, blockOk, blockTrials: blockOk ? n : CONFIG.lateralBlockTrials, message };
}

// During a lateralized session: which half the dot is on, and the block count.
let dotSide = null;        // 'left' | 'right' (null in the other tasks)
let blockRewards = 0;      // blocked: rewarded trials so far in this block
let nextDotSide = null;    // side chosen for the next trial, applied when the interval ends
function firstDotSide() {
  blockRewards = 0;
  nextDotSide = null;
  if (session.sideType === 'right') return 'right';
  if (session.sideType === 'random') return Math.random() < 0.5 ? 'left' : 'right';
  return 'left'; // 'left', and 'blocked' starts on the left
}
// After a touch reward: pick the side of the next trial.
function chooseNextSide() {
  if (session.sideType === 'random') return Math.random() < 0.5 ? 'left' : 'right';
  if (session.sideType === 'blocked') {
    blockRewards++;
    if (blockRewards >= session.blockTrials) { blockRewards = 0; return dotSide === 'left' ? 'right' : 'left'; }
  }
  return dotSide;
}
// The dot's center (CSS px from the left): the middle of the screen, or of its half.
function dotCenterX() {
  const w = window.innerWidth;
  return dotSide === 'left' ? w / 4 : dotSide === 'right' ? 3 * w / 4 : w / 2;
}
// Lateralized task: is this touch on the dot's half? (The left half is x < width / 2.)
function onDotSide(e) { return (e.clientX < window.innerWidth / 2) === (dotSide === 'left'); }

// ---------- Dot opacity: before a touch and during the interval ----------
// (Touch tasks: touch anywhere and touch the cue dot.)
function loadItiOpacity() {
  els.itiOpacity.value = loadSetting(ITI_OPACITY_KEY) ?? CONFIG.cueItiOpacityPct;
  els.preTouchOpacity.value = loadSetting(PRE_TOUCH_OPACITY_KEY) ?? CONFIG.cuePreTouchOpacityPct;
  readItiOpacity();
}
function saveItiOpacity() {
  const r = readItiOpacity();
  if (!r.ok) return;
  saveSetting(ITI_OPACITY_KEY, String(r.pct));
  saveSetting(PRE_TOUCH_OPACITY_KEY, String(r.prePct));
}
// Check both boxes. Returns { ok, pct (interval), prePct (before a touch), message }.
function readItiOpacity() {
  const pctOk = (v) => Number.isFinite(v) && v >= 0 && v <= 100;
  const v = fieldNumber(els.itiOpacity), pre = fieldNumber(els.preTouchOpacity);
  const ok = pctOk(v) && pctOk(pre);
  const held = els.taskMode.value === 'cueDotTouch' || els.releaseMode.value !== 'none'; // juice on release
  const message = !ok ? 'Dot opacity: enter numbers from 0 to 100.'
    : `The dot is ${pre}% opaque until touched, ${held ? '100% while held, ' : ''}then ${v}% during the interval.`;
  els.itiOpacityNote.textContent = message;
  return { ok, pct: pctOk(v) ? Math.round(v) : CONFIG.cueItiOpacityPct,
    prePct: pctOk(pre) ? Math.round(pre) : CONFIG.cuePreTouchOpacityPct, message };
}

function loadItiFields() {
  const saved = loadJSON(itiKey(els.taskMode.value));
  const ms = Array.isArray(saved) && saved.length === 2 ? saved : CONFIG.itiMs;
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
  } else if (lo < 1) {
    message = 'Under 1 s makes Bluetooth reward failures more likely.';
  } else {
    message = lo === hi ? `Fixed ${lo} s after each trial.` : `Random ${lo}–${hi} s after each trial.`;
  }
  els.itiNote.textContent = message;
  return { ok, ms: ok ? [Math.round(lo * 1000), Math.round(hi * 1000)] : null, message };
}

// ---------- Dot sizes (set on the start screen, in pixels across) ----------
// The waiting and the big size, and the hit radius (touch-the-cue-dot task).
// All are remembered on the tablet and saved with each session.

function loadSizeFields() {
  const s = { cueSmall: 2 * CONFIG.cueSmallRadiusPx, cueBig: 2 * CONFIG.cueBigRadiusPx, cueHit: CONFIG.cueHitRadiusPx };
  Object.assign(s, loadJSON(SIZES_KEY));
  els.cueSmall.value = s.cueSmall;
  els.cueBig.value = s.cueBig;
  els.cueHit.value = s.cueHit;
  showSizeFields();
}

function showSizeFields() {
  els.cueHitRow.hidden = els.taskMode.value !== 'cueDotTouch';
  els.releaseRow.hidden = !isAnywhereMode(els.taskMode.value);
  els.sideRow.hidden = els.taskMode.value !== 'lateralTouch';
  els.maxHoldBox.hidden = !quickReleaseChosen();
  els.minHoldBox.hidden = els.releaseSettleBox.hidden = !releaseChosen();
  els.itiOpacityRow.hidden = !isTouchCueMode(els.taskMode.value);
  els.preTouchOpacityBox.hidden = !isTouchCueMode(els.taskMode.value);
  readMaxHold();
  readItiOpacity();
  readSizes();
}

function saveSizeFields() {
  const r = readSizes();
  if (r.ok) saveSetting(SIZES_KEY, r.sizes);
}

// ---------- Dot color (set on the start screen) ----------
// One color for all the tasks, remembered on the tablet (stored as
// { cue: color }, as before) and saved with each session.

function loadColorFields() {
  const saved = loadJSON(COLORS_KEY) || {};
  if (HEX_COLOR.test(saved.cue || '')) dotColor = saved.cue.toLowerCase();
  els.dotColor.value = dotColor;
}

function setDotColor(color) {
  if (!HEX_COLOR.test(color)) return;
  dotColor = color.toLowerCase();
  els.dotColor.value = dotColor;
  saveSetting(COLORS_KEY, { cue: dotColor });
}

// Check the size boxes. Returns { ok, sizes: { cueSmall, cueBig, cueHit } (px), message }.
function readSizes() {
  const sizes = { cueSmall: fieldNumber(els.cueSmall), cueBig: fieldNumber(els.cueBig), cueHit: fieldNumber(els.cueHit) };
  const good = (v) => Number.isFinite(v) && v >= 10 && v <= 3000;
  const goodHit = (v) => Number.isFinite(v) && v >= 5 && v <= 3000;
  const mode = els.taskMode.value;
  let ok = true, message = '';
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
  els.sizeNote.textContent = message;
  // An invalid hit radius doesn't block the other tasks: fall back to the default.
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
  if (releaseChosen() && !holdCheck.ok) { els.startMsg.textContent = holdCheck.message; return; }
  saveMaxHold();
  const sideCheck = readSideFields();
  const lateral = els.taskMode.value === 'lateralTouch';
  if (lateral && !sideCheck.ok) { els.startMsg.textContent = sideCheck.message; return; }
  if (lateral) saveSideFields();
  const opacityCheck = readItiOpacity();
  if (isTouchCueMode(els.taskMode.value) && !opacityCheck.ok) { els.startMsg.textContent = opacityCheck.message; return; }
  saveItiOpacity();
  saveSizeFields();
  if (rewardMode === 'juice') {
    const problem = juiceProblem();
    if (problem) { els.startMsg.textContent = problem; return; }
  }
  saveSetting('lastSubject', subject);
  const levelNum = matchLevel();
  if (rewardMode === 'juice') saveLastLevel(subject, levelNum);

  // These must run right inside the tap (browsers require a user gesture
  // for fullscreen), so they come before any "await".
  enterFullscreen();
  requestWakeLock();
  armBackTrap();

  // The session "anchor": both clocks read back to back at the start.
  const wall = Date.now();
  const perf = performance.now();

  session = {
    sessionId: `${subject}_${compactIso(wall)}`,
    subject,
    appVersion: CONFIG.appVersion,
    level: levelNum,                    // training level (1, 2, ...) or null for custom settings
    levelName: levelNum ? CONFIG.levels[levelNum - 1].name : 'Custom',
    taskMode: els.taskMode.value,       // 'touchAnywhere', 'lateralTouch', 'buttonCue' or 'cueDotTouch'
    touchTrace: els.touchTrace.checked, // touch trace recorded this session?
    sideType: lateral ? sideCheck.type : null,             // lateralized task: 'left', 'right', 'blocked' or 'random'
    blockTrials: lateral && sideCheck.type === 'blocked' ? sideCheck.blockTrials : null, // blocked: rewarded trials per block
    releaseMode: isAnywhereMode(els.taskMode.value) ? els.releaseMode.value : null, // 'none', 'quick' or 'any'
    quickRelease: quickReleaseChosen(), // touch-anywhere task: juice only on a quick release
    itiMs: iti.ms,                      // inter-trial interval used [min, max] ms
    cueSmallDiameterPx: sizeCheck.sizes.cueSmall, // the dot while waiting
    dotColor,                           // dot color used
    cueBigDiameterPx: sizeCheck.sizes.cueBig,     // the dot while juice flows
    cueHitRadiusPx: sizeCheck.sizes.cueHit,       // touch-the-cue-dot task
    maxHoldMs: quickReleaseChosen() ? holdCheck.ms : null, // quick release: release window
    minHoldMs: releaseChosen() ? holdCheck.minMs : null,   // quick/any release: minimum hold, lowest
    minHoldMaxMs: releaseChosen() ? holdCheck.minMaxMs : null, // quick/any release: minimum hold, highest (each hold draws between the two)
    releaseSettleMs: releaseChosen() ? holdCheck.settleMs : null, // quick/any release: stay-lifted time
    cueItiOpacityPct: opacityCheck.pct,           // touch-cue tasks: dot opacity during the interval
    cuePreTouchOpacityPct: isTouchCueMode(els.taskMode.value) ? opacityCheck.prePct : null, // touch-cue tasks: before a touch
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
  wrongSideCount = 0;
  dotSide = lateral ? firstDotSide() : null;

  await saveSession();
  logEvent('sessionStart', `${session.taskMode}, ${rewardMode}`);

  els.startMsg.textContent = '';
  els.haltMsg.hidden = true;
  els.startScreen.hidden = true;
  els.arena.hidden = false;
  els.cornerTL.hidden = false;
  els.cornerTR.hidden = false;

  startCueWaiting();
}

// reason: why the task ended it by itself (omitted when the experimenter did).
async function endSession(reason) {
  if (!session) return;
  pauseTask();
  stopAutoRecovery();
  session.endWallMs = Date.now();
  session.endPerfMs = performance.now();
  session.endIso = new Date(session.endWallMs).toISOString();
  if (reason) session.endReason = reason;
  logEvent('sessionEnd', reason);
  await saveSession();
  flushTouches();
  const summary = sessionSummary();
  session = null;
  dotSide = nextDotSide = null;

  disarmBackTrap();
  releaseWakeLock();
  exitFullscreen();
  els.arena.hidden = true;
  els.cornerTL.hidden = true;
  els.cornerTR.hidden = true;
  els.startScreen.hidden = false;
  els.haltMsg.hidden = true;
  els.startMsg.textContent = (reason ? `Session ended and saved: ${reason}.` : 'Session ended and saved.') + ' ' + summary;
  showLastLevel();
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
// TRIALS
// =============================================================================

function setArenaColor(color) { els.arena.style.background = color; }

// Quick/any-release touch-anywhere task: the finger being timed (null if none).
// While a lift is waiting out the stay-lifted time, heldTouch.lift holds it.
let heldTouch = null;
function clearHeldTouch() {
  if (heldTouch) clearTimeout(heldTouch.settleTimer);
  heldTouch = null;
}

// Quick/any-release: when the timed finger lifts, reward it, unless it was
// held less than the minimum ('holdTooShort') or, for quick release, longer
// than the window ('holdTooLong'). A cancelled touch (e.g. the system took
// over the gesture) gives nothing: too long for quick release, a
// 'touchCancelled' trial otherwise.
function onTouchRelease(e) {
  if (!heldTouch || heldTouch.lift || e.pointerId !== heldTouch.pointerId) return;
  // Stay-lifted time: wait before judging; a touch meanwhile continues the hold.
  const settle = session?.releaseSettleMs || 0;
  if (e.type === 'pointerup' && settle > 0 && isAnywhereMode(session.taskMode)) {
    const h = heldTouch;
    h.lift = { type: e.type, timeStamp: e.timeStamp };
    h.settleTimer = setTimeout(() => { if (heldTouch === h) judgeRelease(h.lift); }, settle);
    return;
  }
  judgeRelease(e);
}
// A touch during the stay-lifted time: the same hold goes on (returns true).
function continueHold(e) {
  if (!heldTouch || !heldTouch.lift) return false;
  clearTimeout(heldTouch.settleTimer);
  heldTouch.lift = null;
  heldTouch.pointerId = e.pointerId;
  heldTouch.reTouches++;
  return true;
}
// Decide the outcome of the timed finger's release (e: the lift or cancel).
function judgeRelease(e) {
  const h = heldTouch;
  clearHeldTouch();
  if (!needsRelease() || state !== 'cue') return;
  if (cueTrial) { cueTrial.touchesDuringCue++; return; } // a hand reward started meanwhile: don't judge it
  const holdMs = e.timeStamp - h.timeStamp;
  const quick = isQuickRelease();
  const outcome = e.type === 'pointercancel' ? (quick ? 'holdTooLong' : 'touchCancelled')
    : holdMs < h.minHoldMs ? 'holdTooShort'
    : quick && holdMs > session.maxHoldMs ? 'holdTooLong'
    : null;
  if (!outcome) touchReward(h, h.distPx, { holdMs, releasePerfMs: e.timeStamp, reTouches: h.reTouches, minHoldMs: h.minHoldMs });
  else saveUnrewardedHold(h, e, holdMs, outcome);
  showDotOpacity(); // touch the cue dot: back to the pre-touch opacity unless it grew
}
els.arena.addEventListener('pointerup', onTouchRelease);
els.arena.addEventListener('pointercancel', onTouchRelease);

const UNREWARDED_STATUS = {
  holdTooLong: 'none (held too long)',
  holdTooShort: 'none (held too short)',
  touchCancelled: 'none (touch cancelled by the system)',
};
function saveUnrewardedHold(h, e, holdMs, outcome) {
  const quick = isQuickRelease();
  if (outcome in counts) counts[outcome]++;
  counts.miss++;
  trialNum++;
  const wall = Date.now(), perf = performance.now();
  saveTrial({
    sessionId: session.sessionId, subject: session.subject, trialNum,
    taskMode: session.taskMode, outcome, rewardMode: session.rewardMode,
    rewardSource: 'touch', rewardStatus: UNREWARDED_STATUS[outcome],
    trialStartIso: new Date(wall).toISOString(), trialStartWallMs: wall, trialStartPerfMs: perf,
    wallMinusPerfMs: wall - perf,
    touchX: h.clientX, touchY: h.clientY, touchPerfMs: h.timeStamp, pointerType: h.pointerType,
    touchDistPx: h.distPx ?? null, hitRadiusPx: session.taskMode === 'cueDotTouch' ? session.cueHitRadiusPx : null,
    releasePerfMs: e.timeStamp, releaseType: e.type === 'pointercancel' ? 'cancelled' : 'lifted',
    holdMs, reTouches: h.reTouches, releaseSettleMs: session.releaseSettleMs ?? null, releaseMode: session.releaseMode, quickRelease: quick, maxHoldMs: quick ? session.maxHoldMs : null,
    minHoldMs: session.minHoldMs != null ? h.minHoldMs : null, // this hold's minimum (drawn from the session's range)
    level: session.level,
    ...lateralFields(),
    itiTouchesBefore: itiTouchCount,
    screenW: window.innerWidth, screenH: window.innerHeight,
    exported: 0,
  });
  itiTouchCount = 0;
}

// Start timing a hold; the outcome is decided on release (onTouchRelease).
// Each hold draws its own minimum, uniformly between the session's lowest and
// highest (touch anywhere and lateralized only; 0 otherwise).
function holdTouch(e, distPx) {
  heldTouch = { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY, timeStamp: e.timeStamp, pointerType: e.pointerType, distPx,
    reTouches: 0, lift: null, settleTimer: null, minHoldMs: drawMinHold() };
}
function drawMinHold() {
  if (!isAnywhereMode(session.taskMode) || session.minHoldMs == null) return 0;
  const lo = session.minHoldMs, hi = session.minHoldMaxMs ?? lo;
  return Math.round(lo + Math.random() * (hi - lo));
}

// ---------- Touch trace ----------
// Unless switched off on the start screen (session.touchTrace), every touch
// down, move, up and cancel on the task area during a session is saved to the 'touches' store (exported as <prefix>_touches.csv): position,
// contact size and pressure, and what the task was doing. Moves include the
// browser's in-between samples (coalesced events). Samples are written in
// batches about once a second, and when the session ends.
let touchBuffer = [];
let touchFlushTimer = null;
const TOUCH_PHASES = { pointerdown: 'down', pointermove: 'move', pointerup: 'up', pointercancel: 'cancel' };
function recordTouch(e) {
  if (!session || !session.touchTrace) return; // switched off on the start screen
  const samples = (e.type === 'pointermove' && e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];
  const wallMinusPerf = Date.now() - performance.now();
  const r1 = (v) => Math.round(v * 10) / 10;
  for (const p of samples) {
    touchBuffer.push({
      sessionId: session.sessionId, subject: session.subject,
      trialsSoFar: trialNum,             // trials saved before this sample
      phase: TOUCH_PHASES[e.type], pointerId: p.pointerId, pointerType: p.pointerType,
      x: r1(p.clientX), y: r1(p.clientY), // CSS pixels from the top-left corner
      perfMs: r1(p.timeStamp), wallMs: Math.round(p.timeStamp + wallMinusPerf),
      width: r1(p.width), height: r1(p.height), pressure: Math.round(p.pressure * 1000) / 1000, // contact size (px) and pressure (0-1)
      taskState: state, dotBig: cueTrial ? 1 : 0, timedHold: heldTouch ? 1 : 0,
      dotSide: dotSide,                  // lateralized task: the half the dot is on (null otherwise)
      exported: 0,
    });
  }
  if (!touchFlushTimer) touchFlushTimer = setTimeout(flushTouches, 1000);
}
async function flushTouches() {
  clearTimeout(touchFlushTimer);
  touchFlushTimer = null;
  if (!touchBuffer.length) return;
  const batch = touchBuffer;
  touchBuffer = [];
  try { await dbAddMany('touches', batch); }
  catch (err) { if (counts) counts.saveErrors++; console.error('Touch trace save failed', err); }
}
// Capture phase: recorded before the task reacts to the touch.
for (const type of Object.keys(TOUCH_PHASES)) els.arena.addEventListener(type, recordTouch, true);

// Every touch on the task area comes here.
els.arena.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (state === 'cue') {
    if (continueHold(e)) return;                      // the screen lost the finger for a moment
    // Can this touch start a trial? (Not during the interval, nor while a finger is timed.)
    const open = performance.now() >= touchLockedUntil && !heldTouch;
    if (cueTrial) cueTrial.touchesDuringCue++;       // dot already big: just count it
    else if (session.taskMode === 'cueDotTouch' && open) {
      // Only a touch within the hit radius of the dot's center counts. It
      // brings the dot to full opacity; juice comes on release (above).
      const d = Math.hypot(e.clientX - window.innerWidth / 2, e.clientY - window.innerHeight / 2);
      if (d <= session.cueHitRadiusPx) { holdTouch(e, d); showDotOpacity(); }
      else { cueMissCount++; counts.miss++; }
    }
    else if (session.taskMode === 'lateralTouch' && open && !onDotSide(e)) {
      wrongSideCount++; counts.wrongSide++; counts.miss++; // the other half: nothing
    }
    else if (needsRelease() && open) { holdTouch(e); startHoldRamp(); }
    else if (isAnywhereMode(session.taskMode) && !needsRelease() && performance.now() >= touchLockedUntil) touchReward(e); // (a 2nd finger may pay too, as before)
    else itiTouchCount++;                             // button-cue task, during the interval, or a 2nd finger
  }
});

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

// A message under the pump controls.
function pumpNote(msg) { els.pumpNote.hidden = false; els.pumpNote.textContent = msg; }

// Stop the pump if it is connected; never throws.
function stopPumpQuietly() {
  if (link.device?.gatt.connected) runner.stop().catch(() => {});
}

// =============================================================================
// PUMP CONTROLS (shared by the start screen and the panel)
// =============================================================================

// There is one set of pump controls; move it into whichever screen is showing.
function placePumpBox(slot) { slot.appendChild(els.pumpBox); refreshPump(); }

// requestDevice (the Bluetooth chooser) must run directly inside the tap.
els.connectBtn.addEventListener('click', () => { link.connect(); });
els.disconnectBtn.addEventListener('click', () => link.disconnect());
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

// ---------- Fill / empty pump (touch tasks) ----------
// One run of the fill/empty mL at the fill/empty speed (under the pump box's
// "Adjust settings"; remembered, first-time values in config.js), to fill the line or
// run it out. Then the Arduino goes back to the speed typed in the box, so
// rewards keep using the task's own mL per hit and pump speed. Stop pump ends
// it early. Not a reward: logged as a 'pumpFill' event only.
function fillSpeedPct() {
  const v = fieldNumber(els.fillSpeed);
  return Number.isInteger(v) && v >= 10 && v <= 100 ? v : null;
}
function fillMl() { return fieldNumber(els.fillMl); }
function fillPlanPreview() {
  const pct = fillSpeedPct();
  if (pct === null) throw new Error('Fill/empty speed: enter a whole number from 10 to 100.');
  if (!Number.isFinite(fillMl())) throw new Error('Fill/empty: enter the mL.');
  return pulsePlan(fillMl(), speedSupported === false ? 100 : pct);
}
els.fillSettingsBtn.addEventListener('click', () => {
  els.fillSettings.hidden = !els.fillSettings.hidden;
  els.fillSettingsBtn.textContent = els.fillSettings.hidden ? 'Adjust settings ▸' : 'Hide settings ▾';
});
els.fillSpeed.addEventListener('input', () => { if (fillSpeedPct() !== null) saveSetting(FILL_SPEED_KEY, els.fillSpeed.value); refreshPump(); });
els.fillMl.addEventListener('input', () => { if (Number.isFinite(fillMl())) saveSetting(FILL_ML_KEY, els.fillMl.value); refreshPump(); });

els.fillPumpBtn.addEventListener('click', async () => {
  const note = pumpNote;
  if (fillPulse || manualPulse || !pumpReady()) { note('Fill/empty skipped: the pump is busy or not connected.'); return; }
  let plan;
  let status = 'delivered';
  let finish;
  fillPulse = new Promise((resolve) => { finish = resolve; }); // blocks other rewards meanwhile
  refreshPump();
  try {
    const want = fillSpeedPct();
    fillPlanPreview(); // checks the boxes before touching the speed
    await applySpeed(want);
    // Older firmware runs at full speed whatever we ask.
    plan = pulsePlan(fillMl(), speedSupported ? deviceSpeedPct : 100);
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

// A touch reward (touch tasks): juice (mL per hit) and the dot grows.
// dist: touch the cue dot, distance from its center; hold: release tasks, the hold.
async function touchReward(e, dist, hold) {
  const touch = { touchX: e.clientX, touchY: e.clientY, touchPerfMs: e.timeStamp, pointerType: e.pointerType,
    touchDistPx: dist ?? null, holdMs: hold?.holdMs ?? null, releasePerfMs: hold?.releasePerfMs ?? null, reTouches: hold?.reTouches ?? null,
    minHoldMs: hold?.minHoldMs ?? null };
  touchLockedUntil = Infinity; // no second touch reward until this one has finished
  counts.hit++;
  if (session.rewardMode !== 'juice') { // practice: grow the dot, no juice
    cueJuiceStarted('touch', null, null, touch);
    cueJuiceEnded('practice');
    return;
  }
  await giveManualReward('touch', touch);
  if (!cueTrial && touchLockedUntil === Infinity) { touchLockedUntil = 0; showDotOpacity(); } // (reward was skipped)
}

// One reward of the current mL per hit (a touch, a key, the panel button).
// Skipped (and logged) if the pump isn't ready or a reward is already
// running: rewards never queue up.
async function giveManualReward(source, touch) {
  const note = pumpNote;
  if (manualPulse || fillPulse || !pumpReady()) {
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

  // Reward settings: notes only when something needs fixing.
  let planOK = false;
  try {
    pulsePlan(Number(els.rewardMl.value), previewSpeedPct());
    planOK = els.rewardMl.value !== '' && desiredSpeedPct() !== null;
    els.dosePreview.textContent = els.rewardMl.value === '' ? 'Enter the mL per hit.' : '';
  } catch (e) {
    els.dosePreview.textContent = e.message;
  }
  els.speedNote.textContent = desiredSpeedPct() === null ? 'Pump speed: enter a whole number from 10 to 100.'
    : connected && speedSupported === false ? 'Speed control not available on this Arduino: upload the v4 firmware. Running at full speed.'
    : '';
  els.giveRewardBtn.disabled = !pumpReady() || !planOK;
  els.stopPumpBtn.disabled = !connected;
  els.startJuiceBtn.disabled = !pumpReady() || !planOK || !!fillPulse;

  // Fill/empty button and its settings: touch tasks only, between sessions.
  els.fillRow.hidden = els.fillPumpBtn.hidden = !isTouchCueMode(els.taskMode.value);
  let fillOK = false;
  try {
    fillPlanPreview();
    fillOK = true;
    els.fillNote.textContent = fillPulse ? 'running…' : '';
  } catch (e) { els.fillNote.textContent = e.message; }
  els.fillPumpBtn.disabled = !pumpReady() || !fillOK || !!fillPulse || !!manualPulse || !!session;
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
let wrongSideCount = 0;   // lateralized task: touches on the other half since the last reward
// Lateralized task: the side fields of a trial record (null in the other tasks).
function lateralFields() {
  const lat = session.taskMode === 'lateralTouch';
  return {
    sideType: lat ? session.sideType : null,
    blockTrials: lat ? session.blockTrials : null,
    dotSide: lat ? dotSide : null,                      // the half the dot was on
    dotCenterX: lat ? Math.round(dotCenterX()) : null,  // its center (CSS px from the left)
    wrongSideBefore: lat ? wrongSideCount : null,       // touches on the other half since the last reward
  };
}
let cueShrinkTimer = null;
let cueItiTimer = null;   // touch-cue tasks: ends the faded dot of the inter-trial interval

// The dot's opacity: full while big or held; session.cueItiOpacityPct during
// the interval; otherwise session.cuePreTouchOpacityPct while waiting for a
// touch (touch tasks) or full.
let dotRamp = null; // the fade-in during the minimum hold (a Web Animation), or null
function showDotOpacity() {
  if (dotRamp) { dotRamp.cancel(); dotRamp = null; }
  let pct = 100;
  if (session && !cueTrial && !heldTouch && touchLockedUntil !== Infinity) { // (Infinity: a touch reward is starting)
    if (cueItiTimer) pct = session.cueItiOpacityPct ?? 100;
    else if (isTouchCueMode(session.taskMode)) pct = session.cuePreTouchOpacityPct ?? 100;
  }
  els.dot.style.opacity = pct >= 100 ? '' : String(pct / 100);
}
// Quick/any release with a minimum hold: when the timed finger touches down,
// fade the dot in from the pre-touch opacity to 100% over the minimum hold,
// so it is fully opaque exactly when a lift would pay.
function startHoldRamp() {
  showDotOpacity(); // full opacity is the end state (and the fallback)
  const min = heldTouch?.minHoldMs || 0; // this hold's minimum
  const from = (session.cuePreTouchOpacityPct ?? 100) / 100;
  if (min <= 0 || from >= 1 || !els.dot.animate) return;
  dotRamp = els.dot.animate([{ opacity: from }, { opacity: 1 }], { duration: min, easing: 'linear', fill: 'forwards' });
}
// Touch-cue tasks: the interval (ms) while touches don't pay. ms <= 0 = none.
function showCueIti(ms) {
  clearTimeout(cueItiTimer);
  cueItiTimer = ms > 0 ? setTimeout(endCueIti, ms) : null;
  if (!cueItiTimer) moveToNextSide();
  showDotOpacity();
}
function endCueIti() {
  clearTimeout(cueItiTimer);
  cueItiTimer = null;
  moveToNextSide();
  showDotOpacity();
}
// Lateralized task: the interval is over, so the next trial's dot appears on its side.
function moveToNextSide() {
  if (!nextDotSide) return;
  dotSide = nextDotSide;
  nextDotSide = null;
  if (session) els.dot.style.left = `${dotCenterX() - session.cueBigDiameterPx / 2}px`;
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
  els.dot.style.left = `${dotCenterX() - r}px`;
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
  if (!session || state !== 'cue') return;
  const anywhere = isAnywhereMode(session.taskMode); // touch anywhere or lateralized: release settings apply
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
    holdMs: touch?.holdMs ?? null,               // quick/any release: how long the finger was down
    reTouches: touch?.reTouches ?? null,         // quick/any release: brief lifts merged into the hold
    releaseSettleMs: anywhere ? (session.releaseSettleMs ?? null) : null,
    releasePerfMs: touch?.releasePerfMs ?? null, // quick/any release: when it was lifted
    releaseMode: anywhere ? session.releaseMode : null,
    quickRelease: anywhere ? session.quickRelease : null,
    maxHoldMs: isQuickRelease() ? session.maxHoldMs : null,
    minHoldMs: anywhere && session.minHoldMs != null ? (touch?.minHoldMs ?? null) : null, // touch rewards: this hold's minimum
    level: session.level,
    hitRadiusPx: session.taskMode === 'cueDotTouch' ? session.cueHitRadiusPx : null,
    missesBefore: session.taskMode === 'cueDotTouch' ? cueMissCount : null, // touches outside the hit radius since the last reward
    ...lateralFields(),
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
  wrongSideCount = 0;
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
    if (session.taskMode === 'lateralTouch' && t.outcome === 'touchJuice') nextDotSide = chooseNextSide();
    if (state === 'cue') showCueIti(itiMs);
  }
  saveTrial(t);
}

// Pause: stop everything (including the pump) and wait.
function pauseTask() {
  clearHeldTouch();                                 // a hold in progress is not judged
  if (cueTrial) { if (!cueTrial.rewardStatus) cueTrial.rewardStatus = 'interrupted (task paused)'; finishCueTrial(); }
  endCueIti();
  els.dot.hidden = true;
  setArenaColor(CONFIG.backgroundColor);
  stopPumpQuietly();
  if (session) state = 'paused';
  refreshPump();
}

// Halt: the task stopped ITSELF (pump problem, app hidden). It stays on a
// black screen with a dim note, and does NOT open the panel, so the monkey
// can't press panel buttons. The experimenter ends the session with the
// corner taps, fixes the problem on the start screen, and starts a new one.
// For a lost pump with CONFIG.autoRecover on, the task instead reconnects
// and resumes by itself (see AUTOMATIC RECOVERY below).
function haltTask(reason, pumpLost) {
  pauseTask();
  logEvent('taskHalted', reason);
  const recover = pumpLost && CONFIG.autoRecover && rememberedDevice;
  els.haltMsg.textContent = recover
    ? `Paused: ${reason} Reconnecting to the pump automatically…`
    : `Paused: ${reason} Experimenter: tap corners top-left, top-right, top-left to end the session.`;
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
    if (!session || state !== 'paused') return;
    if (session.rewardMode === 'juice' && juiceProblem()) return;
    logEvent('autoResumed');
    resumeTask();
  }, 1000);
}

// After an automatic reconnection (the only way a paused session resumes).
function resumeTask() {
  if (!session) return;
  logEvent('taskResumed');
  els.haltMsg.hidden = true;
  enterFullscreen();
  requestWakeLock();
  startCueWaiting();
}

// =============================================================================
// HIDDEN GESTURE: top-left, top-right, top-left within adminTapWindowMs
// ends the session and returns to the start screen (before v0.14.1 it opened
// the experimenter panel).
// =============================================================================
let cornerTaps = [];
function onCornerTap(corner, e) {
  e.preventDefault();
  e.stopPropagation();
  const now = performance.now();
  cornerTaps = cornerTaps.filter((c) => now - c.t < CONFIG.adminTapWindowMs);
  cornerTaps.push({ corner, t: now });
  const lastThree = cornerTaps.slice(-3).map((c) => c.corner).join(',');
  if (lastThree === 'TL,TR,TL') { cornerTaps = []; endSession('the experimenter tapped the corners'); }
}
els.cornerTL.addEventListener('pointerdown', (e) => onCornerTap('TL', e));
els.cornerTR.addEventListener('pointerdown', (e) => onCornerTap('TR', e));

// =============================================================================
// EXPERIMENTER PANEL
// =============================================================================
// Opened from the start screen only (between sessions).
els.startAdminBtn.addEventListener('click', openAdmin);
els.closeAdminBtn.addEventListener('click', closeAdmin);

function openAdmin() {
  placePumpBox(els.pumpSlotAdmin);
  els.admin.hidden = false;
  els.adminMsg.textContent = '';
  els.clockMsg.textContent = '';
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
      : `Saved to Downloads: ${r.files.join(', ')} (${r.nTrials} trials, ${r.nSessions} sessions, ${r.nClockChecks} clock checks, ${r.nTouches} touch samples). Check all ${r.files.length} files are there before clearing.`;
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
    els.adminMsg.textContent = `Cleared ${r.nTrials} trials, ${r.nSessions} sessions, ${r.nClockChecks} clock checks, ${r.nEvents} events, ${r.nTouches} touch samples.`;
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
  const [nTrials, nUnexported, nSessions, nChecks, nTouches] = await Promise.all([
    dbCount('trials'), dbCount('trials', 0), dbCount('sessions'), dbCount('clockChecks'), dbCount('touches'),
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
  return { nTrials, nUnexported, nSessions, nChecks, nTouches, used, quota, persisted, lastExport, offline, installed };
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

// One line of counts for a session (shown on the start screen when it ends).
function sessionSummary() {
  const c = counts;
  return `${session.level ? `Level ${session.level} (${session.levelName}), ` : ''}${TASK_NAMES[session.taskMode] || session.taskMode}${session.sideType ? ', ' + session.sideType : ''}` +
    `${session.quickRelease ? ', quick release' : session.releaseMode === 'any' ? ', any release' : ''}, ${session.rewardMode === 'juice' ? 'juice' : 'practice'}: ` +
    `${trialNum} trials, ${c.hit} touch rewards, ${c.miss} misses` +
    (session.quickRelease ? `, held too long ${c.holdTooLong}` : '') +
    (session.minHoldMaxMs ? `, held too short ${c.holdTooShort}` : '') +
    (session.taskMode === 'lateralTouch' ? `, wrong side ${c.wrongSide}` : '') +
    `; juice delivered ${c.rewardsDelivered} (+${c.manualRewards} manual, +${c.physicalRewards} physical button)` +
    (c.rewardFailures ? `, ${c.rewardFailures} reward failures` : '') +
    (c.saveErrors ? `. ${c.saveErrors} SAVE ERRORS: export now` : '') + '.';
}

async function refreshAdminStatus() {
  try {
    const s = await storageSummary();
    els.adminStatus.innerHTML =
      `<b>Stored on tablet:</b> ${s.nTrials} trials (${s.nUnexported} not exported), ${s.nSessions} sessions, ${s.nChecks} clock checks, ${s.nTouches} touch samples<br>` +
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
