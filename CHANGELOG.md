# Changelog

All notable changes to `@neurologyca/capture` are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/). This package follows semver on a `0.x` line: a minor version may
break, and every breaking change is listed under **Breaking**.

`@neurologyca/capture` is the browser half of the Neurologyca capture SDK; `@neurologyca/capture-server` is the backend
half, with its own changelog. The integration guides ship in this package, in its docs folder.

## [0.49.0-rc.4] - 2026-12-15

This is a release candidate, published with the `next` tag: `latest` does not move. Install it with
`npm install @neurologyca/capture@next` or with the exact version. It carries everything in the 0.48.0 candidate. Its
baseline now sends the frames without a face, which assumes an Engine that accepts them; the Engine does not need
anything new for the quality flags or for the device in the session report, which are not sent to it.
`@neurologyca/capture-server` does not change; pair this version with 0.21.0 or with the 0.22.0 candidate
(`@neurologyca/capture-server` 0.22.0-rc.0), as for the 0.48.0 candidate. The gaze calibration before the baseline
(`client.calibrateGaze()`) needs nothing from the Engine either: it sends it nothing, and `@neurologyca/capture-server`
does not change for it.
The quality watch before the capture (`client.watchQuality()`) needs nothing from the Engine or from your server: it
sends nothing, and `@neurologyca/capture-server` does not change for it.

### Breaking

- **With `stepOrder: 'any'` (experimental), `start()` and `run()` no longer wait for the previous step's Final**: the
  step opens at once and the Final leaves in the background. A resolved `start()` no longer means the previous step was
  accepted, its `step-complete` can arrive after the next `step-started`, and a failure of that Final no longer rejects
  `start()`: it arrives through `onError` with the `stepOrder` of the step that failed, and the next `start()` throws
  `SessionInvalidError`. The error «a step is opening» is gone. `'strict'` does not change.
- **`ProtocolErrorCode` gains `'E_MEDIA_UNKNOWN'` and `'E_STEP_SEQUENCE'`**: with `stepOrder: 'any'`, a 400 of the Engine on
  a step that is already closed arrives through `onError` with the code of the error that `start()` used to throw. An
  exhaustive `switch` over it no longer compiles until it handles them.
- **A `captureBaseline` with `{ type: 'stream' }` whose video track ends rejects with `CaptureLostError`
  (`E_CAPTURE_LOST`, a `ProtocolUsageError`) and sends no Final.** Before, an ended track of a stream was taken as the end of the source: the Final was sent at once with what had
  been captured (it was the webcam that went on to the end). This also holds for the `captureStream()` of a file: to capture a file until it ends, use
  `{ type: 'video' }`. With a webcam, a camera lost in the middle of a baseline rejects the same way. If the track ends
  before the first frame, the baseline fails at once with `CaptureStartError` (`stage: 'source'`, `reason: 'error'`).
  `CaptureLostError.detectedBy` is `'track-ended'` (the track's `ended`) or `'track-state'` (its state says the
  picture stopped).
- **New required fields on public outputs**, which break a hand-written double or a literal typed as the result:
  `CaptureOutcome.qualityFlags` (and `SessionReport.qualityFlags`) and, on the baseline's result,
  `framesSentWithoutFace`, `framesReceivedWithoutFace`, `framesMalformedDropped` and `qualityFlags`.
- **The baseline's `framesWithoutPose` and its `frames.noPose` warning change meaning**: they count the frames sent
  with a face and without `headPose` (they were dropped), and the warning no longer says «dropped». A frame without a
  face is counted in `framesSentWithoutFace`, not here. `captureProtocol` still drops the frames without a pose.
- **`MediaProblem` gains `'camera-lost'`**: an exhaustive `switch` over it no longer compiles until it handles it.
- **`SessionReport` gains a required field, `device`.** Code that builds a `SessionReport` by hand (a test double, a
  typed literal) must add `device` (an object, or `null`) to keep compiling. Code that only reads the report is
  unaffected.
- **`StartupStageEvent.kind` gains `'calibration'`** (the stage events of `client.calibrateGaze()`): an exhaustive
  `switch` over it no longer compiles until it handles it. `StartupReport.kind` does not change: a calibration freezes
  no startup report.
- **`StartupStageEvent.kind` gains `'quality-watch'`** (the stage events of `client.watchQuality()`): an exhaustive
  `switch` over it no longer compiles until it handles it. `StartupReport.kind` does not change: a watch freezes no
  startup report.
- **`StartupMessageKey` gains `'first-frame.no-frames'`**: an exhaustive `switch` over it, or a `Record` of your own
  texts keyed by it, no longer compiles until it handles it.
- **`CaptureLostError.detectedBy` gains `'codec-failed'`**: the face analysis stopped working in the middle. Only
  `client.watchQuality()` emits it; an exhaustive `switch` over it no longer compiles until it handles it.

### Added

- **A new `onWarning` code, `quality-watch.close-failed`.** When the startup of `client.watchQuality()` fails and
  closing the watch fails too, that second error is now reported once through `onWarning`, with its message, before
  the call rejects. The call still rejects with the startup's own error, as before, and a callback that throws does not
  change that. `ProtocolWarningEvent.code` is a `string`, not a union, so nothing stops compiling.
- **`client.watchQuality(opts)`** and its options type **`WatchQualityOptions`**: the capture-quality flags of the
  camera with nothing sent, to help the person get placed before the baseline, on the live client. It opens the camera
  without the microphone and reports from kodec's first frame, with or without a face, until you stop it: it has no
  duration and cuts nothing. It takes `source` (`{ type: 'webcam' }` or `{ type: 'stream', stream }`, whose tracks are
  never stopped; `{ type: 'video' }` is refused), `onQualityFlags` (the same event as a capture's, with
  `stepOrder: null`) and/or `onQualityValues` (at least one of the two), `qualityFlags` (as in `captureBaseline`; it
  wins over the client's key by key, `false` is not accepted, and with the client's `qualityFlags: false` the watch
  runs with the defaults), `signal` and `onStarted`. Nothing reaches the Engine nor your server: no request, no
  session, no startup report, no `SessionReport`. With `keepPrepared` it borrows the prepared or kept face and leaves
  it kept, as `calibrateGaze()` does (never the speech); without it, it never adopts. `keepPrepared` does not spare a
  second load of the face when what was prepared has the speech alive and kodec does not keep it at the stop, when
  `client.release()` is called during the watch, or when kodec does not hand the face back at the stop (a reload in
  flight or failed, frames that kept failing, a lost GPU context). Exceptions thrown by the
  callbacks are swallowed, and none is called after the watch ends. A startup failure rejects with
  `CaptureStartError`; `signal` before it resolves, with `CaptureAbortedError`; a camera lost, or the face analysis
  stopping, between the first frame and the resolution, with `CaptureLostError`. Live only: in `mode: 'record'` it
  throws `UnknownOptionError`, and `createRecordingClient` does not have it.
- **`QualityWatch`**, what `watchQuality()` resolves with: `stop()` stops the watch and the camera the SDK opened and
  resolves with the `QualitySummary` (`steps: []`); it is always the same promise and never rejects (after a cut, it
  resolves with the summary up to the cut). `done` resolves with the summary when the watch ends through `stop()`, and
  rejects with `CaptureLostError` (the camera lost, or the face analysis stopped working: `detectedBy`
  `'track-ended'`, `'track-state'` or `'codec-failed'`) or `CaptureAbortedError` (`signal`) if something cuts it
  first; a rejection nobody listens to does not reach `unhandledrejection`.
- **`QualityValuesEvent`** (`{ values, face, atMs }`): the measured values of every frame kodec delivers (`null` is
  not measured), whether it carries a complete face, and the wall clock of the delivery.
- **`QualityWatchRequestError`** (`E_QUALITY_WATCH_REQUEST`): malformed `watchQuality` options, no callback,
  `qualityFlags: false`, a value out of range, or a capture or a baseline of the same client running. An unknown key,
  `stopOn` included, throws `UnknownOptionError`. **`QualityWatchInProgressError`**
  (`E_QUALITY_WATCH_IN_PROGRESS`): a watch already running on that client. Both are `ProtocolUsageError` and are
  thrown before the camera is opened. One watch at a time per client. While a `calibrateGaze()` of the same client runs,
  `watchQuality` throws `CalibrationInProgressError`, also before the camera is opened.
- **The startup message `first-frame.no-frames`**: in a quality watch, a first-frame timeout (no picture at all from
  the camera, whatever the source) carries it. Spanish: «La cámara no está entregando imagen. Comprueba que no esté
  tapada ni en uso por otra aplicación, e inténtalo de nuevo.» English: «The camera is not delivering any picture.
  Check that it is not covered or in use by another app, and try again.»
- **`kind: 'quality-watch'` in the startup stage events** of `watchQuality()`: the same stages as a calibration
  (`engine-setup`, `device`, `camera`, `face-model`, `first-frame` and `speech`, always `skipped`, `'not-requested'`);
  never `engine-session`, no `startup.ready` and no startup report.
- **`client.calibrateGaze(opts)`** and its options type **`CalibrateGazeOptions`**: calibrates a `GazeTracker` in a
  capture of its own, before the baseline, on the live client. It takes `gaze`, `source` and `onTarget`; `points`,
  `managedBySdk` and `onNotice` as in `gaze.calibrate()`; `signal` and `onStarted` as in `captureBaseline`. It
  opens the camera without the microphone, feeds the tracker while `gaze.calibrate()` runs, stops reading the camera
  and resolves with the `CalibrationReport` (also with `ok: false`). `source` is `{ type: 'webcam' }` or
  `{ type: 'stream', stream }`, whose tracks are never stopped; `{ type: 'video' }` is refused. Nothing reaches the
  Engine: no request, no session, no startup report, no `SessionReport`. The tracker then goes to
  `captureProtocol({ gaze })` already calibrated, and its frames carry `gaze` from the first one. With `keepPrepared`
  it borrows the prepared or kept face and leaves it kept, as `captureBaseline` does (never the speech). `signal`
  rejects with `CaptureAbortedError`; a startup failure rejects with `CaptureStartError`, and a camera lost in the
  middle with `CaptureLostError`. Live only: in `mode: 'record'` it throws `UnknownOptionError`, and
  `createRecordingClient` does not have it.
- **`CalibrationRequestError`** (`E_CALIBRATION_REQUEST`): malformed `calibrateGaze` options, or a capture or a
  baseline of the same client running. **`CalibrationInProgressError`** (`E_CALIBRATION_IN_PROGRESS`): a
  calibration already running on that client or on that tracker. Both are `ProtocolUsageError` and are thrown before
  the camera is opened. One calibration at a time per client and per tracker.
- **`captureProtocol({ gaze })` rejects with `CalibrationInProgressError`** while a `calibrateGaze()` of any client
  is calibrating that tracker, before opening the camera. A `gaze.calibrate()` you run yourself does not change what
  `captureProtocol` does.
- **`GazeTracker.calibratedWindow`**: the window (`{ width, height }`, `innerWidth` x `innerHeight`) when the
  calibration began, if it ended `ok: true`; `null` otherwise. `recalibrate()` does not change it.
- **`gaze.window-changed`** warning (`onWarning`): with a calibrated tracker, the capture compares the window size
  with `calibratedWindow` once it has been still for 500 ms; more than 4 px apart on either side gives one warning per
  episode, naming both sizes. The gaze keeps being sent. It is silent while the tracker is not calibrated or is in
  `calibrate()` or `recalibrate()`. On a phone, the address bar appearing or hiding changes `innerHeight` by more
  than 4 px and triggers it; so does the browser's zoom.
- **`kind: 'calibration'` in the startup stage events** of `calibrateGaze()`: `engine-setup`, `device`, `camera`,
  `face-model`, `first-frame` and `speech` (always `skipped`, `'not-requested'`); never `engine-session`, no
  `startup.ready` and no startup report.
- **Capture-quality flags** (live and baseline, on by default): `QUALITY_FLAGS`, in this order, `'no-face'`,
  `'head-pose'`, `'off-center'`, `'face-small'`, `'low-light'`, `'no-frames'` and `'hidden'`, with the types
  `QualityFlag`, `QualityThresholds`, `QualityFlagsOption`, `QualityFlagsEvent` and `QualitySummary`. They are
  measured in the browser and nothing about them is sent to the Engine.
  - **`qualityFlags`** on `createProtocolClient`, `captureProtocol` and `captureBaseline`: `false` turns them
    off; an object tunes `thresholds`, `raiseMs` (500), `clearMs` (500) and `gapMs` (1 000). The call's value
    overrides the client's key by key, and `thresholds` field by field. Defaults: `pitchUpDeg` 10, `pitchDownDeg`
    20 (in kodec's head pose a positive pitch means looking down, so the allowed pitch band is −10° to +20°), `yawDeg` 35, `rollDeg` 20, `offCenterMarginRatio` 0.07, `offCenterMinInsideRatio` 0.8,
    `faceSmallMinHeightRatio` 0.15, `lowLightMinLuma` `null`. `low-light` is off until you set
    `thresholds.lowLightMinLuma` (0-255). A value out of range throws `UnknownOptionError` when you build the client
    or call `captureProtocol`, and `BaselineRequestError` in `captureBaseline`, before anything is opened. An
    unknown key throws `UnknownOptionError`.
  - **`onQualityFlags`** on `captureProtocol` and `captureBaseline`: fires when the raised or unevaluated flags
    change, with the step's `stepOrder` (`null` in a baseline). A flag that cannot be read (no face, no pose, no
    light reading) is reported as not evaluated, never as lowered.
  - **The summary**: `qualityFlags` in the baseline's result, in `CaptureOutcome` (what `stop()` returns) and in
    `SessionReport`, `null` with `qualityFlags: false`. A flag that was never evaluated in the span is `null` in
    it. `hidden` and `no-frames` are not evaluated in the replay.
  - **`stopOn`** on `captureBaseline` (off by default; not accepted by `captureProtocol`): `{ [flag]: ms }` cuts
    the baseline once that flag has stayed raised for that long. The promise rejects with `CaptureQualityError`
    (`E_CAPTURE_QUALITY`, `flag`, `ms`) and no Final is sent. An unknown flag throws `UnknownOptionError`; a
    duration that is not a finite number above 0, or `stopOn` with `qualityFlags: false`, throws
    `BaselineRequestError`. `classifyMediaError` gives `null` for it: it is not a camera failure.
- **`CaptureLostError`** and **`CaptureQualityError`**, described above. `classifyMediaError` gives
  `'camera-lost'` for the first, and also for any error whose `code` is `'E_CAPTURE_LOST'`, such as the one that
  reaches `onError`.
- **The baseline's result** carries `framesSentWithoutFace` (frames sent with no face), `framesReceivedWithoutFace`
  (what the Engine counted, `null` if it did not say) and `framesMalformedDropped` (frames not sent).
- **`frames.malformed`** warning: frames whose landmarks and blendshapes are neither a face (478 and 52) nor no face
  (both empty), wrong counts included, are not sent and are counted in `framesMalformedDropped`.
- **`FrameSource.videoTrackState?()`**, optional: lets a custom source tell the baseline that its picture stopped.
- **`SessionReport.device`**: what the capture ran on, live, in `captureBaseline` and in the replay's report.
  `handheld`, `os` (`'ios' | 'ipados' | 'android' | 'windows' | 'macos' | 'chromeos' | 'linux' | null`) and `browser`
  (`'chrome' | 'edge' | 'safari' | 'firefox' | 'samsung' | 'other' | null`, the brand, not the engine) are inferred
  from the browser; `input` is the source the capture was asked for (`'camera' | 'stream' | 'video' | null`); `track`
  is the video track at the first frame (`width`, `height`, `frameRate`, `facingMode`, `orientation`), a snapshot
  that a later rotation does not update, `null` when no frame arrived or the track could not be read. A value that
  was not read is `null`, never `0`. `device` is always an object with a camera, a stream or a video, also with your
  own `makeSource`, whose `track` is `null` when that source exposes no video track. In the replay it describes the
  device that recorded, from the manifest, and `track.frameRate` is the recorded rate, capped by `recording.maxFps`. It carries no identifiers and no versions, does not depend on `startup.includeUserAgent`, and
  is not `SessionReport.startup.device` (the startup's capability checks). New public types: `SessionDevice`,
  `CaptureDevice`, `CaptureTrackInfo`, `NavigatorLike`.
- **`describeDevice(nav?)`**: the inferred part (`handheld`, `os`, `browser`) before any capture, from
  `@neurologyca/capture/helpers`, `@neurologyca/capture`, `@neurologyca/capture/record` and the CDN bundle. It reads
  `navigator` or the `NavigatorLike` you pass; without either, the three fields are `null`. It never throws. In
  `/record` it does not know the `recording.handheld` override.
- **`client.input` in the recording manifest** (`'camera' | 'stream' | 'video'`), optional: manifests without it
  still validate, and their replay reports `device.input: null`.
- **Nothing about the device is sent to the Engine**: no packet, Final or baseline carries it. The manifest goes to your upload
  receiver, not to the Engine.

### Changed

- **`stepOrder: 'any'` captures the person from the moment the next step opens.** Before, the frames between the end of a
  step and the acceptance of its Final were lost. The Finals leave one at a time, in the order the steps ran, and no
  packet of a later step leaves before them; `stop()` waits for all of them before the closing Final, so on a slow
  connection the wait is there. The speech of a closed step is delivered through `onTranscript` when the next step opens.
- **The baseline sends the frames without a face** (empty landmarks and blendshapes, `headPose: null`, no `rppg`),
  so the Engine receives the whole window. `captureProtocol` does not change what it sends.
- **A baseline's `SessionReport.hiddenMs` is measured** over the watched span; it is `null` before the span or
  without a document.
- The message of `CaptureAbortedError` for an abort in the middle of a baseline says «during the capture» instead of
  «while starting».
- Requires `@neurologyca/kodec` 5.1.0 (exactly `"5.1.0"`; it was 5.0.2): your package manager installs it with this
  package. kodec 5.1.0 reports the light of the face on every frame whose previous frame had a face, so `low-light`
  can be evaluated once you set `thresholds.lowLightMinLuma`. A reading that is not a finite number counts as no
  reading, never as light enough.
- **While `calibrateGaze()` runs**, `captureProtocol`, `captureBaseline` and `watchQuality` of the same client throw
  `CalibrationInProgressError`, and `prepare()` rejects with `PrepareError` `'capture-in-progress'`.
- **While `watchQuality()` runs**, `captureProtocol`, `captureBaseline` and `calibrateGaze` of the same client throw
  `QualityWatchInProgressError`, and `prepare()` rejects with `PrepareError` `'capture-in-progress'`: prepare before
  the watch.
- **A calibration clears what the tracker remembered**: when a calibration pass begins (also one that is then
  aborted), `gaze.history.calibration`, `gaze.history.recalibrations` and `gaze.calibratedWindow` are emptied.
- **The gaze smoothing starts again** when a face comes back more than 1 s after the last one, so what came before the
  gap (such as the end of a calibration) does not weigh on the new gaze.

## [0.48.0-rc.0] - 2026-11-28

This is a release candidate, published with the `next` tag: `latest` does not move. Install it with
`npm install @neurologyca/capture@next` or with the exact version. It carries everything in the 0.47.0 candidate,
including its restart over an attempt still in "processing", which assumes an Engine that protects a complete attempt
while it is being computed (see that entry). The baseline events reach `openStream` only from an Engine that has
deployed them.

Nothing breaks: a page that does not call `openStream` sends the same requests and gets the same events, warnings,
errors and states as with the previous version, the 0.47.0 candidate. `@neurologyca/capture-server` does not change:
pair this version with the same one as that candidate, 0.21.0 or the 0.22.0 candidate
(`@neurologyca/capture-server` 0.22.0-rc.0).

### Added

- **`client.openStream(userProtocolId, opts?)`** on `createProtocolClient` (live): opens the enrolment's event stream
  before its capture, with the client's token, transport and reconnection, to hear the state of the person's baseline
  while the baseline is done. A later `captureProtocol` of the same `userProtocolId` on the same client listens on that
  connection instead of opening a second one, also when it was still starting when `openStream` was called. It returns
  a `ProtocolStreamHandle` (`userProtocolId`, `closed`, `close()`), which closes when the last capture that used it
  ends, with `close()`, or when another `openStream` of the same enrolment replaces it; a handle that never reaches a
  capture must be closed with `close()`. It does not take the pair's capture slot. An unknown option, a present option
  that is not a function, or a `userProtocolId` that is not a non-empty string throws `UnknownOptionError`; so does `openStream` with
  `mode: 'record'`, and `createRecordingClient` does not have it.
- **`OpenStreamOptions`**: `onConnected`, `onBaselineStatus`, `onBaselineComputed`, `onWarning` (`stream.unavailable`,
  `stream.unknown-event`) and `onClose`, all optional; an exception thrown by one is swallowed and does not cut the
  connection. **`StreamCloseReason`**: `'closed' | 'capture-ended' | 'replaced'`, passed once to `onClose`; more reasons
  may be added.
- **`BaselineStatusEvent`** (`{ status, baselineAttemptId, lastUpdatedAt, raw }`, with `status` a **`BaselineState`**:
  `'valid' | 'invalid' | 'expired' | 'missing'`) for `baseline.status`, which comes after every connection and
  reconnection, and **`BaselineComputedEvent`** (`{ status, baselineAttemptId, timestamp, raw }`, `status`
  `'valid' | 'invalid'`) for `baseline.computed`. A value the SDK does not recognise, or an id or a date that is not a
  non-empty string, is `null`; `raw` carries the event's data as it came.
- **`BaselineCaptureResult.baselineAttemptId`** and **`BaselineIncompleteError.baselineAttemptId`** (`string`, optional):
  the Engine's id for the baseline attempt, from the last answer that carried it. The key is absent when the Engine does
  not send it. Match the baseline events by this id, ignoring case. The text of `BaselineIncompleteError` does not change.
- **`StreamInUseError`** (`E_STREAM_IN_USE`, a `ProtocolUsageError`): `openStream` while a capture of that enrolment
  uses this client's stream of it. `openStream` never opens a second connection to an enrolment that has one in this
  client; call it again once that capture ends. It also throws when called from inside an `onClose('replaced')` for
  the same enrolment, so a callback that always reopens cannot loop.

### Changed

- **`baseline.status` and `baseline.computed` are no longer dropped when a stream handle is open**: they reach its
  `onBaselineStatus` and `onBaselineComputed`. A capture still drops them silently, with no warning.

### Documentation

- The integration guide's baseline section said that `getBaselineInfo()`'s `isValid` only tells whether the baseline
  expired. It is `true` only for a baseline that has not expired and that the Engine judged valid.
- The integration guide has a new section, «Baseline before the capture»: the decision rule (a `valid` in either event
  is enough; an `invalid` counts only with the id of your attempt; always a cap on the wait, with `getBaselineInfo()`
  behind it), events that arrive twice, early or not at all, the capture token's baseline limits, and how long a handle
  lives. These events exist only where the Engine has deployed them.

## [0.47.0-rc.0] - 2026-11-27

This is a release candidate, published with the `next` tag: `latest` does not move. Install it with
`npm install @neurologyca/capture@next` or with the exact version. Its restart over an attempt still in "processing"
(under **Changed**) assumes an Engine that protects a complete attempt while it is being computed. Against an Engine
that does not do so yet, a reload in that window restarts the attempt and that whole capture is lost, where 0.46.1
rejected the reload with `E_SESSION_DIRTY`.

Nothing breaks: with the options you pass today, a capture sends the same requests and produces the same events,
warnings, errors and states as with 0.46.1, except for the changes under **Changed** and **Fixed** (among them a reload
over an attempt still in "processing"). Pair this version with `@neurologyca/capture-server` 0.22.0-rc.0 if you want its
`participant` option; 0.21.0 keeps working with it.

### Added

- **`captureProtocol({ results: 'skip' })`** (experimental): closes a capture without reading `/results`, for a page
  used by the person being captured, whose token may close the capture but not read its results. The capture ends in
  `complete` as soon as the Engine reports the session `completed`; `stop()` returns `hcis`, `hcisByStep` and
  `frameCount` as `null`, and there is no `onResult`. Your backend reads the results afterwards. It requires
  `triggerAnalysis: false`: any other value, or an unknown value of `results`, throws `UnknownOptionError` before
  anything is touched. The default is `'fetch'`, today's behaviour. Not accepted in record mode. A capture that reuses
  the `captureId` of a session that already existed (a reloaded page) ends in `timeout`: pass a new `captureId` on
  every page load.
- **`captureProtocol({ stepOrder: 'any' })`** (experimental, not recommended yet): the steps of the plan open by their
  `order`, in the order you present them, once each. Its limits, each explained in the integration guide:
  - until the Engine deploys its fix, a session whose steps did not run in the plan's order gets no session HCIs, and
    an interpreted protocol receives a poorer interpretation;
  - `stop()` accepts steps that did not run only if all of them are `optional: true`, and finishing without them
    needs an Engine that accepts it: otherwise `stop()` ends in `timeout` with no other signal;
  - `end()` and `run()` hold the step's Final until the next `start()`, `run()` or `stop()`, so a failure of
    that Final comes out in the call that sends it, with the `stepOrder` of the held step;
  - call `stop()` at once after the last `end()`: more than 300 s later, the closing Final is refused with a 409;
  - closing the tab between the last `end()` and `stop()` loses the whole capture;
  - reloading the page with a Final held leaves that step without its Final unless it is presented again;
  - restarting a capture needs the first step presented to be step 1.

  A step outside the plan, or one that already ran, throws `StepSequenceError`; a declared `mediaPid` that is not
  one of the opened step's media throws `MediaUnknownError` (`E_MEDIA_UNKNOWN`) before anything is sent. A step that
  produced no sendable frame throws `EmptyStepError` at its `end()`, as with `'strict'`, and can be presented again. Every
  packet of a step whose `pid` is a uuid carries it as `stepPid`. The default is `'strict'`: the plan's order and
  the requests of 0.46.1. Not accepted in record mode, which follows the plan's order.
- **`PlanStep.pid`** (`string | null`, optional in the type): the step's public id in the Engine's script (`null` when the
  Engine does not send it), now copied into the plan in every mode. With `stepOrder: 'strict'` nothing sends it.
- **`E_RESULTS_FORBIDDEN`** (through `onError`, `recoverable: false`): `/results` answered a 403 that the SDK
  recognises as final, the Engine's `CAPTURE_TOKEN_SCOPE` or the `E_ROUTE_CLOSED` of a `capture-server` proxy with
  `participant: true`. The SDK stops reading results at once and the capture goes on without them, as a capture
  whose results never arrive (with `triggerAnalysis: false`, it ends in `timeout`). Pass `results: 'skip'` with
  such a token. On `/analyze` and `/analyze/stream`, a 403 `E_ROUTE_CLOSED` gives the
  `analysis.out-of-token-scope` warning, as the Engine's `CAPTURE_TOKEN_SCOPE` already did; its message says that
  proxy does not let the page request an interpretation, and to capture with `triggerAnalysis: false` and
  `results: 'skip'`. Any other 403 is read
  as in 0.46.1.

### Changed

- **Reloading the page after a step closed no longer waits about five minutes when the new load uses a new
  `captureId`.** If the previous attempt is still `processing`, the first packet of the new capture closes it and the
  capture goes on from step 1, instead of rejecting with `E_SESSION_DIRTY` until 300 s after its last packet. With the
  same `captureId` it still rejects with `E_SESSION_DIRTY`, now with a message that says to use a new one; with no
  `captureId` on the previous attempt, as in 0.46.1. `onWarning` gives `session.restarted-over-open` for this case
  too, with its own message (a recording being processed still ends with `POSITION_RESERVED` at the `/context`). Every
  `/cancel` the SDK sends on this path carries `?captureId=`, so it never closes the previous attempt: a proxy of your
  own must forward that query string on `/cancel` (`createEngineProxy` does). If `/context` fails on this path (other
  than with `POSITION_ALREADY_COMPLETED`, which keeps 0.46.1's text), the `context.failed` warning says not to
  invalidate the pair with a `/cancel` without a `captureId`. Against an Engine that does not protect a complete
  attempt yet, a reload while it is being computed closes it.
- **Where the Engine protects a complete attempt still being computed**, the new capture ends with `E_CONFLICT`
  (`reason: 'ATTEMPT_COMPLETE'`, new in `CONFLICT_REASONS`; `conflict.raw.stepsDeclared` carries the steps it declared).
  Do not retry: tell the person it was already finished and read its results when it is done.
- **`baseline.status` and `baseline.computed` on the protocol stream no longer give `stream.unknown-event`**: the
  SDK knows them and drops them silently, once the Engine sends them.
- **A 403 `CAPTURE_TOKEN_SCOPE` from `/results` stops at once with `E_RESULTS_FORBIDDEN`** (see **Added**). The
  Engine also gives that reason to an ordinary capture token used outside its scope (another mechanic or another
  capture): 0.46.1 re-read `/results` every 3 s until its deadline (240 s) and then emitted `E_HTTP`; no retry could
  succeed.
- **`bugs.url`** in `package.json` now points to the organization's support page.
- **`SECURITY.md`**: vulnerabilities are reported by email to a dedicated security address; it links the
  organization's security policy, which prevails over it, and asks not to include personal, face or voice data in
  reports.

### Deprecated

- **The `hci.warning` code and `ProtocolWarningEvent.hci`**: the Engine has stopped sending this event. It is still
  delivered to `onWarning`, with its `hci`, whenever an Engine sends it; it will be removed in a later version. For
  warnings that call for an action, use the micro-interventions (`interruption.offered`).

### Fixed

- **A capture that started while another attempt of the position was open no longer cancels that attempt.** Its
  `abort()`, a lost camera or a failed send now cancels with this capture's `captureId` (`?captureId=`), whatever
  `captureId` the open attempt in `"sending"` carries (another one, none yet, or this same one), as on the restart
  over `"processing"`, so the Engine closes nothing else. With 0.46.1 such a cancel closed the previous attempt, even
  once it was complete and being computed. A capture that starts with no attempt open cancels as before. A proxy of
  your own must forward that query string on `/cancel` (`createEngineProxy` does). If `/context` fails on that path
  (other than with `POSITION_ALREADY_COMPLETED`), `context.failed` says not to invalidate the pair with a `/cancel`
  without a `captureId`.
- **The trailing slashes of `uploadRecording`'s `url`** (also in `abandonUpload`) **and
  the `[...]` spans of the `startup.messages` overrides are now processed in linear time**: both could take
  quadratic time on a value with many repeated slashes or unclosed brackets. The results are identical.

### Documentation

- The integration guide's part on `'ladder-exhausted'` now names the limit kodec documents: a duplicated tab, a
  window opened with `opener` and a same-origin iframe share the tab's identity, so reading kodec's state in one
  while another is loading the speech model can still record a false mark.

## [0.46.1] - 2026-11-27

Requires `@neurologyca/kodec` 5.0.2 (it was 5.0.0); your package manager installs it with this package. This
package's API does not change. Pair it with `@neurologyca/capture-server` 0.21.0, as before.

### Fixed

- **A false `'ladder-exhausted'` is no longer recorded.** With kodec 5.0.0, anything that read kodec's state while
  the speech model was loading (`learnedState()`, `safeConfiguration()`, `canTranscribe()`, `capabilities()`,
  another copy of the kodec module on the page, or kodec's own `start()`) made the load in progress count as a death
  of the tab. From then on the device was refused transcription on that origin, for good, with the `stt` warning and
  `blocker: 'ladder-exhausted'`. Since kodec 5.0.1 it is no longer recorded.
- **kodec 5.0.2 builds its model cache keys in linear time.** A model URL part with many repeated slashes no longer
  slows them down; the keys are the same as before.

### What to do

- **A mark already recorded does not go away on its own.** A device that already reports `'ladder-exhausted'` keeps
  reporting it after the upgrade. The only way out is `kodec.forgetMemoryLimit()` (the `kodec` namespace this
  package exports; `NeuroCapture.kodec` with the CDN script), and only behind an explicit action by the person —
  never on start-up and never in an automatic retry. It erases everything kodec learned on that device and origin, a
  video-cost veto included, and it cannot tell a false mark from a real one: on a device that really runs out of
  memory, the next load kills the tab once more and the mark is recorded again. `forgetTranscriptionVeto()` does not
  change and still never calls it.
- If your `package.json` lists `@neurologyca/kodec` itself, set it to exactly `"5.0.2"`.

### Documentation

- The integration guide, in its section on a device left without transcription, no longer says that only
  `'video-cost-veto'` can be lifted: `'ladder-exhausted'` has its own part, with the exit above and an example.

## [0.46.0] - 2026-11-19

The first public release of `@neurologyca/capture` on npmjs.com. It requires `@neurologyca/kodec` 5.0.0, the on-device
analysis library that reads the camera and the microphone in the browser; this package depends on that exact version,
and your package manager installs it with it. What the capture produces is sent to the Neurologyca Engine, the cloud
API that computes the results. Pair this version with `@neurologyca/capture-server` 0.21.0: a 0.20.x backend refuses
the startup reports of a face model that fails its integrity check. If you are installing the package for the first
time, start with the README and the integration guide (`docs/INTEGRATION.md` in this package); the section below is
only for upgrading from the private previews.

### Upgrading from the private previews

The private previews (up to 0.45.0) were installed from a private registry. From this version on, the package comes
from the public npm registry and needs no token to install. The commands below are npm's; with pnpm or Yarn, use its
equivalent. If you upgrade both packages, do the scope, Node.js, lockfile and Check steps once.

1. **Remove the scope line and its token.** Note the old registry's host first: you will need it in the Check step.
   - **npm, pnpm, Yarn 1:** the host is in the `@neurologyca:registry=` line. Delete that line, and the `_authToken`
     line for that same host, from your project `.npmrc` and your user `~/.npmrc` (on Windows, `%USERPROFILE%\.npmrc`);
     with Yarn 1, check `.yarnrc` too. If another project on this machine still installs a preview, keep the lines in
     `~/.npmrc` and add `@neurologyca:registry=https://registry.npmjs.org/` to this project's `.npmrc` instead; project
     settings override user settings, and the check below then prints `https://registry.npmjs.org/`.
   - **Yarn 2 or later:** the host is in `npmScopes.neurologyca.npmRegistryServer` in `.yarnrc.yml`. Remove the
     `neurologyca` entry from `npmScopes`, and any `npmRegistries` entry holding a token for that host. Afterwards
     `yarn config get npmScopes` no longer lists `neurologyca`.
   - **Verify (npm, pnpm, Yarn 1):** from your project folder, `npm config get @neurologyca:registry` must print
     `undefined` or `https://registry.npmjs.org/`. Anything else means a setting is still active (the global npmrc, an
     `npm_config_*` environment variable, an `.npmrc` written by your CI or copied in a Dockerfile); `npm config ls -l`
     shows where it comes from. A CI secret used only for the old registry is no longer needed.
2. **Node.js `>=22.12`, before installing.** `engines.node` is now `>=22.12` (it was `>=18`): see **Breaking**.
   Upgrade the Node.js used to install and build, locally, in CI and in Dockerfiles; `node -v` must print 22.12 or
   later.
3. **Update the versions, without installing yet.** On a 0.x line `^0.45.0` does not reach `0.46.0`, nor does
   `^0.20.1` reach `0.21.0`, and the preview versions are not on npmjs. Edit the ranges in `package.json`, each only
   in the project that already uses that package: `"@neurologyca/capture": "^0.46.0"` in the project that runs in the
   browser, and `"@neurologyca/capture-server": "^0.21.0"` in the project that runs your backend. If your
   `package.json` lists `@neurologyca/kodec` itself, set it to exactly `"5.0.0"` now: the public registry has none of
   the 4.x versions or 5.0.0 pre-releases. Step 4 installs.
4. **Regenerate the lockfile and install.** Your lockfile still resolves `@neurologyca/*` to the old registry. Delete
   the lockfile **and** `node_modules` (npm keeps a hidden lockfile there that can bring the old addresses back), then
   run `npm install` once. This also re-resolves your other dependencies within their ranges: review the diff before
   you commit it.
5. **The guides were renamed.** `X.md` is now English and `X.es.md` Spanish; there is no `.en.md` any more. The
   section anchors inside them did not change, except two headings in each language: section 5 of the privacy guide
   (its size went from ~136 MB to ~145 MB) and, in section 3.3 of the integration guide, the warning about `/analyze`
   and `/analyze/stream` (it now names every field kept out of the body). A link only needs its file name updated,
   and a link to one of those two headings its anchor too:

   | Guide | Before (Spanish) | Before (English) | Now (Spanish) | Now (English) |
   |---|---|---|---|---|
   | Integration guide | `INTEGRATION.md` | `INTEGRATION.en.md` | `INTEGRATION.es.md` | `INTEGRATION.md` |
   | SDK options | `SDK-OPTIONS.md` | `SDK-OPTIONS.en.md` | `SDK-OPTIONS.es.md` | `SDK-OPTIONS.md` |
   | Privacy guide | `PRIVACIDAD.md` | `PRIVACIDAD.en.md` | `PRIVACY.es.md` | `PRIVACY.md` |
   | Transcription and bundlers | `TRANSCRIPCION-Y-BUNDLERS.md` | `TRANSCRIPCION-Y-BUNDLERS.en.md` | `TRANSCRIPTION-AND-BUNDLERS.es.md` | `TRANSCRIPTION-AND-BUNDLERS.md` |

   A link to `INTEGRATION.md` or `SDK-OPTIONS.md` that meant the Spanish guide does not break: it now opens the
   English one. Search your own code and docs for those file names. The READMEs keep their names: `README.md`
   (English) and `README.es.md` (Spanish).
6. **kodec 5.0.0.** The private previews used kodec 4.x or a pre-release of 5.0.0. If transcription is on, each
   device downloads the speech model once again (~145 MB) the first time it transcribes after the upgrade: kodec
   5.0.0 requests the model from its default host at a pinned revision, so the copy cached by an earlier version, a
   pre-release of 5.0.0 included, is not reused. Outside Safari and iOS kodec deletes the old cached copy; in Safari
   and on iOS it stays until the browser evicts it. Until the new copy is downloaded, `cacheStatus()` reports the
   speech model as not cached; `client.prepare()` can bring the download forward, before the capture. The exception
   is an app that serves the models from its own host (`selfHost.modelHost`): kodec does not pin the revision there
   and does not verify the files, so the devices get whatever that host serves, and a download happens again only if
   those files change. Nothing else changes for code that only uses this package. If it also imports
   `@neurologyca/kodec` itself, read kodec's own changelog, installed at `node_modules/@neurologyca/kodec/CHANGELOG.md`:
   coming from 4.x, its "Upgrading from 4.x" section; coming from a 5.0.0 pre-release, its "Upgrading from a 5.0.0
   pre-release" section. Keep your own dependency pinned to the exact kodec version this package depends on (`5.0.0`),
   so that only one copy is installed.
7. **Check.** `npm ls @neurologyca/capture @neurologyca/capture-server @neurologyca/kodec` shows the new versions of
   the packages this project uses: capture 0.46.0 and kodec 5.0.0, plus capture-server 0.21.0 where it is installed.
   No lockfile names the old registry's host any more.

### Breaking

Relative to 0.45.0, the last private preview; if you are installing for the first time, nothing here applies to you.
Coming from an older preview, also read the changelog inside the preview you have installed: this list does not
repeat what changed before 0.45.0.

- **`engines.node` is `>=22.12`** (it was `>=18`). It concerns the Node.js that installs and builds your app (and any
  server-side rendering that imports the package), not the browser: under an older Node.js, npm warns on install,
  and refuses with `engine-strict`.
- **`StartupFailReason` and `CaptureStartReason` gain `'integrity'`**, and `StartupMessageKey` gains
  `'face-model.integrity'` (`STARTUP_MESSAGE_KEYS` lists it). Nothing changes at runtime for code that already
  handles an unknown value. It only matters to code that must cover every member of these unions, such as a complete
  `Record<StartupMessageKey, string>` or a `switch` checked for exhaustiveness (a `never` in its `default`): add the
  new member, or the compiler reports it missing.
- **`SessionReport.transcriptionLoad.reason` gains `'integrity'`**: a speech model file that failed kodec's integrity
  check (see **Added**). The same applies: nothing changes at runtime for code that already handles an unknown value,
  and code that must cover every member of the union adds this one.

### Added

- **A face model that fails kodec's integrity check stops the startup.** When kodec 5.0.0 reports that a downloaded
  face model failed its integrity check, the startup of `captureProtocol` or `captureBaseline` rejects with
  `CaptureStartError` `{ stage: 'face-model', reason: 'integrity' }`, whose `subStage` is the failing step kodec
  reports, or `'face-asset'` when it reports none. The startup does not retry the model without the check. The
  `onStartupStage` event of the failed stage carries `reason: 'integrity'`, and so does the startup report sent to
  your `createStartupReportReceiver`. `client.prepare()` does not reject on it by default: it resolves with
  `outcome: 'failed'`, `face: 'failed'` and `messageKey: 'face-model.integrity'` (with `throwOnFailure: true` it
  rejects with `PrepareError`, whose `result` is that same object). If your backend still runs
  `@neurologyca/capture-server` 0.20.x, its startup-report receiver (`createStartupReportReceiver`) refuses these
  reports with `400 E_BAD_REQUEST`: upgrade it to 0.21.0.
- **A speech model that fails kodec's integrity check leaves the capture without speech.** kodec 5.0.0 checks the
  speech model files it downloads ahead from its default host; when one does not match, `enableLocalTranscription()`
  rejects and nothing is loaded by another route. The capture goes on without transcription: the `stt` warning carries
  `stage: 'speech'`, `subStage: 'stt-weights'` and `reason: 'integrity'` (no `messageKey`), the `speech` startup stage
  fails with `reason: 'integrity'`, and `SessionReport.transcriptionLoad` reads `{ outcome: 'failed', stage:
  'stt-weights', reason: 'integrity' }`. Where kodec does not download ahead (Safari and iOS, an injected
  `transformers` module, no Cache API or no room for the weights) and with `selfHost.modelHost`, the speech model is
  not checked, and the voice-activity model is never checked. The kodec pre-release that 0.45.0 depended on checked none
  of them, so this failure is new with kodec 5.0.0.
- **Under the `kodec` namespace export, kodec 5.0.0's `WHISPER_REVISION`, `MODEL_INTEGRITY` and `integrityFor()`**:
  the speech model revision kodec downloads by default, the SHA-384 of every file it downloads by default, and the
  entry of one URL. They come with the kodec version this package depends on; this package does not read them.
- **Startup message key `face-model.integrity`**, with its Spanish and English text in `STARTUP_MESSAGES`: the face
  analysis model failed its integrity check (a corrupted download, or a network that alters it); reload the page to
  download it again, or try another network.
- **`SECURITY.md`**: how to report a vulnerability privately, and which versions receive security fixes.

### Changed

- **Every published `.js` and `.cjs` file, the CDN bundle included, starts with a license banner**: a `/*! … */`
  comment with the package name and version, the copyright holder, the SPDX identifier
  `LicenseRef-Neurologyca-SDK-1.0` and the address of the license. The license requires keeping this notice; if you
  re-bundle, configure your minifier to keep `/*!` comments.
- **The guides were renamed** to `X.md` (English) and `X.es.md` (Spanish): the table is under
  **Upgrading from the private previews**.
- **Options whose names start with an underscore are internal.** They are no longer documented, are not part of the
  public contract, and may change or disappear in any version; such changes are not listed here.
- `package.json` now names the homepage and the repository, and a page for reporting a problem besides the support
  address.

### Fixed

- Reading a server-sent event that arrives in many small pieces (such as a large analysis result over a slow network) no longer takes time that grows with the square of its size.

