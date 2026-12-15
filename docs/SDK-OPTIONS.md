English · [Español](SDK-OPTIONS.es.md)

# `@neurologyca/capture` — options reference

Every knob the package exposes today, with **what it does, its default value and what it costs to
turn it on**. That third column is the reason this document exists: most of the options
of this SDK are off because turning them on is paid for in frames per second, in megabytes that
the device of the person in front of it downloads, or in a browser permission the person sees.

> **This is Engine 2.0 and nothing else.** The 1.5 path was retired entirely and none of its symbols exists
> in the package any more.

The `<neuro-capture>` element is retired, and its attributes with it: everything is configured in the options of the
clients below.

**What this document is NOT.** It is not the integration guide —that is
[`INTEGRATION.md`](INTEGRATION.md), with the proxy route table and the error table—, nor the summary
of the package —that is the [`README`](../README.md)—. Here there are only the options.

**Absent is not zero.** Throughout this SDK a field that was not measured arrives `null` or does not arrive; never `0`,
which would read as «measured and perfect». The same holds for the options: not setting them is not setting them
to zero — it is letting the default value decide, which is sometimes kodec's and not ours.

---

## 1 · `ProtocolClientConfig` — the client

`createProtocolClient(config)`. The interface declares **40 public fields**. The count already includes
record mode (§1.10: three public ones, `mode`, `onRecording` and `recording`), `stepDurations` (§1.13), `keepPrepared` (§1.14), `qualityFlags` (§1.16) and the two of the startup, `startup` and `onStartupStage` (§7.2).
A key that is none of them throws `E_UNKNOWN_OPTION` when the client is built, as in `createRecordingClient`; if it is
an option of each capture (`signal`, `captureId`…), the message says it goes in `captureProtocol`.

An example with almost everything set at once, to see the shape:

```ts runnable
import { createProtocolClient } from '@neurologyca/capture'

const client = createProtocolClient({
  baseUrl: '/engine',                                   // your proxy, not the Engine host
  // no getToken behind capture-server's proxy; without it, getToken: urlTokenProvider('/api/neuro/token') (§1.1)
  taxonomy: { contextId: 'your_context_id' },           // required: without it the constructor throws
  correlationId: 'my-app',                              // your own prefix for support; absent = minted
  batchMs: 5_000,
  analyzeTimeoutMs: 280_000,
  requestTimeoutMs: 15_000,
  transcribe: { language: 'es-ES' },                    // absent = off
  transcribeSteps: ['respond'],                         // absent = every step transcribes
  onStatus: (s) => console.log(s.status, s.stepOrder),
  onResult: (r) => console.log(r.hcis),
  onInterpretation: (i) => console.log(i.interpretation),
  onWarning: (w) => console.warn(w.code, w.message),
  onError: (e) => console.error(e.code, e.recoverable),
  onReport: (r) => console.log(r.clock),                // once per capture
})
```

### 1.1 · Origin and credential

| Option | Type | Default | What it does and what it costs |
|---|---|---|---|
| `getToken` | `TokenProvider` | absent | **Optional**: behind the `@neurologyca/capture-server` proxy it is not passed, and then no request carries `Authorization` (the proxy adds its token) and a 401 is final. Without it and with an absolute `baseUrl` that is not the page's origin (or with no page origin to compare it with), the `token.missing` warning comes out. If you pass it, it returns `{ token, expiresAt? }`. `expiresAt` goes in **epoch milliseconds**; if you pass it the seconds of `expiresIn`, the SDK discards the value, emits `onWarning({ code: 'token.expiresAt' })` and caches the token with no expiry. `urlTokenProvider(url)` is the packaged implementation and calls with **`GET`**; `urlTokenProvider(url, { method: 'POST' })` for the other verb; `{ timeoutMs }` (15,000 by default) bounds the wait on a hung endpoint |
| `baseUrl` | `string` | from the `tenant` | Engine base. Almost always a path relative to your proxy (`'/engine'`), not the Engine host. **It wins over `tenant.engineBaseUrl`.** An absolute `http://` that is not `localhost`/`127.0.0.1` produces `onWarning({ code: 'config.insecure-base-url' })`: it would be biometrics in clear. A relative path is never flagged, because it inherits the page's scheme. A base with credentials (`https://user:password@…`) makes the constructor throw a `TypeError` that does not repeat the URL: the browser never accepts it and its error would copy it whole into your logs |
| `tenant` | `TenantConfig` | absent | The tenant's `neuro.config.json`, already validated by `defineTenantConfig()`. It contributes `engineBaseUrl`, `taxonomy`, `batchMs`, `fps`, `transcribe` and `transcribeSteps` at once. **It never carries credentials** (§2) |
| `credentials` | `'omit' \| 'same-origin' \| 'include'` | absent (the browser's, `'same-origin'`) | The `credentials` mode of the client's requests **to the Engine or your proxy**, including `GET /stream/{userProtocolId}` and `POST /analyze/stream` (not the startup report, which always carries cookies). Set `'include'` when your proxy lives on **another origin** and its `authorize` decides by a session cookie; the other half is on the proxy: `cors: { origins: ['https://app.example'], credentials: true }` (your exact origin). ⚠️ **The browser only sends the cookies that are valid for the proxy's host.** On a subdomain of the **same site** (page on `app.x.com`, proxy on `api.x.com`) the cookie needs `Domain=x.com`, and `SameSite=Lax` is enough. On **another site** (such as `*.run.app`) it is a third-party cookie (`SameSite=None; Secure`) that **Safari/iOS blocks by default** and other browsers block in private mode: there, put the proxy under your own domain. Only your session travels: the Engine's credential stays on your server. Behind the proxy, no `getToken`. With `'include'` the `token.missing` warning does not come out. It is a client option, not one of the `tenant` file. Any other value throws `E_UNKNOWN_OPTION` when the client is built. `urlTokenProvider(url, { credentials })` takes the same one; `uploadRecording` has its own and does not inherit this one |

Missing `baseUrl` **and** `tenant.engineBaseUrl` → the constructor throws. A base with credentials, too (`TypeError`).

### 1.2 · Taxonomy and context

| Option | Type | Default | What it does and what it costs |
|---|---|---|---|
| `taxonomy` | `Taxonomy2` | from the `tenant` | `{ contextId, subcontextId?, hciId?, situationId? }`. **`contextId` is required**: without it the constructor throws, because the interpretation service would resolve the objective from the phrase, silently and with a 200. Before opening the camera the only check is that `situationId` brings `hciId`. The ids are **not** validated against the catalogue (the Engine offers no `GET /taxonomy/*`): a typo shows up after the capture, as a 422 from `/analyze` |
| `query` | `string` | absent | The session's context phrase (`PATCH …/query`). It reaches the interpretation service as `context_phrase`. **At most 280 characters, and the SDK trims them WITHOUT warning** before sending: do not expect an error if you go over, expect a cut phrase. It costs one more request per session |

### 1.3 · Capture rhythm

| Option | Type | Default | What it does and what it costs |
|---|---|---|---|
| `batchMs` | `number` | **5000** | How often the partial batch of frames is flushed. Lowering it means more requests and less loss if something is cut; raising it is the opposite. A value `<= 0` is ignored and goes back to 5000. Each packet is also cut by size, at 300 frames or 3,000,000 bytes, whichever comes first: a real frame weighs ~19.7 KB, so at 30 fps the size cut, at ~150 frames, lands together with `batchMs`'s 5 s. ⚠️ **The `Final` keeps 2.5 s of distance from the previous partial**: with `step.run()` the SDK sends what it holds 3 s before the step ends and leaves the rest for the `Final`, which goes without waiting if that packet is accepted within ~0.5 s (above ~50 fps a size cut can land in those 3 s and the close waits what is left), and with `start()`/`end()` the close waits for whatever is missing. The reason: if the `Final` arrives less than 1 s behind the second-to-last packet, the HCIs of the second-to-last can be left out of the aggregate `/results` publishes; with 2-3 s of distance, they are not. What was waited appears in `SessionReport.finalGapWaitMs` |
| `fps` | `number` | **whatever kodec decides** | Frames per second requested from the capture. If you do not set it, **nothing is passed to kodec** and it sends its own default value — which is different from setting a number. It raises the CPU/GPU cost and the size of the batches. ⚠️ **It goes here, in the client, and not in `captureProtocol`**: passed to `captureProtocol` it throws `UnknownOptionError`. ⚠️ **It also governs `captureBaseline`**: lowering it for the protocol lowers the rate at which the baseline is calibrated |
| `sleepBand` | `boolean` | **absent** | Was there a **sleep window** between this subject's previous session and this one? It travels in every packet and chooses the decay constant of the Engine's fatigue debt (`MFL_2026`): **4 h if they slept, 20 h if not**. ⚠️ **The SDK cannot compute it and does not try**: it is a fact about the subject's night that only your application knows — the Engine does not deduce it from the gap between sessions, because a gap does not tell a night from an afternoon. **Absent is a correct answer, distinct from `false`**: both decay at 20 h, but the Engine records «nobody reported it» separately from «they reported awake», so do not fill it with an invented value. It can be overridden per capture from `captureProtocol({ sleepBand })`, and **that override wins** — it is the level that matters, because the correct answer changes between a morning capture and an afternoon one on the same day, while a client is usually built once |

### 1.4 · Timeouts

| Option | Type | Default | What it does and what it costs |
|---|---|---|---|
| `analyzeTimeoutMs` | `number` | **280,000** | The most `stop()` waits for the interpretation: the Engine's end-of-interpretation event (by default; 120 s if the stream never connected), and with `interpretation: 'stream'` the cap of `POST /analyze/stream`. After that, `POST /analyze` (once) uses the same number; if it answers `202 ANALYSIS_IN_PROGRESS`, the wait for the Engine to finish (warning `analysis.in-progress`) lasts at most as long again, counted from that first `202`: each `POST /analyze` asked again gets as its own timeout what is left of that wait, never less than 10 s, so the close ends at most about 10 s past that bound (the timeout covers the request until its response, not reading the body nor a token renewal). **Minimum 180,000: below it, the constructor throws.** It is not «how long an analysis takes» — it is «stay above the integrator's whole chain of proxies». See why below |
| `requestTimeoutMs` | `number` | **15,000** | Cap for the rest of the HTTP requests. Raising it sustains bad networks and delays detecting a fallen proxy. ⚠️ **In long captures, raise it**: `/results` weighs ~1.4-1.5 KB per frame (about 9.81 MiB for 5 minutes) and 15 s are not enough to download it through a normal proxy. If it does not arrive, the session ends in `E_HTTP` without `onResult` even though the data is stored. 120,000 is enough for 5 minutes of capture |
| `outcomeDeadlineMs` | `number` | **240,000** | How long `stop()` waits, after the last `Final`, for the Engine to close the session before giving `E_RESULTS_TIMEOUT`. **Only longer is accepted** (below it, or `NaN`/`Infinity`, the constructor throws). ⚠️ **The Engine's close grows with the frames sent**, because it re-aggregates the whole step on every packet (e.g. 128 s for 5,888 frames and 262 s for 7,325 — table in `INTEGRATION.md` §3.4). Raise it for long captures. `E_RESULTS_TIMEOUT` **is not a loss** in any case: `client.retrieveResults(userProtocolId, protocolMechanicId)` recovers it later |

⚠️ **Who generates the interpretation.** With `triggerAnalysis` (the default) and `interpretation: 'engine'` (the default), the
last `Final` asks the Engine for the interpretation: it generates it once and stores it. `stop()` waits for its
end event on `/stream/{userProtocolId}` up to `analyzeTimeoutMs` and, if it does not arrive, calls `POST /analyze` once,
which serves the stored one (`interpretation.sse-timeout`; if it generated another, `analysis.regenerated`). It does not
open `/analyze/stream`. `onInterpretation` already carries `structured` and `metadata`, and `onInterpretationDetails`
fires once right after with the same body. In the worst case `stop()` adds up `outcomeDeadlineMs` + `analyzeTimeoutMs`
(the wait) + `analyzeTimeoutMs` (one `/analyze`): about 13 minutes with the defaults. The details are in
[`INTEGRATION.md` §3.3](INTEGRATION.md#33--what-goes-through-the-proxy-and-why).

⚠️ **`interpretation: 'stream'` (per capture) goes back to the earlier path.** `stop()` opens `POST /analyze/stream` (six
phases, `onProgress`) and, if it fails, `/analyze`. It is one generation the Engine does not store. There `synthesis`
carries no `structured`/`metadata`: they arrive in `done`, a few seconds later, through `onInterpretationDetails`, and if
you save when `stop()` resolves you save without them. See
[`INTEGRATION.md` §3.3 «What you have when `stop()` resolves»](INTEGRATION.md#what-you-have-when-stop-resolves).

**Why the default is so high, and why it is not «how long an analysis takes».** This describes
`/analyze` —the recovery—, which runs if the Engine's event does not arrive (or, with `interpretation: 'stream'`, if the stream fails). A
successful `/analyze` on a minimal session can take around 119.7 s **for the full round trip**, of which
`metadata.latency_ms` reports **103.6 s of generation**. The interpretation service has a global
timeout of **120.0 s**, which **applies to generation, not to the full round trip**.

⚠️ **They are two different clocks and confusing them exaggerates the danger.** The round trip includes the
Engine's hop; the ceiling does not. The real margin is **103.6 of 120 — 86 % of the budget in a minimal
session**, not the three-tenths brush that comparing the two big figures suggests. It is still
tight, and it is still **upstream of this SDK**: no deadline on this side moves it.

Raising `analyzeTimeoutMs` **does not rescue one more analysis**: nothing this SDK does gets the
interpretation service to wait longer than it already waits. What raising it buys is **diagnosis, not
success rate**. The chain of deadlines has to be ordered from the inside out —the interpretation service
at the centre, then
the integrator's backend, then this SDK, then the edge proxy (nginx or another)— **so that the
first to give up is always the one that can explain why**. A real deployment: the integrator's
backend at **240 s**, this SDK at **280 s**, nginx at **300 s**. If the SDK cut before the
backend, whoever is capturing would receive **a network error with no owner** instead of the interpretation service's
readable 504 or the backend's 502 with its trace. The rule, in one sentence: **the SDK has to give up last**,
because it is the only one in the chain that cannot explain why it gave up.

⚠️ **Do not compensate by retrying `/analyze`.** Do not retry against the interpretation service's
ceiling: it is not a transient failure, so retrying does not avoid it, and it is crossed **more**
the more real —the longer— the session is. Retrying an analysis of almost two minutes doubles the load
on a service that is already operating at its limit. If your proxy or your backend implement their own retry of
`/analyze`, this is the reason not to do it.

### 1.5 · Voice

| Option | Type | Default | What it does and what it costs |
|---|---|---|---|
| `transcribe` | `TranscribeConfig \| false` | **off** | `false` and absent are the same; **only an object turns it on**. Turning it on opens the camera stream **with audio** (one permission, one microphone, shared with the recogniser) and downloads **~145 MB** of recogniser the first time. The details field by field, in §4 |
| `transcribeSteps` | `string[]` | **every step** | In which step TYPES (`PlanStep.type`) the recogniser keeps transcribing while it is open. **Absent means ALL**, just as before this option existed — only an explicit array switches some step off. Designed for a protocol that alternates a step where a voice-over PLAYS through the speakers (nobody should speak) with one where the person DOES answer: without this, whatever the voice-over leaks into the microphone may end up in `speech.text` → `context_text`, presented as «the subject's words». Several possible warnings. Before opening the camera: **`transcribeSteps.unknownType`** (some type that does not exist in the plan — the matching ones are still transcribed; the unknown one does nothing), **`transcribeSteps.noMatch`** (NO type matches — no step is transcribed), **`transcribeSteps.excludes-voice-step`** (`transcribeSteps` leaves out a step with `expectsSpeech: 'yes'`), **`transcription.off-on-voice-step`** (`transcribe` off with an `expectsSpeech: 'yes'` step), **`transcribeSteps.empty`** (an explicit `[]`, only reachable from the config — it switches off the WHOLE session, and it may be exactly what you wanted), **`transcribeSteps.malformed`** (it is not an array — typical of an untyped `neuro.config.json`; it is treated as absent) and **`transcribeSteps.noTranscribe`** (you declared this with `transcribe` off: there is nothing to gate). Afterwards, when the recogniser starts: **`transcribeSteps.noGate`** (your `SttProvider` has no `pause()` **or** has no `resume()` — missing only `resume()` is the silent case: `pause()` does close, nothing opens again, and the whole session comes out without a word). ⚠️ **How many, and which, always visible**: `SessionReport.transcription.stepsTranscription` lists `{ order, type, transcribed }` (plus, per step, `emitted`, `spokenMs`, `cutsMaxLength`, `retriedSplit`, `recoveredMs`, `discarded`, `discardedAntiStuckMs` and `discardedMs`, `null` in the untranscribed ones — see `INTEGRATION.md`, «How much of each step was transcribed») of **every step opened this session, not only the closed ones** — its own length is the denominator («I closed 2 of 3»), without which «I closed the one I meant to» and «I closed them all by mistake» would read the same. It is the only thing that tells «I declared the wrong type, one that DOES exist in the plan» (nothing warns about that) from a session that really transcribed |

Precedence, and it is NOT the same for the two. `transcribeSteps` is plain replacement:
`config.transcribeSteps ?? tenant.transcribeSteps` — an explicit value in the config wins whole
over the tenant file; absent lets the file decide. `transcribe` is a field-by-field MERGE, not a
replacement: an explicit object in the config wins **only in the fields it brings**, and
everything else of the tenant's `transcribe` (language, `selfHost`, model choice…) survives. That
includes the `{}` case: an explicit `{}` means «turn it on, with no opinion on how», and the tenant
still decides the rest. `config.transcribe === false` always turns it off, whatever the tenant
says.

### 1.6 · The fourteen callbacks

None is required and none costs anything if you do not set it — no work is done «just in
case». Counted over the `on…` fields of the interface there are **fourteen**: these thirteen (twelve of live
capture and `onStartupStage`, which also works in record mode) and `onRecording`, which only exists in record mode and is in §1.10.

| Callback | When | What is worth knowing |
|---|---|---|
| `onStatus` | On every phase change | `{ status, stepOrder? }` |
| `onResult` | When the capture ends (`stop()`), with the HCIs; nothing arrives during the session | Brings `hcis`, `hcisByStep`, `frameCount` and the whole `raw` |
| `onInterpretation` | When there is an interpretation | By default it arrives with `structured`/`metadata` and, if it came from `POST /analyze` and the Engine said so, `fromCache`. With `interpretation: 'stream'` it arrives after `synthesis`, without complete `structured`/`metadata` — see `onInterpretationDetails`. `SessionReport.interpretationSource` says where it came from: `'sse'`, `'analyze-cache'`, `'analyze-generated'`, `'analyze'`, `'stream'` or `null` |
| `onInterpretationDetails` | **At most once**, right after `onInterpretation` by default; with `interpretation: 'stream'`, only if `done` arrives in time and normally AFTER `stop()` has resolved | `{ structured?, metadata?, raw }`. Nobody inside the SDK waits for it. ⚠️ In `'stream'`, if you are going to persist `structured`/`metadata`, wait for this callback (with a bounded deadline) before saving. See §1.4 and `INTEGRATION.md` §3.3 |
| `onProgress` | Only with `interpretation: 'stream'` | `({ phase, route: 'analyze/stream' })` on the client. `phase` carries the Engine's phase name (`emotional`). With `onProgress` the phases do not go through `onWarning`; without it they keep coming out as `analyze.progress` (deprecated) |
| `onWarning` | Warnings | **It is not noise.** The most telling ones are listed in [`INTEGRATION.md` §7.4](INTEGRATION.md#74--warnings) |
| `onError` | Pipeline failures | `{ code, message, recoverable, stepOrder? }`. **Usage** errors do not arrive here: they go directly to whoever caused them, not always synchronously (INTEGRATION.md §7.2), except a 400 of the Engine on a step already closed with `stepOrder: 'any'` (§3.7). `E_CONFLICT` also carries `reason` and `conflict` (the reasons of the 409, typed in `CONFLICT_REASONS` — `INTEGRATION.md` §7.3) |
| `onTranscript` | For every piece of speech | `{ startMs, endMs, spokenMs, text, stepOrder, items? }`. The text **does not leave the device** through this channel. Each element of `items` carries kodec's `closedBy` (`'silence'`, `'max-length'` or `'flush'`; `null` if it did not give it) and its `retried` (`true` if kodec rescued that text by retrying a low-confidence cut in halves; `null` if it did not say — kodec earlier than 4.1.3). ⚠️ `stepOrder` is the step whose `Final` **delivered** the piece, not the one in which it was said: a step's tail arrives in the next one, **even if that next one does not transcribe** (`transcribeSteps` excluded it) — to reattribute it use each element's `startMs`/`endMs`, never `stepOrder`. Each element also carries `silero: SttSileroMeasure \| null`, the Silero VAD's measure of that utterance (windows, ratio, mean, maximum and whether it accepted it), or `{ error }` if Silero's inference failed; `null` if kodec did not give it |
| `onLive` | ~30 Hz | Only the head pose. Cheap. Not during `captureBaseline` |
| `onSignals` | ~30 Hz | kodec's **whole** packet (pulse, audio, hands, body, gamma, face), for painting. **It does not travel to the Engine** |
| `onLandmarks` | ~30 Hz | 478 landmarks + 52 blendshapes per frame, for painting a mesh. The most expensive of the three if you repaint on each one. Not during `captureBaseline` |
| `onCodecEvent` | kodec life-cycle events | **One channel, not sixteen callbacks.** `FORWARDED_CODEC_EVENTS` (exported as a **value**, so that you can branch without copying a list that goes stale) carries **16 names** today, among them `load-stage` (each change in the stages of a kodec load: what the SDK turns into the startup's sub-stages, §7.2). `packet` and `landmarks` are **not** there: they run at 30 Hz and have their own channel |
| `onReport` | **Exactly once** per capture | The `SessionReport`. **It is not part of the POST.** It is the only telemetry you have when something goes wrong. It carries `hiddenMs` (ms with the page hidden while the session was open; `null` without `document`), and `cancel` —the result of `cancelSession`— may come filled in after a `stop()` in an invalid session, which cancels when it is safe instead of throwing `PlanIncompleteError` |
| `onStartupStage` | On every change of a startup stage | A `StartupStageEvent` with the stage, its status and a message ready for the person (`userMessage`). Also in record mode and in `captureBaseline`. If it throws, it is ignored. See §7.2 |

⚠️ **`hcis` and `hcisByStep` are `Record<string, number>`: ONLY finite numbers.** `parseResults`
silently discards any value that is not one, so an HCI shaped as an object —those of the
Engine's session block, for example— **cannot appear there**. Whatever survives of them is
in `raw`, which arrives whole and untouched: if you are going to persist a session HCI, read it from
`raw`, not from `hcis`.

Of the sixteen events of `onCodecEvent`, two deserve wiring on the first day:
`transcript-discarded` (the speech kodec threw away and why — it does not leave the device unless you
send it) and `capture-quality` (the fps kodec measures once per second).

### 1.7 · The three options that cost frames

| Option | Type | Default | What it does and what it costs |
|---|---|---|---|
| `models` | `ModelSelection` | **`{}`** — face only | Loading hands and/or body. **Expensive** (§5) |
| `channels` | `ChannelSelection` | **`{}`** — nothing extra | Which optional kodec channels are attached to each frame that travels to the Engine. **The Engine accepts them with a 202 and does not use them today** (§5) |
| `kodec` | `KodecTuning` | **`{}`** | kodec's own knobs: delegate, capture path and URLs of self-hosted models. **Nothing here changes a default value**: what is not set is not passed (§6) |

### 1.8 · The five options the constructor rejects

They are not ignored: **it throws**, with the reason written in the message. Silence here would mean that an
integrator believes they have configured something that does not travel.

| Key | Why it does not exist in 2.0 |
|---|---|
| `narrative` | The browser cannot write it: it lives in the `app_user` and is set with `POST`/`PATCH /users` from the server half. **It does reach the interpretation service**, so it is a routing rule, not a dead option |
| `lite_analysis` | `/analyze/lite` is another product (`GET`, multi-session) and it is out of scope |
| `contextText` | In 2.0 there is no channel for `context_text` beyond the voice transcript |
| `triggerAnalysis` | **It exists per capture, not on the client**: `captureProtocol({ triggerAnalysis: false })` (§3). On the client it is still rejected because it would apply silently to every capture of a handle that is usually built once. The message says what `false` costs: the interpretation of that session |
| `interpretation` | **It exists per capture, not on the client**: `captureProtocol({ interpretation: 'engine' \| 'stream' })` (§3). On the client it is rejected for the same reason as `triggerAnalysis` |
| `interpretationTimeoutMs` | It is called `analyzeTimeoutMs` |

### 1.9 · Correlation identifier

| Option | Type | Default | What it does and what it costs |
|---|---|---|---|
| `correlationId` | `string` | **minted** (a `crypto.randomUUID()`, or a fallback id in an insecure context) | A PREFIX, not the full id, for the `X-Correlation-Id` the Engine **READS** on `/analyze`, `/analyze/stream` and `/analyze/lite` — **never** on `/process-kpn-emo` (see the warning further down). This SDK never calls `/analyze/lite` (another product, out of scope — §1.8), so from here the header only TRAVELS on `/analyze` and `/analyze/stream`. It is validated when the client is **BUILT**, before opening the camera: 1-119 characters of `[A-Za-z0-9._:-]` (ASCII) — the same set the Engine accepts. The budget is not the Engine's 128: each capture adds `:` plus an 8-character suffix, and validating against 128 here would let through a prefix that only fails in `captureProtocol()`, with the camera already on |

The handle exposes `correlationPrefix` — the resolved prefix, yours or minted — so that you can open a
support ticket before any capture exists. Each capture derives its own full id,
`<prefix>:<suffix>`, and that full id is what arrives in `SessionReport.correlationId` — not the
prefix.

⚠️ **A character outside the alphabet is not rejected by the Engine: it is silently REPLACED** by a
new GUID and the request answers 200 anyway — undetectable from the wire if
your proxy does not forward the header back. That is why this SDK rejects it here, at construction, and
that is why `onWarning({ code: 'correlation.replaced' })` (`INTEGRATION.md` §7.4) is the only signal if
it gets through anyway with an alphabet the Engine changed on its own.

⚠️ **The three limits, without which this is of no use at all:**

1. **Ingestion does NOT accept this header.** The Engine reads it only on `/analyze`, `/analyze/lite`
   and `/analyze/stream` — `/process-kpn-emo` uses its own transaction id and ignores it. The identifier covers the **analysis**, never the capture: no frame packet
   carries it.
2. **Your proxy has to forward it in both directions**: towards the Engine, so that the analysis
   receives it, and back to the browser, so that you can detect whether the Engine replaced it.
3. **`Access-Control-Allow-Headers` and `Access-Control-Expose-Headers` are needed** as soon as your
   proxy is on a different origin from the browser — without both, the header does not go out and cannot be read
   back. The example proxy code, with both, is in
   [`INTEGRATION.md` §2.9](INTEGRATION.md#29--without-capture-server-the-previous-path); the
   `capture-server` proxy already sets them ([§2.1](INTEGRATION.md#21--the-common-part-the-token-and-the-engine-proxy)).

### 1.10 · Record mode (experimental)

Three public fields of the client, already included in the count of §1. **Everything in this section is provisional**: the default values may change without breaking the major version as long as the manifest is not frozen. What the mode delivers and what is up to you: [`INTEGRATION.md`](INTEGRATION.md#41--the-whole-loop).

| Option | Type | Default | What it does and what it costs |
|---|---|---|---|
| `mode` | `'live' \| 'record'` | **`'live'`** | `'live'` is the usual and nothing changes for whoever does not touch it. `'record'` records the video on the device to process it later: **it downloads no model and does not transcribe**, and it sends no frames to the Engine during the capture. **It only records MP4 with H.264 video** (the only thing the processor accepts): a browser that cannot (desktop Firefox) is refused when the session is created with `E_RECORDER_UNSUPPORTED` (`RecorderUnsupportedError`), before calling the Engine, the camera and the reservation; there is no option to ask for WebM ([`INTEGRATION.md` §4.5](INTEGRATION.md#45--the-manifest-orientation-and-bitrate)). Any other value —`'auto'` included, which does not exist in v1— throws `UnknownOptionError` before touching the camera. **Provisional** |
| `onRecording` | `(r: RecordingResult) => void` | absent | It is called once, with `{ blob, manifest, release }`, when the recording is complete. Only in `mode: 'record'`. If it throws, the recording is delivered anyway and the `recording.callback-failed` warning comes out. Call `release()` when you have uploaded the blob. **Provisional** |
| `recording.videoBitsPerSecond` | `number` | **`4_000_000`** | The bitrate requested from the video encoder, in bits per second: an integer from 1 to 50,000,000; outside that range (0, negatives, decimals, NaN) the client throws `E_UNKNOWN_OPTION` when it is built, and absent is not zero. Higher makes the file heavier and slower to upload (the upload from a phone is usually the bottleneck); lower compresses the image more, and that moves what kodec measures. The default value is 4 Mbps; raise it to 6 if the light is difficult. **Do not go below 4 Mbps without measuring** (4_000_000): below it, the deviation of the landmarks exceeds the noise floor. The phone may not meet it to the cent (as the container bitrate with audio, e.g. 6.08 and 5.80 Mbps on two recent phones asking for 6). It is recorded in `manifest.recorder.requestedVideoBitsPerSecond`. When and why to touch it: [«Bitrate: when to touch it»](INTEGRATION.md#bitrate-when-to-touch-it). **Provisional** |
| `recording.prerollMs` | `number` | **`2000`** | Milliseconds of the face recorded before step 1. The manifest declares what was really measured, not this value. **Provisional** |
| `recording.postrollMs` | `number` | **`2000`** | Milliseconds that recording continues **after** the last step, before stopping the recorder. It exists because an iPhone can deliver a file that ends ~1.1 s before the `stop`, and without a margin that tail would eat the end of the last step and the processor would reject the whole recording. The manifest declares in `stopMediaMs` when it really stopped. It costs those milliseconds per recording. **Provisional** |
| `recording.reserve` | `boolean` | **`false`** | Reserves the position in the Engine (deferred `/context`, at the server's time) when recording starts, and signals the end when it finishes. **It needs an Engine with position reservation**: confirm that yours has it before turning it on. In record mode, `captureProtocol({ discardPending: true })` (§3) **requires it**: without it, it throws `E_UNKNOWN_OPTION`. Details in [`INTEGRATION.md` §4.4](INTEGRATION.md#44--pending-recordings-shared-devices-and-what-is-released-when). **Provisional** |
| `recording.handheld` | `boolean` | absent | Forces whether the device is a phone or tablet (`true`: portrait is required and awaited) or a desktop (`false`: it records in landscape, with no warning and no wait). Absent = deduced from the browser (`userAgentData.mobile`, the `userAgent` and the touch points), a heuristic deduction. It is the way out when it is deduced wrongly (e.g. an Android in «desktop site», which is taken for a desktop); the other is to abort. It is also the value recorded in `manifest.client.handheld`. **All the `recording` options are validated when the client is built**: an unknown key, a `handheld` or `reserve` that is not a boolean, or a `videoBitsPerSecond`, `prerollMs` or `postrollMs` that is not a finite number greater than or equal to 0 throw `E_UNKNOWN_OPTION` |
| `recording.maxFps` | `number` | `30` | The most frames per second the recording carries, whatever the source: the camera is asked for that rate, a `<video>` is drawn at it, and a `stream` is recorded through a clone of its video capped at it (if the browser does not allow it, the `recording.fps-high` warning). From 1 to 120; any other value throws `E_UNKNOWN_OPTION` when the client is built. It matters because the processor replays **every** frame of the file and the Engine's time grows with them (at ~120 fps, the answer can take ~575 s). Change it only if you know why |

In addition, `CaptureProtocolOpts.captureId` (one capture): the capture's identifier, shaped as a uuid; absent = the SDK mints it, a new one per recording. Any other shape throws `UnknownOptionError` before any network call. In record mode, a `captureId` that already has a recording (or chunks of one) stored in this browser, uploaded or not, is refused with `E_CAPTURE_ID_IN_USE` (`CaptureIdInUseError`) **before asking for the camera**, without touching what is stored: if you pass your own, make it new for every recording. It is read back in `SessionReport.captureId` (`null` in the baseline).

### 1.11 · `createRecordingClient` — only record, without kodec (experimental)

If your page **only records**, import from `@neurologyca/capture/record` instead of `@neurologyca/capture`. That entry does not import kodec anywhere in its module graph, so the live capture's code does not reach the phone. The models do not change: record mode downloads none through either of the two entries; what is saved is the weight of the code.

`createRecordingClient(config)` is `createProtocolClient({ mode: 'record' })` without the live half, and its options (`RecordingClientConfig`) are **only** those a recording reads: `tenant`, `baseUrl`, `getToken`, `taxonomy`, `requestTimeoutMs`, `credentials`, `analyzeTimeoutMs`, `stepDurations` (§1.13), `onWarning`, `onError`, `onRecording`, `recording` (the five of §1.10, with the same default values and the same validation), `startup` and `onStartupStage` (§7.2). There is no `mode`. Any other option (`fps`, `transcribe`, `models`, `onStatus`…) is a type error and, at run time, throws `E_UNKNOWN_OPTION` when the client is built, naming `createProtocolClient`; it is not a warning, as `recording.option-ignored` is in the main client.

| | `createProtocolClient({ mode: 'record' })` | `createRecordingClient` |
|---|---|---|
| Imports kodec (code, not models) | Yes | **No** |
| Type of `captureProtocol` | `ProtocolSessionHandle` (it has to be converted with `as unknown as RecordingSessionHandle`) | `RecordingSessionHandle` |
| A live option | `recording.option-ignored` warning | `E_UNKNOWN_OPTION` |
| `retrieveResults`, `analyze`, `getBaselineInfo`, `getProtocolState` | Yes | Yes |
| `prepare`, `release`, `cacheStatus` | `prepare()` is the recording's diagnosis (§7.2), `release()` does nothing and `cacheStatus()` rejects with `E_UNKNOWN_OPTION` (a recording has no models) | `prepare()` and `release()`, the same; there is no `cacheStatus` |
| `captureBaseline` | Yes (it is a live capture) | No |

**The one-capture-per-pair slot is the same** for both clients: a recording opened with one prevents starting another with the other on the same `(userProtocolId, protocolMechanicId)`. It holds in **ESM and in CommonJS** (the slot lives in a global registry, so two installed copies of the package also share it). ⚠️ What is not shared under CommonJS are the error classes: each entry carries its own, so there is no `instanceof` across entries with `require`: compare the `code`. The CDN bundle (`capture.global.js`) still carries kodec; there is no record-only version.

### 1.12 · `replayRecording` — replaying a recording (experimental)

`replayRecording(config, input)`, from `@neurologyca/capture/replay`. It is not `createProtocolClient` and it does not count in §1: it is the **processor**'s entry, which replays against the Engine a recording made with `mode: 'record'`. What it is for, what it does differently from live and its limits: [`INTEGRATION.md`](INTEGRATION.md#54--the-driver-inside-neurologycacapturereplay); its errors, §7.6 of that document. **Experimental**: a processor service drives it ([`INTEGRATION.md` §5.1](INTEGRATION.md#51--sending-to-the-processor)); if you process with it, you do not call it yourself. What depends on the Engine's position reservation is behind an internal option, off by default.

**`ReplayConfig`** declares **11 public fields**. Everything is validated on entry, before any network call: an unknown option or an invalid value throws `E_UNKNOWN_OPTION`. The same holds for `ReplayInput`, each segment of the transcript included.

| Option | Type | Default | What it does |
|---|---|---|---|
| `getToken` | `TokenProvider` | — | The processor's token, from its own backend. **Exactly one** of `getToken` and `tokenUrl`. If it hangs when re-minting the token mid-job, the SDK does not cut it: the provider is yours |
| `tokenUrl` | `string` | — | Shortcut: `urlTokenProvider(tokenUrl)`, which cuts the request at 15 s |
| `engineBaseUrl` | `string` | **required** | The Engine, or your backend's proxy. With `http:` outside `localhost` it warns (`config.insecure-base-url`), as in live. With credentials (`user:password@`) it rejects with a `TypeError` that does not repeat the URL, as in live |
| `taxonomy` | `Taxonomy2` | **required** | As in live: without `contextId`, it throws |
| `onWarning` | `(w: ProtocolWarningEvent) => void` | absent | The session's warnings and replay's two (`replay.clock-skew-unknown`, `replay.own-attempt-cancelled`). Absent, the SDK warns about it once through `console.warn`, like the live client |
| `onError` | `(e: ProtocolError) => void` | absent | Every `ProtocolError` of the session. During the frame loop, any of them **ends the replay**, which rejects with it (`E_PROCESSING` included) |
| `transcribeSteps` | `string[]` | absent = all | Which step types carry transcription, with live's semantics. What falls in a step that does not transcribe is discarded and counted |
| `outcomeDeadlineMs` | `number` | **`600_000`** (`REPLAY_OUTCOME_DEADLINE_MS`) | The wait for the results after the last Final. The Engine's close grows superlinearly with the frames (e.g. 329 s for 7,886 frames), and a long session can be around 18,000 |
| `sttFlushDeadlineMs` | `number` | **`20_000`** (live's) | The flush of the last step's transcription. With the transcription already done it is immediate; the deadline is still configurable |
| `stepDeadlineMs` | `number` | **`150_000`** (`REPLAY_STEP_DEADLINE_MS`) | Each step's `end()`. The arithmetic: when `end()` is called there are at most 600 frames left in the buffer. A cut packet carries 299 frames (the last one stays for the next) and the step's close flushes while **more than** 300 remain, so 600 go out as 2 partials of 299 and the Final with 2: 3 packets. With 1 more in flight, 4 sends, each bounded by the transport's 30 s cap, plus the 2.5 s of minimum separation of the Final: 122.5 s, rounded up with a margin. In live it is 90 s. The replay cuts packets only by number of frames, not by bytes: it talks to the Engine from a server, and this arithmetic depends on it |
| `awaitInterpretation` | `boolean` | **`true`** | `false`: `stop()` closes with the results and calls no `/analyze*`; the last `Final` still asks for the interpretation (`triggerAnalysis: true`), and whoever drives the replay waits for it on its own. The processor sets it to `false`; a non-boolean value throws `E_UNKNOWN_OPTION`. |

The three deadlines must be a number of milliseconds greater than 0 and less than 2³¹: `setTimeout` fires at once from 2³¹, so a larger value would not be a long wait but an immediate failure.

**`ReplayInput`**, seven fields, all public:

| Field | Type | Default | What it is |
|---|---|---|---|
| `manifest` | `RecordingManifest` | **required** | The recording's manifest. It is validated against `durationMs` and compared with the Engine's plan by order and type |
| `durationMs` | `number` | **required** | The duration of the **last decoded frame**, never that of the container header. Greater than 0 |
| `frames` | `AsyncIterable<{ frame: VideoFrame; ptsMs: number }>` | **required** | All the frames, upright and in order; `ptsMs` relative to the first decoded frame, from 0 and strictly increasing. The SDK closes each `VideoFrame` |
| `ptsOffsetMs` | `number` | **`0`** | Milliseconds between the file's first frame and the 0 of the manifest's clock |
| `transcript` | `ReplayTranscript` | **required** | `{ segments: ReplaySegment[], model, language }`; each segment `{ startMs, endMs, text }` in ms of the manifest's clock. With no speech, `segments: []` |
| `kodec` | `ReplayKodecOptions` | **required** | `{ delegate, visionUrl?, wasmUrl?, faceModel? }`. `delegate` is `'GPU'` or `'CPU'`, never `'auto'`; the URLs serve the models from your network (by default, jsDelivr and storage.googleapis.com). Any other key throws |
| `signal` | `AbortSignal` | absent | Cancels with `E_ABORTED`. What it cannot interrupt is in `INTEGRATION.md` |

Replay **does not check the duration of the steps** (§1.13): the phone already did it when recording, and repeating it would duplicate its warnings in the processor's report.

**Exported constants:** `REPLAY_MAX_BUFFERED` (**600**: frames in a step's buffer before the SDK stops requesting frames; twice the cap of a packet, 300; a cut packet carries 299. No public option), `REPLAY_STEP_DEADLINE_MS` (**150,000**) and `REPLAY_OUTCOME_DEADLINE_MS` (**600,000**).

### 1.13 · `stepDurations` — the step's duration against the Engine

In both clients (`createProtocolClient`, both modes, and `createRecordingClient`). The Engine's plan brings, per
step, `minTimeSeconds` and `maxTimeSeconds`; they are **Engine data, the same for every step type**, and the SDK only
compares the step's real duration against them. **Who closes the step and how long one without limits lasts are still
yours.** With no minimum or maximum from the Engine nothing is checked (absent is not zero); a limit that is not a
positive number (`0`, `null`) does not count as a limit, and a minimum greater than the maximum is treated as if there were none.

| Option | Type | Default | What it does |
|---|---|---|---|
| `stepDurations` | `'warn' \| 'enforce' \| 'off'` | **`'warn'`** | `'warn'`: an `end()` below the minimum closes the step and warns `step.duration-below-min`; a `run({ durationMs })` outside `[min, max]` runs and warns `step.duration-below-min` or `step.duration-above-max`. `'enforce'`: that `run()` rejects with `E_STEP_DURATION` (`StepDurationError`) **before opening the step**, and an `end()` below the minimum rejects with `E_STEP_DURATION` **leaving the step open**: call `end()` again later. **Past the maximum, in both modes, there is only a warning** (`step.duration-above-max`): closing the step is yours. `'off'` checks nothing: no warnings, no refusal; `stepTiming()` still gives the Engine's bounds. For a demo or a test that closes the steps on its own clock. Any other value throws `E_UNKNOWN_OPTION` when the client is built |

- **Tolerance: 250 ms.** An `end()` up to 250 ms before
  the minimum, or up to 250 ms after the maximum, neither warns nor rejects; a `run()` the same.
- **What is measured.** In live, the session's clock from `start()`; in record mode, the **media time** (that of the
  manifest). `run()` is checked with its `durationMs`, before opening; its close by timer is not checked
  again.
- **`session.stepTiming()`** (in live and in record mode): the state of the open step, read on demand —with no clock or
  event of its own—, `{ order, elapsedMs, minMs, maxMs, minReached, maxReached, remainingMs }` (type `StepTiming`).
  `null` if there is no open step or the session already ended or failed. `minMs`/`maxMs`/`minReached`/`maxReached`/`remainingMs`
  are `null` where the Engine gives no limit. `minReached` uses the same clock, rounding and tolerance as `end()`: if it says
  `true`, an `end()` in `'enforce'` at that instant does not reject. `remainingMs` is what is left until the maximum, never
  negative.
- A session that already failed or was aborted does not check durations: its real error is not covered up by an
  `E_STEP_DURATION`. In a `run()` that is rejected anyway (step out of order, session closed, someone else's
  `mediaPid`) that error wins and no duration warning comes out.
- **With a `stream` or `video` source that has already ended** (the file ran out mid-step), `end()` never rejects
  on duration, not even with `'enforce'`: there is nothing left to capture, so waiting for the minimum would be waiting for nothing. The
  `step.duration-below-min` warning does come out, because the step was short, and `stepTiming()` gives `null`.
- The duration warnings of `end()` come out **with the step already closed**: if your `onWarning` calls `end()` again,
  it receives `E_STEP_SEQUENCE` and nothing else happens.

### 1.14 · `keepPrepared` — keeping the models between captures

Live only, in `createProtocolClient`. It is off by default because what is kept takes up the page's memory while the
person does something else, and on a modest phone that counts.

| Option | Type | Default | What it does and what it costs |
|---|---|---|---|
| `keepPrepared` | `boolean` | **`false`** | Keeps the models that were loaded between the captures of this client: what `prepare()` prepared and also what the capture or the baseline loaded itself, even with no `prepare()`. When a capture or a baseline stops, the models it used and the ones it did not use (the face, and the speech, loaded or still loading) go back to the client, and the next capture adopts them without downloading or creating anything. It costs the memory of those models (speech is ~145 MB of weights to download, plus its runtime) until `client.release()`, the `pagehide` or kodec releases them: on a laptop with an AMD integrated GPU, with a speech worker, while they are kept the page takes ~1 GB and the GPU process 0.7–0.9 GB, against ~0.2 GB and 0.2–0.45 GB without the option, and both go back down on `release()`. On phones it has not been measured. A value that is not a boolean throws `E_UNKNOWN_OPTION` |

- **`prepare()` after a capture.** The rule «what was lent to a capture is never reused» holds only without the
  option. With it, a `prepare()` that asks for what is already kept (the same parts or fewer) resolves without loading
  anything: a new `PrepareResult` (its own `report.startupId`, its `cache`, its `totalMs` and its device diagnosis),
  its stages arrive already closed through `onStartupStage`, one per part, and its report carries `kept: true`
  (`schema: 2`). If the kept speech is still settling after the stop, or still loading, it waits for it first. If it is
  still loading and its gate has not answered, it waits for it at most `gateMs` (the call's `timeouts.gateMs`, or that
  of `startup.timeouts`), as a new preparation waits for its gate: then it resolves `partial` with
  `speech-gate-timeout` and the speech stays kept, still loading; with `gateMs: null` it waits however long it takes.
  Speech this browser would
  not fetch ahead (Safari, iOS) counts as kept: `partial` with `speech-not-prepared`, as a new preparation. Kept speech
  is judged by the gate's answer it was loaded with: `'pending'` under a provisional veto, `'unavailable'` when
  transcription was refused. Asking for a part that is not kept releases what is kept and prepares again, as without
  the option (`prepare.released` with `'replaced'`). A `prepare()` that asks for no model and a `'cache'`-level one
  never release what is kept, and aborting the `signal` of a `prepare()` that waits for kept speech leaves it kept.
  **After a capture there is no need to call `prepare()` again**: the next one adopts what was left.
- **Recommended: one `prepare()` before the first capture.** With the option, call
  `client.prepare({ models: { face: true, speech: true } })` once before the first capture or baseline. The option
  keeps what a capture loaded for the next one, but loads nothing ahead: without that `prepare()`, the first capture
  loads its face and its speech as without the option, and on a laptop with an AMD integrated GPU it comes out about
  2 s slower. After that there is nothing to call between takes: each capture adopts what the previous one left.
- **Where transcription is refused, do not prepare between captures.** On a device with no WebGPU and without
  `allowWasmWorker` the speech is never kept, so a `prepare({ models: { face: true, speech: true } })` between captures
  asks for a part that is not there: it releases the kept face (`prepare.released` with `'replaced'`) and loads it again
  on every take. There, prepare once before the first capture and do not prepare again between captures, or ask for
  the face only (`prepare({ models: { face: true } })`).
- **`captureBaseline`**, with the option, adopts the face `prepare()` loaded, or the one an earlier capture or baseline
  kept (`origin: 'previous-session'`), instead of loading its own, and its report carries the `prepared` block
  (`schema: 2`). It does not use the prepared speech, which stays alive for the next
  capture. Without the option, a baseline never adopts.
- **`calibrateGaze`**, with the option, borrows and hands back like `captureBaseline`: it adopts the face `prepare()`
  loaded, or the one an earlier capture, baseline or calibration kept, instead of loading its own, does not use the
  speech (it stays kept), and leaves its face kept for the baseline and the capture that follow. It has no report.
  Without the option, a calibration never adopts and loads its own face each time.
- **`watchQuality`**, with the option, borrows and hands back like `calibrateGaze`: it adopts the face `prepare()`
  loaded, or the one an earlier capture, baseline, calibration or watch kept, does not use the speech, and leaves its
  face kept for the calls that follow. It has no report. While a watch runs, `prepare()` rejects with `PrepareError`
  `'capture-in-progress'`: prepare before the watch. Without the option, a watch never adopts.
- **`client.release()` is needed in every client with the option, whether it prepared or not**: what a capture left
  kept keeps the client and its models alive (its `pagehide` listener) until the page goes away. And in the middle of
  a capture or a baseline it **does do something**: the session goes on, but when it stops it keeps nothing, and what it
  held is released then, with a `prepare.released` (`'release'`) only if it was lent models (prepared, or kept by an
  earlier capture or baseline) and a part it had not adopted was still loaded or loading; what it loaded itself, and the
  lent parts it adopted, are released with no warning. The option still
  holds for the next captures. With the capture already stopped, while it waits for its results, `release()` releases
  what is kept at once (without a speech worker, kodec frees the speech model's GPU memory when an inference still
  running on it finishes).
- **`pagehide`, also on entering the bfcache**, releases what is kept at once (`prepare.released` with `'pagehide'`),
  and the captures and baselines in progress will keep nothing when they stop. A page that comes back from the bfcache
  has nothing kept: its next capture loads from scratch.
- **What kodec releases.** A kept part that kodec leaves unusable while it waits for the next capture (its engine died
  or kept failing, it did not settle in time —speech still transcribing at the stop has 45 s—, it stopped producing
  frames, it lost its GPU context or it failed to load again) is released on its own, with `prepare.released` and
  `'unusable'` (the warning's row, §7.2). A part `prepare()` was still loading whose load fails does not warn: the
  preparation's result already says so. A capture that fails to start also hands back what kodec can hand back, and the retry
  adopts it; only a capture that failed and whose kodec `stop()` could hand nothing back releases them, without that
  warning.
- **Safari and iOS: the face only.** There kodec does not keep speech, and a baseline does not take a preparation whose
  speech is loaded or loading: it loads its own face and leaves the preparation untouched.
- **Speech on the main thread.** With WebGPU, speech that fell back to the main thread at load because its worker did
  not start (the `stt.mainThread` warning) is kept like any other, with its engine as it is. Speech whose worker died
  mid-session is not kept (`'unusable'`, if it had been lent alive). When the gate
  opened only because of `allowWasmWorker` (WASM, no WebGPU) there is no main-thread fallback: without a worker there
  is no transcription (`transcriptionLoad.reason: 'needs-worker'`).
- **Two clients on the same page** each keep their own and take up twice the memory: one client per page.
- **What is kept is only seen in the reports** (`prepared.origin`, `prepared.prepareId: null`, `kept`; §7.2):
  `client.cacheStatus()` reads the browser's cache, not the memory.
- **Record mode.** `createProtocolClient({ mode: 'record', keepPrepared })` ignores it with the
  `recording.option-ignored` warning, which says why: a recording loads no model, and `captureBaseline` keeps nothing
  in record mode. `createRecordingClient` refuses it with `E_UNKNOWN_OPTION`, as any key it does not know.

### 1.15 · `client.openStream` — `OpenStreamOptions`

Live only, in `createProtocolClient` (not in `createRecordingClient`; with `mode: 'record'` it throws
`E_UNKNOWN_OPTION`). `client.openStream(userProtocolId, opts?)` opens the enrolment's stream before its capture, so that
the baseline's events are heard while the person does it, and the `captureProtocol` of that `userProtocolId` on the
same client reuses its connection. It costs one connection to the Engine for as long as the handle is open. The whole
flow, the decision rule and the limits are in [`INTEGRATION.md`](INTEGRATION.md) §3.3, «Baseline before the capture».

The five options are callbacks, all optional; an exception thrown by one is swallowed and does not cut the connection.
Any other key throws `E_UNKNOWN_OPTION` before anything opens. So does one of the five when it is present and not a
function, and a `userProtocolId` that is not a non-empty string.

| Option | Receives | When |
|---|---|---|
| `onConnected` | — | The stream connected, again after every reconnection |
| `onBaselineStatus` | `BaselineStatusEvent`: `{ status, baselineAttemptId, lastUpdatedAt, raw }` | `baseline.status`, the stored baseline's state (a `BaselineState`: `'valid' \| 'invalid' \| 'expired' \| 'missing'`, or `null`), after every connection |
| `onBaselineComputed` | `BaselineComputedEvent`: `{ status, baselineAttemptId, timestamp, raw }` | `baseline.computed`, an attempt finished computing (`'valid' \| 'invalid'`, or `null`) |
| `onWarning` | `ProtocolWarningEvent` | `stream.unavailable` (once, when it has not connected in three attempts) and `stream.unknown-event` (once per unknown event) |
| `onClose` | `StreamCloseReason`: `'closed' \| 'capture-ended' \| 'replaced'` | Once, synchronously: `close()`, the end of the last capture that used it, or another `openStream` of the same enrolment. More reasons may be added |

It returns a `ProtocolStreamHandle`: `userProtocolId`, `closed` and `close()` (idempotent). While a capture of that
enrolment uses this client's stream of it, `openStream` throws `StreamInUseError` (`E_STREAM_IN_USE`); it also throws
when called from inside an `onClose('replaced')` for the same enrolment.

### 1.16 · `qualityFlags` — capture quality

The seven capture-quality flags, what they mean, what to tell the person for each one and how they behave (stability,
gaps, the hidden tab, the summary at the close) are in [`INTEGRATION.md`](INTEGRATION.md) §3.4, «Capture quality»;
how a baseline is cut by one, in §3.3. Here, the options and their ranges.

| Option | Type | Default | What it does and what it costs |
|---|---|---|---|
| `qualityFlags` | `false \| QualityFlagsConfig` | **on, with its defaults** | The capture-quality flags, over every `captureProtocol`, `captureBaseline` and `watchQuality` (§1.17) of this client: `QUALITY_FLAGS` lists them (`'no-face'`, `'head-pose'`, `'off-center'`, `'face-small'`, `'low-light'`, `'no-frames'`, `'hidden'`). `false` turns them off (except for `watchQuality`, which runs with the defaults then, §1.17); `{ thresholds?, raiseMs?, clearMs?, gapMs? }` tunes them (`raiseMs` and `clearMs` **500**, `gapMs` **1 000**). The `qualityFlags` of a call overrides this one, key by key. A value out of range or an unknown key throws `UnknownOptionError` when the client is built. **Live only**: with `mode: 'record'` the warning `recording.option-ignored` says it is still read by `captureBaseline`, and `createRecordingClient` does not have it. Each capture also takes `onQualityFlags` and `qualityFlags` (§3) |

The same `qualityFlags` goes on each `captureProtocol`, `captureBaseline` and `watchQuality` call: the call wins key by key and
`thresholds` field by field; `false` on the call turns the flags off for it, and an object turns them on even if the
client said `false`. Out of range, it throws `UnknownOptionError` in `createProtocolClient` and `captureProtocol`, and
`BaselineRequestError` in `captureBaseline`, always before opening the camera. In `watchQuality`, `false` on the call and a
value out of range throw `QualityWatchRequestError`, and the client's `false` does not apply: a watch always runs with the
flags (§1.17).

| Key | Default | Range | Unit | Flag | Status |
|---|---|---|---|---|---|
| `raiseMs` | 500 | ≥ 0 | ms of media time | every per-frame flag | — |
| `clearMs` | 500 | ≥ 0 | ms of media time | every per-frame flag | — |
| `gapMs` | 1 000 | > 0 | ms of wall time | every per-frame flag | — |
| `thresholds.pitchUpDeg` | 10 | (0, 90] | degrees | `head-pose` | Looking up (negative pitch); in kodec's head pose a positive pitch is looking down |
| `thresholds.pitchDownDeg` | 20 | (0, 90] | degrees | `head-pose` | Looking down (positive pitch) |
| `thresholds.yawDeg` | 35 | (0, 90] | degrees | `head-pose` | Proposed |
| `thresholds.rollDeg` | 20 | (0, 90] | degrees | `head-pose` | Proposed |
| `thresholds.offCenterMarginRatio` | 0.07 | [0, 0.5) | fraction of the frame, per side | `off-center` | Ours, tolerant |
| `thresholds.offCenterMinInsideRatio` | 0.80 | (0, 1] | fraction of the face box | `off-center` | Ours, tolerant |
| `thresholds.faceSmallMinHeightRatio` | 0.15 | (0, 1] | fraction of the frame's height | `face-small` | Provisional |
| `thresholds.lowLightMinLuma` | `null` | (0, 255] or `null` | luma 0-255 | `low-light` | No default until measured: `null` does not evaluate it, and without the face's light from kodec it is never evaluated |

`no-frames` (more than 3 000 ms without a frame, or kodec's stall) and `hidden` have nothing to tune.

The options of each call that go with it:

| Option | Of | What it does |
|---|---|---|
| `onQualityFlags` | `captureProtocol`, `captureBaseline`, `watchQuality` | `(e: QualityFlagsEvent) => void`, on every change of the raised or unevaluated flags; an exception it throws is swallowed |
| `onQualityValues` | `watchQuality` only | `(e: QualityValuesEvent) => void`, on every frame kodec delivers (§1.17) |
| `stopOn` | `captureBaseline` only | `StopOnConfig`, `{ [flag]: ms }`: cuts the baseline with `CaptureQualityError` once a flag has stayed raised that long. Off by default. An unknown flag throws `UnknownOptionError`; a duration that is not a finite number > 0, or `stopOn` with `qualityFlags: false`, `BaselineRequestError` |

**Record mode and the replay.** `createRecordingClient` does not have the option, and `captureProtocol` in
`mode: 'record'` rejects `qualityFlags` and `onQualityFlags` with `UnknownOptionError`. The processor's replay summarises
the recording in `SessionReport.qualityFlags` with the defaults: `ReplayConfig` takes no configuration of the flags in
this version.

### 1.17 · `client.watchQuality` — the quality flags with nothing sent

`client.watchQuality(opts: WatchQualityOptions): Promise<QualityWatch>` opens the camera and reports the quality flags
of §1.16 from kodec's first frame, with or without a face, until you stop it. It sends nothing to the Engine, opens no
microphone, sends no startup report and produces no `SessionReport`. How it is used, with an example that runs:
[`INTEGRATION.md`](INTEGRATION.md) §3.3, «Checking the placement before the baseline». **Live only**: in
`mode: 'record'` it throws `UnknownOptionError`.

| `WatchQualityOptions` | Type | Default | What it does |
|---|---|---|---|
| `source` | `CaptureSource` | required | `{ type: 'webcam' }` or `{ type: 'stream', stream }`. The tracks of a stream you pass are never stopped |
| `onQualityFlags` | `(e: QualityFlagsEvent) => void` | absent | Every change of the flags: the same event as a capture's, with `stepOrder: null` |
| `onQualityValues` | `(e: QualityValuesEvent) => void` | absent | The measured values of every frame kodec delivers. At least one of the two callbacks is required |
| `qualityFlags` | `QualityFlagsConfig` | the client's | As in `captureBaseline`: it wins over the client's key by key. `false` is not accepted; with the client's `false` and nothing here, the defaults |
| `signal` | `AbortSignal` | absent | Cancels at any time: before the call resolves it rejects; after, `done` rejects. Both with `CaptureAbortedError` |
| `onStarted` | `(v: HTMLVideoElement) => void` | absent | The `<video>` with the camera, as in `captureBaseline` |

A malformed option, no callback, `qualityFlags: false` or a value out of range throws `QualityWatchRequestError`
(`E_QUALITY_WATCH_REQUEST`) before the camera opens; an unknown key, `stopOn` included (a watch cuts nothing),
`UnknownOptionError`. Exceptions thrown by the callbacks are swallowed, and none is called after the watch ends.

| `QualityValuesEvent` | Type | What it is |
|---|---|---|
| `values` | `QualityValues` | This frame's values, the same as `QualityFlagsEvent.values`; `null` is not measured |
| `face` | `boolean` | The frame carries a complete face |
| `atMs` | `number` | Wall clock of the delivery, ms since epoch (as `QualityFlagsEvent.atMs`) |

| `QualityWatch` | Type | What it is |
|---|---|---|
| `stop()` | `() => Promise<QualitySummary>` | Stops the watch and the camera the SDK opened (never the tracks of a stream you pass) and resolves with the summary, `steps: []`. Always the same promise; after a cut it resolves with the summary up to the cut. Never rejects |
| `done` | `Promise<QualitySummary>` | Resolves with the summary when the watch ends through `stop()`; rejects with `CaptureLostError` (the camera lost, or the face analysis stopped working: `detectedBy` `'track-ended'`, `'track-state'` or `'codec-failed'`) or `CaptureAbortedError` (`signal`) if something cuts it first. If nobody listens, its rejection does not reach `unhandledrejection` |

---

## 2 · `TenantConfig` — the `neuro.config.json`

**Public by construction**: this file travels to the browser, so everything it carries is
world-readable. Six top-level fields.

```ts runnable
import { defineTenantConfig, resolveTaxonomy } from '@neurologyca/capture'

const tenant = defineTenantConfig({
  engineBaseUrl: '/engine',
  taxonomy: {
    contextId: 'your_context_id',
    hciId: 'your_hci_id',
    subcontextByMechanic: { MECHANIC_A: 'your_subcontext_a', MECHANIC_B: 'your_subcontext_b' },
  },
  batchMs: 5_000,
  transcribe: { language: 'es-ES' },
  transcribeSteps: ['respond'],
})

// The taxonomy of ONE session, resolved with the mechanic the plan reported.
const taxonomy = resolveTaxonomy(tenant, 'MECHANIC_A')
```

| Field | Type | Default | What it does and what it costs |
|---|---|---|---|
| `engineBaseUrl` | `string` | **required** | The Engine base. Normally your proxy's path |
| `taxonomy.contextId` | `string` | **required** | The interpretation service's context |
| `taxonomy.hciId` | `string` | absent | The CHCI. Declaring it adds no validation call |
| `taxonomy.situationId` | `string` | absent | The situation. **It requires `hciId`**: without it, `TaxonomyInvalidError` before opening the camera |
| `taxonomy.subcontextByMechanic` | `Record<string, string>` | absent | Subcontext **per mechanic**, which is how the catalogue is. Getting it wrong **does not fail**: it produces an analysis with the wrong scope and a 200 |
| `taxonomy.subcontextId` | `string` | absent | A fixed alternative, for protocols whose positions share a mechanic. `subcontextByMechanic` wins when the mechanic is mapped |
| `batchMs` / `fps` / `transcribeSteps` | see §1 | absent | The same as `ProtocolClientConfig`'s, and **what is explicit wins whole** |
| `transcribe` | see §1.5 | absent | Like the previous ones except that **it does not win whole: it is merged field by field** with what is explicit in the config — see §1.5 |

**`defineTenantConfig()` is a safety net, not a guarantee.** It walks the whole object
—including the nested levels and the string **values**— and throws if it finds a key whose
normalised name contains one of **nine fragments** (`secret`, `apikey`, `securitykey`, `token`,
`password`, `credential`, `privatekey`, `passwd`, `bearer`) or a value shaped like a JWT. `securitykey` is still on the list even though it names the
credential of the 1.5 path, which **no longer exists**: removing it would be a silent regression for whoever
copies an old configuration. It does not recognise every way of disguising a secret: the
credentials live in your backend's environment and only there.

---

## 3 · `CaptureProtocolOpts` — one capture

`client.captureProtocol(opts)`. Nineteen fields. **Any other one
throws `UnknownOptionError` before touching the camera**, and if the option belongs to the client it says that it goes in
`createProtocolClient`. An `undefined` value does not count as an option.

⚠️ **`{ type: 'video', el }` draws the `<video>` onto a canvas** on every `requestAnimationFrame`. If you already
have the file, `{ type: 'stream', stream: new MediaStream(video.captureStream().getVideoTracks()) }`
saves that copy (the canvas makes ~60 HD copies per second, and the captured frames are the
same), at the price of losing the protections of `{ type: 'video' }`:
the paused video and the final `capture-stalled` are no longer protected, the
tracks are yours and it does not exist in Safari (`INTEGRATION.md` §3.4, «Capturing from a video file»).
⚠️ With the tab in the background, the browser throttles the `requestAnimationFrame` that draws the
canvas and the capture can fall to ~1 frame/s. Keep the tab visible.

| Option | Type | Default | What it does and what it costs |
|---|---|---|---|
| `userProtocolId` | `string` | **required** | The enrolment |
| `protocolMechanicId` | `string` | **required** | The position being captured |
| `source` | `CaptureSource` | **required** | `{ type: 'webcam' }`, `{ type: 'stream', stream }` or `{ type: 'video', el }`. `webcam` is the only one that asks for permission. With `{ type: 'video', el }` and `transcribe` the file's own audio is transcribed, with no microphone, and its `ended` is the end of the source (`INTEGRATION.md` §3.4, points 3 and 8); and the recording mode accepts `stream` and `video` too |
| `taxonomy` | `Partial<Taxonomy2>` | the client's | Per-session override |
| `onStarted` | `(v: HTMLVideoElement) => void` | absent | Hands you the `<video>` so that you mount it wherever you like. ⚠️ **With `{ type: 'video', el }` it is THE place to start the video** (`v.play()`): starting it before calling `captureProtocol` makes it run during the SDK's preparation (several seconds of the file not captured), and after it resolves it is too late, because the call waits for the first frame. If it is still paused 0.5 s after the source starts, `captureProtocol` throws `CaptureStartError` saying so (if you called `play()`, it is almost certainly the autoplay policy: `muted = true`). ⚠️ `onStarted` arrives **before** kodec loads the model, so the video still runs uncaptured for a few moments: what protects the beginning of the file is **rewinding before `step.start()`** |
| `dangerouslyIgnoreCadence` | `boolean` | **`false`** | Skips **only** the cadence guard. **Never** the dirty-session one, which cannot be skipped with any option. It is named for what it costs: a `force` gets copied like an incantation |
| `sleepBand` | `boolean` | the client's | Overrides the client's `sleepBand` **for this capture**, and wins. What it means and why the SDK cannot compute it: §1 |
| `captureId` | `string` (uuid) | minted | The capture's identifier; see §1.10. A shape that is not a uuid throws `UnknownOptionError` |
| `triggerAnalysis` | `boolean` | **absent = `true`** | Is the Engine asked to interpret this capture? **Absent is yes**, exactly what every capture did before the option existed; only an explicit `false` turns it off. With `false` the `Final` of the last step travels with `triggerAnalysis: false` and `stop()` ends in `complete` right after `onResult`, **without calling `/analyze/stream` or `/analyze`** — and in `timeout` if `/results` was not delivered (`E_HTTP`/`E_RESULTS_EMPTY`): never a `complete` without `onResult`. The HCIs do not change. An end-of-interpretation event that arrives through the SSE during such a capture **is ignored**: the stream is per enrolment, so it would be from another position. ⚠️ **What you lose, and no failure warns you of it:** the interpretation of that session (the interpretation service is not called). The interpretation can be requested **later** with `client.analyze(up, pm)`, which works on the **last** `completed` session of that pair (according to the Engine's contract) — yours, unless another has been completed since. `SessionReport.triggerAnalysis` records what was requested, so that an absent interpretation is not read as a failure. `mechanicComplete` does **not** change: it still closes the mechanic. It goes per capture and not per client: `createProtocolClient` still rejects it (§1.8) |
| `interpretation` | `'engine' \| 'stream'` | **absent = `'engine'`** | Who generates the interpretation. `'engine'`: the Engine generates it once on the last `Final`, stores it, and `stop()` waits for its event (and calls `/analyze` once if it does not arrive). `'stream'`: the `Final` does not ask for it and `stop()` opens `/analyze/stream` (with `onProgress`) and, if it fails, `/analyze`; one generation the Engine does **not** store. With `triggerAnalysis: false` it is an options error; in record mode it is rejected. Exported type: `InterpretationMode` |
| `results` | `'fetch' \| 'skip'` | **absent = `'fetch'`** | **Experimental.** `'skip'`: the capture ends in `complete` as soon as the Engine reports the session `completed` (read through `/sessions`, as always), **without reading `/results`**: `stop()` returns `hcis`, `hcisByStep` and `frameCount` as `null`, and there is no `onResult` nor `results-ready`. With no new `completed` session within `outcomeDeadlineMs`, `E_RESULTS_TIMEOUT` and `timeout`, as with `'fetch'`; a `processing.error` ends in `invalidated`, and the results are not read then either. It is for a token that may close its capture but not read results (the Engine answers 403 there); the results are read later by whoever may, with `client.retrieveResults(up, pm)`. ⚠️ `complete` needs a session created **after** the capture started: if a session of that pair already existed with the same `captureId` (a page reloaded with the same id), it is never seen and the capture ends in `timeout` even if it is whole — mint a new `captureId` for each load. **Requires `triggerAnalysis: false`**: any other value (absent included) throws `UnknownOptionError` before anything is touched, and so does a value other than `'fetch'` or `'skip'`. **Live only**: in `mode: 'record'` and in `createRecordingClient` it throws `UnknownOptionError`. See [`INTEGRATION.md` §3.7](INTEGRATION.md#37--experimental) |
| `stepOrder` | `'strict' \| 'any'` | **absent = `'strict'`** | **Experimental, not recommended yet**: until the Engine deploys its fix, a session whose steps did not run in the plan's order gets no session HCIs, and an interpreted protocol receives a poorer interpretation. `'strict'`: the steps run in the plan's order, exactly as before the option existed, and the packets are the same. `'any'`: the plan's steps open in any order and the capture can finish without the `optional` ones not shown; every packet of a step also carries that step's `PlanStep.pid` as `stepPid` (only when it is uuid-shaped), and `step` is still the plan's `order`. Any other value throws `UnknownOptionError` before anything is touched. **Live only**: in `mode: 'record'` and in `createRecordingClient` it throws `UnknownOptionError` (the record mode will support it later). With `'any'` each step's Final is held until the next step or `stop()`: what that changes, and its limits, in [`INTEGRATION.md` §3.7](INTEGRATION.md#37--experimental) |
| `discardPending` | `boolean` | absent | Only after a 409 `POSITION_RESERVED` **and after the person confirms**: it repeats the capture closing as **discarded** whoever holds the position: a pending recording or one being sent, which can then no longer be processed; in `mode: 'record'` (which requires `recording.reserve`), also a live capture, which is cut mid-way. Only `true` sends anything; the SDK never sends it on its own. Over an attempt the SDK sees in `processing`, it reaches the Engine with the option only when that attempt is another capture's (a reload with a new `captureId`); with the same `captureId`, or with none, it rejects with `E_SESSION_DIRTY` first. It needs the Engine's position reservation (`INTEGRATION.md` §7.3) |
| `mediaClock` | `() => number \| null` | absent | Called on **every frame**, at the moment it is built, and what it returns travels as `mediaTimeMs`: the stimulus player's position at that instant, in whole ms. Return `Math.round(video.currentTime * 1000)` of the stimulus `<video>` (not the camera's), or `null` on a step with no stimulus or once it has ended. Read it here and not when sending: a packet is ~6.6 s, and read when sending all its frames would carry the same value. `null`, `NaN`, a negative value or a function that throws leave the field out, and the frame is sent all the same. In `mode: 'record'` it is not read: use `trackStimulus(order, el)` (`INTEGRATION.md` §4.1), and the replay computes `mediaTimeMs` from the manifest |
| `gaze` | `GazeTracker` | absent | The eyetracker, from `createGazeTracker()`. With it, every kodec frame goes through the eyetracker and, once calibrated, travels with its `gaze` block (the gaze and where the stimulus is, as % of the window); without it the capture is unchanged. The app asks for the calibration and the recalibrations and draws them: §3.2. It can also arrive already calibrated by `client.calibrateGaze()` (§3.2): its frames carry `gaze` from the first one. While a `calibrateGaze()` of any client is calibrating it, `captureProtocol` throws `CalibrationInProgressError` before opening the camera. **Live only**: in `mode: 'record'` it throws `UnknownOptionError` |
| `signal` | `AbortSignal` | absent | Cancels the startup. Aborted before `captureProtocol` resolves, it rejects with `CaptureAbortedError` (`E_CAPTURE_ABORTED`; its `stage` says where it was) after releasing what was opened: the camera, the microphone, the pair's slot and, if `/context` had already been called, the Engine session (the SDK waits for that call to end and cancels it). Aborted afterwards, it does nothing: end with the handle's `abort()` or `stop()`. In record mode, the same until `captureProtocol` resolves. In `captureBaseline` it works until the last packet leaves for the Engine. See §7.2 |
| `transcribe` | `false` | the client's | This capture **without the microphone or transcription**, in a client that transcribes: the «continue without voice» path without building another client. **Only `false` fits**: transcription is configured on the client (`createProtocolClient({ transcribe })`), and any other value (`true`, an object, `null`, a string, `0`) rejects with `UnknownOptionError` (`E_UNKNOWN_OPTION`) before anything is touched. With `false` the microphone is not requested, nothing is transcribed, the startup report says `transcription: 'not-requested'`, and neither the client's `transcribeSteps` warnings nor `transcription.off-on-voice-step` are emitted for this capture; the voice steps reach the Engine without a transcript. What `prepare()` prepared: the face is adopted as usual and the speech is released as soon as the startup adopts the face (`prepared.speech: 'unused'`); it does not count as a failure of the preparation. Once a capture has started with what was prepared, it is gone: its teardown releases the speech, so after a `first-frame` failure («the face is not seen») a retry loads the speech again; `transcribe: false` is still the way not to wait for it (the face loads again, from the browser's cache). **Live only**: in `mode: 'record'` it throws `UnknownOptionError`, and `createRecordingClient` does not know it |
| `qualityFlags` | `false \| QualityFlagsConfig` | the client's | This capture's quality flags: it overrides the client's key by key, and `thresholds` field by field; `false` turns them off for this capture. A value out of range or an unknown key throws `UnknownOptionError` before anything is touched. **Live only**: in `mode: 'record'` it throws `UnknownOptionError`. See §1.16 |
| `onQualityFlags` | `(e: QualityFlagsEvent) => void` | absent | Each change of this capture's raised or unevaluated quality flags, with `stepOrder` and the last `values` (`INTEGRATION.md` §3.4, «Capture quality»). An exception it throws is swallowed. **Live only**: in `mode: 'record'` it throws `UnknownOptionError` |

---

### 3.1 · `StepStartOpts` / `StepRunOpts` — one step

`session.step(n).start(opts?)` and `session.step(n).run(opts)`. **Any other key
throws `UnknownOptionError`** (`start()` on the spot, `run()` as a rejection), and `mediaId` says that it is
called `mediaPid`. It also throws if `opts` is not an object —a bare `start(pid)`— or if `run()` is
missing a positive `durationMs`. An `undefined` value does not count as an option. `end()` takes no options.
`run()` and `end()` also compare the duration with the Engine's minimum and maximum (`stepDurations`, §1.13), and
`session.stepTiming()` says how long the open step has been running.

| Option | Type | Default | What it does and what it costs |
|---|---|---|---|
| `durationMs` | `number` | **required in `run()`** | How long the step lasts: it opens, waits and closes in a single call |
| `mediaPid` | `string` | **absent = not declared** | The media that was **shown** to the person in this step, by its `pid` from `plan.steps[].media[]` (or `phases[].mediaPid` in a cyclic step). It travels as `mediaId` in every packet of the step. A pid that is not of that step throws `MediaUnknownError` before anything moves. It is declared in the step that **owns** the media, which is not always where it is painted. `null` is equivalent to absent. ⚠️ Not every Engine deployment stores this field: confirm it before depending on it (`INTEGRATION.md` §3.4, «Saying which media was shown») |

### 3.2 · `gaze` — the gaze (eyetracker)

The gaze is computed from **the same kodec frames that are already being sent**: no second MediaPipe
is loaded and the SDK paints nothing. The SDK runs the process (how long each point lasts, when it
measures, the recalibrations) and the app only draws the point `onTarget` asks for.

```ts
// … `client` is a createProtocolClient already built, and createGazeTracker comes from '@neurologyca/capture'
const gaze = createGazeTracker()
const session = await client.captureProtocol({ userProtocolId, protocolMechanicId, source: { type: 'webcam' }, gaze })

// 25 points: onTarget says which point to paint and when; with null, remove it
const calibration = await gaze.calibrate({ onTarget: (t) => drawPoint(t) })

gaze.setStimulus(adVideo)                                  // the ad about to be watched
// … the ad
gaze.setStimulus(null)
const check = await gaze.recalibrate({ onTarget: (t) => drawPoint(t) })   // 5 points, between ads
```

- **Coordinates: 0-100 as % of the browser window**, origin top-left and centre at (50, 50). Paint each
  point in that same space (`position: fixed`, `left: x%`, `top: y%`, ideally full screen): the gaze
  comes out in the space it was calibrated in.
- **Each frame's `gaze` block** (`FrameGaze`): `region` is the stable gaze (the centre of the fixation
  window), `point` the filtered estimate, `spread` the RMS spread of the last 150 ms in the same units
  (below 3.5 it is a fixation, `isFixating`), and `stimulus` the rectangle of the stimulus **image** in
  the window (`x`, `y`, `w`, `h`): without the black bands of `object-fit: contain`, with what `cover`
  crops, and `null` without `setStimulus`.
- **Until calibrated, frames go without `gaze`.** A failing eyetracker does not cut the capture: the
  frame is sent all the same, without the block.
- `calibrate()` and `recalibrate()` need **a capture running**, because they feed on its frames: that of
  `captureProtocol`, or that of `client.calibrateGaze()`, which calibrates before the baseline (below). They
  return a report (`CalibrationReport`, `RecalibrationReport`) and are kept in `gaze.history`.
  `recalibrate({ correct: false })` only measures how far the gaze drifted, without correcting. The
  default points are `DEFAULT_CALIBRATION_POINTS` and `DEFAULT_RECALIBRATION_POINTS`; `points` changes them.
- `createGazeTracker({ glasses: true })` is the glasses mode: longer recalibrations, with a median.
- **There is no centring step** after the calibration: `onTarget` no longer gets `phase: 'center'`, and
  the report always carries `centered: false`, `offset` (0, 0) and `gainY` 1 (kept so its shape does not change). The
  recalibration sets the offset **at the end**, from the median of its points, and corrects less the more they
  disagree: one badly looked-at point no longer shifts everything that follows.
- **The model** subtracts the head from the iris with fixed coefficients (yaw, pitch and the height of the face
  in the image, in case the person slides down in the chair) and uses the eyelid opening for the vertical. In an
  8-quadrant test (17 sessions, each scored without being used to fit): 87.4 % hits
  against 73.3 % for the previous model. The gain is when moving (36 → 73 %, 31 → 76 % with glasses); with a still
  head both give 95-99 %. Limit: with the head turned more than ~15° the vertical is lost.
- **The calibration report says whether it came out reliable.** `quality.framesPerSecond` (kodec faces per second
  while calibrating), `quality.verticalSignal` (correlation between the iris's vertical position and the height of
  the point looked at) and `quality.headPitchSdDeg` (how much the head's pitch varied between the points, degrees),
  and `warnings` (`CalibrationWarning`): `low-frame-rate` (fewer than 20 faces per second: the computer was loaded),
  `weak-vertical-signal` (correlation below 0.5: it cannot tell up from down; repeating the calibration can fix it),
  `head-moved` (over 5°: the points were followed with the head; repeat it asking to move only the eyes) and
  `glasses`. The app decides: repeat the calibration or mark that gaze as unreliable.
- **What matters most when calibrating: a still head, only the eyes move.** If the person follows the points with the
  head, the calibration does not show how their eyes move and no model fixes it later. Say so **before** the first
  point. Suggested text: «Look at each point moving only your eyes. Keep your head still.» / «Mira cada punto
  moviendo sólo los ojos. Deja la cabeza quieta.»
- **Who decides to repeat it: `managedBySdk`.**
  - `false` (default): the SDK shows the points once and the app reads `warnings`. With
    `head-moved` or `weak-vertical-signal`, the advice is to say so («You moved your head. Let's do it again: keep
    your head still and move only your eyes.» / «Has movido la cabeza. Vamos a repetirla: deja la cabeza quieta y
    mueve sólo los ojos.») and call `calibrate()` again. With `low-frame-rate` repeating rarely helps.
  - `true`: the SDK decides. It asks for the instructions before the first point and, if the calibration comes out
    with `head-moved` or `weak-vertical-signal`, asks for the repeat notice and shows the points again **once**. It
    needs `onNotice`, which gets `{ kind: 'instructions' }` or `{ kind: 'repeat', reasons, attempt }`; the app paints
    the text and removes it on `null`. Each notice lasts 5 s before the points. The report is the last attempt's,
    with `attempts` (1 or 2) and `repeatedFor` (the warnings that made it repeat).

```ts
const r = await gaze.calibrate({
  managedBySdk: true,
  onTarget: (t) => drawPoint(t),
  onNotice: (n) => showMessage(n === null ? null : n.kind === 'instructions' ? TEXT_INSTRUCTIONS : TEXT_REPEAT),
})
```
- **Fewer points, a shorter calibration.** `points` takes any list. In the quadrant test (19 sessions,
  offline): 25 points 88.8 %, 13 points 88.3 % (half the time, ~21 s), 9 points 86.9 %. The 13 are the 3x3 grid at
  10/50/90 plus (30, 30), (70, 30), (30, 70) and (70, 70). Not yet confirmed in a live capture.
- The gaze is recomputed **on every screen refresh** with the latest kodec face, as the original eyetracker does:
  its smoothing and timings are tuned for that. In the 8-quadrant test: 96-98 % hits this way,
  85 % recomputing once per face. With the tab hidden the browser does not refresh and only each face counts.
- **`client.calibrateGaze(opts)`: calibrating before the baseline.** A capture of its own on the live client
  (`CalibrateGazeOptions`: `gaze`, `source` and `onTarget`; `points`, `managedBySdk` and `onNotice` as in
  `calibrate()`; and `signal` and `onStarted`, as in `captureBaseline`): it opens the camera without the microphone,
  feeds the tracker while `gaze.calibrate()` runs, stops reading the camera and resolves with the `CalibrationReport` (also
  with `ok: false`). `source` is `{ type: 'webcam' }` or `{ type: 'stream', stream }`, whose tracks are never stopped;
  `{ type: 'video' }` is refused. Nothing reaches the Engine and no startup report is sent. The tracker then goes to
  `captureProtocol({ gaze })` already calibrated: its frames carry `gaze` from the first one, and when faces come back
  after more than 1 000 ms without one the smoothing starts again, so the end of the calibration does not weigh on the
  first step. With `keepPrepared` it borrows and hands back the face as a baseline does (§1.14). One at a time per client
  and per tracker (`CalibrationInProgressError`, `E_CALIBRATION_IN_PROGRESS`); malformed options, or a capture or a
  baseline of the client running, `CalibrationRequestError` (`E_CALIBRATION_REQUEST`). Live only: in
  `mode: 'record'` it throws `UnknownOptionError`, and `createRecordingClient` does not have it. The whole flow, its
  errors and how long it takes: [`INTEGRATION.md`](INTEGRATION.md) §3.3, «Calibrating the gaze before the baseline».
- **`gaze.calibratedWindow`**: the window (`{ width, height }`, `innerWidth` x `innerHeight`) when the calibration
  began, if it ended `ok: true` (even if the size changed in between); `null` otherwise, without a calibration, and
  from the moment a new one starts (`gaze.history.calibration` too). `recalibrate()` does not change it.
- **`gaze.window-changed`** (`onWarning`): with a calibrated tracker, the capture compares the window size
  (`innerWidth` x `innerHeight`) with the one it was calibrated in, once it has been still for 500 ms; more than 4 px
  apart on either side, one warning per episode, naming both sizes. The gaze is still sent. On a phone, the address bar
  appearing or hiding changes `innerHeight` by more than 4 px and triggers it. It is silent while the tracker is not
  calibrated and while it is in `calibrate()` or `recalibrate()`. Enter fullscreen before calibrating and keep it; the
  browser's zoom triggers it too. After the warning, a full `calibrate()`: whether `recalibrate()` is enough is not
  measured. It does not see a window moved to another monitor of the same size, pinch zoom, a scrolled iframe, or
  another camera or resolution.
- **Live only.** `gaze` in `mode: 'record'` or in `createRecordingClient` throws `UnknownOptionError`:
  a recording is processed later, without the screen it was calibrated on.
- ⚠️ **With the previous model (one laptop, one person):** an error of 7-9
  units with the head still and of 27-46 when moving. Regions are told apart well; the exact point is not.

## 4 · `TranscribeConfig` — the voice

**Thirteen fields.** All are passed as they are to the provider; with the kodec provider (`makeKodecStt`) they reach
`enableLocalTranscription()`.

The entry price, before looking at any option: **the microphone** and **~145 MB** of recogniser
on the device of the person in front of it.

| Option | Type | Default | What it does and what it costs |
|---|---|---|---|
| `language` | `string \| null` | **the page's language** | ⚠️ **Omitting it is not auto-detection**: kodec takes the `<html lang>` (or `navigator.language`). `null` is what asks for auto-detection, and with the 2-6 s utterances the VAD produces, Whisper predicts English and returns the text **translated**, well punctuated and wrong, without a single error. Which of the three happened is read in `SessionReport.transcriptionSetup.languageSource` |
| `model` | `string` | kodec's | Id or URL of the model. **Pair it with `dtype`** |
| `dtype` | `string` | kodec's | 🔴 An explicit `model` on a WASM executor **without `dtype`** is a **refusal**, not a fallback (`blocker: 'dtype-required'`). It is only seen in the field: a laptop with WebGPU is not on that path, so the configuration works on your machine and is refused on the phone. `q8`/`int8`/`uint8` do not start today; `fp32` works and quadruples the download |
| `allowWasmWorker` | `boolean` | **`false`** | **The most valuable option in this table.** It allows transcribing on devices **without usable WebGPU**, which otherwise can never have voice. It lifts **only** the WebGPU requirement: the memory ladder and the video-cost veto are still consulted. What you accept is the first attempt: on an iOS phone without WebGPU, loading the weights lost the tab 4 times out of 4. And the cost that no «without stalls» shows: on an upper-range Android phone the text arrived **21-25 s** after speaking, after **95.5 s** to have the model ready. With this option the Worker is the condition: when the gate opened only because of it and the Worker does not start, **there is no transcription** (it no longer falls back to the main thread, which froze the video): a `codec.error` with `wasm-needs-worker` arrives (with `workerFailedBecause` and `workerBlockedByCsp`), the `stt` warning carries `SessionReport.transcriptionLoad` with `reason: 'needs-worker'` in its message, and the capture goes on without voice |
| `device` | `'webgpu' \| 'wasm' \| null` | auto-detection | ⚠️ **It is almost never what you want.** `'wasm'` **skips the video-cost veto**: what an earlier session learnt on that device about transcription killing the capture no longer reaches anyone. It exists because WebGPU has documented failures on Safari/iOS. A hammer, not a switch |
| `minAvgLogprob` | `number \| null` | **-1.0, on** (kodec) | Discards transcriptions below the threshold. `null` **measures without filtering** — «off» here is a value, not an absence. What was discarded remains observable in `transcript-discarded` and in `SttDiagnostics.discardedLowConfidence`. ⚠️ Since kodec 4.1.3 a 15 s `max-length` cut that falls below it **is not thrown away outright**: it is retried split into two halves (only with the inference in the worker), and what is rescued comes out with `retried: true`; count it in `SttDiagnostics.retriedSplit` / `recoveredMs` (see `TRANSCRIPTION-AND-BUNDLERS.md` §9). Lowering the threshold is not the way: according to kodec, real clean speech scores down to −1.198 on its public corpus |
| `vad` | `Record<string, unknown>` | kodec's | Threshold, silence, minimum/maximum utterance length and `minVoicedRatio` (0.30 by default): the only defence against Whisper inventing sentences over noise that runs **before** paying for the inference. ⚠️ **Set it to 0 if the use case includes whispering**: whispering is not voiced and gets discarded |
| `sileroVad` | `false \| true \| 'measure' \| {…}` | **`false`** | Silero as a per-utterance gate. `'measure'` loads it and **records its verdict without discarding anything** — calibration mode. It costs **2.2 MB** of model and **~46 ms per second** of audio, and it reuses the onnxruntime session that is already loaded |
| `diarization` | `boolean \| {…}` | **`false`** | Speaker separation in kodec. This SDK does not expose the speaker in `SttUtterance` yet: turning it on today gives you no new field |
| `progress` | `boolean` | **`false`** | Emits `model-progress` to paint a bar. 🔴 **It is not about the number of events:** with a progress callback, transformers.js reads the body in chunks, and on an origin without `Content-Length` it reallocates and copies the whole buffer **on every chunk** — thousands of copies of a growing 145 MB buffer, precisely on the devices whose tab already dies of memory. It is also what makes `SessionReport.modelDownload` stop being `null` and, where kodec does not prefetch the speech load, the only thing that gives bytes and stalls to the startup's `speech` stage (§7.2, `timeouts.speech.stallMs`). ⚠️ **With the speech adopted from `prepare()`, `SessionReport.modelDownload` stays `null` even with `progress` `true`**: the adopted recogniser is already loaded and has no progress to count; the bytes of that download are in the `speech` stage of the startup report |
| `repetitionLoop` | `boolean \| {…}` | kodec's | The repetition-loop filter. **The SDK does not choose a threshold on purpose:** the two populations almost touch (36 repeated tokens in real speech against 40 in the shortest pathological case), and laughter, a «no no no» and a chant are exactly the moments an affective codec cares about. Measure first with `SttDiagnostics.discardedRepetitionLoop` |
| `transformers` | `unknown` | absent | An **already imported** transformers.js module. It takes the library off the network path entirely |
| `selfHost` | `{ modelHost?, transformersUrl?, wasmPaths? }` (`wasmPaths`: a string prefix ending in `/`, under which kodec asks for the device's onnxruntime pair, or an object `{ wasm?, mjs? }` passed to kodec as is; which pair to serve, and the `stt-runtime-missing` failure, in the transcription guide, §10) | kodec's CDNs | Where the recogniser's files come from. Without this, **every session reveals the end user's IP to a third-party CDN** — which is not a commitment anybody should discover in a privacy review. The three are needed together for a truly offline deployment or one with a strict CSP |

**Two kodec options this interface deliberately does NOT carry**: `proxy` (onnxruntime's worker
proxy, which in kodec's words «could not be made to work at all») and `transcriberUrl` (marked
`@deprecated … Ignored.` in kodec: the only thing it does is a `console.warn`). An inert public option is
worse than one that is missing.

---

## 5 · `ModelSelection` and `ChannelSelection` — the price in frames

They are two different things that get confused: **`models` decides what kodec computes**, and **`channels`
decides what of what is computed is attached to the frame that travels to the Engine**.

### 5.1 · `ModelSelection` — which models kodec loads

```ts
// …
const models = { hands: true, body: false }
```

Two fields, `hands` and `body`, both `false` by default. The face is always there and is not negotiable: it is
what produces the landmarks the Engine consumes.

**The price on an upper-range Android phone** (ranges from several sessions):

| What is loaded | fps |
|---|---|
| Face only | **8.2 – 21.2** |
| Face + hands | **2.2 – 9.5** |
| Face + hands + body | **0 – 7.0** |

⚠️ They are **ranges** on purpose: the spread within a single session (13 → 8.8 → 10.4 in a single
session) is greater than most differences someone would want to conclude. And there is a
second-order effect: **the pulse estimator stops estimating below 8 fps**, so turning on the
hands is the difference between the pulse working and not.

### 5.2 · `ChannelSelection` — and what the Engine does with them

```ts
// …
const channels = { pulse: true, audio: false, hands: false, body: false }
```

Four fields —`pulse`, `audio`, `hands`, `body`—, all four `false` by default. Off means
that **the key is not in the frame**, not that it is present and empty: the Engine's schema is
strict.

> 🔴 **The Engine accepts `rppg`, `audio`, `hands` and `body` with a 202 and discards them.** None
> reaches the interpretation service. The HCIs an analysis returns are **all facial and gaze**; there
> is not one derived from pulse, voice, hands or body.

What that means as a decision: **today these channels cost fps on the client and produce nothing
in the Engine.** The cost is not on the wire —they are ~0.92 % of the packet— but in that having something to
send forces loading the models of §5.1. The mechanism is kept because hands and
body are expected to end up being requested, and the SDK warns when you turn one on.

What they do still serve for, and that is why they exist: **painting them on the client**. `onSignals` hands you the
whole packet without any of this being on and without anything travelling.

---

## 6 · `KodecTuning` — kodec's knobs

Seven fields. **Nothing here changes a default value:** what is not set is not passed, and kodec applies its own.

| Option | Type | Default | What it does and what it costs |
|---|---|---|---|
| `delegate` | `'auto' \| 'GPU' \| 'CPU'` | kodec's | **The one with teeth.** On a laptop with an AMD integrated GPU, with the three models loaded: **26.9 fps on GPU against 11.1 on CPU** in VIDEO mode, and **21.6 against 7.2** in IMAGE mode. Setting `'CPU'` also **disables kodec's automatic fallback**, so initialisation fails instead of degrading silently — which is exactly what someone diagnosing a driver wants |
| `capture` | `'auto' \| 'mstp' \| 'rvfc'` | kodec's | The frame-capture path |
| `visionUrl` | `string` | kodec's CDN | Where MediaPipe Tasks Vision is |
| `wasmUrl` | `string` | kodec's CDN | Where the WASM binaries are |
| `faceModel` / `handModel` / `poseModel` | `string` | kodec's | The three models, self-hosted |

The four URLs exist for deployments that **cannot** —or must not— reach a third-party CDN.
With transcription on, the end user's device downloads ~145 MB, and a strict CSP
blocks it; that is where these options stop being a luxury.

---

## 7 · The rest of what the package exports

Values and types that are not configuration but are public surface, and that are rarely used until
they are badly needed.

| Symbol | What for |
|---|---|
| `KodecSttRefused` | The exception the transcription seam throws when kodec says no. It carries the structured reason in `.detail`. **A `catch` that does not know it only sees a generic `Error`**, and there the difference between «this device cannot» and «this device has already measured that it costs it the video» is lost |
| `STT_BLOCKERS` | The five possible reasons, **as a value** and not only as a type: it can be iterated, and an exhaustive `switch` can be checked against it |
| `sttBlockerOf(e)` | Extracts the reason from an error, or `undefined` if it does not carry one. It reads a reason from `STT_BLOCKERS` as is, or the `reason` of kodec's cut object (`TranscriptionCut`) when it says `when: 'at-the-gate'`, which is the refusal of kodec's own gate. Deliberately narrow: it never returns the object, nor a cut in the middle of a session (`'while-running'`), because that would turn the field into something nobody can branch on |
| `normalizeSource(src)` | Converts a `MediaStream`, a `<video>` or a `CaptureSource` into a `CaptureSource`. Useful if you build your own frame source and want to accept the three shapes without repeating the check. `{ type: 'frames' }` (replay) throws `E_UNKNOWN_OPTION` instead of falling back to the webcam |
| `StepDurationError` | The `E_STEP_DURATION` error of `stepDurations: 'enforce'` (§1.13). A `ProtocolUsageError`, like the other usage errors. Also in `@neurologyca/capture/record` |
| `StepTiming`, `StepDurationsMode` | The types of `session.stepTiming()` and of the `stepDurations` option (§1.13). Also in `@neurologyca/capture/record` |
| `createGazeTracker(opts?)`, `DEFAULT_CALIBRATION_POINTS`, `DEFAULT_RECALIBRATION_POINTS` | The eyetracker passed as `captureProtocol({ gaze })`, and its default grids: 25 points to calibrate and 5 to recalibrate (§3.2) |
| `CalibrateGazeOptions`, `CalibrationRequestError`, `CalibrationInProgressError` | The options of `client.calibrateGaze()` and what it throws before opening the camera: `E_CALIBRATION_REQUEST` (malformed options, or a capture or a baseline of the client running) and `E_CALIBRATION_IN_PROGRESS` (a calibration already running on that client or on that tracker). Both are `ProtocolUsageError` (§3.2; [`INTEGRATION.md`](INTEGRATION.md) §7.2) |
| `WatchQualityOptions`, `QualityValuesEvent`, `QualityWatch`, `QualityWatchRequestError`, `QualityWatchInProgressError` | The options of `client.watchQuality()`, its per-frame event, what it resolves with, and what it throws before opening the camera: `E_QUALITY_WATCH_REQUEST` (malformed options, or a capture or a baseline of the client running) and `E_QUALITY_WATCH_IN_PROGRESS` (a watch already running on that client; also thrown by `captureProtocol`, `captureBaseline` and `calibrateGaze` while it runs). Both are `ProtocolUsageError` (§1.17; [`INTEGRATION.md`](INTEGRATION.md) §7.2) |
| `consumeSse(stream, onEvent)` | A pure SSE reader: it consumes a `ReadableStream` and calls `onEvent(event, data)` for each frame, with the JSON already parsed. No `fetch` and no DOM. It has a 4 MB buffer cap, so that a stream that never closes a frame does not eat the tab's memory |
| `PlanStep.pid` | **Experimental** (it is only sent with `stepOrder: 'any'`, [`INTEGRATION.md` §3.7](INTEGRATION.md#37--experimental)). The step's public id in the Engine's script, in every plan (`plan.steps[].pid`); `null` when the Engine does not send it. With `stepOrder: 'any'` it travels as `stepPid` in the step's packets (§3); with `'strict'` nothing sends it |

### 7.1 · `@neurologyca/capture/helpers` — platform and data, with no DOM, styles or texts

What `<neuro-capture>` (retired) used to do and is now yours (screen kept on, warning on closing the tab, camera and
mic failures, portrait, `POSITION_RESERVED`), as five SDK functions so that each integrator does not copy it their own way.
They are in their own entry, `@neurologyca/capture/helpers`, **and also in `.` and in `window.NeuroCapture`** (the CDN).
None creates an element, injects a style or carries a sentence for the person: they return data and the text is yours.
The entry does not import kodec, nor the session, nor the transport, nor the plan, so it fits in a page that only records.

| Symbol | What for |
|---|---|
| `keepScreenOn()` | Requests `navigator.wakeLock` (`'screen'`) and requests it again when the tab becomes visible again (the browser releases it on hiding it). Returns `{ supported, release }`: without the API (or without `document`), `supported: false` and a `release()` that does nothing. **`supported: true` only says that the API exists, not that the lock is held**: if the browser rejects the request (a Permissions-Policy, battery saving, the hidden tab) the SDK keeps quiet about it and carries on, because keeping the screen on is a «best effort» that never stops a capture. `release()` releases it for good, including a lock that arrives after calling it. A screen turning off can silence the camera |
| `guardUnload(isUnsafe?)` | Installs a `beforeunload` that warns on closing the tab while `isUnsafe()` gives `true` (by default, always) and returns the function that removes it. The browser supplies the text; on a phone nothing may show. An installed `beforeunload` takes the page out of the back/forward cache in Firefox even if `isUnsafe()` says `false`: install it only during the unsafe stretch (a recording not yet uploaded) and remove it as soon as it ends. The SDK installs none on its own |
| `classifyMediaError(e, env?)` | Translates a failure of `getUserMedia`, of `MediaRecorder` or of the SDK into a `MediaProblem`, or `null` if it is not a media failure (a 409, the network). Each field of `env` you do not give (`isSecureContext`, `hasMediaDevices`) is read from the page (`isSecureContext`, `navigator.mediaDevices`), field by field: a partial `env` does not lose `'insecure-context'`. Table below |
| `MediaProblem` | `'denied' \| 'no-device' \| 'in-use' \| 'constraints' \| 'insecure-context' \| 'no-frames' \| 'recorder-unsupported' \| 'model-load'` |
| `waitForPortraitOrientation(opts?)` | The same portrait rule that record mode applies: on a phone or tablet it waits for the device to be in portrait; on a desktop it resolves at once, and without `window` (server rendering, a worker) too, with `handheld` the one you gave or `null`. Returns `{ handheld, waited }`; `opts.handheld` replaces the detection (like `recording.handheld`) and `opts.signal` aborts it (the promise rejects). What to show while it waits is yours |
| `startOrAsk(start, ask)` | Calls `start(false)`; if the Engine answers 409 `POSITION_RESERVED`, it calls your `ask(holder)` (`holder` is the `PositionHolder` of the 409, or `null`) and only if it returns `true` repeats with `start(true)` — pass it as `discardPending`. With `false`, it resolves `null`. Any other error passes through untouched. With `holder.receivingPackets: true` it does not ask and throws the `POSITION_RESERVED` again: that recording is already being sent and the Engine does not let it be discarded. The SDK never discards on its own |
| `PositionHolder` | The type of `ask`'s argument; also exported from `/helpers` |
| `describeDevice(nav?)` | What the browser says about the device, before any capture: `{ handheld, os, browser }` (`CaptureDevice`), inferred from the user agent, the touch points and, in Chromium, `userAgentData.mobile` (for `handheld` only), never measured; a field that cannot be told is `null`, and all three are without `navigator`. `nav` (`NavigatorLike`: `userAgent`, `maxTouchPoints?`, `userAgentData?`) replaces the page's. The same classification as `SessionReport.device`, without `input` and `track`, which only a capture knows; its limits, in [`INTEGRATION.md` §3.6](INTEGRATION.md#36--preparation-screen-and-slow-startup), «The device of the capture». It never throws. Also in `@neurologyca/capture/record`, where it does not know `recording.handheld` |
| `CaptureDevice`, `CaptureTrackInfo`, `SessionDevice`, `NavigatorLike` | The types of `describeDevice` and of `SessionReport.device` (`SessionDevice`: `CaptureDevice` plus `input` and `track`); also exported from `/record` and `/replay` |

**`classifyMediaError`: the table.** ⚠️ It comes from the public documentation of each `DOMException` name, not
from trying it browser by browser. With transcription, camera and microphone are a single permission.

| Error | Code |
|---|---|
| `NotAllowedError`, `SecurityError` | `'denied'` |
| `NotFoundError` | `'no-device'` |
| `NotReadableError`, `AbortError` | `'in-use'` |
| `OverconstrainedError` | `'constraints'` |
| Any of the above on an insecure page (`isSecureContext: false`) or without `mediaDevices`; and, without `mediaDevices`, **any** `TypeError` (its message changes from one browser to another, so the one from `navigator.mediaDevices.getUserMedia` is not told apart from another) | `'insecure-context'` |
| `CaptureStartError` (`E_CAPTURE`) with `stage: 'face-model'` (the face model did not load) | `'model-load'` |
| `CaptureStartError` (`E_CAPTURE`) in any other stage (the source gave no frames, or kodec refused to start with it) | `'no-frames'` |
| `CaptureAbortedError` (`E_CAPTURE_ABORTED`: you cancelled the start) | `null` |
| `PrepareError` (`E_PREPARE`: the preparation failed, was cancelled or a capture was starting) | `null` |
| `RecorderUnsupportedError` (`E_RECORDER_UNSUPPORTED`) | `'recorder-unsupported'` |
| Anything else | `null` |

The SDK's two classes are also recognised by their `code`, not only with `instanceof`: in CommonJS each entry carries its
own copy of the classes.

### 7.2 · The startup: `startup`, `onStartupStage`, `signal` and its report

Every `captureProtocol()` —live and in record mode— and every `captureBaseline()`, `client.calibrateGaze()` and `client.watchQuality()` have a **startup**: what happens from the moment the call is accepted until it resolves or rejects. A misplaced option is refused before the startup, with no stages and no report. A refusal from the Engine reads (`E_SESSION_DIRTY`, the cadence, a busy position, a `captureId` in use) does not count as a startup either: `engine-setup` ends `failed` with `reason: 'refused'` and there is no report. Two client options govern it, `startup` (`StartupOptions`) and `onStartupStage`, on `createProtocolClient` and on `createRecordingClient` (they cannot be passed to `captureProtocol()`), plus one of each capture, `signal` (§3). An unknown key, nested ones included, throws `E_UNKNOWN_OPTION` when the client is built. How they are used together, with an example that runs: [`INTEGRATION.md` §3.6](INTEGRATION.md#36--preparation-screen-and-slow-startup).

#### `startup`

| Key | Type | Default | What it does |
|---|---|---|---|
| `timeouts.vision.totalMs` | `number \| null` | **120 000** | How long kodec's visual load may take (the face, and hands and body if `models` asks for them), counted **from the moment the camera is granted**: a slow permission prompt does not use it up. kodec enforces it: the SDK hands it what is left of the cap right before the load starts. When it runs out, the call rejects with `CaptureStartError` (`stage: 'face-model'`, `reason: 'timeout'`), the camera is switched off, the pair's slot is free and `onReport` arrives with its `startup`. It is ~15–25 MB: it cuts below ~1–1.7 Mbps |
| `timeouts.vision.stallMs` | `number \| null` | 20 000 | How long the face model load (`face-asset`) may go without a new byte before kodec marks it `stalled`: `face-model` turns `stalled` and the `startup.stalled` warning goes out with `stage: 'face-model'`. **It warns, it does not cut**, once per stall. With `null`, the status still changes after kodec's fixed 20 s (and the event carries its `userMessage`), but no warning goes out. If the source does not hand the threshold to kodec, kodec uses its 20 s and the warning quotes that figure. It covers only the `.task` files: MediaPipe's module and WASM count no bytes and never stall, so a stalled WASM download gives no warning and ends at `vision.totalMs` |
| `timeouts.speech.totalMs` | `number \| null` | **600 000** | How long the **whole** speech startup may take: the video wait, the pre-check and the model load, also with your own `makeStt` provider. When it runs out, an `stt` warning with `reason: 'timeout'`, the `speech` stage ends `failed` and the capture **goes on without speech**. One clock: with the kodec provider, the SDK bounds the wait and the check and hands kodec what is left for the load. How the load ended is in `SessionReport.transcriptionLoad` (`{ outcome, stage, reason, ms }`): a `reason: 'timeout'` there always comes with this warning, but not the other way round, because `null` means "the load was never attempted", not "all went well" (also when the cap runs out in the wait or the check, before the load, and after an abort during the speech start). It is ≈ 170 MB (145 MB of weights, the runtime and the library): it cuts below ~2.3 Mbps |
| `timeouts.speech.stallMs` | `number \| null` | 20 000 | With no new speech byte (`stt-weights` or `stt-runtime`) for this long, kodec marks the sub-stage `stalled`, `speech` turns `stalled` and the `startup.stalled` warning goes out: **it warns, it does not cut**, once per stall. kodec counts the speech bytes by default only when it prefetches them: not on Safari or iOS, and only with the speech model kodec picks for the device, transformers.js 4.2.0 by URL in the worker and onnxruntime as a `{ wasm, mjs }` pair (WebGPU with JSPI; `selfHost.wasmPaths` as an object with both keys; or as a string, except on WebGPU without JSPI). WebGPU without JSPI, WASM without `wasmPaths`, an injected `transformers` module or an explicit `model` mean no speech bytes or stall by default; there only `transcribe.progress: true` gives them, and then this cap applies to `stt-weights`. With `null`, the status still changes after kodec's fixed 20 s (and the event carries its `userMessage`), but no warning goes out. `stt-library` and `stt-session`, which count no bytes, never stall, and your own provider that does not use kodec gets no stall warning. With your own `makeStt` (also `makeKodecStt()` without `limits`) this threshold does not reach kodec: kodec uses its 20 s and the warning quotes that figure |
| `timeouts.gateMs` | `number \| null` | 5 000 | How long the speech pre-check (`canTranscribe`) and the device diagnosis are waited for. Whatever does not answer in time stays not known (`unknown`) and speech follows kodec's path. **It bounds the diagnosis, never the capture**, but the call waits, before resolving, for what remains of it: raising it can lengthen the startup. With `null`, the pre-check is waited for however long it takes and the call resolves without waiting for the diagnosis (the report may be left with `device` `running`). In a preparation it is an outer limit that cuts nothing, and `null` waits for the speech gate however long it takes, and for the diagnosis only in a preparation that asks for no model (below, «What `client.prepare()` does with each part») |
| `locale` | `'es' \| 'en'` | see below | The language of the messages |
| `messages` | `Partial<Record<StartupMessageKey, string>>` | absent | Replaces messages, key by key. A key that does not exist throws `E_UNKNOWN_OPTION` |
| `report.url` | `string` | — | Where the startup report is sent: an http(s) URL, absolute or relative. **Without `report` nothing leaves the page** |
| `report.on` | `'all' \| 'failures'` | `'all'` | With `'failures'` only the startups that did not go well are sent (the `outcome` table, below) |
| `report.context` | `Record<string, string>` | absent | Up to 8 keys with values of up to 128 characters, carried as they are in the report so you can match it to your user. The SDK puts nothing there |
| `includeUserAgent` | `boolean` | `true` | With `false`, `userAgent` and `uaVersionToken` are `null` in what is sent **and** in `SessionReport.startup`. It sits outside `report` because it also governs the session report when there is no `report.url` |

Each `*Ms` is `null` or a finite number above 0 (a 0 throws `E_UNKNOWN_OPTION`); `null` removes that cap and leaving the key out keeps the default. The defaults are chosen to cut only what would otherwise look like it never ends; lower them if your screen prefers short waits. `getUserMedia`, the orientation wait and `getToken` have no cap: they depend on the person or on you, and `signal` cancels them. On `createRecordingClient`, `startup.timeouts.vision` and `startup.timeouts.speech` do nothing (a recording loads no model) and warn `recording.option-ignored`; `startup.timeouts.gateMs` is read.

**The language.** Without `locale`, the messages come in the language of `transcribe.language` (already merged with the tenant's) if it starts with `es` or `en`; otherwise in that of `navigator.language` by the same rule; failing that, in English. In record mode what counts is the tenant's `transcribe.language`, not a client `transcribe`, which a recording does not read.

#### `onStartupStage` and `StartupStageEvent`

It is called on every change of a stage, with a `StartupStageEvent`. What is not known is `null` (or `'unknown'`), never `0`, except `ms`, which is 0 for one of the seven stages that never started (on a sub-stage it is kodec's figure, or `null` when kodec does not know it). If your callback throws, the SDK ignores it and goes on.

| Field | What it is |
|---|---|
| `startupId` | Random per startup; the same one its report carries |
| `kind` | Which startup the event belongs to: `'capture'`, `'baseline'`, `'prepare'` (a preparation), `'calibration'` (`client.calibrateGaze()`) or `'quality-watch'` (`client.watchQuality()`, which, like a calibration, freezes and sends no report). With a preparation running, events of two `startupId` can arrive interleaved |
| `stage` / `parent` | The stage (table below) or a sub-stage of kodec's load (`STARTUP_SUB_STAGES`: `vision-runtime`, `face-asset` and `vision-create` under `face-model`; `stt-library`, `stt-weights`, `stt-runtime`, `stt-session` and `vad` under `speech`). `parent` is a sub-stage's stage and `null` on the seven stages. A sub-stage carries `pending` (`'provisional-video-veto'` or `'another-load'`) while it waits, its `ms` may be `null` and it has no phrase (`messageKey` `null`). A sub-stage says kodec's latest word (it can go from `failed` back to `running` when kodec retries); when its stage ends, the ones still open are closed with their stage's status and reason, and whatever kodec says afterwards no longer counts |
| `status` / `reason` / `blocker` | Its status; `reason` only with `failed`, `blocker` only with `skipped` |
| `ms` | How long the stage has run or ran (0 if it never started); on `face-model`, from the moment the camera is granted. On a sub-stage, kodec's, or `null` when kodec does not know it |
| `bytes` / `total` / `bytesPerSec` | On the sub-stages that download (`face-asset`, `stt-weights`, `stt-runtime`), their own; on `face-model` and `speech`, the sum of theirs. `null` when kodec does not give them (for speech, see `timeouts.speech.stallMs`). `total` is `null` while one of them has not said its size. `bytesPerSec` is computed by the SDK over the last 2 s, and is `null` with fewer than two samples |
| `source` | `'cache' \| 'network' \| 'unknown'`. On a sub-stage, what kodec says; on `face-model` and `speech`, `'network'` if any of its sub-stages came from the network and `'cache'` if all of them came from the cache. With kodec's default host, `face-asset` cannot know it (the host sends no `Timing-Allow-Origin`) and stays `'unknown'` |
| `messageKey` / `userMessage` | The message key and its text, in the startup's language. `null` on a stage that fails `unsupported`: the source could not be used, and explaining that is yours |

#### The stages

`STARTUP_STAGES` lists them in order. A recording only goes through `engine-setup`, `device`, `camera` and `engine-session`. A calibration goes through `engine-setup`, `device`, `camera`, `face-model`, `first-frame` and `speech` (always `skipped`, with `'not-requested'`), never `engine-session`: no `startup.ready` arrives, and its startup is over at the first `onTarget` or `onNotice`.

| Stage | Starts | Ends `done` | Ends `failed` or `skipped` |
|---|---|---|---|
| `engine-setup` | When the call is accepted | Before the camera opens | An Engine read fails (`error`) or refuses the capture (`refused`, no report); an abort (`aborted`) |
| `device` | At the same time, in parallel: it never delays the camera | With the diagnosis, when `gateMs` runs out, or when the startup fails, is aborted or is refused (what did not answer is `unknown`) | It never fails: its results are `pass`, `warn`, `fail` or `unknown` |
| `camera` | `getUserMedia` | Track granted | A camera error (`error`) or an abort; with a `stream` or `video` source, `skipped` with `blocker: 'not-requested'` |
| `face-model` | Camera granted | Visual model ready | `vision.totalMs` (`timeout`), a load error (`error`), kodec refusing to start with the source before loading anything (`unsupported`) or an abort |
| `first-frame` | After `face-model` | First frame | 15 s with no frame (`timeout`), a `<video>` that does not start (`unsupported`) or an abort |
| `speech` | When the speech startup begins | Speech ready | `speech.totalMs` (`timeout`), an error (`error`) or an abort; `skipped` with kodec's `blocker` if the gate says no, or with `'not-requested'` without transcription (always in `captureBaseline` and in a calibration). In a preparation, also `'not-prepared'` (speech was not fetched ahead on this device or level; the capture downloads it when it starts) and `'gate-timeout'` (the speech gate did not answer within `gateMs`, counted from the call); neither carries a message |
| `engine-session` | After `speech` | The call resolves | `/context` or `/query` fail (`error`) or an abort. In `captureBaseline` it covers the whole capture, up to the Engine's answer; in record mode, also opening a `stream` or `video` source |

**Statuses** (`StartupStageStatus`): `pending`, `running`, `stalled` (not final: a sub-stage goes back to `running` with the next byte, and its stage when none is stalled any more), `done`, `failed` and `skipped`. **Reasons for `failed`** (`StartupFailReason`): `timeout`, `network`, `aborted`, `refused`, `unsupported`, `integrity` and `error`; a sub-stage carries kodec's (`timeout`, `aborted`, `network`, `integrity` or `error`), also when `CaptureStartError.reason` says `'error'`. A stall ends nothing, so it is not a reason. A sub-stage already complete (`bytes` equal to `total`) that kodec marks `stalled` while another one is still downloading stays so in its record, but it neither stalls its stage nor warns.

#### The codes

| Code | When | Through |
|---|---|---|
| Warning `startup.stalled` | `face-model` or `speech` turns `stalled` because kodec marked one of its sub-stages stalled (no new byte for `vision.stallMs` or `speech.stallMs`; see those rows). One per episode of the stage, even when more than one sub-stage stalls; if the bytes come back, the stage goes back to `running` with no warning. With `stallMs: null`, none | `onWarning` (with `stage`, `subStage` —the sub-stage that opened the stall—, `messageKey` and `userMessage`) and `onStartupStage` (`stalled`) |
| Warning `stt` with `reason: 'timeout'` | `speech.totalMs` ran out. The capture goes on without speech | `onWarning` (with `stage: 'speech'`, `messageKey: 'speech.timeout'` and `userMessage`) |
| Warning `stt` with `subStage: 'stt-runtime'` and `reason: 'network'` | With a string `selfHost.wasmPaths`, the host does not serve a file of the onnxruntime pair kodec asks for under that prefix (it answered 404 or 410). In `cut`, kodec's data: `{ code: 'stt-runtime-missing', url, status, variant, wasmPaths }`. The `speech` stage ends `failed` with `'network'` and the capture goes on without speech. `SessionReport.transcriptionLoad` records this load as `failed` with `stage: 'stt-runtime'` and `reason: 'network'`, like the stage. Serve that pair under the prefix, or pass `wasmPaths` as an object (the transcription guide, §10) | `onWarning` (with `stage: 'speech'`, no `messageKey`) |
| Warning `stt` with `subStage: 'stt-weights'` and `reason: 'integrity'` | A speech model file that kodec downloaded ahead failed its integrity check (a corrupted download or a network that alters it); kodec loads it by no other route. The `speech` stage ends `failed` with `'integrity'` and the capture goes on without speech. `SessionReport.transcriptionLoad` records this load as `failed` with `stage: 'stt-weights'` and `reason: 'integrity'`. Reloading downloads it again (the transcription guide, §10) | `onWarning` (with `stage: 'speech'`, no `messageKey`) |
| Warning `stt` with `blocker` | kodec's gate said no ([`INTEGRATION.md` §7.5](INTEGRATION.md#75--when-the-device-is-left-without-transcription)) | `onWarning` (with `messageKey: 'speech.unavailable'` and `userMessage`) |
| `CaptureStartError` (`E_CAPTURE`) | It always carries `stage` and `reason`: `'camera'` with `'timeout'` (reserved: no public source produces it today, because waiting for the camera permission has no cap); `'face-model'` with `'timeout'`, `'error'` or `'integrity'` (the face model failed kodec's integrity check, a digest comparison: a corrupted download or a network that alters it; the capture is not retried without the check, `subStage` is `'face-asset'` and the message is `face-model.integrity`); `'first-frame'` with `'timeout'`, or with `'error'` when the face analysis stopped working as it started and could not be loaded again: the prepared models (`prepare.face-lost`) or the ones the capture loaded that lost their GPU context (`face.context-lost`) (`first-frame.face-reload-failed`); in a quality watch (`client.watchQuality()`), `'first-frame'` with `'timeout'` carries `first-frame.no-frames`, whatever the source; `'source'` with `'paused'` or `'metadata'` (a `<video>` paused or without metadata) or with `'error'` (kodec refused to start before loading anything: a source without a video track, or a browser without the capture route; the original error is in `cause`). It also carries `subStage`: with `'face-model'`/`'integrity'` it is `'face-asset'`; with `'face-model'`/`'timeout'`, where kodec's load was when it ran out (`'vision-runtime'`, `'face-asset'` or `'vision-create'`; after `'vision-runtime'`, a retry in the same page waits again for the hung module import and only reloading the page helps); `null` when the cap ran out before kodec was called, or when the timeout did not come from kodec, and in any other case | Rejection of `captureProtocol` / `captureBaseline` |
| `CaptureAbortedError` (`E_CAPTURE_ABORTED`) | You aborted with `signal`; `stage` says which stage it was in | Rejection of `captureProtocol` / `captureBaseline` |
| `PrepareError` (`E_PREPARE`) | `reason` (`PrepareErrorReason`): `'failed'` or `'aborted'` (the preparation ended that way; `result` is its `PrepareResult`) or `'capture-in-progress'` (a capture or a baseline of this client is in progress, until the session ends; `result: null`). It carries the result's `messageKey` and `userMessage` (`null` with `'capture-in-progress'`) | Rejection of `prepare()` |
| Warning `prepare.released` | The prepared models that were loaded or loading were released, with `reason`: `'release'` (`release()`), `'pagehide'` (the page went away), `'replaced'` (another `prepare()` replaced them) or `'abort'` (you aborted the preparation with `signal`); with `keepPrepared`, also `'unusable'` (with `part`): kodec left a part of what was kept unusable —its engine died, its engine kept failing, it did not settle in time, stopped producing frames, lost its GPU context or failed to load again— and that part is released (with nothing left alive, everything is, with one warning: its `part` is the first dead part, the face before the speech, and its message names every dead part with its reason). With nothing loaded or loading, none | `onWarning` (with `reason`; with `'unusable'`, also `part`) |
| Warning `prepare.face-lost` | The prepared face models rejected their first frames, or lost their GPU context (the message says which), and kodec loads them again, once. With or without `keepPrepared`. It is not a `codec.error` and does not count in `codecErrors`. Nor is the `capture-stalled` with `cause: 'main-thread-blocked'` whose gap falls within that reload, which runs from the loss to the first frame after the face is ready (kodec reloads on the main thread, and the first inference of the reloaded model blocks it for a few seconds; with a one-second margin at each end, the period kodec measures it at, and, when no frame comes, up to 10 s after the face is ready; if the face never gets ready, the window stays open until the capture ends, at most the cap the SDK bounds the reload with, `startup.timeouts.vision.totalMs`, 120 000 ms when it is `null`): it is the reload itself. One that starts before the loss or ends after it (a long inference merged with the reload), and any other `capture-stalled`, are still a `codec.error` and count. The `prepared` block says the reload with `face: 'adopted'` and `faceReloaded: true`, and the wait for the first frame starts over once with `startup.timeouts.vision.totalMs` (without that cap, with the first frame's). If that reload fails before the first frame, the startup fails at once (`CaptureStartError` with `'first-frame'`/`'error'` and the key `first-frame.face-reload-failed`) | `onWarning` (with `part: 'face'` and `fields: null`) |
| Warning `face.context-lost` | The face analysis the capture loaded itself (not a prepared one) lost its GPU context (a driver reset, resuming from sleep, a GPU process crash) and kodec loads it again, once; there are no frames meanwhile. It is a recovered event: it is not a `codec.error` and does not count in `codecErrors`. Nor is the `capture-stalled` with `cause: 'main-thread-blocked'` whose gap falls within that reload, which runs from the loss to the first frame after the face is ready (kodec reloads on the main thread, and the first inference of the reloaded model blocks it for a few seconds; with a one-second margin at each end, the period kodec measures it at, and, when no frame comes, up to 10 s after the face is ready; if the face never gets ready, the window stays open until the capture ends, at most the cap the SDK bounds the reload with, `startup.timeouts.vision.totalMs`, 120 000 ms when it is `null`): it is the reload itself. One that starts before the loss or ends after it (a long inference merged with the reload), and any other `capture-stalled`, are still a `codec.error` and count. Before the first frame, the wait for the first frame starts over once with `startup.timeouts.vision.totalMs`, and if that reload fails the startup fails at once with the key `first-frame.face-reload-failed`. After the first frame, the SDK bounds the reload with `startup.timeouts.vision.totalMs` (120 000 ms when it is `null`): if it does not come back in time, the capture fails as when kodec cannot reload the face (`codec.error` with `capture-failed`, counted in `codecErrors`, and kodec stopped). A second loss in the same capture is that same failure. On Safari 16.x kodec cannot watch the context: there the loss is still silent | `onWarning` (with `part: 'face'` and `fields: null`) |
| Warning `prepare.stale` | The capture could not use a part of what was prepared (`part`: `'face'` or `'speech'`) and loads what it needs itself. `reason` `'stale'`: it was prepared with other load options, named in `fields`, and what was prepared is released. `reason` `'already-adopted'` (`fields: null`): an earlier capture had already taken it. It is not a `codec.error` and does not count in `codecErrors`; the startup report's `prepared` block says it as `'stale'` or `'unused'` | `onWarning` (with `part`, `fields` and `reason`) |

Both errors carry `messageKey` and `userMessage` (`null` with `stage: 'source'`, which has no message; the stage it lands in fails `unsupported`, with no message either). `classifyMediaError` gives `'model-load'` for `stage: 'face-model'` and `null` for `CaptureAbortedError` (§7.1).

#### The messages: `STARTUP_MESSAGE_KEYS` and `STARTUP_MESSAGES`

`STARTUP_MESSAGE_KEYS` lists the twenty-two keys and `STARTUP_MESSAGES` holds the text of each one in Spanish and English (`STARTUP_MESSAGES.es` and `STARTUP_MESSAGES.en`), short and without jargon, ready to show. You replace them key by key with `startup.messages`. The `face-model.*` ones speak of face analysis, not of the camera, because the model loads the same with any source and in a preparation; the only one that changes with the source is the first-frame one.

| Key | When it comes out |
|---|---|
| `startup.preparing` | At any moment without a message of its own (the reads, the diagnosis, the camera) |
| `face-model.running` | While the visual part loads |
| `face-model.cached` | The visual part was already on the device: kodec says `face-asset` came from the cache (with kodec's default host it cannot know it, so it does not appear) |
| `speech.running` | While speech recognition downloads; with the MB when kodec gives them |
| `speech.stalled` | The speech download is not moving (`startup.stalled`) |
| `face-model.stalled` | The visual load is not moving (`startup.stalled` with `stage: 'face-model'`); suggests waiting or reloading |
| `speech.timeout` | Speech did not arrive in time; it goes on without it |
| `speech.unavailable` | This device cannot transcribe speech; the capture goes on without it |
| `face-model.timeout` | Face analysis could not be set up in time; it suggests reloading the page |
| `face-model.error` | The visual load failed; it suggests reloading or trying another network |
| `face-model.integrity` | The face model failed its integrity check (a corrupted download or a network that alters it); it suggests reloading to download it again, or trying another network |
| `first-frame.timeout` | With the webcam, the person cannot be seen |
| `first-frame.timeout-media` | With your `stream` or `<video>` (and in the replay, which plays recorded frames), no face can be seen in the video (it asks nobody to face the camera). If your `stream` is a live camera, replace it in `startup.messages` |
| `first-frame.face-reload-failed` | The face analysis stopped working as it started and could not be set up again (after `prepare.face-lost` or `face.context-lost`); suggests reloading the page |
| `first-frame.no-frames` | In a quality watch (`client.watchQuality()`), the camera delivers no picture at all, whatever the source; it asks to check that the camera is not covered or in use by another app |
| `camera.timeout` | The camera did not respond in time; suggests reloading the page (reserved, like `stage: 'camera'` in `CaptureStartError`) |
| `capture.aborted` | It was cancelled |
| `startup.ready` | Ready: `engine-session` ended |
| `prepare.speech-timeout` | In a preparation, speech did not finish downloading in time; you can start anyway |
| `prepare.speech-error` | In a preparation, speech could not be downloaded; you can start anyway |
| `prepare.aborted` | The preparation was cancelled |
| `prepare.record-unsupported` | In a recording's preparation, a check without which nothing can be recorded failed; try another browser or device |

Two marks in the text, also in yours: `{loadedMb}` and `{totalMb}` are replaced by whole megabytes, and a span between `[` and `]` disappears whole if any of its values is missing (so `speech.running` only states the MB when they are known).

#### The diagnosis: `DeviceCheckId`

The `device` stage looks at the device **by capability, never by the user agent**, in parallel with the rest and bounded by `gateMs`. Each check is a `DeviceCheck`, `{ id, status, measured, reason }`, with `status` `'pass'`, `'warn'`, `'fail'` or `'unknown'` (what did not answer in time carries `reason: 'no-answer'`; what threw, `'error'`).

| `DeviceCheckId` | What it looks at | Where |
|---|---|---|
| `secure-context` | `isSecureContext` | Always |
| `get-user-media` | That `navigator.mediaDevices.getUserMedia` exists | Always |
| `capture-route` | kodec's capture route | Live and in `captureBaseline` |
| `webgpu-adapter` | Whether kodec gets a WebGPU adapter (by adapter: announcing `navigator.gpu` is not enough); `fail` with `no-webgpu` | Live, with transcription |
| `jspi` | JSPI; `warn` with `untested-path` only if kodec would take that path for speech, and `warn` with `held-back` if kodec holds it back (`jspiHeldBack`) | Live and in `captureBaseline` |
| `wasm-simd` | WebAssembly with SIMD | Always |
| `audio-worklet` | `AudioWorkletNode` | Live and in `captureBaseline` |
| `storage-persisted` | `navigator.storage.persisted()` | Always |
| `media-recorder-mp4` | That `MediaRecorder` records MP4 with H.264 | In record mode |
| `indexeddb` | That an IndexedDB database can be opened, where the recording lives: it opens a probe database of its own, closes it and deletes it, never the recordings' one; `fail` with `unavailable` (no IndexedDB) or `error` | In a recording's preparation |
| `storage-quota` | The free space (`navigator.storage.estimate()`, in rounded MB); `warn` with `low` below 150 MB, about five minutes of recording; `unknown` with `unavailable` when the browser does not give it, or with `error` when the answer lacks both numbers (or fails) | In a recording's preparation |

The report sums it up in `capture`: `'unsupported'` if a check the capture depends on fails (`secure-context`, `get-user-media`, `capture-route` or `media-recorder-mp4`); `null` if one of those was left `unknown` and none failed; `'degraded'` if one of the capture's (those, `wasm-simd` and, in record mode, `storage-persisted` and `storage-quota`) gives `warn` or `fail`; and `'ok'` otherwise. In a recording's preparation, `indexeddb` is one of the deciding checks too: if it fails, `'unsupported'`. Speech's checks never degrade the capture, and there is no `fail` by browser version.

#### The report: `SessionReport.startup`

A calibration (`client.calibrateGaze()`) and a quality watch (`client.watchQuality()`) freeze no report: nothing goes to `report.url`, they have no `SessionReport`, and `StartupReport.kind` never says `'calibration'` nor `'quality-watch'`. Every other startup produces a `StartupReport`: plain JSON, the same one that is sent to `report.url` and the one that arrives in `SessionReport.startup` (live and in `captureBaseline`). It is frozen when the call resolves or rejects and does not change after: a `stop()` hours later does not touch it. `SessionReport.startup` is `null` only in a replay (`replayRecording`). A recording emits no `SessionReport`: its report only reaches you through `report.url`.

| Field | What it is |
|---|---|
| `schema` / `seq` | `1`, or `2` when the report carries a field or a value schema 1 does not admit: the `prepared` block in a `captureBaseline`, `prepared.origin`, `prepared.prepareId: null`, `prepared.faceReloaded` or `kept`. Without `keepPrepared` every report is `1`, except that of a prepared face kodec loaded again (`faceReloaded`). `seq` goes up with each sending of the same startup (the partials, then the final one) |
| `startupId` / `kind` / `mode` | The startup's id; `'capture'`, `'baseline'` or `'prepare'` (a preparation); and `'live'` (live, in `captureBaseline` and in a live preparation) or `'record'` (a recording and its preparation) |
| `level` / `cutBy` / `prepared` | `level`: a preparation's level (`PrepareLevel`, `'memory'` or `'cache'`; `null` in a recording's, and always in a capture or a `captureBaseline`). `cutBy`: `'capture'` when a capture or a baseline of this client cut it (the one that waited for what was prepared, or one that started while a preparation with no models still waited for its diagnosis); otherwise `null`. `prepared`: in a capture, the preparation it received (`PreparedBlock`: `prepareId`, the preparation's `startupId`, to join the two reports; `level`; and `face` and `speech`, each a `PreparedPartUse`: `'adopted'`, `'stale'`, `'unused'` or `'not-prepared'`; and `faceReloaded: true` when kodec had to load the face again, after `prepare.face-lost`, otherwise absent); `null` without a preparation, and always in a preparation. In a `captureBaseline`, only with `keepPrepared` (§1.14). With `keepPrepared`, when what was lent came from an earlier capture or baseline, it also carries `origin` (`{ face, speech }`, each a `PreparedOrigin` or `null`), used or not: `'prepare'` when `prepare()` loaded the part, also when it was kept through a stop; `'previous-session'` when an earlier session loaded or used it and handed it back; `null` when it was not among what was kept. Then `'not-prepared'` means the part was not among what was kept, and `prepareId` is that of the `prepare()` some part comes from, or `null` when none does. A preparation lent for the first time carries no `origin` |
| `sdkVersion` / `kodecVersion` | The SDK version and the version of the kodec that ran (its `VERSION`); `kodecVersion` is `null` in record mode, which loads no kodec |
| `at` / `totalMs` | When it started (ISO) and how long it took |
| `outcome` / `partialReason` | How it ended (table below) |
| `capture` / `transcription` | The diagnosis's verdict; `transcription`: `'ready'`, `'pending'`, `'unavailable'`, `'failed'` or `'not-requested'`, and in a preparation also `'cached'` and `'not-prepared'` |
| `estimatedSpeechMs` | How long the speech download is estimated to take (in a preparation, and in a capture from its own download of the face model): the speech model's MB of weights at the rate seen while that download ran. Weights only, and indicative: it tends to come out high. `null` (never `0`) when it cannot be estimated: no face model bytes were counted, that download took under 1 s, the model's weight is not known (an explicit model, or the device check had not answered when the report was frozen) or the weights are already cached. Always `null` in a capture that did not request speech and in a baseline; a preparation gives it even when it does not prepare speech, so you can decide whether to ask for speech afterwards. It is computed when the report is frozen |
| `stages` | One `StartupStageRecord` per stage and, after `face-model` and `speech`, one for each sub-stage kodec announced (in the order of `STARTUP_SUB_STAGES`, with `parent` and `pending`): `ms` is `null` if it never started; a stage still running when the report was frozen (for example `device` with `gateMs: null`) stays `running` with its real `ms` and `source: 'unknown'` |
| `device` | The checks (`DeviceCheck`) |
| `learned` / `transcriptionGate` | What kodec knows about this device and what its speech pre-check said (`transcriptionGate` carries `effectiveExecutor`, `expectedArtifact` —`'webgpu' \| 'plain' \| 'explicit'`— and `vetoProvisional`, `null` when kodec does not say. In the final report of a preparation that asks for speech, `vetoProvisional` is `true` only when speech was downloaded or loaded under a provisional veto that may still lift; when that veto hides a refusal that would remain (`blocker: 'video-cost-veto'`, `transcription: 'unavailable'`) it is `false`, while a capture's report on that device says `true`. `learned.veto` says `'provisional'` in both); `null` in record mode (and `transcriptionGate` also without speech) |
| `kept` | `true` on a preparation that `keepPrepared` served from what the client already kept, without loading anything; otherwise absent, and always outside a preparation |
| `userAgent` / `uaVersionToken` / `context` | See `includeUserAgent` and `report.context` |

| `outcome` | When |
|---|---|
| `ready` | It resolved and the speech asked for is ready (or none was asked for); in a preparation, also when the capture that took it left one part unfinished (your abort of that capture, or the capture went on without it, as when it continues without voice) and the rest is ready (`cutBy: 'capture'`) |
| `partial` | It resolved without the speech asked for; `partialReason`: `'speech-timeout'`, `'speech-error'` or `'speech-unavailable'` (the gate said no); in a preparation also `'speech-not-prepared'` (speech was not fetched ahead) and `'speech-gate-timeout'` (the gate did not answer in time) |
| `failed` | It rejected on a failure (`E_CAPTURE`, the camera, `/context`, an Engine read) |
| `aborted` | It rejected because of `signal`; in a preparation, also when the capture that took it left every part asked for unfinished (your abort of that capture, or the capture went on without them), or when a capture or a baseline of this client began while the preparation was not loading anything yet (`cutBy: 'capture'`): not a failure, it carries no message and does not reject under `throwOnFailure` |
| `unfinished` | The partial sending of a startup that has not ended yet |

With `report.on: 'failures'` everything is sent except `ready` and `partial` with `'speech-unavailable'`, `'speech-not-prepared'` or `'speech-gate-timeout'`, which are facts of the device or of the level and not failures. In a preparation, `aborted` with `cutBy: 'capture'` (the capture that took it left everything asked for unfinished, or a capture or a baseline began before it loaded anything) is not sent either: a part cut that way does not count as a failure.

**The sending.** With `navigator.sendBeacon` (a `text/plain` body, no CORS preflight); if it is not there or returns `false`, a single `fetch` with `keepalive`, `mode: 'no-cors'` and `credentials: 'include'`; if that fails too, it is dropped, with no retries. While the startup is still running, every time the page goes hidden (`visibilitychange`) or closes (`pagehide`) an `unfinished` report goes out, one per episode (seeing it again, or a `pageshow`, opens another). The final one carries `seq` equal to the partials plus one, and nothing more of that startup goes out after it. Whoever reads the reports keeps the highest `seq` of each `startupId` (the receiver of `@neurologyca/capture-server` already does).

#### `PrepareOptions` and `RecordingPrepareOptions`: the options of a preparation

These are the types of the options of `client.prepare(opts)`, which loads (`'memory'`) or downloads into the browser's cache (`'cache'`) the models before `captureProtocol()`, never calling the Engine; the client's next live capture adopts what is loaded. While a capture or a baseline of this client runs (from the moment `captureProtocol()` accepts the call until the session ends) it rejects with `PrepareError` `'capture-in-progress'`, with or without `throwOnFailure`. Called again with identical options (the same `signal` included) while the previous one runs, or is ready and unused, it returns the same promise; any difference replaces it: the previous one resolves `'aborted'` and what it had loaded is released (warning `prepare.released` with `'replaced'`). `client.release()` releases what is prepared and held by no capture, and resolves a running `'memory'` preparation `'aborted'` (a `'cache'` one ends only by its `signal`); it is synchronous and idempotent, and it is what a component that prepared calls when it unmounts. `client.cacheStatus()` says whether the models' files are already in this browser's cache, without network, and answers all `'unknown'` if it does not respond within `startup.timeouts.gateMs`. An unknown key, nested ones included, a `level` that is not one of the two values or an invalid cap throws `E_UNKNOWN_OPTION`.

| Option | Type | Default | What it does |
|---|---|---|---|
| `level` | `'memory' \| 'cache'` | `'memory'` | `'memory'` loads the models into this page; `'cache'` only downloads them |
| `models` | `{ face?: boolean, speech?: boolean }` | `{ face: true, speech: false }` | What to prepare. `speech: true` needs the built-in kodec transcription: with `transcribe` off, `makeStt: null` or your own `makeStt` it throws `E_UNKNOWN_OPTION`, because it would prepare a model no capture would adopt |
| `timeouts` | as `startup.timeouts` | the client's | Caps for this call, over the client's: omitting keeps the client's and `null` removes it. What each one counts in a preparation, below |
| `signal` | `AbortSignal` | absent | Aborts the preparation: it resolves `'aborted'` at once, releases whatever it had loaded (`prepare.released` with `'abort'`) and stops downloading. `null` throws `E_UNKNOWN_OPTION`: to pass none, leave it out. Aborted after it settled, it releases nothing loaded (that is `client.release()`); it only stops what kodec was still loading, such as speech after `speech-gate-timeout` |
| `throwOnFailure` | `boolean` | `false` | `true`: rejects with `PrepareError` when `outcome` is `'failed'` or `'aborted'`, instead of resolving. **Never on `'partial'`**: speech that does not arrive is a result, not an exception. Nor on an `'aborted'` with `cutBy: 'capture'` (this client's capture cut it; it is not a failure) |

In a recording (`RecordingPrepareOptions`) the preparation only diagnoses the device: it takes `signal`, `throwOnFailure` and `timeouts.gateMs`; `models` and `level` throw `E_UNKNOWN_OPTION`. `createRecordingClient(…).prepare()` and `createProtocolClient({ mode: 'record' }).prepare()` do the same: they load nothing, do not ask for the camera (they only check that it exists) and never contact the Engine (they only send their report when `startup.report` asks for it). They run the recording's checks plus `indexeddb` and `storage-quota`, each bounded by `gateMs` (whatever does not answer in time is left `unknown`). The result is `'ready'`, `'failed'` (a check the recording cannot run without failed, `capture: 'unsupported'`; with the sentence `prepare.record-unsupported`: `device` says which check) or `'aborted'` (by its `signal`), with `face` and `transcription` `'not-requested'`, `level`, `cache` and `estimatedSpeechMs` `null`, and a report `kind: 'prepare'`, `mode: 'record'`, `level: null`, `kodecVersion: null`. It is accepted while a recording of the client runs. `release()` exists and does nothing.

#### What `client.prepare()` does with each part, and its limits

- **What it downloads.** The face, about **13.5 MB** (the vision bundle, MediaPipe's WASM and the face model; hands and body, if `models` asks for them, add their model). Speech, only with `models: { speech: true }`, about **170 MB** (145 MB of weights, 22.5 MB of onnxruntime's runtime and the library). Downloading speech **asks no microphone permission**: nothing on the screen tells the person that this data is being spent. No camera, no microphone and no Engine: `prepare()` works the same without `getToken` or a proxy.
- **On Safari and iOS only the face is prepared**, at any level. In kodec's words: «On Safari/iOS speech is not prefetched into the cache because it has not been checked whether that download holds the whole file in the tab's memory; separately, transcription uses the plain WASM binary there because WebGPU + JSPI has not been checked on iPhone». The result says so with `transcription: 'not-prepared'` and `partialReason: 'speech-not-prepared'`, with no message and no warning, and speech is downloaded when the capture starts, under its caps. With only speech asked for nothing loads and the result is the same `'partial'`. What decides is kodec's answer, read at once, in the same call, not the user agent.
- **The caps.** `timeouts.vision` and `timeouts.speech` run from the moment the preparation asks kodec for the models (there is no camera to wait for), and kodec enforces them; the speech one also covers its gate, and if it runs out before the gate answers it is `speech-gate-timeout` too. `timeouts.gateMs` is an **outer limit that cuts nothing**: if the speech gate does not answer within it, counted from the call, speech is left `transcription: 'not-prepared'` with `partialReason: 'speech-gate-timeout'` and `transcriptionGate.pending: true`, and `prepare()` resolves; kodec goes on loading it until `client.release()` or the `signal`, a later capture may still adopt it, and a late answer changes neither the result nor the report. Nothing waits for the device diagnosis before the models are asked for: the face takes at most `vision.totalMs` from the call, and `speech-gate-timeout` arrives after at most `gateMs`. Only the result waits, before resolving, for what remains of the diagnosis, at most `gateMs` from the call.
- **`gateMs: null`** waits for the speech gate however long it takes: `gateMs` never produces `speech-gate-timeout`; it only comes out if `speech.totalMs` runs out before the gate answers. The result does not wait for the diagnosis (the report may be left with `device` `running`), except in a preparation that asks for no model, which is the diagnosis and waits for it however long it takes. In a capture, `null` makes the speech pre-check wait with no cap and the call resolve without waiting for the diagnosis (row `timeouts.gateMs`).
- **Removing the caps has its price.** With `vision.totalMs: null` and no `signal`, a prepared load that hangs keeps the models lent to the capture that waits for it until it returns.
- **Repeating, replacing, retrying.** With identical options (the same `signal` included) it returns the same promise. Any difference replaces: the previous one resolves `'aborted'` and releases what it had; so **a narrower call releases speech already loaded** (`prepare()` after `prepare({ models: { speech: true } })`), and two mounts with different `AbortController` restart the download. A retry after `'partial'` or `'failed'` that asks only for what the prepared handle already holds (never lent to a capture) reuses it without downloading: it resolves `'ready'` and carries in `report` the ORIGINAL report as it was, `'partial'` included. Otherwise it prepares everything asked for again. **Without `keepPrepared`, what was lent to a capture is never reused**: after a capture, `prepare()` is always a new preparation. With the option, what a capture handed back is reused (§1.14).
- **With a capture.** A live `captureProtocol()` adopts what is prepared; if it is still loading, the capture waits for what is missing under its own caps (the face, `vision.totalMs` from the camera being granted; speech, what remains of `speech.totalMs`), and its `onStartupStage` also receives those stages with the capture's `startupId` (a stall warns only once, through the capture). If you then abort that capture, the part it waited for is cut and does not count as a failure of the preparation (`cutBy: 'capture'`): it will have to be downloaded again. **`captureBaseline` does not adopt** without `keepPrepared`: what is prepared stays for `captureProtocol` (with the option it adopts the face, §1.14). A preparation that asks for a model has already asked kodec for it when `prepare()` returns its promise, so a baseline that starts right after does not cut it. Starting a capture or a baseline **only cuts a preparation that asks for no model and still waits for its diagnosis**: it ends `'aborted'` with `cutBy: 'capture'`, with no message, no failures report and no rejection. While a capture or a baseline of the client is in progress, `prepare()` rejects with `'capture-in-progress'`: prepare once it ends.
- **`pagehide`** (also on entering the bfcache): the client releases what is prepared and held by no capture (`prepare.released` with `'pagehide'`), the running preparation resolves `'aborted'` and no final report is sent (the last one is the `unfinished` partial). With `keepPrepared` it also releases what is kept, and the captures in progress will keep nothing when they stop (§1.14). Hiding the tab releases nothing.
- **`level: 'cache'`** is refused during a capture like `'memory'`, but `client.release()` does not end it (only its `signal` does), two calls with different options run side by side, and it leaves nothing in memory. A capture that starts while one runs does not use it: it loads as usual, and its speech waits behind the download (`pending: 'another-load'`).

#### `PrepareResult`, field by field

What `prepare()` (and `prepareCapture()`) resolves with; with `throwOnFailure` it travels in `PrepareError.result`.

| Field | What it is |
|---|---|
| `outcome` | `'ready'`: what was asked for is ready (speech loaded under a provisional veto too: `transcription: 'pending'`). `'partial'`: the face is there (or was not asked for) and speech did not arrive. `'failed'`: the face asked for failed, **even if speech loaded** (then `transcription: 'ready'` and the speech is kept for the next capture), or only speech was asked for and it failed. `'aborted'`: its `signal`, `client.release()`, another `prepare()` that replaced it, `pagehide`, or the capture cut it (`cutBy`) |
| `partialReason` | With `'partial'`: `'speech-timeout'` and `'speech-error'` (the download), `'speech-unavailable'` (kodec's gate said no: nothing was downloaded), `'speech-not-prepared'` (not fetched ahead: Safari/iOS, or where kodec cannot say whether this engine holds it back, or `level: 'cache'` with no prefetch possible) and `'speech-gate-timeout'` (it did not answer in time); otherwise `null` |
| `level` | The `PrepareLevel` asked for; `null` in a recording |
| `face` | `'ready'` (in memory), `'cached'` (in the cache), `'failed'`, `'aborted'` or `'not-requested'` |
| `transcription` | `'ready'`, `'cached'` (cache level: the speech weights, the bulk of the download, and the onnxruntime runtime are in the browser's cache, and no speech file failed; it does not ensure the library —whether it is cached can never be known— nor, on an executor with no runtime to fetch ahead —WebGPU without JSPI, WASM without `selfHost.wasmPaths`, or an object without both keys—, the runtime, which then comes out `skipped` with `'unsupported'`, or with `'no-quota'` when the weights were already cached and there is no room left for the runtime; the capture downloads whatever is missing when it starts; nor that the browser does not evict the cache), `'pending'` (loaded under a provisional video-cost veto: the session decides when it measures its video; a provisional veto that hides a refusal that would remain once it expires, without WebGPU and without `allowWasmWorker`, downloads nothing and gives `'unavailable'` with the veto's `blocker`), `'unavailable'`, `'not-prepared'` (not fetched ahead; at cache level, the weights could not be prefetched), `'failed'`, `'aborted'` or `'not-requested'` |
| `capture` | The diagnosis's verdict, as in the report |
| `transcriptionGate` | With speech asked for, what kodec's gate answered (`pending: true` if it did not answer within `gateMs`); its shape, the report's |
| `estimatedSpeechMs` | As in the report |
| `cache` | What the cache read (`PrepareCacheStatus`) says when the result is delivered: it runs beside the load and never delays it (`sttRuntime: 'unknown'` if the gate had not answered yet, `sttRuntime` row below); `null` if the read had not answered yet, and in a recording |
| `cutBy` | `'capture'` if a capture or a baseline of this client cut it (the one that waited for what was prepared, or one that started while a preparation with no models still waited for its diagnosis); otherwise `null` |
| `stages` / `device` | The report's |
| `report` | This preparation's report (`kind: 'prepare'`), frozen: the same one that is sent if `startup.report` asks for it, and it exists even when it does not; after `pagehide`, the `unfinished` partial |
| `messageKey` / `userMessage` | The result's message: `startup.ready`; `prepare.aborted` (none with `cutBy: 'capture'`); `face-model.timeout`, `face-model.error` or `face-model.integrity` if the face failed; `prepare.speech-timeout`, `prepare.speech-error` or `speech.unavailable` for speech; `prepare.record-unsupported` in a recording that fails; none with `'speech-not-prepared'` or `'speech-gate-timeout'` |

#### `client.release()`: releases what is prepared, and call it before dropping the client

`client.release()` releases what is prepared and held by no capture (without `keepPrepared`, with a capture running it does nothing: the session releases it), resolves a running `'memory'` preparation `'aborted'` and emits `prepare.released` with `'release'` if something was loaded or loading. It is synchronous and idempotent. **Call it before dropping a client that prepared** (a component that unmounts, React StrictMode's double mount): otherwise the `pagehide` listener keeps the client and its models alive until the page goes away. **With `keepPrepared`, in every client, whether it prepared or not**: it also releases what the captures left kept, and a capture or a baseline in progress goes on, but keeps nothing when it stops (§1.14). In React it is the `return () => client.release()` of its `useEffect`; without a framework:

```ts runnable
import { createProtocolClient } from '@neurologyca/capture'

// What a component does on mount and on unmount (in React, a useEffect that returns the release).
function mountCaptureScreen() {
  const client = createProtocolClient({
    baseUrl: '/engine',
    taxonomy: { contextId: 'your_context_id' },
    transcribe: { language: 'es-ES' },
  })
  // Downloads while the person reads the instructions; Start's captureProtocol() adopts it.
  const preparing = client.prepare({ models: { face: true, speech: true } })
  return { preparing, unmount: () => client.release() }
}

const screen = mountCaptureScreen()
screen.unmount()                                // the person left before Start
const result = await screen.preparing
if (result.outcome !== 'aborted') throw new Error(`expected aborted, got ${result.outcome}`)
```

#### `client.cacheStatus()` and `PrepareCacheStatus`

`client.cacheStatus()` (and `captureCacheStatus()` without a client) says what is already in this browser's cache with the client's configuration, with no network, no download and no report. Each field is a `CacheState`: `'cached'`, `'not-cached'` or `'unknown'` (it could not be told). All `'unknown'` if the read does not answer within `startup.timeouts.gateMs` (`null`: no cap). In a recording it rejects with `E_UNKNOWN_OPTION`: there are no models. `'cached'` is a snapshot of the moment: the browser may empty the cache whenever it wants.

| Field | What it looks at |
|---|---|
| `speechWeights` | Every file of the speech weights. `'unknown'` with a `model` whose file list kodec does not know |
| `sttRuntime` | The onnxruntime `.wasm` of the executor the speech load would run on: that of `transcribe.device` when you set it; otherwise the one kodec's gate gives with the same options as the capture (WASM on a device without WebGPU with `allowWasmWorker`, or without JSPI), and WebGPU when the gate is closed (except under a provisional veto, below) or fails; when the gate has not answered in time, only `sttRuntime` comes out `'unknown'` and the rest is what was read, because the cache is read without waiting for it (in time: within `gateMs`; with `gateMs: null`, which does not wait for the gate, before the cache has been read; in a preparation, before the result is delivered). A preparation never asks the gate again: one that asks for speech uses the answer of its load's gate, any other the answer of its device diagnosis. Under a provisional video-cost veto the gate is closed, but the runtime judged is the one that would run once the veto expires (the executor kodec downloads speech for), in `client.cacheStatus()`, `captureCacheStatus()` and every preparation alike; under any other closed gate (a definitive veto, or a provisional one that would still refuse once it expires) it is the WebGPU one. `speechWeights` does not depend on the executor. With a string `selfHost.wasmPaths`, the one of the pair under that prefix; `'unknown'` when that executor has no file to name (WebGPU without JSPI with a prefix, or WASM without `wasmPaths`) |
| `faceModel` / `sttLibrary` / `visionRuntime` | Always `'unknown'`: they live in the browser's HTTP cache, which cannot be queried |

Without the Cache API, with an injected `transformers` module or with your own `selfHost.transformersUrl`, both speech fields come out `'unknown'`. The detail, in the transcription guide (§11).

#### `prepareCapture(opts)` and `captureCacheStatus(opts)`: preparing without a client

`prepareCapture(opts)` (`PrepareCaptureOptions`), from the main entry, downloads the models into the browser's cache from a page before the capture page, with no client and never calling the Engine. It takes the configuration keys of `createProtocolClient` with the same shape (`transcribe`, merged with `tenant.transcribe` as the client merges it, `tenant`, `models`, `kodec`, `startup`, `onStartupStage`, `onWarning`), so the shared configuration (`transcribe`, `tenant`, `models`, `kodec`, `startup`) can be the same as the capture page's, plus `level`, `prepare`, `signal` and `throwOnFailure`. It settles with the same `PrepareResult` (`level: 'cache'`; `face: 'cached'` when the face is warmed) and leaves a `kind: 'prepare'` report if `startup.report` asks for one. An identical call while another one runs (a component mounted twice, React StrictMode's double mount) returns the same promise and kodec downloads only once; once it settles, the next one is a new preparation. «Identical» includes the callbacks by identity: an `onStartupStage` or an `onWarning` written inline is a new function on each render, and makes two calls that looked alike different. Different calls run side by side.

| Option | Type | Default | What it does |
|---|---|---|---|
| `level` | `'cache'` | required | The only value: without a client nothing would adopt a model loaded into the page, so `'memory'` throws `E_UNKNOWN_OPTION` |
| `prepare` | `{ face?: boolean, speech?: boolean }` | `{ face: true, speech: false }` | What to download (here `models` is the client's MediaPipe selection). `speech: true` with transcription off throws `E_UNKNOWN_OPTION` |

A client key that means nothing here (`baseUrl`, `getToken`, the session callbacks…) throws `E_UNKNOWN_OPTION` saying so. `captureCacheStatus(opts)` (`CaptureCacheStatusOptions`) is `client.cacheStatus()` without a client: the same configuration keys, without `level`, `prepare`, `signal` or `throwOnFailure` (`onStartupStage` is accepted and ignored, so one configuration object serves both functions); it returns the five fields of `PrepareCacheStatus` as they are, without network or report, and all `'unknown'` if it does not respond within `startup.timeouts.gateMs`. `sttRuntime`, as in `client.cacheStatus()` above.

## 8 · Price table, all together

Everything that is off by default in this SDK, and why:

| Turning on | Paid in | How much |
|---|---|---|
| `transcribe` | permission + download + latency | The microphone, **~145 MB**, and —without a worker— every inference **stops the video capture** while it lasts: on a laptop, from ~42 fps to ~20 |
| `models.hands` | frames | From **8.2-21.2** fps to **2.2-9.5** (an upper-range Android phone), and the pulse stops being estimated below 8 |
| `models.body` | frames | With all three: **0-7.0** fps (the same phone) |
| `channels.*` | frames, **with nothing in return today** | ~0.92 % of the packet on the wire, but **the Engine discards them** (§5.2). The real cost is loading the models that feed them |
| `sileroVad` | download + CPU | **2.2 MB** and **~46 ms per second** of audio |
| `progress` | memory | It changes how transformers.js reads the response: without `Content-Length`, it copies the whole buffer on every chunk |
| `onLandmarks` / `onSignals` | your own repainting | 30 Hz. The SDK does nothing if you do not set the callback |
| `kodec.delegate: 'CPU'` | frames | **26.9 → 11.1 fps** (VIDEO) on a laptop with an AMD integrated GPU, and it disables the fallback |
| `transcribe.device: 'wasm'` | safety | It skips the video-cost veto. Use `allowWasmWorker` |
| `dangerouslyIgnoreCadence` | validity of the data | It skips the cadence the protocol defines between sessions |
| `triggerAnalysis: false` | the interpretation | That session is not interpreted. It can be requested later with `client.analyze()` |

---

## 9 · How the fields are counted

- **The counts** (40 public fields of the client, 11 of `ReplayConfig` and 7 of `ReplayInput`, 14 callbacks, 5 of `OpenStreamOptions`, 16 forwarded events, 13 fields of `TranscribeConfig`, 7 of `KodecTuning`, 9 forbidden fragments) are
  counted over the **structure** of the public types —the fields of each interface, the elements of each list—.
- **The fps figures** (an upper-range Android phone, a laptop with an AMD integrated GPU) are ranges from real sessions, not guarantees: measure on your
  devices.
- **Where the Engine's OpenAPI and what its server answers disagree**, this guide describes what the server
  does.
