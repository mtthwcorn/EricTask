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
  appVersion: '0.11.5',

  // ---------------- Which task ----------------
  // Chosen on the start screen; this is only the choice used the very first
  // time. The choice is remembered on the tablet and saved with each session.
  //   'anywhere' — the whole screen turns green; ANY touch on it gives juice
  //   'dot'      — touch the dot for juice (touches elsewhere are misses)
  //   'releaseCue' — like 'buttonCueTouch' (touch anywhere), but juice only if
  //                the finger is lifted within the release window (start
  //                screen); longer holds give nothing, to discourage holding
  //   'cueDotTouch' — like 'buttonCueTouch', but only a touch ON the dot (within
  //                the hit radius, set on the start screen) gives juice
  //   'buttonCueTouch' — like 'buttonCue', but a touch anywhere ALSO gives juice
  //                and grows the dot (then touches pause for the inter-trial
  //                interval, set on the start screen)
  //   'buttonCue'— a small green dot in the middle grows big whenever juice is
  //                given by hand (physical button, volume keys, panel button);
  //                touches give no juice and are only counted
  defaultTaskMode: 'anywhere',

  // ---------------- Touch-anywhere task ----------------
  anywhereColor: '#00a651',     // screen color when a touch will be rewarded

  // true  = the screen stays green continuously, including while juice is
  //         being delivered (it only goes black if the task stops itself).
  // false = the screen goes black (backgroundColor) during the juice and the
  //         cooldown below, as a cue that green = touch now.
  anywhereStayGreen: false,

  // Inter-trial interval: wait after each juice delivery before the next touch
  // (DEFAULT ONLY: the interval can be set on the start screen; that value is
  // remembered on the tablet, separately for each task, and saved with each
  // session as itiMs.)
  // is rewarded, drawn uniformly between the two values (ms). Touches during
  // the juice and this interval are counted (itiTouchesBefore) but not
  // rewarded. [0, 0] = no wait, but rapid back-to-back rewards make Bluetooth
  // reward failures more likely, so keep at least ~1000 ms.
  anywhereCooldownMs: [1000, 1000],
  // If true, touching during the cooldown restarts it.
  anywhereTouchRestartsCooldown: false,
  // The green screen waits as long as needed: there is no timeout in this task.
  // (Note: the two invisible 100 px corner zones for the experimenter panel
  // stay active, so touches in the very top-left/top-right corners do not
  // give juice.)

  // ---------------- Button-cue task ----------------
  cueColor: '#00a651',      // green (default; set on the start screen)
  // Touch-cue tasks (touch or button, touch the cue dot, quick-release): the
  // dot's opacity during the inter-trial interval, while touches don't pay,
  // in percent (0 = invisible, 100 = unchanged). It returns to full opacity
  // when touches pay again. (DEFAULT ONLY: set on the start screen.)
  cueItiOpacityPct: 30,
  // (Dot sizes are set on the start screen, in pixels across; these radii are
  // only the first-time defaults. The values used are saved with each session.)
  cueSmallRadiusPx: 40,     // the dot while waiting
  cueBigRadiusPx: 300,      // the dot while juice is flowing
  cueGrowMs: 150,           // how fast it grows and shrinks (animation)
  cueMinBigMs: 600,         // stays big at least this long, even for a short dose
  // Touch-the-cue-dot task: a touch counts if it lands within this distance
  // of the dot's center (default only; set on the start screen).
  cueHitRadiusPx: 80,
  // Quick-release cue task: juice only if the finger is lifted within this
  // many ms of touching down (default only; set on the start screen).
  maxHoldMs: 800,

  // ---------------- Dot (the touch target, dot task only) ----------------
  dotRadiusPx: 60,          // radius of the visible dot (default; set on the start screen)
  hitTolerancePx: 25,       // extra "forgiveness" around the dot: a touch counts
                            // as a hit if it lands within dotRadius + tolerance
  dotColor: '#00ffff',      // cyan (default; set on the start screen)
  backgroundColor: '#000000',

  // Where the dot appears:
  //   'center' — always the middle of the screen (good for very early training)
  //   'random' — anywhere on screen, keeping away from the edges
  dotPosition: 'random',

  // Keep dots at least this far from every screen edge. This also keeps them
  // clear of the invisible corner zones used to open the experimenter panel
  // (those zones are 100 px squares, so keep this bigger than 100 + dotRadius).
  edgeMarginPx: 180,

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

  // ---------------- Trial timing ----------------
  responseWindowMs: 5000,   // how long the dot stays up before a "timeout"
  itiMs: [1000, 2000],      // default inter-trial interval (set on the start
                            // screen; this is only the first-time value), drawn uniformly between
                            // these two values (min, max)
  errorPenaltyMs: 1500,     // extra delay added after a miss or a timeout

  // If true, touching the screen during the inter-trial interval restarts the
  // interval (a common contingency to discourage constant tapping).
  // Touches during the interval are counted either way (itiTouchesBefore).
  itiTouchRestartsDelay: false,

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
  // The "Fill/empty pump" button (touch-or-button cue task only; on the start
  // screen and in the experimenter panel) runs the pump once to fill the line
  // with juice, or to run it out. It uses these values, NOT mL per hit or the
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

  // ---------------- Reward tone ----------------
  // A short tone plays on every hit, in both juice and practice sessions. It is generated by the browser itself,
  // so no sound file is needed and it works offline.
  rewardToneHz: 1200,
  rewardToneMs: 150,
  rewardToneVolume: 0.3,    // 0 to 1

  // ---------------- Experimenter panel ----------------
  // The panel opens when you tap the invisible corners in this order:
  //   top-left, top-right, top-left — all within this many ms.
  adminTapWindowMs: 3000,
};
