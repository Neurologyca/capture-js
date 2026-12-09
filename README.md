> **This repository is a read-only mirror** of `@neurologyca/capture`, published for reading and for installing from npm. It is released under a **proprietary license** (see `LICENSE`), not an open-source one: you may use the package as the license allows, and nothing in it grants a right to copy, modify or redistribute it beyond that. Issues and pull requests are not read here. Access to the SDK, its documentation and support goes through your **DevLab account**: https://devlab.neurologyca.com/

English · [Español](README.es.md)

# @neurologyca/capture

An embeddable SDK that brings Neurologyca's **Engine 2.0** capture into an integrator's page.
It records a person with their webcam **following the steps of a protocol**, sends the biometric
landmarks to the Engine and returns the **HCIs** (and, when the Engine can, an interpretation).

The Engine credential (`apiKey`) **never reaches the browser**: the integrator's backend holds it,
acts as the proxy and adds the token itself. With the proxy of `@neurologyca/capture-server`
(`createEngineProxy`), the browser **does not receive a token either**: clients are created without `getToken`.
The integration is programmatic: there is no ready-made component, the interface is yours.

> **This package speaks Engine 2.0 only.** The Engine 1.5 client (`createNeuroClient`, `createCapture`,
> `EngineSession`, `siteKeyTokenProvider`, the `v1` bundle) was retired, and none of those symbols
> exists in the package.

Use requires a Neurologyca account: the Engine credential, the protocols and the taxonomy identifiers come with it.
License: proprietary — see `LICENSE`.

---

## 1 · Start here

Three modes, and the integration guide tells them from end to end:

- **Live:** the page creates `createProtocolClient` without `getToken` and the frames go to the Engine, through your
  proxy, while the person is in front of the camera (guide §3).
- **Recording with upload:** the phone records with `createRecordingClient` (MP4/H.264 only) and uploads with
  `uploadRecording` to your backend's receiver (guide §4).
- **Server-side processing:** a processor service replays the recording against the Engine and notifies your backend
  with a signed webhook (guide §5). Two variants. **With Neurologyca's service** (the default where your DevLab offers it)
  you deploy nothing: the DevLab console gives `PROCESSOR_URL` and the service's outbound IP, and `PROCESSOR_API_KEY`
  and `PROCESSOR_SECRET` (your organisation's admin team reveals them; «Include my key and the processor credentials», in the recording starter's
  zip, puts the current pair in from any active team; it is one pair per organisation); your backend exposes three
  public HTTPS routes (the video, the token and the webhook), and every `submit` carries that capture's `taxonomy`,
  `language` and `transcribeSteps`. Until the data processing agreement (DPA) is signed, use it only for tests with people who have consented. **Self-hosted** (coming later): you will be able to receive the processor (a container image) and its
  hosting guide to run it on your own servers; then the three routes go on an internal listener.

⚠️ **Consent is yours, and it comes before the call.** The SDK opens the camera —and the microphone if there is
transcription (when recording, always)— when your code calls `captureProtocol` (or `captureBaseline`, or `calibrateGaze` or `watchQuality`, which open only the camera). Collect
consent **before**, and make that call only from a gesture of the person, after they have accepted
(the privacy guide, §8).

⚠️ **The camera only opens in a secure context:** serve the page over `https://` (or from `http://localhost`). Over
`http://` with an IP, `captureProtocol` rejects with a `TypeError`; `classifyMediaError(e)` reads it as
`'insecure-context'`. To try it on a phone, use an HTTPS tunnel.

There are three pieces: the page, a public configuration and the backend.

### `index.html` — the page

```html
<script src="/capture.global.js"></script>
<button id="start">Start</button>

<script>
  const { createProtocolClient, defineTenantConfig } = window.NeuroCapture
  // Wire this click only once the person has consented (privacy guide, §8): captureProtocol opens the camera.
  document.getElementById('start').addEventListener('click', async () => {
    const tenant = defineTenantConfig(await (await fetch('/neuro.config.json')).json())
    const client = createProtocolClient({
      tenant,                                     // no getToken: your proxy adds the token
      onInterpretation: (i) => console.log(i.interpretation),
      onError: (e) => console.error(e.code, e.message),
    })
    const session = await client.captureProtocol({
      userProtocolId: '{{userProtocolId}}',
      protocolMechanicId: '{{protocolMechanicId}}',
      source: { type: 'webcam' },
    })
    for (const step of session.plan.steps) await session.step(step.order).run({ durationMs: 30_000 })
    const outcome = await session.stop()          // { status, hcis, hcisByStep, frameCount, interpretation }
    console.log(outcome.status, outcome.hcis)
  })
</script>
```

The bundle registers nothing when it loads: it puts the package's API on `window.NeuroCapture`. Nothing touches
the network or the camera until the person presses your button. The interface (what is shown in each step, how long
it lasts, the consent) is yours; `describeStep(step)` gives you what the Engine says about each step, and
`session.stepTiming()`, how long the step has been open against the Engine's minimum and maximum, which the SDK
compares with the real duration (`stepDurations`, the options guide, §1.13). What a capture page usually needs
around it (screen kept on, a warning on close, camera failures, portrait, `POSITION_RESERVED`) is in
`@neurologyca/capture/helpers`, with no interface (guide §4.2).
To **record on the phone and upload later** (`createRecordingClient`, `uploadRecording`,
`listPendingRecordings`, `abandonUpload`), the whole loop, executed by the tests, is in
the integration guide, §4.1.

`{{userProtocolId}}` and `{{protocolMechanicId}}` are **rendered by your backend**. The first one comes back from
the enrolment (§3); the second one is read from `GET /user-protocols/{userProtocolId}` —
`admin.getNextPosition()` of the server package gives it to you —
see the integration guide, "Where the `protocolMechanicId` comes from".

> **The bundle, from a CDN or from your origin.** `capture.global.js` is the package's `dist/capture.global.js`
> (the `./global` entry). The package is public on npmjs.com, so unpkg and jsDelivr serve it:
> `https://cdn.jsdelivr.net/npm/@neurologyca/capture@<version>/dist/capture.global.js`. **Pin the exact version** in
> that URL: without one, every release reaches your page without you deploying anything. You can also copy the file
> to your own origin, as the page above does (`/capture.global.js`).

> **MediaPipe is not a dependency of this package, and do not install it "just in case".** The vision files are
> downloaded **by kodec at run time** from `cdn.jsdelivr.net`, with the version kodec pins; nobody imports it, so it
> is not in `dependencies`. If you need to serve them from your origin (a strict CSP, a deployment with no internet
> egress), use `kodec.visionUrl` and `kodec.wasmUrl`, and then you do install and serve the files yourself; the speech
> recogniser's, with `transcribe.selfHost`. The origins needed with the default configuration are in
> the privacy guide, §5.

### `neuro.config.json` — the taxonomy, public

Without this file the capture **does not start**: `createProtocolClient` demands `taxonomy.contextId`, and without
it the Engine would resolve the target from a sentence, silently and with a 200.

```json
{
  "engineBaseUrl": "/engine",
  "taxonomy": {
    "contextId": "your_context_id",
    "hciId": "your_hci_id",
    "subcontextByMechanic": {
      "MECHANIC_A": "your_subcontext_a",
      "MECHANIC_B": "your_subcontext_b"
    }
  }
}
```

It is **public by construction**: it travels to the browser. It never carries credentials —
`defineTenantConfig()` tries to detect secret-looking keys and JWT-looking values and
throws, but that is a safety net, not a guarantee. The identifiers above are placeholders;
**yours arrive with the configuration your integration is delivered
with**, and whoever administers your tenant sets them. Shortcut: `admin.listProtocolLibrary()`
already returns `group.contextId` and `group.targetConstellationHciId` for each protocol — either can come back
`null`, and then ask whoever administers your tenant for them. ⚠️ The SDK cannot check them
before capturing: a typo shows up afterwards, as a 422 from `/analyze`.

`subcontextByMechanic` exists because the subcontext depends on the **mechanic**, and getting it wrong does not
fail: it produces an analysis with the wrong scope and a 200.

### The backend — the Engine proxy

Your backend mounts the proxy of `@neurologyca/capture-server`: it opens only the routes the browser
needs, checks on every request that the ids belong to the caller, and adds the Engine token itself.
The browser sees neither the credential nor a token. It is the block of
the integration guide, §2.1, as is:

```ts runnable
import { createTokenSource, createEngineProxy, ownsAll } from '@neurologyca/capture-server'
import { toNodeListener } from '@neurologyca/capture-server/node'

// Your session and your permissions: yours (a cookie, a database…). Declared here only.
declare function mySession(req: Request): Promise<{ externalId: string } | null>
declare function ownsProtocol(externalId: string, userProtocolId: string, protocolMechanicId: string | null): Promise<boolean>

// The apiKey lives HERE and only here. One mint per hour for the whole backend: share this TokenSource.
const tokens = createTokenSource({ baseUrl: process.env.ENGINE_BASE!, apiKey: process.env.ENGINE_API_KEY! })
const engine = toNodeListener(createEngineProxy({
  baseUrl: process.env.ENGINE_BASE!, tokens, mountPath: '/engine',
  // Required. ownsAll checks EVERY id the route carries: userProtocolId, protocolMechanicId and userId.
  authorize: async (req, route) => {
    const me = await mySession(req)
    return me !== null && ownsAll(route, {
      userProtocol: async (up, pm) => ownsProtocol(me.externalId, up, pm),
      user: async (userId) => userId === me.externalId,
    })
  },
}))
// In your Node HTTP server, BEFORE any body parser (after one, the listener answers 500 E_BODY_CONSUMED):
//   if (req.url?.startsWith('/engine/')) return engine(req, res)
```

`ENGINE_BASE` is the absolute Engine URL, **`https:` unless it points at loopback** (`localhost` exactly,
`127.0.0.0/8` or `[::1]`), **without credentials, query or fragment**: anything else is refused at construction (a
`TypeError` that does not repeat it). The browser refuses a `baseUrl` with credentials the same way.
Each token mint is bounded at 20 s; past that, `E_MINT_TIMEOUT` (and the next request mints again). To record, the
backend also mounts the upload receiver (`createUploadReceiver`): the proxy and the receiver are in the integration
guide, §2.1 and §2.4, with their HTTP contracts in §2.7. The routes the proxy opens are those of its §3.3, "What goes
through the proxy, and why".

> **`getToken` still exists, optional, for whoever does not use this proxy**, with a warning: what is
> minted for the browser is a developer token of your tenant, which can call the Engine
> directly. That path is in the integration guide, §2.9.

---

## 2 · Fine control: `createProtocolClient`

With a bundler, the package is installed and used from JavaScript: your own interface, a `MediaStream`
you already have, and you decide when each step starts and ends.

```bash
npm install @neurologyca/capture
```

It installs from npmjs.com, with no token and no registry configuration. `@neurologyca/kodec`, the codec that runs
the capture on the device, comes in as a dependency.

```ts runnable
import { createProtocolClient } from '@neurologyca/capture'

const client = createProtocolClient({
  baseUrl: '/engine',                                   // your proxy, not the Engine host; no getToken
  taxonomy: { contextId: 'your_context_id' },           // required
  onStatus: (s) => console.log(s.status, s.stepOrder),
  onResult: (r) => console.log(r.hcis, r.frameCount),
  onInterpretation: (i) => console.log(i.interpretation),
  onWarning: (w) => console.warn(w.code, w.message),
  onError: (e) => console.error(e.code, e.message, e.recoverable),
})
```

And the capture, step by step:

```ts
// Only from the person's gesture, after consent (privacy guide, §8): this call opens the camera.
const session = await client.captureProtocol({
  userProtocolId,
  protocolMechanicId,
  source: { type: 'webcam' },          // or { type: 'stream', stream } / { type: 'video', el }
})

for (const planStep of session.plan.steps) {
  await session.step(planStep.order).run({ durationMs: 30_000 })
  // if the step has several media and you choose which one to show: run({ durationMs, mediaPid })
}
const outcome = await session.stop()   // closes, waits for the results and asks for the analysis
```

`session.step(n)` can also be opened and closed by hand (`start()` / `end()`) when the one who decides is the
person and not a timer. `client` also exposes `getProtocolState()`, `retrieveResults()`,
`analyze()` and `getBaselineInfo()`.

**Before anything else, ask whether capturing is possible:** `getProtocolState(userProtocolId)` answers in one
call whether this person can record today and, if not, why and until when — cadence, a dirty session or a
finished protocol. Do it before opening the camera.

**Loading the models before Start, and keeping them:** `client.prepare()` loads the face (and, if you ask, the
speech) while the person does something else, and the next `captureProtocol()` adopts it; `client.release()` gives it
back. With `createProtocolClient({ …, keepPrepared: true })` (off by default, live only) what each capture and each
baseline loaded stays loaded for the next one, so there is no need to prepare again between captures: it costs the
memory of those models until `client.release()` or the page goes away, so call `client.release()` when the screen
goes away in every client with the option. On Safari and iOS only the face is kept. The detail is in the
integration guide and in the options reference.

The whole public surface —types, error classes, the transcription seam, the kodec
settings— is in the package's type declarations (`dist/index.d.ts`), which are the only reliable source of
names of this package.

---

## 3 · The server half: `@neurologyca/capture-server`

Creating the user and enrolling them in a protocol is administration, and that goes with the `apiKey`: your
backend does it, never the browser.

```bash
npm install @neurologyca/capture-server
```

```ts runnable
import { createEngineAdmin } from '@neurologyca/capture-server'

const admin = createEngineAdmin({ baseUrl: process.env.ENGINE_BASE!, apiKey: process.env.ENGINE_API_KEY! })
```

```ts
const user = await admin.createUser({ role: 'role_1' })   // the role is a NAME, and optional
const { userProtocolId } = await admin.enrol(user.externalId, protocolPid)
```

`protocolPid` is the protocol's **public uuid** and comes from the catalogue
(`admin.listProtocolLibrary()`, field `pid`). The Engine does not accept the catalogue's
numeric id: it refuses it with a 400 that names it. The `protocolMechanicId` that the
capture also needs is given to you by **`admin.getNextPosition(userProtocolId)`**, together with the `order`
and the mechanic's name — see the integration guide, "Where the `protocolMechanicId` comes from".

The guide to this half —the proxy, the upload receiver, the processor and the administration— is §2 of the
integration guide; users, enrolment, results, the inventory of its surface and what this separation does **not**
protect, in **the README of `@neurologyca/capture-server`**.

---

## 4 · Transcription

> **Transcription and minification.** With the kodec this package brings, minifying no longer breaks
> transcription. Only if you force a kodec from 2.1.0 to 4.0.1 (or, with webpack, one older than 4.2.2),
> read the guide "Transcription and bundlers".

It is **off** unless you ask for it, and that is not a design whim: turning it on opens the microphone and
downloads ~145 MB of recogniser onto the device of whoever is in front of it. When it is on, the
SDK attaches the transcript as `speech` in the last batch, and the Engine folds it into `context_text`
for the interpretation.

And it can turn itself off: video takes priority, so if kodec detects that transcribing is costing the capture
on that device, it turns transcription off and keeps the video. It
reaches you through `onWarning` with the reason in `blocker`, and of the five possible reasons **only one is
lifted**. How to find out and how to offer the retry without erasing a real reading, in
the integration guide, §7.5.

The SDK **has no recogniser of its own**: speech is the responsibility of
`@neurologyca/kodec`, which already owns the microphone. What is left
is the seam: `makeKodecStt` to use kodec's, or any `SttProvider` of yours.

---

## 5 · What does not work today, said out loud

- **There is no credential rotation.** Neither this package nor the server one has a method to
  rotate the `apiKey` or to revoke a token already minted. It is rotated outside the SDK.
- **A developer token also authorises administration.** Behind
  the `capture-server` proxy the browser has none; without it (`getToken`), the one you hand over can administer
  your tenant, and the split into two packages protects against mistakes, not against an attacker. That is why it
  matters which routes your proxy opens — and why the guide's table marks which ones **not** to open.
- **The Engine's OpenAPI does not match the server in several places.** The SDK follows what the server answers;
  where the two disagree, the server wins.

---

## 6 · Where to go next

The guides travel inside this package, in its `docs` folder, each in English and in Spanish:

- **The integration guide** (`INTEGRATION.md`, `INTEGRATION.es.md`): the three modes, the server (proxy, receiver, processor), the
  client, **the proxy's route table** and **the error table**.
- **The privacy guide** (`PRIVACY.md`, `PRIVACY.es.md`): **what your processing register needs**: what kind of data it is
  (special-category biometric), what leaves the device, consent, the right to erasure (a **physical and
  irreversible** deletion), and the telemetry you have.
- **"Transcription and bundlers"** (`TRANSCRIPTION-AND-BUNDLERS.md`, `TRANSCRIPTION-AND-BUNDLERS.es.md`): transcription and your minifier.
- **The SDK options** (`SDK-OPTIONS.md`, `SDK-OPTIONS.es.md`): **every option**, one by one: what it does, its default value and
  **what turning it on costs**.
- **The README of `@neurologyca/capture-server`:** the server half, its installation and the inventory of its surface.

The reference examples, live and record, show a whole page and backend for each mode. Neurologyca supplies them with
the integration.
