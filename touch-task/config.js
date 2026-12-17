// =============================================================================
// config.js — TASK SETTINGS
// -----------------------------------------------------------------------------
// This is the file you will edit most often. Every number that controls the
// task lives here, so you never have to dig through the task logic to change
// a timing or a size.
//
// All sizes are in CSS pixels (the browser's "logical" pixels, not physical
// screen pixels). The session record also saves window.devicePixelRatio, so
// you can convert to physical pixels later if you need to.
//
// All times are in milliseconds (ms).
//
// IMPORTANT: after you change ANY file, also bump CACHE_VERSION in sw.js,
// or the tablet will keep running the old cached copy. (See README.)
// =============================================================================

const CONFIG = {
  // Shown on the start screen and saved with every session, so you always
  // know which version of the task produced a given data file.
  // Keep this in step with CACHE_VERSION in sw.js.
  appVersion: '0.15.1',

  // ---------------- Which task ----------------
  // Chosen on the start screen; this is only the choice used the very first
  // time. The choice is remembered on the tablet and saved with each session.
  // In all three, a small dot sits in the middle of a black screen and grows
  // big while juice flows (also for juice given by hand: the physical button,
  // the volume keys, or the panel button).
  //   'touchAnywhere' — a touch anywhere gives juice. Its Release option (start
  //                screen): no release needed (juice on the touch), or quick
  //                release (juice when the finger is lifted within the release
  //                window; longer holds give nothing, to discourage holding)
  //   'buttonCue'— touches give no juice and are only counted; juice by hand
  //   'cueDotTouch' — only a touch ON the dot (within the hit radius, set on
  //                the start screen) gives juice
  defaultTaskMode: 'touchAnywhere',

  // ---------------- Training levels ----------------
  // The numbered tiles on the start screen. Tapping one sets the task, the
  // release option, the side of the dot and the minimum hold to these values
  // (the other settings — interval, sizes, opacity, color — stay as they are).
  // minHoldMs: [lowest, highest] ms; each hold draws its own minimum uniformly
  // between the two (the same number twice = a fixed minimum). Any release:
  // the finger may be lifted any time after the minimum. Changing a level's
  // settings by hand gives "Custom settings". Sessions and trials save the
  // level number (null for custom) and name.
  levels: [
    { name: 'Touch',     taskMode: 'touchAnywhere', releaseMode: 'none' },
    { name: 'Tap',       taskMode: 'touchAnywhere', releaseMode: 'any', minHoldMs: [25, 25] },
    { name: 'Hold 1',    taskMode: 'touchAnywhere', releaseMode: 'any', minHoldMs: [100, 150] },
    { name: 'Hold 2',    taskMode: 'touchAnywhere', releaseMode: 'any', minHoldMs: [100, 250] },
    { name: 'Hold 3',    taskMode: 'touchAnywhere', releaseMode: 'any', minHoldMs: [200, 350] },
    { name: 'Left',      taskMode: 'lateralTouch', sideType: 'left',    releaseMode: 'any', minHoldMs: [200, 350] },
    { name: 'Right',     taskMode: 'lateralTouch', sideType: 'right',   releaseMode: 'any', minHoldMs: [200, 350] },
    { name: 'Block L·R', taskMode: 'lateralTouch', sideType: 'blocked', blockTrials: 10, releaseMode: 'any', minHoldMs: [200, 350] },
    { name: 'Rand L·R',  taskMode: 'lateralTouch', sideType: 'random',  releaseMode: 'any', minHoldMs: [200, 350] },
  ],

  // ---------------- The dot ----------------
  cueColor: '#00a651',      // green (default; set on the start screen)
  backgroundColor: '#000000',
  // Touch tasks: the dot's opacity during the inter-trial interval, while
  // touches don't pay, in percent (0 = invisible, 100 = unchanged). It returns
  // to full opacity when touches pay again. (DEFAULT ONLY: set on the start screen.)
  cueItiOpacityPct: 30,
  // Touch tasks: the dot's opacity while it waits for a touch, in percent.
  // A touch that pays on release brings it to 100% until the finger is lifted.
  // (DEFAULT ONLY: set on the start screen.)
  cuePreTouchOpacityPct: 50,
  // (Dot sizes are set on the start screen, in pixels across; these radii are
  // only the first-time defaults. The values used are saved with each session.)
  cueSmallRadiusPx: 40,     // the dot while waiting
  cueBigRadiusPx: 300,      // the dot while juice is flowing
  cueGrowMs: 150,           // how fast it grows and shrinks (animation)
  cueMinBigMs: 600,         // stays big at least this long, even for a short dose
  // Touch-the-cue-dot task: a touch counts if it lands within this distance
  // of the dot's center (default only; set on the start screen).
  cueHitRadiusPx: 80,
  // Touch-anywhere task, quick release: juice only if the finger is lifted
  // within this many ms of touching down (default only; set on the start screen).
  maxHoldMs: 800,
  // Touch-anywhere task, quick and any release: holds shorter than this many
  // ms give nothing (0 = no minimum; default only; set on the start screen).
  minHoldMs: 0,
  // Touch-anywhere task, quick and any release: a lift counts only once the
  // finger has stayed off this many ms; a touch sooner continues the same
  // hold (0 = off; default only; set on the start screen).
  releaseSettleMs: 0,
  // Lateralized touch task (defaults only; set on the start screen): which
  // half the dot is on ('left', 'right', 'blocked' or 'random'), and for
  // 'blocked', how many rewarded trials each block lasts before switching sides.
  // Record the touch trace (every touch sample, exported as _touches.csv)?
  // Default only; the checkbox on the start screen is remembered.
  recordTouchTrace: true,
  lateralSideType: 'blocked',
  lateralBlockTrials: 10,
  // (The two invisible 100 px corner zones for the experimenter panel stay
  // active, so touches in the very top-left/top-right corners do not count.)

  // ---------------- Inter-trial interval ----------------
  // Touch tasks: after each reward, touches are counted (itiTouchesBefore) but
  // give no juice for this long, drawn uniformly between the two values (ms).
  // DEFAULT ONLY: set on the start screen, remembered on the tablet for each
  // task, and saved with each session as itiMs. Keep at least ~1000 ms:
  // rapid back-to-back rewards make Bluetooth reward failures more likely.
  itiMs: [1000, 1000],

  // ---------------- Unattended running ----------------
  // true  = the task recovers from pump problems by itself:
  //   - a reward that fails while the pump stays connected is logged
  //     (rewardStatus 'failed: ...') and the task simply continues;
  //   - if the pump disconnects, the screen goes black, the tablet tries to
  //     reconnect to the same pump every autoReconnectEveryMs, and the task
  //     resumes by itself once it's back. Missed rewards are never replayed.
  //   Opening the experimenter panel hands control back to you (no
  //   automatic resume until you tap Resume).
  // false = the task stops and waits for the experimenter on any pump problem.
  autoRecover: true,
  autoReconnectEveryMs: 5000,

  // ---------------- Updates ----------------
  // While the app is open on Wi-Fi, it looks for a new version this often
  // (and whenever it comes back to the foreground). A new version is
  // downloaded in the background and the app reloads itself to use it, but
  // only on the start screen with the pump disconnected. Otherwise the start
  // screen shows "Update now". Never during a session. 0 = don't look.
  updateCheckMinutes: 5,

  // ---------------- Juice reward ----------------
  // The pump protocol (Bluetooth commands, the fixed 90 mL/min pump rate, and
  // the 0.15–90 mL limits) comes unchanged from the lab's Block Fit game, in
  // ble.mjs and rewards.mjs. The amount per hit is typed into the
  // experimenter panel and remembered on the tablet; this is only the value
  // used the very first time, before anything has been typed.
  defaultRewardMl: 0.3,

  // Pump speed in percent of full power (10–100), for a gentler stream. Set on
  // the start screen / panel; this is only the first-time value. Needs the
  // Eric Pump v4 firmware. At lower speed each reward runs proportionally
  // longer, so the estimated mL per hit stays about the same (the 90 mL/min
  // rate is only measured at full speed, so mL at lower speeds is approximate).
  defaultPumpSpeedPct: 100,

  // ---------------- Fill / empty pump button ----------------
  // The "Fill/empty pump" button (touch tasks only; on the start
  // screen and in the experimenter panel) runs the pump once to fill the line
  // with juice, or to run it out. Its speed and mL are set under the pump
  // box's "Adjust settings" and remembered; these are only the first-time
  // values. It uses them, NOT mL per hit or the
  // pump speed box. When it finishes (or you tap Stop pump), the Arduino goes
  // back to the speed typed in the box, so the task's rewards are unchanged.
  // Logged as a 'pumpFill' event, not as a reward.
  fillPumpMl: 6,            // mL per tap (0.15–90; at 100% speed 6 mL = 4 s run)
  fillPumpSpeedPct: 100,    // 10–100 (needs the v4 firmware below 100)

  // ---------------- Manual juice from buttons ----------------
  // Pressing any of these keys gives one manual reward (the current mL per
  // hit), at any time while the pump is connected, during a session or not.
  // Manual rewards are logged as events and never interrupt a trial reward:
  // if one is already running, the press is ignored and logged as skipped.
  //
  // Volume buttons: some Android browsers never pass these to web pages (the
  // tablet just changes its volume). Check yours: open the experimenter panel
  // and press a volume button; "Last key pressed" shows whether the page saw it.
  //
  // Reliable alternative: a Bluetooth presentation remote or page turner
  // sends keys like PageDown/PageUp or ArrowRight/ArrowLeft, which Chrome
  // always passes on. Add them below, e.g. 'PageDown', 'PageUp'.
  // (Key names are shown under "Last key pressed" in the panel.)
  manualRewardKeys: ['AudioVolumeUp', 'AudioVolumeDown', 'VolumeUp', 'VolumeDown'],
  manualRewardKeyCodes: [174, 175, 182, 183], // older numeric codes for volume keys

  // ---------------- Experimenter panel ----------------
  // Tapping the invisible corners in this order ENDS the session and returns
  // to the start screen: top-left, top-right, top-left, all within this many ms.
  adminTapWindowMs: 3000,
};
