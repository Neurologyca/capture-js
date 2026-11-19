English · [Español](TRANSCRIPTION-AND-BUNDLERS.es.md)

# Transcription and bundlers: when minification breaks it silently

**In short.** This package depends on `@neurologyca/kodec` 5, which minifies without trouble: with
kodec 4.0.2 or later, no minifier breaks transcription and you have nothing to configure (§6). What
follows in §3 and §4 applies to you only if your build ends up resolving a kodec from 2.1.0 to 4.0.1
(for example, because you force it with `overrides`). With **webpack**, in addition, kodec 4.2.2 or
later is needed even if you do not minify (see «webpack» in §3).

§2, §7, §8 and §9 hold for any version: how to read the session report when text is missing, and the
other speech losses that leave a complete-looking transcription. §10 covers the caps of the speech startup, and §11 the speech prepared before Start.

**Who the minification defect affects:** anyone who uses `@neurologyca/capture` from npm with a kodec
from 2.1.0 to 4.0.1, **turns on transcription** (`transcribe` in `createProtocolClient`) and **builds
for production**.

**Who it does NOT affect:** the CDN bundle (`dist/capture.global.js`, which exposes the API as
`window.NeuroCapture` and registers no tag), which carries its own kodec 5 inside (already fixed), so minifying it
does not affect it, and development builds, which do not minify.

---

## 1. What is going to happen to you

You turn on transcription. The camera starts, the microphone starts, the capture ends well, the
HCIs arrive, the interpretation arrives. **And there is not a single word of text.**

Specifically:

- **Not a single `onTranscript` event** during the whole session.
- **`speech: null`** in the session report.
- **No error in the console.** No exception, no `onError`, no network failure.
- In development (`vite dev`, `webpack serve`) **it works perfectly**. It only breaks in the
  production artefact.

It is the worst possible failure mode: it reads as «nobody spoke here».

---

## 2. How you confirm that it is this

There are two signals, and it is worth looking at both. Both travel in `SessionReport`, which arrives through
`onReport`, **only once per session**.

### 2.1 · The VAD says there was speech and the model says it emitted nothing

This is the exact signature of the defect:

```ts runnable
import { createProtocolClient, type SessionReport } from '@neurologyca/capture'

function diagnose(report: SessionReport): void {
  const t = report.transcription
  if (!t) { console.log('No transcriber in this session'); return }

  const heardSpeech = (t.vad?.utterances ?? 0) > 0

  if (heardSpeech && t.emitted === 0) {
    // The VAD detected speech and NOT ONE utterance came out of the model.
    console.warn('Transcription broken', {
      vad: t.vad,                       // e.g. { utterances: 6, voicedFrames: 1096 }
      emitted: t.emitted,               // 0
      codecErrors: report.codecErrors,  // e.g. { 'transcribe-failed': 6 }
    })
  }
}

const client = createProtocolClient({
  baseUrl: '/engine',
  // no getToken: behind capture-server's proxy the browser carries no token
  taxonomy: { contextId: 'your_context_id' },      // required: without it the constructor throws
  transcribe: { language: 'es-ES' },
  onReport: diagnose,
})
```

**What you have to read, in this order:**

| Field | What it means here |
|---|---|
| `transcription.vad.utterances` | **> 0** → there really was speech. The microphone was working. |
| `transcription.emitted` | **`0`** → no utterance came out of the recogniser. |
| `transcription.discarded*` | **all `0`** → no filter discarded anything. There is nothing to discard. |
| `transcription.confidenceMeasured` | **`0`** → the inference did not even get to measure confidence. |
| `codecErrors` | **`{ 'transcribe-failed': N }`** → the direct proof. |

⚠️ **`vad.utterances > 0` together with everything else at zero is the signature.** If `vad.utterances` is also
`0`, your problem is another one: the microphone was not capturing sound (muted in the system,
a dead input device, or really nobody spoke). This document is of no use to you for that.

⚠️ **If `report.transcription` is `null`** (the `diagnose()` above says «No transcriber in this session») and you see
the `stt` warning —its message talks about a `resume()` hung on iOS— together with a `codec.error` with
`audio-start-failed`, your page's CSP blocked kodec's AudioWorklet: add `blob:` to `script-src`. `workerBlockedByCsp`
does not cover it.

⚠️ **The SDK's `stt.silent` warning fires on that same condition** (`vad.utterances > 0` and `emitted: 0`). With kodec 4.0.2
or later, the common cause is no longer minification: it is utterances discarded for low confidence
(`discardedLowConfidence`, §9), repetition loops (`discardedRepetitionLoop`) or the Silero gate
(`discardedBySilero`). If any of the `discarded*` is not `0`, that is it. If they are all `0`, look at `lostOnClose`
(utterances queued or being transcribed at the stop; it can count one cut by an `abort()` or a `stop()` in the middle of a step) and `inferenceErrors`. Only with a kodec from 2.1.0 to 4.0.1, and a `codec.error` that
says `makeMeter is not defined`, is it this document's minification defect (§2.2).

⚠️ **`emitted: 0` is not `null`.** A `null` would say «there was never a transcriber». An asserted `0` says
«the transcriber existed, it was measured, and it emitted zero». It is the difference between «it did not start» and «it started
and broke», and here it is the second.

With kodec 4.0.2 or later, **`report.transcription.inferenceErrors`** counts the inferences that blow
up, whatever the cause. **Read it together with `vad.utterances`**: it is the pair that tells a broken
transcriber from a silent room.

### 2.2 · The `codec.error` warning, which carries the cause in writing

The SDK forwards kodec's errors as warnings, deduplicated by code. Listen to them:

```ts
const client = createProtocolClient({
  // …
  onWarning: (w) => console.warn(w.code, w.message),
})
```

If it is this defect, you will see:

```
codec.error  kodec raised "transcribe-failed": makeMeter is not defined. Repeats of this same code are not re-reported.
```

**`makeMeter is not defined` is the definitive confirmation.** If the message says something else
(`SileroGate is not defined` is the other possible variant, see §5), it is still the same defect.
If it says anything else, it is not.

---

## 3. How you fix it (kodec 2.1.0 to 4.0.1)

**The rule, in one sentence: minify all you want, but DO NOT rename identifiers.**

Whitespace and syntax can still be minified —that is where most of the
saving comes from—, and *tree shaking* is not touched. The only thing to turn off is the renaming of names
(*mangling*). It costs some uncompressed bundle size, and nothing else.

> All the recipes below are **verified by running them** against a reproduction of kodec's
> pattern. The appendix says with which exact version and how.

### Vite

It depends on which minifier your version of Vite uses.

**Vite 5, 6 and 7** — the default minifier is esbuild:

```js
// vite.config.js
export default {
  // Keeps minifyWhitespace and minifySyntax; only turns renaming off.
  esbuild: { minifyIdentifiers: false },
}
```

**Vite 8** — the default minifier is oxc (rolldown):

```js
// vite.config.js
export default {
  build: {
    rolldownOptions: {
      output: { minify: { compress: true, mangle: false } },
    },
  },
}
```

**Any version of Vite, if you prefer a single recipe** — switch to terser (`npm i -D terser`):

```js
// vite.config.js
export default {
  build: {
    minify: 'terser',
    terserOptions: { mangle: false },
  },
}
```

### webpack

⚠️ **With webpack, kodec 4.2.2 or later is needed, minified or not** (this package depends on kodec 5). In earlier ones, webpack
replaces the `import()` kodec loads MediaPipe with by an empty module: the build passes with «Critical dependency: the
request of a dependency is an expression» and `init()` fails at run time with «Cannot find module 'https://…'», before
the camera opens. It has nothing to do with the minification this section is about.

webpack 5 minifies with `terser-webpack-plugin`. Replace the default minimiser with a
configured one:

```js
// webpack.config.js
const TerserPlugin = require('terser-webpack-plugin')

module.exports = {
  mode: 'production',
  optimization: {
    minimizer: [
      new TerserPlugin({ terserOptions: { mangle: false } }),
    ],
  },
}
```

⚠️ **In webpack the failure is even worse than in the others**, and it is worth knowing because it changes
what you will see in the console: terser not only renames the function, it also **inlines** it inside the
template as an **anonymous** function. The worker then receives `function(e){…}` as a statement, which
is not valid JavaScript — a `SyntaxError`, not a `ReferenceError`.

### esbuild (direct)

Replace `--minify` with the two granular flags:

```bash
# BEFORE (broken)
esbuild app.js --bundle --minify --outfile=out.js

# AFTER
esbuild app.js --bundle --minify-whitespace --minify-syntax --outfile=out.js
```

And through the JavaScript API:

```js
await esbuild.build({
  entryPoints: ['app.js'],
  bundle: true,
  minifyWhitespace: true,
  minifySyntax: true,
  minifyIdentifiers: false,
})
```

🚨 **Verified trap: `minify: true` together with `minifyIdentifiers: false` does NOT work.** In
esbuild's API, `minify: true` turns on all three and `minifyIdentifiers: false` **does not turn it off** — it is
ignored, and the bundle comes out with the identifiers renamed anyway. You have to **remove `minify`** and
use only the granular ones. Checked by running it (appendix A.4).

### tsup / rollup

`tsup` passes these options to esbuild, so it is the same granular recipe:

```ts
minifyWhitespace: true,
minifySyntax: true,
minifyIdentifiers: false,
```

With rollup + `@rollup/plugin-terser`, the option is the same as in webpack: `{ mangle: false }`.

---

## 4. ⚠️ `keepNames` does NOT work. It is the first thing you are going to try

Whoever understands the problem immediately thinks «then I tell the minifier to preserve the
function names». **In esbuild that fixes nothing**, and losing an hour here is the default
mistake.

esbuild's `keepNames` **does not keep the identifier of the source code**: it renames the function anyway
and afterwards gives it back its `.name` property with an `Object.defineProperty`. Real output of
`esbuild --minify --keep-names` over kodec's pattern:

```js
var t=(e,r)=>a(e,"name",{value:r,configurable:!0});
function o(e){ … }            // ← the function is STILL called `o`
t(o,"makeMeter");             // ← only `o.name` is repaired, and it is a string
…
`${o.toString()}                        // injects: function o(e){…}
 const meter = makeMeter({…});`         // calls: makeMeter  → ReferenceError
```

`Function.prototype.toString()` returns the **source text**, not `fn.name`. The repair of
`.name` is invisible to it. The worker is still broken in exactly the same way.

**An important nuance, and verified:** in **terser** (`keep_fnames`) and in **oxc**
(`mangle.keepNames`) the mechanism is different and they do keep the identifier of a function
*declaration*. Even so **we do not recommend them as the fix**, for two concrete reasons:

1. They only protect function declarations. Kodec also injects `new SileroGate({…})` by name
   inside the same template — a **class**, which would also need `keep_classnames`.
2. Any symbol that kodec injects as `const x = () => …` is not covered by either of the two
   flags.

`mangle: false` / `minifyIdentifiers: false` covers all three cases without you having to audit
kodec's code. It costs a few more KB and you do not have to think about it again.

---

## 5. Why it happens

In three sentences:

1. Kodec builds its transcription worker **by injecting code as text**: it puts
   `${makeMeter.toString()}` inside a string template, and the call `makeMeter(…)` lives
   **inside that same string**.
2. A minifier renames the function (`makeMeter` → `bs`) but **does not touch the content of
   strings**, so the worker ends up defining `bs` and calling `makeMeter`: `ReferenceError` on
   every inference.
3. Kodec catches that throw in its own `catch` —the one that prevents a failed inference from leaving the
   chain rejected forever— and the throw happens **before any counter is incremented**,
   so that the diagnostics return zeros in everything: the exact shape of a silent
   room.

There are **two** symbols injected this way inside the worker's template, not one: `makeMeter(…)` and
`new SileroGate({…})`. The second only blows up when the Silero path is active.

This SDK's `dist/index.js` **does not bundle kodec**: it leaves it external. That is why **your**
bundler minifies it, and that is why the configuration goes in your build.

---

## 6. ✅ Fixed in kodec 4.0.2 — who still needs this

kodec **4.0.2** assigns the injected function to an outer binding, so the internal name can be
minified with no consequence:

```js
const makeMeter = ${makeMeter.toString()};   // the outer binding is what the template uses
const SileroGate = ${SileroGate.toString()};
```

kodec also checks at publication that the minified bundle runs an inference.

**If you use `@neurologyca/kodec` 4.0.2 or later, §3 and §4 do not apply to you.** This package
requires it and minifies normally.

### Who does still need it

**The affected versions are 2.1.0 to 4.0.1, both included.** If your build resolves one of those,
everything above applies to you as is.

⚠️ **It only affected the path WITH a worker.** The path without a worker calls the function from the
real module scope, where the minifier renames declaration and call at the same time. So a session with
`usesWorker: false` transcribed perfectly and one with `usesWorker: true` transcribed nothing — with
the same code and the same bundle. The worker has been the default since 2.1.0.

**That also helps to reread old diagnostics**: if you have saved session reports,
`usesWorker` is the column that separates the ones that were broken by this from the ones that were not.

**Leaving the configuration in place breaks nothing.** The only cost of not renaming identifiers is
bundle size. To check that you can already remove it, the procedure is the one of §2: remove it,
build, capture while speaking, and look at `vad.utterances` against `emitted`.

## 7. Another silent loss, with no bundler involved: speaking without pauses

It has nothing to do with minification, but it is just as hard to see and gets confused with it: **a
transcription that looks complete and is missing the end.**

kodec's VAD forcibly cuts every **15 s** of speech with no recognised pause (`maxUtteranceMs`).
At the **third** forced cut in a row it concludes that this is not speech but continuous noise, and
**discards** that stretch before it reaches the model (kodec's «anti-stuck» guard). If the person
was simply talking without stopping, what was discarded is real speech.

**Since kodec 4.1.2** (this package depends on kodec 5) a forced cut whose window passes the voicing gate
(`minVoicedRatio`, 0.30 by default) is speech and does not count towards the guard: it does not add
up, it does not learn the noise floor, and it is not discarded. With an earlier kodec, a continuous
answer of ~50 s stayed at about 30,000 ms transcribed, lost its tail with no event at all, and
`vad.discardedNoise` was the only trace. To check it in your report: an answer of 45-60 s in one go
should give `spokenMs` ≈ the duration of the answer and `vad.discardedNoise: 0`.

**The SDK makes it visible**, whatever the cause:

- the **`stt.speechDiscarded`** warning, once per session, on the first discard of this kind;
- **`report.transcription.discardedAntiStuck`** (how many stretches) and
  **`report.transcription.discardedAntiStuckMs`** (how much audio they added up to). Read them together with
  `vad.discardedNoise`, which is kodec's count of the same guard.

⚠️ **The cost:** a continuous periodic hum (mains, 50-160 Hz) passes the gate just like speech, and an
utterance reaches the model every 15 s. It spends inference, it does not lose speech.

If `stt.speechDiscarded` fires, it is **continuous noise with no speech**, a session with
`vad.minVoicedRatio: 0` (the advice for someone who whispers, see `transcribe.vad`), or a `vad.frameMs` so
short (less than ~20 ms per frame) that kodec switches that gate off on its own with a `console.warn`. The
last two bring back the behaviour from before 4.1.2. **There is nothing to retry.** kodec's event carries
`text: null`, because the audio never reached the model; even so, the SDK never reads that field, nor puts
it in the warning or in the report.

---

## 8. The tail of every step that is not the last

Another loss that would look like a complete transcription. The SDK prevents it: without that,
whatever the VAD had open when a step that was not the last ended (up to 15 s since
the last cut) would be lost with no event at all, and a long answer would credit a `spokenMs` stuck at a
multiple of 15,000.

**What the SDK does.** On ending **each** transcribed step that is not the last, it fires kodec's
`flush()` before `pause()` and **does not wait for it**: kodec takes the VAD's tail out synchronously
(already closed, with `closedBy: 'flush'`), and the inference finishes during the next step (1-2 s on a
laptop with WebGPU, more on slow devices). The next step is not delayed. On the last step, the
`flush()` is awaited, bounded, and measured in `flushMs`/`flushTimedOut`.

**Where that tail lands.** In **its** step: `sttByStep` and `stepsTranscription[]` attribute each utterance
by its timestamps, not by when it arrived — also when the next step does not transcribe. What
does **not** change, on purpose: `onTranscript.stepOrder` is the step whose `Final` delivered the piece, so
a step's tail appears in the next one's `onTranscript`. Its `items[]` carry `startMs`/`endMs` and
`closedBy: 'flush'`.

**How to check it in your report:** `stepsTranscription[].spokenMs` of a long answer step
should end up close to its `steps[].durationMs` (somewhat below is normal: the VAD discards stretches of
less than 150 ms and those without voicing), with a `closedBy: 'flush'` utterance at the end.

---

## 9. The confidence filter and the retry in halves (kodec 4.1.3)

A 15 s `max-length` cut can fall below `minAvgLogprob` (−1.0 by default) not because the speech is
doubtful, but because Whisper **stops** on it and writes a single word («Gracias.», «The») for 15 s of
speech. Left alone, real speech would be discarded, and the answer's text would begin mid-sentence.
Lowering the threshold does not fix it: according to kodec, clean speech on its public corpus scores
down to −1.198 and the documented hallucinations fall between −1.01 and −1.63, so the threshold is
**inside** the band of speech.

**What kodec does since 4.1.3**, always on and with no option:

- a `max-length` cut below `minAvgLogprob` is **retried split into two halves** before
  being thrown away. Each half goes through the same filters (loops and confidence);
- what is rescued comes out as **one** utterance —same `utteranceSeq`— with `retried: true`, and its
  `startMs`/`endMs`/`spokenMs` are those of the rescued halves, not those of the whole cut;
- whatever still fails is thrown away **half by half**, each with its own `transcript-discarded`, its timings
  and `retried: true`. A half that comes out **empty** is discarded as `low-confidence` with `text: ''`
  (normally `avgLogprob: null`): it was half a window of speech, not silence;
- there is **no** retry with the inference on the main thread (it would freeze the video again), nor if the
  original inference already cost more than half the latency threshold. The cost of the retry appears in
  `transcription-cost` with `retry: true` and does **not** count towards the vetoes.

**Where you see it in this SDK:**

| Field | What it says |
|---|---|
| `onTranscript` → `items[].retried` | `true` on a rescued utterance. It travels to the Engine like any other |
| `SessionReport.transcription.retriedSplit` | Cuts **attempted** in the session (kodec's counter, which goes up before inferring the halves), whether they rescue anything or not |
| `SessionReport.transcription.recoveredMs` | Speech those retries recovered, in ms (kodec's counter) |
| `stepsTranscription[].retriedSplit` / `recoveredMs` | **It is not the same per step**: it counts the utterances that came back with `retried: true`, that is, the retries that **rescued** something. A retry whose two halves fail adds 1 in the session, 0 in the step and 2 in that step's `discarded` |
| `stepsTranscription[].discarded` / `discardedMs` | What was not saved even when split in two, already **in its step**: since 4.1.3 every discard carries timestamps |
| `stt.discarded` warning | A step lost speech — once per step, with its `stepOrder` |

In the session, `retriedSplit` against `recoveredMs` is the reading that matters: a retried 15 s cut
that recovers close to 15,000 ms has worked; many retries with little recovered
say that the retry costs and does not pay off on that device or in that room. Per step that reading does not hold,
because the step's `retriedSplit` only counts the rescues: there, what was not saved is in
`discarded`/`discardedMs`. Note also: Σ `discarded` per step may come out below the
session's `discarded*` counters, because kodec emits no event for `discardedEmpty`.

**kodec's figures**, on its public corpus (VoxPopuli, 20 answers of 45-60 s) with
`whisper-base/q4` on a laptop with an AMD integrated GPU:

| | Before | With the retry |
|---|---|---|
| WER, Spanish | 20.8 % | 18.9 % |
| WER, English | 14.1 % | 11.1 % |
| Confidence discards | 2 | 0 |

Each retried half cost **0.6-1.4 s**.

**Known limitation of kodec** (still so in 4.2.2): if the **second** half blows up (the worker dies),
the first one, already rescued, is lost with the `transcribe-failed`. You will see it as a
`codec.error` (`transcribe-failed`) and in `inferenceErrors`, not as a discard; a `dispose()` mid-retry
counts in `lostOnClose`.

---

## 10. How long speech takes to start, and what keeps downloading after a cap

Speech is the heaviest part of the startup (~145 MB the first time), so it is the one that shows most on a slow
network. What the SDK does with it:

- **`startup.timeouts.speech.totalMs` (600 s by default) covers the whole of `stt.start()`**, not only the download: the
  wait for the session to prove its video (up to ~3 s, only if kodec keeps a provisional veto), the pre-check
  (`canTranscribe`), kodec's gate and the model load. It also works for your own `makeStt` provider. When it runs out,
  the `stt` warning with `reason: 'timeout'` goes out, the startup's `speech` stage ends `failed` and the capture goes
  on without speech. One clock: with the kodec provider, the SDK bounds the wait and the check and hands kodec what is
  left as the load's cap, which kodec enforces; with your own provider, the SDK runs the cap over its whole `start()`.
  How kodec's load ended is in `SessionReport.transcriptionLoad` (`null` if it was never attempted).
- **`startup.timeouts.gateMs` (5 s by default) bounds the pre-check.** If `canTranscribe` does not answer in time, the
  SDK does not take it as a no: it goes on, and kodec's gate inside the load decides. The startup report records it
  (`transcriptionGate.pending: true`).
- **Speech bytes and stalls: by default, only when kodec prefetches.** Then kodec reports the bytes (sub-stages
  `stt-weights` and `stt-runtime`) and, after `startup.timeouts.speech.stallMs` (20 s) without a new one, marks the
  sub-stage `stalled` and the `startup.stalled` warning goes out, which cuts nothing. kodec prefetches speech outside
  Safari and iOS, and only with the speech model it picks for the device, transformers.js 4.2.0 by URL in the worker and
  onnxruntime as a `{ wasm, mjs }` pair (WebGPU with JSPI; `selfHost.wasmPaths` as an object with both keys; or as a
  string, except on WebGPU without JSPI, because kodec turns it into the device's pair). WebGPU without JSPI (also with a
  `wasmPaths` string), WASM without `wasmPaths`,
  an injected `transformers` module or an explicit `model` mean no speech bytes or stall by default: the `speech` stage
  does not know how far it has got (`bytes: null`) and does not stall. There only `transcribe.progress: true` gives
  them, and then the stall cap applies to `stt-weights`; your own provider that does not use kodec gets no stall warning. The cost is
  the usual one of `progress`: with an origin without `Content-Length`, transformers.js copies the whole buffer on every
  chunk, and on an iPhone that raises memory in the load phase that already closes tabs. If you serve the weights
  yourself (`selfHost.modelHost`), send them with `Content-Length`.
- **After a cap, kodec cuts what it can and abandons the rest.** When it runs out, kodec cuts its own downloads and
  the speech worker; a speech load on the main thread (without the worker) cannot be cut and is abandoned: it goes on in
  the background, spending data and competing with the sending of frames. A retry on the same page waits for it to end
  (kodec loads speech one at a time: the sub-stage stays `pending` with `pending: 'another-load'`) while its own cap
  runs. The SDK does not attach a recogniser that arrives late: it calls `stop()` on your own provider when it finishes
  after the cap, and nothing it transcribes is forwarded.
- **With `allowWasmWorker`, no Worker means no voice.** When kodec's gate opened only because of that option (there is
  no WebGPU) and the inference Worker does not start (a CSP without `worker-src blob:`, memory), kodec no longer falls
  back to the main thread, which froze the video at every inference: transcription is not enabled and the capture goes
  on without voice. You see it in a `codec.error` with `wasm-needs-worker` (it carries `workerFailedBecause` and
  `workerBlockedByCsp`), in the `stt` warning and in `SessionReport.transcriptionLoad`, which records the load as
  `failed` with `stage: 'stt-session'` and `reason: 'needs-worker'`. With WebGPU the main-thread fallback stays as it
  was (the `stt.mainThread` warning).
- **A speech model that fails its integrity check means no voice.** kodec checks the speech weights it prefetches
  against the SHA-384 it carries for its default host; a file that does not match (a corrupted download, or a network
  that alters it) is not loaded by any other route. Transcription is not enabled and the capture goes on without voice:
  - the `stt` warning comes with `stage: 'speech'`, `subStage: 'stt-weights'` and `reason: 'integrity'`, and no
    `messageKey`;
  - the `speech` stage ends `failed` with `'integrity'`, and so does the `stt-weights` sub-stage in the startup report;
  - `SessionReport.transcriptionLoad` records the load as `failed` with `stage: 'stt-weights'` and
    `reason: 'integrity'`.

  Reloading the page downloads the model again; if it keeps failing, the network is altering it. Where kodec does not
  prefetch (Safari and iOS, an injected `transformers` module, no Cache API or no room for the weights) the weights are
  downloaded without that check, and with `selfHost.modelHost` nothing is checked: you serve the files, so you verify
  them.
- **Without a worker, the speech model's memory.** When inference runs on the main thread (the `stt.mainThread`
  warning), stopping a capture or releasing the models frees the speech model's GPU memory as soon as the inference in
  progress ends (with `keepPrepared`, what is kept stays loaded until `client.release()`). The page's own memory on that
  path is not returned until the tab closes, but it does not grow from one capture to the next: on a laptop with an AMD
  integrated GPU the page stays at about 0.9 GB after the models are released, against about 0.2 GB with a worker,
  whose memory goes with it.
- **`selfHost.wasmPaths` as a string is a prefix, and it must end in `/`**: kodec puts it as is in front of the file
  name. Under it, it asks for the onnxruntime pair it uses on that device:
  - with WebGPU and JSPI, `ort-wasm-simd-threaded.jspi.mjs` and `ort-wasm-simd-threaded.jspi.wasm`;
  - with WASM, and on WebKit (Safari, and every browser on iOS), `ort-wasm-simd-threaded.mjs` and
    `ort-wasm-simd-threaded.wasm`;
  - with WebGPU without JSPI, the prefix goes to onnxruntime as is, and it picks its own file.

  The four come from `onnxruntime-web/dist/`; serve both pairs if your users arrive with both executors. If WebGPU does
  not start and the load falls back to WASM, it keeps the pair it already checked. Before loading, kodec asks for both
  files of the pair with a `HEAD`; it does not ask while the browser reports no connection, nor for a file
  already in the library's cache. If one answers 404 or 410, speech does not start and the capture goes on without it:
  - the `stt` warning comes with `stage: 'speech'`, `subStage: 'stt-runtime'`, `reason: 'network'` and, in `cut`,
    kodec's details: `{ code: 'stt-runtime-missing', url, status, variant, wasmPaths }` (`url` is the missing file;
    `variant`, `'jspi'` or `'plain'`, the pair);
  - the `speech` stage ends `failed` with `'network'`, and so does the `stt-runtime` sub-stage in the startup report;
  - `SessionReport.transcriptionLoad` records this load as `failed` with `stage: 'stt-runtime'` and `reason: 'network'`,
    like the stage.

  What to do: serve both files of that `variant` under the prefix, or pass `wasmPaths` as an object. A host that only
  serves the Asyncify pair (`ort-wasm-simd-threaded.asyncify.*`) fails this way, with that warning. A `HEAD` that gets no
  answer (the network, CORS) decides nothing: the load goes on and says what it has to say. As an object, `{ wasm, mjs }`
  points at the exact files and reaches kodec as is; on WebKit, it points at the two of the plain build. It affects
  speech only (the privacy guide, §5).

---

## 11. Speech prepared before Start: what decides whether it is used, and when it is not prefetched

`client.prepare({ models: { speech: true } })` loads speech with the client's own `transcribe` configuration, so what
is prepared matches what the capture will ask for. What follows explains what has to match, and which options leave
`level: 'cache'` (and `prepareCapture()`) without a prefetch.

- **What of `transcribe` decides whether the capture adopts the prepared speech.** kodec compares the LOAD options:
  `model`, `dtype`, `device`, `allowWasmWorker`, `sileroVad`, `transformers` (the same module, by identity) and the three
  of `selfHost` (`modelHost`, `transformersUrl`, `wasmPaths`). If any differs, the `prepare.stale` warning goes out with
  `fields`, what was prepared is released and the capture loads speech itself. The RUN options (`language`, `vad`,
  `minAvgLogprob`, `repetitionLoop`, `diarization`) need not match: kodec applies them again on adoption. `progress` is
  not compared either. For the face, `models` and the URLs and `delegate` of `kodec` count.
- **In the cache, what counts is each file's address.** `prepareCapture()` leaves nothing to adopt: the capture page
  benefits from what was downloaded only if it asks for the same files (the same `model` and `dtype`, the same
  `selfHost.modelHost`, the same runtime). With another configuration nothing fails or warns: the capture downloads
  again (its stages say `source: 'network'`). Share the same configuration object between both pages.
- **What `'cached'` says at cache level.** That everything of speech that can be fetched ahead is in the browser's
  cache: the weights, the bulk of the download, and the onnxruntime runtime. The only thing it does not ensure is the
  library: whether it is cached can never be known (it lives in the browser's HTTP cache, and `cacheStatus` always says
  `sttLibrary: 'unknown'`). The exception is an executor with no runtime to fetch ahead (see below): there only the
  weights are. Whatever is missing the capture downloads when it starts, and it is small next to the weights. Nor does
  it ensure it stays there: the browser may evict the cache.
- **When `level: 'cache'` does not prefetch speech.** Then the result says `transcription: 'not-prepared'`
  (`partialReason: 'speech-not-prepared'`), and the capture will download it when it starts:
  - with an injected `transformers` module, or a `model` whose file list kodec does not know: nothing of speech is
    downloaded;
  - with your own `selfHost.transformersUrl`, kodec loads that library and prefetches only if it is transformers.js
    4.2.0 with its browser cache on;
  - without the Cache API, without `Worker`, or without quota for what it expects to download (sub-stages `skipped`
    with `no-quota`).
- **With WebGPU without JSPI (with or without a string `selfHost.wasmPaths`), with WASM without `selfHost.wasmPaths`,
  or with an object without `wasm` and `mjs`,** there is no runtime to fetch ahead: the weights are downloaded and the
  runtime is not, the result says `'cached'` (the weights are there), the `stt-runtime` sub-stage comes out `skipped`
  with `'unsupported'`, and the capture downloads the runtime when it starts. With a `wasmPaths` string in the other
  cases, the runtime is fetched ahead: it is the pair of the previous section, under your prefix.
- **With a `wasmPaths` string whose host does not serve the pair,** the cache level runs the same check as the capture:
  `stt-runtime` ends `failed` with `'network'`, the weights are downloaded anyway, and the result says
  `transcription: 'failed'` (`partialReason: 'speech-error'`, message `prepare.speech-error`).
- **And `cacheStatus` says `unknown`** with an injected `transformers` module, with your own `selfHost.transformersUrl`
  or without the Cache API (both speech fields), and in `sttRuntime` when there is no runtime to name (the cases
  above).
- **On WebKit (Safari, and every browser on iOS) there is no speech prefetch**, at any level: only the face is
  prepared, and speech is downloaded when the capture starts, under its caps.
- **`sttRuntime` judges the runtime of the executor the speech load would run on.** With `transcribe.device`, yours.
  When you do not set it, the one kodec's gate gives with your same options (`allowWasmWorker`, `wasmPaths`, `model`,
  `dtype`), the same the capture loads on: on a device without WebGPU (with `allowWasmWorker`) or without JSPI, the WASM
  one. When the gate is closed (except under a provisional veto, below) or fails, kodec judges the WebGPU one. When it
  has not answered in time, only
  `sttRuntime` comes out `'unknown'`: the weights are read without waiting for it (in time: within `gateMs`; with
  `gateMs: null`, before the cache has been read; in a preparation, before the result is delivered). Asking the gate
  requests the WebGPU adapter; a preparation does not ask again: one that asks for speech uses the answer of its own
  load's gate, any other the answer of its device diagnosis.
  Under a provisional video-cost veto the gate is closed, but the runtime judged is the one that would run once the
  veto expires (the executor kodec downloads speech for), in `client.cacheStatus()`, `captureCacheStatus()` and every
  preparation alike; under any other closed gate (a definitive veto, or a provisional one that would still refuse once
  it expires) it is the WebGPU one. `speechWeights` does not depend on the executor.

---

## Appendix A · How each recipe was verified

Everything in §3 and §4 was checked **by running it** over a minimal reproduction of kodec's pattern
(a function injected with `toString()` into a template that calls it by name), not by reading
documentation. Results:

| # | Tool and version | What was tried | Result |
|---|---|---|---|
| A.1 | Vite **5.4.21** (app build, default) | without touching anything | **Broken**: `${c.toString()}` against `makeMeter(…)` |
| A.2 | Vite **5.4.21** | `esbuild: { minifyIdentifiers: false }` | **Fixed**: `makeMeter` intact |
| A.3 | webpack **5.109.2** + terser-webpack-plugin **5.6.1** | default / `terserOptions: { mangle: false }` | **Broken** (also inlined as an anonymous function) / **fixed** |
| A.4 | esbuild **0.27.7** | `--minify` / `--minify-whitespace --minify-syntax` / `minify:true`+`minifyIdentifiers:false` | **Broken** / **fixed** / **broken** (`minify:true` wins) |
| A.5 | esbuild **0.27.7** | `--minify --keep-names` | **Broken**: the function is still `o`, only `o.name` is repaired |
| A.6 | terser **5.50.0** | default / `mangle: false` / `keep_fnames: true` | **Broken** / **fixed** / keeps the name of the declaration |
| A.7 | oxc (rolldown **1.2.4**, `rolldown/utils`) | default / `mangle: false` / `mangle.keepNames` | **Broken** / **fixed** / keeps the name of the declaration |

What was **not** verified by running it, and why:

- **Vite 6 and 7**: no project was built with them. The code of `vite@6.4.3` and
  `vite@7.3.6` was read, and their `resolveEsbuildTranspileOptions` is **identical** to that of 5.4.21, which was
  run, with the same default `build.minify` (`'esbuild'`). The recipe should hold the same;
  it is **inferred from the source, not run**.
- **Vite 8 with oxc**: the recipe comes from reading `vite@8.2.2` (the default `build.minify` is `'oxc'`, and
  `build.rolldownOptions.output.minify` is passed as is to rolldown) and from the types of
  `rolldown@1.2.4` (`minify?: false | 'dce-only' | MinifyOptions`, with `mangle?: boolean | MangleOptions`). The
  **minifier** was run separately (A.7); what was **not** run is
  the complete Vite 8 build that connects it. **Inferred.**
- **rollup + `@rollup/plugin-terser`**: it is terser with the same option (A.6), but the plugin was not
  run. **Inferred.**
