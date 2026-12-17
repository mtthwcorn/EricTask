# NHP Touch Task: setup and use guide

This is a touch task that runs fully offline on an Android tablet. A small dot sits on a black screen and grows big while juice flows. It has four tasks:

- **Touch anywhere**: any touch gives juice. Choose whether the finger must be lifted quickly (**quick release**), lifted at any time (**any release**), or not at all.
- **Lateralized touch**: like touch anywhere, but the dot is on the left or right half and only a touch on that half gives juice (left, right, blocked or random sides).
- **Button cue**: juice is given by hand only, and the dot shows it.
- **Touch the cue dot**: touching the dot and letting go gives juice.

Rewards with juice from the lab's Bluetooth Arduino pump, using the same protocol as the Block Fit game. Every trial is saved on the tablet as soon as it ends. You export the data to files whenever you choose.

## Where it lives

The task is in the `touch-task/` folder of the Block Fit repository (`mtthwcorn/churchland-block-fit`) and is published on the same Vercel site as Block Fit:

- Block Fit: `https://churchland-block-fit.vercel.app/` (unchanged)
- **Touch task: `https://churchland-block-fit.vercel.app/touch-task/`**

The two apps share the site but are separate: each has its own home-screen icon, offline cache and stored data.

## What's in the folder

| File | What it does | Edit it? |
|---|---|---|
| `config.js` | All task settings: task, dot color and sizes, interval, release window, default reward size | **Yes**, this is where you tune the task |
| `task.js` | The task, juice delivery, the clocks, and the experimenter panel | Only to change task logic |
| `ble.mjs`, `rewards.mjs` | The Bluetooth pump protocol: exact copies of Block Fit's `game/ble.mjs` and `game/rewards.mjs` | **No.** A test fails if they differ from Block Fit's |
| `storage.js` | Saving to the tablet's database, and exporting files | Rarely |
| `index.html`, `style.css` | Page layout and appearance | Rarely |
| `sw.js` | Offline caching. Its `FILES` list is the list of files in the task | Bump `CACHE_VERSION` when you change files |
| `manifest.json`, `icons/` | Let Android install the task as its own app | No |
| `build.mjs`, `package.json` | Build step that Vercel runs for this folder | No |
| `tests/` | Automatic checks. Vercel won't publish if any fail | Only to add tests |

---

## Part 1: How it gets published

The repository's `vercel.json` makes every deployment do four things, in order:

1. run Block Fit's tests
2. run this folder's tests
3. build Block Fit
4. build the task into `/touch-task/`

**If any test fails, nothing is published and the current site stays live.**

- **Commits to `main`** go to the live site automatically.
- **Pull requests** get their own Vercel preview address, shown in the pull request on GitHub. Use it to try a change on a tablet before merging.

> **Privacy note:** Only the task *code* is online. Behavioral data never leaves the tablet, because nothing in this app uploads it.

## Part 2: Install it on the tablet (one-time)

1. Connect the tablet to Wi-Fi and open `https://churchland-block-fit.vercel.app/touch-task/` in **Chrome**.
2. Wait a few seconds, then **reload the page once**. The start screen should say **Ready offline: yes**.
3. Install it: open Chrome's **⋮** menu and choose **Add to Home screen**, then **Install** (some versions say **Install app**). Always open the task from that home-screen icon from now on.
4. Check that the status line reads **Installed as app: yes** and **Protected from auto-deletion: yes**.
5. **Pair the pump.** Power on the tablet's Arduino (the same UNO R4 WiFi with the Eric Pump firmware that Block Fit uses), then tap **Connect pump** and choose the pump in Chrome's list.
   - Chrome will ask for Bluetooth / Nearby devices permission. Allow it.
   - On some Android versions, Location must be switched on for Bluetooth scanning.
   - Each tablet should connect to its own Arduino. Check the name shown after connecting.
6. **Test offline before you rely on it.** Turn on airplane mode, then turn **Bluetooth back on** (airplane mode turns it off). Close the app completely and reopen it from the icon. Connect the pump, use **Give one reward now** to check juice flows, run a few trials with your finger, export, and check that the files appear in **Files → Downloads**.

### Recommended tablet settings

- **Screen pinning:** Settings → Security → **App pinning** (the menu path varies by brand). Then open the app, open the app switcher, tap the app icon, and choose **Pin**. This matters even more now, because leaving the app pauses the task (see Part 3).
- **Back button:** during a session the task absorbs Back presses, so Back does nothing, and fullscreen comes back on the next touch. Each press is logged as a `backPressed` event (and leaving fullscreen as `fullscreenExited`). Two Back presses with no touch in between can still get through, so keep screen pinning on too. After **End session**, Back works normally again.
- Turn on **Do Not Disturb** and set **auto-rotate off** (locked in landscape).

---

## Part 3: Daily use

1. Open the app from its icon, type the **subject** name, and tap a **Level**. The line under the subject name shows the level of that subject's last juice session (practice sessions don't change it), and typing a subject with a recorded level selects that level. The text under the tiles says what the selected level does.

   | Level | Name | What it sets |
   |---|---|---|
   | 1 | Touch | Touch anywhere, no release needed: juice on the touch |
   | 2 | Tap | Touch anywhere, any release, minimum hold 25 ms |
   | 3 | Hold 1 | Touch anywhere, any release, minimum hold 100–150 ms |
   | 4 | Hold 2 | Touch anywhere, any release, minimum hold 100–250 ms |
   | 5 | Hold 3 | Touch anywhere, any release, minimum hold 200–350 ms |
   | 6 | Left | Lateralized, left side, any release, minimum hold 200–350 ms |
   | 7 | Right | Lateralized, right side, any release, minimum hold 200–350 ms |
   | 8 | Block L·R | Lateralized, blocked (10 rewarded trials per side, starting left), any release, minimum hold 200–350 ms |
   | 9 | Rand L·R | Lateralized, random side, any release, minimum hold 200–350 ms |

   Where a minimum hold is a range, each hold draws its own minimum uniformly between the two values; the trial records the value it drew as `minHoldMs`. A level only sets the task, release, side and minimum hold. The interval, dot sizes, opacities, color and stay-lifted time stay as they are. The levels are listed in `config.js` (`levels`), so you can change them there.

   **Adjust settings ▸** (under the level description) shows all the task settings: the boxes a level sets (Task, Side, Release, minimum hold), then the inter-trial interval, dot sizes, dot opacity, dot color and **Record the touch trace**. They're hidden otherwise, and keep their values while hidden. Changing any of the level's boxes by hand selects no tile and shows **Custom settings**; the Button cue and Touch the cue dot tasks are only there. Sessions save `level` (the number, empty for custom) and `levelName`, and every trial saves `level` too.

   The settings under **Adjust settings**:
   - **Touch anywhere (dot grows, juice on a touch or the button)**: a **touch anywhere** gives juice (the **mL per hit**) and makes the dot grow. Choose the **Release** option on the start screen:
     - **No release needed**: the juice starts as soon as a finger touches the screen.
     - **Quick release**: the juice comes when the finger is **lifted**, and only if it was lifted within the release window typed next to it (in ms, default 800). A longer hold gives nothing and the dot doesn't grow. It's saved as a trial with `outcome` = `holdTooLong`, so hold times can be tracked; a touch the system cancels counts as too long too. Each touch trial records `holdMs` (how long the finger was down), `releasePerfMs` and `maxHoldMs`. The end-of-session summary counts held-too-long touches. Only one finger is timed at a time; other fingers are counted but not judged.
     - **Any release**: like quick release, but with no time limit. The monkey can hold as long as it likes; the juice comes, and the dot grows, only when the finger is **lifted**. Each touch trial records `holdMs` and `releasePerfMs`. A touch the system cancels (for example, the hand slides off into a system gesture) gives nothing and is saved with `outcome` = `touchCancelled`.
     - **Minimum hold** (quick and any release): the **held at least … to … ms** boxes. Each hold draws its own minimum uniformly between the two numbers (type the same number twice for a fixed minimum). A finger lifted sooner gives nothing, the dot doesn't grow, and it's saved with `outcome` = `holdTooShort`. Use it if the screen loses track of a paw for a moment and a still-resting hand looks like a quick lift. 0 to 0 turns it off (the default). For quick release the higher number must be shorter than the release window, so the juice comes for a lift between the two. The tablet remembers them; sessions save the range as `minHoldMs` (lowest) and `minHoldMaxMs` (highest), each touch trial saves the minimum its hold drew as `minHoldMs`, and the end-of-session summary counts held-too-short touches. While the finger is down, the dot **fades in** from the *before touch* opacity to 100% over that hold's minimum, so it's fully opaque exactly when a lift would pay; a lift before that puts it back to the before-touch opacity. (If the before-touch opacity is 100, there's nothing to fade.)
     - **Stay lifted** (quick and any release): the **stay lifted … ms** box. A lift only counts once the finger has stayed off the screen this long. If a touch comes sooner, the tablet treats it as the screen briefly losing the paw, and the same hold goes on, timed from the first touch. This catches flickers at any point in a hold, including after a long one, which the minimum hold can't. The juice comes this much after the real lift, so keep it short (try 100). 0 turns it off (the default). Each touch trial records how many brief lifts were merged into its hold as `reTouches`; sessions and trials save the setting as `releaseSettleMs`.

     Sessions and trials save the choice as `releaseMode` (`none`, `quick` or `any`) and as `quickRelease` (`true` or `false`), and quick-release sessions save the window as `maxHoldMs`; quick and any release also save `minHoldMs`.
   - **Lateralized touch (dot on one half; juice only for touching that half)**: exactly like Touch anywhere (the same **Release** options, minimum hold, stay lifted, dot opacities and interval), but the dot sits in the middle of the **left** or **right** half of the screen, and only a touch on **that half** pays. A touch on the other half gives nothing, the dot doesn't change, and it's counted as a wrong-side touch (the end-of-session summary shows the count; each reward records how many came before it as `wrongSideBefore`). Choose the **Side of the dot**:
     - **Left** or **Right**: that side every trial.
     - **Blocked**: the first block is on the left; after the number of **rewarded** trials in the *block of …* box (default 10), the dot moves to the right for the next block, then back, and so on. Unrewarded holds (too short, too long) don't count toward the block.
     - **Random**: each trial's side is drawn 50/50, independently of the last.

     The next trial's side is chosen at each touch reward, and the dot moves there when the inter-trial interval ends (during the interval it stays faded where it was). The left half is everything left of the screen's midline. The tablet remembers the choice; sessions save it as `sideType` and `blockTrials`, and every trial records `dotSide` (`left` or `right`) and `dotCenterX`.
   - **Button cue (dot grows when juice is given by hand)**: whenever you give juice by hand, the dot grows big while the juice flows, then shrinks back. That includes the physical button wired to the Arduino, and the volume buttons (or a Bluetooth remote; see below). Touches give no juice; they're only counted. Use **Start with juice** so the tablet is connected to the pump: it can only see physical-button presses while connected. The inter-trial interval isn't used.
   - **Touch the cue dot (touch the dot and let go for juice, or the button)**: the dot waits **faded** (the *before touch* opacity, below). A touch **on the dot** brings it to full opacity, and when that finger is **lifted** (however long it was held) the juice starts and the dot grows. Only touches within the **hit radius** count: in pixels from the dot's center, set on the start screen (default 80; the waiting dot is 80 across, so 80 reaches 40 px beyond its edge). The note under the box says how far beyond the dot's edge touches count. Touches farther away are counted as misses and give nothing. Each touch reward records how far from the center the touch was (`touchDistPx`), the hit radius (`hitRadiusPx`), how many misses came before it (`missesBefore`), how long the finger was down (`holdMs`) and when it was lifted (`releasePerfMs`). A touch on the dot that the system cancels gives nothing, and the dot fades again; it's saved with `outcome` = `touchCancelled`. Only one finger is timed at a time. The session saves the hit radius as `cueHitRadiusPx`. (Before v0.12.3, this task gave juice as soon as the dot was touched.)

   In all four tasks:
   - The dot stays big for at least 0.6 s, even for a short dose. Set both sizes on the start screen under **Dot size (pixels across)**: *waiting* (default 80) and *while juice flows* (default 600).
   - Hand rewards (the physical button and the volume buttons during a session; also the panel button between sessions) grow the dot when a session is running. They're saved with `outcome` = `manualJuice`; touch rewards with `outcome` = `touchJuice` and the touch position (`touchX`, `touchY`). In a practice session, touches make the dot grow without juice.
   - **Inter-trial interval** (touch tasks): after each reward, touches are counted but don't give juice for the interval set on the start screen (default 1 s), and touches while the dot is big don't give juice either. Type the same number twice for a fixed interval (for example 1 to 1), or two numbers for a random interval between them (for example 1 to 3). Each task remembers its own value, and each session saves it as `itiMs`. Each touch trial records the interval that followed it as `itiAfterMs`. Keep it at least about 1 s: back-to-back rewards make Bluetooth reward failures more likely.
   - **Dot opacity (%)** (touch tasks), two boxes on one line, from 0 (hidden) to 100 (unchanged). The tablet remembers both.
     - **during the interval**: the small dot is faded during the interval, and comes back when a touch will pay again (default 30). Each session saves it as `cueItiOpacityPct`.
     - **before touch**: the dot's opacity while it waits for a touch (default 50). When the juice comes on release (Touch the cue dot, and Touch anywhere with quick or any release), it goes to 100% while the finger is down, and back to this if the touch gives nothing. Each session saves it as `cuePreTouchOpacityPct` (touch tasks, from v0.12.4 for Touch anywhere).

   The choice is remembered for next time and saved with each session. Dot sizes are remembered too; the note under them shows the screen's size in pixels for reference. Each session saves the sizes it used (`cueSmallDiameterPx`, `cueBigDiameterPx`).

   **Dot color** is set on the start screen too, with a color picker and quick buttons for cyan, white, green, yellow and red. It starts as green, and all the tasks share it. The color is remembered on the tablet, and each session saves the color it used (`dotColor`).

   *Before v0.12 there were two more tasks, a green-screen "Touch anywhere" and "Touch the dot". They were removed. "Touch or button cue" and "Quick-release cue" became the new Touch anywhere, without and with quick release. A tablet that had one of them selected opens on the new task with the matching Release choice and its old interval.*
2. Tap **Connect pump**. Under **Reward settings**, set **Pump speed (%)** and **mL per hit**. A note appears under them only if a value needs fixing.
3. Tap **Start with juice**. This button stays disabled until the pump is connected and the amount is valid. **Start practice (no juice)** runs the task without juice; the pump is never used.
4. On each rewarded touch, the tablet sends **one timed command** to the pump. Rewards never queue up: a touch while the pump is still running gives no extra juice.
5. To **end the session**, tap the invisible **top-left, top-right, top-left** corners within 3 seconds. This stops the pump, ends and saves the session (`endReason` = *the experimenter tapped the corners*), and returns to the start screen, which shows a one-line summary of the session (trials, rewards, misses, juice delivered). (Before v0.14.1 these taps opened the experimenter panel instead.) The **experimenter panel** opens from the start screen's **Experimenter panel (export / clock)** button. In the panel you can:
   - connect or disconnect the pump
   - change **mL per hit**. The new amount applies from the next reward; the reward being delivered keeps its amount.
   - **Give one reward now**, for hand-shaping or priming the line (logged as an event)
   - **Fill/empty pump** (touch tasks only; see below)
   - **Stop pump**
   - export data or log a clock check

### Pump speed (gentler stream)

The pump box (on the start screen and in the experimenter panel) has **Pump speed (%)**, from 10 to 100. Lower speed means a slower, gentler stream.

- **Same amount, delivered more slowly:** at lower speed, each reward runs proportionally longer, so the estimated mL per hit stays about the same. For example, 0.3 mL is a 0.2 s run at 100% and a 0.4 s run at 50%.
- **Approximate below 100%:** the 90 mL/min rate is for full speed, and real flow at lower speeds isn't exactly proportional. Very low settings (below about 20–30%) may not turn the motor at all.
- **Needs the Eric Pump v4 firmware** (see `firmware/README.md`). With older firmware the box says *Speed control not available* and rewards run at full speed.
- **Applied automatically:** the Arduino resets to 100% whenever it connects, so the task sends your speed after each connection and checks it before every reward. Changes apply from the next reward. The value is remembered on the tablet, and each trial records the speed used (`pumpSpeedPct`).
- **Physical button:** while the task has lowered the speed, a button press runs the button's saved duration at that speed, so it gives proportionally less juice.

### Fill/empty pump (touch tasks)

When **Touch anywhere** or **Touch the cue dot** is selected, the pump box has a **Fill/empty pump** button. Use it to fill the line with juice before a session, or to run the line out afterward.

- **One tap runs the fill/empty mL at the fill/empty speed.** Set them under the pump box's **Adjust settings ▸** (below the Fill/empty and Stop pump buttons): **Fill/empty speed (%)** (10–100) and **mL** (0.15–90). The tablet remembers them; the first-time values are `fillPumpSpeedPct` (100) and `fillPumpMl` (6) in `config.js`. The same section shows the physical button's saved dose and the manual juice keys.
- **The task's own settings aren't changed.** When the run ends, the Arduino goes back to the **Pump speed (%)** in the box, and rewards keep using **mL per hit**. Tap **Stop pump** to end a run early; the speed is restored then too.
- **Only between sessions or with the panel open.** The button is disabled while the task is running. While a fill runs, **Start with juice** and other rewards wait for it to finish.
- **Logged, but not as a reward:** each run is saved as `pumpFillStart` and `pumpFill` events, with the mL, run time, speed and result.

### Physical juice button (wired to the Arduino)

Matt's **Eric Pump v3** firmware adds a push button wired to the Arduino (D2 to GND). Wiring, firmware upload and dose setup are in `firmware/README.md`; set the button's dose at `https://churchland-block-fit.vercel.app/pump/#settings`.

- **Pressing it during the task gives juice right away.** The Arduino handles the button itself, using the dose saved on the Arduino, not the task's **mL per hit**. It works whether or not the tablet is connected, even when the task is paused.
- **No double juice.** A touch while a button dose is running gives no extra juice; the dot already shows the button dose.
- **Every press is logged** as events (`physicalButtonStart`, `physicalButtonReward`) with timestamps and an estimated volume. The end-of-session summary shows the count, and the pump box shows the button's saved dose, read from the Arduino when you connect. If it says *not detected*, the Arduino still has older firmware.
- **Rare case:** if the button is pressed within a few hundredths of a second of the tablet starting its own reward, the Arduino keeps only one of them. The reward may then be logged as "pump stopped early"; with `autoRecover` on, the task carries on.

### Manual juice with the volume buttons

Pressing either **volume button** gives one manual reward of the current mL per hit. This works whenever the pump is connected: during a session, between sessions, or with the panel open. Holding a button down gives one reward, not many. If a reward is already running, the press is skipped rather than queued. Every press is logged in the events, and the end-of-session summary shows the count of manual rewards.

**Check that your tablet supports this, once:** open the experimenter panel and press a volume button. If **Last key pressed** changes to `AudioVolumeUp` or `AudioVolumeDown`, it works. If it still says *none yet* and the tablet's volume changes instead, Chrome on that tablet doesn't pass the volume buttons to web pages; some Android browsers never do. In that case:

- **Use a Bluetooth presentation remote or page turner** (about $10–20). These send keys such as `PageDown` or `ArrowRight`, which Chrome always passes on. Pair it with the tablet, press a button with the panel open to see its key name under **Last key pressed**, and add that name to `manualRewardKeys` in `config.js`, for example `['AudioVolumeUp', 'AudioVolumeDown', 'PageDown', 'PageUp']`.
- Or use **Give one reward now** in the panel (between sessions only).

> ⚠️ If the monkey can reach the tablet's volume buttons, or a paired remote, it can give itself juice. Make sure they're covered or out of reach.

### Unattended running (automatic recovery)

With `autoRecover: true` in `config.js` (the default), pump problems don't need you:

- **A reward that fails while the pump stays connected** (for example "the pump stopped early") is recorded on the trial as `failed: …` with a `rewardFailedContinuing` event, and the task carries on after the interval.
- **If the pump disconnects,** the screen goes black and the tablet tries to reconnect to the **same pump** every 5 seconds, without opening Chrome's Bluetooth list. Once it's back, the task resumes by itself (events `autoReconnected` and `autoResumed`).
- **Missed rewards are never replayed,** and the task never runs trials while the pump is disconnected.
- **The corner taps stop the automatic reconnecting** and end the session.
- **The app going to the background ends the session** (see below).

Set `autoRecover: false` to have the task stop and wait for you on any pump problem.

### When the task stops itself

The task **stops on a black screen** and waits for you if the pump disconnects during a juice session.

**Locking the screen ends the session.** If the screen turns off (the power button) or the app goes to the background, the pump stops and the session ends and is saved, with `endReason` on the session record and a `sessionEnd` event saying why. When you unlock the tablet, the start screen is showing, ready for the next session.

A touch reward that can't be given (the amount is empty or outside 0.15–90 mL, the pump is still busy, or it stops early) doesn't stop the task: it's skipped, logged as a `manualRewardSkipped` or `manualReward` event with the reason, and shown in the pump box.

For a pump disconnect, a dim line at the bottom of the screen says why. The panel does **not** open by itself, so the monkey can't press its buttons. End the session with the corner taps, fix the problem on the start screen (for example, reconnect the pump), and start a new session. **A missed reward is never replayed.**

This means that in the cage room, if the pump connection drops, the task stays stopped until someone comes back. It never keeps running trials without juice. The Arduino also stops the motor by itself if it loses contact with the tablet.

---

## Part 4: Getting data off the tablet

**Export.** In the panel, tap **Export all data to Downloads**. This writes three files to the tablet's Downloads folder:

- `nhp_<subject>_<date-time>_trials.csv`: one row per trial, including where each rewarded touch was (`touchX`, `touchY`)
- `nhp_<subject>_<date-time>_touches.csv`: the **touch trace** (see below). Only written if there are touches.
- `nhp_<subject>_<date-time>_full.json`: the complete record, with sessions (including a snapshot of every setting used), trials, clock checks, and **events** (pump connects and disconnects, pauses and their reasons, manual rewards). **Archive this together with the touches file** (the trace isn't in the JSON, to keep it small).

**The touch trace.** From v0.13.0, every touch on the task screen during a session is recorded: each touch down, every movement, and each lift or cancel, including the in-between samples Chrome collects. One row per sample:

| Column | Meaning |
|---|---|
| `sessionId`, `subject` | Which session |
| `trialsSoFar` | How many trials had been saved before this sample (the trial it leads up to is `trialsSoFar + 1`) |
| `phase` | `down`, `move`, `up` or `cancel` |
| `pointerId` | Which contact: the same number from `down` to `up` (a new number for each new touch) |
| `x`, `y` | Position in CSS pixels from the top-left corner (the same units as `touchX`/`touchY` in the trials) |
| `perfMs`, `wallMs` | When, on the session's two clocks (as in the trials) |
| `width`, `height`, `pressure` | Contact size in CSS pixels and pressure (0–1), as the screen reports them; useful for seeing how a paw lands |
| `taskState` | `cue` (running) or `paused` |
| `dotBig` | 1 if the dot was big (a reward under way) |
| `timedHold` | 1 if a hold was being timed for quick or any release (the touch that started it is recorded just before timing begins, so its `down` shows 0) |
| `dotSide` | Lateralized touch: the half the dot was on (`left` or `right`; empty in the other tasks and before v0.14.0) |

The trace is recorded only when **Record the touch trace** is ticked on the start screen (on by default, remembered). Untick it if the tablet gets hot or lags: the trials still save each rewarded touch's position (`touchX`, `touchY`). Each session saves the choice as `touchTrace` (`true` or `false`; missing before v0.14.1, when it was always on). A busy session can produce a lot of rows (roughly 60 to 120 a second while a paw is on the screen). The panel shows how many touch samples are stored. Export and clear regularly. Samples are saved about once a second, so a crash loses at most the last second of the trace.

The first time, Chrome may ask *"Allow this site to download multiple files?"*. Tap **Allow**.

**Copy to your drive.** Use the Files app (and a USB drive with an OTG adapter), or connect the tablet to a computer.

**Clear the database.** Only do this after checking that all three files are safely copied. Tap **Clear exported data from tablet…**. This deletes only records that were already exported.

**Nothing is ever deleted automatically.** Each export includes everything still stored.

> ⚠️ **Never uninstall the app, or clear Chrome's site data for this site, before exporting.** Either one erases the database. Updating the app (Part 6) does **not** touch your data.

---

## Part 5: Data fields and clocks

### Clocks

- **`...WallMs` (`Date.now()`)** is real-world time in milliseconds since 1970 (UTC). Use it for *when* something happened. Offline, nothing corrects it, so it can drift or jump.
- **`...PerfMs` (`performance.now()`)** is milliseconds since the app was opened, with sub-millisecond resolution. It never jumps. Use it for *intervals*. Touch, dot-onset and reward times are on this clock.

**Per-trial sync pair.** Each trial saves `trialStartWallMs`, `trialStartPerfMs` and their difference `wallMinusPerfMs`.

- To convert any perf-clock event in that trial to wall time, use `wall = perf + wallMinusPerfMs`.
- Plot `wallMinusPerfMs` against `trialNum`. A step means the wall clock was adjusted; a slope means the two clocks drift relative to each other.

**Clock checks** compare the tablet's wall clock with an outside reference. Do one at the start and end of each day if you can.

- **Online check** (when you're on Wi-Fi, for example while exporting): tap **Online check**. The app compares its clock to the web server's clock automatically. Accuracy is about ±0.5 s.
- **Manual check** (in the cage room, offline):
  1. Look at a trusted clock that shows seconds, such as your phone.
  2. Type a time a few seconds ahead, for example `14:05:30`.
  3. Tap **Log manual check** exactly when the reference clock reaches that time.

Each check stores `offsetMs`, which is tablet time minus reference time (positive means the tablet is ahead). To correct tablet wall times, interpolate `offsetMs` between checks, then compute `true_time = tablet_wall − offsetMs`.

### Trial fields (CSV columns)

Each reward is one trial record: `touchJuice` for a rewarded touch, `manualJuice` for juice given by hand. A quick-release touch held too long is a `holdTooLong` record, a quick- or any-release touch lifted before the minimum hold is a `holdTooShort` record, and an any-release or cue-dot touch the system cancelled is a `touchCancelled` record.

| Field | Meaning |
|---|---|
| `trialNum`, `sessionId`, `subject` | Trial number within the session, the session ID, and the subject name |
| `level` | The training level (1–9) the session was started at; empty for custom settings (missing before v0.15.0) |
| `taskMode` | `touchAnywhere`, `lateralTouch`, `buttonCue` or `cueDotTouch` (older data: `buttonCueTouch`, `releaseCue`, `anywhere`, `dot`) |
| `releaseMode` | Touch anywhere and Lateralized touch: `none`, `quick` or `any` (empty in the other tasks; missing before v0.12.2) |
| `quickRelease` | Touch anywhere and Lateralized touch: `true` for quick release, `false` otherwise (empty in the other tasks) |
| `sideType`, `blockTrials`, `dotSide`, `dotCenterX`, `wrongSideBefore` | Lateralized touch: the side setting (`left`, `right`, `blocked` or `random`), the block length (blocked only), the half the dot was on for this trial, the dot's center in CSS pixels from the left, and touches on the other half since the last reward (empty in the other tasks) |
| `outcome` | `touchJuice`, `manualJuice`, `holdTooLong`, `holdTooShort` or `touchCancelled` |
| `trialStartWallMs`, `trialStartPerfMs`, `wallMinusPerfMs` | The per-trial clock pair, and their difference |
| `rewardSource` | `touch`, `physical button`, `key AudioVolumeUp` (or another key), or `panel button` |
| `touchX`, `touchY`, `touchPerfMs`, `pointerType` | Where and when the rewarded touch was, in CSS pixels from the top-left corner |
| `touchDistPx`, `hitRadiusPx`, `missesBefore` | Touch the cue dot: distance from the dot's center, the hit radius, and misses since the last reward |
| `holdMs`, `releasePerfMs`, `maxHoldMs`, `minHoldMs` | Quick and any release, and Touch the cue dot: how long the finger was down and when it was lifted; quick release also has the release window, and quick and any release the minimum this hold drew from the session's range (empty for juice given by hand; before v0.15.0 it was the session's single minimum) |
| `reTouches`, `releaseSettleMs` | Quick and any release: how many brief lifts were merged into the hold, and the stay-lifted time |
| `rewardStartPerfMs`, `rewardEndPerfMs` | When the juice started and stopped. For the physical button, this is when the tablet *saw* the pump start, a few hundredths of a second after the press. |
| `rewardDurationMs` | Pump run time |
| `rewardEstimatedMl` | Run time × 90 mL/min × speed. This is an **estimate**, not measured flow |
| `rewardStatus` | `delivered`, `practice`, or `failed: <reason>` |
| `pumpSpeedPct` | Pump speed (%) used for this reward |
| `cueGrowPerfMs`, `cueShrinkPerfMs` | When the dot started growing and started shrinking back |
| `itiTouchesBefore`, `touchesDuringCue` | Touches that gave no juice since the previous trial, and touches while the dot was big |
| `itiAfterMs` | Touch tasks: the inter-trial interval that followed this trial |
| `trialEndWallMs`, `trialEndPerfMs` | The clock pair at the end of the trial |

### Loading in Python

```python
import json, pandas as pd
d = json.load(open("nhp_monkeyA_20261110-090322_full.json"))
trials = pd.DataFrame(d["trials"])
events = pd.DataFrame(d["events"])
checks = pd.DataFrame(d["clockChecks"])

trials["touchWallMs"] = trials["touchPerfMs"] + trials["wallMinusPerfMs"]
juice_ml = trials.loc[trials.rewardStatus == "delivered", "rewardEstimatedMl"].sum()
```

---

## Part 6: Changing the task

1. Edit the file on GitHub: open it in the `touch-task/` folder, click the ✏️ pencil icon, and make the change. To test before going live, choose **Create a new branch … and start a pull request** when committing, then use the pull request's Vercel preview address.
2. Bump **both** `CACHE_VERSION` in `sw.js` and `appVersion` in `config.js` (for example, `0.2.0` → `0.2.1`).
   - A test checks that the two match, so Vercel refuses to deploy if they don't.
   - The build also fingerprints the files, so tablets update even if you forget to bump.
3. Wait about 1 minute for the deployment to finish.
4. On the tablet, on Wi-Fi, the app updates itself. While it's open (pinned is fine) it looks for a new version every 5 minutes and whenever it comes back to the foreground, and downloads it in the background. It then reloads itself on the start screen, but only when no session is running and the pump is disconnected. If the pump is connected, the start screen says **A new version is ready** with an **Update now** button (updating disconnects the pump; reconnect afterwards). A session is never interrupted: the update waits until it ends. The version number on the start screen shows when it's done. Set how often it looks with `updateCheckMinutes` in `config.js` (0 = only when the app is opened).

**Keeping the pump code in sync:** if Block Fit's `game/ble.mjs` or `game/rewards.mjs` changes (for example, for new firmware), a test fails and the site won't deploy until you copy the new versions over `touch-task/ble.mjs` and `touch-task/rewards.mjs`. That way the task can never run a different pump protocol from Block Fit.

### Testing on a computer (optional)

With Node.js 22 installed, run `npm test` and then `npm run build` inside `touch-task/`. To try the built task, run `python3 -m http.server 8765 --directory dist` and open `http://localhost:8765/` in Chrome. Practice sessions work there. The real pump also connects from desktop Chrome if the computer has Bluetooth.
