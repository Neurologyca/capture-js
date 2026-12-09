English · [Español](PRIVACY.es.md)

# Privacy, consent and telemetry

This document exists so that you can **write your record of processing activities** before
deploying `@neurologyca/capture`. It is not a sample privacy policy nor a list of good
intentions: it is the inventory of which data is captured, what leaves the device, whom it reaches, what
is left written on the person's device, what you can delete and what you **cannot**.

> **This is not legal advice.** It describes verifiable technical behaviour. The legal
> classification of this data, the applicable legal basis and the impact assessment depend on your
> jurisdiction, on your purpose and on whom you capture.

It describes this version of the package and the version of `@neurologyca/kodec` (the codec that runs in the browser)
it pins as a dependency.

---

## 1 · What category of data this is

**Biometric data, and in practice special-category data.** The SDK does not send images, but it sends
**478 3D points of the geometry of a face**, 52 expression coefficients (in MediaPipe FaceLandmarker's order) and the pose of the
head, up to 30 times per second, for the whole session. Under the GDPR that is personal data; if it is
processed for the purpose of uniquely identifying a person, it falls under **Article 9**. In
Illinois, Texas or Washington, BIPA and its equivalents have their own definitions that may
reach it.

**Not being a photograph does not take it out of scope.** And the product's purpose aggravates the
classification, it does not relieve it: what is inferred from those points are **affective states** of a
specific person. Plan the consent, the legal basis and the retention as you would for
any biometric data.

Volume, so that the figure is not abstract: a capture of **two steps** of about 30 s each sends in the order of
**1600 frames** to the Engine, and that capture's `/results` body is around **2 MB**.

---

## 2 · What leaves the device, exactly

The SDK starts kodec with `skipWs: true`: **kodec's WebSocket is not used**. Everything that leaves goes over HTTP to
your proxy, in batches (`POST /process-kpn-emo` every 5 s by default).

| | Leaves | When |
|---|---|---|
| `landmarks` | 478 3D points of the face | always |
| `blendshapes` | 52 expression coefficients | always |
| `headPose` | pitch / yaw / roll | always |
| `featuresMeta` | How to read the landmarks: frame resolution, CPU/GPU delegate, mode, thresholds, capture path and each frame's timestamp. Device metadata, not biometric | always |
| `gaze` | Gaze point and region, `isFixating`, spread and the stimulus rectangle, in % of the window. Behavioural data: **where the person looks and at what** | live only, if you pass a `gaze` (from `createGazeTracker`) to `captureProtocol`, and after calibration |
| `speech.text` and `sttByStep` | **the literal transcript** of the whole session and, separately, split per step with its timings, on the `Final` of the last step | only with transcription on (§4) |
| `rppg` | 3 colour scalars — the cardiac signal | only if you ask for `channels.pulse` |
| `audio` | 10 voice scalars: energy, ZCR, VAD, f0, `voiced`, HNR, centroid, rolloff, F1, F2 | only if you ask for `channels.audio` |
| `hands`, `body` | hand count and body presence | only if you ask for `channels.hands` / `channels.body` |

The last four are **off by default** (`ChannelSelection`). If you turn them on, they leave the device. Today, the
Engine this package targets accepts them (202) without using them in the analysis: they do not appear in what the
interpretation service receives, and the HCIs of an analysis are facial and gaze. That is the Engine's behaviour, not
the SDK's, and it may change: declare what you send, whether it is used or not.

**Live, along this SDK's path, what NEVER leaves:** not one pixel of video, not one audio sample. The frame is
processed in an `OffscreenCanvas` and discarded; the audio goes through the `AudioWorklet` and only
coefficients leave.

**In record mode it is the other way round: video and audio are recorded.** With `createRecordingClient` (or
`mode: 'record'`) the device (phone, tablet or desktop) records video and audio (the audio, raw
as in §3) and keeps the recording in chunks in IndexedDB (`neuro-capture-recordings`) until it is uploaded or
released: `uploadRecording` deletes the local copy once the receiver has stored it and notified it, `release()`
deletes it without uploading it, and an `abort()` before it is delivered or a recording that is lost (the video track
ended, the recorder failed or there was no room: `E_RECORDING_LOST`, `E_STORAGE_FULL`) delete it without delivering
it. What nobody releases expires **72 h** after the first chunk and is swept the next time that page creates a
recording client, starts a recording, releases or lists the pending ones; if nobody comes back, it stays on the device
until the browser or the person clear the site's data. The recording is uploaded **to your receiver**
(`createUploadReceiver` from `@neurologyca/capture-server`, in your storage), and the processor that replays it
downloads it from there with a signed URL (§10). Deleting the copy in your receiver is up to your backend
(`receiver.remove(captureId)`, after the `interpreting` or the `succeeded` webhook, whichever comes first, or according
to your retention).

**The recording travels with its manifest**, and it carries more than ids. Besides `captureId`, `userProtocolId`,
`protocolMechanicId` and the boundaries of each step, it carries the browser's full `userAgent`, `sdkVersion`,
`handheld` (whether it is a phone or tablet), the source it was recorded from (`client.input`: `camera`, `stream` or
`video`), the recorder's codec, bitrate and resolution, the orientation and
`facingMode`, the stretches with the tab hidden, the audio and video gaps, the stimulus timing samples and
`serverClockSkewMs`. It is stored in IndexedDB with the video, uploaded to your receiver and read by the processor. The
user-agent, next to the IP your receiver sees, is classified the same way as the logs of §6.

⚠️ **A clarification that matters for your record.** kodec's documentation warns that its KPN
frame carries an **80-band log-mel spectrogram** of the voice, from which «a partial reconstruction of the content
cannot be ruled out». **That block travels over kodec's WebSocket, which this SDK does not
open.** What the `channels.audio` channel puts into the Engine frame are the **ten scalars** of the
table, not the spectrogram (`BackendFrame`). Even so: f0, the formants (F1/F2) and the
HNR **describe the voice of a specific person**. They are voice data, not aggregate metrics.

And the version of kodec this package depends on has no path that transmits raw audio: the
audio that leaves the device, in record mode, travels only inside the recorded video.

---

## 3 · The audio is captured RAW, and that makes it more identifiable

When transcription is on, the SDK opens the microphone like this:

```ts
// how the SDK asks for the microphone when transcription is on
await navigator.mediaDevices.getUserMedia({
  video: true,
  audio: { autoGainControl: false, noiseSuppression: false, echoCancellation: false },
})
```

**No automatic gain control, no noise suppression and no echo cancellation.** It is
deliberate: kodec derives the affective features from that same microphone —energy (arousal),
shimmer, HNR— and AGC normalises the volume continuously, which is exactly what destroys them.

**The consequence has to be stated in full: the raw signal is *more* identifying than the processed one.**
It keeps the real dynamics of the voice, the background noise of the room and the timbre without normalisation. A
processing record that assumes «telephone-quality audio, hard to attribute» is describing something else.

Two more limits that kodec declares, and which you should not promise beyond:

- **`audio_quality.trust` only sees the browser layer.** It does not detect the AGC of Bluetooth
  headphones, Windows microphone enhancements or the voice isolation of macOS/iOS.
- **On iOS the value is `unknown`**, because WebKit does not implement that constraint. `unknown` **is not
  «off»**: it is «not known».

---

## 4 · The literal transcript goes into an LLM prompt

It is not a summary, nor a list of keywords, nor a score. **It is what the person said.**

The path, end to end (what reached the Engine can be read from your backend, §9.4):

1. **Where it is transcribed depends on the mode.** Live, Whisper runs **in the browser** and the audio is not
   transmitted anywhere. **In record mode, the audio leaves the device inside the recording** and the transcript is
   produced by the processor, on the server, from the uploaded video; each step carries in `sttByStep` the model that
   transcribed it (`sttModel`).
2. The text of the whole session travels as `speech.text`, and split per step in `sttByStep`, on the `Final` of the
   last step (live, the SDK attaches it in the browser; in record mode, the processor's replay does).
3. The Engine folds it into **`engine_output.session.context_text`**.
4. Today, with the Engine this package targets, that field travels **literally** in what the interpretation service
   receives, which uses it to write the interpretation with an LLM. It also travels **per step**, as
   `steps[].transcript`, taken from `sttByStep`.

What arrives with it today: `speech.text` whole; the phrase of `PATCH /query` as `context_phrase`; `reason` and
`source` of `POST /context` inside each step. Not arriving today: `speech.startMs`/`endMs`/`spokenMs`, `language`,
`accuracy`, `list` and `sttCutBy`. Which fields the Engine passes to the interpretation service is the Engine's
decision, not this SDK's, and it cannot be inspected from outside; what you can read is what reached the Engine (§9.4).

Three things this forces you to put in the record:

- **Anything said in front of the microphone while a step is open may end up in the
  prompt**, including what a third party passing through the room says. The SDK pauses the recogniser between
  steps on purpose, but within a step it filters nothing.
- **Today, no identifier of the person accompanies the text.** In what the interpretation service receives, `name`,
  `externalId`, `app_user` and their variants do not appear. What travels is `tenant_id`, `tenant_name`, `protocol`,
  `user_protocol_id`, `protocol_mechanic_id`, `narrative` and `engine_output`. **That allows the user's `name` to be
  an opaque label without degrading the report**, and it is the cheapest mitigation you have.
- **Set the transcription language**: with `createProtocolClient` it is `transcribe.language`; if you do not set it,
  kodec falls back to the page's language. A page in English capturing in Spanish returns **translated text,
  well punctuated and wrong** — and that is inaccurate personal data, with everything that implies.

---

## 5 · Turning on transcription downloads ~145 MB from a third-party CDN

Turning on transcription makes **the device of the person in front of you** request from
servers that are neither yours nor ours:

| What | From where, by default (kodec decides) |
|---|---|
| MediaPipe runtime and `.task` files (always, with or without transcription) | `cdn.jsdelivr.net` and `storage.googleapis.com` |
| transformers.js 4.2.0 | `cdn.jsdelivr.net` |
| **The Whisper weights — `onnx-community/whisper-base` q4, ~145 MB** | the Hugging Face hub (`huggingface.co` → `*.hf.co`) |
| The onnxruntime-web binaries | On the WebGPU path with JSPI, `cdn.jsdelivr.net`; on the others, from wherever transformers.js decides |
| The Silero VAD model (`@ricky0123/vad-web` 0.0.30, ~2.2 MB; only if you ask for `transcribe.sileroVad`, off by default) | `cdn.jsdelivr.net` |

**That reveals to those third parties the end user's IP, their user-agent and a usage pattern**, even though
no captured data reaches them. And it is not a minor download: over a mobile network, getting the model ready can take
**95.5 s**.

It is downloaded **once per origin** and stays in the browser's **Cache Storage** (§7).

### Self-hosting it: what can be done

| Asset | Self-hostable from the SDK? | How |
|---|---|---|
| MediaPipe module | **Yes** | `kodec: { visionUrl }` |
| MediaPipe WASM | **Yes** | `kodec: { wasmUrl }` |
| Face / hand / body `.task` | **Yes** | `kodec: { faceModel, handModel, poseModel }` |
| transformers.js | **Yes** | `transcribe.selfHost.transformersUrl` (or `transcribe.transformers`, the module already imported by your bundler) |
| **Whisper weights (~145 MB)** | **Yes** | `transcribe.selfHost.modelHost` |
| The onnxruntime-web binaries | **Yes** | `transcribe.selfHost.wasmPaths` |
| The Silero VAD model (only if you ask for it) | **Yes** | `transcribe.sileroVad: { url }` |

`KodecTuning` forwards the first three. The three for the voice go in `TranscribeConfig.selfHost`
(`{ modelHost, transformersUrl, wasmPaths }`), which the SDK forwards to kodec's `enableLocalTranscription()` **key
by key**, and only those that have a value: a key you leave out, or that arrives `undefined` because its environment
variable was not set, is not sent, and kodec uses its CDN for that file. `selfHost` is valid in your configuration
and in the `transcribe` of the tenant's `neuro.config.json`, which are merged field by field
([`SDK-OPTIONS.md` §1.5](SDK-OPTIONS.md#15--voice)). The three are needed together for a deployment with no third
parties: they are three different downloads from three places. `wasmPaths` is valid on any path, not only on the
WebGPU one with JSPI: kodec uses its own paths before the library's when loading the recogniser, and the SDK also
passes them to kodec's preliminary check (`canTranscribe`).

**Silero, separately.** `transcribe.sileroVad` (off by default) is forwarded to kodec as is, and in its object form
it carries `url` (`TranscribeConfig.sileroVad`): kodec downloads the model from that URL and, without it, from
`cdn.jsdelivr.net`; with `true` or `'measure'` it always uses the default one. If you turn it on in a deployment with
no third parties, pass it `{ url }` with your copy of the model.

```ts runnable
import { createProtocolClient } from '@neurologyca/capture'

// The recogniser's three downloads, from your own origin instead of a third-party CDN.
const client = createProtocolClient({
  baseUrl: '/engine',
  taxonomy: { contextId: 'your_context_id' },
  transcribe: {
    language: 'es-ES',
    selfHost: {
      modelHost: '/vendor/models/',                              // the Whisper weights (~145 MB)
      transformersUrl: '/vendor/transformers/transformers.min.js', // transformers.js itself
      wasmPaths: '/vendor/ort/',                                 // onnxruntime-web's .wasm binaries
    },
  },
})
```

⚠️ **`wasmPaths` as a string is a prefix that ends in `/`, and under it kodec asks for a specific pair.** With WebGPU
and JSPI, `ort-wasm-simd-threaded.jspi.mjs` and `ort-wasm-simd-threaded.jspi.wasm`; with WASM, and on WebKit (Safari,
and every browser on iOS), `ort-wasm-simd-threaded.mjs` and `ort-wasm-simd-threaded.wasm`. Serve both pairs. If a file
of the pair it needs is missing, speech does not start: an `stt` warning with `cut.code: 'stt-runtime-missing'` and the
missing URL (the transcription guide, §10). `TranscribeConfig.selfHost.wasmPaths` also takes an object, `{ wasm, mjs }`,
which points at the exact files; on WebKit, at those two of the plain build. It affects speech only; the face is
unaffected.

So, for a privacy-sensitive deployment, **the real options are three**: accept the third-party
download and declare it, do not turn on transcription, or **self-host everything** (the three for vision, the three for the
voice and, if you turned on Silero, its `url`).

**Check it in your deployment.** The SDK hands those URLs to kodec; what kodec downloads with them is kodec's. Before
declaring «no third parties», open the browser's network tab during a real capture with transcription and confirm
that no request leaves your origin.

**CSP.** If your page carries a strict `Content-Security-Policy`, those downloads are blocked and
transcription does not start: the symptom arrives as `transcription.workerBlockedByCsp` in the session
report (§9). Without self-hosting, you will have to allow at least `cdn.jsdelivr.net`, `storage.googleapis.com`,
`huggingface.co` and `*.hf.co`. Self-hosting everything, only your own origin, **as long as Silero is off or carries
its `url`**: with `sileroVad` on and no `url`, the model still comes from `cdn.jsdelivr.net`, and you have to
allow it.

⚠️ And an independent warning to be read together with this one: **whoever decides those URLs decides what code runs
in your page.** `visionUrl`, `transformersUrl` and `wasmPaths` load **code**, not data. Fix them in
your build; never take them from a query string or from an editable remote configuration. That includes the
tenant's `neuro.config.json` if someone who is not you can edit it: it is public, and a `selfHost` in it decides
what code your page loads.

### Preparing before starting brings those requests forward

`client.prepare()` and `prepareCapture()` download the same things, from the same places and with the same
configuration (`kodec.*` and `transcribe.selfHost` apply the same way), but **before the person starts**: while they
fill in a form or read the instructions, perhaps before they decide whether to start, and even if they never start.
So the IP and the moment of use reach those third parties earlier, and in sessions that end in no capture. By default
only the face is prepared, about **13.5 MB** (the vision bundle, MediaPipe's WASM and the face model); speech, about
**170 MB** (145 MB of weights, 22.5 MB of onnxruntime's runtime and the library), only if you ask for it with
`models: { speech: true }` (or `prepare: { speech: true }` in `prepareCapture`). On Safari and iOS speech is not
prepared: it is downloaded when the capture starts, as without `prepare()`.

**Downloading speech asks no microphone permission** and does not open the camera: the person sees no dialog, so
nothing tells them that this data of their plan is being spent. Ask for speech when spending it is acceptable, for
example after the person agrees to their microphone being used (§8). The preparation never calls the Engine nor sends
anything captured: there is nothing captured.

---

## 6 · Identifiers: what travels in a URL and will end up in logs

**The `userProtocolId` goes in the path of almost every call**:
`GET /user-protocols/{up}`, `GET /user-protocols/{up}/mechanics/{pm}`,
`GET /user-protocols/{up}/{pm}/sessions`, `GET /results/{up}/{pm}`, `POST …/{pm}/context`,
`PATCH …/{pm}/query`, `GET /stream/{up}`.

Two more identifiers travel in a URL:

- **The baseline carries the user's `externalId` in the path**: `GET /users/{externalId}/baseline` and
  `POST /users/{externalId}/baseline`. It is the identifier you choose for the person: if it is their email or their
  name, it ends up in the same logs. One more reason for it to be an opaque label (§10, point 2).
- **Cancelling a position carries the `captureId` in the query**: `POST …/{pm}/cancel?captureId=…`. If the
  `captureId` is yours, do not put personal data in it (§9).

The practical consequence, and it has to be written in the record: **those identifiers will be left in the
access logs of your proxy, of your CDN and of any load balancer it passes through, next to the person's IP and
user-agent.** The `userProtocolId` is the primary key of a biometric capture; treating those logs as
«server logs with no personal data» would be a classification error. Decide their retention the same way
you decide that of the results.

What does **not** travel in a URL, and is worth knowing so as not to over-declare:

- **Not the token.** Behind the proxy of `@neurologyca/capture-server` (`createEngineProxy`), the
  browser has no token: the proxy adds it and no browser request carries `Authorization`. If you integrate
  without that proxy (`getToken`), it goes in the `Authorization` header, on the SSE too: the stream is opened with
  `fetch`, not with `EventSource`.
- **The tenant's `apiKey` never reaches the browser.** Your backend holds it
  ([`INTEGRATION.md` §2.1](INTEGRATION.md#21--the-common-part-the-token-and-the-engine-proxy)).
- **`kodecSessionId`** (in the session report, §9) is the id kodec generates for that capture and
  it travels **only once**, there. The `userProtocolId` is deliberately **not** used for that: kodec's
  packet is forwarded to `onSignals` at frame rate, and putting the biometric primary key there would
  put it into your telemetry thirty times per second.

⚠️ **If the browser receives a token (`getToken`, without the `capture-server` proxy), that token also authorises
administering your tenant**: with it, `POST` / `PATCH` / `DELETE /users`, `POST /user-protocols` and `/analyze`
work. The browser/server separation of the two packages **protects against error, not against the attacker**. Which
routes your proxy opens is tabulated in [`INTEGRATION.md` §3.3](INTEGRATION.md), and the list of the ones that
must **not** be opened, in its §2.9.

---

## 7 · What is left written on the person's device

kodec writes the first four rows; the recording is this SDK's; the transcript does not touch the disk.

| What | Where | What it contains | Expiry | How it is deleted |
|---|---|---|---|---|
| Record of the «memory ladder» | `localStorage`, key **`kodec.stt.v4`** | Only facts about the **device**: whether a configuration killed the tab and with which binary, the worst stall and the worst latency measured, the browser's major version, model-load timestamps. **No text, no speech timings, no person identifiers** | **None.** It persists indefinitely | kodec's `forgetMemoryLimit()` deletes the whole key |
| Tab nonce | **`sessionStorage`**, key **`kodec.stt.tab`** | A random identifier of **that tab**, so that two tabs do not overwrite each other's record | **Dies with the tab** (it survives a reload, by design) | Closing the tab |
| Obsolete keys | `localStorage`, **`kodec.stt.v3`** and **`kodec.stt.intentando.v2`** | Records of earlier versions | — | **Kodec deletes them itself** when it reads the record; they are not migrated |
| Weights of the voice model | **Cache Storage** (transformers.js does it) | ~145 MB of Whisper. It is not personal data, but **it reveals that this origin used transcription** | Until the browser or the person clear the site's data | `forgetMemoryLimit()` does **not** touch it |
| Recording in record mode (only `createRecordingClient` or `mode: 'record'`) | **IndexedDB**, database `neuro-capture-recordings` (version 2): the `chunks` store (the chunks) and the `recordings` store (one row per complete recording) | **The person's video and audio**, in chunks; and, per complete recording, its manifest (with `captureId`, `userProtocolId`, `protocolMechanicId`, the boundaries of each step, the browser's `userAgent` and the recorder and device data listed in §2), the type and the size | It expires **72 h** after the first chunk, but it is only deleted when that page uses recording again; if it does not come back, until the site's data is cleared. The sweep **skips** a recording whose upload is under way (§7, below) | `uploadRecording` (after it is stored and notified in your receiver), `release()`, an `abort()` before it is delivered, or a recording that is lost (`E_RECORDING_LOST`, `E_STORAGE_FULL`) |
| Accumulated transcript of the session | kodec's **memory**, not disk | **The literal text and its speech timings** | Until it is released | The SDK releases it on close (below) |

**What preparing leaves.** What `prepare()` downloads stays where a capture leaves it: speech's weights in **Cache
Storage** (the row above) and the face's files in the browser's HTTP cache. It stays **in the person's browser** even
if they never capture, until the browser or the person clears the site's data; with `level: 'cache'` (and with
`prepareCapture()`, from another page) that is all it does. `level: 'memory'` also loads the models into the page's
memory, and without `keepPrepared` `client.release()`, the page going away or the capture that uses them release them.

**What `keepPrepared` keeps.** With the option, the capture does not release them: the client keeps, from one capture
to the next, what was prepared and what the captures and baselines loaded themselves, until `client.release()`, the
page going away (`pagehide`, also on entering the bfcache) or kodec leaving a part unusable. Whoever releases them is
you, with `client.release()`, or the browser when the page goes away. What is kept is models, not what was captured:
each session's transcript is released when it closes all the same (below), and nothing goes to disk. But MediaPipe's
face model **may carry state from the last frame** of one capture into the next (kodec restarts its timestamps in
each session, not that internal state), and the person of the next capture may be someone else. If in your case one
device passes from one person to another and that is not acceptable, do not turn the option on, or call
`client.release()` between one person and the next.

✅ **The SDK releases the in-memory transcript for you.** When the capture closes, the SDK asks kodec for the
transcript with `sessionSpeech({ consume: true })`, which returns it and releases it from kodec. What stays alive from
there on is the copy the SDK hands you and **the one you keep**. If your policy has a client-side retention period,
start counting it there.

**Live, the client persists nothing captured to disk.** There is no session buffer, no
queue, no backup copy of landmarks or audio. **In record mode it does persist** (the recording row, in the table):
the video and the audio stay in IndexedDB until they are uploaded, released or lost. What nobody
releases expires 72 h after the first chunk, but it is only deleted the next time that page uses
recording (creates a recording client, records, releases or lists the pending ones); if it does not come back, it stays on
the device until the browser or the person clear the site's data (§2).

Three clarifications that change what you can declare:

- **The 72 h sweep skips a recording whose upload is under way**, in that tab or in another: the one whose
  `neuro-upload:<captureId>` lock (Web Locks) is held or waited on, read when the sweep starts. Without Web Locks, or
  at the exact edge of the 72 h, an upload can still lose its chunks; it fails safe (`E_UPLOAD_LOCAL_UNREADABLE`), it
  never sends anything corrupt
  ([`INTEGRATION.md` §4.4](INTEGRATION.md#44--pending-recordings-shared-devices-and-what-is-released-when)).
- **A recording the SDK refuses does not open the camera or write anything.** A `captureId` that already has a recording (or
  chunks of one) in that browser is refused with `E_CAPTURE_ID_IN_USE` before asking for the camera, without touching what is stored;
  a browser that cannot record MP4/H.264 is refused with `E_RECORDER_UNSUPPORTED` before the camera, the
  orientation and any call to the Engine. In both cases no permission is asked, there is no preview and there are no chunks.
- **A shared device keeps everyone's recordings** until they are uploaded: the list of pending ones
  returns them all, and filtering by the current user's `manifest.userProtocolId` before uploading is yours (the receiver,
  in any case, rejects someone else's capture before the first byte).

---

## 8 · Consent

**Kodec cannot verify consent, and neither can this SDK. You set the moment.** The SDK opens the camera (and the
microphone when it applies, below) only when your code calls `captureProtocol`, `captureBaseline`, `calibrateGaze` or `watchQuality`. What you
have to do: collect consent **before** that call, make it only from a gesture of the person (a click on your button, after
they have accepted) and never make it without consent. That gesture is the point by which your consent collection
has to be already done, not after.

**When the microphone is requested, by mode:**
- **Live**, only if there is transcription. Without it, the permission request is for the camera only.
- **In record mode, always**: the audio is recorded with the video, and there is no transcription to decide it.
- **The baseline (`captureBaseline`)**, never: camera only.
- **The gaze calibration (`calibrateGaze`)**, never: camera only, and nothing of it is transmitted — the frames only
  feed the gaze tracker on the device.
- **The quality watch (`watchQuality`)**, never: camera only, and nothing of it is transmitted — the frames only
  feed the quality flags on the device.

Requesting the microphone changes the permissions dialog the person sees, and it changes the category of data you
process.

What an informed consent has to be able to say here, with the facts of this document:

- That **the geometry of their face** will be captured up to 30 times per second, and that this is
  biometric data.
- Live: that **no video or audio is recorded**, and that no image leaves the device (§2). In
  record mode: that **their video and their audio are recorded**, that it is kept on their device until
  it is uploaded, and where it is uploaded to and who deletes it (§2).
- If you track their gaze (`gaze`, live only): that **where they look and at what** is recorded (§2).
- If there is transcription: that **what they say is transcribed and the text is sent**, where it is transcribed
  (live, in their browser; in record mode, on the processor's server, from the uploaded audio), and that a
  language model reads that text to write the interpretation (§4).
- If there is live transcription: that their device **will download ~145 MB from third-party servers**, and
  which ones (§5).
- What the interpretation is for, who reads it and **how long it is kept** — and what
  §10 says about deletion.

⚠️ **Live, who turns transcription on.** With no `transcribe` either in your configuration or in the
tenant file, there is no transcription and no microphone. But a `transcribe` in the tenant's `neuro.config.json`
turns it on even if your code does not ask for it, and `transcribe: false` in your configuration always turns it off.
If you do not want the microphone, pass `transcribe: false`. A microphone permission the person did not expect is
a consent problem, not a configuration detail.

---

## 9 · Telemetry: `SessionReport` is all you have

It is **the SDK's only client-side telemetry**, and without it a field capture cannot be diagnosed: a broken
recogniser and a silent room, for instance, can only be told apart by reading it (§9.1).

It is received only once per capture, through `onReport`:

```ts runnable
import { createProtocolClient } from '@neurologyca/capture'

const client = createProtocolClient({
  baseUrl: '/engine',                                   // capture-server's proxy: no getToken
  taxonomy: { contextId: 'your_context_id' },
  onReport: (r) => {
    void fetch('/api/telemetry', { method: 'POST', body: JSON.stringify(r) })
  },
})
```

It fires **exactly once**, through the first terminal path to arrive: a clean `stop()`, an
`abort()`, or a session that ended some other way. **It does not travel in the POST**: it is yours and it stays on
your side.

**What it carries:** counters, milliseconds, booleans and error codes; configuration and device strings (the
transcription language and where it came from, model, `dtype`, the recogniser's backend and artefact, delegate and
capture path); diagnostic error messages (why the voice worker did not
start, the reason for the cancellation); and technical identifiers of the capture (kodec's session id,
`correlationId`, `captureId` and, per step, its `type` and its `mediaPid`). **It carries no transcribed text, no
landmarks, and not the `userProtocolId`.** Three of those identifiers may be **yours**: you choose the prefix of
`correlationId` (the client's `correlationId`), `captureId` may be a uuid you pass
to `captureProtocol`, and a baseline's report (`captureBaseline`) carries as `correlationId`
`baseline-<externalId>`, with the user's `externalId`. **Do not put personal data in them**: they travel in this report and in the
requests to the Engine. On that condition, the report can be sent to your telemetry without
reclassifying it.

### 9.1 · ALWAYS start with `transcription.vad`

**The other counters measure what reached the model. The VAD discards before that.** So a silent
room and a broken recogniser **look identical** if you do not read this block first. A report like this one:

```
emitted: 0 · discardedRepetitionLoop: 0 · discardedEmpty: 0 · discardedLowConfidence: 0
discardedBySilero: 0 · confidenceMeasured: 0 · pending: 0
vad: { utterances: 6, voicedFrames: 1096 }   ← the microphone, perfect
```

has the exact shape of an empty room, with the VAD proving the opposite.

| Reading | What it means | What to do |
|---|---|---|
| `transcription === null` | No recogniser was ever attached: transcription off, or the STT start-up failed | Look for the `stt` warning, which carries the cause in writing |
| `vad === null` | Kodec counted nothing | The transcriber never came to exist, or the version did not report it |
| `vad.utterances === 0`, low `voicedFrames` | **Nobody spoke, or the mic made no sound** | Microphone muted in the system, or a dead input chosen by the browser |
| **`vad.utterances > 0` and `emitted === 0`** | **The mic worked and the model emitted nothing** | Look at the `discarded*` first; then `inferenceErrors` and `codecErrors` |

That last case is so concrete that the SDK **already warns you on its own**: it emits the `stt.silent` warning, with three
guards against false positives. With kodec 4.0.2 or later its common causes are utterances discarded for low
confidence, repetition loops or Silero: look at the `discarded*` in the table of §9.2. The guide «Transcription and
bundlers» says how to tell them apart: [`TRANSCRIPTION-AND-BUNDLERS.md`](TRANSCRIPTION-AND-BUNDLERS.md).

### 9.2 · The rest of the `transcription` block

| Field | What for |
|---|---|
| `emitted` | Utterances with text. `0` is a **measured** zero; `null` is «not measured» |
| `inferenceErrors` | Inferences that **threw** (kodec ≥ 4.0.2). Next to `vad.utterances`, it tells a broken transcriber from a silent room |
| `discardedEmpty`, `discardedLowConfidence`, `discardedBySilero`, `discardedRepetitionLoop`, `discardedAnnotationOnly` | Which filter ate the utterances. One above zero **names** the culprit |
| `retriedSplit`, `recoveredMs` | 15 s `max-length` cuts with low confidence that kodec retried split into two halves instead of throwing them away, and the ms of speech it rescued (kodec ≥ 4.1.3; `null` with an earlier one). Their ratio says whether the retry pays off in your captures |
| `discardedAntiStuck`, `discardedAntiStuckMs` | Speech that the **VAD** threw away as continuous noise after three forced 15 s cuts with no pause: it never reached the model, so no counter above sees it. How many stretches and how many ms they added up to. Typical of long answers without pauses; read it with `vad.discardedNoise`. `null` if nobody was counting, and `discardedAntiStuckMs` also `null` if some discard did not state its duration. The SDK counts it without reading the event's text |
| `confidenceMeasured` / `confidenceUnmeasurable` | Whether the inference got to run. ⚠️ They count **per instance** of the transcriber, not per session |
| `confidenceFilter: 'inoperative'` | `discardedLowConfidence` is **not** reliable in that session |
| `modelLoad` | What it cost to have the model ready. **`null` is the answer to «did the weights arrive?»** |
| `usesWorker: false` | The inference ran on the main thread: **video freezes of 5.4–18.4 s**. It reframes a poor frame count |
| `workerBlockedByCsp`, `workerFailedBecause` | Your CSP, or why the worker did not start |
| `pending`, `lostOnClose`, `flushTimedOut`, `flushMs` | The queue at close: it explains the latency and predicts the lost text. ⚠️ `flushMs` is the flush of the **last** step, and it may include the inference of the previous step's tail if it was still in kodec's chain: its `flush()` waits for the whole chain |
| `cutBy` | Kodec **switched off** transcription mid-way. `when` says whether it was at the gate or while running |
| `stepsTranscription[]` | One entry for **each** opened step: `{ order, type, transcribed }` and, per step and **with no text**, `emitted`, `spokenMs`, `cutsMaxLength` (forced `max-length` cuts), `retriedSplit` and `recoveredMs` (utterances rescued by the retry in halves, and their speech), `discarded` (`transcript-discarded` events, only counted), `discardedAntiStuckMs` and `discardedMs` (all the speech thrown away in the step, anti-stuck included). All `null` in a step with `transcribed: false`. Utterances are attributed by their timestamps, and discards too since kodec 4.1.3, which puts them on all but the anti-stuck one; with no timestamp, to the open transcribed step or to the last one that closed. The SDK never reads the text of a discard. Details in [`INTEGRATION.md`](INTEGRATION.md), «How much of each step was transcribed» |

### 9.3 · The rest of the report

- **`clock`** — the frame clock. It measures, per frame, `arrival − kodec timestamp`. A growing `slopeMsPerSec` is
  the pipeline falling behind; `head` and `tail` compare the beginning with the end. **`clock === null` means not a
  single frame arrived**, which is the diagnosis of a camera that never locked onto a face. `saturated` flags that
  some percentile went off the scale — it does not invalidate the `p50` next to it.
- **`speech`** — `unattributed`, `undetailed`, `windowPartial`, `maxArrivalLagMs`, `outOfOrder`,
  `outsideSession`. **Read `maxArrivalLagMs` first** when the per-step transcript looks wrongly
  attributed: it is the only one that sees the known fault (a hidden tab suspends the `AudioContext` and
  all the timestamps end up shifted forward by the same amount, which keeps the sequence monotonic and fools the
  other two). ⚠️ It is a number **with no threshold**: a step that ends in silence reports seconds here by
  construction.
- **`codecErrors`** — how many times each kodec error code fired, **counted by the SDK**. It is
  the only thing in the report that **does not depend on kodec being able to see its own failure**, and that is why it exists:
  an inference that dies inside the worker moves none of kodec's counters, which then claim
  a `0`.
- **`hiddenMs`** — milliseconds with `document.hidden` while the session was open (since 0.21.0);
  `null` if there is no `document`. Cross it with the `capture.throttled` warning. **`cancel`** may come filled in
  after a `stop()` in an invalid session: it says whether the SDK cancelled the position and, if not, why.
- **`alignmentMisses` / `framesBeforeFirstPacket`** — «arrived late» and «nothing had arrived yet» are
  different faults and are counted separately on purpose.
- **`endedBy`** — ⚠️ **trap**: it says **how the life cycle closed**, not whether the analysis arrived. An
  `endedBy: 'stop'` lives perfectly well with an interpretation that never arrived. For that, `onError`.
- **`captureQuality`** — **the fps kodec measures of itself**, summarised over the whole session
  from the event it emits once per closed window of ~1 s. It carries `fps` (the last window),
  `minFps`, `maxFps`, `windows`, `delegate`, `capture` and `droppedTotal`. They are **three** rate figures
  and not one on purpose: the spread within a single session is greater than almost any
  difference someone would want to conclude from a single number. **`minFps` is the one that explains a
  session with no pulse** — the estimator stops estimating below 8 fps. And `delegate: "CPU"` explains
  a whole slow session: on CPU the rate falls to about a quarter. `droppedTotal` saturates
  at 65,535, as on the wire.
- **`transcriptionSetup`** — what the recogniser was set up with: `backend`, `model`, `dtype`,
  `artifact`, `language`, `languageSource`, `usesWorker`, `sileroReady`, `modelReason`,
  `deviceFellBackFrom`, `diarization`, `provisionalVetoLifted` (the provisional veto this session
  deleted by proving it delivers video, or `null`: `executor`, `browser` —the browser's major version—,
  `reason`, `stallMs`, `latencyMs`, `baseFps`, `provisional`, `model`, `atEpochMs` and `magnitude`; until
  then they only lived in the browser's storage). Two that are worth it on their own: **`usesWorker: false` means
  that every utterance STOPS the video while it lasts**, and **`languageSource`** says where the
  language came from — if it says it was auto-detected, the text may come back translated into English without anything
  failing.
- **`modelDownload`** — whether the weights arrived, aggregated per file: `files`, `filesDone`,
  `loadedBytes`, `totalBytes`, `totalKnown`. ⚠️ **`totalKnown: false` is the normal case**, not a failure:
  without `Content-Length` there is no total to compare against, and then the percentage shown
  during the download means nothing.
- **`transcriptionLoad`** — how the speech model load ended, as kodec told it: `outcome`, `stage` (the sub-stage it
  ended in), `reason` and `ms`. `null` if it was never attempted or not reported (no transcription, your own provider,
  a cap that ran out before the load, or an abort during the speech start): `null` does not mean all went well.
- **`kodecSessionId`** — correlates this report with kodec's logs: kodec stamps it on every packet
  and on every `utteranceId`.
- **`device`** — what the capture ran on
  ([`INTEGRATION.md` §3.6](INTEGRATION.md#36--preparation-screen-and-slow-startup), «The device of the capture»):
  coarse classes inferred from the browser (`handheld`, `os`, `browser`), the source (`input`) and the video track at
  the first frame (`track`: size, rate, which camera, orientation). **No identifiers and no versions**: not the user
  agent, not the device's model, not the version of the browser or of the system. It stays where the rest of the
  report stays: in the browser and in whatever you do with `onReport`; in a deferred capture, in the replay's report,
  which the processor keeps and serves through its API like the rest of that report. **It is never sent to the
  Engine.** It does **not** depend on `startup.includeUserAgent`: that option governs only the user agent of the
  startup report (§9.5), and `device` carries no user agent, only classes derived from it, so there is nothing for it
  to remove. And it is not `SessionReport.startup.device`, which is the startup's list of capability checks.

### 9.4 · Checking what reached the Engine

When something goes wrong, `admin.getResults({ userProtocolId, protocolMechanicId })` from **your backend** says what the
Engine stored for that session: the aggregates (`aggResults`), and in `speech`, per step, the question that was shown
(`questionText`) and what was said (`transcript`). It tells you whether the transcript really arrived, at which step,
and whether the aggregates carry data.

Three things before using it:

- **It is a read from your backend**, with the credential you already hold: do not make it from the browser.
- 🔴 **`speech` contains the literal transcript.** It is special-category personal data: do not
  paste it into a ticket, a chat, or a log that does not have the same retention as the
  results.
- A failed analysis answers **HTTP 200 with `status: "failed"`** and a template text — the HTTP code is of no use to
  you for detecting it. And `completeness.synthesis: "partial"` does **not** mean «the synthesis came out half-done»,
  but that some earlier node was not `ok`.

### 9.5 · The startup report

Besides the `SessionReport`, every startup leaves a `StartupReport`: how it went, stage by stage, from the call until
the capture began ([`INTEGRATION.md` §3.6](INTEGRATION.md#36--preparation-screen-and-slow-startup)). Live and in the
baseline it arrives in `SessionReport.startup`; in record mode it only reaches you if you send it.

**What it carries:** the stages with their status, their reason and their milliseconds, and the sub-stages of kodec's
loads; the bytes of the downloads, when kodec counts them, and whether they came from the cache or the network, when it
knows; the device diagnosis, which is capabilities (secure context, WebGPU,
storage…); what kodec remembers about this device (`learned`); the SDK version; whether it was a live capture or a recording (`mode`); a random `startupId`, which comes from
nothing of the Engine's; the start time; and, unless you remove it, the browser's `userAgent` and its `uaVersionToken`.
**It carries no biometrics, no transcribed text, no tokens, no keys and no Engine ids** (no `userProtocolId`, no
`protocolMechanicId`, no `captureId`).

**A preparation's reports** (`kind: 'prepare'`) go to the same `startup.report.url` as the capture's (for
`prepareCapture()`, to its own `startup`'s) and carry the same, under the same `includeUserAgent` and `context` rules:
the `device`, `face-model` and `speech` stages with their sub-stages, bytes and source; the diagnosis; `learned`; the
speech gate's answer (`transcriptionGate`); `estimatedSpeechMs`; and `level` and `cutBy`. In a recording's
preparation, the diagnosis includes `indexeddb` and `storage-quota`, which carries the device's free MB, rounded. The
report of the capture that uses what was prepared carries the `prepared` block, whose `prepareId` is the preparation's
random `startupId`: it joins the two reports, it identifies nobody. **They do not carry** biometrics (nothing was
captured), text, Engine ids, or the cache read (`PrepareResult.cache` stays in the page). Mind one consequence: a
preparation sends its report even if the person never starts, so your receiver gets reports of visits that never
captured.

- **The user agent.** `startup.includeUserAgent: false` removes it from what is sent **and** from
  `SessionReport.startup` (the option sits outside `startup.report`, so it also works without a `url`). It is on by default
  because it is what explains a startup that fails on a particular phone model; `uaVersionToken` (`Version/…`,
  `CriOS/…`, `FxiOS/…` or `EdgiOS/…`) keeps the real version, which the rest of the iOS user agent does not tell. It does not touch `SessionReport.device`,
  which carries no user agent (§9.3).
- **`context`.** You set it (`startup.report.context`: up to 8 keys, values of up to 128 characters) and it travels as
  it is. If you put an identifier of your user there, the report becomes personal data: treat it as such.
- **Where it goes.** Without `startup.report.url`, nowhere: it does not leave the page. With it, to **your** URL and to
  no other. **Nothing reaches Neurologyca automatically.**
- **How much is kept.** The receiver of `@neurologyca/capture-server` (`createStartupReportReceiver`) stores only the
  validated body and the arrival time —no header, not the IP— and sweeps it at most once an hour, when a report arrives (or
  when you call `sweep()`): it deletes what is past 14 days. It never stores more than 100 MiB: a report that does not
  fit is refused and a sweep deletes the oldest to make room, never deleting the file it is writing to. Both limits are the defaults and are configurable.

---

## 10 · Right to erasure: `DELETE /users` really deletes, and there is no going back

Deleting a user requires a confirmation in the body. Today, with the Engine this package targets, a 200 answer means
the Engine says it has already deleted it (not scheduled), with the count of what was deleted:

```
DELETE /users/{externalId}   (no body)               → 400 «To confirm, 'confirm' must repeat the user's external id.»
DELETE /users/{externalId}   { confirm: externalId } → 200 { deleted, tenantPid, counts }
                                                       the user and what counts lists are gone
DELETE again                                         → 404
```

`admin.deleteUser(externalId)` sends that `{ confirm }` body for you and returns
`{ deleted, tenantPid, counts }`. `counts` says what went with the user, by type (frames,
sessions, enrolments…); it is `null` if the Engine does not say, never zeros.

⚠️ **Treat it as irreversible.** Neither this SDK nor the server one offers a way to undo it, and with a 200 answer
what `counts` counts is no longer in the Engine. A 204 answer with no body is another case: the deletion is scheduled
(point 1, below). Ask for confirmation in **your** interface before calling, not after.

**What there is not.** There is no route to undo an **enrolment** without deleting the user:

```
DELETE /user-protocols/{up}                → 405
PATCH  /user-protocols/{up}                → 405
POST   /user-protocols/{up}/invalidate     → 404
DELETE /user-protocols/{up}/{pm}/sessions  → 405
```

**What to do about it:**

1. **Delete with the right credential.** A `read_all` token only reaches the users that
   same credential created; with one that another created, `deleteUser` fails with `E_CREDENTIAL_FORBIDDEN`. A user
   that does not exist, or that belongs to another tenant (the Engine only searches in yours), gives
   `E_USER_UNKNOWN`. ⚠️ If the Engine answers **204 with no body** (an Engine that schedules the deletion for later
   instead of carrying it out), `deleteUser` rejects it with `E_ENGINE_HTTP` because the answer does not say what was
   deleted, but **the Engine did act**: the user is left marked for deletion. Do not read it as «nothing was deleted».
2. **Minimise at the source anyway.** You choose the `externalId` and the `name`; today **no
   user identifier reaches the interpretation service** (§4), but the `externalId` does travel in the baseline's path
   and ends up in logs (§6): use them as **opaque labels**
   and keep the mapping to the real person in your own system.
3. **Keep `counts` as evidence** of each erasure you carry out: it is what the Engine says it
   deleted.
4. **What `counts` does not cover:** what left **the Engine** —what the interpretation service may have stored from
   its analyses—. `counts` declares what the Engine deleted; deal with the rest in your data processing agreement.
   And what **you** stored (interpretations, results) is yours to delete.

### In your upload receiver: the recorded video, and when it is deleted

In record mode, the person's video and audio (and its manifest) end up in **your** storage, that of the
`@neurologyca/capture-server` receiver (`createUploadReceiver`; local disk with `localDiskStorage`, or an
`UploadStorage` of your own). What the receiver deletes on its own, what you delete, and how long each thing lasts
(details in [`INTEGRATION.md` §2.4](INTEGRATION.md#24--the-upload-receiver)):

- **`receiver.remove(captureId)` is the GDPR door.** It deletes the upload (the video, the manifest and its state) and,
  if it was committed, leaves a **tombstone** that carries only the `captureId` and two dates —no video, no manifest— for
  `tombstoneTtlMs` (**7 days** by default, never less than 72 h), so that a phone that still has its copy receives
  410 and releases it instead of uploading it again. ⚠️ A `remove` that rejects may already have deleted the capture (if its
  state could not be read, it deletes anyway and throws the error again): repeat it, never read it as «nothing was
  deleted». Call it after the processor's `interpreting` or `succeeded` webhook, whichever comes first, or according
  to your retention.
- **What never finished uploading is deleted on its own, but only if you call `receiver.sweep()`** (the receiver does not
  start timers): an uncommitted upload that has gone `abandonedAfterMs` (**72 h** by default, the life of
  the phone's copy) untouched is deleted **with no tombstone**. With `localDiskStorage`, `sweep()`
  also deletes an upload whose state can no longer be read, without the committed mark, when it is older than
  `tombstoneTtlMs`; an unreadable one **with** that mark (its video may be the only copy) is **kept** and reported to
  you through `onError` on every sweep, so that you review it or delete it with `remove`.
- **What is committed does not expire on its own.** A committed video that is not deleted stays in your storage until you call
  `remove`: its retention is yours, and it has to be in your record of processing.
- **The video's signed URL is a bearer credential.** The one `receiver.signedUrl` signs (so that the
  processor can download it) is valid for **24 h** by default and **never more than 7 days** nor longer than the
  tombstone. Whoever has it downloads the video: do not log it (a reverse proxy keeps the query in its logs). It is
  revoked with `remove`, or by rotating the signing secret, which invalidates them all.

The processor downloads the video through that URL to replay and analyse it. Which working copies it keeps and for how
long depends on who operates that service: ask for it in writing and put it in your record of processing. **With
Neurologyca's service.** Until the data processing agreement (DPA) is signed, use it only for tests with people who have consented.

⚠️ **Nor is there credential rotation or revocation** in either of the two packages: neither of the
`apiKey` nor of a token already minted. Rotation happens outside the SDK ([`INTEGRATION.md` §8](INTEGRATION.md)).

---

## 11 · Summary for the processing record

| Question | Short answer |
|---|---|
| **Category** | Derived biometric; in practice, GDPR Article 9 (§1) |
| **What is transmitted** | 478 landmarks, 52 blendshapes, `headPose`, `featuresMeta`; live and if you ask for it, `gaze` (where they look); plus the literal transcript if it is turned on (§2, §4). In record mode, also the video, the audio and the manifest with the user-agent (§2) |
| **What is NOT transmitted** | Live, along this SDK's path, no image and no audio sample. In record mode, the video and the audio are recorded, kept on the device and uploaded to your receiver (§2) |
| **Audio** | Raw, with no AGC or noise suppression — **more identifying** (§3) |
| **Automated processing** | An LLM writes the interpretation over the literal transcript. It is transcribed in the browser live, and on the processor's server in record mode (§4) |
| **Third parties on the device** | By default, jsDelivr, Google Storage and Hugging Face (~145 MB with transcription): IP revealed. Entirely self-hostable (`kodec.*`, `transcribe.selfHost` and, if you turned on Silero, `transcribe.sileroVad.url`). `prepare()` brings those requests forward to before starting, with no microphone permission (§5) |
| **Writing on the device** | `kodec.stt.v4` (localStorage, no expiry), `kodec.stt.tab` (sessionStorage), weights in Cache Storage (§7); in record mode, the video, the audio and the manifest in IndexedDB until uploaded or released; what is not expires at 72 h but is only deleted when that page records, releases or lists pending ones again (and never while it is uploading), and if it does not come back, until the site's data is cleared (§2, §7) |
| **Identifiers in logs** | `userProtocolId` in the paths, `externalId` in the baseline's, `captureId` in the cancel's query; token in a header, never in a URL (§6) |
| **Consent** | You collect it, before calling `captureProtocol`, `captureBaseline`, `calibrateGaze` or `watchQuality`, which is when the SDK opens the camera (and the microphone: live with transcription, in record mode always; never in the baseline, the calibration or the quality watch). The SDK does not verify it (§8) |
| **Erasure** | `deleteUser`: today, with a 200 answer, the Engine says it has already deleted what `counts` counts, with no way to undo it from the packages; with 204, the deletion is scheduled (§10). In record mode, the video in your receiver is deleted with `receiver.remove` (a 7-day tombstone, metadata only); what is not committed, with `sweep()` at 72 h (§10) |
| **Bearer credentials** | The video's signed URL: 24 h by default, never more than 7 days; do not log it (§10) |
| **The integrator's telemetry** | `SessionReport`: counters, no text and no landmarks; the device as coarse classes, with no identifiers or versions, never sent to the Engine (§9) |
| **Startup report** | Stages, times, a diagnosis by capability and, unless `includeUserAgent: false`, the user agent; no biometrics, no text, no Engine ids. It only leaves with `startup.report.url`, and only to your URL; the receiver keeps it 14 days or 100 MiB by default (§9.5) |

Related documentation: [`README`](../README.md) · [`INTEGRATION.md`](INTEGRATION.md) ·
[`SDK-OPTIONS.md`](SDK-OPTIONS.md) · [`TRANSCRIPTION-AND-BUNDLERS.md`](TRANSCRIPTION-AND-BUNDLERS.md) · the README of
`@neurologyca/capture-server`.
