English · [Español](INTEGRATION.es.md)

# Integrating `@neurologyca/capture` (Engine 2.0)

The integration guide for `@neurologyca/capture` (browser) and `@neurologyca/capture-server` (server). It covers the
three capture modes, end to end, with the package's programmatic API.

## 1 · What this is: three modes and who does what

### 1.1 · The three modes

```
 MODE 1 · LIVE
   browser ── createProtocolClient (no getToken) ──▶ /engine/*  (capture-server proxy, adds its token) ──▶ Engine

 MODE 2 · RECORDING
   phone ── createRecordingClient ──▶ /engine/* (proxy: plan, sessions, reservation, end notice)
        └── uploadRecording ────────▶ /uploads/* (capture-server receiver) ──▶ storage

 MODE 3 · SERVER-SIDE PROCESSING (Neurologyca's service by default, or self-hosted)
   storage ── signed URL (receiver.mediaHandler, or an S3/GCS presigned one) ──▶ processor ──▶ Engine
   backend ── processor.submit (POST /jobs: taxonomy, language, transcribeSteps) ──▶ processor
   processor ── signed POST (tokenUrl) ──▶ backend   (Engine token for the replay)
   processor ── signed webhook ──────────▶ backend   (the job's outcome)
   Neurologyca's service: the video, tokenUrl and the webhook are PUBLIC HTTPS routes of your backend.
   Self-hosted: the same three routes on an internal listener, not published.
```

In all three:
- **you never decide how the Engine is spoken to** (routes, headers, retries, reservations, releases): the SDK and
  `capture-server` do that;
- **you always decide the interface and what each step means** (with the data `describeStep` gives);
- **the Engine credential is never in the browser, and behind the proxy there is no token either**: the browser talks
  to your origin, and your backend adds the token.

> 🔴 **Before capturing anyone: [`PRIVACY.md`](PRIVACY.md).** This is **special-category
> biometric data**, and that document is the inventory your record of processing needs: what
> leaves the device, that the audio is captured **raw**, that the **verbatim** transcript goes into
> an LLM prompt, the ~145 MB that transcription downloads from a third-party CDN, what is left
> written on the person's device, and **what the right to erasure deletes —physically and with no
> way back**. It also carries the telemetry section: what to look at in `SessionReport` when something goes
> wrong.

### 1.2 · What you decide and what the SDK decides

| Matter | You | SDK / `capture-server` |
|---|---|---|
| How everything looks (screens, interface texts, language) | ✔ | — |
| Collecting consent **before** `captureProtocol`/`captureBaseline`/`calibrateGaze`/`watchQuality`, and calling them only from a gesture of the person | ✔ ([`PRIVACY.md` §8](PRIVACY.md#8--consent)) | — (it opens the camera in that call, and the microphone when it applies; `calibrateGaze` and `watchQuality` only the camera) |
| How long a step lasts when the Engine does not say | ✔ | — |
| Who closes a step (a cap, a button, a video) | ✔, with `responseClock` as data | — |
| Checking each step's duration against the Engine's minimum and maximum | — | ✔ (`stepDurations`, §6) |
| Which text is shown when there are several, and declaring it (`mediaPid`) | ✔ | rejects a `mediaPid` that is not the step's |
| What is said in a step with no text | ✔ | — |
| Whether the person can redo, and what happens on a 409 | ✔, with `ConflictDetail` | translates the 409 into a single shape |
| Engine routes, validation, headers, correlation, `reAnalyze` | — | ✔ (proxy) |
| Token: minting, caching, injecting | — | ✔ |
| Authenticating your user in front of the proxy and the receiver | ✔ (`authorize`) | refuses to be built without it |
| Which ids each user may touch | ✔ (`authorize` with `ownsAll`, `checkManifest`) | reads the ids from the route or the parsed body; requires `checkManifest` and both of `ownsAll`'s checks |
| Session cookie with `SameSite=Lax` or `Strict` | ✔ | rejects a `Content-Type` and a `Sec-Fetch-Site` that do not fit |
| Making `onComplete` idempotent per `captureId`, and retrying what was not notified | ✔ (`notify`, `pendingNotifications`) | serialises per `captureId`; the phone retries the 503 |
| Retries, resumption and chunk size | — | ✔ (the size, from the storage) |
| When the local copy is deleted | — | ✔ (after the 200 of `complete`) |
| Which pending recordings to upload on a shared device | ✔ (filter by user) | the receiver rejects other people's before the first byte |
| Warning before closing and keeping the screen on | call it, and decide when | ✔ (`guardUnload`, `keepScreenOn`, §4.2) |
| Asking for persistent storage | ✔ (`navigator.storage.persist()`, one line) | — |
| Where the recording is stored (disk, S3, GCS) | ✔ (`UploadStorage`) | local disk by default |
| Retention of what was committed, and calling `sweep()` | ✔ | defines what counts as abandoned |
| When to send to the processor and what to do with each `errorCode` | ✔ (with the guide's table) | — |
| The reservation in the Engine, its consumption and its release after a definitive failure | — | ✔ (SDK and processor) |
| `triggerAnalysis`, `sleepBand`, your own `captureId` | ✔ (today's options) | — |

### 1.3 · Install

For the browser there are two ways, and they do not do the same thing:

**(a) The bundle, with no `npm install`.** `dist/capture.global.js` puts the package's API on
`window.NeuroCapture` and registers nothing else when it loads. Copy it to your own origin and serve it:

```html
<script src="/capture.global.js"></script>
```

It exposes the same surface as the package, on purpose: whoever starts
with the `<script>` and later moves to a bundler does not have to relearn a single name.

> The package is public on npmjs.com, so unpkg and jsDelivr can also serve `dist/capture.global.js`. Serving it from
> your own origin lets you pin the version and not depend on a third party.

**(b) The npm package**, if you use a bundler. It installs from npmjs.com, with no token or registry configuration (it
brings `@neurologyca/kodec` as a dependency):

```bash
npm install @neurologyca/capture
```

Importing the package **registers nothing** and has no side effects on load (`"sideEffects": false`). The integration
is the programmatic path (`createProtocolClient`, `createRecordingClient`), and the bundle exposes all of it under
`window.NeuroCapture`.

Bundling and minifying the SDK with transcription no longer breaks it: kodec **4.0.2** fixed it, and this package depends on
kodec 5. [`TRANSCRIPTION-AND-BUNDLERS.md`](TRANSCRIPTION-AND-BUNDLERS.md) §6 explains who still needs its remedies: a kodec
version older than 4.0.2. With **webpack** (Next.js included), kodec must be **4.2.2 or later**: in earlier ones, webpack
replaces the `import()` kodec loads MediaPipe with by an empty module, the build passes with the warning «Critical
dependency: the request of a dependency is an expression», and `init()` fails at run time, before the camera opens,
with «Cannot find module 'https://…'».

**(c) In your backend, `@neurologyca/capture-server`** (`npm install @neurologyca/capture-server`). It goes on the
server only: imported into a browser bundle, its `browser` entry throws when the browser evaluates it, that is, **when
the page loads**. The bundler packs it without complaint: the error only shows up when somebody opens that page.

## 2 · The server (`@neurologyca/capture-server`)

Zero runtime dependencies; Node ≥ 22.12 (`engines`), and the main entry also runs on Workers
(`exports["."]` publishes `workerd`/`worker`). Each piece is a WHATWG handler `(Request) => Promise<Response>` that
**refuses to be built without its authorisation function** (the webhook, without its secret: the processor's signature
is its authorisation); `toNodeListener` (from `@neurologyca/capture-server/node`) mounts it on `node:http`, Express or
NestJS. Each piece is also an **HTTP contract** (§2.7): a backend in Python or Go implements it by reading that
section's blocks.

**This is the recommended path, and the official one:** the browser creates its clients **without `getToken`**, with
`baseUrl: '/engine'`, and this section's proxy adds the Engine token to every request. The browser receives
none. `getToken` still exists, optional, only for whoever does not use this proxy (§2.9).

### 2.1 · The common part: the token and the Engine proxy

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

`createTokenSource` mints with `POST {ENGINE}/token` and keeps the token until 60 s before it expires
(`refreshMarginMs`), with a single mint in flight; several 401s on the same token cost a single mint. A 429
from `/token` is `EngineAdminError('E_RATE_LIMITED')`, and the proxy answers it 503 `E_RATE_LIMITED` with `Retry-After`.
**A mint has a cap**:reading the shared cache, `POST /token` and its body, together, have
`TOKEN_MINT_TIMEOUT_MS` (20 s; `mintTimeoutMs` changes it, and it must stay below the 30 s the proxy waits
for a token, or the constructor throws). Past it, the mint is aborted, everyone waiting on that mint receives
`EngineAdminError('E_MINT_TIMEOUT')` (the proxy and the token handlers answer 502 `E_ENGINE`) and the mint is
discarded: the next request mints again, it is not left waiting on a hung one, and the discarded one no longer writes to
the shared cache even if it finishes later. The cache has its own, shorter cap (`TOKEN_CACHE_TIMEOUT_MS`, 2 s): a
cache that does not answer is skipped (the mint goes ahead without it) and is never the cause of an `E_MINT_TIMEOUT`. No
error carries the `apiKey`. `ENGINE_BASE` is the Engine's **absolute URL, `https:` unless it points at loopback, with
no credentials, no query and no fragment**. Loopback is `localhost` (exactly that host name), `127.0.0.0/8` and
`[::1]`; a container or LAN name such as `http://engine:8080` is not, and there is no option to allow `http:`: use TLS,
or reach the Engine through loopback. `createTokenSource`, `createEngineProxy`, `createEngineAdmin`, the
`captureToken.baseUrl` of `createProcessorTokenHandler` and `processor.submit` (its `engineBaseUrl`) reject anything
else —an `http:` URL that is not loopback, `user:pass@`, a `?` or a `#` (even an empty one), or a URL that cannot be
parsed, such as `https//…`— with a `TypeError` when they are called, which names the function and the option and does
not repeat the URL: Node's `fetch` would have copied the whole URL, password included, into its error (the browser
package does the same with its `baseUrl`). `buildTenantKit` (its `engineBase`), which only passes the URL on as data,
still accepts `http:`, but neither credentials nor a query or a fragment.

The proxy opens only the 13 routes the SDK uses (`ENGINE_ROUTES`, §2.2), validates each segment and builds the Engine
URL from its template (it never concatenates the one it received), drops the query —except `?captureId=` on `cancel` (a
lower-case uuid; any other value is 400)—, reads the body with a cap
(`maxBodyBytes`, 16 MiB by default) and **authorises and forwards the same object**: `JSON.parse` of the body, rejection
(400) of two top-level keys that match once lower-cased, uuid in lower case, and forwarding of `JSON.stringify` of that
object. On `/analyze` and `/analyze/stream` it forwards **only `{ userProtocolId, protocolMechanicId }`**, the two ids it
authorised, which is exactly what the browser SDK sends: `re_analyze`/`reAnalyze` in any spelling, `audience`, `step`
and any other key never reach the Engine (`step` skips the analysis cache and each new `audience` is a new
generation, both billed to your credential). More than 64
levels of nesting is a 400 (`JSON.stringify` overflows the stack before `JSON.parse` does). The Engine binds a body
with two spellings to the **last** occurrence of the key, case-insensitively in ASCII and after decoding the
escapes (`UserProtocolId` counts as `UserProtocolId`); a full-width `U` does not bind. Without the proxy, a body
with `userProtocolId` A and `UserProtocolId` B would be authorised by looking at A and the Engine would bind it to B.
The proxy does not depend on that: it always rejects and re-serialises.

**Where to host the proxy: the body cap.** The SDK cuts each packet of frames at **3,000,000 bytes** at most (and 300
frames); a real frame weighs ~19.7 KB. So your proxy, `capture-server` or any other, must accept **at least 4.5 MB**
per request. Mind the default caps of whatever you put in front, which are usually smaller: nginx
`client_max_body_size` 1 MiB, Express `body-parser` 100 KB, Next.js (Pages) API routes 1 MB, Vercel functions 4.5 MB,
AWS Lambda 6 MB. A body too large comes back as a **413**, and the SDK treats it as a final failure of the packet
(`E_UPLOAD_FAILED`, §7.1) **on the first attempt**: the session is lost. A cap large enough does not fix a slow
uplink: at 30 fps the camera produces about 4.8 Mbps, and a link below that piles frames up until the oldest are
dropped (`backpressure`) or until a packet does not arrive within `requestTimeoutMs` (15 s per attempt). The
**replay** (`replayRecording`) cuts only by number of frames, so whatever receives its packets —the Engine, or, with a
processor you host, a proxy if you point `engineBaseUrl` at one— must accept **at least 10 MB** per request.

**Landmarks and blendshapes travel with 9 significant digits**, not the 16-17 JavaScript writes a `float32` with:
`0.4906230866909027` goes as `0.490623087`. Nine digits read back as exactly the same `float32`, and the Engine reads
them as `float`, so what it stores does not change. If your proxy rewrites the body in another language, do not read
those numbers as `double` and write them back with more digits: the Engine would not use them, but they would travel
again.

**A 401 from the Engine on `/analyze` and `/analyze/stream` is not retried** and arrives as is: it may come from the
interpretation service, not from your token, and the SDK's message does not tell them apart. On the other routes, a
401 makes the proxy discard that token, mint again and retry **once**; a second 401 reaches the browser. The Engine's
token 401s carry `WWW-Authenticate: Bearer` (with `error="invalid_token"` when there was a token); the interpretation
service's probably arrives without it. Today the proxy does not use that difference.

The client's `analyzeTimeoutMs` has no upper bound in the SDK (only a floor), but behind the proxy the effective ceiling
is **300 s** on `/analyze` (`ANALYZE_TIMEOUT_MS`), 120 s on the normal routes (`PROXY_TIMEOUT_MS`) and none on
`/stream/*` and `/analyze/stream`.`proxyTimeoutMs(route)` says which one applies to each.

**The correlation (`X-Correlation-Id`) survives the proxy in both directions.** The proxy forwards it to the Engine
as it arrives from the browser, returns it with the response, exposes it (`access-control-expose-headers: X-Correlation-Id, Retry-After`) and, with `cors`, admits it in the preflight (`access-control-allow-headers: content-type, x-correlation-id`). The Engine only READS it on `/analyze`, `/analyze/stream` and `/analyze/lite`, and this SDK only sends it on the first two: it covers the analysis, not
the capture. Reading it back is the only way to know that the Engine replaced the id you sent with one of its own,
silently and with a 200 (`onWarning({ code: 'correlation.replaced' })`, [§7.4](#74--warnings)). If
you proxy by hand, what you have to forward is in [§2.9](#29--without-capture-server-the-previous-path).

### 2.2 · Which ids each route carries, and `ownsAll`

| # | `name` | Method and route | `up` | `pm` | `userId` | From | Body |
|---|---|---|---|---|---|---|---|
| 1 | `protocol` | `GET /user-protocols/{up}` | ✔ | — | — | route | — |
| 2 | `plan` | `GET /user-protocols/{up}/mechanics/{pm}` | ✔ | ✔ | — | route | — |
| 3 | `sessions` | `GET /user-protocols/{up}/{pm}/sessions` | ✔ | ✔ | — | route | — |
| 4 | `baseline-get` | `GET /users/{userId}/baseline` | — | — | ✔ | route | — |
| 5 | `baseline-post` | `POST /users/{userId}/baseline` | — | — | ✔ | route | JSON |
| 6 | `stream` | `GET /stream/{up}` | ✔ | — | — | route | — |
| 7 | `context` | `POST /user-protocols/{up}/{pm}/context` | ✔ | ✔ | — | route | JSON |
| 8 | `query` | `PATCH /user-protocols/{up}/{pm}/query` | ✔ | ✔ | — | route | JSON |
| 9 | `frames` | `POST /process-kpn-emo` | ✔ | ✔ | — | **body** | JSON |
| 10 | `results` | `GET /results/{up}/{pm}` | ✔ | ✔ | — | route | — |
| 11 | `analyze-stream` | `POST /analyze/stream` | ✔ | ✔ | — | **body** | JSON |
| 12 | `analyze` | `POST /analyze` | ✔ | ✔ | — | **body** | JSON |
| 13 | `cancel` | `POST /user-protocols/{up}/{pm}/cancel` | ✔ | ✔ | — | route | empty, with `Content-Type: application/json` |

(`up` = `userProtocolId`, `pm` = `protocolMechanicId`.) When the browser asks for each one is in [§3.3](#33--what-goes-through-the-proxy-and-why); what not to open,
if you forward by hand, in [§2.9](#29--without-capture-server-the-previous-path).

- `userProtocolId` and `protocolMechanicId` are **lower-case** uuids, in the route and in the body; any other spelling is
  400 `E_BAD_REQUEST`. The Engine binds them as a `Guid`, and an upper-case uuid is the same one for it and a different
  one for your database.
- `userId` is your `externalId`, and the proxy only accepts `^[A-Za-z0-9_-]{1,128}$` after decoding. **An `externalId`
  with `.`, `@` or `+` (an email) gets a 404 `E_ROUTE_NOT_ALLOWED`** on the baseline routes, even though the SDK
  encodes it correctly: use opaque identifiers.
- `ownsAll(route, { userProtocol, user })` returns `true` only if **every** id in the route passes its check;
  both checks are required by the type, so that nobody forgets `userId`.
- `/analyze` requires both ids. The analysis of the whole protocol (with no `protocolMechanicId`) does not go through the
  proxy: it is requested from the backend with `createEngineAdmin` (§2.10).

### 2.3 · The browser session: cookie, origins and the 401

With no token in the browser, the session is **your cookie**, and the proxy and the receiver protect it against requests
from other sites like this:
- **The cookie, with `SameSite=Lax` or `Strict`.** A form on another site cannot send `Content-Type: application/json` without a preflight, and the proxy requires that type on every `POST`/`PATCH` (415 otherwise); the receiver requires
  `application/json` (start), `application/octet-stream` (chunks), `application/json` with `{}` or `X-Neuro-Upload: 1`
  (`complete`), and the abandon route is a `DELETE`: all of them force a preflight from another origin.
- **`Sec-Fetch-Site: cross-site`** with no `Origin`, or with an `Origin` outside `cors.origins`, is 403 `E_FORBIDDEN`. A
  browser that does not send that header only has the two defences above.
- **Another origin (`cors`)**: with `cors.credentials` from another **site** (another registrable domain, such as
  `*.run.app`), the cookie needs `SameSite=None; Secure`; from a subdomain of the **same** site (page on `app.x.com`,
  proxy on `api.x.com`) `SameSite=Lax` with `Domain=x.com` is enough. Either way the defence rests on the
  type, `X-Neuro-Upload` and `Sec-Fetch-Site`. `cors.origins` does not admit `"null"` or `"*"`, and each entry must be
  exactly one origin.
- **The two halves of another origin.** The browser only sends the cookie to another origin when the request asks for
  it, so with the proxy on another origin both are needed: `cors: { origins: ['https://app.example'], credentials: true }`
  on the proxy and `credentials: 'include'` on the client (`createProtocolClient`, `createRecordingClient`;
  `uploadRecording` and `urlTokenProvider` have it too, under the same name). Without the client's, the cookie does not
  travel, `authorize` sees no session and everything is 403 `E_FORBIDDEN`. ⚠️ **The browser only sends the cookies
  that are valid for the proxy's host**: a cookie of `app.x.com` only does not travel to `api.x.com` (give it
  `Domain=x.com`), and from another **site** the cookie is a third-party one, which Safari/iOS blocks by default and
  other browsers in private mode: in that case, serve the proxy under your own domain so it is the same site. This
  takes nothing out of the server: what
  travels is **your** site's session, the one `authorize` needs; the Engine's credential never leaves your backend. If
  you can serve the proxy on the **same** origin (a rewrite), neither is needed. Behind the proxy do not pass
  `getToken`: the proxy puts its own token, and from another origin the `authorization` header does not pass the
  proxy's preflight (it accepts only `content-type` and `x-correlation-id`, plus whatever you add in `cors.headers`).
- **The proxy does not answer 401.** Its `authorize` returns a boolean: anything other than `true` is 403
  `E_FORBIDDEN`. If you want a «no session» 401, answer it **before** the proxy, in your own router. The
  receiver does give one: its `authorize` returns the subject, and `null` is 401 `E_UNAUTHORIZED`.
- **A 500 given by the listener itself loses the CORS headers** (`toNodeListener`, when a handler throws or Node
  rejects a header while writing it): a browser on another origin will see it as a network error, not as a 500. This
  package's handlers do not throw: they answer their own 500. The receiver's carries CORS; the proxy's last resort (an
  exception outside `authorize`, which no known path produces) goes out without CORS, like the listener's.

### 2.4 · The upload receiver

```ts runnable
import { createUploadReceiver } from '@neurologyca/capture-server'
import { toNodeListener, localDiskStorage } from '@neurologyca/capture-server/node'

declare function mySession(req: Request): Promise<{ externalId: string } | null>
declare function ownsProtocol(externalId: string, userProtocolId: string, protocolMechanicId: string | null): Promise<boolean>
declare function submit(captureId: string): Promise<void>        // §2.5: idempotent per captureId

const receiver = createUploadReceiver({
  mountPath: '/uploads',
  // A directory private to this service's account, on a local disk with hard links (NTFS, ext4, APFS).
  storage: localDiskStorage({ dir: '/var/recordings' }),
  urlSecret: process.env.UPLOAD_URL_SECRET!,                       // >= 32 characters, NOT the processor's secret
  authorize: async (req) => (await mySession(req))?.externalId ?? null,
  // Required: may this person upload a capture for this pair? Runs before the first byte.
  checkManifest: async (externalId, m) => ownsProtocol(externalId, m.userProtocolId, m.protocolMechanicId),
  onComplete: async (e) => submit(e.captureId),
  onError: (err, ctx) => console.error('receiver', ctx.piece, ctx.route ?? '', ctx.captureId ?? '', err),
})
const uploads = toNodeListener(receiver.handler)                  // PUBLIC listener: /uploads/*
// receiver.mediaHandler goes on its OWN route, never here (§2.5).
// From your scheduler, e.g. once an hour: await receiver.sweep()
```

`receiver.handler` serves the five public routes of `uploadRecording` under `mountPath`: reading the state (`GET /{captureId}`), starting (`POST /{captureId}`, with the size, the `mimeType` and the manifest), sending a chunk (`POST /{captureId}/parts?offset=n`), committing (`POST /{captureId}/complete`, which stores and calls `onComplete`) and abandoning
an uncommitted upload (`DELETE /{captureId}`). The missing one, the video (route 5 of §2.7), is
`receiver.mediaHandler` and never goes on this listener: it goes on its own route (§2.5). Each route, with its responses, in §2.7. What is released, by whom and when:

| What | Who | When |
|---|---|---|
| The local copy (IndexedDB) | `uploadRecording`, with `rec.release()` | After the 200 of `complete` (stored **and** notified) or a 410 (already processed and deleted). Never before |
| The reservation of the position in the Engine (with `recording.reserve`) | **Never the browser after an upload.** The processor's replay consumes it (same `captureId`); after a definitive failure the processor releases it with `releaseOwnReservation`; otherwise the Engine expires it (72 h after the end notice) | — |
| The receiver's committed files | The backend, with `receiver.remove(captureId)` | After the `interpreting` or the `succeeded` webhook, whichever comes first (§5.1), or by its retention policy |
| The receiver's half-done uploads | The receiver with `sweep()`, or the owner with `abandonUpload` | After `abandonedAfterMs` untouched, or when the owner asks |

What is worth knowing before deploying it:
- **`checkManifest` runs on the start route, before the first byte**, and again if the same subject repeats the
  start. But the phone resumes with `GET` and keeps sending chunks: **it almost never repeats the start**, so a pair
  revoked after the start is not checked again on the chunks or on `complete`. The backstop is your
  `tokenUrl` `authorize` (§2.5): have it check the pair with the same rule as `checkManifest`.
- **`checkManifest` runs under its capture's lock**, bounded by `checkManifestTimeoutMs` (10 s): past it, 503
  `E_BUSY` and nothing is created. Make it answer fast.
- **The `maxOpenPerSubject` quota (3) only counts uncommitted uploads**: a subject with a valid pair can commit
  uploads without limit, of up to `maxBytes` (1 GiB) each. What bounds it is your `checkManifest` and deleting
  (`receiver.remove`) what has already been processed.
- **A `state.json` that cannot be read never prevents every upload**. With
  `localDiskStorage`, when the quota is counted on the start route: one with the `committed` mark counts against
  nobody; one without it counts as **one** open upload of **every** subject that starts, until the sweep deletes it
  (past `tombstoneTtlMs`) or you delete it with `receiver.remove`. With the default `maxOpenPerSubject` (3) it
  costs one slot; ⚠️ **with `maxOpenPerSubject: 1` it does block** every new upload while it exists (429
  `E_TOO_MANY_OPEN`). Every start that finds it reports it to your `onError` as an `UploadStorageError` with
  `{ piece: 'receiver', route: 'start', captureId }`, and that `captureId` is **the unreadable capture's**, not the new
  one's: that is the one to review or delete.
- **One chunk in flight per capture and process.** A second concurrent chunk of the same capture gets 409
  `E_UPLOAD_CONFLICT` before it is read; the SDK retries it.
- **`onComplete` must be idempotent per `captureId`**: the lock prevents two at once, not two in a row after a
  half-way failure. With the processor it is so on its own: `POST /jobs` is idempotent per `captureId`.
- **You call `sweep()`** (the receiver starts no timers: Workers do not keep them). It deletes the uncommitted uploads
  that have gone `abandonedAfterMs` (72 h) untouched, **with no tombstone**, and skips those whose lease is
  taken. Then it calls the storage's own `sweep`, if it has one. With `localDiskStorage`:
  - it also deletes an upload whose `state.json` cannot be parsed and that does **not** have the `committed` mark, when
    that file is older than `tombstoneTtlMs` and no live lease holds it;
  - it **keeps** one like that which **does** have the mark (its video may be the only copy: the phone already deleted
    its own) and reports it to your `onError` on every sweep, as an `UploadStorageError` with `{ piece: 'receiver', captureId }`:
    review it, or delete it with `receiver.remove`;
  - it keeps a tombstone it cannot read because of an I/O error, and counts a lease it cannot read as live.
  A failure on one capture (an I/O error that persists past the retries, a lock that is not freed) does not stop the
  sweep of the others, neither in the receiver's loop nor in `localDiskStorage`'s own: `sweep()` finishes and then
  rejects with the first error (or an `AggregateError`).
- **`receiver.remove(captureId)` is the GDPR door**: it deletes the upload and, if it was committed, leaves a tombstone
  for `tombstoneTtlMs` (7 days by default, at least 72 h) so that a phone that still has its copy gets a 410
  and releases it instead of uploading it again. ⚠️ **A `remove` that rejects may already have deleted the capture**: if
  the state cannot be read, it deletes anyway with no tombstone and rethrows the error. Read it as «the state
  could not be read», never as «nothing was deleted»; repeating it resolves.
- **`notify` and `markNotified`:** `pendingNotifications()` lists what is committed and not notified, and
  `notify(captureId)` runs `onComplete` again under the lock. They reject with `UploadStateError`, whose `code` tells
  apart «does not exist» (`E_NOT_FOUND`), «deleted» (`E_UPLOAD_GONE`) and «not committed» (`E_NOT_COMMITTED`); `notify`
  of a deleted one resolves doing nothing, so that a retry loop stops there. And `notify` can reject with
  `UploadBusyError('lease')` **after** `onComplete` ran, if the lease expired in the meantime: it is
  idempotent, and the next attempt marks it.
- **`localDiskStorage` scale** (on Windows/NTFS): each `create` reads
  every `state.json` under a global lock; 38 ms with 0 captures stored, 546 ms with 1,000 and 3,767 ms with
  5,000. It serves small deployments on a machine with a local disk. Delete what has been processed, and at scale use
  your own `UploadStorage` with an indexed quota (§2.6). Several processes on the same machine and the same disk are
  covered (positional writes, atomic `rename`, a lease per file); **a network disk (NFS, SMB) is not**.
- **`localDiskStorage`'s file lock frees whoever holds it for more than `maxHoldMs` (10 min)** even if it is still
  alive: there is no *fencing*. An operation on a capture must last well below that. The other residual windows
  require the process to stop (a garbage-collector pause, a suspended laptop).
- **`dir` must be private to the service's account**: the check that a path does not leave `dir` is
  lexical, and a *junction* or a symbolic link with a capture's name inside `dir` would make a deletion go through
  to its target.

### 2.5 · The processor's routes: the video, `tokenUrl` and the webhook

The processor calls your backend on three routes: it downloads the video (the signed URL), asks for the Engine token
(`tokenUrl`) and reports the outcome (`webhookUrl`). Where they live depends on who hosts the processor (§5.1): with
Neurologyca's service, they are **public HTTPS routes**; self-hosted, an internal listener. The block is the same in
both cases; only the origin, `base`, changes.

```ts runnable
import { createProcessorClient, createWebhookHandler, createProcessorTokenHandler, createUploadReceiver, createTokenSource, memoryNonceStore } from '@neurologyca/capture-server'
import { toNodeListener, localDiskStorage } from '@neurologyca/capture-server/node'

declare function mySession(req: Request): Promise<{ externalId: string } | null>
declare function ownsProtocol(externalId: string, userProtocolId: string, protocolMechanicId: string | null): Promise<boolean>
// What you store per job at submit: its jobId AND the pair of its manifest, because the upload (manifest included) is
// deleted at `interpreting` while the job still runs.
type StoredJob = { jobId: string; userProtocolId: string; protocolMechanicId: string }
declare const jobs: {
  set(captureId: string, job: StoredJob): Promise<void>
  // The job submit() stored for this captureId with this jobId, if it has not ended (`interpreting` has not); else null.
  inFlight(captureId: string, jobId: string): Promise<StoredJob | null>
  done(captureId: string, jobId: string): Promise<void>
}

const tokens = createTokenSource({ baseUrl: process.env.ENGINE_BASE!, apiKey: process.env.ENGINE_API_KEY! })
// PROCESSOR_URL, PROCESSOR_API_KEY and PROCESSOR_SECRET: from your DevLab account (guide §5.1), or your own processor's.
const processor = createProcessorClient({ url: process.env.PROCESSOR_URL!, apiKey: process.env.PROCESSOR_API_KEY! })
// Where the processor reaches the three routes below. Neurologyca's service: your PUBLIC HTTPS origin, never localhost.
// Self-hosted: an internal origin, NOT published, on your processor's allowlist (e.g. process.env.INTERNAL_URL).
const base = process.env.PUBLIC_BASE_URL!
const receiver = createUploadReceiver({
  mountPath: '/uploads', storage: localDiskStorage({ dir: '/var/recordings' }), urlSecret: process.env.UPLOAD_URL_SECRET!,
  authorize: async (req) => (await mySession(req))?.externalId ?? null,
  checkManifest: async (externalId, m) => ownsProtocol(externalId, m.userProtocolId, m.protocolMechanicId),
  onComplete: async (e) => submit(e.captureId),
  onError: (err, ctx) => console.error('receiver', ctx.piece, ctx.route ?? '', ctx.captureId ?? '', err),
})
async function submit(captureId: string): Promise<void> {          // idempotent: POST /jobs is, per captureId
  const manifest = await receiver.manifest(captureId) as { userProtocolId: string; protocolMechanicId: string }
  const { jobId } = await processor.submit({
    videoUrl: await receiver.signedUrl(captureId, { baseUrl: `${base}/media` }),
    manifest,
    engineBaseUrl: process.env.ENGINE_BASE!,
    tokenUrl: `${base}/processor/token`, webhookUrl: `${base}/processor/webhook`,
    // THIS capture's parameters. With Neurologyca's service, taxonomy.contextId and language are required.
    taxonomy: { contextId: 'your_context_id' },          // the same taxonomy.contextId as the page's tenant config
    language: 'es',                                      // the session's language
    transcribeSteps: ['respond'],                        // the step types to transcribe; [] = none (absent: none with the service)
    // interimWebhook: false,                            // absent: the client's default (on with Neurologyca's service)
  })
  await jobs.set(captureId, { jobId, userProtocolId: manifest.userProtocolId, protocolMechanicId: manifest.protocolMechanicId })
}
const processorToken = toNodeListener(createProcessorTokenHandler({
  secret: process.env.PROCESSOR_SECRET!, nonces: memoryNonceStore(), tokens,
  // Recommended wherever your Engine offers POST /token/capture: a token scoped to this one capture (§2.5).
  // captureToken: { baseUrl: process.env.ENGINE_BASE! },
  // Without captureToken the token is the tenant's developer token, NOT scoped to this capture: this jobId must be the one submit()
  // returned and still running (`interpreting` included), and the pair must be the one stored for that JOB — never
  // receiver.manifest(): after the `interpreting` notice the upload is gone, and the processor may still renew its
  // token while it waits for the interpretation.
  authorize: async (b) => {
    const j = await jobs.inFlight(b.captureId, b.jobId)
    return j !== null && j.userProtocolId === b.userProtocolId && j.protocolMechanicId === b.protocolMechanicId
  },
}))
const webhook = toNodeListener(createWebhookHandler({
  secret: process.env.PROCESSOR_SECRET!, nonces: memoryNonceStore(),   // its OWN store, not the token handler's
  onEvent: async (e) => {                                              // idempotent per e.deliveryId
    // As tokenUrl: only an event for the job submit() stored, still running, acts. With the processor's secret leaked,
    // a forged webhook would otherwise erase any committed capture.
    // A late `interpreting` (a retried delivery after the terminal event) finds the job ended: it reopens nothing.
    if ((await jobs.inFlight(e.captureId, e.jobId)) === null) return
    if (e.status === 'interpreting') {
      // NOT terminal (sent while interimWebhook is on: by default with Neurologyca's service): the replay is done, so the
      // video goes now. The job stays in flight, so tokenUrl keeps serving it, until `succeeded`.
      await receiver.remove(e.captureId)                               // GDPR; leaves a tombstone
      return
    }
    if (e.status === 'succeeded') {
      // Delete at `interpreting` or at `succeeded`, whichever comes first: the interim notice may be off or lost. A
      // second remove writes nothing. e.interpretation says whether admin.analyze() can read it now (guide §5.1).
      await receiver.remove(e.captureId)
      return jobs.done(e.captureId, e.jobId)
    }
    if (e.errorCode === 'E_VIDEO_URL_EXPIRED') {
      await processor.retry(e.jobId, { videoUrl: await receiver.signedUrl(e.captureId, { baseUrl: `${base}/media` }) })
      return
    }
    // A `failed`, with every other errorCode: the processor's own table (guide §5.3). A failure you will not retry closes
    // the job, so tokenUrl stops issuing tokens for it; keep the capture or remove it by your retention policy.
    if (e.retryable !== true) await jobs.done(e.captureId, e.jobId)
  },
}))
const media = toNodeListener(receiver.mediaHandler)
// Each on its OWN path, never a fallback. Neurologyca's service: PUBLIC HTTPS routes under `base`. Self-hosted: an
// INTERNAL listener only (e.g. createServer(...).listen(8081, '127.0.0.1')).
//   /media/*            → media(req, res)
//   /processor/token    → processorToken(req, res)
//   /processor/webhook  → webhook(req, res)
```

- **With Neurologyca's service (the default): three public HTTPS routes.** `base` is your backend's public HTTPS
  origin (`PUBLIC_BASE_URL`), and the signed video URL, `tokenUrl` and `webhookUrl` are built from it. The service
  accepts any public `https:` origin. It refuses at `submit` (400 `E_DESTINATION_NOT_ALLOWED`, §5.3) an `http:` URL or
  one with credentials; a `localhost` or a private address with `https:` is accepted at `submit` and fails when the
  service calls it: the job fails `E_DESTINATION_NOT_ALLOWED` (retryable) when it asks for the token or downloads, and
  a `webhookUrl` like that never arrives (`webhook.status: 'failed'`); a redirect is `E_REDIRECT_REFUSED`. **To test on your own machine**: the service cannot call
  `localhost`. Use a public HTTPS tunnel (for example cloudflared or ngrok) and put its origin in `PUBLIC_BASE_URL`, or
  deploy.
- **Limiting the three routes to the service's outbound IP is defence in depth, not authentication.** That IP (the
  DevLab console gives it) is the same for every account: another account can make the service call your routes from
  it. What protects you is the HMAC signature with your `PROCESSOR_SECRET`, which `createWebhookHandler` and
  `createProcessorTokenHandler` verify, and the video URL's signature. Never skip either, whether you limit by IP or not.
- **Self-hosted (coming later): an internal listener.** (1) A listener that is **not** published to the internet,
  reachable only from the processor's network; or (2), if your backend only has one, routes that your load balancer
  only lets through from that network. `base` is that internal origin (`INTERNAL_URL`), and it must be on your
  processor's allowlist (otherwise, `E_DESTINATION_NOT_ALLOWED`).
- **`createProcessorClient` only sends over `https:`, or to loopback.** Its `url`, and each job's `videoUrl`,
  `tokenUrl` and `webhookUrl` (also the `videoUrl` of `retry`), must be `https:` unless they point at loopback
  (`localhost`, `127.0.0.0/8`, `::1`); otherwise the call throws a `TypeError` that names the field and does not repeat
  the value. Over `http:` the processor's API key, the video's signed URL and the Engine token served at `tokenUrl`
  would travel in clear. An internal `http:` origin that is not loopback, such as a compose network or a
  `receiver.signedUrl` built with an `http:` `baseUrl`, needs `createProcessorClient({ …, allowInsecureHttp: true })`,
  and only on a network that traffic never leaves. None of them may carry a user or a password, `url` carries no query
  or fragment, and `engineBaseUrl` is always `https:` or loopback, whatever `allowInsecureHttp` says.
- **`mediaHandler` on its own route or port, never as a catch-all.** It matches `/{captureId}/video` under **any**
  prefix: if your router hands it whatever matches nothing else, it would also answer under `/uploads/…` on the public
  host. The signature still protects the video, but do not expose it on more paths than its own.
- **The video URL is a bearer credential in the query**, valid for 24 h by default and **never more than 7 days** nor
  longer than the tombstone (`min(tombstoneTtlMs, 7 days)`). Do not log it (a reverse proxy's logs keep it);
  the processor keeps it in its job record; it is revoked with `receiver.remove`, or by rotating `urlSecret` (which
  invalidates all of them). Lowering `tombstoneTtlMs` does not shorten URLs already issued.
- **`urlSecret` and `PROCESSOR_SECRET` must be different.** With the same value, whoever has the processor's
  secret can forge the video URL of **any** capture, not only of its jobs. Both of them at least 32 characters long.
- **`exp` and `sig` are accepted `%xx`-encoded** (`URLSearchParams` decodes before comparing): it is the same
  credential. If you build a cache or a block list, build it on the decoded values.
- **A read error half-way through the video cannot change the status already sent**: the processor sees a connection
  that closes before `content-length` and checks the byte count.
- **`captureToken`, recommended wherever your Engine offers `POST /token/capture`.** With `captureToken: { baseUrl }`
  (the Engine's URL), `createProcessorTokenHandler` hands the processor a **capture token**: it only serves that
  capture's ingestion, its plan and its mechanic's stream, lasts 30 minutes, and the processor asks again when it
  expires. The developer token never leaves your server. Without it, the processor —Neurologyca's service too— receives
  the tenant's developer token for a few minutes. If your Engine does not offer that route, leave it off.
- **Without `captureToken`, `tokenUrl` hands out the tenant's developer token**: it is not scoped to the capture and it can administer.
  `authorize` decides **whether** it is issued, never **what** it can do; that is why the example requires the running
  `jobId` (`interpreting` included) and compares the pair with the one it stored **for the job** (§5.1). With only «the pair matches `receiver.manifest(captureId)`», whoever holds the leaked processor secret and any
  committed capture still stored, with its pair, mints tokens until that upload is deleted. Any answer
  other than `true` is 404 `E_NOT_FOUND`.
- **The two nonce stores, separate**, and in a multi-process deployment, **shared and atomic**: a
  `NonceStore` must record and answer in a single step (`SET NX`, `INSERT … ON CONFLICT DO NOTHING`); a «read and
  then write» accepts concurrent replays. `memoryNonceStore` is good for one
  process. Building both handlers on the same object is rejected, but two wrappers over the same table
  pass that check: separate them in their storage too.

### 2.6 · Your own storage (S3, GCS, a database)

`UploadStorage` is the interface an adapter implements (`UploadState`, `UploadTombstone`, `UploadLease`,
`UploadInit`, `UploadCreateResult`, `UploadAppendResult` are exported with it). Its obligations:
- `partBytes` is set by the storage: local disk 2 MiB; S3 multipart, parts of ≥ 5 MiB except the last one and
  ≤ 10,000 parts (with 8 MiB, 78 GiB); GCS resumable,
  multiples of 256 KiB and in order.
- `create` is **atomic** with the quota; `append` is **conditional** (it only writes if the state exists, is not
  committed and the current bytes are `expectedOffset`); `commit` closes the multipart; `presign` is the native presigned
  URL (if it exists, the receiver does not sign its own); `read` reads the object; `lease` is a row with an expiry and a
  conditional write, and its `release()` compares the witness.
- `create(id, init, maxOpen, { onUnreadable })`: a state it cannot read while counting the quota **must not deny every
  subject**. If it knows that upload was committed, it does not count; if it cannot tell, it counts as one open
  upload of every subject creating. It reports it through `onUnreadable(captureId, error)` with the unreadable
  `captureId`: the receiver turns it into its `onError`. The fourth argument is optional; an adapter may ignore it.
- `remove(id, null)` **cannot depend on being able to read the state**: it is the GDPR door and must also open
  with corrupt data.
- A storage that cannot answer safely throws `UploadStorageError` (`E_STORAGE`): the receiver
  answers 500 `E_STORAGE`, never «there is nothing». An exhausted lock wait is `UploadBusyError(id, 'timeout')`
  (503 `E_BUSY`).
- `sweep?(now, { unreadableOlderThanMs, onCommittedUnreadable })` is optional: it collects what the adapter itself
  leaves behind (expired tombstones, stray leases, temporaries from a crash) and, with the second argument, deletes with no
  tombstone the captures with an unreadable state older than that age. One it knows is **committed** it keeps and
  reports through `onCommittedUnreadable(captureId, error)`: the receiver turns it into its `onError`. An age that
  is not a finite, positive number of ms is rejected with `TypeError`. The receiver's `sweep()` calls it if it exists,
  with `tombstoneTtlMs` as the age; an adapter that ignores the second argument leaves those captures until a `remove`.

| Adapter | `partBytes` | State (`bytes`, upload id, parts) | `lease` | `presign` |
|---|---|---|---|---|
| Local disk (`localDiskStorage`) | 2 MiB | `state.json` by `rename`, and the `committed` mark | `lease` file with `open('wx')` | — (the receiver signs) |
| S3 | 5–8 MiB | a row with a conditional write | a row with an expiry | presigned `GetObject` URL |
| GCS | multiple of 256 KiB | a row with a conditional write | a row with an expiry | V4 signed URL |

The package ships no S3 or GCS adapter: you write it, meeting the obligations above.

### 2.7 · The HTTP contracts, piece by piece

If your backend is not Node, this is what it has to do. Each block is a request and the exact response of the
Node handler, checked in order against it.
`<*>` is a wildcard; `<session>`, your session cookie; `<valid-signature>`, `<valid-exp>` and `<valid-sig>`, a
valid signature. Every error has the shape `{ "error": { "code", "message" } }` (with fields next to `error` where
it says so) and every response carries `Cache-Control: no-store`. The blocks run with the clock stopped at
2026-01-01T00:00:00Z (`1767225600000`): the times you read in them come from there.

**Engine proxy.** Order of the checks (the first that fails decides): `OPTIONS`/CORS; route (404
`E_ROUTE_NOT_ALLOWED`; an upper-case uuid, 400 `E_BAD_REQUEST`) and method (405 `E_METHOD_NOT_ALLOWED`); origin (403
`E_FORBIDDEN`); type (415 `E_UNSUPPORTED_MEDIA_TYPE`); body (413 `E_BODY_TOO_LARGE`, 400 `E_BAD_REQUEST`); `authorize`
(403 `E_FORBIDDEN`; if it throws, 500 `E_INTERNAL`); minting (502 `E_ENGINE`, 503 `E_RATE_LIMITED`); forwarding, with the
Engine's status and body as they are, its 4xx and 5xx too; 502 `E_ENGINE` if the Engine does not answer or runs past the
deadline.

```http proxy
GET /engine/user-protocols/9f8e7d6c-5b4a-4321-8fed-cba987654321 HTTP/1.1
Cookie: session=<session>
X-Correlation-Id: corr-guide-1

HTTP/1.1 200
Cache-Control: no-store
X-Correlation-Id: corr-guide-1
Access-Control-Expose-Headers: X-Correlation-Id, Retry-After

{"ok":true}
###
GET /engine/users HTTP/1.1
Cookie: session=<session>

HTTP/1.1 404
Content-Type: application/json

{"error":{"code":"E_ROUTE_NOT_ALLOWED","message":"<*>"}}
###
POST /engine/process-kpn-emo HTTP/1.1
Cookie: session=<session>
Content-Type: text/plain

{}

HTTP/1.1 415
Content-Type: application/json

{"error":{"code":"E_UNSUPPORTED_MEDIA_TYPE","message":"<*>"}}
###
POST /engine/process-kpn-emo HTTP/1.1
Cookie: session=<session>
Content-Type: application/json

{"userProtocolId":"9f8e7d6c-5b4a-4321-8fed-cba987654321","protocolMechanicId":"1a2b3c4d-0000-4000-8000-000000000001","UserProtocolId":"00000000-0000-4000-8000-000000000002"}

HTTP/1.1 400
Content-Type: application/json

{"error":{"code":"E_BAD_REQUEST","message":"<*>"}}
###
GET /engine/user-protocols/9f8e7d6c-5b4a-4321-8fed-cba987654321 HTTP/1.1
Cookie: session=mallory

HTTP/1.1 403
Content-Type: application/json

{"error":{"code":"E_FORBIDDEN","message":"<*>"}}
```

**Upload receiver.** `{captureId}` is a lower-case uuid; anything else, 400 `E_BAD_REQUEST`. The state is the body
of every 200/201 response of routes 1–4: `{ bytes, size, committed, notified, partBytes, maxBytes }`; `committed`:
the video is whole and immutable; `notified`: in addition, `onComplete` finished. Before anything else on each route (1–4
and 6): `OPTIONS` → CORS; authentication → 401 `E_UNAUTHORIZED`; `Sec-Fetch-Site: cross-site` with no `Origin` or with
one outside the list → 403 `E_FORBIDDEN`; unknown route → 404 `E_NOT_FOUND`; `{captureId}` → 400; method → 405
`E_METHOD_NOT_ALLOWED`; tombstone → **410 `E_UPLOAD_GONE`** (it only exists after deleting a committed one). The routes
that take the lock (2, 3, 4 and 6) can also answer **503 `E_BUSY`** with `Retry-After: 2` (`busyRetryAfterSec`), and
any of them, 500 `E_STORAGE` if the storage cannot answer safely. Types are compared without parameters
(`application/json; charset=utf-8` passes).

| # | Request | Responses |
|---|---|---|
| 1 | `GET {base}/{captureId}` | 200 state · 404 `E_NOT_FOUND` (does not exist **or belongs to another subject**: there is no oracle on the read, except the tombstone, which answers 410 to any authenticated subject; the ids are random v4 uuids) · 410 |
| 2 | `POST {base}/{captureId}` · `Content-Type: application/json` · `{ size, mimeType, manifest }` ≤ 1 MiB | 201 state (created) · 200 state (it was already this subject's with the same data) · 400 `E_BAD_REQUEST` (not JSON) · 400 `E_MANIFEST_INVALID` (`size` is not an integer > 0; `mimeType` is not `video/*` or `audio/*` with RFC 9110 parameters, in printable ASCII and ≤ 255 characters; the manifest does not have `version` 1, the route's `captureId`, the pair as lower-case uuids or a `recorder.mimeType` equal to `mimeType`; or it nests more than 64 levels) · 403 `E_FORBIDDEN` (`checkManifest`) · 409 `E_CAPTURE_ID_CONFLICT` · 409 `E_MANIFEST_MISMATCH` · 410 · 413 `E_BODY_TOO_LARGE` (body > 1 MiB) · 413 `E_TOO_LARGE` (`size` > `maxBytes`) · 415 · 429 `E_TOO_MANY_OPEN` · 503 `E_BUSY` (also `checkManifest` past its deadline) |
| 3 | `POST {base}/{captureId}/parts?offset={n}` · `Content-Type: application/octet-stream` · `Content-Length` required | 200 state · 400 `E_BAD_REQUEST` · 404 `E_NOT_FOUND` · 409 `E_ALREADY_COMPLETE` · 409 `E_OFFSET_MISMATCH` `{ error, bytes }` · 409 `E_UPLOAD_CONFLICT` (another chunk of the same capture in flight) · 410 · 411 `E_LENGTH_REQUIRED` · 413 `E_PART_TOO_LARGE` · 415 · 503 `E_BUSY` |
| 4 | `POST {base}/{captureId}/complete` · `Content-Type: application/json` and body `{}`, or `X-Neuro-Upload: 1` | 200 state (`committed` and `notified`) · 400 `E_BAD_REQUEST` (the body is not `{}`) · 404 `E_NOT_FOUND` · 409 `E_SIZE_MISMATCH` `{ error, bytes, expected }` · 410 · 415 · 503 `E_NOTIFY_FAILED` + `Retry-After: 30` (`notifyRetryAfterSec`; committed, `onComplete` failed or ran past `onCompleteTimeoutMs`) · 503 `E_BUSY` (with `Retry-After: 30` while its `onComplete` is still running) |
| 5 | `GET {media}/{captureId}/video?exp={ms}&sig={b64url}` — **on `mediaHandler`**, not on `handler`; no session: the signature is the authentication | 200 the video, `Content-Type` from the start, `Content-Length`, `Content-Disposition: attachment` · 403 `E_BAD_SIGNATURE` · 404 `E_NOT_FOUND` (does not exist or **is not committed**) · 405 · 500 `E_STORAGE` · 500 `E_INTERNAL` |
| 6 | `DELETE {base}/{captureId}` (the owner abandons their own; deletes **without** a tombstone) | 204 · 404 `E_NOT_FOUND` (does not exist or belongs to someone else) · 409 `E_ALREADY_COMPLETE` (committed: the backend deletes that one) · 410 · 503 `E_BUSY` |

```http receiver
GET /uploads/00000000-0000-4000-8000-000000000002 HTTP/1.1

HTTP/1.1 401
Content-Type: application/json

{"error":{"code":"E_UNAUTHORIZED","message":"<*>"}}
###
GET /uploads/00000000-0000-4000-8000-000000000002 HTTP/1.1
Cookie: session=<session>

HTTP/1.1 404
Content-Type: application/json
Cache-Control: no-store

{"error":{"code":"E_NOT_FOUND","message":"<*>"}}
###
POST /uploads/00000000-0000-4000-8000-000000000002 HTTP/1.1
Cookie: session=<session>
Content-Type: application/json

{"size":8,"mimeType":"video/mp4","manifest":{"version":1,"captureId":"00000000-0000-4000-8000-000000000002","userProtocolId":"9f8e7d6c-5b4a-4321-8fed-cba987654321","protocolMechanicId":"1a2b3c4d-0000-4000-8000-000000000001","recorder":{"mimeType":"video/mp4"},"steps":[]}}

HTTP/1.1 201
Content-Type: application/json

{"bytes":0,"size":8,"committed":false,"notified":false,"partBytes":2097152,"maxBytes":1073741824}
###
POST /uploads/00000000-0000-4000-8000-000000000002/parts?offset=4 HTTP/1.1
Cookie: session=<session>
Content-Type: application/octet-stream
Content-Length: 8

abcdefgh

HTTP/1.1 409
Content-Type: application/json

{"error":{"code":"E_OFFSET_MISMATCH","message":"<*>"},"bytes":0}
###
POST /uploads/00000000-0000-4000-8000-000000000002/parts?offset=0 HTTP/1.1
Cookie: session=<session>
Content-Type: application/octet-stream
Content-Length: 8

abcdefgh

HTTP/1.1 200
Content-Type: application/json

{"bytes":8,"size":8,"committed":false,"notified":false,"partBytes":2097152,"maxBytes":1073741824}
###
POST /uploads/00000000-0000-4000-8000-000000000002/complete HTTP/1.1
Cookie: session=<session>
Content-Type: application/json
X-Neuro-Upload: 1

{}

HTTP/1.1 200
Content-Type: application/json

{"bytes":8,"size":8,"committed":true,"notified":true,"partBytes":2097152,"maxBytes":1073741824}
```

**The video** (`mediaHandler`, on its own route, §2.5): no session, the signature is the authentication.
`HMAC-SHA256(urlSecret, "video.{captureId}.{exp}")` in base64url, with `exp` in ms epoch and in canonical decimal (no
sign and no leading zeros; a single spelling verifies), compared in constant time. An `exp` or a `sig` repeated in
the query is 403. With `storage.presign`, this route is not used.

```http media
GET /media/00000000-0000-4000-8000-000000000002/video?exp=<valid-exp>&sig=<valid-sig> HTTP/1.1

HTTP/1.1 200
Content-Type: video/mp4
Content-Length: 8

abcdefgh
###
GET /media/00000000-0000-4000-8000-000000000002/video?exp=<valid-exp>&sig=AAAA HTTP/1.1

HTTP/1.1 403
Content-Type: application/json

{"error":{"code":"E_BAD_SIGNATURE","message":"<*>"}}
```

**`tokenUrl` and the webhook.** Signature `X-Neuro-Signature: t=<epoch ms>,n=<uuid v4>,v1=<hex HMAC-SHA256(secret, "{purpose}.{t}.{n}.{rawBody}")>`, ±300 s (`CLOCK_TOLERANCE_MS`), nonce kept 600 s (`NONCE_TTL_MS`), over the
body's **bytes**; `purpose` is `token` or `webhook`. Caps: 64 KiB (`TOKEN_BODY_MAX`) and 1 MiB (`WEBHOOK_BODY_MAX`).

- `tokenUrl`: `POST` with the body **exactly** `{ jobId, captureId, userProtocolId, protocolMechanicId }` → 200
  `{ token, expiresAt }` · 400 `E_BAD_REQUEST` · 401 `E_UNAUTHORIZED` (the signature; the reason, in the message) · 404
  `E_NOT_FOUND` (`authorize` did not give `true`) · 405 · 413 `E_BODY_TOO_LARGE` · 500 `E_INTERNAL` (the nonce store
  failed: it is not accepted) · 502/503 if it could not mint.
- The webhook: `POST` with `X-Neuro-Delivery` and `X-Neuro-Job` (outside the signature: the `jobId` and `captureId` that
  count are those of the signed body) → 200 `{}` · 400 · 401 `E_UNAUTHORIZED` · 405 · 413 · 500 if `onEvent` throws or the
  nonce store fails (then it is not accepted). A 2xx stops the delivery. It is retried (10 s, 30 s, 2 min, 10 min,
  30 min) on a network error, an expired deadline (the processor waits **10 s** for the answer), a 5xx, a 408 or a 429;
  **any other 4xx —the 401 of a signature that does not verify too— gives it up as lost on the first attempt**: look at
  `getJob` (`webhook.status: 'failed'`). So `onEvent` must be idempotent per `X-Neuro-Delivery` (`e.deliveryId`) and
  answer quickly: if it may take long (a `remove` waiting for the lock), answer and finish the work apart, or count on
  the repetition.

```http processor-token
POST /processor/token HTTP/1.1
Content-Type: application/json
X-Neuro-Signature: <valid-signature>

{"jobId":"job-guide-1","captureId":"00000000-0000-4000-8000-000000000002","userProtocolId":"9f8e7d6c-5b4a-4321-8fed-cba987654321","protocolMechanicId":"1a2b3c4d-0000-4000-8000-000000000001"}

HTTP/1.1 200
Content-Type: application/json

{"token":"<*>","expiresAt":1767229200000}
###
POST /processor/token HTTP/1.1
Content-Type: application/json
X-Neuro-Signature: t=1767225600000,n=00000000-0000-4000-8000-000000000000,v1=0000000000000000000000000000000000000000000000000000000000000000

{"jobId":"job-guide-1","captureId":"00000000-0000-4000-8000-000000000002","userProtocolId":"9f8e7d6c-5b4a-4321-8fed-cba987654321","protocolMechanicId":"1a2b3c4d-0000-4000-8000-000000000001"}

HTTP/1.1 401
Content-Type: application/json

{"error":{"code":"E_UNAUTHORIZED","message":"<*>"}}
```

```http webhook
POST /processor/webhook HTTP/1.1
Content-Type: application/json
X-Neuro-Signature: <valid-signature>
X-Neuro-Delivery: delivery-guide-1
X-Neuro-Job: job-guide-1

{"jobId":"job-guide-1","captureId":"00000000-0000-4000-8000-000000000002","status":"succeeded","report":null,"processor":{}}

HTTP/1.1 200
Content-Type: application/json

{}
###
POST /processor/webhook HTTP/1.1
Content-Type: application/json
X-Neuro-Signature: t=1767225600000,n=00000000-0000-4000-8000-000000000001,v1=0000000000000000000000000000000000000000000000000000000000000000
X-Neuro-Delivery: delivery-guide-2
X-Neuro-Job: job-guide-1

{"jobId":"job-guide-1","captureId":"00000000-0000-4000-8000-000000000002","status":"succeeded","report":null,"processor":{}}

HTTP/1.1 401
Content-Type: application/json

{"error":{"code":"E_UNAUTHORIZED","message":"<*>"}}
```

The backend also **calls** the processor: `POST {processor}/jobs`, `GET /jobs/{id}` and `POST /jobs/{id}/retry`, with
`Authorization: Bearer <the processor client's apiKey>`. That contract is defined by the processor;
`createProcessorClient` implements it, with a total time of 30 s per call (`PROCESSOR_TIMEOUT_MS`). A refusal
is `ProcessorError` with the processor's `code` (`E_QUEUE_FULL`, `E_MANIFEST_INVALID`…), its `status` and its
`retryAfterMs`; `E_PROCESSOR_HTTP` if the error response carries no `code`, and `E_PROCESSOR_PROTOCOL` if a 2xx carries a
body the client does not understand. An exhausted deadline or your own `signal` reject with the abort's error, with no
status.

### 2.8 · Deadlines, waits and `onError`

- **`onError`** is on the four handlers (`createEngineProxy`, `createUploadReceiver` —its routes and
  `mediaHandler`—, `createWebhookHandler` and `createProcessorTokenHandler`; type
  `HandlerErrorHook`, with `{ piece, route?, captureId? }`, never the body or a token): it is called with every error
  the handler answers with a 5xx of its own, and, from `receiver.sweep()`, with every committed upload kept with an
  unreadable state (§2.4), and, from the start route, with every unreadable state it finds while counting the quota
  (with that capture's `captureId`). The Engine's 5xx that the proxy lets through as is is not reported. Register `onError`: without it,
  those 5xx leave no trace anywhere. Its own failures are ignored.
- **`onCompleteTimeoutMs`** (40 s): past it, the `complete` request answers 503 `E_NOTIFY_FAILED` (retryable) and
  `onError` receives an `OnCompleteTimeoutError`, but `onComplete` **does not stop** and the lock and the lease are not
  released until it finishes (two at once would notify twice); if it finishes well, the capture is left notified.
  **Bound your own `onComplete`** (the processor client cuts at 30 s) and log its failures with `onError`. A permanent
  failure (`ProcessorError('E_MANIFEST_INVALID')`) has to be resolved, or the capture marked (`markNotified`), to
  stop the phone's retries.
- **`lockWaitMs`** (45 s): no wait behind a capture's lock goes past it; after that, 503 `E_BUSY` on the
  routes (`Retry-After: 2`; `30` on `complete` while its `onComplete` is still running) and `UploadBusyError('timeout')`
  in the methods.
- **A `complete` can last `lockWaitMs + onCompleteTimeoutMs` (~85 s)**, more than the 60 s idle timeout of
  many reverse proxies: your gateway may answer **504** where the receiver would have given 503. The SDK treats a 504 on
  `complete` as a 503 and retries it; if you can, raise that timeout above 90 s.
- **What the phone sees at the end depends on the last response**: with an `onComplete` hung beyond
  the whole budget, the phone alternates `E_NOTIFY_FAILED` and `E_BUSY`; if the last one was `E_BUSY`, `uploadRecording`
  ends in `E_UPLOAD_NETWORK` with `status` 503, even though the truth is «stored, not yet notified». Both are
  retryable and the copy is kept.
- **Bodies read before any per-subject limit**: route 2 reads up to 1 MiB and the proxy up to
  16 MiB before anything limits concurrency; N authenticated requests at once hold N × 1 MiB or N × 16 MiB of
  body, and the proxy, which decodes, parses and re-serialises it, several times that in memory.
  Bound it in your server (queue size, requests per subject).

### 2.9 · Without `capture-server`: the previous path

If your backend does not use `createEngineProxy`, the browser needs a token (`getToken`) and your
proxy forwards by hand. **What the browser receives is a developer token of your tenant**, which can call the Engine
directly and administer it ([§8](#8--what-there-is-not-today)); with `capture-server`'s proxy there is no token in the
browser. `capture-server` has no handler that hands the browser a token: you write that route yourself, and what
follows is how to do it by hand.

`POST {ENGINE}/token` with `{ apiKey }` returns `{ token, expiresIn }`, where **`expiresIn` is in
seconds**. The SDK expects `{ token, expiresAt? }` with **`expiresAt` in epoch milliseconds**:

```js
app.get('/api/neuro/token', requireYourOwnAuth, async (_req, res) => {
  const r = await fetch(`${process.env.ENGINE_BASE}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ apiKey: process.env.ENGINE_API_KEY }),
  })
  if (!r.ok) return res.status(502).json({ error: 'mint failed' })
  const { token, expiresIn } = await r.json()
  res.json({ token, expiresAt: Date.now() + expiresIn * 1000 })
})
```

Three things that cost dearly and are not obvious:

- **`urlTokenProvider` calls with `GET`.** If your endpoint only accepts `POST`, ask for the other method:
  `urlTokenProvider('/api/neuro/token', { method: 'POST' })`. If the endpoint is on another origin and decides by your
  cookie, add `credentials: 'include'` (§2.3). The call has a 15 s limit
  (`{ timeoutMs }` changes it): a hung endpoint no longer leaves the start-up or the abandon waiting
  forever, it rejects with `token endpoint did not respond within … ms`.
- **The seconds of `expiresIn` put in as `expiresAt` are discarded.** The SDK detects it (any
  value below 10¹²), emits `onWarning({ code: 'token.expiresAt' })` and caches the token **with no
  expiry**. The cost is a 401 around minute 61, from which it recovers by minting again once. Omitting
  `expiresAt` is equivalent and raises no warning.
- **`POST /token` is rate-limited: 10 per minute per IP.** **Cache the token**: it is one request per session instead
  of one per user. The SDK, for its part, deduplicates concurrent mints.

⚠️ **Authenticate that endpoint, and mint with a `read_all` credential different from the one that administers.**
Without a check on who is calling, it is an anonymous minter of your tenant's tokens. And what comes out
of it **is not a capture token**: it is a developer token of your tenant, which can do everything its credential's
scope allows (§8). What your proxy does afterwards reduces the surface, but it is not
a boundary: whoever has the token in the browser can call the Engine directly (§3.3).

The browser requests against your origin (`baseUrl: '/engine'`) and your proxy forwards to the Engine the
`Authorization: Bearer` header the SDK sets with the token from `getToken`. That way you do not depend on the Engine's CORS, and the token travels by a single path.

```nginx
location /engine/ {
  proxy_pass https://<your-engine-host>/;
  proxy_buffering off;          # essential: /stream/* is SSE, and buffered it does not flow
  proxy_read_timeout 1h;        # a long session keeps the SSE open
}
```

Two requirements the proxy must meet, no matter what:

- **`/stream/*` is Server-Sent Events.** With buffering on, not a single event arrives and the session
  looks hung: no results, no error.
- **`POST /process-kpn-emo` carries large bodies** (batches of frames with 478 landmarks each).
  Raise your proxy's body size limit or you will see 413 in the middle of a capture.

#### ⚠️ The correlation header (`X-Correlation-Id`) must survive the proxy IN BOTH DIRECTIONS

**The Engine READS** `X-Correlation-Id` on three endpoints — `/analyze`, `/analyze/stream` and
`/analyze/lite` — never on `/process-kpn-emo`. **This browser SDK never calls
`/analyze/lite`** — it is another product (`GET`, multi-session) and `createProtocolClient` rejects it by
name (§3.1) —, so the header only TRAVELS, from this package, on `/analyze` and
`/analyze/stream`. **The identifier covers the analysis, not the capture** — no frame packet
carries it, nor does it need to.

Your proxy has to do two things, not one:

1. **Forward the header to the Engine** as it arrives from the browser (`x-correlation-id` on the
   allowlist of outgoing headers).
2. **Forward it BACK to the browser**, and **expose it**: without `Access-Control-Expose-Headers: X-Correlation-Id`, the browser cannot read the response header even if your proxy really did
   forward it — the `fetch` receives it but JavaScript cannot touch it. And that read is the
   ONLY way to detect that the Engine replaced the id you sent:
   an id outside its alphabet is not rejected, it is silently replaced by a new GUID and the
   response stays 200 (`onWarning({ code: 'correlation.replaced' })`, §7.4).

And if your page and your proxy do not share an origin, a third thing is needed that has nothing to do with
`fetch` but everything to do with the browser: **`Access-Control-Allow-Headers` must include
`X-Correlation-Id`** in the response to the preflight, or the browser blocks the whole request before
it goes out — with or without the header set.

```js
// Both directions, in one place: what createEngineProxy (§2.1) does inside, for whoever
// proxies by hand.
function outboundHeaders(reqHeaders, token) {
  const h = { authorization: `Bearer ${token}` }
  if (reqHeaders['x-correlation-id']) h['x-correlation-id'] = reqHeaders['x-correlation-id']
  return h
}
function inboundHeaders(engineHeaders) {
  const h = {}
  const v = engineHeaders.get('x-correlation-id')
  if (v) h['x-correlation-id'] = v
  h['access-control-expose-headers'] = 'X-Correlation-Id, Retry-After'   // without this, they cannot be READ back
  return h
}
// And in the preflight, if the page and the proxy are on different origins:
// 'access-control-allow-headers': 'authorization, content-type, x-correlation-id'
```

The reference examples (live and record), which Neurologyca supplies with the integration, serve the page and the proxy from the
same origin on purpose, so the browser never fires that preflight against them — but their
proxy, `createEngineProxy`, leaves both headers ready (and, with `cors`, the preflight) for the day
you serve the page from another origin: without both, the correlation does not survive a cross-origin proxy,
even if it survives a same-origin one.

#### What you must NOT open

If you forward by hand: no administration at all. `createEngineProxy` already opens none of these (§2.2). Specifically:
**`/users` in all its methods, including `GET` and `/users/{x}/block`, EXCEPT `/users/{x}/baseline` (rows 4 and 5
of the §3.3 table, if your code uses the baseline); `POST /user-protocols`; the Engine's credential administration; and `/catalog/*`.** That is
handled by `@neurologyca/capture-server` from your backend, where the `apiKey` lives. The browser SDK calls
none of them.

⚠️ **Closing them reduces the surface, but does not make them unreachable.** The token the
browser has can call them directly on the Engine (§3.3). What it achieves with them depends on the
scope of the credential that minted it: see §8.

#### How to check you are not missing any

Do a test capture with the network tab open and filter by your proxy route: if something
returns 404 and your Engine does not, it is your proxy. No SDK request goes to `/taxonomy/*`:
if you see one, it comes from other code.

### 2.10 · Administering the tenant: `createEngineAdmin`

The full reference for administration —users, enrolment, results, the mountable enrolment handler
and what the split into two packages protects and what it does not— is in the README of `@neurologyca/capture-server`. Here, what
the capture needs from it: **where the two identifiers** that `captureProtocol` asks for **come from**.
`createEngineAdmin({ tokens })` uses the same `TokenSource` as the proxy and `tokenUrl`: one mint per hour for the whole
backend.

```ts runnable
import { createEngineAdmin, createTokenSource } from '@neurologyca/capture-server'

// The same TokenSource as the proxy's (§2.1): with `tokens`, the admin never mints on its own.
const tokens = createTokenSource({ baseUrl: process.env.ENGINE_BASE!, apiKey: process.env.ENGINE_API_KEY! })
const admin = createEngineAdmin({
  baseUrl: process.env.ENGINE_BASE!,
  apiKey: process.env.ENGINE_API_KEY!,          // never in a file, never in the browser
  tokens,
  onWarning: (m) => console.warn('[engine-admin]', m),
})
```

```ts
const user = await admin.createUser({ role: 'role_1', narrative: { language: 'es' } })   // role: a role NAME of your tenant, not a number
const { userProtocolId } = await admin.enrol(user.externalId, protocolPid)
```

**The language of the interpretation belongs to the PERSON.** `narrative.language` sets it when the person is created
(`narrativeLanguage` in the Engine); if you leave it out, `createUser` writes `'en'` (`DEFAULT_NARRATIVE`) and the
interpretation comes out in English. `transcribe.language` only changes the transcription, and `/analyze` carries no
language. The package does not validate the value. To change it for a person who already exists,
`admin.updateUser(externalId, { narrative: { language: 'es' } })` and ask for the interpretation again:
`/analyze/stream` always generates it anew (and is billed); `POST /analyze` returns the stored one unless given
`reAnalyze: true`, which only your backend can send (the proxy strips it, §2.9).

`protocolPid` is the protocol's **public uuid**, not the catalogue's numeric id. It is given by
`admin.listProtocolLibrary()` in the `pid` field of each entry.

⚠️ **The numeric id does not work.** `POST /user-protocols` answers **400** to a number, naming it. The field is still
typed as «number or string» on the other side on purpose, but only so that it can return that
readable 400 instead of one with an empty body — not to accept it.

⚠️ **Not every protocol in the catalogue can be enrolled in, and there is not always a replacement.** `enrol()`
rejects a `deprecated` one with `E_PROTOCOL_DEPRECATED` (terminal — the sixth reason of §7.1's `E_CONFLICT` is
the same thing seen half-way through a capture, not when enrolling), but it **accepts** an `archived` one
just like a `published` one, returning `protocolNotice` in the response. Neither case guarantees that a current version
of that family exists: `newProtocolPid`/`publishedProtocolPid` can arrive `null` if the lineage has no `published`
protocol. Do not assume there is always one: see the error handling in the README of `@neurologyca/capture-server`.

⚠️ **And read the `protocolNotice`.** If whoever enrols drags old identifiers along and does not look at that notice,
**all** enrolments may fall on `archived` protocols. An archived protocol captures normally —
archiving is the normal retirement of a version, and cutting it off would strand the people half-way through—,
so nothing fails: you simply measure against a version that is no longer the reference one. When
`protocolNotice.newProtocolPid` is filled in, re-enrol against it.

#### Where the `protocolMechanicId` comes from

`userProtocolId` is given to you by `enrol()`. The `protocolMechanicId` is given to you by **`admin.getNextPosition(userProtocolId)`**,
which returns the position to capture now:

```
{ userProtocolId, protocolMechanicId, order, mechanicName }
```

or `null` if the enrolment is already complete. It is what `captureProtocol` needs.

Two other ways:

- **`GET /user-protocols/{userProtocolId}`** bare from your backend, reading
  `nextProtocolMechanic.protocolMechanicId`. It is the route `getNextPosition()` calls inside.
- **`client.getProtocolState(userProtocolId)`** from the browser: it returns
  `next.protocolMechanicId` together with the availability.

#### The results do not depend on the browser

`admin.getResults(...)` and `admin.analyze(...)` read the same session from your backend once the
tab has closed. It is the right way to retry an analysis that failed with `E_AXES_MISSING`.

`admin.getResults(...)` also brings `speech`, per step: `questionText` (the question shown, in the
language of the person's narrative) and `transcript` (what was said), each only when it has text.
It is `null` if your Engine does not send that block yet. `admin.getProtocolResults({ userProtocolId })`
reads every mechanic of an enrolment at once, each with its own `speech`.

## 3 · Live

### 3.1 · The loop

The browser carries no token: the proxy of §2.1 adds its own. How each step looks and when it ends is your decision,
with the step's data (§6).

⚠️ **Consent is yours, and it goes before the call.** The SDK opens the camera —and the microphone if there is
transcription (in recording, always)— when your code calls `captureProtocol` (or `captureBaseline`, or `calibrateGaze` or `watchQuality`, which open only the camera), not before and
without asking anything. Collect consent **before** that call and make it only from a gesture of the person (a click on
your button, after accepting): nothing in the SDK guarantees that moment, only you
([`PRIVACY.md` §8](PRIVACY.md#8--consent)).

⚠️ **The camera only opens in a secure context:** serve the page over `https://` (or from `http://localhost`). Over
`http://` with an IP, `captureProtocol` rejects with a `TypeError`; `classifyMediaError(e)` reads it as
`'insecure-context'`. To try it on a phone, use an HTTPS tunnel.

What is yours in recording (§4.2) also applies live: keeping the screen on (`keepScreenOn`), translating a
camera failure into a code (`classifyMediaError`) and asking on `POSITION_RESERVED`, which is where it shows most in live
mode (`startOrAsk`). They are in `@neurologyca/capture/helpers` and §4.2 explains them.

```ts runnable
import { createProtocolClient } from '@neurologyca/capture'

// No getToken: behind capture-server's proxy the browser carries no token at all.
const client = createProtocolClient({
  baseUrl: '/engine',
  taxonomy: { contextId: 'your_context_id' },
  onWarning: (w) => console.warn(w.code, w.message),
  onError: (e) => console.error(e.code, e.message),
})
```

```ts
// …
// Only from the person's click, after consent (PRIVACY §8): this call opens the camera.
const session = await client.captureProtocol({ userProtocolId, protocolMechanicId, source: { type: 'webcam' } })
for (const step of [...session.plan.steps].sort((a, b) => a.order - b.order)) {
  const facts = describeStep(step, { lang: 'es' })
  ui.show(facts.text?.value ?? null)                   // the interface is yours
  await session.step(step.order).start({ mediaPid: facts.text?.mediaPid ?? undefined })
  await ui.waitForEnd(facts, () => session.stepTiming())   // a cap, a button, or both: your call; stepTiming() says elapsed, min/max reached, remaining
  await session.step(step.order).end()
}
const { status, hcis, interpretation } = await session.stop()
```

`session.stepTiming()` (§6) gives, on demand, how long the step has been open and whether it is already past the
minimum or the maximum the Engine states: it is what enables a «next» button or paints a countdown. `describeStep` is
the same function in `@neurologyca/capture` and in `@neurologyca/capture/record`.

The client, with all its options in view:

```ts runnable
import { createProtocolClient } from '@neurologyca/capture'

const client = createProtocolClient({
  baseUrl: '/engine',                                   // or `tenant: defineTenantConfig(json)`
  // no getToken behind createEngineProxy; without that proxy, getToken: urlTokenProvider('/api/neuro/token') (§2.9)
  taxonomy: { contextId: 'your_context_id' },           // required, here or in the tenant
  transcribe: { language: 'es-ES' },                    // absent = off
  onStatus: (s) => {},
  onResult: (r) => {},
  onInterpretation: (i) => {},
  onTranscript: (t) => {},
  onWarning: (w) => {},
  onError: (e) => {},
  onReport: (r) => {},                                  // once per capture
})
```

`taxonomy.contextId` is **required**: without it, the interpretation service resolves the goal from the sentence,
silently, with a 200. The constructor throws if it is missing, and it also throws if you pass it a 1.5 option
(`narrative`, `lite_analysis`, `contextText`, `triggerAnalysis`, `interpretationTimeoutMs`), with the
reason written in the message. `triggerAnalysis` is the only one of those that **came back, but per capture**:
see «Capturing without interpretation», below.

The handle exposes nine things:

| Method | What it does |
|---|---|
| `getProtocolState(userProtocolId)` | Can this person record today, and if not, why and until when? One call, three requests underneath |
| `captureProtocol(opts)` | Opens the capture and returns the `ProtocolSessionHandle` |
| `retrieveResults(up, pm)` | The stored HCIs, without capturing anything |
| `analyze(up, pm)` | Asks for the interpretation. Throws `AnalysisFailedError` if it comes back `status: "failed"` |
| `getBaselineInfo(userId)` | The user's baseline, or `null` if they have none |
| `openStream(userProtocolId, opts?)` | Opens the enrolment's stream before its capture, to hear the baseline's events; the `captureProtocol` of that `userProtocolId` on this client reuses its connection. See §3.3, «Baseline before the capture» |
| `captureBaseline(opts)` | Records the user's baseline and sends it to the Engine. `{ userId, source, durationMs?, onStarted?, onProgress?, signal?, qualityFlags?, onQualityFlags?, stopOn? }`. `durationMs` defaults to **30,000**, range `[1 000, 60 000]`, integer — outside it, it throws `BaselineRequestError` (§7.2) **before** opening the camera. Returns `{ complete, missingOrders, packetsReceived, packetsExpected, framesSent, framesReceived, framesReceivedWithoutFeaturesMeta, framesReceivedWithoutFace, framesSentWithoutFeaturesMeta, framesWithoutPose, framesSentWithoutFace, framesMalformedDropped, packets, baselineAttemptId?, qualityFlags }`. `baselineAttemptId` is the Engine's id for the attempt (absent when it does not send it; §3.3, «Baseline before the capture»). `complete` is `true` (the Engine confirmed the whole sequence) or `null` (the Engine did not report it); **never `false`**, because an incomplete capture throws `BaselineIncompleteError` (§7.2) instead of resolving — `framesReceivedWithoutFeaturesMeta` is what the SERVER confirmed (`null` if it did not say); `framesReceivedWithoutFace` is the number of faceless frames the SERVER counted, summed over its answers (`null` if it did not say); `framesSentWithoutFeaturesMeta` is what THE CLIENT counted itself among what it did send, never `null`; `framesWithoutPose` counts the frames SENT with a face and without `headPose`; `framesSentWithoutFace`, those sent with no face (empty landmarks and blendshapes, `headPose: null`, no `rppg`); `framesMalformedDropped`, those NOT sent because landmarks and blendshapes disagreed (warning `frames.malformed`). `qualityFlags` (`false` or `{ thresholds?, raiseMs?, clearMs?, gapMs? }`) turns the quality flags off or tunes them; a value out of range throws `BaselineRequestError` and an unknown key `UnknownOptionError`, both **before** opening the camera. They watch from the frame after the first one with a face and a pose until the window closes: `onQualityFlags` fires on each change in that span, with `stepOrder: null`; the result's `qualityFlags` is its summary (`steps: []`), `null` with `qualityFlags: false`; and `SessionReport.hiddenMs` covers the same span. `stopOn` (`{ [flag]: ms }`, off by default) cuts the baseline in that span once a flag has stayed raised that many ms, counted from when it is raised (so `raiseMs + ms` without a face for `no-face`): the promise rejects with `CaptureQualityError` (`flag`, `ms`) and **the Final is not sent**; the per-frame flags count media time and a gap or a hidden tab breaks their streak, `hidden` and `no-frames` count wall time (`no-frames` never cuts a hidden tab; `hidden` cuts at the latest on return, since a hidden tab slows the timers); a flag that cannot be evaluated never cuts. An unknown flag throws `UnknownOptionError`, a duration that is not a finite number > 0 or a `stopOn` with `qualityFlags: false` throws `BaselineRequestError`, both **before** opening the camera. Only one capture per `userId` at a time on this page — a second one while the first is still in flight also throws `BaselineRequestError` (§7.2) |
| `calibrateGaze(opts)` | Calibrates the gaze tracker before the baseline, as a capture of its own: opens the camera, feeds the tracker while `gaze.calibrate()` shows its points, stops, and resolves with the `CalibrationReport` (also with `ok: false`). `{ gaze, source, onTarget, points?, managedBySdk?, onNotice?, signal?, onStarted? }` (`CalibrateGazeOptions`). Sends nothing to the Engine and opens no microphone. Live only. See §3.3, «Calibrating the gaze before the baseline» |
| `watchQuality(opts)` | Watches the quality flags of the camera with nothing sent to the Engine, to place the person before the baseline: opens the camera and resolves, with kodec's first frame (with or without a face), with a `QualityWatch` whose `stop()` resolves with the `QualitySummary` and whose `done` rejects if the camera is lost or your `signal` aborts. `{ source, onQualityFlags?, onQualityValues?, qualityFlags?, signal?, onStarted? }` (`WatchQualityOptions`, at least one of the two callbacks). Opens no microphone. Live only. See §3.3, «Checking the placement before the baseline» |

The session is driven by steps:

```ts
const session = await client.captureProtocol({ userProtocolId, protocolMechanicId, source: { type: 'webcam' } })

for (const planStep of session.plan.steps) {
  const step = session.step(planStep.order)
  await step.run({ durationMs: 30_000 })    // atomic: opens, captures and closes
  // or, when the person decides:  await step.start(); … ; await step.end()
}

await session.stop()      // closes the session, waits for the results and asks for the analysis
// session.abort()        // cancels: frees camera and microphone without waiting for anything
```

**The order is strict and none is skipped.** A gap in the numbering leaves the step waiting
forever while every response is still 202. `session.plan` gives you the steps already sorted
by `order` — the server does not guarantee they come sorted, and which one is last decides where the
`triggerAnalysis` goes. With `stepOrder: 'any'` (experimental) that changes: §3.7.

### 3.2 · `stop()` and its `CaptureOutcome`

**What `stop()` returns**. Live, a `CaptureOutcome`
(the type is exported from the package): `status` (`'complete' | 'timeout' | 'invalidated' | 'cancelled'`),
and `hcis`, `hcisByStep`, `frameCount`, `interpretation` and `structured` as they reached `onResult` and
`onInterpretation`. What did not arrive is `null`, never `0` or `{}`: `interpretation` is `null` also with
`triggerAnalysis: false`, and `structured` also with `interpretation: 'stream'`, because there it arrives later, in
`onInterpretationDetails`. The callbacks still fire the same; this is the same data, returned. A
`stop()` with pending steps rejects with `PlanIncompleteError` and leaves nothing memoised (the correct `stop()`
afterwards works); from the first one that passes that check, **every call returns the same promise**, also
through the client's handle. After `abort()` (or during one that is still cancelling, which it waits for) it resolves
with `status: 'cancelled'`; if that `abort()` rejects (for
example, because your `onWarning` threw inside it), the `stop()` that was waiting for it rejects with the same
error. If you call `abort()` while `stop()` is waiting, `stop()` also resolves `cancelled`, with no
interpretation (one that arrives late is discarded), but not always when `abort()` ends: if at that moment
there is a `/results` read in progress, `stop()` waits for it (bounded by the request's deadline) and
**keeps the HCIs it brings, even if they arrive after the `abort()`**. In that case `onResult` and the
`results-ready` status arrive **after** `cancelled`; if that read comes back empty or fails, there is no
`onError` and `hcis` is `null`. Treat `cancelled` as the end of the session, not as «there is no data»: look at
`hcis`. After `cancelled`, `onError` is not called. Between `stop()` and `abort()` at most one `cancelSession` is sent. If the `stop()` failed, every
later call rejects with that same error. In recording mode it resolves with the `RecordingResult` (the same
object as `result`, with `storage` saying where the bytes are) and rejects if the recording was lost
or aborted.

**What `SessionReport.endedBy` says after the last `step.end()`.** It says **which method closed the
session**, and nothing else: `'abort'` if `abort()` was called (even after the last `end()`); otherwise `'error'` if the
processing failed or the session was left invalid, and `'stop'` in any other case. Therefore:

- **You close with `stop()`** → `endedBy: 'stop'` (or `'error'` if the processing failed or the session was left
  invalid).
- **You close with `abort()` after the last `end()`** → `endedBy: 'abort'`, **always**. If your
  backend collects the results and the page does not need to wait for them, this is **the normal close of
  that flow, not a failure**: the last `Final` was already accepted, the session completes on the server,
  **the position is not cancelled** and the SDK emits the `abort.too-late` warning (§7.4) once, which in that
  flow is informational. With `triggerAnalysis` (the default) the interpretation has already been billed.

`endedBy` **never** says whether the analysis arrived: for that, `onError` and your own results. A
«healthy sessions» filter on `endedBy === 'stop'` would discard every session of a flow that closes
with `abort()`, and would keep some that failed.

### 3.3 · What goes through the proxy, and why

With `createEngineProxy` (§2.1) the thirteen routes the SDK uses are already open (`ENGINE_ROUTES`, §2.2), and no
other; on the two analysis routes the proxy also forwards only the two ids (no `re_analyze`, `reAnalyze`, `audience`
or `step`). This section says
what the browser asks for on each route and when, what that means for your product (the delivery order of `stop()`,
what counts as `complete`) and, if you forward by hand (§2.9), what your proxy has to open. What **not** to open
and how to check it is in §2.9.

**If you forward by hand, this is the table that decides whether your integration works or fails silently.** There
are **thirteen routes** — six reads and seven writes.

Opening too few almost never gives a clear error: the usual thing is that something degrades silently and the failure
shows up minutes later, with the capture already done.

**There are no catalogue routes (`/taxonomy/*`).** The SDK does not request them, and if your proxy had them open you
can close them. Your taxonomy's ids reach you with the configuration the integration is delivered with.

| # | Method | Route | Kind | When the browser asks for it |
|---|---|---|---|---|
| 1 | `GET` | `/user-protocols/{userProtocolId}` | read | At start-up: next position, checklist, progress, `baselineWarning` and availability |
| 2 | `GET` | `/user-protocols/{userProtocolId}/mechanics/{protocolMechanicId}` | read | The step plan of this position |
| 3 | `GET` | `/user-protocols/{userProtocolId}/{protocolMechanicId}/sessions` | read | Previous attempts: the dirty-session guard, and then in a 3 s loop while it closes |
| 4 | `GET` | `/users/{userId}/baseline` | read | Only if your code calls `getBaselineInfo()`. The capture does not use it |
| 5 | `POST` | `/users/{userId}/baseline` | write | Only if your code calls `captureBaseline()`. The capture does not use it |
| 6 | `GET` | `/stream/{userProtocolId}` | read (**SSE**) | Open during the whole session; reopened if it drops |
| 7 | `POST` | `/user-protocols/{userProtocolId}/{protocolMechanicId}/context` | write | **Once**, before the first frame: it seals the session's taxonomy |
| 8 | `PATCH` | `/user-protocols/{userProtocolId}/{protocolMechanicId}/query` | write | Only if you configure `query` (max. 280 characters; **the SDK trims to 280 before sending**, so the server never sees a longer one) |
| 9 | `POST` | `/process-kpn-emo` | write | Every batch of frames, and the `Final` of each step |
| 10 | `GET` | `/results/{userProtocolId}/{protocolMechanicId}` | read | When the session closes, and in `retrieveResults()` |
| 11 | `POST` | `/analyze/stream` | write (**SSE**) | Only with `interpretation: 'stream'`: the interpretation on close |
| 12 | `POST` | `/analyze` | write | On close, **once**, if the Engine's event did not arrive (it serves the stored one); and in `client.analyze()` |
| 13 | `POST` | `/user-protocols/{userProtocolId}/{protocolMechanicId}/cancel` | write | When `abort()` is called and the session had not yet sent its last `Final`. Frees the position at once. It carries `?captureId=`: if you forward by hand, keep it |

⚠️ **If you do not open route 13, `abort()` keeps working but the position stays locked for about 5 minutes.**
The Engine only closes an abandoned capture when its sweep passes (after 300 s), and
until then a unique index prevents opening another session for that same position: whoever reloads the
page and tries again finds they cannot start. Not opening it breaks nothing: it only gives up that immediate
release. `SessionReport.cancel` tells you whether it arrived.

#### ⚠️ By default the Engine generates the interpretation ONCE, on the last `Final`; `stop()` waits for it

With `triggerAnalysis` (the default) and `interpretation: 'engine'` (the default), the last `Final` asks the Engine for
the interpretation: it generates it **once** and stores it. After seeing the session `completed`, `stop()`:

1. **Waits for the end-of-interpretation event** the Engine publishes on `/stream/{userProtocolId}` —only the one for
   this capture's mechanic; another position's is ignored— up to `analyzeTimeoutMs`. The wait wakes as soon as the
   event arrives and honours `abort()`. If the stream never connected in the session, no event can arrive and the wait
   is capped at 120 s.
2. If the event does not arrive, it calls `POST /analyze` **once**, which serves the stored interpretation
   (`from_cache: true`) and leaves the warning `interpretation.sse-timeout`, which names the cause: a stream that never
   connected or that dropped during the wait (check that your proxy forwards `/stream/{userProtocolId}` and does not cut
   it), or an Engine slower than `analyzeTimeoutMs`.
3. If `/analyze` answers `from_cache: false`, the stored one did not exist and it generated another (it may be billed
   twice): warning `analysis.regenerated`.
4. If `/analyze` answers `202` with `ANALYSIS_IN_PROGRESS`, the Engine is still generating it: warning
   `analysis.in-progress`, it waits what the Engine asks (`retryAfterSeconds` or `Retry-After`; 30 s when it does not
   say, never less than 1 s) while still listening for the stream's event, and asks again, all within `analyzeTimeoutMs` counted from the
   first `202` (each repeated ask gets what is left as its timeout, never less than 10 s). If that runs out with the analysis still running: `E_ANALYSIS_IN_PROGRESS` (`recoverable: true`) and
   status `timeout`. Nothing is lost: read it later with `client.analyze()`.

It **never opens `/analyze/stream`**, so it emits no `analyze.progress`. If the Engine's event carries
`metadata.status: "failed"`, the interpretation is withheld (`E_ANALYSIS_FAILED`, status `invalidated`) and `/analyze` is **not** called (it would
regenerate over the bad stored one).

`onInterpretation` already carries `structured` and `metadata` (and `fromCache` if it came from `/analyze` and the
Engine said so), and `onInterpretationDetails` fires **once, right after**, with the same body.
`SessionReport.interpretationSource` says where it came from: `'sse'`, `'analyze-cache'`, `'analyze-generated'`,
`'analyze'` (no `from_cache`), `'stream'` or `null` (none was delivered; a withheld one does not count).
`SessionReport.interpretationMode` says who was asked to generate it (`'engine'`, `'stream'`, or `null` if none was
asked for) and `SessionReport.streamDropsDuringWait` how many times the stream dropped while `stop()` waited (`null`
if there was no such wait). Under a capture token this path does not depend on `/analyze*`: it waits for the event on
the stream, and only the `/analyze` recovery can answer 403.

**`interpretation: 'stream'`, on request.** `captureProtocol({ interpretation: 'stream' })` (per capture; the client
rejects it just like `triggerAnalysis`, so does record mode, and combined with `triggerAnalysis: false` it is an options
error) goes back to the earlier path: the `Final` does not ask the Engine for the interpretation and `stop()` opens
`POST /analyze/stream` and, if that fails, `/analyze`. It is **one** generation, **which the Engine does not store**:
your backend will not be able to read it afterwards. The stream emits six phases —`triage`, `emotional`, `ps`,
`scientific`, `synthesis`, `done`—; with `onProgress({ phase, route: 'analyze/stream' })` on the client you receive them
there, and without it they keep coming out as `analyze.progress` through `onWarning` (deprecated). `phase` carries the
Engine's name as is (`emotional`). In this mode `synthesis` carries no
`structured` or `metadata`: they arrive in `done`, ~6 s later, through `onInterpretationDetails`.

#### ⚠️ `complete` requires HCIs **and** interpretation

The final progress status is only `complete` if **the HCIs arrived (`onResult`) and so did the interpretation**. If
the interpretation arrives but the results `GET` was never delivered (`E_HTTP` or `E_RESULTS_EMPTY`), the result is
`timeout`, not `complete`; the same with `triggerAnalysis: false`. With `timeout`, the HCIs are recovered with
`client.retrieveResults(...)`.

#### What you have when `stop()` resolves

By default (`'engine'`), when `stop()` resolves you have the narrative **with** `structured` and `metadata`: you can save.
`stop()` may take longer than before, because it waits for the Engine up to `analyzeTimeoutMs`. In the worst case it
adds up `outcomeDeadlineMs` (the session's close), the wait (`analyzeTimeoutMs`) and one `/analyze` (`analyzeTimeoutMs`
again): about 13 minutes with the defaults. With
`interpretation: 'stream'`, instead, `stop()` resolves as soon as the stream emits `synthesis`, **without** `structured`
or `metadata`: if you save then, you save `null` and nothing fails. Wait for `onInterpretationDetails` or for a bounded
deadline (20 s is more than 3× the usual) and save then.

In `'stream'`, `/analyze` stays open as the fallback: if the stream never manages to open, drops half-way or never sends
`synthesis`, the SDK calls `/analyze` **once**. `/analyze/stream` **ALWAYS generates**, so it is never called twice, and
the two routes are never invoked at once.

#### 0–100 indices inside the interpretation: `readScoreIndex`

For some domains, the interpretation service computes a **0 to 100 index** and publishes it inside the interpretation's
structured data. Today the only one is `wellness_index`, from the wellbeing check-in domain. It arrives in the same
`structured` you already receive, and nothing needs configuring for it to arrive:

- live, in `onInterpretation` and `onInterpretationDetails`, and in `CaptureOutcome.structured` when `stop()` resolves.
  With `interpretation: 'stream'` it arrives in `onInterpretationDetails`, because it travels in `done`; only if the
  stream fails and the `/analyze` fallback answers does it also arrive in `onInterpretation` and in
  `CaptureOutcome.structured`;
- in your backend, in `AnalyzeResult.structured` from `admin.analyze()` (`@neurologyca/capture-server`). This is the
  path for a capture that is recorded and processed later.

`readScoreIndex(structured, key = 'wellness_index')` reads it and checks its shape. It is in `@neurologyca/capture` (also
in `@neurologyca/capture/helpers`) and in `@neurologyca/capture-server`. It returns a `ScoreIndex`:

- `value`: an integer from 0 to 100;
- `band`: the label of the range; each index defines its own;
- `indicatorsUsed` and `degradedSignals`: which indicators went into the calculation and which were missing;
- `status`:
  - `'ok'`: every indicator was there;
  - `'degraded'`: one or more were missing and the number was computed from the rest;
  - `'not_shown'`: too many were missing; `value` and `band` arrive `null`;
- `label`: the sentence shown next to the index, complete and in the narrative's language. The interpretation service
  writes it and, with `degraded`, it already says the reading is less reliable. It is `null` with `not_shown` and in
  interpretations stored before it existed.

It returns `null` in three cases:

- the domain has no such index: the key does not come at all, not even as `null`;
- the interpretation predates the index;
- the key comes, but with a shape that does not fit. In that case it warns with `score-index.malformed` through
  `opts.onWarning`:
  in `@neurologyca/capture` the warning is `{ code, message }`, and in `@neurologyca/capture-server` it is a string
  starting `score-index.malformed:`.

It never throws and never recomputes the number.

```ts runnable
import { readScoreIndex } from '@neurologyca/capture/helpers'

// `structured` as it arrives in onInterpretation or in CaptureOutcome.structured
const structured = {
  wellness_index: {
    value: 47, band: 'medium', status: 'degraded',
    indicators_used: ['indicator_a', 'indicator_b', 'indicator_c'], degraded_signals: ['indicator_c'],
    label: 'Tu estado wellness de este chequeo: 47/100 · …', // illustrative: the real sentence is the service's
  },
}
const index = readScoreIndex(structured, 'wellness_index', { onWarning: (w) => console.warn(w.code, w.message) })
if (index && index.status !== 'not_shown') {
  console.log(index.value) // the number, as it comes
  if (index.label !== null) console.log(index.label) // the sentence, as it comes; never compose one
}
```

To show it:

- **Use `value` as it comes.** It is already rounded and must not be recomputed.
- **With `not_shown`, show no number.**
- **Show `label` as it comes**, next to the number: do not compose it, translate it or add text to it. With `degraded`
  it already says the reading is less reliable; most often an indicator is missing because it has no value yet in a
  person's first takes.
- **In practice it does not reach 100:** the real maximum of `wellness_index` is around 94. Do not design the scale
  expecting 100.
- **The narrative does not quote the number**: the sentence that goes with it is `label`.
- **The `band` labels are keys, not text to show.** For `wellness_index` they are `low` (0–39), `medium` (40–59) and
  `high` (60–100) today. They serve, for instance, to pick a colour.
- **If `label` arrives `null` with `ok` or `degraded`**, the interpretation was stored before it existed. Show the number
  without a sentence, do not compose one, and, if you want it, reinterpret from your backend (`reAnalyze: true` in
  `admin.analyze()`).
- **The text of `label` can change without a new SDK version:** do not compare it or depend on its wording.

Two cases where it **does not arrive**:

- **Interpretations stored before the index existed.** If `/analyze` serves a stored one (`from_cache: true`), it
  comes without it; a reinterpretation (`reAnalyze: true` in `admin.analyze()`) brings it, unless the Engine keeps the
  previous one (`keptPrevious: true`). Since the interpretation is
  stored per audience, one audience of the same session may have it and another may not.
- **The Engine's light analysis (`lite`)**, which does not compute it.

If a future index has another meaning, it will come under **another key** with the same shape: you read it with the
same function, passing that key.

#### ⚠️ On `/analyze` and on `/analyze/stream`, only the two ids in the body (no `re_analyze`, `reAnalyze`, `audience` or `step`): the proxy does it; if you forward by hand, §2.9

With `createEngineProxy` you do not have to do anything: on those two routes the proxy forwards only
`{ userProtocolId, protocolMechanicId }`, so no spelling of `re_analyze` or `reanalyze`, and no `audience` or `step`,
reaches the Engine (§2.1). What follows explains why that filter is hygiene and not protection, and what a
hand-made proxy has to do.

Both routes **have to go through** for the browser to read its own interpretation. On
`/analyze`, `reAnalyze: true` is what makes the interpretation service run the synthesis again instead
of serving what was already stored — **and that is billed**.

⚠️ **The filter stops nobody who wants to get around it.**

- **Without `capture-server`, the browser has the token** (§2.9). The SDK itself puts it in `Authorization: Bearer`,
  so anyone can copy it from the network tab and call the
  Engine without going through your proxy. CORS only stops JavaScript from other origins, not `curl`. Behind
  `createEngineProxy` the browser has none, and this point no longer applies; the next two still do.
- **`/analyze` does not check scope.** It only requires a developer token of the tenant and that the
  `userProtocolId` belongs to the tenant. With `reAnalyze: true` it skips the cache.
- **`/analyze/stream` ALWAYS calls the interpretation service.** It reads neither the analysis cache nor `reAnalyze`.
  And, if you use `interpretation: 'stream'`, it is the route your proxy **must** open: every `POST` that goes through it is a new generation,
  with a filter or without one.

Conclusion: today **the cost of generation cannot be shielded at the proxy**. Filtering the key
removes the trivial gesture and makes the intent clear. What really bounds it is who receives a token
(the endpoint of §2.9, authenticated) and with which credential it is minted (§8).

**The browser SDK never sends that field** (it sends exactly `{ userProtocolId, protocolMechanicId }`); only the
server half **can** send it, from your backend, and only if you yourself pass `reAnalyze: true` to `analyze()`.
**`analyzeForAudiences()` never sends it**: `audience` travels per request and the Engine caches by
`(session, audience)`, so asking for the same audience twice is a cheap cache read, not a new bill.
Your proxy must **remove `re_analyze` AND `reAnalyze` (and `audience` and `step`) from any body it forwards to
`/analyze` or to `/analyze/stream`**, or better forward only `userProtocolId` and `protocolMechanicId`, anyway — any visitor can still send it by hand to your proxy (and, without `capture-server`, with the developer token
the browser holds, §2.9, straight to the Engine) —, never trust the value the request carries.

⚠️ **They are two keys.** Depending on the Engine's version, the request key is `re_analyze` or `reAnalyze`, and
unknown keys are ignored. A proxy that only filters `re_analyze` **lets `reAnalyze: true` through** and the visitor
forces a billed re-analysis: filter both. The **response** field is `re_analyze_kept_previous`. `audience` and `step`
also make the Engine generate again (a new audience is a new cache key; `step` skips the cache), so the safest hand-made
proxy does what `createEngineProxy` does and forwards only the two ids:

```js
if (path === '/engine/analyze' || path === '/engine/analyze/stream') {
  const { userProtocolId, protocolMechanicId } = JSON.parse(body || '{}')   // only the pair; every other key dropped
  body = JSON.stringify({ userProtocolId, protocolMechanicId })
}
```

#### ⚠️ A 200 from `/analyze` does not guarantee a new analysis, not even with `re_analyze: true`

If the call to the interpretation service fails, or if the freshly generated analysis
comes out of worse quality than the one already stored (`complete` > `degraded` >
`failed` > absent), the Engine **discards the new analysis** and answers 200 with the previous one, marked
with `re_analyze_kept_previous: true` at the root of the JSON. This can happen even if the body carried
`re_analyze: true`.

This browser SDK does not read that field today: it treats
any 200 with `interpretation` as a good read, and since it never sends `re_analyze` (above),
the most common case — a new analysis worse than the one already persisted — is the only one of the two that can
reach it, on a retry over a session whose previous analysis was left `degraded` or `failed`. The
server half (`@neurologyca/capture-server`) does read it: `analyze()` exposes
`AnalyzeResult.keptPrevious` and, more authoritative, `AnalyzeResult.fromCache`
(`boolean | null` — the JSON root's own `from_cache`; `null` when the Engine does not send it,
which is different from `false`); `analyzeForAudiences()` throws `E_AUDIENCE_KEPT_PREVIOUS` instead of
returning a read the Engine did not generate for the audience just requested — see the README of
`@neurologyca/capture-server`.

#### The baseline, before any session

The baseline is a separate flow: it belongs to no protocol, it is not interpreted, and **it can always be
redone**. The pattern is to ask for it on entry and when it expires.

```ts runnable
import { createProtocolClient } from '@neurologyca/capture'

const client = createProtocolClient({
  baseUrl: '/engine',                                   // capture-server's proxy: no getToken
  taxonomy: { contextId: 'your_context_id' },
})
```

```ts
const info = await client.getBaselineInfo('user-7')     // null = there is none
if (info === null || !info.isValid) {
  try {
    const out = await client.captureBaseline({
      userId: 'user-7',                      // the external_id, NOT an internal id
      source: { type: 'webcam' },
      durationMs: 30_000,                    // 30 s by default, up to 60 s
      onProgress: ({ fraction }) => console.log(`${Math.round(fraction * 100)}%`),
    })
    // `true` = the Engine confirmed it received the whole sequence. `null` = it did not say
    // (the Engine did not report it); never `false`: that case does not resolve, it throws.
    console.log(out.complete)
  } catch (e) {
    if (e instanceof BaselineIncompleteError) {
      // Every request answered 202 and STILL there is no baseline. The whole capture has to be
      // repeated: the frames are no longer in memory.
      console.warn(e.message, e.missingOrders)
    }
  }
}
```

⚠️ **The 202 means QUEUED, not «baseline updated».** The computation is asynchronous: a `GET`
right afterwards may still say there is no baseline.

⚠️ **A 202 on every request does not guarantee the baseline exists.** The Engine reports in the `Final` packet how many
packets it received and which ones it is missing; if any is missing it **does not compute the baseline** and `captureBaseline()`
throws `BaselineIncompleteError` (§7.2) instead of resolving as if it had gone well. Against an Engine
that does not report it, `complete` is `null` and the SDK does not throw: «complete» cannot be told apart
from «it did not say».

⚠️ **`isValid` is `true` only for a baseline that has not expired and that the Engine judged valid.** A baseline the
Engine marked invalid, or one that expired, gives `false`. The SDK does not expose the `GET`'s own state, nor an attempt
id: the `GET` does not carry one.

⚠️ **`lastUpdatedAt` and `expiryDays` are nullable**: the Engine
may not send them, and «absent» is not the same as «0» or «''». Check them before using them
to paint a date or a countdown.

The errors of `captureBaseline()` are in the table of §7.2, next to `BaselineRequestError`.

#### What a baseline sends, and how it is cut

- **Frames without a face are sent.** Inside the baseline's window a frame with no face (empty `landmarks` and
  `blendshapes`) travels with `headPose: null` and no `rppg`, and the Engine judges the attempt: one with too many of
  them is stored and comes out `invalid` (its `baseline.computed` says so). A frame with a face and no pose is sent
  too (`framesWithoutPose`). A frame that is neither a face (478 landmarks and 52 blendshapes) nor no face (both empty)
  —one empty and the other not, or a wrong count such as 468 + 52— is never sent: it counts in
  `framesMalformedDropped` and warns `frames.malformed`. `framesSentWithoutFace` against `framesReceivedWithoutFace`
  (what the Engine counted) checks the path end to end. `captureProtocol` does not change: it still sends no frame
  without a face or without a pose.
- **So `E_EMPTY_STEP` is almost unreachable in a baseline**: what it used to catch, an attempt with no face, is now the
  Engine's to judge (`invalid`). The startup does not change: it waits for a first frame with a face and a pose and,
  without one, fails with `E_CAPTURE` (`CaptureStartError`, stage `'first-frame'`, reason `'timeout'`) after 15 s.
- **A lost camera always cuts it**, with `{ type: 'webcam' }` and `{ type: 'stream' }`: from the first frame until the
  window closes, a video track that ends, or that is found `ended`, rejects at once with `CaptureLostError`
  (`E_CAPTURE_LOST`) and **the Final is not sent**. Before the first frame it is `CaptureStartError`. A `muted` track,
  or a live one with no frames, does not cut: `no-frames` rises, and `stopOn: { 'no-frames': n }` cuts it if you want.
  For the end of a file to be the end of the source (the Final goes with what was captured), use `{ type: 'video' }`.
- **`stopOn`, only if you ask for it** (off by default; only `captureBaseline` has it, a protocol is never cut by
  quality). `stopOn: { 'no-face': 5000 }` cuts once `no-face` has stayed raised 5 000 ms, with `CaptureQualityError`
  (`E_CAPTURE_QUALITY`, `flag`, `ms`) and no Final. The rules:
  - it only watches from the frame after the first one with a face and a pose until the window closes: it never brings
    forward the `E_CAPTURE` of the startup;
  - the count starts when the flag is RAISED, so the time without a face before the cut is `raiseMs + ms`; media time
    for the per-frame flags, wall time (a 250 ms tick) for `no-frames` and `hidden`;
  - a gap, or a hidden tab, breaks the count of the per-frame flags: a stall never cuts for `no-face`. `no-frames` is
    not raised with the tab hidden and its count pauses meanwhile, so it never cuts a hidden tab;
  - `stopOn: { hidden: n }` counts wall time, and a hidden tab slows the timers to about one per second: the cut can
    come up to ~1 s late, or only when the person comes back to the tab;
  - two flags due in the same tick: the first in the order of `QUALITY_FLAGS` wins; the error's `ms` is the duration
    you set;
  - a flag that cannot be evaluated in that session (`low-light` without the face's light) never cuts;
  - an unknown flag throws `UnknownOptionError`; a duration that is not a finite number > 0, or `stopOn` with
    `qualityFlags: false`, throws `BaselineRequestError`; both before opening the camera.
- **What to do with each.** `E_CAPTURE_LOST`, `E_CAPTURE_QUALITY` and `E_CAPTURE` with `stage: 'first-frame'` (no face in
  time) mean «repeat the baseline with the person», once the cause is fixed; any other `E_CAPTURE` is not the person's
  (with `'face-model'`, offer a reload). A cut of yours with `signal` rejects with `CaptureAbortedError`
  (`E_CAPTURE_ABORTED`).
- **After a cut nothing arrives**: with no Final the Engine stores nothing and closes the open session by itself; no
  `baseline.computed` comes, and no `session.abandoned` either. Do not wait for either: decide with the rejection.

**Your own criterion: `onQualityFlags` and `signal`.** `stopOn` counts one flag at a time. To cut on something else
—two flags together, your own times— listen to the changes and abort with your `AbortController`:

```ts runnable quality
import {
  createProtocolClient, CaptureAbortedError, CaptureLostError, CaptureQualityError, CaptureStartError, type QualityFlag,
} from '@neurologyca/capture'

declare const ui: { hint(flags: QualityFlag[]): void; done(): void; repeatBaseline(): void }   // your screens

const client = createProtocolClient({ baseUrl: '/engine', taxonomy: { contextId: 'your_context_id' } })
const CUT_ON: QualityFlag[] = ['no-face', 'off-center']   // your criterion: either of them…
const CUT_AFTER_MS = 4_000                                  // …for 4 s in a row

const controller = new AbortController()
let cut: ReturnType<typeof setTimeout> | null = null
try {
  await client.captureBaseline({
    userId: 'user-7',
    source: { type: 'webcam' },
    signal: controller.signal,
    onQualityFlags: (e) => {
      ui.hint(e.flags)                                        // the correction message of each raised flag
      // A gap moves the per-frame flags to e.unevaluated: they leave e.flags, and the count starts again.
      const bad = e.flags.some((f) => CUT_ON.includes(f))
      if (bad && cut === null) cut = setTimeout(() => controller.abort(), CUT_AFTER_MS)
      if (!bad && cut !== null) { clearTimeout(cut); cut = null }
    },
  })
  ui.done()
} catch (e) {
  // A cut baseline sends no Final and nothing arrives after it (no baseline.computed): repeat it with the person. So
  // with no face in time; any other CaptureStartError (the face model did not load, the source) is not the person's.
  if (e instanceof CaptureAbortedError || e instanceof CaptureLostError || e instanceof CaptureQualityError
    || (e instanceof CaptureStartError && e.stage === 'first-frame')) ui.repeatBaseline()
  else throw e
} finally {
  if (cut !== null) clearTimeout(cut)
}
```

The count lives in your timer, so it goes by wall time; `onQualityFlags` only fires on a change, and a gap moves the
per-frame flags to `unevaluated`, so a stall clears it as `stopOn` would.

#### Baseline before the capture: `client.openStream`

To have a valid baseline before the protocol, open the enrolment's stream from the baseline screen, before
`captureProtocol`. The Engine reports the state of the person's baseline on that stream, and the `captureProtocol` of
the same `userProtocolId` that comes after, on the same client, listens on that same connection instead of opening a
second one. It works the same whether the baseline is done on the same page just before the protocol or at another
moment: what matters is that the stream is open while the baseline is being computed.

```ts runnable stream
import {
  createProtocolClient, BaselineIncompleteError, CaptureLostError, CaptureQualityError, CaptureStartError, type ProtocolStreamHandle,
} from '@neurologyca/capture'

declare const ui: { goToStudy(): void; repeatBaseline(): void }   // your screens

const client = createProtocolClient({ baseUrl: '/engine', taxonomy: { contextId: 'your_context_id' } })
const userProtocolId = '9f8e7d6c-5b4a-4321-8fed-cba987654321'    // the study's enrolment
const userId = 'user-7'                                           // its externalId
const STATUS_MS = 5_000                                           // the cap on the first baseline.status
const WAIT_MS = 120_000                                           // the cap on the wait: always have one

let handle: ProtocolStreamHandle | null = null

async function baselineScreen(): Promise<'valid' | 'repeat'> {
  let valid = false                       // a valid baseline, whoever's attempt it was
  let heard = false                       // a baseline.status arrived
  const invalid = new Set<string>()       // the attempts seen invalid, lower-case
  let wake = () => {}
  const seen = (status: string | null, id: string | null) => {
    if (status === 'valid') valid = true
    else if (status === 'invalid' && id !== null) invalid.add(id.toLowerCase())
    wake()
  }
  const waitUntil = async (done: () => boolean, ms: number) => {
    const deadline = Date.now() + ms
    while (!done() && Date.now() < deadline) {
      await new Promise<void>((r) => {
        const t = setTimeout(r, deadline - Date.now())
        wake = () => { clearTimeout(t); r() }
      })
    }
  }
  // Before the baseline. A second call replaces this handle, if no capture is using it.
  handle = client.openStream(userProtocolId, {
    onBaselineStatus: (e) => { heard = true; seen(e.status, e.baselineAttemptId) },   // after every (re)connection
    onBaselineComputed: (e) => seen(e.status, e.baselineAttemptId),   // maybe before captureBaseline resolves, maybe twice
  })
  // 1. A valid baseline already? The first baseline.status says so right after connecting.
  await waitUntil(() => heard || valid, STATUS_MS)
  if (valid) return 'valid'                                         // no baseline to capture
  if (!heard) {
    // No baseline.status in time (an Engine without these events, a proxy without /stream): ask the Engine.
    // A failed question (a proxy that does not forward the GET, the network) is no valid baseline: capture it.
    const stored = await client.getBaselineInfo(userId).catch(() => null)
    if (stored !== null && stored.isValid) return 'valid'
  }
  // 2. Otherwise, capture it.
  let mine: string | null = null
  try {
    const out = await client.captureBaseline({ userId, source: { type: 'webcam' } })
    mine = out.baselineAttemptId?.toLowerCase() ?? null              // absent when the Engine does not send it
  } catch (e) {
    // Nothing was computed (an incomplete capture), or nothing will be (no face in time, a lost camera, a stopOn cut).
    // Any other CaptureStartError (the face model did not load, the source) is not solved by repeating with the person.
    if (e instanceof BaselineIncompleteError || e instanceof CaptureLostError || e instanceof CaptureQualityError
      || (e instanceof CaptureStartError && e.stage === 'first-frame')) return 'repeat'
    throw e
  }
  const mineInvalid = () => mine !== null && invalid.has(mine)
  await waitUntil(() => valid || mineInvalid(), WAIT_MS)
  if (valid) return 'valid'
  if (mineInvalid()) return 'repeat'
  // Nothing in time (a lost event, or an Engine without these events): ask the Engine.
  const info = await client.getBaselineInfo(userId).catch(() => null)   // a failed question: repeat
  return info !== null && info.isValid ? 'valid' : 'repeat'
}

// Only from the person's click, after consent: captureBaseline opens the camera.
if (await baselineScreen() === 'valid') ui.goToStudy()   // its captureProtocol of userProtocolId reuses this stream
else ui.repeatBaseline()
// The person leaves without reaching the study: handle?.close()
```

What the example does, and why:

- **`client.openStream(userProtocolId, options)`** opens `GET /stream/{userProtocolId}` with the client's token,
  transport and reconnection, and returns a `ProtocolStreamHandle` (`userProtocolId`, `closed`, `close()`). Its options,
  `OpenStreamOptions` ([`SDK-OPTIONS.md`](SDK-OPTIONS.md) §1.15), are all optional: `onConnected`, `onBaselineStatus`,
  `onBaselineComputed`, `onWarning` (`stream.unavailable`, `stream.unknown-event`) and `onClose`. An exception thrown
  by one of them is swallowed and does not cut the connection. It does not take the pair's capture slot. An unknown
  option, one present that is not a function, or a `userProtocolId` that is not a non-empty string, throws `UnknownOptionError` before anything opens. Live
  only: `createRecordingClient` does not have it, and `createProtocolClient({ mode: 'record' })` throws
  `UnknownOptionError` (a recording does not use the stream).
- **The two events**, read from the top level of the event's data (not from a `payload`):
  - `baseline.status` → `onBaselineStatus(e)`, a `BaselineStatusEvent`: `{ status, baselineAttemptId, lastUpdatedAt, raw }`,
    with `status` a `BaselineState` (`'valid' | 'invalid' | 'expired' | 'missing'`). It comes right after every
    connection, and **again on every reconnection**. With `'missing'`, `baselineAttemptId` and `lastUpdatedAt` are
    `null`; the id is `null` too for a baseline stored before the Engine recorded attempt ids.
  - `baseline.computed` → `onBaselineComputed(e)`, a `BaselineComputedEvent`: `{ status, baselineAttemptId, timestamp, raw }`,
    with `status` `'valid' | 'invalid'`: an attempt finished computing. The Engine sends it to the streams of every
    enrolment of the person.
  - A `status` outside its list is `null`, and so is an id or a date that is not a non-empty string; `raw` carries the
    event's data as it came. Absent is not zero.
- **The decision rule.**
  - **First, before any capture**: the first `baseline.status`, right after connecting. `valid` → go to the study
    without capturing a baseline. If none arrives within a few seconds, ask `getBaselineInfo()`. Only when neither says
    valid, call `captureBaseline()`.
  - Then, `valid` in either event (`baseline.status` or `baseline.computed`, whoever's attempt the id names) → go to the
    study. What is wanted is a valid baseline, not «my attempt came out valid».
  - `invalid` in a `baseline.computed` or a `baseline.status` with the id of **your** attempt → repeat the baseline.
  - Neither before your cap → repeat, or ask with `getBaselineInfo()`.
- **Match by `baselineAttemptId`, ignoring case**, never by order of arrival or by clock. `captureBaseline()` returns your
  attempt's id in `BaselineCaptureResult.baselineAttemptId` (that of the `Final`: within one call the id can change), and
  `BaselineIncompleteError.baselineAttemptId` carries it too; both are absent (the key is not there) when the Engine does
  not send it. The dates come in different formats and from different clocks: do not compare `lastUpdatedAt` with the
  time you started, nor two dates with each other as text.
- **`baseline.computed` can arrive before `captureBaseline()` resolves**: keep what arrives and match it when it
  resolves, as the example does with its set of ids. It can also **arrive twice** for the same attempt, and it **can be
  lost**: one published while the stream reconnects is not sent again. The `baseline.status` of the reconnection covers
  it, with the id.
- **`baseline.status` describes the stored baseline, not the last attempt.** An attempt without a face is stored too, and
  comes out `invalid` like any other invalid attempt; an `invalid` attempt over a valid baseline still in force leaves
  `valid` with the old id. Without your attempt's id, a `baseline.status` is not its result; with it, it is. The Engine
  reads a stored baseline marked invalid as `invalid` even once it has expired, and any other one not expired as
  `valid`.
- **A cap on the wait, always.** There are paths on which no `baseline.computed` comes (a session without frames, an
  attempt left behind, a baseline cut with no Final, a failure inside the Engine), and against an Engine without these events `openStream` connects
  and no `baseline.status` ever arrives: wait with a deadline, and fall back on `getBaselineInfo()`. These events only
  exist where the Engine has deployed them (today, its development environment).
- **A capture token can do the baseline of its participant**: the `userId` of `captureBaseline` must be the
  `externalId` of the enrolment the token was issued for, or the Engine answers 403 (`CAPTURE_TOKEN_SCOPE`): `captureBaseline()` rejects at the first
  attempt with `BaselineRequestError`, and repeating it with the person does not fix it, the `userId` does. The Engine
  limits `/users/{userId}/baseline` per capture (its `captureId`) and minute (20 `POST` and 10 `GET`): renewing the token of the same capture gives no new quota; past them the SDK waits by
  itself, with `transport.rate-limited` (§7.4). Do not call `getBaselineInfo()` more than once every 6 s. A proxy of your
  own must forward `GET /users/{userId}/baseline` too, not only the `POST`: `getBaselineInfo()` is that `GET`, and it
  rejects (an `HttpError`) when the route is missing, as on a 403, a 5xx or a network failure; it resolves `null` only
  when the Engine says there is no baseline. The example reads a rejection as «not valid».
- **The current token on every reconnection.** The stream reconnects for as long as it is open, and the Engine closes it
  when its token expires. Behind `capture-server`'s proxy the proxy puts the current token on each request; with
  `getToken`, return its `expiresAt` so that the transport renews it.

How long a handle lives:

- **A handle serves one capture.** The `captureProtocol` of the same `userProtocolId` on the same client listens on its
  connection, also a capture that was still starting when you called `openStream` (before it opened its stream). The
  handle and the connection close when that capture ends, whatever its ending (`stop()`, a cancel, an invalidation, a
  startup failure once it was listening): `onClose('capture-ended')`, before the capture's `onReport`. A startup failure
  before it listens does not touch the handle, and the retry uses the same stream. A `stop()` that rejects with
  `PlanIncompleteError` ends nothing: the handle stays open. Two captures of the same enrolment and different mechanics
  share it until the second one ends.
- **A handle that never reaches a capture is closed with `close()`** (`onClose('closed')`): when the person leaves the
  baseline screen without going on, for example. A `close()` while a capture uses it stops the handle at once (no more
  callbacks), and the connection stays until that capture ends. `close()` is idempotent and `closed` says whether it
  is closed. `onClose` is called once and synchronously, and an exception it throws is swallowed. `StreamCloseReason`
  (`'closed' | 'capture-ended' | 'replaced'`) may gain reasons: keep a default branch.
- **Another `openStream` of the same `userProtocolId`** replaces a handle that no capture uses (`onClose('replaced')` on
  the old one, before the new one is returned). While a capture of that enrolment uses this client's stream of it (its
  handle's, its own, or the connection of a closed handle still kept for its capture), it throws `StreamInUseError`
  (`E_STREAM_IN_USE`) until that capture ends: `openStream` never opens a second connection to an enrolment that
  already has one in this client. Do not reopen it from `onClose('replaced')`: an `openStream` of the same
  `userProtocolId` called from there throws `StreamInUseError`, because the `openStream` that replaced the handle is
  already opening the new one.
- **One registry per client**: the `openStream` of one client is never reused by the capture of another, and a
  `captureProtocol` with no open handle of its enrolment opens its own stream, as before.
- **During the study**, `baseline.status` and `baseline.computed` reach the handle only: the capture neither delivers
  them nor warns about them.
- **Known limits.** A connection that dies without closing is not detected: a capture attached to it waits for the
  interpretation for the whole `analyzeTimeoutMs` instead of 120 s, and then reads it with the same `/analyze`. A 401 or
  403 from the stream is retried like any close (§3.5). The SDK does not expose the `status` of the `GET`, which does not
  carry the attempt id either: its `isValid` already requires `valid` (above). A capture that attaches to a handle whose
  stream connected and later keeps failing gets the `stream.unavailable` text meant for a stream that never opened
  (it could not open `/stream/{userProtocolId}`, check the proxy): the stream did open, and then went down.

#### Calibrating the gaze before the baseline: `client.calibrateGaze`

The eyetracker (`createGazeTracker`, [`SDK-OPTIONS.md`](SDK-OPTIONS.md) §3.2) feeds on the camera's frames: inside
`captureProtocol` the capture feeds it. To calibrate it **before** the baseline, when no capture is running yet,
`client.calibrateGaze(opts)` is a capture of its own: it opens the camera, hands each face to the tracker while
`gaze.calibrate()` shows its points, stops reading the camera and resolves with the `CalibrationReport`. It sends nothing to
the Engine (no request, no session, no stream, no startup report), opens no microphone and produces no
`SessionReport`. The calibrated tracker then goes to `captureProtocol({ gaze })`, and its frames carry `gaze` from the
first one; the recalibrations stay inside the protocol, as always.

```ts runnable calibration
import { createProtocolClient, createGazeTracker, type CalibrationNotice, type CalibrationTarget } from '@neurologyca/capture'

declare const camera: MediaStream   // the camera your page opened, kept open for the three captures
declare const ui: {
  drawPoint(t: CalibrationTarget | null): void; showNotice(n: CalibrationNotice | null): void; askToRepeat(): Promise<void>
}

const client = createProtocolClient({ baseUrl: '/engine', taxonomy: { contextId: 'your_context_id' }, keepPrepared: true })
const source = { type: 'stream' as const, stream: camera }
const gaze = createGazeTracker()
const userId = 'user-7'
const userProtocolId = '9f8e7d6c-5b4a-4321-8fed-cba987654321'
const protocolMechanicId = '1a2b3c4d-0000-4000-8000-000000000001'

// Only from the person's click, after consent, in fullscreen.
let report = await client.calibrateGaze({ gaze, source, managedBySdk: true, onTarget: ui.drawPoint, onNotice: ui.showNotice })
if (!report.ok) {
  await ui.askToRepeat()
  report = await client.calibrateGaze({ gaze, source, onTarget: ui.drawPoint })
}
await client.captureBaseline({ userId, source })
const session = await client.captureProtocol({ userProtocolId, protocolMechanicId, source, gaze })
await gaze.recalibrate({ onTarget: ui.drawPoint })   // a short one, before the first step
// the steps, with gaze.setStimulus(...) around each one, then:
await session.stop()
client.release()
```

What the example does, and why:

- **The order.** `createProtocolClient({ keepPrepared: true })` → `calibrateGaze({ gaze, source })` → read the report →
  `captureBaseline({ userId, source })` → `captureProtocol({ …, gaze, source })` → a short `gaze.recalibrate()` before
  the first step → the stimuli → `client.release()`. With `keepPrepared` the calibration borrows and hands back the
  face model as a baseline does, so it loads once for the three captures; without it, it loads three times.
  `client.release()` goes at the end, as in every client with the option.
- **The same camera and the same `source` in the three calls.** Open the camera once and pass it as
  `{ type: 'stream', stream }`: the SDK never stops the tracks of a `stream` you pass, so it stays open between the
  calls. Another camera or another resolution between the calibration and the protocol moves the gaze, and nothing
  warns of it.
- **Reading the report.** `ok`, `warnings` (`low-frame-rate`, `weak-vertical-signal`, `head-moved`, `glasses`), and
  `samples` against `points × 15` (15 samples per point) next to `quality.framesPerSecond`: 10 samples already give
  `ok: true`, so an `ok` with far fewer samples than `points × 15` saw the face little. `ok: false` resolves; it does
  not throw.
- **Repeating is calling it again with the same `gaze`.** A new calibration erases the previous one when it starts, so
  a repeat that fails leaves `gaze.calibrated` `false`; if you want the earlier one, keep `gaze.history` before
  calling. With `managedBySdk: true` the SDK repeats once on its own when it can help.
- **How long.** ~41 s with the 25 default points; up to ~93 s with `managedBySdk` and one repeat. The short
  recalibration, ~14 s.
- **The startup** has the baseline's stages without `engine-session`: `engine-setup`, `device`, `camera`,
  `face-model`, `first-frame`, and `speech` always `skipped`. `onStartupStage` receives them with
  `kind: 'calibration'`; no `startup.ready` arrives and no startup report is sent, even with `startup.report`. The
  startup is over at the first `onTarget` (or `onNotice`, with `managedBySdk`).
- **Errors, with the baseline's codes**, so the same handling serves: no face in time is `CaptureStartError`
  (`E_CAPTURE`) with `stage: 'first-frame'`; a face model that does not load, `stage: 'face-model'`; the camera lost
  midway, `CaptureLostError` (`E_CAPTURE_LOST`); your `signal`, `CaptureAbortedError` (`E_CAPTURE_ABORTED`). And two of
  its own, both before the camera opens: `CalibrationRequestError` (`E_CALIBRATION_REQUEST`) and
  `CalibrationInProgressError` (`E_CALIBRATION_IN_PROGRESS`), §7.2. A capture whose `stop()` rejected with
  `PlanIncompleteError` is still running until its `abort()`: until then `calibrateGaze` throws
  `E_CALIBRATION_REQUEST`.
- **Live only.** `createRecordingClient` has no `calibrateGaze`, unlike `captureBaseline`, and in
  `createProtocolClient({ mode: 'record' })` it throws `UnknownOptionError`.
- **Fullscreen before calibrating, and keep it.** The gaze comes out in % of the window it was calibrated in
  (`gaze.calibratedWindow`). A capture with that tracker warns `gaze.window-changed` (`onWarning`) when the window
  settles at another size; the browser's zoom triggers it too. The gaze is still sent. After the warning, calibrate
  again with a full `calibrate()`: whether `recalibrate()` is enough is not measured.
- **Limits.** Nothing warns when the window moves to another monitor of the same size, with pinch zoom, in a scrolled
  iframe, or with another camera or resolution. A `stream` taken from a video file cannot be told from a camera, so it
  is calibrated although nobody follows the points. On a phone, the address bar appearing or hiding changes
  `innerHeight` by more than 4 px and triggers the warning.

#### Checking the placement before the baseline: `client.watchQuality`

A placement screen (is the person seen well, and what to fix) needs the quality flags before anything is recorded.
`client.watchQuality(opts)` gives them with nothing sent to the Engine: it opens the camera, hands each kodec frame to
the same quality monitor as the baseline and the capture —the same seven flags, thresholds and stability, from the same
`qualityFlags` of the client and the call—, and runs until you stop it. No request, no session, no stream, no startup
report, no microphone and no `SessionReport`. It resolves with a `QualityWatch`: `stop()` ends it and resolves with
the `QualitySummary` (`steps: []`); `done` rejects if something cuts it first.

```ts runnable watch
import { createProtocolClient, type QualityFlagsEvent, type QualityValuesEvent } from '@neurologyca/capture'

declare const camera: MediaStream   // the camera your page opened, kept open for every call
declare const ui: {
  showFlags(e: QualityFlagsEvent): void; drawGuide(e: QualityValuesEvent): void; personIsReady(): Promise<void>
}

const client = createProtocolClient({ baseUrl: '/engine', taxonomy: { contextId: 'your_context_id' }, keepPrepared: true })
const source = { type: 'stream' as const, stream: camera }
const userId = 'user-7'
const userProtocolId = '9f8e7d6c-5b4a-4321-8fed-cba987654321'
const protocolMechanicId = '1a2b3c4d-0000-4000-8000-000000000001'

// While the person reads the instructions: prepare() is refused while a watch runs.
await client.prepare()
// Only from the person's click, after consent.
const watch = await client.watchQuality({ source, onQualityFlags: ui.showFlags, onQualityValues: ui.drawGuide })
try {
  await Promise.race([ui.personIsReady(), watch.done])   // done rejects if the camera is lost while waiting
} finally {
  await watch.stop()   // always the same promise, and it never rejects
}
// client.calibrateGaze({ gaze, source, onTarget }) goes here when you calibrate the gaze (above).
await client.captureBaseline({ userId, source })
const session = await client.captureProtocol({ userProtocolId, protocolMechanicId, source })
// the steps, then:
await session.stop()
client.release()
```

What the example does, and why:

- **The order.** `createProtocolClient({ keepPrepared: true })` → `prepare()` → `watchQuality({ source })` until the
  person is well placed → `stop()` → `calibrateGaze` if you calibrate the gaze (above) → `captureBaseline` →
  `captureProtocol` → `client.release()`. With `keepPrepared` the watch borrows and hands back the face model as a
  baseline does, so it loads once for every call; the same camera and the same `source` go to every call, opened once
  as `{ type: 'stream', stream }` (the SDK never stops the tracks of a `stream` you pass, however the watch ends).
- **`prepare()` goes before the watch.** While a watch runs, `prepare()` rejects with `PrepareError`
  `'capture-in-progress'`, and a preparation still loading when the watch starts can be cut. Prepare while the person
  reads the instructions and wait for it, then watch.
- **From the first frame, with or without a face.** The call resolves with kodec's first frame, face or not: a person
  out of the picture is `no-face`, not a failure. The flags and values of that first frame, and a `hidden` if the page
  is already hidden, can reach your callbacks before the call resolves. A baseline, by contrast, waits for the first
  face before it starts watching. Waiting for the first frame only fails when **no** frame arrives at all, after 15 s
  (longer only after a model reload, up to `startup.timeouts.vision.totalMs`): `CaptureStartError` with
  `stage: 'first-frame'`, `reason: 'timeout'` and the message `first-frame.no-frames`.
- **`onQualityFlags` and `onQualityValues`; at least one.** `onQualityFlags` hears each change, the same
  `QualityFlagsEvent` as in a capture with `stepOrder: null`. `onQualityValues` hears every frame kodec delivers,
  `{ values, face, atMs }` (`QualityValuesEvent`): the values to draw a continuous guide (`null` is not measured).
  A watch with neither throws `QualityWatchRequestError`. An exception thrown by them is swallowed.
- **`qualityFlags` always on.** The call's `qualityFlags` tunes them key by key over the client's, but a watch never
  runs without them: the client's `false` does not apply (with nothing on the call, the defaults), and `false` on the
  call, or a value out of range, throws `QualityWatchRequestError`.
- **No callback after the end.** Once `stop()`, a cut or your `signal` ends the watch, your callbacks are
  disconnected: no final `cleared` arrives, so clear your interface yourself when you stop.
- **A `no-frames` after a reload.** When kodec reloads the face model in the middle (a lost GPU context, say), no frame
  arrives for a while, and `no-frames` can rise for some 3-4 s; it clears with the next frame.
- **What cuts it.** A camera lost (unplugged, revoked, taken by another app) makes `done` reject with
  `CaptureLostError` (`E_CAPTURE_LOST`); its `detectedBy` can be `'track-ended'`, `'track-state'` or
  `'codec-failed'` (the face analysis stopped working), depending on the browser: do not branch on one. Your `signal`
  makes it reject with `CaptureAbortedError`. Before the call resolves, the same failures reject the call itself. After
  a cut, `stop()` still resolves with the summary up to the cut. If nobody listens to `done`, its rejection does not
  reach `unhandledrejection`.
- **One at a time.** A second `watchQuality` while one runs throws `QualityWatchInProgressError`
  (`E_QUALITY_WATCH_IN_PROGRESS`), and so do `captureProtocol`, `captureBaseline` and `calibrateGaze` while a
  watch runs; a watch while a capture or a baseline of the client runs throws `QualityWatchRequestError`
  (`E_QUALITY_WATCH_REQUEST`), and while it calibrates, `CalibrationInProgressError` (§7.2). After
  `await watch.stop()`, or a rejection, the client is free at once.
- **React mounts twice.** With StrictMode an effect runs, is cleaned up and runs again: abort the first watch with its
  `signal` and let the second call wait until the first has settled.

```ts
// React's StrictMode runs an effect twice in development: abort the first watch and let the second wait until the
// first has settled, or it throws QualityWatchInProgressError.
let previous: Promise<unknown> = Promise.resolve()   // outside the component
useEffect(() => {
  const ctl = new AbortController()
  const call = previous.then(() => client.watchQuality({ source, onQualityFlags: setFlags, signal: ctl.signal }))
  previous = call.then((w) => w.done, () => undefined).catch(() => undefined)
  return () => ctl.abort()
}, [])
```

- **When `keepPrepared` does not save the second load.** The face is loaded again after the watch if what
  `prepare()` prepared has the speech alive and kodec does not keep it at the stop, after `client.release()` during
  the watch, and when kodec does not hand the face back at the stop (a reload in flight or failed, a face that kept
  failing on every frame, or a lost GPU context).
- **The startup** has the calibration's stages: `engine-setup`, `device`, `camera`, `face-model`,
  `first-frame`, and `speech` always `skipped`, with `kind: 'quality-watch'` in `onStartupStage`; no startup report
  is sent, even with `startup.report`.
- **Live only, from a camera.** `source` is `{ type: 'webcam' }` or `{ type: 'stream', stream }`; a client in
  `mode: 'record'` throws `UnknownOptionError`. There is no `stopOn`: a watch cuts nothing, it only reports.

### 3.4 · Client options

All the options of `createProtocolClient` and of `captureProtocol`, with their defaults, are in
[`SDK-OPTIONS.md`](SDK-OPTIONS.md). Here, the ones that change a capture's behaviour in a way the table does not
show: capture quality, which media was shown, capturing without interpretation, capturing from a file, the throttled tab, what happens
after a failure, long captures, how much was transcribed, a capture token in the browser and reloading the page.

#### Capture quality: `qualityFlags` and `onQualityFlags`

Seven flags, `QUALITY_FLAGS` (`no-face`, `head-pose`, `off-center`, `face-small`, `low-light`, `no-frames`, `hidden`),
watch every live capture, every baseline and every `client.watchQuality()`, on by default: `qualityFlags` on the client or on a call tunes them or turns
them off, and `onQualityFlags` on a call hears each change. They are there so you can tell the person what to fix while
there is still time. They travel nowhere: the Engine receives the same frames with them or without them. The SDK paints
nothing: the texts are yours, and the table suggests one per flag.

The per-frame flags are read from every frame kodec delivers, also from those a capture does not send:

| Flag | Raised when | Default | Unit | Source | Status | What to tell the person |
|---|---|---|---|---|---|---|
| `no-face` | The frame has no face (no landmarks) | — | — | kodec's landmarks | A rule, not a threshold | Keep your face visible, not covered by your hand, your hair or your glasses |
| `head-pose` | The head is pitched up more than `pitchUpDeg` or down more than `pitchDownDeg`, turned more than `yawDeg` or tilted more than `rollDeg` (a limit per direction, not per sign) | `pitchUpDeg` 10, `pitchDownDeg` 20, `yawDeg` 35, `rollDeg` 20 | degrees, clipped to ±90 | kodec's head pose, the same angles the Engine receives | In kodec's head pose a positive pitch is looking down and a negative one is looking up, so the allowed band is −10° to +20° | Put the camera at eye level and keep a steady posture |
| `off-center` | The fraction of the face box inside the frame minus a margin per side is below the minimum | margin `offCenterMarginRatio` 0.07, minimum `offCenterMinInsideRatio` 0.80 | fractions of the frame | The box of the landmarks (needs `featuresMeta`); a face half out of the frame counts as off-centre | Ours, and tolerant by default; to be tuned with measurements | Move to the centre of the picture |
| `face-small` | The height of the face box is below a fraction of the frame's height | `faceSmallMinHeightRatio` 0.15 | fraction of the frame's height | The same box | Provisional | Come closer to the camera |
| `low-light` | The median light of the face is below `lowLightMinLuma` | none: `null` does not evaluate it | luma, 0-255 | The face's light (`values.faceLuma`), reported by kodec 5.1.0 and later; a frame with no reading is not evaluated | No default threshold until it is measured; you can set one | Light from the front; avoid a window or a lamp behind you |
| `no-frames` | No frame for more than 3 000 ms of wall time, or kodec reports a stall with no frames, whichever comes first; cleared by the next frame. Not raised with the tab hidden | 3 000 ms | ms | The SDK's own clock and kodec | Fixed | Check the camera |
| `hidden` | The page is hidden (`document.visibilityState`); cleared when it is visible again | — | — | The browser | Fixed | Come back to this tab |

A strong occlusion ends in `no-face` and a backlight darkens the face (`low-light`): neither is a flag of its own. A
frame with no face evaluates none of the other per-frame flags; one without `featuresMeta` evaluates neither
`off-center` nor `face-small`.

- **The event.** `onQualityFlags(e)` is an option of each `captureProtocol`, `captureBaseline` and `watchQuality` call, not of the
  client, and it fires only when the raised or unevaluated flags change:
  `{ flags, raised, cleared, unevaluated, atMs, stepOrder, values }`. `flags` are the raised ones now; `raised` and `cleared`, what this change raised and
  cleared; `unevaluated`, the per-frame flags that cannot be evaluated now (no frames, no face, no pose, no
  `featuresMeta`, no face light). `cleared` is only «raised → clear»: a raised flag that can no longer be evaluated
  moves to `unevaluated`, not to `cleared`. Every list follows the order of `QUALITY_FLAGS`. `atMs` is the wall
  clock (epoch ms); `stepOrder` is the step of the last frame, `null` outside a step and always in a baseline and a watch. An
  exception thrown by it is swallowed.
- **`values` is not a continuous stream.** It is the last measure when the change happened: `pitchDeg`, `yawDeg`,
  `rollDeg`, `insideRatio`, `faceHeightRatio`, `faceLuma`; `null` is not measured. For a live value (a centring
  guide, say) before the baseline, use `client.watchQuality({ onQualityValues })`: the same values on every frame kodec
  delivers (§3.3, «Checking the placement before the baseline»). During a capture, the client's `onLive` (the pose,
  ~30 Hz) and `onLandmarks`; they do not arrive during `captureBaseline`, where `values` is all there is.
- **Stability.** A per-frame flag is raised once its condition has held for `raiseMs` (500) and cleared once it has been
  gone for `clearMs` (500), in media time (the frames' `clientTsMs`). It starts unevaluated. The session flags change
  at once.
- **Gaps, and the two clocks.** A wall-clock tick every 250 ms watches the frames: after more than `gapMs` (1 000) with
  none, the per-frame flags move to `unevaluated` at that moment (with their event), and they are evaluated again with
  the next frames, their count from zero; that time goes to `unevaluatedMs`, and `no-frames` or `hidden` cover it.
  Media time for the counts, wall time for the gap: a stall or a hidden tab never freezes a `no-face` nor feeds a cut.
- **The hidden tab.** The browser slows a hidden tab's timers to about one per second: the tick, and the cut of
  `stopOn: { hidden }`, can come up to ~1 s late, or only when the person comes back. `no-frames` is not raised with
  the tab hidden, and if it was already raised it stays, but its `stopOn` count pauses while the tab is hidden.
- **At the close**, `qualityFlags` in `stop()`'s `CaptureOutcome`, in the result of `captureBaseline` and in the
  `SessionReport`: `{ frames, unevaluatedMs, byFlag, steps }`. `byFlag[flag]` is `{ frames, ms, longestMs }` (frames
  received while raised, time raised, the longest stretch; media time for the per-frame flags, wall time for
  `no-frames` and `hidden`), or `null` when the flag was never evaluated (`low-light` without the face's light).
  `steps` holds the same per step, with its `stepOrder`; a frame outside every step counts only in the totals, and a
  baseline has `steps: []`. A watch gives the same summary, with `steps: []`, in `stop()`. With the flags off, `qualityFlags` is `null`. In a protocol capture they watch until
  `stop()` or `abort()` stops the camera: the wait for the results and the interpretation after it raises nothing
  and adds nothing, so `byFlag.hidden` ends there while `SessionReport.hiddenMs` goes on until the session closes.
- **Configuration.** `qualityFlags: false | { thresholds?, raiseMs?, clearMs?, gapMs? }` on the client and on each
  call. The call wins key by key, and `thresholds` field by field; `false` on a call turns them off, and an object on a
  call turns them on even if the client said `false`. Ranges: [`SDK-OPTIONS.md`](SDK-OPTIONS.md) §1.16. A value out of
  range throws `UnknownOptionError` in `createProtocolClient` and `captureProtocol` and `BaselineRequestError` in
  `captureBaseline`; an unknown key, `UnknownOptionError`. **`watchQuality` is the exception**: calling it is asking
  for the flags, so the client's `false` does not turn them off there (with nothing on the call, the defaults), and
  `false` on the call, like a value out of range, throws `QualityWatchRequestError`.
- **Where there are none.** Record mode has no live flags: kodec does not run while recording, and
  `captureProtocol` rejects `qualityFlags` and `onQualityFlags` there with `UnknownOptionError`. The processor's
  replay summarises the recording in its `SessionReport.qualityFlags`, with no `onQualityFlags`, without `hidden` or
  `no-frames` (`null`) and reading the gaps from the frames' own times. A limit of this version: the replay **uses the
  defaults** and takes no configuration of the flags.
- **They are not the other «quality».** `quality.warning` (the Engine's stream), `SessionReport.captureQuality`
  (kodec's fps and discards) and `capture.throttled` (the frame rate falling; only in a protocol) do not change and are
  not repeated here.

#### Saying which media was shown

If a step has **several** media and your application chooses which one it shows —for example, several questions in
the answer step, one per take—, the Engine cannot know which one you saw unless you tell it. It is declared when the
step opens:

```ts
const answer = session.plan.steps.find((s) => s.media.length > 1)!   // the step that owns the media
const question = answer.media[weekIndex % answer.media.length]   // your rotation, not the SDK's

await session.step(answer.order).start({ mediaPid: question.pid })
// or: await session.step(answer.order).run({ durationMs: 60_000, mediaPid: question.pid })
```

The SDK sends it as `mediaId` in **every** packet of that step, and the Engine uses it for that step's
`question_text` in what it sends to the interpretation service. Five things worth knowing:

- **It is declared on the step that OWNS the media**, which is not always where it is painted. If the question is read
  during a reading step with no media of its own and belongs to the answer one, it is declared in `answer.start()`.
- **Only that step's pids are accepted**: those of `media[].pid` or, in a cyclic step, those of
  `phases[].mediaPid`. Any other throws `MediaUnknownError` (§7.2) **before** touching anything, and the
  step stays open to a correct `start()`. The SDK checks it before sending because the Engine may not:
  depending on the Engine, a pid that is not that step's is either accepted with a 202 — and the Engine keeps the
  **first** one it receives, so a wrong pid would label the analysis with a question nobody asked, forever — or
  refused with a 400 `KPN-EMO-MEDIA-MISMATCH`, which the SDK reports as `MediaUnknownError` and which invalidates the
  capture. Only the check before sending leaves the step, and the capture, alive.
- **It is declared once, in `start()` or `run()`.** `end()` does not accept it: two places would allow saying
  one thing on open and another on close, and the Engine would keep the first.
- **Undeclared**, with more than one media and no phases, the `step.media-undeclared` warning (§7.4) comes out with
  the possible pids. With a single media it is not needed: the Engine resolves it on its own.
- ⚠️ **An Engine that does not know the field may discard it silently, with a 202.**
  `SessionReport.steps[].mediaPid` says what **was sent**, never what was stored; what was stored is seen in
  `admin.getResults(...)`, as that step's `questionText` inside `speech` — which also depends on the media having text in the
  narrative's language.

#### Capturing without interpretation

It is decided **per capture** whether the Engine interprets the session:

```ts
const session = await client.captureProtocol({
  userProtocolId, protocolMechanicId, source: { type: 'webcam' },
  triggerAnalysis: false,   // absent = true, as always
})
// … the steps, as above …
await session.stop()        // onResult with the HCIs, and it ends in `complete`

// Later, if the interpretation is needed:
const { interpretation } = await client.analyze(userProtocolId, protocolMechanicId)
```

With `false`, the `Final` of the last step travels with `triggerAnalysis: false` and `stop()` calls neither
`/analyze/stream` nor `/analyze`. The HCIs arrive the same. `complete` means they arrived: if
`/results` could not be read (`E_HTTP`) or came back empty (`E_RESULTS_EMPTY`), the session ends in
`timeout` — the same status as `E_RESULTS_TIMEOUT`. An interpretation-finished notice arriving over the SSE during that capture **is ignored**.

`client.analyze(up, pm)` works on the **last** `completed` session of that pair: it is yours as long as no other
completes afterwards. According to the Engine's contract, it generates the interpretation even if that session never
had one. If the Engine is still generating it (`202` with `ANALYSIS_IN_PROGRESS`), `client.analyze()` neither waits nor
throws: it returns `interpretation: null` with **`inProgress: true`** and **`retryAfterMs`**, the wait it asks for before
asking again (`null` when it does not say). On any other answer, `inProgress: false` and `retryAfterMs: null`.

What is lost, **and no failure warns you of it**:

- **That session's interpretation**: the Engine does not call the interpretation service.

`SessionReport.triggerAnalysis` says what was asked for (`false` also on a protocol
that is not interpreted, with the `protocol.not-interpreted` warning), so that a session with no `onInterpretation` is not
read as broken. `mechanicComplete` does not change: the last `Final` still closes the mechanic.

#### Capturing from a video file

With `source: { type: 'video', el }` you need **the first two things, not one or the other**. Starting the video before
calling `captureProtocol` loses ~7 s from the start of the file; starting it in `onStarted`, about a second; and
starting it in `onStarted` **and** rewinding before `step.start()`, nothing.

1. **Start the video in `onStarted`**, not before calling `captureProtocol`. Before, the video runs
   while the SDK prepares the session; and waiting for it to resolve is too late, because the call waits for the
   first frame, which a paused video does not produce. If the `<video>` is still paused 0.5 s
   after the source starts, `captureProtocol` throws `CaptureStartError` saying so. If
   you call `play()` and it is still paused anyway, it is almost certainly the autoplay policy: set
   `video.muted = true`.
2. **And rewind before `step.start()`.** Point 1 alone is not enough: `onStarted` arrives **before**
   kodec loads its model, so the video keeps running without being captured during that load and the
   session's preparation. Rewinding recovers that
   stretch; point 1 is what stops the SDK from waiting for a first frame that never comes. With
   a very short clip and the model loading for the first time, the file can end before
   starting: then `CaptureStartError` says so.
3. **The SDK listens to the `<video>`'s `ended`** and treats it as the end of the source. With `run()`, the step
   closes **at that moment** with the frames it has; with `start()`/`end()`,
   the step stays open until your `end()`. Either way the warning `source.ended` (with `stepOrder`) arrives
   once on `onWarning`, and a later step can no longer be captured (point 6). `captureBaseline` also cuts its
   window at `ended` and sends what it captured. **To use the same file across several steps**, do not let it
   end: set `loop` on the `<video>` (a looping video never fires `ended`) or rewind before it finishes.
   Rewinding **after** `ended` does not reopen the session.
4. When the file ends, kodec warns `capture-stalled` ~3 s later: with a `<video>` that has
   ended it **no longer counts as an error** in `SessionReport.codecErrors`.
5. **Keep the window in view and composited while you capture.** With `{ type: 'video' }` the SDK draws
   the `<video>` onto a canvas from a `requestAnimationFrame`, and the browser
   slows the rAF down when the window is not composited. ⚠️ **`visible` does not mean composited**: a window covered
   by others, driven without interaction, can give `visibilityState: "visible"` and `hasFocus()` `true` with the rAF
   at **1.3 Hz**, and the capture comes out at ~1 fps **with no warning at all**, with the Engine taking it as good.
   Look at `SessionReport.captureQuality`:
   a sustained rate of ~1 fps with a 30 fps file is this.
6. Alternative: `{ type: 'stream', stream: new MediaStream(video.captureStream().getVideoTracks()) }`
   avoids the copy to the canvas (~60 HD copies per second) and **does not draw from a rAF**; whether that makes it
   resilient to a covered window is not proven. In exchange **you lose
   point 1**: the SDK does not see a `<video>`, so a paused video goes back to waiting the 15 s of the
   timeout. `onStarted` receives a preview element of the SDK's and not yours, the tracks are
   yours (stop them yourself), and `HTMLMediaElement.captureStream()` does not exist in Safari.
   **The track ending is the end of the file, not a lost camera.** When the file ends the `captureStream()` track
   ends; with `{ type: 'stream' }` or `{ type: 'video' }`:
   - the open step **closes normally** with `end()` and all its frames, and **closing it on `ended` is
     fine**;
   - neither that `track-ended` nor the `capture-stalled` kodec warns afterwards **counts as an error** in
     `SessionReport.codecErrors`, nor does it come out as a `codec.error` warning;
   - what can no longer be done is **capture one more step**: after the source ends, the next
     `step(n).start()` throws `SessionInvalidError` («the capture source ended»), and from there on
     `stop()`/`abort()` cancel the position (§3.4, «After a failure»). ⚠️ That holds **only after a
     `start()` that already failed**: a direct `stop()` when the file runs out with steps still
     pending still throws `PlanIncompleteError` and leaves the session alive; the way out there is
     `abort()`. A file lasts for as many steps as it lasts.
   With the **webcam** nothing changes: the track that dies with steps pending is still
   `E_CAPTURE_LOST` (§7.1). ⚠️ If the `stream` you pass is from **your own** camera
   (your own `getUserMedia`) and it is lost half-way through a step, the SDK treats it just like a file that
   ends: the step closes with what it has. That track is yours; watch its `ended` yourself.
7. **The canvas takes the video's real size**, and is readjusted when drawing (a `src` set in `onStarted` or a
   `preload="none"` still give `videoWidth` 0 when it is built).
8. **The file's audio.** With `transcribe` on, the SDK takes the soundtrack **of the `<video>`
   itself** and hands it to kodec: what is heard in the file is transcribed, and its acoustic features come out
   too. **It never opens the microphone** with a `video` source. Without `transcribe`, it is still video only. **Give the
   `<video>` its `src` before calling `captureProtocol`**: before its metadata loads, `captureStream()` carries no track
   at all (in Chrome), so the SDK waits for it up to 5 s and, if it does not come, goes on without the audio
   and transcription fails with its explicit error.
   It uses `video.captureStream()` where it exists (Chrome, Edge; `mozCaptureStream` in Firefox), which gives
   the audio **even with the `<video>` `muted`**. Where
   it does not exist (Safari) it takes it through Web Audio, which **with the `<video>` `muted` gives silence**; so
   there it is only used with the video **unmuted**, and with
   `muted` no track is added and transcription fails with its explicit error («no audio track») instead of
   transcribing silence. That route on Safari is **not proven**. Through Web Audio the `<video>`'s sound is
   played through an `AudioContext` from then on, for good, in that page (a browser limitation); it is still
   heard.

#### When the browser throttles the tab

`run()` and your own per-step caps live on `setTimeout`, which Chrome spaces out with the tab
hidden. A 30 s step can last longer; `SessionReport.steps[].durationMs` shows it. The
SDK warns with `capture.throttled` (§7.4) when the fps drop to ≤25 % of the session's **own**
for 3 windows, and `SessionReport.hiddenMs` says how long the page was hidden. With a webcam,
being hidden is not a failure and there is no warning of its own. Partial packets also go out by **size**:
each packet carries at most **300 frames and 3,000,000 bytes** of frames (the `Final` included), in time order.
The only one that can pass the byte cap is a packet of a single frame that passes it by itself. With a high `batchMs`
or `fps` > 30 the partials go out earlier than the timer would have set.

#### After a failure

When a failure invalidates the session (a usage 400, `E_CONFLICT`, `E_STEP_LOST`, `E_UPLOAD_FAILED`,
`E_CAPTURE_LOST`; and also the `start()` of a step requested when a `stream`/`video` source has already ended):

- `step(n).start()` and `run()` throw `SessionInvalidError` (§7.2) before moving anything; no `Final`
  goes out with `mechanicComplete` or `triggerAnalysis`, so the interpretation is not billed.
- **`stop()` no longer throws `PlanIncompleteError`** on an invalid session: it cancels the position
  **when it is safe**, emits `invalidated` and resolves. `SessionReport.cancel` may come filled in.
  It does not cancel after `E_CONFLICT` (the session is already closed in the Engine) nor after an `E_STEP_LOST` of the
  last `Final` (the Engine may have completed the step; cancelling would abandon it).
- The way out is `abort()` or `stop()`: until then the pair stays locked on this page.

#### Long captures

The Engine aggregates the **whole** step with every packet it processes, so its delay grows with the frames already
sent. Typical delay between a packet's arrival and its processing, in two real sessions:

| accumulated frames | ~1,300 | ~2,650 | ~3,970 | ~5,250 | at the `Final` |
|---|---|---|---|---|---|
| session A | 3 s | 6 s | 40 s | 96 s | **128 s** (5,888 frames) |
| session B | 3 s | 6 s | 41 s | 90 s | **262 s** (7,325 frames) |

Up to ~2,600 frames (~1:40 at 26 fps) the close is a matter of seconds; above that, each packet
costs more than the next one takes to arrive and the delay accumulates. The total cost grows quadratically with the
duration, so 10 or 15 minutes may close tens of minutes after the `Final`. Above 5 minutes there are no figures. For
long captures:

- `createProtocolClient({ outcomeDeadlineMs })` higher than the default 240 s;
- a high `requestTimeoutMs`: `/results` weighs ~1.4-1.5 KB per frame (about 9.81 MiB for 5 minutes,
  which with 120,000 download in 3.2 s);
- store `userProtocolId` and `protocolMechanicId` outside the tab: if `E_RESULTS_TIMEOUT` fires,
  `client.retrieveResults(userProtocolId, protocolMechanicId)` recovers the capture afterwards;
- **do not chain long captures**: they share the Engine's queue, and one that arrives behind waits for the
  earlier ones;
- `ProtocolClientConfig.fps` also governs `captureBaseline`.

#### How much of each step was transcribed

`SessionReport.transcription.stepsTranscription[]` has one entry for **every** open step. Besides
`{ order, type, transcribed }`, each one now carries, **never with text**:

| Field | What it counts |
|---|---|
| `emitted` | Transcribed utterances attributed to the step |
| `spokenMs` | The sum of their `spokenMs`. Compare it with `steps[].durationMs`: kodec's VAD filters (stretches under 150 ms or with no loudness) leave it somewhat below even when nothing is lost |
| `cutsMaxLength` | How many of those utterances kodec closed by force at the cap (`closedBy: 'max-length'`, 15 s without a pause) |
| `retriedSplit` | How many of those utterances kodec **rescued** by retrying in halves (`retried: true`): a 15 s cut with low confidence that used to be thrown away (kodec ≥ 4.1.3, see [`TRANSCRIPTION-AND-BUNDLERS.md`](TRANSCRIPTION-AND-BUNDLERS.md) §9) |
| `recoveredMs` | The sum of the `spokenMs` of those rescued utterances: the speech the retry recovered in the step |
| `discarded` | The step's `transcript-discarded` events, for any reason (only counted). The two failed halves of a retry count as two |
| `discardedAntiStuckMs` | Audio thrown away by kodec's anti-stuck guard in the step, in ms |
| `discardedMs` | **All** the speech thrown away in the step, in ms: the `spokenMs` of each discard plus the anti-stuck audio (includes `discardedAntiStuckMs`). Before or after the model, it is speech that did not reach the transcription |

**All of them are `null` on a step with `transcribed: false`** — nobody was listening, and a `0` would say they were.
`emitted`, `spokenMs`, `cutsMaxLength`, `retriedSplit` and `recoveredMs` are also `null` on a step
that **was still open** when you closed (`abort()` half-way through a step): with no closed window there is nothing to
attribute against. What the previous step had already transcribed is counted: `abort()` collects it before
letting go of kodec.
Those five are also `null` if some utterance of the session could not be placed (no clock or
no per-utterance breakdown; `speech.windowPartial` and `speech.undetailed` say which), `cutsMaxLength`
if some utterance of the step did not say how it was closed, `retriedSplit` and `recoveredMs` if any did not say whether
it was rescued (kodec older than 4.1.3), the three discard ones if nobody was receiving kodec's events, and
`discardedMs` also as soon as a discard of the step did not say how much speech it carried (kodec older than
4.1.3 does not say): a partial sum would fall short.

**How it is attributed.** Utterances, by **their own timestamps** against each
step's window — the same as `sttByStep` —, never by when they arrived. Discards, **the same way, since kodec
4.1.3**: each `transcript-discarded` carries `startMs`/`endMs`/`spokenMs` for every reason except the
anti-stuck one, and it goes to the step it overlaps most — also if it arrives
when that step has already closed, or after the last one. A dated discard that overlaps no step goes
to none (it stays in the session totals). With no timestamp —the anti-stuck one always, a kodec
older than 4.1.3, or no audio clock— it is attributed by arrival: to the open step if it transcribes and,
if not, to the last transcribed step that closed. For the anti-stuck one that is exact (it fires with the audio, and the
audio only flows with a transcribed step open). The only case that stays approximate is a discard
**without** a timestamp for another reason: decided after the inference, one from the tail of step N
may be counted in N+1 if that one also transcribes.

**`onTranscript`**: each element of `items[]` carries kodec's `closedBy` (`'silence'`,
`'max-length'` or `'flush'`; `null` if kodec did not give it) and its `retried` (`true` if the text was rescued
by retrying in halves, `false` if not; `null` if kodec did not say) and its `silero: SttSileroMeasure | null`, the Silero VAD's measure on that utterance (windows, ratio, mean, maximum and whether it accepted it), or `{ error }` when Silero's inference fails (`null` if kodec did not give it). A rescued element is a
normal utterance —it is attributed to its step and travels to the Engine like any other—, but its
`startMs`/`endMs`/`spokenMs` describe only the halves that were saved. And `stepOrder` **still means the same
as before**: the step whose `Final` delivered that piece, not the step in which it was said. A step's tail
arrives in the next one's `onTranscript` (see [`TRANSCRIPTION-AND-BUNDLERS.md`](TRANSCRIPTION-AND-BUNDLERS.md) §8) — **also
when that next one is a step that does not transcribe** (`transcribeSteps` excluded it): you will see text with
the `stepOrder` of a step in which nobody was supposed to speak. To reattribute it use each element's
`startMs`/`endMs` against `SessionReport.steps`, never `stepOrder`.

#### A capture token in the browser

The usual path carries no token in the browser (§2.1). If your backend mints a capture token instead (`POST /token/capture`,
with the API key), one that only serves that capture, and hands it to the page through `getToken`, the capture needs
what the developer token does not:

- **The token's `captureId`, in `captureProtocol({ captureId })`.** Without it the SDK mints another one, and the Engine
  rejects every packet.
- **A new token, with a new `captureId`, on every page load** (below, «Reloading the page»).
- **No `query`**: the Engine does not accept `PATCH /query` with a capture token.
- **The cadence guard fails closed.** On a protocol with a cadence between positions, from the second position on,
  `captureProtocol` rejects with `E_CADENCE_UNKNOWN` (§7.2): with that token the guard cannot verify it. Check the
  cadence from your backend before handing out the token; `dangerouslyIgnoreCadence` skips the guard, on your own
  responsibility.
- **It lasts 30 minutes**, and then the Engine cuts its stream: your `getToken` must return a new one when asked (the
  SDK asks again after a 401), and the SDK reconnects the stream.
- **With `scope: participant`** the token may not read results: capture with `results: 'skip'` (§3.7);
  `retrieveResults` answers 403 with it. The stream stays open to it: an interpretation requested elsewhere (by your
  backend, say) still reaches the page as `constellation.complete` through the stream.

#### Reloading the page

Reloading in the middle of a capture is **starting a new capture**: a new `captureId` (and, with a capture token, a new
token), from step 1. Its first packet closes the attempt left open, as a restart of the client. Reusing the same
`captureId` while that session is alive does not fail, and that is the problem: a step already sent ends up with pieces
of both attempts, with no error, and `stop()` ends in `timeout` because the session is not new. Continuing half-way is
not offered yet. If the previous attempt was already in `processing` (after a Final), what happens depends on the
`captureId`:
- **A new `captureId` (the normal reload):** the capture does not wait. `onWarning` gives `session.restarted-over-open`,
  the previous attempt is closed when the first packet arrives, and the new capture goes on from step 1.
- **The same `captureId`:** `captureProtocol` still rejects with `SessionDirtyError` (`E_SESSION_DIRTY`), now with a
  message that says so: mint a new `captureId`. Without one, the rejection lasts until 300 s after its last packet; there
  is no way out from the browser: your backend closes it with the Engine's `/cancel` and the API key. `/cancel` does not
  protect a complete attempt: it closes the open attempt even if it is complete and still being computed (the case
  below). Pass it `?captureId=` with the `captureId` you reused, so that it closes nothing if another capture holds the
  position.
- **No `captureId` on the previous attempt** (a client that did not send one left it): `captureProtocol` rejects with
  `SessionDirtyError`, as before, until 300 s after its last packet. A restart over it would mix both captures in one
  session.
- **The previous attempt was already complete and is still being computed:** the Engine protects it and the new capture
  ends with `E_CONFLICT` and `reason: 'ATTEMPT_COMPLETE'` (the table of §7.3). It comes with the first packet of the new
  capture, not at the start: a few seconds into step 1, or at its end if the step is short (with `stepOrder: 'any'`, shortly
  after the next step opens). By then the person is already being captured. Tell the person it was already finished, read its
  results when it is done and do not retry the capture.
- **The previous attempt is a recording being processed** (record mode): the page cannot tell it from a live attempt
  beforehand. The warning is given and the camera opens, and then `captureProtocol` rejects with `ProtocolConflictError`
  `reason: 'POSITION_RESERVED'` (§7.3), after letting go of the camera. Wait until the recording has been processed:
  `discardPending: true` is for a recording that is waiting or being sent, not for one being processed.

Whenever a capture starts while the position has an attempt open (in `sending`, whatever `captureId` it carries, or
another capture's in `processing`), every `/cancel` the SDK sends (an `abort()`, a lost camera, a failed send) carries
`?captureId=` with this capture's id, so it never closes the previous attempt, even once that attempt is complete and
being computed. Only a capture that starts with no attempt open sends its `/cancel` without it. `createEngineProxy`
forwards that query string; a proxy of your own must forward it on `/cancel` too, or that cancel closes the previous
attempt, complete or not.

A known limit: against an Engine that does not protect that attempt yet, a reload in that interval closes it as
restarted, and that whole capture is lost. With `stepOrder: 'any'`, also §3.7 (the held Final, and restarting from step 1).

### 3.5 · The event stream (`/stream`)

The SDK opens `GET /stream/{userProtocolId}` for the session and reopens it after every close, with waits from 0.5 s to
10 s; if it fails to connect in three attempts, it warns `stream.unavailable` and the
capture goes on (the reconciliation over HTTP is not lost). To open it before the capture, from the baseline screen, and
have the capture reuse it: `client.openStream` (§3.3, «Baseline before the capture»). Two things that are yours:
- **Close it when the person's session closes.** A `/stream` has no total time and the proxy's `authorize` is
  evaluated only once, when it opens: an open stream survives the logout and the revocation of access. Close
  the capture (`session.abort()` or `stop()`) when the person leaves, and **limit the streams per user** on your server:
  each one holds a connection to the Engine.
- **Without `getToken`, a 401 or 403 from `/stream` keeps being retried** every 10 s at most, one request each time,
  until the session ends: there is nobody to ask for another token. The 401s of `frames` and `analyze` are definitive and
  arrive through `onError`.

### 3.6 · Preparation screen and slow startup

Between the person's click and the first step, things happen that can take a while: the Engine reads, the camera
permission, kodec's visual load (≈ 13.5 MB the first time with the face only, more with hands or body; of that, the bytes of `face-model` count only the face model) and, with transcription, speech recognition (≈ 170 MB: 145 MB of weights, plus the runtime and the library). On a
slow mobile network that is minutes. The SDK draws nothing: it tells you each stage with a message ready to show, caps
what does not depend on the person, lets you cancel and, if you ask for it, sends you a report of how it went.
The loads can be moved to before Start: «Preparing before Start», below. The
field-by-field reference is in
[`SDK-OPTIONS.md` §7.2](SDK-OPTIONS.md#72--the-startup-startup-onstartupstage-signal-and-its-report); here, how the
screen is put together.

#### The stages and their messages

`onStartupStage` (a client option) is called on every change of a stage: `engine-setup`, `device`, `camera`,
`face-model`, `first-frame`, `speech` and `engine-session`, in that order, except `device`, which runs in parallel and
never delays the camera. Each event carries `userMessage`, a short message for the person in the startup's language
(`startup.locale`; by default, the transcription's and, failing that, the browser's), and `messageKey`, its key, in case
you prefer your own text (`startup.messages`). Paint `userMessage` and you have the screen. It works the same in
`captureBaseline` and in record mode, which only goes through `engine-setup`, `device`, `camera` and `engine-session`.
While kodec loads the visual part and speech, its sub-stages arrive too (`STARTUP_SUB_STAGES`; `parent` says whether
they belong to `face-model` or to `speech`), with no message (`userMessage: null`): they serve your telemetry or a finer
progress bar, and the screen can ignore them.

```ts runnable
import {
  createProtocolClient, CaptureAbortedError, CaptureStartError,
  type ProtocolSessionHandle, type StartupOptions, type StartupStageEvent,
} from '@neurologyca/capture'

// What your screen shows: one line of text and the buttons on offer. Drawing it is yours.
const screen = { text: '', buttons: [] as Array<'cancel' | 'wait' | 'without-voice' | 'reload'> }
// A preparation running in the background has its own events (kind 'prepare'): the screen paints the capture's.
const showStage = (e: StartupStageEvent) => { if (e.kind !== 'prepare' && e.userMessage !== null) screen.text = e.userMessage }

const startup: StartupOptions = {
  timeouts: { speech: { totalMs: 300_000 } },        // 5 min for speech instead of 10; null removes a cap
  report: { url: '/startup-reports', on: 'all', context: { screen: 'capture' } },
}

// One client: «without speech» is an option of one capture, not a second client.
const client = createProtocolClient({
  baseUrl: '/engine', taxonomy: { contextId: 'your_context_id' }, startup, onStartupStage: showStage,
  transcribe: { language: 'es-ES', progress: true },  // progress: speech bytes and stalls also where kodec does not prefetch
  onWarning: (w) => {
    if (w.code === 'startup.stalled') {
      screen.text = w.userMessage ?? w.message
      // A stalled face load can only wait or reload; a stalled speech load can also be left out.
      screen.buttons = w.stage === 'face-model' ? ['wait', 'cancel', 'reload'] : ['wait', 'cancel', 'without-voice']
    }
    if (w.code === 'stt' && w.reason === 'timeout') screen.text = w.userMessage ?? w.message   // it goes on without speech
  },
})

let cancel: AbortController | null = null
let starting: Promise<ProtocolSessionHandle | null> = Promise.resolve(null)

async function open(userProtocolId: string, protocolMechanicId: string, voice: boolean) {
  const mine = new AbortController()
  cancel = mine
  screen.buttons = ['cancel']
  try {
    const session = await client.captureProtocol({
      userProtocolId, protocolMechanicId, source: { type: 'webcam' }, signal: mine.signal,
      // Without speech: this capture asks for no microphone and transcribes nothing, on the same client.
      ...(voice ? {} : { transcribe: false as const }),
    })
    screen.buttons = []
    return session
  } catch (e) {
    if (e instanceof CaptureAbortedError || e instanceof CaptureStartError) {
      screen.text = e.userMessage ?? e.message
      // After face-model.timeout offer a reload: after subStage 'vision-runtime' a retry on the same page waits again
      // for the hung module import and times out again; only reloading the page helps.
      screen.buttons = e instanceof CaptureStartError && e.stage === 'face-model' ? ['reload'] : []
      return null
    }
    throw e
  } finally {
    if (cancel === mine) cancel = null
  }
}

// Only from the person's click, after consent: this call opens the camera.
function start(userProtocolId: string, protocolMechanicId: string, voice = true) {
  starting = open(userProtocolId, protocolMechanicId, voice)
  return starting
}

// The buttons. «Wait» does nothing: the download may pick up again.
const onCancel = () => cancel?.abort()
async function onWithoutVoice(userProtocolId: string, protocolMechanicId: string) {
  cancel?.abort()
  await starting                      // the aborted start has let go of the camera and the pair's slot
  return start(userProtocolId, protocolMechanicId, false)
}
```

#### The caps, and what they cost

| Cap | Default | What it covers | It cuts below | When it runs out |
|---|---|---|---|---|
| `startup.timeouts.vision.totalMs` | 120 s | From the camera being granted until the visual model is ready: a slow permission prompt does not use it up. kodec enforces it, with what is left of the cap when the load starts | ~0.9 Mbps (≈ 13.5 MB, the face only) | `CaptureStartError` with `stage: 'face-model'` and `reason: 'timeout'`; the camera is switched off and the pair's slot is free |
| `startup.timeouts.speech.totalMs` | 600 s | The whole speech startup: the video wait, the pre-check and the load | ~2.3 Mbps (≈ 170 MB) | Warning `stt` with `reason: 'timeout'`; the capture goes on without speech |
| `startup.timeouts.vision.stallMs` | 20 s | A stretch without a new byte of the face model (the `.task` files, `face-asset`). The bytes and the stall of `face-model` cover only those files: MediaPipe's module and WASM (`vision-runtime`, `vision-create`) count no bytes and never stall, so a stalled WASM download gives no warning and ends at `vision.totalMs` | — | Warning `startup.stalled` with `stage: 'face-model'`; it cuts nothing |
| `startup.timeouts.speech.stallMs` | 20 s | A stretch without a new byte of speech, when kodec counts them (below) | — | Warning `startup.stalled` with `stage: 'speech'`; it cuts nothing |
| `startup.timeouts.gateMs` | 5 s | The speech pre-check and the device diagnosis | — | What is missing stays `unknown`; the capture does not wait for it |

The camera permission, the orientation wait and your `getToken` have no cap: they depend on the person or on you, and
`signal` cancels them. The caps are changed in `startup.timeouts`; `null` removes one and leaving the key out keeps the
default:

```ts
// …
const startup = { timeouts: { vision: { totalMs: 60_000 }, speech: { totalMs: null }, gateMs: 2_000 } }   // createProtocolClient({ …, startup })
```

⚠️ **After a cap, part of the load may go on.** When it runs out, kodec cuts its own downloads and the speech worker,
but three things cannot be cut and are abandoned: a speech load on the main thread (when there is no worker), the
`import()` of the MediaPipe module and the creation of the face model (`vision-create`, which downloads MediaPipe's
WASM). They go on in the background, spending the person's data and competing with the
sending of frames; the SDK never attaches a recogniser that arrives late, and the capture goes on without speech. A retry
on the same page **waits** for that abandoned load: kodec loads speech one at a time, so the sub-stage stays `pending`
with `pending: 'another-load'` while its own cap runs. If your audience is on mobile data, keep it in mind when you
choose the cap, or do not turn speech on for that screen.

⚠️ **After `face-model.timeout`, offer a reload, not a retry.** `CaptureStartError.subStage` says where kodec's load
was when it ran out: after `'vision-runtime'` (the MediaPipe module), a retry on the same page waits again for the hung
module import, even once the network is fine, and runs out again: only reloading the page helps; after `'face-asset'` or `'vision-create'`, a retry is worth it; with `null` (the
cap ran out before kodec was called, or the failure did not come from its cap) nobody knows. A reload works in all
three cases, and that is why the `face-model.timeout` message suggests it.

kodec always gives the bytes of `face-model` and its stall. Those of `speech` (to paint «X of Y MB») and its stall
warning, only when kodec prefetches the speech load: not on Safari or iOS, nor with an explicit `model`, an injected
`transformers` module, nor on WebGPU without JSPI or WASM without `selfHost.wasmPaths` (the detail is in the `timeouts.speech.stallMs` row of
`SDK-OPTIONS.md` §7.2). There only `transcribe.progress: true` gives them, and it has a cost: with an origin without `Content-Length`, the library copies the whole buffer on every
chunk, and on an iPhone that raises memory precisely in the phase that already closes tabs. If you serve the weights
yourself, send them with `Content-Length` (the transcription guide, §10).

#### Cancelling: `signal`

`captureProtocol({ …, signal })` and `captureBaseline({ …, signal })` accept an `AbortSignal`. Aborted before the call
resolves, it rejects with `CaptureAbortedError` (`E_CAPTURE_ABORTED`), whose `stage` says where it was and whose
`userMessage` is the `capture.aborted` message. Before rejecting it releases what was opened: the camera, the
microphone and the pair's slot. Live, if the camera got to open, `onReport` arrives with `endedBy: 'abort'`; and if
`/context` had already been called, the SDK waits for that call to end and cancels the Engine session. Aborted after it
resolved, it does nothing: the capture is ended with the handle's `abort()` or `stop()`. In `captureBaseline` it works
until the last packet leaves for the Engine; in record mode, until `captureProtocol` resolves. `classifyMediaError`
gives `null` for this error: it is not a camera failure.

#### Wait, cancel or go on without speech

On `startup.stalled` with `stage: 'speech'` (the speech download is not moving) the person has three ways out, and the
example above wires them: **wait** (do nothing: if the bytes come back, the stage goes back to `running`), **cancel** (`abort()` of the
`AbortController`) or **go on without speech**: abort the capture that is starting and call
`captureProtocol({ …, transcribe: false })` again **on the same client**, without creating another one. That capture
asks for no microphone and transcribes nothing, and neither the `transcribeSteps` warnings nor
`transcription.off-on-voice-step` go out for it. What it costs: in a plan with voice steps, those steps reach the Engine
without a transcript, and the interpretation will not have what the person said in them. With something prepared (next
subsection), the face is adopted as always and the prepared speech is released as soon as the capture adopts the face
(`prepared.speech: 'unused'` in its report); a preparation that had not finished yet resolves `ready` with
`transcription: 'aborted'` and `cutBy: 'capture'`, which is not a failure. Going on without speech also works with the
capture already running, but then what was prepared already belongs to that capture (it releases the speech when it
stops) and the new one loads the face again, from the browser's HTTP cache: the prepared face is kept only if you decide
**before** the capture has the face running. The same after a `first-frame` failure: a retry loads speech again, unless
it carries `transcribe: false`. If nobody chooses, the speech cap decides: when it runs out the `stt` warning with `reason: 'timeout'` goes out and the capture
goes on by itself, without speech. That same warning, with `blocker` instead of `reason`, says kodec's gate said no
(§7.5); its message is the `speech.unavailable` one. If what is stalled is the visual part (`stage: 'face-model'`),
there is no «without speech» to offer: the person can wait, cancel or reload the page, which is what the
`face-model.stalled` message suggests.

#### Preparing before Start

**It is not required.** Without `prepare()` everything works as before: the capture loads what it needs when Start is
pressed, with its caps, its stages and its messages. `client.prepare()` moves that wait to a moment when the person is
doing something else (filling in a form, reading the instructions), and the client's next `captureProtocol` **adopts**
what was loaded, with no option at all. It never calls the Engine, so it works without `getToken` or a proxy. By default
it prepares only the face (`models: { face: true, speech: false }`); speech, only if you ask for it with
`models: { speech: true }`, because it is ≈ 170 MB of the person's data, and asking for it on a client without kodec's
transcription (no `transcribe`, `makeStt: null` or a `makeStt` of your own) throws `E_UNKNOWN_OPTION`. It resolves with a
`PrepareResult` that says how it went (`outcome`: `ready`, `partial`, `failed` or `aborted`; `face`, `transcription`,
`partialReason`, `messageKey` and `userMessage`) and it does not reject because of how the load went, except with
`throwOnFailure: true`, and even then only on `failed` or `aborted`, never on `partial`: it then rejects with
`PrepareError` (`E_PREPARE`), whose `result` is that same `PrepareResult`. The messages of a preparation's own are
`prepare.speech-timeout`, `prepare.speech-error`, `prepare.aborted` and, in a recording that fails, `prepare.record-unsupported`. The field-by-field reference is in the options
reference, in the startup section.

⚠️ **On iPhone, and on desktop Safari, the preparation gets only the face ahead.** Speech is not fetched ahead at any
level: it is downloaded and loaded when the capture starts, with its caps, so if your audience uses iPhones, do not count
on having speech ready before Start. The same holds for every iOS browser. The reason, in kodec's words: «On Safari/iOS
speech is not prefetched into the cache because it has not been checked whether that download holds the whole file in
the tab's memory; besides, transcription uses the plain WASM binary there because WebGPU + JSPI has not been checked on
iPhone». With `models: { speech: true }`, the result says so with `transcription: 'not-prepared'` and
`partialReason: 'speech-not-prepared'`, with no message: it is not a failure, it is the device. On an iPhone without
WebGPU, which cannot transcribe, there is no speech wait to speak of.

**How much it weighs and how long it takes.** The times are arithmetic over the bytes, not a promise: a real network
with latency takes longer.

| What | Bytes | At 1 Mbps | At 3 Mbps | At 5 Mbps |
|---|---|---|---|---|
| The visual part with the face only: the vision bundle, MediaPipe's WASM and the face model | ≈ 13.5 MB | ~108 s | ~36 s | ~22 s |
| Hands or body, if the client's `models` asks for them | more: their own model | — | — | — |
| Speech with the default model: 145 MB of weights, 22.5 MB of runtime and the library | ≈ 170 MB | ~22.5 min | ~7.5 min | ~4.5 min |

- Cold, a device that prepares the face and speech spends **≈ 185 MB** of data, and spends it again if the browser
  clears its cache.
- The default speech cap (`startup.timeouts.speech.totalMs`, 600 s) cuts it below ~2.3 Mbps.
- **The speech download asks for no microphone permission**: nothing in the browser tells the person that ≈ 170 MB are
  coming down. When it is acceptable to spend that on their data plan is your call; the SDK downloads nothing you do not
  ask for.

**How long speech will take.** `PrepareResult.estimatedSpeechMs` estimates, in ms, how long the speech weights will
take, at the speed of the face model's download in that same load. It is **a guide, and it tends to come out high**:
that speed is taken while the vision WASM (and speech, if you asked for it) come down at the same time over the same
connection, so it comes out lower than the real one; and it counts only the weights (the runtime and the library add
some more). It is `null`, never `0`, when it cannot be estimated: no face bytes (you did not ask for the face, or
`level: 'cache'`, which counts no bytes), a face download under 1 s (it cannot be told from the cache), a model whose
weight is not known (an explicit one) or weights already in the cache. A capture fills it in too without `prepare()`,
from its own face download, in its startup report (`null` without speech and in a baseline). For a live countdown, use
`bytes`, `total` and `bytesPerSec` of the `stt-weights` sub-stage in `onStartupStage`, where kodec counts those bytes
(not on Safari or iOS):

```ts runnable
import type { StartupStageEvent } from '@neurologyca/capture'

// Seconds left of the speech weights, or null when kodec does not count them here.
function speechSecondsLeft(e: StartupStageEvent): number | null {
  if (e.stage !== 'stt-weights' || e.bytes === null || e.total === null || e.bytesPerSec === null || e.bytesPerSec <= 0) return null
  return Math.round((e.total - e.bytes) / e.bytesPerSec)
}
```

With speech adopted, `SessionReport.modelDownload` stays `null` even if you ask for `transcribe.progress: true`: the
speech bytes are given by the startup's `speech` stage.

**A preparation's caps.** They are the client's (`startup.timeouts`); `timeouts` on the call replaces them for that call
only. The face counts `vision.totalMs` from when the preparation asks for it (there is no camera); speech,
`speech.totalMs` from when kodec is asked for it, its pre-check included (if it runs out before the pre-check answers,
that is `speech-gate-timeout` too). `gateMs` bounds that pre-check from outside, from the call, and **cuts nothing**:
if it runs out before the pre-check answers, speech stays `not-prepared` with `partialReason: 'speech-gate-timeout'`
and `transcriptionGate.pending: true`, and `prepare()` resolves while kodec goes on loading behind it until `release()`
or your `signal` (if it does get loaded, the capture adopts it all the same). `speech-not-prepared`, on the other hand,
only comes where speech is not fetched ahead: on Safari and iOS (and outside a window, where the engine cannot be
known), or where kodec cannot say whether this engine holds it back, which kodec says at once, in the same call, and
with `level: 'cache'` when kodec cannot prefetch it. Nothing waits
for the device diagnosis before the models are asked for: the face takes at most `vision.totalMs` and
`speech-gate-timeout` arrives at most at `gateMs`, both from the call; only the result waits, before resolving, for what
remains of the diagnosis, at most `gateMs`. `gateMs: null` waits for the speech gate with no limit and does not wait for
the diagnosis (a preparation that asks for no model does, with no limit). And with `vision.totalMs: null` and
no `signal`, a load lent to a capture that hangs keeps the models lent until it comes back: you gave up the caps.

**Repeating, replacing and releasing.**

- Calling again with identical options (the same `signal` included) while the previous call is running, or is ready and
  unused, returns **the same promise**. **Any difference replaces it**: the previous one resolves `aborted`, what was
  loaded is released (warning `prepare.released` with `reason: 'replaced'`) and everything asked for is prepared anew;
  the face comes out of the browser's cache again, but it is created again. Decide once what to prepare.
- A retry after a `partial` or a `failed` that asks only for what the prepared models already hold, if no capture has
  taken them, reuses them without downloading: it resolves `ready` with the **original** report, as it was, `partial`
  included. Without `keepPrepared`, what a capture ever took is never reused; with the option, it is (below).
- `client.release()` releases what was prepared that no capture holds and resolves a running preparation `aborted`
  (warning `prepare.released` with `reason: 'release'`, only if something was loaded or loading). It is synchronous and
  idempotent. **Call it before dropping a client**, for example when a component unmounts: otherwise the client and
  what it loaded stay alive until the page goes away. With `keepPrepared`, in every client, whether it prepared or not;
  and in the middle of a capture it does do something: when that capture stops it keeps nothing (the capture itself
  goes on).
- When the page goes away (`pagehide`, also into the browser's page cache), the client releases what it prepared
  (`reason: 'pagehide'`), the preparation resolves `aborted` and no final report is sent: the last word in your
  receiver is the `unfinished` partial. With `keepPrepared` it also releases what is kept. Hiding the tab
  (`visibilitychange`) releases nothing.
- While a capture or a baseline of this client is in progress, until its session ends, `prepare()` rejects with
  `PrepareError` and `reason: 'capture-in-progress'`, with or without `throwOnFailure`. And starting a capture or a
  baseline cuts a preparation that asks for no model and still waits for the device diagnosis: it ends `aborted` with
  `cutBy: 'capture'`, with no message, no report under `on: 'failures'` and no rejection. One that asks for a model has
  already asked kodec for it when `prepare()` returns its promise, and is not cut.
- A capture that is cancelled or fails while it starts gives back what was prepared before its promise rejects: once
  it has rejected, `prepare()` no longer answers `capture-in-progress`.
- The `prepare.stale` warning (with `part`, `fields` and `reason`: `'stale'` or `'already-adopted'`) says the capture
  could not use a part of what was prepared and loads it itself; it is not a kodec error. Since what is prepared comes
  from the client's own configuration, it should not appear.

**Keeping the models between captures: `keepPrepared`.** Without the option, each capture releases what it used when it
stops, and the next one loads it again: speech, ≈ 145 MB of weights to download plus its runtime, is created again in
memory even when it is in the cache (what it takes while kept: SDK-OPTIONS, §1.14). With `createProtocolClient({ …, keepPrepared: true })`, off by default and live only, what
`prepare()`, each capture and each baseline loaded goes back to the client when they stop, and the next capture adopts
it; the baseline also adopts the prepared face. **The memory stays taken**: those models remain loaded in the page from
one capture to the next, while the person does something else, until `client.release()`, the `pagehide` or kodec
leaving a part unusable (`prepare.released` with `reason: 'unusable'`). That is why, with the option,
`client.release()` on unmount is needed in every client, whether it prepared or not. **Recommended with the option**:
one `client.prepare({ models: { face: true, speech: true } })` before the first capture or baseline; without it, the
first capture still loads the speech (on a laptop with an AMD integrated GPU, about 2 s more), and after that there is
nothing to call between takes. On Safari and iOS only the face is
kept, and two clients on the page double the memory. The detail is in the options reference, in the `keepPrepared`
section.

**Case 1: while the person fills in a form or reads the instructions.** When the form is shown, prepare the face and
speech; the Start button calls `captureProtocol`, which adopts. If the person presses it before the preparation ends, the
capture waits for what is missing (with its caps) and its screen sees the bytes; but **if they then cancel, what was
downloading may be lost**, and next time it is downloaded again. If the preparation says speech is not arriving and the
person chooses to go on without it, Start carries `transcribe: false`. On iPhone: the face arrives prepared; speech, when
Start is pressed.

```ts runnable
import { createProtocolClient } from '@neurologyca/capture'

const client = createProtocolClient({
  baseUrl: '/engine', taxonomy: { contextId: 'your_context_id' }, transcribe: { language: 'es-ES' },
})

// When the form is shown: the face and speech load while the person fills it in.
let offerWithoutVoice = false
const preparing = client.prepare({ models: { face: true, speech: true } }).then((r) => {
  // Speech did not finish (a slow network, an error): the Start screen may offer to go on without it.
  offerWithoutVoice = r.partialReason === 'speech-timeout' || r.partialReason === 'speech-error'
  return r
})

// The Start button: it adopts what was prepared, with no option. Pressed before the preparation ends, the capture
// waits for what is missing, under its own caps.
function onStart(userProtocolId: string, protocolMechanicId: string, voice = true) {
  return client.captureProtocol({
    userProtocolId, protocolMechanicId, source: { type: 'webcam' },
    ...(voice ? {} : { transcribe: false as const }),
  })
}
await preparing
```

**Case 2: after consent.** Speech, only once the person has accepted that their microphone will be used: its download
does not ask for that permission, but ≈ 170 MB of data deserve a yes to something. On iPhone: the call prepares the face;
speech is downloaded when the capture starts, after the yes too.

```ts runnable
import { createProtocolClient } from '@neurologyca/capture'

const client = createProtocolClient({
  baseUrl: '/engine', taxonomy: { contextId: 'your_context_id' }, transcribe: { language: 'es-ES' },
})

// Called by the «I agree» of your consent screen, never before.
async function onConsentAccepted() {
  return client.prepare({ models: { face: true, speech: true } })
}
await onConsentAccepted()
```

**Case 3: the face only, and speech later.** Prepare the face on the welcome screen, read `estimatedSpeechMs` and ask
for speech afterwards. With the face and speech at once kodec downloads them in parallel, so the estimate arrives once
speech has already started: it helps to decide whether to wait, not to decide beforehand. Asking for speech afterwards
**replaces** what was prepared: the face is created again, from the browser's cache, and that costs a few seconds. Not
the other way round: **a narrower call releases what is already loaded** (`prepare()` with the face only after asking
for speech releases the speech). And in a component that mounts twice, pass the **same** `signal` (or none): with a new
`AbortController` on each mount, each one replaces the previous and the download starts again. On iPhone: there is no
speech to fetch ahead, and the estimate helps to warn about the wait at the start.

```ts runnable
import { createProtocolClient } from '@neurologyca/capture'

const client = createProtocolClient({
  baseUrl: '/engine', taxonomy: { contextId: 'your_context_id' }, transcribe: { language: 'es-ES' },
})

// The welcome screen: the face only.
const face = await client.prepare({ models: { face: true } })
// The speech weights at the rate of the face download: a guide, and it tends to come out high.
const etaMs = face.estimatedSpeechMs
if (etaMs !== null && etaMs < 120_000) {
  // Replaces the face-only preparation: the face is created again (from the browser's cache) and speech loads.
  await client.prepare({ models: { face: true, speech: true } })
}
```

**Case 4: warming the cache on an earlier page.** On another URL of the same origin (a landing page, a waiting room)
there is no client to adopt, so the models can only be downloaded into the browser's cache:
`prepareCapture({ level: 'cache' })`, from the main entry, which takes the same configuration keys as `createProtocolClient` (and `prepare` to
choose what to warm, because `models` is already the MediaPipe selection). For it to warm what the capture will ask for,
both pages read **the same configuration**: with another one nothing fails, but the capture downloads again whatever
does not match. What is gained is the download; creating the models in memory at the start still costs seconds. An
identical call while another is still running shares the download (a component mounted twice by React's strict mode
calls kodec once), but callbacks written inline are a new function on each render and make the call different.
`captureCacheStatus()` takes the same configuration object (it ignores `onStartupStage`) and says what is already in the
cache: only `speechWeights` and `sttRuntime` tell anything; `faceModel`, `sttLibrary` and `visionRuntime` are always
`'unknown'`, and `cached` is a snapshot of the moment. On iPhone it warms only the face: speech is downloaded at the
start.

```ts runnable
import { captureCacheStatus, createProtocolClient, prepareCapture, type CaptureCacheStatusOptions } from '@neurologyca/capture'

// capture-config.ts: one module that both pages import, so the files warmed are the ones the capture asks for.
const captureConfig: CaptureCacheStatusOptions = {
  transcribe: { language: 'es-ES' },
  startup: { timeouts: { speech: { totalMs: 300_000 } } },
}

// The page before: it only downloads into the browser's cache and keeps nothing in memory.
const cached = await captureCacheStatus(captureConfig)
if (cached.speechWeights !== 'cached') {
  await prepareCapture({ ...captureConfig, level: 'cache', prepare: { face: true, speech: true } })
}

// The capture page: the same configuration, plus what only a client has.
const client = createProtocolClient({ ...captureConfig, baseUrl: '/engine', taxonomy: { contextId: 'your_context_id' } })
```

`level: 'cache'` exists on the client too (`client.prepare({ level: 'cache' })`) and leaves nothing in memory: it is
refused during a capture like the other one, but `release()` does not end it (only its `signal` does), and two calls
with different options run side by side. Do not mix it with Start on the same page: a capture that starts while it runs
has nothing to adopt, its speech waits behind the prefetch and the face may be downloaded twice. Wait for it to end, or
use `level: 'memory'`.

**Case 5: today's behaviour, and a SPA.** Call nothing: the capture loads when Start is pressed. If a component
prepares, release when it unmounts with `client.release()`. In React's strict mode (which in development mounts,
unmounts and mounts again) that releases and prepares again. On iPhone, the same as anywhere else.

```ts runnable
import { createProtocolClient, type ProtocolClientHandle } from '@neurologyca/capture'

const client = createProtocolClient({ baseUrl: '/engine', taxonomy: { contextId: 'your_context_id' } })

// What the component does when it mounts, and the cleanup it returns. In React:
//   useEffect(() => { void client.prepare(); return () => client.release() }, [client])
function prepareWhileMounted(c: ProtocolClientHandle): () => void {
  void c.prepare()
  return () => c.release()   // what no capture took is released; a capture in progress keeps its own
}
const unmount = prepareWhileMounted(client)
unmount()
```

**Case 6: recording.** `prepare()` tells, before asking for any permission, whether this device can record, loading
nothing; the example is in the recording loop (§4.1). On iPhone, the same: the diagnosis does not depend on the engine.

**Case 7: with a baseline.** Prepare **before** `captureBaseline` or **after** it ends, never during: while it runs,
`prepare()` rejects with `capture-in-progress`. A baseline that starts right after `prepare()` is called does not cut
it: the models were already asked of kodec. Without `keepPrepared`, the baseline does not adopt what was prepared, which stays for
`captureProtocol`. The same with a capture: prepare the next one **once the current one ends**. With `keepPrepared`
the `prepare()` before the baseline is enough: the baseline adopts the face, and there is nothing to prepare between
takes. On iPhone, the same, with the face only.

```ts runnable
import { createProtocolClient, PrepareError } from '@neurologyca/capture'

const client = createProtocolClient({
  baseUrl: '/engine', taxonomy: { contextId: 'your_context_id' }, transcribe: { language: 'es-ES' },
})

// Before the baseline, and awaited: a baseline that starts while this still waits for the device check cuts it.
await client.prepare({ models: { face: true, speech: true } })
// … captureBaseline({ … }) here: it loads its own face and leaves what was prepared for captureProtocol.

// Preparing for the next capture: only once the current one has ended.
async function prepareNext() {
  try {
    return await client.prepare()
  } catch (e) {
    if (e instanceof PrepareError && e.reason === 'capture-in-progress') return null   // a session is still running
    throw e
  }
}
await prepareNext()
```

**With `keepPrepared` none of that is needed**: neither `await stop(); client.prepare()` between captures nor
`prepareNext()`. The baseline adopts the prepared face and leaves speech alive for the capture; each capture hands back
what it loaded when it stops, and the next one adopts it. On iPhone, the same, with the face only. And where
transcription is refused (no WebGPU and no `allowWasmWorker`), preparing between captures costs something: the speech
is never kept, and a `prepare()` that asks for it releases the kept face and loads it again on every take. There,
prepare once before the first capture and not between captures, or ask for the face only
(`prepare({ models: { face: true } })`).

```ts runnable
import { createProtocolClient } from '@neurologyca/capture'

const client = createProtocolClient({
  baseUrl: '/engine', taxonomy: { contextId: 'your_context_id' }, transcribe: { language: 'es-ES' },
  keepPrepared: true,                 // what each baseline and each capture loaded stays for the next one
})

// Once, before the first baseline.
await client.prepare({ models: { face: true, speech: true } })
// … captureBaseline({ … }): it adopts the prepared face; the prepared speech stays alive for the capture.
// … captureProtocol({ … }) and its stop(), then the next captureProtocol({ … }): each adopts what the previous one
// left, with no prepare() in between. When the screen goes away, whether it prepared or not:
client.release()
```

**Why it can fail, what you see and what to do.**

| Cause | What you see | What to do |
|---|---|---|
| Slow network | `startup.stalled` (with `stage` and `subStage`) and `stalled` stages; when the cap runs out, the part `failed` with `reason: 'timeout'`: `partial` with `speech-timeout` (speech) or `failed` (the face) | Wait; go on without speech with `captureProtocol({ …, transcribe: false })`, which keeps the prepared face; start anyway (the capture tries speech again, with its caps); prepare only the face; or offer the deferred capture (below) |
| Network down or an HTTP error | the part `failed` with `reason: 'network'` (or `'error'`) | Retry `prepare()`: whatever was downloaded whole stays in the cache; or let the capture load |
| The face fails and speech loaded | `outcome: 'failed'`, `face: 'failed'`, `transcription: 'ready'` | Start anyway: the capture loads the face itself and adopts the speech already loaded, without downloading it again. Retrying `prepare()` would replace it (speech is created again, from the browser's cache). **If nobody is going to start**, `client.release()`: otherwise ≈ 170 MB stay loaded until the page goes away |
| No WebGPU (many Android phones) | `transcription: 'unavailable'`, `transcriptionGate.blocker: 'no-webgpu'`, `partial` with `speech-unavailable`; nothing was downloaded | Go on without speech, or offer the deferred capture |
| Provisional veto (the device was slow before) | `transcription: 'pending'`, `transcriptionGate.vetoProvisional: true`: speech was downloaded all the same. If the veto hides a refusal that would remain once it expires (without WebGPU and without `allowWasmWorker`), nothing is downloaded: `transcription: 'unavailable'`, `transcriptionGate.blocker: 'video-cost-veto'`, `partial` with `speech-unavailable` | Nothing: the session decides when it measures its video. That download may have been spent for nothing. With `'unavailable'`, as in the row above: go on without speech, or offer the deferred capture |
| Safari or iPhone, at any level | `transcription: 'not-prepared'`, `partial` with `speech-not-prepared`; the face was prepared | Nothing to fix: speech loads when the capture starts, with its caps. Show its wait on the capture's screen, not on the preparation's |
| `level: 'cache'` with no quota or no possible prefetch | the weights sub-stage (`stt-weights`) `skipped` with `blocker` `'no-quota'` or `'unsupported'`; `partial` with `speech-not-prepared`. If only the runtime comes out `skipped` (an executor with no runtime to fetch ahead: WebGPU without JSPI, or WASM without `selfHost.wasmPaths`), or with `'no-quota'` when the weights were already cached and there is no room left for the runtime, the weights are there: `transcription: 'cached'`, and the capture will download only the runtime | Go on: the capture will download speech at the start |
| A string `selfHost.wasmPaths` and the host does not serve that device's onnxruntime pair | the `stt-runtime` sub-stage `failed` with `'network'`; `partial` with `speech-error` and `messageKey: 'prepare.speech-error'`. In the capture, the `stt` warning with `cut.code: 'stt-runtime-missing'`, and the capture goes on without speech | Serve under the prefix the pair kodec asks for (`ort-wasm-simd-threaded.jspi.{mjs,wasm}` on WebGPU with JSPI, `ort-wasm-simd-threaded.{mjs,wasm}` elsewhere), or pass `wasmPaths` as an object (the transcription guide, §10) |
| The device does not say in time whether it can transcribe | `transcription: 'not-prepared'`, `partial` with `speech-gate-timeout`, `transcriptionGate.pending: true` | Go on: the capture will ask again |
| Start and then Cancel while preparing | the capture's `capture.aborted`; the part the capture was waiting for is lost. A preparation already resolved does not change; one that was not resolves without counting that part as a failure (`cutBy: 'capture'`) | Prepare again if the person is going to start again |
| «The face is not seen» (`first-frame`) after starting | without `keepPrepared`, what was prepared was already used by that capture: the retry loads speech again. With the option, the failed capture hands back what it can (the speech) and the retry adopts it: speech is not loaded again | Without the option: wait for the speech load on the capture's screen, or retry with `transcribe: false`. With it: retry |
| Tab hidden while preparing | depending on the browser, it goes on, slows down (stalls) or stops (iOS suspends the page); an `unfinished` partial arrives | Look at `outcome` on coming back; if it failed, retry |
| Memory: the system closes the tab with the models loaded, above all on modest phones | the page reloads; the `unfinished` partial remains if it got out; if it was loading speech, kodec learns it (`learned.attemptInFlight`) and next time may refuse it | Prepare speech just before Start, not at the beginning of a long form; or only the face |
| Reload or navigation | what was prepared in memory is lost (`prepare.released` with `reason: 'pagehide'`); what is in the cache stays | Prepare again on the new page |
| Abort or `release()` | `outcome: 'aborted'`, `prepare.released` | — |
| Another configuration on the warming page and on the capture page | nothing fails: the capture downloads what does not match | Share the configuration (case 4) |
| `prepare()` during a capture or a baseline | `PrepareError` with `reason: 'capture-in-progress'` | Call it before, or once it ends |

**The limits.**

| Limit | What it means |
|---|---|
| On Safari and on iPhone only the face is fetched ahead | Speech is not prepared there at any level: it loads when the capture starts |
| What `level: 'memory'` loads lives in the page | It is lost on reload, on navigation and on entering the browser's page cache |
| The cache is the browser's | It may clear it whenever it likes, above all after days without visiting the site; there is no period that can be taken for granted. The face model, in the HTTP cache, is revalidated after an hour |
| `cacheStatus` knows nothing of the face | `faceModel` is always `'unknown'` |
| A client keeps one preparation, and one capture adopts it | Another capture of the same client on another pair loads normally; two clients on the page, each with its own, take double: one client per page |
| Without `keepPrepared`, speech is released after every session | Every capture needs its own preparation; with the option it does not, at the price of the memory that stays taken |
| The prepared memory is taken | While the person does something else; with `keepPrepared`, also between captures, until `client.release()` or the `pagehide` |
| On Safari 16.x a face that loses its GPU context is not detected | There the face may go on with no faces in silence; elsewhere kodec loads it again (`face.context-lost`, `prepare.face-lost`) |
| The data is spent | Even if the person never starts |

#### If speech does not arrive, offer the deferred capture

If you have record mode set up (§4), a startup without speech does not have to end in a session without speech: a
recording is transcribed later, on the server. When speech does not arrive (`stt` with `reason: 'timeout'`, or with
`blocker` because the device cannot) and before the first step opens, you can close the live capture with
`session.abort()` and offer to record it. **Ask for permission first**, because it changes what leaves the phone: live,
landmarks leave; in record mode, the video and the audio (§8 of the privacy guide). An example message: «Speech
recognition could not be got ready on this device. Shall we record the session and process it later? Your video and
your audio will leave the phone for our server.» Only on a yes, call `captureProtocol` in record mode. Without record
mode set up, the capture goes on without speech.

#### The startup report

Every startup leaves a `StartupReport`: the stages with their times, the device diagnosis, how it ended (`outcome`:
`ready`, `partial`, `failed`, `aborted` or `unfinished`) and why. Live and in `captureBaseline` it arrives in
`SessionReport.startup`, through `onReport`, frozen when the call resolves or rejects: it is the same report that is
sent. To receive it on your server too —the only way in record mode, which emits no `SessionReport`, and the only one
that sees a startup the person abandoned by closing the tab—, give it a URL (the same option works on
`createRecordingClient`):

```ts runnable
import { createProtocolClient } from '@neurologyca/capture'

const client = createProtocolClient({
  baseUrl: '/engine',
  taxonomy: { contextId: 'your_context_id' },
  startup: {
    report: { url: '/startup-reports', on: 'failures', context: { screen: 'capture' } },
  },
})
```

- **Without `report` nothing leaves the page.** With `report.url`, the SDK sends the report when every startup ends,
  well or badly, and a partial one (`unfinished`) every time the page goes hidden or closes halfway through the startup,
  one per episode. It goes with `navigator.sendBeacon` and, if that does not go out, with a single `fetch` with
  `keepalive`. No retries.
- **`on: 'failures'`** sends only what did not go well: everything except `ready` and except a `partial` because the
  device cannot transcribe, which is a fact of the device, or (in a preparation) because speech was not fetched
  ahead or its gate did not answer in time; nor a preparation that only the capture that took it left unfinished
  (your abort of that capture, or the capture went on without it: `aborted` with `cutBy: 'capture'`).
- **`context`**: up to 8 keys of yours, with values of up to 128 characters, to match the report to your user. They
  travel as they are: do not put personal data there that you do not want in that report.
- **CSP:** the URL has to be in `connect-src`.
- **The receiver:** `createStartupReportReceiver`, from `@neurologyca/capture-server`, receives it, validates it and
  stores it (on disk with `localDiskStartupReports`, from `@neurologyca/capture-server/node`, or in your own storage).
  It is anonymous by design —`sendBeacon` carries no headers of its own—, so it requires `allowedOrigins` and bounds the
  size and the rate; it stores only the validated body, with no headers and no IP, for 14 days or up to 100 MiB by
  default, and when read it keeps the last sending of each startup. The details, in the README of
  `@neurologyca/capture-server`.

**A preparation's report, and how to join it with the capture's.** Every `prepare()` and every `prepareCapture()` is a
startup of its own, with its `startupId`, and leaves its report if `startup.report` asks for it (a call that returns
another's promise creates no startup). It carries `kind: 'prepare'`; `level`, the level asked for (`'memory'` or
`'cache'`; `null` in a recording's, and always in a capture or a baseline); `cutBy: 'capture'` if a capture or a baseline of this client cut it: the one that waited for what was prepared, or one that
started while a preparation with no models still waited for its diagnosis (`null` in everything else); and only its own stages: `device`, `face-model` and `speech`, with
their sub-stages. `mode` still says which client produced it: `'live'` for `client.prepare()` live and for
`prepareCapture()`, `'record'` for a recording's. `PrepareResult.report` is the preparation's report, frozen (the one that is sent if `startup.report` asks for it; it exists even when it does not). The capture
that adopts carries its own report, with its own `startupId`, and in it the `prepared` block: `prepareId` (the
preparation's `startupId`), `level` and, for `face` and for `speech`, `'adopted'` (it used it), `'stale'` (there was
one, with another configuration: the `prepare.stale` warning), `'unused'` (there was one and it was not used) or
`'not-prepared'` (it was not asked for). With `keepPrepared`, a baseline carries the block too, and when what was lent came
from an earlier capture or baseline the block carries `origin`, per part (`'prepare'`, `'previous-session'` or `null`),
its `prepareId` may be `null` (no part comes from a `prepare()`) and the report is `schema: 2`; a preparation served
from what is kept carries `kept: true`. To join the two in your receiver, look for the report whose `startupId` is that
`prepareId`. And in `onStartupStage` every event carries its `kind`: with a preparation running when the capture
starts, the events of two `startupId` arrive interleaved, and the capture's screen paints its own (while it waits for
what was prepared, the SDK forwards those stages to it with its `startupId`).

#### The device diagnosis

The `device` stage looks, by capability and never by the user agent, at what decides whether the capture and speech can
run on this device: the secure context, `getUserMedia`, kodec's capture route, WebGPU by adapter, JSPI, WASM SIMD,
`AudioWorklet`, persistent storage and, in record mode, MP4. It runs in parallel and bounded by `gateMs`, so it never
delays the camera; what does not answer in time stays `unknown`. Still, `captureProtocol` (live and in record mode) and
`captureBaseline` wait for the diagnosis before resolving, at most what remains of `gateMs` (with `gateMs: null` they
do not wait for it), so raising `gateMs` can lengthen the startup. It comes out in `SessionReport.startup.device`, with a
verdict in `capture` (`'ok'`, `'degraded'`, `'unsupported'`, or `null` if a check that decides it was left without an
answer). A device without a WebGPU adapter can do the capture and not recognise speech: that is the `stt` with
`blocker: 'no-webgpu'`, and its message says what is needed.

⚠️ **The user agent does not tell the iOS version.** Safari on iOS 26 and 27 announces itself as `iPhone OS 18_7`; only
the `Version/` token tells the real version. That is why the report carries, next to `userAgent`, `uaVersionToken`
(`Version/…`, or `CriOS/…`, `FxiOS/…` and `EdgiOS/…` in Chrome, Firefox and Edge for iOS). If you group by version when you analyse the reports, read that one. The
SDK decides nothing by the user agent.

#### The device of the capture: `SessionReport.device`

`SessionReport.device` says what the capture ran on. It is not `SessionReport.startup.device`, which is the startup's
list of capability checks (above). It comes live, in `captureBaseline` and in the replay's report (§5.4), and **it is
never sent to the Engine**: it is yours, like the rest of the report.

| Field | What it is |
|---|---|
| `handheld` | `true` on a phone or a tablet, `false` on a desktop or a laptop, `null` when it cannot be told. Inferred from the browser, with the same rule as record mode's portrait rule |
| `os` | `'ios'`, `'ipados'`, `'android'`, `'windows'`, `'macos'`, `'chromeos'`, `'linux'`, or `null` (no user agent, or one it does not know). Inferred |
| `browser` | The brand, not the engine (every browser on iOS runs WebKit): `'chrome'`, `'edge'`, `'safari'`, `'firefox'`, `'samsung'`, `'other'` (another brand, or an app's WebView), or `null` (no user agent). Inferred |
| `input` | The source the capture was asked for: `'camera'` (`{ type: 'webcam' }`), `'stream'` or `'video'`; `null` in a replay whose manifest does not say it |
| `track` | The video track as the source delivered it: `width`, `height`, `frameRate`, `facingMode` (`'user'`, `'environment'` or `null`) and `orientation` (`'portrait'` or `'landscape'`, from the width and the height). Measured; a field that was not read is `null`, never `0` |

- **`track` is a snapshot**: it is read once, at the capture's first frame, with a face or without one. A later
  rotation does not update it. It is `null` when no frame arrived (an abort or a failed startup before the first
  frame) or when the track could not be read. With a `<video>`, `frameRate` and `facingMode` are `null`.
- **`device` itself is always an object** with a camera, a stream or a video, also with a frame source of your own
  (`makeSource`); then `track` is `null` when that source exposes no video track.
- **The limits of the inference.** It reads the user agent, the touch points and, in Chromium,
  `navigator.userAgentData.mobile` (for `handheld` only), nothing else; it is not measured and not checked against a
  list of devices. Known cases:
  - an Android phone in «desktop site» mode reads as `handheld: false` and `os: 'linux'`;
  - an iPhone in «desktop site» mode (a Mac user agent with touch points) reads as `os: 'ipados'`;
  - a touch laptop and a Chromebook read as `handheld: false`;
  - a system it does not know gives `os: null`, and a Chromium browser that announces itself as Chrome gives
    `'chrome'`.

  Use it to adapt your screens or to group your reports, not to decide whether a capture is valid.

**Before capturing: `describeDevice()`.** It gives the inferred part (`handheld`, `os`, `browser`) without waiting for
the report. It is in `@neurologyca/capture/helpers`, and also in `@neurologyca/capture`, in
`@neurologyca/capture/record` and in the CDN. It reads `navigator`, or the `NavigatorLike` you pass it; without
either, the three fields are `null`. It never throws.

```ts runnable
import { describeDevice } from '@neurologyca/capture/helpers'

const device = describeDevice()
if (device.handheld === true) {
  // a phone or a tablet: show your portrait layout
}
console.log(device.os, device.browser) // 'android' 'chrome', say; null when it cannot be told
```

In record mode it does not know `recording.handheld`: if you override the detection there, your value is the one the
recording and the replay's `device` carry, not what `describeDevice()` answers.

### 3.7 · Experimental

**Experimental.** The options of this section are not frozen and may change; test them against your Engine before
capturing real people. None of them changes anything if you do not pass it: without them, the capture is the one of
§3.1 to §3.6. Their rows are in [`SDK-OPTIONS.md`](SDK-OPTIONS.md) §3 and §7.

#### `results: 'skip'`: closing a capture without reading its results

For a page used by the person being captured, who must not read their own measurements. Their token may close the
capture but not read results: a capture token minted with `scope: participant` (with it, `/results` answers 403, and so
does `client.retrieveResults`), or your proxy with `participant: true` (below). With
`captureProtocol({ results: 'skip', triggerAnalysis: false })` the capture ends in `complete` as soon as the Engine
reports the session `completed`, without reading `/results`: `stop()` returns `hcis`, `hcisByStep` and `frameCount`
as `null`, and there is no `onResult`. Your backend reads the results afterwards (`admin.getResults`).
`'skip'` requires `triggerAnalysis: false`: any other value throws `UnknownOptionError` before anything is touched.

⚠️ **`complete` needs a session created after the capture started.** A page reloaded with the same `captureId` reuses
the session that already existed, it is never seen as new, and the capture ends in `timeout` even if it is whole. Pass a
new `captureId` on every page load (§3.4, «Reloading the page»).

**The recognised 403.** With `results: 'fetch'` (the default) and a token that may not read results, `/results`
answers 403. When the SDK recognises it —the Engine's `CAPTURE_TOKEN_SCOPE`, which it also gives to an ordinary capture
token outside its scope (another mechanic or another capture), or your proxy's `E_ROUTE_CLOSED`— it stops at once with
`E_RESULTS_FORBIDDEN` (`recoverable: false`, not retried; §7.1). On `/analyze*`, the same 403 gives the
`analysis.out-of-token-scope` warning. Any other 403 is read as before.

**The proxy for the participant: `participant`.** `createEngineProxy({ participant: true })` closes `results`,
`analyze` and `analyze-stream` with a 403 `E_ROUTE_CLOSED` and never lets a packet ask for the interpretation; the
details are in the README of `capture-server`. It does not touch the stream: if your backend asks
for an interpretation of that session, its `constellation.complete` still reaches the page through the stream.

#### `stepOrder: 'any'`: the steps in the order you present them

⚠️ **Not recommended yet.** Until the Engine deploys its fix, a session whose steps did not run in the plan's order gets
no session HCIs, and an interpreted protocol receives a poorer interpretation. With `'strict'` (the default) nothing
changes.

With `captureProtocol({ stepOrder: 'any' })` you open any step of the plan by its `order`, once each; a step outside
the plan, or one that already ran, throws `StepSequenceError` as always. The `mediaPid` you declare is checked against
the step you open (`E_MEDIA_UNKNOWN`). The SDK gives you `PlanStep.pid` and `order`; the key from your blocks to the
script's steps is **yours**, the SDK cannot guess it. Every packet of a step carries its `PlanStep.pid` as `stepPid`.

**Optional steps.** `stop()` accepts steps that did not run if all of them are `optional: true` in the plan; a
mandatory one still throws `PlanIncompleteError`, and so does a step left open. Finishing without the optional ones
needs an Engine that accepts the declared count (today only its development environment): without it, `stop()` ends
in `timeout` with no other signal.

**The Final is held.** `end()` (and `run()`) sends the step's partial packets and **holds its Final**, because only
the next call says whether it was the last one. The next `start()` or `run()` **opens its step at once** and the held
Final leaves in the background, as an ordinary Final; `stop()` closes the mechanic with it. The Finals leave one at a
time, in the order the steps ran, and no packet of a later step leaves before them. `step-complete` arrives when the Final
is accepted, not when it is held. So:

- **A `start()` that resolved does not mean the previous step went in**, and neither does `end()`. The `step-complete` of a
  step can arrive with the next one already open.
- **A failure of a Final sent in the background arrives through `onError`**, at once and once, with the `stepOrder` of the
  step that failed and the status `invalidated`. A usage 400 of the Engine arrives the same way, with the `code`
  `E_MEDIA_UNKNOWN` or `E_STEP_SEQUENCE`. Nothing else is sent after it: the `end()` of the open step resolves, the next
  `start()` throws `SessionInvalidError` and `stop()` resolves with `invalidated`. A usage 400 on a packet of the step that is
  still open is thrown from its `end()`, as with `'strict'`, and one on the closing step rejects `stop()`.
- **A step with no usable frame still fails at its own `end()`**, with `EmptyStepError`, without waiting for anything; it sends
  nothing and can be opened again.
- **`stop()` waits for every Final still to be sent** before the closing one. On a slow connection the wait is there, not
  between steps. While they wait, the open step keeps up to 1,200 frames (about 40 s at 30 fps); past that it drops the
  oldest, with the `backpressure` warning.
- **Call `stop()` at once after the last `end()`.** More than 300 s later, the closing Final arrives after the Engine
  has given up the session: a 409.
- **Closing the tab between the last `end()` and the end of `stop()` loses the whole capture**: the Finals still to be
  sent and the closing one never leave, and nothing rescues it on `pagehide`. It is a limit of this mode.
- **A camera lost with a Final held and no step open** does nothing at once: `stop()` closes normally with the held
  Final, and the next `start()` discards it and any other still to be sent, emits `E_CAPTURE_LOST` with the `stepOrder` of the step it refused to
  open, and fails with `SessionInvalidError`.
- **Reloading with a Final held**: the held step stays without its Final in the Engine. It is only mended if you present
  that step again; if someone resumes half-way, the session never closes and dies of inactivity.
- **Restarting needs the first step presented to be step 1.** A new `captureId` over a session still alive whose first
  step presented is not step 1 is a 409 with `restartRequired: true`, as before, and the old attempt
  also stays alive for 300 s more.

```ts runnable
import { createProtocolClient, type PlanStep } from '@neurologyca/capture'

const client = createProtocolClient({
  baseUrl: '/engine',
  taxonomy: { contextId: 'your_context_id' },
  onError: (e) => console.error(e.code, e.stepOrder, e.message),
})

// Your own key from your blocks to the script's steps: here, each block names the pid of its step.
type Block = { stepPid: string; durationMs: number }
const stepOf = (steps: readonly PlanStep[], b: Block): PlanStep | undefined => steps.find((s) => s.pid === b.stepPid)

// Only from the person's click, after consent (PRIVACY §8): this call opens the camera.
async function captureInYourOrder(userProtocolId: string, protocolMechanicId: string, blocks: readonly Block[]) {
  const session = await client.captureProtocol({
    userProtocolId, protocolMechanicId, source: { type: 'webcam' },
    captureId: crypto.randomUUID(),   // a new one on every page load
    stepOrder: 'any',                 // experimental, not recommended yet
    results: 'skip',                  // experimental: needs triggerAnalysis: false
    triggerAnalysis: false,
  })
  for (const b of blocks) {
    const step = stepOf(session.plan.steps, b)
    if (!step) throw new Error(`no step with pid ${b.stepPid} in this plan`)
    await session.step(step.order).run({ durationMs: b.durationMs })   // its Final is held until the next step or stop()
  }
  return session.stop()               // at once: it sends the held Final and closes the mechanic
}
```

The block above only builds the client: `captureInYourOrder` is what you call from the button.

## 4 · Recording with upload

### 4.1 · The whole loop

**Experimental.** The phone records and uploads, and the processor of §5 turns that recording into HCIs. The manifest
**is not frozen** and may change: the loop below only reads `captureId` and `userProtocolId` from it. Test it against
your Engine before capturing real people.

**How it is switched on.** `mode: 'record'` in `createProtocolClient`, or `createRecordingClient` from `@neurologyca/capture/record` (below, «If your page only records»). Without saying so it is `'live'` and nothing in §3 changes. There is no `'auto'`: you are the one who decides. The five settings (`recording.videoBitsPerSecond`, `recording.prerollMs`, `recording.postrollMs`, `recording.reserve`, `recording.handheld`) and their defaults, provisional, are in [`SDK-OPTIONS.md`](SDK-OPTIONS.md) §1.10.

**The handle's type.** With `createProtocolClient` in recording mode, `captureProtocol` returns at runtime a `RecordingSessionHandle`, even though its declared type is `ProtocolSessionHandle` (it is the same method for both modes). Besides `plan`, `step`, `stop` and `abort`, it has `result` —the promise that resolves with `{ blob, manifest, release }` or rejects if the recording is lost— and `trackStimulus(order, element)`, which puts into the manifest the timeline of the video or audio you show in that step. In TypeScript, convert the handle with `as unknown as RecordingSessionHandle` (its `stop()` resolves with the `RecordingResult`, the same object as `result`, and that is why it is not a subtype of `ProtocolSessionHandle`); the type is exported from the package. It is only valid when the client was created with `mode: 'record'`: live, those two fields do not exist. With `createRecordingClient` (next paragraph) there is nothing to convert: its `captureProtocol` is already typed as `RecordingSessionHandle`.

**If your page only records and weight matters to it, import from `@neurologyca/capture/record`.** It is a second entry of the same package whose module graph **does not import kodec**: a cheap phone does not download the live capture's code. (The models do not change: recording mode downloads none through any entry.) It gives `createRecordingClient`, which is `createProtocolClient` with `mode: 'record'` without the live half: the same checks on construction, the same recording session and the same manifest, `retrieveResults`, `analyze`, `getBaselineInfo` and `getProtocolState`, but without `mode`, without `captureBaseline` and without any live option: passing it `fps`, `transcribe` or a live callback throws `E_UNKNOWN_OPTION` on construction, instead of the `recording.option-ignored` warning. From the same entry come `validateManifest`, `urlTokenProvider`, `defineTenantConfig`, the recording types and every error class it can throw. Its options are in [`SDK-OPTIONS.md`](SDK-OPTIONS.md) §1.11. It shares with the main client the one-capture-per-pair slot, in ESM and in CommonJS. Under `require`, on the other hand, the error classes are duplicated per entry: no `instanceof` across entries with `require`: compare the `code`. The CDN bundle still carries kodec: there is no record-only `<script>`.

**The whole loop.** With no `getToken`: the page talks to your proxy (`createEngineProxy` from `@neurologyca/capture-server`, which adds the Engine token) and uploads to your receiver (`createUploadReceiver`), both in your backend.

```ts runnable recording
import {
  createRecordingClient, describeStep, listPendingRecordings, uploadRecording, abandonUpload, UploadRecordingError,
  type RecordingResult,
} from '@neurologyca/capture/record'

// Your backend renders both ids for THIS person (§2.10, "Where the protocolMechanicId comes from").
const userProtocolId = '9f8e7d6c-5b4a-4321-8fed-cba987654321'
const protocolMechanicId = '1a2b3c4d-0000-4000-8000-000000000001'

// Uploads; if the local copy can no longer be read, frees what the receiver holds half-done and drops the copy.
// With `e.retryable` (the network, an expired session…) the copy stays: call again later.
async function upload(rec: RecordingResult) {
  try {
    await uploadRecording(rec, { url: '/uploads', onWarning: (w) => console.warn(w.code, w.message) })
  } catch (e) {
    if (!(e instanceof UploadRecordingError) || e.code !== 'E_UPLOAD_LOCAL_UNREADABLE') throw e
    await abandonUpload(rec.manifest.captureId, { url: '/uploads' })
    // release() deletes by captureId, so it only touches THIS recording's copy: while anything of it is left in this
    // browser, that captureId cannot be recorded again (E_CAPTURE_ID_IN_USE), and if you pass none the SDK mints a
    // new one per recording.
    await rec.release()
  }
}

// 1. What an earlier visit recorded and did not upload. A shared browser keeps EVERYONE's: filter.
// One that will not go up today (the network, an expired session) does not block recording: its copy stays for the next visit.
for (const pending of await listPendingRecordings({ onWarning: (w) => console.warn(w.code, w.message) })) {
  if (pending.manifest.userProtocolId !== userProtocolId) continue
  await upload(pending).catch((e) => console.warn('pending, not uploaded', pending.manifest.captureId, e))
}

// 2. Record, with no getToken: the proxy adds the token.
const client = createRecordingClient({
  baseUrl: '/engine',
  taxonomy: { contextId: 'your_context_id' },
  onWarning: (w) => console.warn(w.code, w.message),
  onError: (e) => console.error(e.code, e.message),
})
const session = await client.captureProtocol({ userProtocolId, protocolMechanicId, source: { type: 'webcam' } })
for (const step of session.plan.steps) {
  const facts = describeStep(step, { lang: 'es' })
  // The interface is yours: show facts.text?.value and decide when the step ends.
  await session.step(step.order).run({ durationMs: (facts.maxSeconds ?? 30) * 1000, mediaPid: facts.text?.mediaPid ?? undefined })
}
const recording = await session.stop()       // RecordingResult: { blob, manifest, storage, release }

// 3. Upload. The local copy is deleted only once the receiver stored it and notified.
await upload(recording)
```

The backend (proxy and receiver) is in [§2.1](#21--the-common-part-the-token-and-the-engine-proxy) and [§2.4](#24--the-upload-receiver).
On a real page, this loop is wrapped in what is yours (screen on, warning before
closing, portrait, `POSITION_RESERVED`): §4.2 shows it whole, up to the end of the upload.

**What happens when something fails half-way.**

- **The microphone drops or is muted**: the recording **is delivered anyway** and the stretch is declared in `audioGaps` (warnings `recording.audio-lost` and `recording.audio-muted`). It is a product decision, the industry standard's: losing a whole recording for a few seconds of silence is worse than delivering it with the gap marked; what to do with that stretch is the processor's decision.
- **The camera is muted** (another application takes it, the system suspends it): the same, it is declared in `videoGaps` and `recording.video-muted` comes out. If the video track **ends**, on the other hand, the recording **is lost**.
- **The recording is lost** (the video track ends, the recorder fails, or the device cannot store a chunk): `E_RECORDING_LOST` arrives through `onError` with `recoverable: false`. Also when the reason is that it does not fit on the device: there, in addition, `result` rejects with `StorageFullError` (`E_STORAGE_FULL`). Nothing is delivered. `onError` arrives when the clean-up starts; the chunks are deleted afterwards, and when `result` rejects they are already deleted. **Call `abort()`** after an `E_RECORDING_LOST` and repeat the recording.
- **`step(n).start()` can reject asynchronously** in this mode, because the loss of the recording can arrive while you await it. Live, `start()` only rejects when called.

**Recording a video or a stream, without a camera.** Besides `{ type: 'webcam' }`, the recording mode
accepts `{ type: 'stream', stream }` and `{ type: 'video', el }`, meant for demos, tests and CI. A `stream` is recorded with
its audio as given and a **clone** of its video track capped at 30 fps (`recording.maxFps` changes it); **its tracks are yours**: the
SDK neither stops nor touches them, and stopping the video one is the end of the source. If the browser does not let
the clone be capped, it is recorded as it comes and the `recording.fps-high` warning arrives once. A `<video>` is
recorded drawn onto a canvas at 30 fps at most (`recording.maxFps`), with the
file's own soundtrack (§3.4, «Capturing from a video file», point 8): the SDK waits for its metadata, so give it a `src`
before calling, and **start it yourself** (in `onStarted`, as in live). With these two sources there is no portrait
wait, and **the end of the file or stream does not lose the recording**: the warning `source.ended` arrives once, the
open step **ends at that instant** (a running `run()` wakes; with `start()`/`end()`, your `end()` closes the step at the
instant of the end even if it comes later, because no new frame of the person is recorded after it; a
`<video>`'s last frame keeps being recorded, still, through the post-roll, so the step lies inside the file), and **no
later step can open**
(`SessionInvalidError`): a file lasts for the steps it lasts, and if some remain, `abort()`. A `<video>` that does not
load its metadata within 15 s, or fails to load, rejects with `CaptureStartError`. With a `stream` whose tracks **all**
end, whether the browser's recorder keeps recording is **not proven**. `{ type: 'frames' }` is refused with `E_UNKNOWN_OPTION`.

**Cancelling a creation that is waiting.** With `createProtocolClient` directly there is no public way to cancel a recording creation that is waiting for the person to rotate the phone or grant the permission: you would have to wait for it to finish or fail.

**Before asking for permissions: `prepare()` as a diagnosis.** In record mode, `prepare()` (of `createRecordingClient` or
of `createProtocolClient({ mode: 'record' })`) loads nothing: neither kodec nor models, it does not ask for the camera
(it only checks that `getUserMedia` exists) and it never contacts the Engine; it only sends its report if
`startup.report` asks for it. It runs the recording's checks and two more, each bounded by `gateMs` (what does not
answer in time stays `unknown`): `indexeddb` (a database can be opened, which is where the recording lives; without it
nothing can be recorded) and `storage-quota` (the free space; it warns below 150 MB). It resolves `ready`, `failed` (a
check without which nothing can be recorded failed: `capture: 'unsupported'`) or `aborted` (by its `signal`). A
`failed` carries the message `prepare.record-unsupported` (`messageKey` and `userMessage`): `device` and `capture` say why. It takes `signal`,
`throwOnFailure` and `timeouts.gateMs`, and it is accepted even while a recording of the client is running; `release()`
does nothing. With `createProtocolClient({ mode: 'record' })`, `cacheStatus()` rejects with `E_UNKNOWN_OPTION`: a
recording loads no models.

```ts runnable
import { createRecordingClient } from '@neurologyca/capture/record'

const client = createRecordingClient({ baseUrl: '/engine', taxonomy: { contextId: 'your_context_id' } })

// Before asking for the camera: can this device record? No models, no camera, no Engine.
const check = await client.prepare()
// A failed check carries `prepare.record-unsupported` to show; the device checks say which one (indexeddb, media-recorder-mp4…).
const blocking = check.outcome === 'failed' ? check.device.filter((d) => d.status === 'fail').map((d) => d.id) : []
const lowOnSpace = check.device.some((d) => d.id === 'storage-quota' && d.status === 'warn')
```

### 4.2 · What the element used to do, and is now yours

**The moment of consent has no helper**: nothing in the SDK guarantees it. Collect consent before calling
`captureProtocol` and call only from a gesture of the person (§3.1;
[`PRIVACY.md` §8](PRIVACY.md#8--consent)). In recording, the microphone is always requested. The other five
things are platform things, and they are in `@neurologyca/capture/helpers` (also in `@neurologyca/capture` and in
`window.NeuroCapture`), with no DOM, no styles and no texts. What is shown to the person is still yours.

```ts runnable
import { keepScreenOn, guardUnload, classifyMediaError, waitForPortraitOrientation, startOrAsk } from '@neurologyca/capture/helpers'
import { createRecordingClient, describeStep, uploadRecording } from '@neurologyca/capture/record'

declare const userProtocolId: string, protocolMechanicId: string
declare function askTheUser(question: 'discard-pending', holder: unknown): Promise<boolean>
declare function showProblem(code: string): void
declare function showRotate(on: boolean): void

// The WHOLE recording, from the portrait wait to the end of the upload: the screen lock and the unload guard stay on
// until the copy is safe at the receiver, never just until captureProtocol resolves (that is the START of the capture).
// Call it only from the person's click, after consent (PRIVACY §8): it opens the camera and the microphone.
async function recordAndUpload() {
  // reserve: true is what makes POSITION_RESERVED possible (§4.4).
  const client = createRecordingClient({ baseUrl: '/engine', taxonomy: { contextId: 'your_context_id' }, recording: { reserve: true } })
  let settled = false
  const portrait = waitForPortraitOrientation().finally(() => { settled = true; showRotate(false) })
  await Promise.resolve()
  if (!settled) showRotate(true)                  // only while it really waits: a desktop never sees it
  await portrait
  await navigator.storage?.persist?.()           // so Android keeps the copy if the tab dies
  let uploaded = false
  const screen = await keepScreenOn()            // { supported, release }
  const unguard = guardUnload(() => !uploaded)   // the browser shows its own text; mobile may show none
  try {
    // POSITION_RESERVED: only the person's yes repeats with discardPending: true.
    const session = await startOrAsk(
      (discardPending) => client.captureProtocol({ userProtocolId, protocolMechanicId, source: { type: 'webcam' }, discardPending }),
      (holder) => askTheUser('discard-pending', holder),
    )
    if (session === null) return null             // the person kept the reserved attempt
    for (const step of [...session.plan.steps].sort((a, b) => a.order - b.order)) {
      const facts = describeStep(step, { lang: 'es' })
      await session.step(step.order).run({ durationMs: (facts.maxSeconds ?? 30) * 1000, mediaPid: facts.text?.mediaPid ?? undefined })
    }
    const recording = await session.stop()
    const result = await uploadRecording(recording, { url: '/uploads' })
    uploaded = true
    return result
  } catch (e) {
    const problem = classifyMediaError(e)       // 'denied' | 'no-device' | 'in-use' | … | null
    if (problem) showProblem(problem)
    throw e
  } finally {
    // Only now: the recording ended AND its upload ended (or failed, and the copy stays for the next visit, §4.4).
    screen.release()
    unguard()
  }
}
```

- **`keepScreenOn()`** requests `navigator.wakeLock` and requests it again when the tab becomes visible again: a
  phone that turns its screen off may mute the camera. `supported` says
  the API **exists**, not that the lock is held: a request the browser denies (a Permissions-Policy, battery
  saving, a hidden tab) is swallowed, because keeping the screen on is best effort and never
  stops a capture. ⚠️ **A lock the browser drops with the tab still visible is not requested again until
  the next `visibilitychange`**: the helper only listens to that event. Without the API, it does
  nothing and says so (`supported: false`).
- **`guardUnload(isUnsafe)`** sets a `beforeunload` that only warns while `isUnsafe()` gives `true`. The text is set
  by the browser, and on mobile none may appear (in Chrome for Android, closing the tab shows
  none; there, the local copy that `listPendingRecordings` finds is what protects). Install it only during the unsafe stretch and call the function it
  returns as soon as it ends: an installed `beforeunload` takes the page out of Firefox's back/forward cache even if
  `isUnsafe()` says `false` (according to Firefox's documented rules).
- **`classifyMediaError(e, env?)`** translates into codes the names browsers give, taken from their public
  documentation: `'denied'`, `'no-device'`, `'in-use'`, `'constraints'`, plus
  `'insecure-context'` (no secure context or no `navigator.mediaDevices`; the fields you do not pass in `env` are read
  from the page, one by one), `'no-frames'` (`E_CAPTURE`) and `'camera-lost'` (`E_CAPTURE_LOST`: the camera was lost while the capture was running), `'recorder-unsupported'` (`E_RECORDER_UNSUPPORTED`: a
  browser that would only record WebM). Any other error (a 409, the network) gives `null`. With transcription, camera and
  microphone are a single permission.
- **`waitForPortraitOrientation({ handheld?, signal? })`** applies the same rule as recording mode (portrait on
  phone and tablet, landscape on desktop, §4.5) and resolves `{ handheld, waited }`. It is a promise, never a prompt:
  what to show while it waits is yours. With no `window` (a server render) it does not wait.
- **`startOrAsk(start, ask)`** calls `start(false)`; if it rejects with `POSITION_RESERVED`, it calls `ask(holder)` with
  the 409's `conflict.holder`, and only if the answer is `true` does it repeat with `start(true)`. If it is `false`, it
  resolves `null`. The SDK never discards on its own (§7.3). `discardPending` in recording needs `recording.reserve`
  (with no reservation there is nothing to discard). If the `holder` is already receiving frames
  (`holder.receivingPackets: true`), it does not ask: the Engine would refuse the discard, so it throws the
  `POSITION_RESERVED` again. Wait, and try later.
- **`navigator.storage.persist()`** has no helper: it is one line, and in Firefox it opens a permission prompt, which is
  interface. On Android «best-effort» storage is evicted under disk pressure, and resuming after closing depends on it.

### 4.3 · `uploadRecording`: codes and what to do with each one

`uploadRecording(rec, { url })` uploads in chunks of exactly the receiver's `partBytes`, resumes where it left off,
retries on the network, a 5xx, a 408 or a 429 (`retries`, 6 by default, honouring `Retry-After`), and **only deletes the
local copy** after the 200 of `complete` (stored **and** notified) or a 410 (already processed and deleted). With Web Locks,
two uploads of the same recording in one browser go one after the other. If it cannot, it rejects with
`UploadRecordingError` (`code`, `status`, `retryable`, `retryAfterMs`):

| Code | When | `retryable` | What the integrator does |
|---|---|---|---|
| `E_UPLOAD_NETWORK` | Retries exhausted on the network (or an attempt past its deadline), 5xx (except `E_NOTIFY_FAILED`; includes 503 `E_BUSY`, with its `Retry-After`), 408, 429 (except `E_TOO_MANY_OPEN`) or a 409 `E_UPLOAD_CONFLICT` of a part | yes | Call again later; the copy stays |
| `E_UPLOAD_NOT_NOTIFIED` | Retries exhausted on 503 `E_NOTIFY_FAILED`: the receiver stored it, but its `onComplete` failed | yes | Call again later; the copy stays. The backend can also `receiver.notify()` |
| `E_UPLOAD_AUTH` | 401: no session | yes, after signing in again | Re-authenticate and call again |
| `E_UPLOAD_REJECTED` | 403 (`checkManifest`, `Sec-Fetch-Site`), 400, 413 (except `E_TOO_LARGE`), 415, 429 `E_TOO_MANY_OPEN` | no | It is not this user's or it is malformed. With `E_TOO_MANY_OPEN`: `abandonUpload` of theirs with no local copy |
| `E_UPLOAD_CONFLICT` | A 409 that is not a resync (`E_CAPTURE_ID_CONFLICT`, `E_MANIFEST_MISMATCH`, `E_SIZE_MISMATCH`) | no | A defect: report it; it is not retried |
| `E_UPLOAD_TOO_LARGE` | `size > maxBytes` (before sending anything) | no | Record shorter or with less bitrate |
| `E_UPLOAD_LOCAL_UNREADABLE` | The local copy cannot be read (`NotReadableError`: evicted, or deleted by another tab) | no | The recording was lost on the phone; `abandonUpload` |
| `E_UPLOAD_PROTOCOL` | The receiver answers something impossible (`bytes` outside `0..size`, resyncs with no progress, restarts exhausted, more than `2 × ⌈size / partBytes⌉ + 8` part requests in one pass) | no | A receiver defect |
| `E_UPLOAD_ABORTED` | `signal` | yes | — |

- **Deadline per attempt**: routes 1, 2 and 6, 60 s; `complete`, 120 s;
  a part, 60 s plus `partBytes` at 16 KiB/s (~188 s with 2 MiB). An expired attempt counts as a network failure, never
  as `E_UPLOAD_ABORTED`.
- **`E_UPLOAD_NETWORK` with `status` 503 on `complete` may mean «stored, still notifying»** (§2.8): the final
  code depends only on the last response, and a hung `onComplete` alternates `E_NOTIFY_FAILED` and
  `E_BUSY`. Both are retryable and the copy is kept: call again later.
- **A 504 on `complete` is retried like a 503** (§2.8): a `complete` can last longer than your gateway's idle
  timeout.
- **A 0-byte recording** is a `TypeError` before the first request, not an `UploadRecordingError`.
- **`upload.not-persistent`** (§7.4) warns at the start if the recording lives only in memory
  (`RecordingResult.storage: 'memory'`): if the tab closes before finishing, it is lost. **`upload.release-failed`**
  says it was uploaded whole but its local copy could not be deleted (`released: false` in the resolution).

### 4.4 · Pending recordings, shared devices and what is released when

What is released, by whom and when (the local copy, the Engine reservation, the receiver's files and the half-done
uploads) is the table of [§2.4](#24--the-upload-receiver). What concerns the browser:

- **`listPendingRecordings()`** returns, as `RecordingResult` (with its `release()`), the complete recordings that
  an earlier visit did not upload. Before returning it sweeps whatever is older than 72 h (from the first chunk) and,
  **that sweep does not delete the recordings whose upload is under way** in this tab or another (those
  whose `neuro-upload:<captureId>` lock is held or waited for, read at the **start** of the sweep). The list
  still returns them: uploading one that is already uploading in another tab waits its turn behind that lock. An upload that starts
  between that read and the deletion, or in a browser without Web Locks, can still lose its chunks right at the edge of
  the 72 h; it fails safe (`E_UPLOAD_LOCAL_UNREADABLE`), and nothing corrupt is ever sent.
- **A shared device keeps everyone's.** Filter by the current user's `manifest.userProtocolId` before
  uploading (the loop of §4.1 does). The receiver, in any case, rejects someone else's capture on the start route,
  before the first byte (`checkManifest`, §2.4).
- **`recording.pending-unreadable`**: a pending recording that cannot be read now is **skipped, never deleted**.
  It may be transient (another tab is writing it or deleted it); it expires at 72 h.
- **`abandonUpload(captureId, { url })`** frees an uncommitted upload of yours at the receiver, and with it its quota
  (`maxOpenPerSubject`). **It does not touch the local copy**: to discard that, the recording's `release()`.
- **`E_CAPTURE_ID_IN_USE`**: a `captureId` that already has a recording (or chunks of one) in this browser is
  refused **before asking for the camera**, without touching what is stored (§7.2).
- **`release()` deletes by `captureId`.** After an `abandonUpload` for an unreadable copy, a `release()` could delete
  a new recording that reused that id in another tab: that is why, if you do not pass a `captureId` of your own, the SDK mints
  a new one per recording. If you pass yours, make it new for each recording.

**The upload.** The blob weighs tens of megabytes and from a phone it uploads slowly: a typical phone upload is around 1.75 Mbps, and an unstable network can cut half-way the upload of a 23 MB file. `uploadRecording` does it, in chunks and resumable, against the `@neurologyca/capture-server` receiver (the loop of §4.1; the codes, §4.3). If you upload on your own, make it **resumable** (in chunks, with retry), not a single request, and **once you have uploaded, call `release()`**: until then the SDK keeps the chunks in IndexedDB so that a network failure does not lose the recording, and those left unreleased are swept after 72 hours, as soon as on that device a client in recording mode is created, a recording starts, or `release()` or `listPendingRecordings()` is called.

**When the page may be closed.** A user who reads «you can close» closes, and if the tab is closed with the upload
half-way, the recording is lost. Do not invite closing
until the upload has finished and you have called `release()`. The SDK sets no `beforeunload`
warning on its own: `guardUnload` (§4.2)
installs it when you call it, and on mobile the browser may not show it.

**The reservation in the Engine** (`recording.reserve`), off by default. It needs an Engine that supports the reservation. It is a client option (`createProtocolClient({ mode: 'record', recording: { reserve: true } })` or `createRecordingClient`). With it, before recording the SDK reserves the position (`/context` with `captureId`, `deferred: true` and `capturedAt`, the start time on **the server's** clock: the phone's corrected with `serverClockSkewMs`, in whole ms). Without that correction, a phone more than 5 minutes ahead would get a 400 and one behind could get `CAPTURE_OUT_OF_ORDER` on its own reservation. If the server sent no `Date` header, the phone's clock is used and the `recording.clock-skew-unknown` warning comes out. When recording ends, **before** `onRecording`, the SDK gives the end notice (`/context` with `captureId` and `recordingEndedAt`), and the reservation then lasts 72 hours from that end; without that notice it lasts as long as the mechanic plus 5 minutes (30 if some step declares no duration). If the notice fails or takes longer than 10 s, **the recording is delivered anyway**, with the `recording.end-notice-failed` warning; if the Engine answers that the recording was discarded, with `recording.capture-discarded`. If `abort()` is called while the end notice is in flight, `abort()` returns at once, but the SDK **waits for the notice to finish (at most your `requestTimeoutMs`, 15 s by default, plus 1 s) before releasing the reservation**: a notice that reached the Engine after the release would create a new 72-hour reservation for a recording already deleted. That deadline counts from the `abort()`, not from when the notice started: a notice still waiting for its token never goes out, and one already sent started its own deadline earlier. And before releasing, the SDK checks with `GET .../sessions` that what is open on the position is **this** recording: the Engine releases by position, not by `captureId`, and if the reservation expired during the recording (until the end notice it lasts as long as the steps plus 5 minutes) another capture of the same person may already occupy the position. If it is not its own, it does not release and warns `recording.release-skipped`; if it cannot check, it does not release and warns `recording.release-failed`. While it lasts, the reservation protects the position: a live capture of that position gets `POSITION_RESERVED` (§7.3).

### 4.5 · The manifest, orientation and bitrate

**What it delivers.** Once only, when the last step ends, `onRecording` gives you `{ blob, manifest, release }`: the video with its audio, a manifest that says at which millisecond of the recording each step starts and ends and with which stimulus, and the function to release the local copy. The manifest also declares what happened to the recording along the way: the periods in which the page was hidden (`hidden`), the phone's rotations (`orientationChanges`), the stretches with no microphone (`audioGaps`) and with no camera image (`videoGaps`), and each step's stimulus timeline (`stimulus`). `validateManifest(manifest, { durationMs })` returns the list of a manifest's problems, empty if it is valid. With `durationMs` (the duration of the file once decoded) it only rejects **step boundaries** that fall beyond it: what is declared (`hidden`, `audioGaps`, `videoGaps`, `orientationChanges`, `stimulus`) may reach up to `stopMediaMs`, the measured instant at which the recorder was stopped, even if the file ends earlier, and whoever processes it trims it to what was decoded. An iPhone can deliver a file that ends ~1.1 s before the `stop`. That is why, after the last step, the recording goes on for **2 s more** (`recording.postrollMs`, provisional) before stopping the recorder: that tail is lost by the post-roll, not by a step. It costs 2 s per recording. In this mode **no model is downloaded, nothing is transcribed and no frame is sent to the Engine** during the capture. While the recording waits to be processed, the position is left free, except with `recording.reserve`: then a reservation occupies it, which `GET .../sessions` lists as an attempt in `sending` (there is no `awaiting_recording` status). Recording mode's session guard does not tell a reservation apart from a half-done capture. Without `recording.reserve` it rejects with `E_SESSION_DIRTY` any open attempt, including the reservation of an earlier recording or of this same capture, because a recording never closes another attempt; with `recording.reserve`, a `sending` is answered by the Engine (§4.4, «The reservation in the Engine») and a `processing` is rejected all the same. Live, a current reservation is answered with `POSITION_RESERVED` (§7.3).

**Only MP4 with H.264 video is recorded**, because the processor accepts nothing else. The SDK asks for `video/mp4;codecs=avc1,mp4a.40.2` (H.264 + AAC) and, if the browser does not support it, `video/mp4;codecs=avc1` (H.264, with the audio the browser chooses); never an MP4 with no declared codec. The usual browsers choose the first. A browser that supports neither rejects the creation with `E_RECORDER_UNSUPPORTED` **before asking for anything**: before calling the Engine, without rotating the phone, without a camera and without a reservation. Desktop Chrome and Edge, Chrome on Android and iOS Safari record MP4; desktop Firefox only WebM, so it is refused. Offer it live mode or another browser; there is no possible retry. `classifyMediaError` translates it to `'recorder-unsupported'` (§4.2).

**Portrait on phone and tablet; landscape on desktop.** On a phone or a tablet the recording is in portrait. If it is not at the start, the creation waits and the `recording.rotate-to-portrait` warning comes out: asking the person to rotate it is up to your interface, and `waitForPortraitOrientation()` (§4.2) lets you wait for it before creating the session, with the same rule. If the person rotates it during the recording, it is not cut: it is declared in `orientationChanges` and `recording.orientation-changed` comes out. On a **desktop or laptop** the recording is in landscape: there is no warning or wait, the camera opens at once, and resizing the window is not declared. The manifest says so in `client.handheld` (`true` phone or tablet, `false` desktop, `null` if unknown). What counts as a phone or tablet is deduced from the browser (`navigator.userAgentData.mobile`, the `userAgent` and, for the iPad, the touch points): it is a deduction, not a check on the device. An **Android** phone in «desktop site» mode is taken for a desktop (it sends a desktop UA and `mobile: false`); on iPhone or iPad, «Request Desktop Website» sends a Mac UA with `maxTouchPoints` 5, and is correctly counted as a phone or tablet. A touch-screen Windows laptop counts as desktop, and so does ChromeOS (UA `CrOS`, touch-screen Chromebooks included). On a desktop only a **real rotation of the screen** is declared (`screen.orientation`, e.g. a convertible); never a change of window size.

**If the device is detected wrongly**, there are two ways out. `recording.handheld` (`true` requires portrait; `false` records landscape with no wait): an Android TV, a Quest or a kiosk taken for a phone are fixed with `handheld: false`. Or abort the capture. The option overrides the deduction and is the value left in `manifest.client.handheld`; absent, the deduction decides. The `recording` options are validated when the client is created: an invalid value (for example `handheld: null`, a negative number or a misspelt key) throws `E_UNKNOWN_OPTION` at that moment, not at the end of the recording.

#### Bitrate: when to touch it

**The default is 4 Mbps and, unless you have a measured reason, leave it like that.** With the encoder of an upper-range Android phone at 6, 4 and 3 Mbps in a single take, at 4 Mbps the landmarks deviated 0.30 px on average and 0.67 px at the p95 from those at 6 Mbps, against a noise floor of 0.89 and 1.35 px, and the blendshapes stayed at the floor on average and at the p95. It is an intermediate value and **is still adjustable** (below). What you change by touching it is a trade-off: a lower bitrate gives a smaller file and a shorter upload, but compresses the image more, and that image is what kodec measures afterwards, in the processor. A higher bitrate does the opposite: more weight, more upload time and a more faithful image.

**How much it weighs and how long it takes to upload.** The sizes come from bitrate × duration ÷ 8, adding 128 kbps of audio (what the SDK asks for) to the video bitrate; the time, from dividing the size by the upload speed. That speed, **1.75 Mbps**, is that of a phone uploading over a single connection: yours may be better or worse. The sizes and times are a calculation, not a recording made at each bitrate, and they assume the phone honours the bitrate requested.

| Video bitrate | 3-min session | Upload at 1.75 Mbps | 10-min session | Upload at 1.75 Mbps |
|---|---|---|---|---|
| 6 Mbps | about 138 MB | about 10.5 min | about 460 MB | about 35 min |
| **4 Mbps (default)** | about 93 MB | about 7.1 min | about 310 MB | about 24 min |
| 3 Mbps | about 70 MB | about 5.4 min | about 235 MB | about 18 min |

**Quality, in figures.** A 30 s recording was re-encoded with libx264 at different bitrates and each version was compared with the original, measuring how far the landmarks move. The yardstick used was the noise floor: how much the landmarks already move just from processing the same video on CPU or on GPU, 0.89 px on average and 1.35 px at the 95th percentile. Result:

| Bitrate | Mean landmark deviation | 95th percentile | Against the noise floor |
|---|---|---|---|
| 6 Mbps | 0.39 px | 1.16 px | below on average and at p95 |
| 4 Mbps | 0.51 px | 1.43 px | below on average; the p95 exceeds it by 6 % |
| 3 Mbps | 0.62 px | 1.78 px | below on average; the p95 exceeds it |

The blendshapes are **more sensitive** than the landmarks' position: already at 6 Mbps their deviation (mean 0.0048, p95 0.0226) exceeds the noise floor (0.0034 and 0.0165), and it grows as the bitrate goes down. The blendshapes go straight into the HCIs, but the effect on the HCIs **has not been quantified**.

**Three caveats, which matter as much as the numbers.**

- The re-encoding was done with libx264, which compresses better than a phone's hardware encoder at the same bitrate. The numbers are **optimistic** relative to what the phone would give.
- The original was already a phone recording at about 6 Mbps, so what is measured is the degradation **relative to that recording**, not relative to the real scene.
- It is one phone, one face and good light. With poor light or a lot of movement, compressing probably costs more quality.

**What to do.**

- **Leave it at 4 Mbps** (the default) unless there is a measured reason. The default's upload time (about 7 min for every 3 min recorded at 1.75 Mbps) is a **calculation**, not a measurement.
- **Raise it to 6 Mbps** (`6_000_000`) if your audience records in difficult light or if you need maximum fidelity: it weighs 50 % more and takes another 50 % to upload. With poor light, compressing probably costs more quality.
- **Do not go below 4 Mbps without measuring.** 3 Mbps is a margin decision, not a measured degradation: at 3 Mbps the 95th percentile of the landmarks already exceeds the noise floor, and the figures come from **a single take**, in good light and on a single phone. That is why 4 Mbps is the minimum we recommend and any lower value is an experiment.
- Lowering the bitrate is useful for audiences with **low upload speed**. But before lowering it, think about the upload: a **resumable** upload (in chunks, with retry) matters more than the bitrate. A 23 MB file uploaded in one piece can be cut on an unstable network, and in 2 MB chunks it arrives. A low bitrate with a fragile upload still loses recordings.
- **The phone does not always deliver what you ask for.** Asking for 6 Mbps, the container bitrate (audio included) was 6.08 Mbps on an upper-range Android phone and 5.80 Mbps on an iOS phone. The Android phone also honoured 4 and 3 Mbps: 4.07 and 3.09 Mbps of container. The manifest keeps what was **requested** (`recorder.requestedVideoBitsPerSecond`); the real bitrate is read from the file (ffprobe gives it).

**How it is set.** With `createProtocolClient` or `createRecordingClient`, the `recording.videoBitsPerSecond` option, in bits per second (`4_000_000` is 4 Mbps; the default is `4_000_000`). It only counts with `mode: 'record'`. Absent, the default applies. The client requires an integer from 1 to 50,000,000 (the cap rejects typos: no phone encodes at that) and throws `E_UNKNOWN_OPTION` on construction.

## 5 · Server-side processing

### 5.1 · Sending to the processor

The processor is a separate service, in two variants:

- **With Neurologyca's service** (the default where your DevLab offers it): you deploy nothing. The values come from the
  DevLab console: `PROCESSOR_URL` (the service's stable address) and its outbound IP, in the kit; `PROCESSOR_API_KEY`
  and `PROCESSOR_SECRET`, which your organisation's admin team reveals in `/account`, and which «Include my key and the processor credentials», in
  the recording starter's zip, puts in from any active team (the current pair). Generating and activating a new pair
  is for the admin team only. Your backend exposes the three public HTTPS routes of §2.5. Until the data processing agreement (DPA) is signed, use it only for tests with people who have consented.
- **Self-hosted** (coming later; today server-side processing is Neurologyca's service): you will be able to receive
  the processor (a container image) and its hosting guide to run it on your own servers. Your backend exposes the
  three routes on an internal listener (§2.5).

**The account's rules with the service.** Neurologyca never reveals an account's credential: it comes from the DevLab
console, as above. The pair is **one per organisation**, shared by all its teams. If it leaks, Neurologyca disables the
account's access to the processor (`E_CLIENT_DISABLED`, §5.3; jobs in flight finish), the admin team rotates the key or
the secret in two steps —the console shows the new values as pending, you pass them to the backend of **every** team
that uses the service and only then you activate them— and the access is re-enabled. That way no webhook is signed with
a secret one of those backends does not have yet.

⚠️ **Between deploying and activating there is a window.** The service keeps signing with the previous secret (and
accepting the previous key), and a backend that only has the new values fails: the webhook gets a 401 and is lost
(§5.2), `tokenUrl` answers 401 and the job fails `E_TOKEN_FAILED`, and, if you rotated the key, `submit` gets a 401
`E_UNAUTHORIZED`. `createWebhookHandler` and `createProcessorTokenHandler` take a single `secret`; to accept both during
the window, mount a second instance of each with the previous secret and its own nonce store, and chain them before
`toNodeListener`:
`async (req) => { const copy = req.clone(); const r = await next(req); return r.status === 401 ? previous(copy) : r }`,
with `next` the instance of the new secret and `previous` the one of the old. Keep calling `submit` with the previous key until you activate. Otherwise, deploy and activate
back to back, with no jobs in flight.
Webhooks that fall in between are recovered with `getJob` (`webhook.status: 'failed'`). The
recording starter's zip also brings a random `UPLOAD_URL_SECRET`, different from `PROCESSOR_SECRET`.

Mode 3 end to end is the block of [§2.5](#25--the-processors-routes-the-video-tokenurl-and-the-webhook) plus what
follows:

- **`onComplete` calls `submit(captureId)`, and it must be idempotent per `captureId`.** It is so without doing anything:
  `POST /jobs` is idempotent per `captureId` within your account (an already known `captureId` answers 200 with its
  `{ jobId, status }`, and `submit` returns it with `existing: true`). `submit` signs the video URL against `base`, the
  origin of §2.5 (`receiver.signedUrl(captureId, { baseUrl: … })`), attaches the stored manifest
  (`receiver.manifest(captureId)`), passes `tokenUrl` and `webhookUrl` on the same origin, and stores the manifest's
  pair with the `jobId` (`tokenUrl` needs it once the upload is gone).
- **Every `submit` carries THAT capture's parameters.** `taxonomy` (`ProcessorJobTaxonomy`: `contextId` required,
  `hciId` and `subcontextId` optional; the same `taxonomy.contextId` as the page's configuration), `language` (the
  session's language, e.g. `'es'`), `transcribeSteps` (the step types to transcribe; `[]`, none; absent, none with the service and, with a processor you host whose client fixes it, the ones in its configuration) and,
  optionally, `interimWebhook` (the interim `interpreting` notice; absent, the client's default: on with the service).
  With the service, `taxonomy.contextId` and `language` are required: without them, 400 `E_BAD_REQUEST`. A self-hosted
  processor whose client fixes those parameters in its configuration accepts the same values or none: a different one
  is 400 `E_JOB_PARAMS_CONFLICT`. `createProcessorClient` validates them before sending (a malformed value is a
  `TypeError` at the call) and only sends the ones you pass.
- **What was left unsent, you retry.** An `onComplete` that fails leaves the capture committed and not notified:
  the phone gets 503 `E_NOTIFY_FAILED` and retries, but if it gives up, `receiver.pendingNotifications()` lists what is
  committed and not notified and `receiver.notify(captureId)` runs `onComplete` again. Call them from your
  scheduler (§2.4).
- **A refusal from the processor is `ProcessorError`**, with its `code` (the processor's `error.code`), its `status`, its
  `retryAfterMs` and, if it carries them, its `problems`. The 429 `E_QUEUE_FULL` (more than 50 unfinished jobs per client: the
  effective limit is 51) is retried later, with a growing wait (the service sends no `Retry-After`, so `retryAfterMs`
  arrives empty); `receiver.pendingNotifications()` + `notify()` from your scheduler cover it. `E_PROCESSOR_HTTP` is an error response with no `code`, and
  `E_PROCESSOR_PROTOCOL` a 2xx the client does not understand. Each call has a total cap of 30 s
  (`PROCESSOR_TIMEOUT_MS`); past it, it rejects with the abort's error, with no status.
- **A job's status** is read with `processor.getJob(jobId)` (`status`, `outcome`, `errorCode`, `retryable`,
  `attempt`, `waits`, `report`, `interpretation`, the webhook's delivery status and the interim notice's,
  `interimWebhook`); the webhook (§5.2) is the notice, and `getJob`, the way
  to look at one that did not arrive.
- **A processed recording's interpretation: the job waits for it.** The last `Final` asks for it and the Engine runs it
  on its own: it calls the interpretation service, stores it and emits its end event. It takes longer than the replay
  itself, so the processor waits for it listening to the Engine's stream:
  - **`interpreting`.** When the replay ends well, if an interpretation was asked for, the job moves to
    `interpreting` (up to 300 s by default, `PROCESSOR_INTERPRETATION_TIMEOUT_MS`). `getJob` returns it as such, never
    as a half-done `succeeded`: **it counts as in flight**. It never ends `failed`.
  - **`succeeded` carries `interpretation`**, in the webhook and in `getJob`, with the status the analysis ended in:
    `'ready'` (the end event arrived with the analysis `complete`), `'degraded'` or `'failed'` (it arrived,
    but the analysis came out `degraded` or `failed`: the indicators are fine, and the job ends `succeeded` all the
    same), `'timeout'` (the wait ran out with no event; **it is not a failure**), `'unknown'` (it was asked for and how
    it ended is not known: the event arrived without a readable status, the processor restarted during the wait,
    **or** the session was already processed by an earlier job —`outcome: 'already-processed'`, a re-submission or a
    retry— and the processor did not hear how it ended; then it may already be in the cache) or `'not-requested'`
    (`triggerAnalysis: false`, `interpreted: false`, or the Engine said it skipped it). The text never travels in the
    webhook.

    **The three causes of `'unknown'` are told apart** by the job's `outcome` and the
    `processor.interpretation` block (`e.processor` in the webhook, `job.processor` in `getJob`; it is not inside
    `report`, which is `null` when the job was not processed): `outcome: 'already-processed'` is the
    session already processed; otherwise `reconnects: null` is the restart during the wait (at start-up the processor
    does not know how long it waited or how many times it reconnected, so it does not make it up), and `reconnects`
    with a number means the watch **heard** the event, but without a readable `metadata.status`. In that last case
    the analysis **is stored** and the Engine treats its status as unknown (`null`: neither `degraded` nor `failed`), so
    `/analyze` serves it from the cache, like a `'ready'`.

    Where the status comes from: the Engine publishes its end event on **any** successful answer of the interpretation
    service, however the analysis came out, and the event carries that body intact; the processor reads **only**
    `metadata.status` from it, and compares it exactly, as the Engine does.
  - **Reading the results from your backend.** The webhook carries neither HCIs nor the text. With `succeeded`, read
    the HCIs with `admin.getResults({ userProtocolId, protocolMechanicId })` (the pair you stored with the `jobId`;
    `admin` is `createEngineAdmin`, §2.10) and, depending on `interpretation`, the interpretation with
    `admin.analyze(...)`.
  - **When to ask for it with your credential (`admin.analyze()` from the backend, `client.analyze()` from the page).**
    - `'ready'`: right away. It comes from the cache (`from_cache: true`) and is not paid twice; it usually answers in
      under a second.
    - `'degraded'` or `'failed'`: **there is no call that reads the stored analysis without redoing it.** The Engine
      does not serve an analysis stored as `degraded` or `failed` from the cache: every `/analyze` call **redoes it**,
      even without `re_analyze`. One call costs about 25 s and LLM tokens, and returns the new analysis or, if the new
      one is worse, keeps and returns the stored one (`AnalyzeResult.keptPrevious`). Ask once if you need it; **never in
      a loop**.
    - `'unknown'` with a numeric `reconnects` and no `already-processed` (the event arrived without a readable status):
      like `'ready'`, it comes from the cache.
    - `'timeout'` or the other `'unknown'`: you may ask, but **it is paid**: if it is not stored, the Engine generates
      it then.
    - `'not-requested'`: there is nothing to ask for.

    Why waiting matters: asked right when the replay ends, it can come out `from_cache: false` (another is generated and
    paid twice); asked once it is stored, `from_cache: true`.
  - **The deletion rule: delete the video at `interpreting` or at `succeeded`, whichever comes first**, and do not close
    the job before `succeeded` (the `onEvent` of §2.5). The `interpreting` notice is a signed **non-terminal** webhook
    the processor sends when it enters `interpreting`, with no `report` and no failure fields. The terminal event does
    not require the interim one to have arrived, and the interim one may arrive **after** the terminal one (a retried
    delivery): it reopens nothing.
  - **The `authorize` of `tokenUrl` during `interpreting`.** The job is still in flight and the processor may renew
    its token while it waits, but the upload, manifest included, is already deleted. That is why the example of §2.5
    compares the pair with what you stored **for the job** at `submit`, never with `receiver.manifest(captureId)`: that
    comparison would deny the renewal and the wait would end in a false `timeout`, with nothing telling you why.
  - **The cost of `interimWebhook: false`.** The interim notice is sent while `interimWebhook` is on: with the
    service, by default (turn it off per job with `interimWebhook: false` in `submit`); self-hosted, if the client has it
    in `PROCESSOR_CONFIG` (off by default). Without it (off, or its delivery lost), the video lives
    in your receiver until `succeeded`: **up to 300 s longer**. ⚠️ **Before turning it on, check your `onEvent`**: one
    that treats every status other than `succeeded` as a failure misreads `interpreting`, closes the job (the token
    renewal is then denied and the wait ends in a false `timeout`) and does not delete the video.

The processor **only accepts MP4/H.264** (`E_MEDIA_UNSUPPORTED` for WebM), and recording mode records nothing else
(§4.5).

### 5.2 · `tokenUrl` and the webhook

- **Without `captureToken` (§2.5), the token `tokenUrl` hands out is the tenant's developer token**, not one scoped to the capture: it can
  administer. `authorize` decides **whether** it is issued, never **what** it can do. That is why the example of §2.5 requires
  that the `jobId` be the one `submit` returned **and that it still be running** (`jobs.inFlight`; `interpreting`
  counts as running), and that the pair be the one you stored **for that job**, not the one of
  `receiver.manifest(captureId)`, which no longer exists after the `interpreting` notice (§5.1). Any
  answer other than `true` is 404 `E_NOT_FOUND`.
- **Check the pair again in `tokenUrl`**: the phone almost never repeats the start of the upload, so a pair
  revoked after the start is not looked at again on the chunks or on `complete`. Have `authorize` use the same rule
  as `checkManifest`.
- **A 2xx stops the webhook's delivery.** It is retried (10 s, 30 s, 2 min, 10 min, 30 min) on a network error, an
  expired deadline (the processor waits **10 s** for the answer), a 5xx, a 408 or a 429; **any other 4xx —the 401 of a
  signature that does not verify too— gives it up as lost on the first attempt**: look at `getJob`
  (`webhook.status: 'failed'`). Answer quickly: if `onEvent` may take long (a `remove` waiting for the lock), answer and
  finish the work apart, or count on the repetition. That is why it must be **idempotent per `deliveryId`**
  (`X-Neuro-Delivery`). That header, like `X-Neuro-Job`, goes **outside** the
  signature: what counts is the signed body (`jobId`, `captureId`, `status`, `interpretation`, `outcome`, `errorCode`,
  `retryable`).
- **Act only on the job you stored and that is still running**, as in `tokenUrl`: with the processor's secret
  leaked, a forged webhook would delete any committed capture.
- **At `interpreting` or at `succeeded`, whichever comes first, `receiver.remove(captureId)`** (§5.1): it is the GDPR door and leaves a tombstone so that a phone that still
  has its copy gets a 410 and releases it. `succeeded` with `outcome: 'already-processed'` is also a success (the attempt
  was already `completed` in the Engine).
- **The two nonce stores, separate** and, with several processes, shared and atomic (§2.5).

### 5.3 · What to do with each `errorCode`

The processor's error catalogue, with what your backend does. «/retry» says whether the job is left `retryable`;
«Reservation», whether the processor releases the phone's reservation in the Engine (`releaseOwnReservation`, §5.4). The codes
of origin «api» arrive when calling (`ProcessorError.code`); the rest, as the `errorCode` of the webhook and of `getJob`.

**The three configuration ones**: `E_REDIRECT_REFUSED`, the network `E_DESTINATION_NOT_ALLOWED` and `E_VIDEO_TOO_LARGE`
are retryable, but **fix the configuration or send a new `videoUrl`, and then `retry`; it is not a blind retry,
there is no cap on attempts and the phone's reservation is not released** (the Engine expires it: 72 h after the end
notice). An empty `/retry` with the configuration unchanged fails again with the same code.

| Code | Origin | When | /retry | Reservation | What your backend does |
|---|---|---|---|---|---|
| `E_UNAUTHORIZED` | api (401) | No credential or a wrong credential | — | — | Check `PROCESSOR_API_KEY` |
| `E_BAD_REQUEST` | api (400; 413 if the body is over 4 MiB) | Malformed body; or, with Neurologyca's service, a job without `taxonomy.contextId` or without `language`; or a `retry` without `videoUrl` of a job that failed more than 7 days ago (its URL was cleared) | — | — | Your defect: do not retry; with the service, send both on every `submit`. The late `retry`: repeat it with a new `{ videoUrl }` |
| `E_CLIENT_DISABLED` | api (403) | Your account's access to the processor is disabled: `POST /jobs` and `/retry` refuse, and `getJob` still answers | — | — | Jobs in flight finish. After a leak, rotate in two steps in every team's backend (§5.1) and wait for it to be re-enabled; otherwise, talk to Neurologyca |
| `E_JOB_PARAMS_CONFLICT` | api (400) | Self-hosted: the client fixes `taxonomy`, `language`, `transcribeSteps` or `interimWebhook` in its configuration and the job brings another value | — | — | Send the client's configured values, or none |
| `E_NOT_FOUND` | api (404) | Route or job that does not exist, or belongs to another client | — | — | Check the stored `jobId` |
| `E_MANIFEST_INVALID` | api (400) / media / SDK | The shape fails, it does not validate against the duration or the container, or the steps are not the plan's | no | yes (except api) | The recording cannot be processed as is: do not retry. In `submit`, mark it (`markNotified`) to stop the phone's retries (§2.8) |
| `E_DESTINATION_NOT_ALLOWED` | api (400) / net | Scheme, origin or IP outside the processor's rules | api: —; net: yes | no | Fix the configuration (with the service, a public HTTPS origin in `PUBLIC_BASE_URL`, never `localhost`, or an `engineBaseUrl` that is not an Engine the service admits: use your account's `ENGINE_BASE`; self-hosted, the allowlist and `INTERNAL_URL`) or send a new `videoUrl`, and then `retry`; it is not a blind retry |
| `E_REDIRECT_REFUSED` | net | A 3xx in the download or in `tokenUrl` | yes, with a new `videoUrl` | no | Fix the configuration or send a new `videoUrl`, and then `retry`; it is not a blind retry |
| `E_QUEUE_FULL` | api (429) | More than 50 unfinished jobs of the client | — | — | Retry `submit` later, with a growing wait: with no `Retry-After`, `retryAfterMs` arrives empty |
| `E_NOT_RETRYABLE` | api (409) | `/retry` on a job that is not `failed` or is not retryable | — | — | Do not retry |
| `E_PURGE_PENDING` | api (503, `Retry-After: 5`) | `/retry` while the job's files are being deleted | — | — | Retry `retry` after 5 s |
| `E_STARTING` / `E_STOPPING` | api (503) | Starting or stopping | — | — | Retry later |
| `E_GPU_UNAVAILABLE` | api (503) / browser | `gpu` mode with no real GPU | yes | no | Check the host; `retry` when it accepts jobs |
| `E_CHROME_SANDBOX` | api (503) / browser | Chrome died on start-up because of the sandbox | yes | no | Check the host (`CHROME_SANDBOX`); `retry` |
| `E_STT_FAILED` | api (503) / stt | The transcription worker did not start or crashed | yes | no | `retry` |
| `E_DOWNLOAD_FAILED` | net | Network, 5xx, 408 or 429 after 3 attempts | yes | no | `retry` later |
| `E_DOWNLOAD_FAILED` | net | Another 4xx from the video URL (neither 401/403 nor 408/429), on the first attempt: typically `mediaHandler` not mounted where `signedUrl` points | no | yes | This capture cannot be recovered: a `submit` with the same `captureId` returns the job that already exists and `/retry` gives 409 `E_NOT_RETRYABLE`. Fix the route for the next ones |
| `E_VIDEO_URL_EXPIRED` | net | 401/403 from the download | yes, with a new `videoUrl` | no | `retry` with a new URL (the example of §2.5) |
| `E_VIDEO_TOO_LARGE` | net | Over `PROCESSOR_MAX_VIDEO_BYTES` | yes, after raising the cap or with a new `videoUrl` | no | Fix the configuration or send a new `videoUrl`, and then `retry`; it is not a blind retry |
| `E_CLIENT_SECRET_UNREADABLE` | processor | The service cannot open your account's secret | yes | no | Tell Neurologyca; `retry` once it confirms (the webhook may not arrive: it is retried for about 43 min; look with `getJob`) |
| `E_TOKEN_FAILED` | net | `tokenUrl` answered a 4xx (e.g. 404 from your `authorize` or 401 from the signature: on the first attempt), or did not answer well after 3 attempts (network, 15 s, 5xx, 408, 429) | yes | no | Check your `tokenUrl`; `retry` |
| `E_MEDIA_UNSUPPORTED` | media | It is not MP4/H.264 | no | yes | Do not retry; delete the upload by your retention |
| `E_MEDIA_INVALID` / `E_ROTATION_UNRESOLVED` | media / page | The file does not remux, has no video, its PTS do not fit, or the rotation does not resolve | no | yes | Do not retry |
| `E_NO_FACE_PREROLL` / `E_EMPTY_STEP` | SDK | No face in the pre-roll, or a step with no frames with a pose | no | yes | Do not retry: repeat the recording with the person |
| `E_FRAMES_OUT_OF_ORDER` / `E_FRAME_ROTATED` / `E_FRAMES_ENDED_EARLY` | SDK | A demux or rotation defect of the processor | no | yes | Report it |
| `E_KODEC` | SDK | kodec does not start or fails on a frame | yes | no | `retry` |
| `E_POSITION_BUSY` | SDK | Position occupied, after the processor's own waits (30, 60, 120, 240, 300 and 300 s; none if a recording occupies it) | yes | no | `retry` later |
| `E_OWN_ATTEMPT_PROCESSING` | SDK | The own attempt is in `processing` (it already waited 3 × 360 s) | yes | no | `retry` later |
| `E_ALREADY_PROCESSED` | SDK | Not a failure: the job ends `succeeded` `already-processed` | — | — | Treat it as a success |
| `E_CAPTURE_DISCARDED` | SDK (reservation) | The person discarded the recording | no | yes | Do not retry; delete the video |
| `E_CAPTURE_OUT_OF_ORDER` | SDK (reservation) | A later session has already been computed | no | yes | Do not retry |
| `E_USER_BLOCKED` / `E_USER_GONE` | SDK | 403 / 404 from the Engine | no | yes | Do not retry |
| `E_POSITION_COMPLETED` | processor | Another capture completed the position | no | yes | Do not retry |
| `E_CONFLICT` | SDK | Other window 409s; the `reason`, in the message | no | yes | Do not retry; the reason, §7.3 |
| `E_SESSION_ABANDONED` | processor | The Engine abandoned the session half-way | yes | no | `retry` |
| `E_UPLOAD_FAILED`, `E_STEP_LOST`, `E_RESULTS_TIMEOUT`, `E_PROCESSING`… | SDK | Live pipeline failures (§7.1) | yes | no | `retry` (if the attempt was already completed, the replay answers `E_ALREADY_PROCESSED` and the job ends `succeeded`) |
| `E_PROCESSOR_HANG` / `E_JOB_TIMEOUT` / `E_PROCESSOR_RESTARTED` | browser / queue | 60 s with no heartbeat, 120 min active, or the process crashed or stopped | yes | no | `retry` |
| `E_INTERNAL` | any | An untyped exception, or an ffprobe/ffmpeg that does not end or does not run | yes | no | `retry`; if it repeats, report it |

`E_ABORTED` never reaches the backend: the processor translates it into `E_PROCESSOR_HANG` or `E_JOB_TIMEOUT`. A failure you
will not retry closes the job: stop handing out tokens for it in `tokenUrl` (`jobs.done`, §2.5), and keep or delete the
capture by your retention.

### 5.4 · The driver inside: `@neurologyca/capture/replay`

**Experimental, and not for your backend.** It is the other half of recording mode: the SDK replays against the Engine a recording made with `mode: 'record'`, as if it were live. The processor (§5.1) drives it inside; if you process with it, you do not call it, and this section explains what it does and why it fails when it fails. What depends on the Engine's reservation sits behind an internal option, off by default (below, «What depends on the Engine's reservation»).

**Who it is for.** For the processor, not for a page with a person in front of it. It runs in the browser: a headless Chrome page, with **a new page and a new kodec per job**. `replayRecording(config, input)` passes each decoded frame through kodec in offline mode, opens and closes each step at the boundaries the manifest states, splits the transcript by step and drives **the same session as live**, so the Engine receives the same contract: `/context`, `/process-kpn-emo` per step with its Final, and the results. The `@neurologyca/capture/replay` entry loads kodec and the live session, does not load the recorder, and never opens the camera or the microphone.

**What it does not do, and is yours.** Downloading the file; the remux (mandatory for every format); decoding with WebCodecs; rotating the frames (kodec never rotates); transcribing the audio and correcting the recorder's audio/video offset; rejecting before starting a video with no face in the pre-roll; and retrying a job. **The SDK retries no replay failure.** There is no replay CDN bundle: the processor loads the ESM.

```ts runnable
import { replayRecording, type ReplayConfig, type ReplayInput, type ReplayResult } from '@neurologyca/capture/replay'

const config: ReplayConfig = {
  engineBaseUrl: 'https://engine.example.invalid',      // the Engine, or your backend's proxy
  tokenUrl: 'https://processor.example.invalid/token',  // or getToken; exactly one of the two
  taxonomy: { contextId: 'your_context_id' },           // required, as live
  onWarning: (w) => console.warn(w.code, w.message),
}

// One job: the manifest, the frames already decoded and upright, and the transcript already made.
// Returns the result, or the `code` of the rejection, which is what the processor decides by (§7.6).
async function processJob(input: ReplayInput): Promise<ReplayResult | string> {
  try {
    return await replayRecording(config, input)
  } catch (e) {
    return (e as { code?: string }).code ?? 'unknown'
  }
}

// Everything is validated before any network call: a malformed job (here, no manifest) is refused
// with its code without touching the Engine.
const code = await processJob({ durationMs: 4000 } as ReplayInput)
if (code !== 'E_UNKNOWN_OPTION') throw new Error(`expected E_UNKNOWN_OPTION, got ${String(code)}`)
```

**`ReplayConfig`, field by field.** The options, with their defaults, are in [`SDK-OPTIONS.md`](SDK-OPTIONS.md) §1.12. `getToken` or `tokenUrl` (exactly one), `engineBaseUrl` and `taxonomy.contextId` are required. `onWarning` and `onError` receive the same as live; a session `onError` during the frame loop, in addition, **ends the replay** (below). Without `onWarning`, the SDK says so once through `console.warn`, like the live client: without it, warnings such as `abort.too-late` are lost. `transcribeSteps` has the live semantics: which step types carry transcription. And three wall-clock deadlines: `stepDeadlineMs` (each `end()`), `sttFlushDeadlineMs` (flushing the last step's transcription) and `outcomeDeadlineMs` (the wait for the results after the last Final). And `awaitInterpretation` (`true` by default): with `false`, `stop()` closes with the results and calls no `/analyze*`; the last `Final` still asks for the interpretation and whoever drives the replay waits for it on its own, which is what the processor does (§5.1). An unknown option, a deadline out of range or an `awaitInterpretation` that is not a boolean throws `E_UNKNOWN_OPTION` before any network call.

**`ReplayInput`, field by field.**

- `manifest`: the manifest the recording delivered, as is.
- `durationMs`: the duration **of the last decoded frame**, never the container header's (a WebM may not carry it, and an iPhone can deliver a file ~1.1 s shorter than its `stop`). The manifest is validated against it.
- `frames`: an `AsyncIterable<{ frame: VideoFrame; ptsMs: number }>` with **all** the frames (pre-roll, steps, gaps and post-roll), **upright** and **in order**. `ptsMs` is relative to the **first decoded frame**: it starts at 0 or more and grows strictly. The SDK asks for them one at a time and **closes each `VideoFrame`**, also on any failure; do not close any yourself. A frame with `rotation` or `flip` is `E_FRAME_ROTATED`; a negative, repeated or backward PTS is `E_FRAMES_OUT_OF_ORDER`.
- `ptsOffsetMs` (0 by default): the milliseconds between the file's first frame and the 0 of the manifest's clock. A frame's media instant is `ptsOffsetMs + ptsMs`.
- `transcript`: `{ segments, model, language }`, the transcript already made. Each segment (`{ startMs, endMs, text }`) is in ms **of the manifest's clock**, with the audio offset already corrected. It is validated on entry, before any network call: `text` must be text and `startMs`/`endMs` finite numbers, or it is `E_UNKNOWN_OPTION`. A blank or zero-length segment is accepted: it is discarded and counted in the report. `model` and `language` travel in each `sttByStep` stretch (the Engine stores them and does not pass them on to the interpretation service).
- `kodec`: `{ delegate, visionUrl?, wasmUrl?, faceModel? }`. **The delegate is fixed**: `'GPU'` or `'CPU'`, never `'auto'`, because that is what makes the replay repeatable (the same delegate gives the same landmarks bit for bit). A pinned GPU that does not come up **fails** (`E_KODEC`) instead of falling back to CPU. The three URLs serve the models from your network: by default kodec downloads them from jsDelivr and storage.googleapis.com.
- `signal`: an `AbortSignal` to cancel (below, «Cancelling»).

**Backpressure: no frame is discarded.** Live, if the upload cannot keep up, the session discards the oldest frames and warns with `backpressure`. In replay it does not: the SDK **stops asking for frames** from your iterable while the step's buffer holds `REPLAY_MAX_BUFFERED` (600) frames, and continues when there is room. Your decoder must produce on demand, not ahead.

**The capture time.** `capturedAt` is the start of the recording on the **server's** clock: `manifest.recordingStartedAtMs + manifest.serverClockSkewMs`, rounded to whole ms (like `recordingEndedAt`), with the precision of the `Date` header (~1 s). Each step's windows are sealed **exactly** at the manifest's `capturedAt + startMediaMs` and `capturedAt + endMediaMs`, not at the instant of the frame that crosses the boundary (that offset goes to the report). If the manifest carries no `serverClockSkewMs`, the phone's uncorrected clock is used and the `replay.clock-skew-unknown` warning comes out. A measured offset of 0 does not trigger it: only its absence. If `recordingEndedAt` fell before `capturedAt` (a negative `stopMediaMs`), it is `E_MANIFEST_INVALID` before any network call, with the position reservation on or off: the recording is inconsistent in itself (with the reservation, the Engine would also reject it with a 400).

**The position guard.** Before opening anything, the SDK reads the attempts of `(userProtocolId, protocolMechanicId)`:

- If the manifest's `captureId` is already `completed`: `E_ALREADY_PROCESSED`; if it is in `processing`: `E_OWN_ATTEMPT_PROCESSING`. A capture is not processed twice.
- If the own one is in `sending`: it is **the phone's reservation or an earlier processing run that was cut**, and the Engine does not allow telling them apart (`GET .../sessions` does not say whether it has already received frames). It is cancelled and opened again, with the `replay.own-attempt-cancelled` warning (cancelling does not discard the recording). If it cannot be cancelled: `E_POSITION_BUSY`, unless the Engine answers 403 (`E_USER_BLOCKED`) or 404 (`E_USER_GONE`). Reopening goes through the assignment and the windows again: if the assignment was withdrawn between the recording and the processing, the Engine will say so with its 409.
- If another capture holds the position in `sending`: **with the position reservation, the Engine answers**: the processor's `/context` gets 409 `POSITION_RESERVED` without touching anything, and it is `E_POSITION_BUSY` with `holder` (who holds it: a recording or a live capture). Two exceptions: if the recording is older than the last computed session, the Engine first answers `CAPTURE_OUT_OF_ORDER` (`E_CAPTURE_OUT_OF_ORDER`), which does not touch the holder either; and if the holder expires right between the query and the `/context` (before that, `GET .../sessions` already shows it as `abandoned`), the Engine closes it (`timeout_abandoned`), as its sweep would, and the replay goes ahead. Without the position reservation, `E_POSITION_BUSY` locally, with no `holder`. Another capture in `processing`, or in an unknown status: `E_POSITION_BUSY` locally, without touching it.
- The replay **never** sends `discardPending`.

Then, the manifest's steps are compared with the Engine's plan **by order and by type**, before opening anything and again with the plan the session read: if the tenant changed the mechanic between the recording and the processing, it is `E_MANIFEST_INVALID` (the session is aborted if it was already open).

**What it returns.** `ReplayResult` is `{ captureId, report, results }`: the manifest's `captureId`, the session's `SessionReport` and the `ProtocolResultEvent` with the HCIs. If the results arrived, the replay ends well even if the interpretation fails afterwards (that error still reaches `onError`). In the report:

- `report.replay` is the replay's own block: per step, the frames passed to kodec (`fed`), those accepted by the Engine (`sent`), those kodec rejected (`kodecNull`) and those with no pose (`poseless`), and the offsets of each boundary in video ms (`startDeltaMs`, `endDeltaMs`, `null` if no frame crossed it); the frames outside the steps (`outsideSteps`); the transcript counters (`assignedByStep`, `discardedOutsideSteps`, `discardedUntranscribed`, `discardedDegenerate`, `discardedBlank`, `clipped`, plus `model` and `language`); the cost (`kodecMsP50`, `kodecMsP95`, `null` with no frames, and `totalMs`); and the origin (`captureId`, `sdkVersion`, `delegate`, `ptsOffsetMs`, `clockSkewKnown`).
- What the processor's page measures and not the recording goes to **`null`**: `clock`, `hiddenMs`, `speech.maxArrivalLagMs` and `speech.outsideSession`. Absent is not zero.
- `device` comes from the manifest and describes **the device that recorded**, never the processor's server (§3.6, «The device of the capture»). `handheld` is the recording's, with `recording.handheld` if you set it; `os` and `browser` come from the manifest's user agent, and a Mac user agent with `handheld: true` reads as `'ipados'`, because the manifest does not keep the touch points; `input` is the manifest's `client.input` (`null` in a manifest without it). In `track`, `frameRate` is the **recorded** rate, capped by `recording.maxFps` (30 by default), not the camera's; with `client.input: 'video'`, `frameRate` and `facingMode` are `null`, as live; a recorded `<video>` whose manifest has no `client.input` gives that capped rate instead of `null`.
- `transcription.emitted` counts the segments **delivered** to the session, not sentences a model emitted: the transcript arrives already made. And `speech.outOfOrder` counts transcript segments that overlap, not clock jumps.

**What it does differently from live, on purpose.**

- **The distance between steps** is the recording's: the windows carry the manifest's boundaries. What the Engine sees of wall-clock time (when each packet arrives, how long an `end()` takes) is the processing's pace, which has nothing to do with how long the step lasted.
- **The delegate** is pinned (`'GPU'` or `'CPU'`); live, kodec chooses and can fall back to CPU.
- **The transcription model** is the processor's, not kodec's Whisper. Each `sttByStep` stretch carries `sttModel` and `language`; live it does not.
- **The split of the transcript** uses the **midpoint**: each segment goes to the step whose window `[start, end)` contains its midpoint. Live, the largest overlap decides. They agree as long as a segment crosses at most one boundary; when not (a segment longer than its step), the marks that travel are trimmed to their step's window and it is counted in `replay.transcription.clipped`. That is why a step's summed `spokenMs` can exceed its duration, something live does not produce. What falls in the pre-roll, in a gap, in the post-roll or in a step with no transcription is discarded and counted.
- **Any session `onError` during the frame loop ends the replay**, `E_PROCESSING` included: live, the person can follow the plan; a processor has nobody in front of it. One that arrives during the `stop()`, with the results already in, does not end it (above, «What it returns»).
- **The cadence is not checked** (`dangerouslyIgnoreCadence`): live it is compared with now, and a replay would have to be compared with when it was recorded. Nobody checks it again locally; with the deferred capture the Engine evaluates the windows with `capturedAt`, but the cadence between sessions is not enforced by the Engine.
- **Without the position reservation, the session is dated with the processing time**, not with the recording's (below).
- The wait for the first frame with a pose is resolved in video time, not with live's 15 wall-clock seconds: if the whole pre-roll gives none, `E_NO_FACE_PREROLL`.

**What depends on the Engine's reservation.** It sits behind an internal option, off by default: switching it on against an Engine without the reservation would make the processor's `/context` reuse someone else's session.

- The processor's `/context` with `captureId`, `deferred: true`, `capturedAt` and `recordingEndedAt`. Without it the live `/context` is sent, and that is why **the session is dated with the processing time**.
- The translation of three 409s into their own codes: `POSITION_RESERVED` → `E_POSITION_BUSY` with `holder`, `CAPTURE_DISCARDED` → `E_CAPTURE_DISCARDED` and `CAPTURE_OUT_OF_ORDER` → `E_CAPTURE_OUT_OF_ORDER`. **Without the position reservation those three codes are not emitted:** a 409 with one of those `reason`s arrives as a `ProtocolConflictError` with that `reason` (and its fields: `holder`, `captureId`, `capturedAt`, `latestAnalysedAt`). With it or without it, those three `reason`s are known and no longer give the `conflict.unknown-reason` warning.
- Someone else's `sending` is not rejected locally: the Engine answers it, with `holder` (above, «The position guard»).

**How the session recognises its completed attempt.** By the `captureId`, when the Engine returns it in the attempts, and not by being newer than what there was at the start, which is the live rule. With the position reservation, the reservation the phone makes becomes the session with the first packet and keeps its creation date. With the live rule, that replay would always end in `E_RESULTS_TIMEOUT` with the results already computed. If no attempt carries a `captureId`, the live rule is used.

**Cancelling.** With `input.signal`, the replay rejects with `E_ABORTED`, aborts the session (stops kodec and frees the one-capture-per-pair slot) and, except in the last two cases of this list, cancels the position. An already aborted `signal` rejects at once. Every wait of the SDK runs against it: the position check, reading the plan, the next frame of your iterable, kodec's `processFrame`, room in the buffer, each step's `end()` and the `stop()`. What it **cannot** interrupt:

- **A synchronous hang**, inside kodec or inside your frame iterable, does not let go of the thread, so nothing runs until it returns. There, all that is left is closing the page.
- **A cancellation while the `/context` is in flight** (or another request of the session's start-up) waits for that request to finish: the transport bounds it to 15 s. Then it is aborted and cancelled.
- **A cancellation that arrives when the Engine has already accepted the last Final** (during the `stop()`) rejects with `E_ABORTED` and releases everything locally, but **does not cancel the position** (the `abort.too-late` warning comes out): the Engine is completing that capture and the results will arrive.
- **A cancellation that arrives with the last Final on its way** (during the last step's `end()`) does not cancel the position either (the `abort.final-in-flight` warning comes out): nobody knows whether the Engine received it, because the request itself was cut. If it received it, the results will arrive; if not, they do not, and the position stays taken in `sending` until the Engine sweeps the abandoned sessions (300 s with no activity) or a retry cancels it.

**Retrying after an `E_ABORTED` with one of those two warnings.** The SDK does not retry. If you repeat the same job, the prior check answers according to what it finds, and not every answer means «the results exist». Each packet carries the manifest's `captureId` and the Engine returns it in the attempts, so the usual case is the first two rows:

| What the retry answers | What it means | What to do |
|---|---|---|
| `E_ALREADY_PROCESSED`, with the own attempt in `completed` | The results exist | Read them with `admin.getResults(...)` |
| `E_OWN_ATTEMPT_PROCESSING` | The Engine is still computing them, or the attempt was cut after a step's `Final` | Wait ~6 min and retry |
| It opens and processes, with the `replay.own-attempt-cancelled` warning | The own attempt was still in `sending`: the Engine did not receive the Final (the `abort.final-in-flight` case in which it did not arrive) | Nothing: it is the reprocessing. A declared risk: if the Engine had accepted the Final and the attempt had not yet moved to `processing`, this retry would cancel it |
| `E_POSITION_BUSY` | Another attempt holds the position: it may be **another capture** (a live session that took it when it was freed), an own one with no `captureId` recorded, or the own one in `sending` that could not be cancelled | Do not take the results as existing: look for the own `captureId` with `admin.listSessions(...)` before concluding anything |
| `ProtocolConflictError` with `reason: 'POSITION_ALREADY_COMPLETED'` | The mechanic is already completed, **perhaps by another capture**: if it were ours with its `captureId`, the answer would have been `E_ALREADY_PROCESSED` | Check with `admin.listSessions(...)` whose the completed attempt is |

**An own `processing`.** `E_OWN_ATTEMPT_PROCESSING` does not say the same thing in the first minute as three weeks later: `GET .../sessions` computes the status when reading and, 300 s after the last packet, paints a cut attempt as `abandoned`, and the replay reopens it with the same `captureId`; a complete one ends `completed` and the retry answers `E_ALREADY_PROCESSED`. ⚠️ That computation does not have the exception the sweep does have for an attempt with all its steps sent: with slow engines, an attempt sent whole also shows up as `abandoned` after 300 s even though in the database it is still in `processing`, and the replay reopens it and **reuses that same session** (the `/context` with the same `captureId` reuses its own before looking at the expiry): two sends of the same video get mixed. The Engine deduplicates by `(step, n_file)` and the chunking of the same video is probably the same. A `processing` with all its steps sent that the engines never close is still the Engine's business: the SDK never cancels a `processing`. The route `POST /user-protocols/{userProtocolId}/{protocolMechanicId}/cancel` accepts it, but an operator calls it, or the Engine's support unblocks it; cancelling discards what the Engine was computing, and does not mark the `captureId` as discarded.

#### Releasing the reservation after a definitive failure (`releaseOwnReservation`)

When a job fails for good, the position may be left taken by **our** reservation in `sending`: the phone's, or that of a processing run of ours that was cut. `releaseOwnReservation(config, target)` releases it, and only it. It queries `GET .../sessions` and sends the `cancel` **only** if what is open on the position carries the job's `captureId` **and** is in `sending`. It is the same check the recording does when releasing its reservation, not a copy.

It never cancels a `processing`, not even its own: at least one step has already finished sending, and cancelling it would destroy a capture that belongs to the Engine. Nor does it cancel another capture, because the Engine's `cancel` closes whatever is open on the position, not a `captureId`. That is why **it is safe to call it always**, after any definitive failure, without looking at the error code first. The window of one request between the query and the `cancel` remains (below, in «More declared limits»).

It returns `{ released, reason, error }`. `released` is `true` only with `reason: 'cancelled'`. The other five reasons say why it did not release:

- `nothing-open`: there is nothing open on the position. Also when the query showed our `sending` but the `cancel` answered `cancelled: false` with `no_open_session` or `POSITION_ALREADY_COMPLETED`: the reservation closed between the query and the `cancel`, and nothing of ours is left open.
- `not-ours`: what is open belongs to another capture, or has no `captureId`.
- `not-sending`: what is open is ours, but it is not in `sending` (for example, `processing`).
- `check-failed`: the query failed. Nothing is cancelled, because that is the safe side.
- `cancel-failed`: the `cancel` failed, or the Engine answered `cancelled: false` with any other reason.

`error` keeps the cause for your log: `{ code, message }` in `check-failed` and `cancel-failed` (and in the `nothing-open` that comes from the `cancel`), `null` in the other cases. `code` is the Engine's `reason` or `http_<status>` when there is one, and `null` when there is not (a network failure); `message` is the failure's text.

It does not throw on the network. It does throw `E_UNKNOWN_OPTION`, before any request, if `engineBaseUrl`, `getToken`, `userProtocolId`, `protocolMechanicId` or `captureId` is missing, or if the `captureId` is not a uuid. Pass it the same `engineBaseUrl` as `replayRecording` (in the processor, its local proxy), so that the request goes out through the same place.

```ts runnable
import { releaseOwnReservation, type OwnReleaseReason } from '@neurologyca/capture/replay'

// A job that failed for good: releases ONLY our own reservation in `sending`. Defined and not called
// here: this example has no Engine to ask.
async function releaseAfterFinalFailure(job: {
  engineBaseUrl: string
  token: string
  userProtocolId: string
  protocolMechanicId: string
  captureId: string
}): Promise<OwnReleaseReason> {
  const { released, reason, error } = await releaseOwnReservation(
    { engineBaseUrl: job.engineBaseUrl, getToken: async () => ({ token: job.token }) },
    { userProtocolId: job.userProtocolId, protocolMechanicId: job.protocolMechanicId, captureId: job.captureId },
  )
  if (!released) console.warn(`the reservation was not released: ${reason}`, error?.code ?? '', error?.message ?? '')
  return reason
}
```

**More declared limits.**

- **No pre-roll, no replay.** A manifest whose first step starts at the file's first frame or earlier (`steps[0].startMediaMs - ptsOffsetMs <= 0`) is rejected with `E_MANIFEST_INVALID` before any network call: there would be no frame with which to show a face. If the manifest leaves a pre-roll but the first frame that arrives already falls in the step (a decoder that skipped the beginning, or PTS that are not relative to the first frame), it is `E_NO_FACE_PREROLL`, and the message says that the pre-roll **delivered no frame**: nobody measured the absence of a face.
- **A `getToken` of your own that hangs when minting the token again** (it expired, or a 401 asks for another) has no SDK deadline: the provider is yours. With `tokenUrl`, on the other hand, the SDK cuts that request at 15 s. The token is minted at the start, in the position check; it is assumed to last the whole job (a 3,600 s JWT does today). If it is requested again half-way, whatever it takes is added to the step's deadline, and only the `signal` gets out of a hang.
- **The transport's 15 s only bound until the response headers arrive.** Neither reading the body nor obtaining the authentication headers (a `getToken` of your own included) has a deadline. It is the same live.
- **The `cancel` of the own `sending` closes whatever is open on the position, not a `captureId`**. If between the guard's query and that `cancel` the own attempt expired and another capture opened the position, the `cancel` would close the other one. It is a narrow race; the SDK cannot close it.
- **With the position reservation, a replay in progress is not protected from someone else's discard**. The processor's session is deferred, so another capture of the same position gets `POSITION_RESERVED`; if the person confirms and that capture is repeated with `discardPending: true`, the Engine closes the processor's as discarded (`discarded_by_user`), also if it is already in `processing`, and that `captureId` can no longer be processed. What the replay sees then depends on the moment: a later packet gets `CAPTURE_DISCARDED` (`E_CAPTURE_DISCARDED`).
- An iterable that ends empty, inside the pre-roll, with a step open or not started: `E_FRAMES_ENDED_EARLY`. Closing a step requires a frame at `endMediaMs` or later; the recording's 2 s post-roll guarantees it.

The errors, one by one and what to do with each: [§7.6](#76--replay-errors).

## 6 · Step data

`describeStep(step, { lang })` returns what the Engine says about a step, **with no per-type rule**: `minSeconds`,
`maxSeconds` (or `null`), `responseClock` (`'paused'`, `'running'` or another value, **uninterpreted**), `deliveryMode`, the
first readable text for `lang` with its `mediaPid` (and `lang` is the language **found**, not the one requested: the exact
tag is looked for, then its primary subtag and then `en`, each one in **all** of the step's media, and if not, the
first text of the first), all the texts (`texts`), the http(s) `assets`, the phases, the rounds, the bar's bands
(`bands`, from `delivery.arc`, with the colours as the Engine gives them) and `unknown`: what the Engine does **not** say
— `'duration'` when there is neither a minimum nor a maximum, `'text'` with no readable text, `'responseClock'` with no
`response_clock`, and `'bands'` only when `delivery.arc` arrives with no valid band (with no `arc`, `bands` is `null` and
it does not appear here). `description` is not returned: it is catalogue authoring text.

**Why the SDK does not carry a per-type table.** Two protocols can express the same intent («read the question;
now answer it») with the text in opposite steps, and no datum in the plan tells a silent reading stretch apart from a
neutral baseline; any rule that is right for both families is a per-type table. What is missing from the Engine is
in §8.

**What you decide:** how long a step with no duration lasts, who closes it (a cap, a button or both; `responseClock` is a
datum), which text you show when there are several —and declaring it with its `mediaPid`, which the SDK rejects if it is not the step's
(§3.4, «Saying which media was shown»)—, and what is said in a step with no text. In recording, the manifest notes how
each step was closed (`endedBy`): `run()` records `'timer'` and `end()`, `'gesture'`; the step the end of the source closed (a file or a stream that finished) records `'source'`, whether `run()` or `end()` was waiting on it. The processor does not read it.

**When `responseClock` is `null`** (`unknown` includes it; many step types carry no `response_clock`): the Engine does
not say whether the step is a reading or an answering one. What an integrator does: not infer it from the type's name;
decide it per protocol, with their own knowledge of the content (what `delivery.instructions` says in prose); if they
do not know, treat the step as an answering one with a button to close it and, if it carries `maxSeconds`, that cap;
and declare it as their own decision. The rule «`paused` = reading, otherwise = answering» of the examples only holds
when the datum comes.

**The duration against the Engine.** `stepDurations: 'warn'` (the default) warns `step.duration-below-min` or
`step.duration-above-max` when a step lasts outside `[minSeconds, maxSeconds]`, with 250 ms of tolerance;
`'enforce'` makes `run()` reject a `durationMs` out of range
before opening the step and makes an `end()` before the minimum reject with `E_STEP_DURATION`, leaving the step open (call
`end()` again when `stepTiming().minReached` is `true`). Past the maximum, at `end()` it is always just a warning:
closing the step is yours. With no minimum and no maximum nothing is checked; an end of `0` (or one that is not a positive number)
counts as absent, and a minimum greater than the maximum is treated as if there were neither.
`session.stepTiming()` gives, on demand and with no clock of its own, `{ order, elapsedMs, minMs, maxMs, minReached, maxReached, remainingMs }` of the open step (in recording, in media time), or `null` with no step
open, with the session already failed or closed, or with a `stream`/`video` source that has already ended: it is what paints a
countdown or enables a button. Three things worth knowing:
- **The duration warnings come out by default**, and they do not change what is sent.
- **The `end()` warnings come out with the step already closed.** An `end()` called from your `onWarning` gets
  `E_STEP_SEQUENCE` (the step is no longer open), and a `run()` that would be rejected anyway (out of order, session closed)
  gives that error, not `E_STEP_DURATION`. ⚠️ An `abort()` called inside `onWarning` at that moment makes the `end()`
  in progress **resolve without having sent anything**: it happens with any warning that comes out with the step already closed
  (`frames.noPose`, for example), not only with these (§7.4).
- **With a `stream`/`video` source that ended half-way through a step** (the file ran out), `'enforce'` drops to `'warn'`
  on that `end()`: there is nothing left to wait for, so the step closes and the warning says it fell short.

How long each step **really** lasted is said by `SessionReport.steps` (`{ order, startedMs, endedMs, durationMs }`).

**The text the person reads comes in `plan.steps[].media[].body`**, with one key per language (`describeStep` gives it in
`text` and `texts`).

Whether the step expects the person to speak is told by `PlanStep.expectsSpeech` (`'yes'`, `'no'`, `'any'` or `null`, a
string exactly as the Engine sends it; `describeStep` copies it to `StepFacts.expectsSpeech`), and
`PlanStep.presentationSeconds` carries the step's presentation seconds (or `null`). In a live capture the SDK warns if
there are `'yes'` steps and transcription is off (`transcription.off-on-voice-step`) or `transcribeSteps` leaves them out
(`transcribeSteps.excludes-voice-step`).

⚠️ Do not supply the text of question steps yourself: the catalogue declares it in `media[].body` (there is no
`plan.prompt`), and whoever designs the protocol can change it without touching your code.

The same with the durations: `minTimeSeconds` and `maxTimeSeconds` carry the answer window the catalogue declares
for each step, and `delivery` (an object, `StepDelivery`) carries `response_clock`. `null` at one end means that end
does not apply, never that it is `0`.
Checking it is the SDK's (`stepDurations`, above); **closing** the step is still yours: with `start()`/`end()`/`run()`
you decide when, and `describeStep(step)` gives you `maxSeconds` and the clock.

**Measurement, with no manual steps.** A protocol with `interpreted: false` (Measurement) is captured like any other.
The SDK reads `interpreted` from `GET /user-protocols/{up}` before opening the session and, if it is `false`, **sends
no taxonomy** and **asks for no analysis**: it reads the HCIs from the results and `stop()` ends `complete`, with
`interpretation: null`. In the recording mode it writes it in the manifest (`interpreted: false`, with
`triggerAnalysis: false`), and the processor's replay does the same without asking. If the Engine does not give
`interpreted` and `/analyze` answers 409 `PROTOCOL_NOT_ANALYSED`, the session ends `complete` too. The client's
configuration still requires a `taxonomy.contextId`, though Measurement does not send it. `triggerAnalysis: false`
still serves to skip the analysis of a protocol that is interpreted. When it applies, the `protocol.not-interpreted`
warning arrives once. `client.analyze()` on such a protocol still throws `ProtocolConflictError` with
`PROTOCOL_NOT_ANALYSED`: there is nothing to analyse.

**What the SDK does not do with a plan** (so that nobody looks for it): `flowMode: 'free'` is not run, `captureProtocol`
throws `FlowUnsupportedError` (`E_FLOW_UNSUPPORTED`); `mechanic.instructions`
is not read (`getPlan` does not copy it); a cyclic step's phases (`phases`, `rounds`) are returned as data and **are not
driven**: the choreography of phases is yours; and there is no concept of interruption (no API, no type, no event): what
there is is closing a step with `start`/`end`, `abort()`, and in recording the declared gaps (`hidden`, `audioGaps`,
`videoGaps`). All four are also in §8.

## 7 · Errors and warnings

There are three families —pipeline failures (§7.1), usage errors (§7.2) and warnings (§7.4)—, and confusing them is half
the problem. `E_CONFLICT` has its own section (§7.3); the codes of the upload, the receiver, the proxy and the
processor are something else (§7.7).

### 7.1 · Pipeline failures (`onError`)

They are objects `{ code, message, recoverable, stepOrder? }`. **`recoverable` is always present.**
Treat it like this: **while the steps are running**, any value other than `true`
means the **capture** is lost (`abort()`). ⚠️ **After capturing, no.** The codes from after
`stop()` (`E_RESULTS_TIMEOUT`, `E_INTERPRETATION_TIMEOUT`, `E_AXES_MISSING` and the other `/analyze` ones)
also arrive with `recoverable: false`, but the Engine already has the take: aborting there would
destroy it. For those, follow the «what to do» column of their row (usually retrying `/analyze` or
recovering results).
Only `E_CONFLICT` also carries two fields: `reason` (the 409's reason, as text) and `conflict` (the
same reason with the rest of the data, typed — see its row below).

| Code | What it really means | What to do |
|---|---|---|
| **`E_AXES_MISSING`** | The interpretation service rejected the analysis with 422 `Missing Circumplex axes`: it was missing one axis of the pair it needs. **If you see it, it is almost certainly that your frames lack `featuresMeta`** — the per-frame block that says how to read the landmarks, without which the Engine cannot compute `arousal`. The SDK always sends it; it can only happen to you with a frame source of your own | **Do not recapture anyone.** The HCIs are computed and stored, so it is enough to call `/analyze` again on the same enrolment. If you use your own `makeSource`, check that every frame carries `featuresMeta` |
| `E_NARRATIVE_REJECTED` | 422 because of an invalid `narrativeVoice` / `narrativeDepth`. The Engine accepts them with a 200 and the interpretation service rejects them **after** the capture | Recoverable without recapturing: fix it with `PATCH /users` (`narrativeVoice: second\|third`, `narrativeDepth: standard\|professional`) and call `/analyze` again |
| `E_TAXONOMY_REJECTED` | A 422 from `/analyze` that does not fit the ones above. Two cases, and the message says which: **a taxonomy-scope `detail`** (`Unknown context: …`, `Unknown subcontext: …` or `Subcontext '…' does not belong to context '…'`), or **a `detail` this SDK does not know**, and then it asserts no cause | ⚠️ **Scope: there are two causes with the same text, and they call for opposite fixes.** The interpretation service resolves the ids **per tenant** («unknown (or not visible)»). If the id is **wrong** for the protocol, the taxonomy is frozen at capture time and the position has to be recaptured. If the id is **valid but your tenant does not see it** (it lacks the permission) or it is not linked to that context, it is fixed in the interpretation service **without recapturing**, and `/analyze` on the same enrolment works afterwards. Before recording anyone again, compare the id with the taxonomy the protocol was made for and, if it is right, ask Neurologyca to check whether your tenant sees it. ⚠️ **The ids are not validated before capturing** (the Engine has no `GET /taxonomy/*`), so **a typo in an id arrives here**, after the capture. Unknown `detail`: read the `detail`, which is the only reliable description; the HCIs are already stored, so fix what it names and call `/analyze` again **before** deciding to recapture |
| `E_TENANT_UNKNOWN` | 422 `Unknown tenant`: the interpretation service does not have your tenant active (it happens with a freshly created tenant). A 422 here means the credential **was** accepted: the sister 403, `Tenant not permitted for this credential`, is the credential one | **Do not recapture.** It is neither the capture nor the taxonomy: Neurologyca has to create or activate the tenant in the interpretation service. Once it exists, call `/analyze` again on the same enrolment |
| `E_ANALYSIS_FAILED` | The analysis came back with `metadata.status: "failed"`: the synthesis node did not run. **HTTP 200 with 127 characters of English template** | **Do not show it as a result.** The `warnings` field at the root of the payload carries the reason. The HCIs are still valid |
| `E_FRAMES_DISCARDED` | `kpi_source=frames_discarded`: The interpretation service threw away all the frames and analysed from aggregates. A 200 response | Almost always the number of landmarks. Check the kodec version: **478** are expected (468 face + 10 iris) and with 468 the Engine answers 202 to everything and the session never closes |
| `E_STEP_LOST` | A step's `Final` died with no way of knowing whether the server marked it. **It is not retried, on purpose**: a late packet on a session already complete creates a zombie session that makes the pair unusable | The session is lost. Wait for the sweep to free it (**~5 min**, marked `abandoned`) and retry |
| `E_UPLOAD_FAILED` | A partial batch did not arrive: it exhausted its retries on network failures or 5xx (3 attempts, a 30 s cap; also when every attempt ran past `requestTimeoutMs`), or the server refused it with a 4xx, which is final **on the first attempt** — e.g. a **413** from a proxy whose body cap is smaller than the packet (§2.1, «Where to host the proxy») | The session is left invalid. Retry when the pair is freed |
| `E_CAPTURE_LOST` | **In a protocol capture, only with `{ type: 'webcam' }`** (a baseline is different: see below). The **camera's video track ended** (kodec's `track-ended`) with the session alive: camera disconnected or permission withdrawn. With `{ type: 'stream' }` or `{ type: 'video' }` it is not emitted: the track ending is the end of the file, the open step closes normally and what fails is the **next** `start()`, with `SessionInvalidError` (§3.4, «Capturing from a video file», point 6). `recoverable: false`; it carries `stepOrder` if a step was open at that instant and goes without it if not. **It invalidates the session even if no step was open**: a dead track cannot capture the next one — **unless the last step has already closed its gate**: then there is nothing left to lose, it is ignored and only counted in `SessionReport.codecErrors`. An **audio** track that ends does not give it (the biometrics go on; it is counted in `codecErrors`). **Nor while the capture is starting**, until it opens its session in the Engine (first frame and transcription included): the capture does not exist yet, and the startup fails once with `CaptureStartError` (`'source'`/`'error'`); if the SDK opened the microphone of the same device, its audio `track-ended` still warns as `codec.error` and counts. **In a baseline** (`captureBaseline`), with `{ type: 'webcam' }` **and** `{ type: 'stream' }`: if the video track ends (kodec's `track-ended`) or is found `ended` (the SDK reads its state every 250 ms and once more as the window closes: a `track.stop()` of the page fires no event), from the first frame until the window closes, the promise rejects at once with `CaptureLostError` (`detectedBy`) and **the Final is not sent**; a stream ending is no longer the end of the source there (use `{ type: 'video' }` for that). A `muted` track or a live one with no frames does not cut (the `no-frames` flag rises); an audio track that ends does not cut and is counted in `codecErrors`; once the Final is handed over nothing cuts | The capture is incomplete: **do not take it as good**. Call `abort()` (it cancels the position when it is safe) and repeat when there is a camera. In a baseline there is nothing to call: capture it again when there is a camera |
| `E_RECORDING_LOST` | Recording mode: the recording was lost with the session alive — the camera's **video** track ended (an audio one does not: see `recording.audio-lost` in §7.4), the recorder failed or the device could not store a chunk. `recoverable: false`. It is not emitted when the loss is caused by your own `abort()`. Nothing is delivered. `onError` arrives **when the clean-up starts**, not when it ends: the chunks are deleted afterwards, and when `result` rejects they are already deleted | Call `abort()` (it releases the reservation if there was one) and repeat the recording |
| `E_PROCESSING` | The Engine reported a processing error over the SSE | The session is invalidated. Partial results are emitted anyway if some attempt managed to complete |
| `E_RESULTS_TIMEOUT` | `outcomeDeadlineMs` (240 s by default) passed since the last `Final` without a completed attempt appearing. **It is not a loss**: the Engine accepted the capture and is still processing it, and in long captures it is normal (see «Long captures» in §3.4). A capture given up for lost can arrive whole hours later | **Do not recapture**: you would spend another position and the measurement is already in the Engine. Recover it later with `client.retrieveResults(userProtocolId, protocolMechanicId)` —or `admin.getResults` from your backend—, so **store those two ids outside the tab**: without them, closing it does lose the measurement. For long captures, raise `outcomeDeadlineMs` |
| `E_RESULTS_EMPTY` | The attempt completed and `/results` stayed empty | This is a real failure. Store the pair and report it |
| `E_RESULTS_FORBIDDEN` | `GET /results` answered a 403 the SDK recognises: the Engine's `CAPTURE_TOKEN_SCOPE` (this token may not read results, or it is a capture token outside its scope) or your proxy's `E_ROUTE_CLOSED`. `recoverable: false` and **it is not retried**: no new read fixes a token that may not read. Any other 403 (your proxy's `E_FORBIDDEN`, an unknown body) is still a failed read, re-read until the deadline (`E_HTTP`). The session goes on as without results: with `triggerAnalysis: false` it ends `timeout`; otherwise it still waits for the interpretation and ends `timeout` | The capture reached the Engine. Pass `captureProtocol({ results: 'skip' })` with this token and read the results from your backend (`admin.getResults`) |
| `E_INTERPRETATION_TIMEOUT` | There were HCIs but no interpretation: the Engine's event did not arrive (or the stream went quiet, with `interpretation: 'stream'`) and `/analyze` did not give it | Show the HCIs. Retry `/analyze` from your backend later |
| `E_ANALYSIS_IN_PROGRESS` | There were HCIs and the Engine was still generating the interpretation (`202 ANALYSIS_IN_PROGRESS`) when `analyzeTimeoutMs` ran out. `recoverable: true`: **it is not a loss** | Show the HCIs and read the interpretation later with `client.analyze()` (look at `inProgress`) or from your backend with `admin.analyze()` |
| `E_HTTP` | `GET /results` failed repeatedly at the transport level | Almost always the proxy or the network. Check §3.3 |
| `E_MEDIA_UNKNOWN`, `E_STEP_SEQUENCE` | Only with `stepOrder: 'any'` (§3.7): the Engine rejected with a 400 the media, or the step, of a step that was already closed. `stepOrder` says which. While the step is open the same errors are thrown from its `end()`, those of the closing step reject `stop()`, and with `'strict'` they are always thrown from `end()` (§7.2) | The plan and the Engine do not match: it is an integration error. Do `abort()`, fix it and repeat the capture |
| `E_CONFLICT` | *(This row describes the `E_CONFLICT` that arrives through `onError`, place 2 of §7.3. The exceptions of `captureProtocol` and of `client.analyze()` are read the same way, `e.reason` and `e.conflict.<field>`: §7.3.)* The Engine rejected the write **half-way through a capture** with a 409 and said why, in `error.reason` (or, the same, `error.conflict.reason`): `SESSION_ABANDONED` (restart the mechanic from step 1; `conflict.expected` says from where) · `POSITION_ALREADY_COMPLETED` (**do not recapture**: call `/analyze` again, and go to `conflict.goToPosition`) · `MECHANIC_EXPIRED` (unrecoverable; go to `conflict.goToPosition` **if it carries one**: it may arrive `null`. If `conflict.earliestAt` is also `null`, no actionable field is left: it happens when the mechanic that just expired was the protocol's last one, or when every position still ahead is also outside its own window right now. It is a real state of the protocol —«no step is available right now, there is no capture action to offer»—, not a failure) · `MECHANIC_NOT_YET_AVAILABLE` (retry at `conflict.earliestAt`, **which is already a parsed `Date` — not a string to convert back**) · `MUST_START_AT_FIRST_POSITION` (capture first the one at `conflict.goToPosition` — **at once, it is not a retry**) · `PROTOCOL_DEPRECATED` (the protocol was retired half-way through its life cycle. Terminal: do not retry this session, start the `published` protocol that replaces it) | Branch **first by `reason`, never by `expired`**: the reasons in the left-hand cell already say what to do. For the three calendar reasons (`MECHANIC_EXPIRED`, `MECHANIC_NOT_YET_AVAILABLE`, `MUST_START_AT_FIRST_POSITION`) the Engine's rule agrees: branch **by which field comes filled in** —if `goTo` is not `null`, continue there; otherwise retry at `earliestAt`; if both are `null`, nothing is capturable right now—. `MUST_START_AT_FIRST_POSITION` always carries `expired: false`, with `goTo` filled in and `earliestAt: null`. Do not extend that rule to `POSITION_ALREADY_COMPLETED`: that reason uses `nextPosition`, and navigating without calling `/analyze` again first would be a mistake. `conflict.expired === null` means the server did not send it (it is what `POSITION_ALREADY_COMPLETED` carries); it is not a `false`. ⚠️ **`recoverable` is always `false` here**, for every reason and for one this SDK does not recognise: the session of THIS capture is already lost (the same criterion as `E_STEP_LOST`, which is also `false` even though a retry at ~5 min usually works). The guidance on what to do next lives in `reason`, not in `recoverable`. `conflict.raw` carries the whole 409 body, in case the Engine adds a field this SDK does not read yet. Nothing here retries on its own: restarting a mechanic puts a person in front of the camera again |

The codes **`E_AUTH`, `E_NETWORK` and `E_STREAM` no longer exist**: they were declared and nobody emitted
them, so an integrator could write a branch that would never run.

### 7.2 · Usage errors

They are exceptions, not session failures: nothing has broken and the caller can correct it. All of them inherit from
`ProtocolUsageError`, so they can be told apart with `instanceof` as well as by `code`.

⚠️ **«Synchronous» is not the property that unites them — only ONE really is, and only along one path.**
Most of them arrive as a **promise rejection**: `CadenceError`, `SessionDirtyError`,
`FlowUnsupportedError` and `TaxonomyInvalidError` come out of `createProtocolSession`/`captureProtocol`,
which is `async`; `AnalysisFailedError` comes out of a different `async` method, **`client.analyze()`**
— its own row, three paragraphs below, already says so.
`BaselineRequestError` comes out of a THIRD `async` method,
**`client.captureBaseline()`** — its guard against a second concurrent capture of the same user
runs BEFORE any `await` inside the function, so two calls in a row in the same tick
never race each other; that does not make it truly synchronous, only deterministic — it is still, like
the others, a promise rejection.
The three paths end the same way: without `await` (or `.catch()`) around the call, a
`try { … } catch` catches nothing, just like the conflict exception of §7.3. The only
genuinely synchronous case is `StepSequenceError`, and only when it arrives through `s.step(order).start()` —
deliberately NOT `async` so that a wrong order reaches a `click` with no `await`
; called instead as `.end()` or `.run()`, the
same `StepSequenceError` —and `EmptyStepError`, which is never synchronous— are a rejection again. What
really unites them, synchronous or not: they arrive **directly at the caller**, never through `onError`,
except a 400 of the Engine on a step already closed with `stepOrder: 'any'` (§3.7).

| Class | `code` | When |
|---|---|---|
| `TaxonomyInvalidError` | `E_TAXONOMY_INVALID` | There is a `situationId` with no `hciId`. It is checked **before** opening the camera. A typo in an id is not detected here: it arrives after the capture, as `E_TAXONOMY_REJECTED` (§7.1) |
| `SessionDirtyError` | `E_SESSION_DIRTY` | The pair has an unclosed session, or there is already a capture in flight on this page. **No option skips the check**; over an attempt in `processing`, a new `captureId` on every page load is what avoids it (§3.4, «Reloading the page») |
| `CadenceError` | `E_CADENCE_BLOCKED` / `E_CADENCE_UNKNOWN` | The position is not due yet. It carries `availableAt` as a field to paint the countdown. It is skipped —on your own responsibility— with `dangerouslyIgnoreCadence` |
| `PlanIncompleteError` | `E_PLAN_INCOMPLETE` | Closing was requested with steps not captured |
| `StepSequenceError` | `E_STEP_SEQUENCE` | A step out of order |
| `StepDurationError` | `E_STEP_DURATION` | Only with `stepDurations: 'enforce'` (`SDK-OPTIONS.md` §1.13), live and in recording. A `run({ durationMs })` outside the Engine's `[minTimeSeconds, maxTimeSeconds]` rejects **before opening the step**; an `end()` below the minimum rejects **with the step still open**: call `end()` again when `session.stepTiming().minReached` is `true`. On `end()`, past the maximum it is never an error, only the `step.duration-above-max` warning (with `'enforce'`, a `run({ durationMs })` above the maximum is one, before opening). With a `stream`/`video` source that has already ended it never fires (there is nothing left to wait for). A `run()` that would be rejected anyway (out of order, session closed) gives that error, not this one |
| `FlowUnsupportedError` | `E_FLOW_UNSUPPORTED` | The mechanic's `flowMode` is not supported |
| `EmptyStepError` | `E_EMPTY_STEP` | A step closed without a single frame. Almost unreachable in a baseline: its frames without a face are sent, and the Engine judges the attempt (`invalid`) |
| `CaptureStartError` | `E_CAPTURE` | The camera was granted but kodec produced no usable frame. That is how it is told apart from a denied `getUserMedia`, which arrives as the browser's `DOMException`. With `{ type: 'video', el }` it throws **in less than a second** if the `<video>` is still paused, or has already ended, and says so: start it with `play()` **inside `onStarted`**. It always carries `stage` and `reason`: `'face-model'` (`'timeout'`: `startup.timeouts.vision.totalMs` ran out; `'error'`: the load failed), `'first-frame'` (`'timeout'`: 15 s with no frame) or `'source'` (`'paused'` or `'metadata'`: the `<video>`; `'error'`: kodec refused to start with that source, for example without a video track, or the source had already ended: a `stream` whose video track was stopped or whose device went away, or a `<video>` that has ended, fails before loading anything with «the capture source has already ended: pass a live stream or a video that is still playing»; a webcam whose picture stops while the capture is starting, before it opens its session in the Engine (also with a first frame already seen, or while transcription starts, without waiting for the speech model to finish loading), fails with «the camera stopped sending video while the capture was starting: check that no other app is using it and try again», with no `E_CAPTURE_LOST` and no `invalidated` (in a baseline, with a webcam or a stream, a video track that ends before the first frame fails at once, `'source'`/`'error'`, without waiting out the first-frame wait: with a webcam with this same error, with a stream with «the capture source has already ended: pass a live stream or a video that is still playing»); the SDK never stops the tracks of a stream you pass, so a live one works for one capture after another), and `userMessage`, the message for the person (§3.6) |
| `CaptureAbortedError` | `E_CAPTURE_ABORTED` | You cancelled the capture with `signal` (§3.6), at startup or, in a baseline or a quality watch (`watchQuality`, whose `done` rejects with it), while it was running. `stage` says where it was and `userMessage` carries the `capture.aborted` message. It is not a camera failure: `classifyMediaError` gives `null` |
| `CaptureLostError` | `E_CAPTURE_LOST` | The camera was lost while the capture was running, or (in a quality watch) the face analysis stopped working: `detectedBy` is `'track-ended'` (its video track ended), `'track-state'` (its state says the picture stopped) or `'codec-failed'` (only in a quality watch: kodec's face analysis stopped working and could not be recovered). `classifyMediaError` gives `'camera-lost'`. It has no `messageKey` or `userMessage`: what the person reads is yours |
| `CaptureQualityError` | `E_CAPTURE_QUALITY` | The capture was cut because a quality flag stayed raised, as you asked with `stopOn`: `flag` says which and `ms` for how long. It is not a camera failure: `classifyMediaError` gives `null`. It has no `messageKey` or `userMessage` |
| `UnknownOptionError` | `E_UNKNOWN_OPTION` | `createProtocolClient` or `createRecordingClient` received a key they do not have (it throws when the client is built; if it belongs to each capture, like `signal`, the message says it goes in `captureProtocol`), or `captureProtocol` received an option it does not have, **or an option it does have with an invalid value**: a `captureId` that is not a uuid, a `durationMs` out of range. It throws **before** touching the camera, the SSE or the network. If the option belongs to the client —`fps`, `batchMs`, `transcribe`…—, the message says it goes in `createProtocolClient`. Also `step(n).start()` and `step(n).run()`: `start()` throws on the spot, `run()` rejects. A `mediaId` there says it is called `mediaPid` |
| `MediaUnknownError` | `E_MEDIA_UNKNOWN` | The `mediaPid` of `step(n).start()`/`run()` is not that step's (neither from its `media[]` nor from its `phases[]`), or is not a text. It throws **before** moving anything: the step stays open to a correct `start()`. The message carries the pids it would have accepted. It also arrives at `end()` if the Engine itself rejects the pid with a 400 `KPN-EMO-MEDIA` —the plan and its catalogue do not match—, instead of an `E_UPLOAD_FAILED` with no clue. ⚠️ **That second case cannot be recovered**: the step is already closed and cannot be reopened, and the session is left invalid. Do `abort()` and repeat the capture. See §3.4, «Saying which media was shown» |
| `SessionInvalidError` | `E_SESSION_INVALID` | You asked to open a step (`step(n).start()`/`run()`) on a session that already failed: a 400 the Engine rejected, a conflict, a lost or failed upload, the lost camera (`E_CAPTURE_LOST`) or a `stream`/`video` source that has already ended (the file ran out: there is nothing more to capture). Opening it would send frames the Engine cannot complete and, on the last step, a `Final` that would bill. It throws **before** moving anything. The message names the original cause. The way out is `abort()`: until then this pair stays locked on this page |
| `RecorderUnsupportedError` | `E_RECORDER_UNSUPPORTED` | Recording mode: the browser cannot record H.264 in MP4, the only thing the processor accepts (desktop Firefox only gives WebM). It arrives when the session is created, before any call to the Engine, the orientation, the camera and the reservation. Also if the browser accepts the format but its `MediaRecorder` refuses on creation (after the camera): then it carries the browser's error in `cause`. Offer live mode or another browser (Chrome, Edge, Safari); there is no possible retry |
| `RecordingLostError` | `E_RECORDING_LOST` | Recording mode: the track ended, the recorder failed or the session was aborted. Nothing is delivered. Call `abort()` if it was not called, and repeat the recording |
| `StorageFullError` | `E_STORAGE_FULL` | Recording mode: the device has no room in IndexedDB. Free space and repeat |
| `CaptureIdInUseError` | `E_CAPTURE_ID_IN_USE` | Recording mode: you passed a `captureId` that already has a recording (or chunks of one) stored in this browser, uploaded or not. It is refused **before** asking for the camera (no permission, no preview, no request to rotate the phone) and before reserving anything, and without touching what is stored, because recording over it would mix the two. Use a new `captureId`. If `listPendingRecordings()` returns that capture, upload it or call its `release()` to discard the local copy (`abandonUpload` touches nothing local). Stray chunks with no recording expire after 72 hours |
| `AnalysisFailedError` | `E_ANALYSIS_FAILED` | `client.analyze()` received a failed analysis. It carries `raw` with the whole response |
| `BaselineRequestError` | `E_BASELINE_REQUEST` | Thrown by `client.captureBaseline()`, never by `captureProtocol`. **Before** opening the camera: a `durationMs` outside `[1 000, 60 000]` or that is not an integer, a `stopOn` duration that is not a finite number > 0 or a `stopOn` with `qualityFlags: false`, or an empty `userId`. **During** the upload, the server rejects it for reasons that are not all the same — some fail at the first attempt because they are deterministic (a `userId` that does not exist in this tenant, almost always an internal id where the `external_id` belonged, the same value that is sent as `user` in `POST /user-protocols`; empty frames or a malformed `kpnfile`; the catalogue with no baseline protocol configured), others only after exhausting their retries (a 5xx or a transient network failure). A **second** `client.captureBaseline()` for the **same `userId`** while the first is still in flight on this page also throws this: the server resolves the open baseline capture by `app_user` alone, so two at once get mixed into a single session |
| `BaselineIncompleteError` | `E_BASELINE_INCOMPLETE` | **Every request went well and still there is no baseline.** The Engine only computes it if it received the whole sequence of packets; if one is missing it answers `202` anyway and computes nothing. The `Final` reports it and this is thrown instead of resolving as if it had gone well. `missingOrders` carries the `order`s that did not arrive, or `null` when the one that detects the gap is the SDK itself —it compares the packets it sent against those the Engine says it expects, which is a case the Engine **cannot** see because it deduces the total from the highest `order` received—. **No retry is possible:** the frames are no longer in memory, the whole capture has to be repeated. `baselineAttemptId` carries the attempt's id, absent when the Engine did not send it |
| `StreamInUseError` | `E_STREAM_IN_USE` | Thrown by `client.openStream()`, synchronously, while a capture of that `userProtocolId` uses this client's stream of it: a handle with a capture listening on it, a capture with its own stream, or the connection of a closed handle still kept for its capture. Call it again once that capture ends (§3.3, «Baseline before the capture») |
| `CalibrationRequestError` | `E_CALIBRATION_REQUEST` | Thrown by `client.calibrateGaze()` **before** opening the camera: its options are malformed (a `gaze` that is not a tracker from `createGazeTracker()`, an `onTarget` that is not a function, `managedBySdk: true` without `onNotice`, a `source` missing or other than `{ type: 'webcam' }` or `{ type: 'stream', stream }`), or a capture or a baseline of this client is running (a capture whose `stop()` rejected with a usage error, such as `E_PLAN_INCOMPLETE`, is still running until its `abort()`). An unknown key is `E_UNKNOWN_OPTION` |
| `CalibrationInProgressError` | `E_CALIBRATION_IN_PROGRESS` | Thrown **before** opening the camera: by `client.calibrateGaze()` while this client is calibrating, or while that gaze tracker is being calibrated (by a `calibrateGaze()` of any client, or by its own `calibrate()` or `recalibrate()`); by `captureProtocol()` while this client is calibrating, or when its `gaze` is being calibrated by a `calibrateGaze()` of any client; by `captureBaseline()` while this client is calibrating. Wait for the calibration to end |
| `QualityWatchRequestError` | `E_QUALITY_WATCH_REQUEST` | Thrown by `client.watchQuality()` **before** opening the camera: its options are malformed (a `source` missing or other than `{ type: 'webcam' }` or `{ type: 'stream', stream }`, a callback that is not a function, neither `onQualityFlags` nor `onQualityValues`, or `qualityFlags: false`), or a capture or a baseline of this client is running. An unknown key (including `stopOn`: a watch cuts nothing) is `E_UNKNOWN_OPTION` |
| `QualityWatchInProgressError` | `E_QUALITY_WATCH_IN_PROGRESS` | Thrown **before** opening the camera: by `client.watchQuality()` while another watch of this client runs, and by `captureProtocol()`, `captureBaseline()` and `calibrateGaze()` while this client is watching quality. Stop the watch first |

⚠️ **`AnalysisFailedError` is not the only exception of `client.analyze()` — there are another
TWO, and neither of them extends `ProtocolUsageError`** (unlike the twenty-seven above):

| Class | `code` | When |
|---|---|---|
| `ProtocolConflictError` | `E_CONFLICT` | The Engine answered with a recognised 409 (one of the `CONFLICT_REASONS`: the eleven in the table of §7.3). The same class, and the same shape, that `captureProtocol`'s preflight throws; it needs no camera at all: see §7.3, place 3 |
| `HttpError` | — (`status` instead of `code`) | Any other non-2xx that fits no recognised conflict. It carries `status` and `body` with the raw response |

Call `client.analyze()` inside a `try/catch` (or with `.catch()`): the method can reject.

### 7.3 · `E_CONFLICT`: a single shape

A 409 from the Engine arrives **with a single shape**, thrown or received, and it is always read the same way: `e.code`
(`'E_CONFLICT'`), `e.reason` (the reason; the same value is in `e.conflict.reason`) and `e.conflict.<field>`, of type
`ConflictDetail`: `expired`, `goToPosition`, `earliestAt`, `expected`, `rule`, `hint`, `holder`, `captureId`,
`capturedAt`, `latestAnalysedAt` and `raw` (the whole 409 body). A field the Engine did not send is `null`, never
`false`. `recoverable` is always `false`: the session of **this** capture is already lost, and what to do next is said by
`reason`, not by `recoverable`.

It arrives through three places, all with that same shape:

1. **`ProtocolConflictError`, thrown by `captureProtocol`**, when `postContext`/`patchQuery` fail with a 409: **step 7**
   of the opening, that is, **AFTER** the camera and kodec are already running
   (step 5) and the SSE is already open (step 6), **never before**. `captureProtocol` is `async`: it is a **promise
   rejection** —without `await` (or `.catch()`) around the call, a `try { … } catch` catches nothing—, like
   most of §7.2. Catch it with `instanceof`.
2. **The pipeline error, through `onError`**: `{ code: 'E_CONFLICT', message, recoverable, stepOrder?, reason, conflict }`
   (its row in §7.1). **`stepOrder` is present when it happens HALF-WAY THROUGH A CAPTURE** (a batch of frames rejected
   with a 409), but **not always**: the same shape also arrives **WHEN THE SESSION CLOSES**, when `stop()` retries
   `/analyze` on its own and the Engine answers 409, and there there is no step to attribute it to. Do not treat it as
   if it always came. On this path, the only reason `/analyze` builds by itself is `PROTOCOL_DEPRECATED`; the SDK
   treats the others the same, in case they arrive.
3. **`ProtocolConflictError`, thrown by `client.analyze()`** for a recognised 409; any other
   non-2xx is `HttpError` (§7.2). **No camera is needed**: `client.analyze()` asks for a position's interpretation,
   also of a session that ended long ago. That is why it never carries `stepOrder`. Like number 1, it is a promise
   rejection.

Numbers 1 and 3 never arrive through `onError`: only if you catch the exception of the method that throws them.

**What to do with each `reason`** (branch **first by `reason`, never by `expired`**; the detail of each one, with
its sources, in the `E_CONFLICT` row of §7.1):

| `reason` | What to do |
|---|---|
| `SESSION_ABANDONED` | Restart the mechanic from step 1; `conflict.expected` says from where. What was sent is discarded |
| `POSITION_ALREADY_COMPLETED` | **Do not recapture**: call `/analyze` again if what was missing was the analysis, and go to `conflict.goToPosition` |
| `MECHANIC_EXPIRED` | Unrecoverable. Go to `conflict.goToPosition` if it carries one; if `goToPosition` and `earliestAt` are both `null`, nothing is capturable right now in this protocol |
| `MECHANIC_NOT_YET_AVAILABLE` | Retry at `conflict.earliestAt` (it is already a parsed `Date`) |
| `MUST_START_AT_FIRST_POSITION` | Capture first the one at `conflict.goToPosition`, at once: it is not a retry |
| `PROTOCOL_DEPRECATED` | Terminal: start the `published` protocol that replaces it |
| `POSITION_RESERVED` | A recording (or, in recording, any attempt) holds the position: ask the person (`startOrAsk`, §4.2) and, only with their yes, repeat with `discardPending: true` (below) |
| `CAPTURE_DISCARDED` | The recording was discarded: it cannot be processed (§7.6) |
| `CAPTURE_OUT_OF_ORDER` | A later session has already been computed: do not retry (§7.6) |
| `CAPTURE_CANCELLED` | Recording mode only: the end notice of a recording whose reservation had already been cancelled (or closed as `CAPTURE_OUT_OF_ORDER`). It reserves nothing and is not retried; the SDK says so with `recording.end-notice-failed` and delivers the recording anyway (processing it reserves again) |
| `ATTEMPT_COMPLETE` | The previous attempt was already complete and is still being computed (the Engine refuses a restart over it). In a live capture it ends with `E_CONFLICT`: the packet is not resent and nothing is cancelled (`replayRecording` throws it as a `ProtocolConflictError` with `reason: 'ATTEMPT_COMPLETE'`, without translating it into a replay error of its own). Tell the person it was already finished and read the results of that attempt when it is done; do not retry the capture. `conflict.raw.stepsDeclared` carries the steps the attempt declared |
| `PROTOCOL_NOT_ANALYSED` | `/analyze` on a protocol that is not interpreted (Measurement, `interpreted: false`): the HCIs already arrived; what is missing is an interpretation. The SDK does not call `/analyze` when the Engine says `interpreted: false`, and if it arrives anyway (an Engine without `interpreted`), the session ends `complete`: it is the normal end (§6) |
| any other | It arrives raw, with the `conflict.unknown-reason` warning (§7.4): look at `conflict.raw` |

Nothing here retries on its own: restarting a mechanic puts a person in front of the camera again.

**The same thing, two views.** The `position.completed` warning and the `POSITION_ALREADY_COMPLETED` reason describe
the same thing: the first is seen **before** trying to capture (state check, §7.4); the second is the 409 that
`POST /context` returns **on writing** if it gets there anyway. If both speak, the 409 has the last word because it
arrived later in time, not because it is "more authoritative" — the warning may have become stale between reading the
state and writing.

⚠️ **The cadence: the client's guard is the only defence.** `CadenceError` is the preflight's guard for the
`timeBetweenSessionsSeconds` clock: it is computed on the client, it avoids switching on the camera, and it is only
skipped with `dangerouslyIgnoreCadence`. The Engine does not enforce that clock: skipping `CadenceError` with
`dangerouslyIgnoreCadence` ahead of time does not produce a 409 `MECHANIC_NOT_YET_AVAILABLE` — it produces a **202**,
creates a session nobody can use, and the position stays locked until a sweep frees it (~5 min). Skipping it only
swaps a clean rejection for a broken session.

**The window reasons can also arrive on `POST /process-kpn-emo`.** The guard fires **just before creating a new
session**, and `/process-kpn-emo` creates a session with a mechanic's first packet (or the first one after an
abandonment): the same point as `POST /context`. `MECHANIC_EXPIRED` arrives in **two** ways (the window closes half-way
through a capture, or a mechanic's first packet arrives late, after its window closed, with no session open yet);
`SESSION_ABANDONED` and `POSITION_ALREADY_COMPLETED` arrive directly. This SDK sends no packet to `/process-kpn-emo`
before `/context` has resolved, so `MECHANIC_NOT_YET_AVAILABLE` and `MUST_START_AT_FIRST_POSITION` are almost always
exhausted at `/context`; seeing them arrive at `/process-kpn-emo` is rare, not impossible (the race between
`/context` approving and the first packet arriving remains).

⚠️ **`protocolNotice` is not read before capturing.** `GET /user-protocols/{up}` may carry a pending life-cycle notice,
and the SDK does not look at it: **the camera opens anyway** and the rejection arrives at the first frame sent to
`/process-kpn-emo` (one of the 409 forms above), instead of before the person's gesture.

And this is how places 1 and 2 look in code — `CONFLICT_REASONS` and `CONFLICT_WARNINGS` so as not to fix the
list by hand, and `ProtocolConflictError` to tell the exception apart with `instanceof`:

```ts runnable
import {
  ProtocolConflictError, CONFLICT_REASONS, CONFLICT_WARNINGS,
  type ConflictReason, type ConflictRule, type ConflictWarning, type ProtocolError,
} from '@neurologyca/capture'

// Place 1: the exception `client.captureProtocol(...)` THROWS when `postContext`/`patchQuery` fail
// with 409 — AFTER the camera and the SSE are up, never before (see §7.3). And `captureProtocol` is
// `async`: this is a PROMISE REJECTION, not a synchronous `throw` — it takes `await` (or `.catch()`)
// for this `try/catch` to catch it. Catch it with `instanceof`, not only by `code`. The
// `throw new ProtocolConflictError(...)` below is ONLY there so this example has something to catch:
// you never build one — `captureProtocol` throws it with the fields the Engine really sent.
try {
  throw new ProtocolConflictError(
    'POSITION_ALREADY_COMPLETED', 'position already completed', null, null, null, null, null, null, {},
  )
} catch (e) {
  if (!(e instanceof ProtocolConflictError)) throw e

  // `e.reason` is `ConflictReason | (string & {})`: the Engine may add a reason tomorrow and this
  // field carries it raw instead of losing it — which is why CONFLICT_REASONS is a list and not a
  // closed enum a new value would break.
  const known: ConflictReason | null =
    (CONFLICT_REASONS as readonly string[]).includes(e.reason) ? (e.reason as ConflictReason) : null
  // Which clock fired the 409 — never for branching: the OpenAPI documents it for debugging only.
  const rule: ConflictRule | (string & {}) | null = e.conflict.rule

  if (known === 'POSITION_ALREADY_COMPLETED') {
    // Do not recapture: retry /analyze from your backend, or send the person to e.conflict.goToPosition.
  } else if (known === 'MECHANIC_NOT_YET_AVAILABLE' && e.conflict.expired === false) {
    // Retryable: e.conflict.earliestAt is already a parsed Date — do not convert it again as if it were UTC.
  } else if (rule !== null) {
    // only for your debug log
  }
}

// Place 2: the mid-capture one arrives through `onError`, with the same `reason` and `conflict`.
function onError(err: ProtocolError): void {
  if (err.code !== 'E_CONFLICT') return
  const reason = err.reason ?? err.conflict?.reason
  if (reason === 'SESSION_ABANDONED') {
    // Restart the mechanic from err.conflict?.expected — what was sent is discarded.
  }
}

// The `code`s `onWarning` may bring for this same 409 — the whole list, instead of
// hard-coding it in a `switch`.
const conflictWarningCodes: readonly ConflictWarning[] = CONFLICT_WARNINGS
// The `throw` below has real teeth — it is not decoration: if CONFLICT_WARNINGS were ever empty,
// this very block would blow up.
if (conflictWarningCodes.length === 0) throw new Error('CONFLICT_WARNINGS must not be empty')
```

**`POSITION_RESERVED`: a recording holds the position**. It happens when a recording (`mode: 'record'` with `recording.reserve`) reserved the position and is waiting to be processed, or while it is being sent. A **live** capture elsewhere does not cause it: the Engine reuses that session, as always, and this capture's first packet closes it. `captureProtocol` rejects with `ProtocolConflictError` `reason: 'POSITION_RESERVED'`, after letting go of the camera; `error.conflict.holder` says which (the 409's data goes in `conflict`, of type `ConflictDetail`, the same shape as in `onError`): `deferred` (`true`: a recording; live you will not see anything else), `finished` (the recording ended), `receivingPackets` (frames are already reaching it), and `capturedAt` / `recordingEndedAt` when they apply. A field the Engine did not send is `null`, never `false`. **Ask the person**: discarding closes the holder of the position for good. A recording can then no longer be processed (`E_CAPTURE_DISCARDED`); with `mode: 'record'`, the holder can also be a live capture, which is cut off half-way (below). Only if they say yes, repeat the capture with `discardPending: true`. The SDK never sends it on its own. Over an attempt it sees in `processing`, it reaches the Engine (with the option) only when that attempt is another capture's (§3.4, «Reloading the page»); with the same `captureId`, or with none, it rejects with `SessionDirtyError` before reaching it.

```ts
// …
try {
  session = await client.captureProtocol(opts)
} catch (e) {
  if (!(e instanceof ProtocolConflictError) || e.reason !== 'POSITION_RESERVED') throw e
  if (!(await askThePerson(e.conflict.holder))) throw e            // your UI: tell them what is lost and wait for their yes
  session = await client.captureProtocol({ ...opts, discardPending: true })
}
```

That question belongs to your interface. `startOrAsk` (§4.2) is
exactly this block, and resolves `null` when the person says no. A `POSITION_RESERVED` half-way through a capture does not
ask: it is the usual failure.

With `mode: 'record'`, `discardPending` only makes sense with `recording.reserve` (without a reservation it throws `E_UNKNOWN_OPTION`), and there the holder can also be a **live** capture (`holder.deferred: false`): discarding it cuts it off half-way, and its next packet gets a 409 `CAPTURE_DISCARDED`. `CAPTURE_OUT_OF_ORDER` never reaches a live capture: it belongs to the processor (§7.6) and to a recording's reservation.

### 7.4 · Warnings

`onWarning` is not noise, and **this is the complete list** — not a selection. A
warning that is not documented is a warning nobody looks at. Two things about how they arrive:

- **The duration warnings come out by default** (`stepDurations: 'warn'`): `step.duration-below-min` and
  `step.duration-above-max` arrive without you configuring anything (§6).
- ⚠️ **An `abort()` inside your `onWarning`, while an `end()` is in progress, makes that `end()` resolve without
  having sent anything.** It happens with any warning that comes out with the step already closed (the duration ones, `frames.noPose`,
  `frames.noFeaturesMeta`). The session is aborted anyway; what is missing is an error on that `end()` that says so. If your
  `onWarning` can abort, do not read that `end()`'s resolution as «step sent». An `end()` called from
  `onWarning` gets `E_STEP_SEQUENCE`.

**Uploading a recording (`uploadRecording`)**

| `code` | What it is telling you |
|---|---|
| `upload.not-persistent` | The recording you are starting to upload lives only in memory (`RecordingResult.storage: 'memory'`): if the tab closes before the upload finishes, it is lost and cannot be resumed. Ask the person not to close |
| `upload.release-failed` | The recording was uploaded whole, but its local copy could not be deleted. The resolution of `uploadRecording` says so too (`released: false`). The 72-hour sweep deletes it; until then `listPendingRecordings()` may list it again, and uploading it again ends at once without sending anything (the receiver says it is already stored and notified, or answers 410 if the backend already deleted it) |

**Start-up and configuration**

| `code` | What it is telling you |
|---|---|
| `config.insecure-base-url` | The `baseUrl` is not `https:`. In production that sends biometrics in the clear |
| `contract.version` | The Engine announced a contract version other than 2. What follows may not fit |
| `target.inferred` | The SDK deduced an identifier you did not give it explicitly |
| `token.expiresAt` | Your token endpoint returned an expiry that could not be used (or it came in seconds, not in ms) |
| `token.missing` | You created the client without `getToken` and with an absolute `baseUrl` that **is not the page's origin** (or with no page origin to compare it with): no request will carry `Authorization`. It is only right behind a proxy that adds its own token (the one of `@neurologyca/capture-server`); the Engine directly answers 401 to everything. Point `baseUrl` at your proxy (e.g. `/engine`) or pass `getToken`. It does not come out with `credentials: 'include'`, which declares your proxy on another origin (§2.3). It comes out once, when the client is created |
| `quality-watch.close-failed` | Only from `client.watchQuality()`, when its startup fails and closing the watch fails too (a fault of the SDK): the message carries that second error's message. The call still rejects with the startup's own error, which is the one to act on. Once per failed startup |

**Enrolment state**

| `code` | What it is telling you |
|---|---|
| `position.completed` | That position was already completed for this enrolment |
| `session.unknown-state` | There is an attempt in a state this SDK does not recognise. **It is treated as open and capturing is refused** — if the state really is terminal, report it |
| `analysis.out-of-token-scope` | A capture token (`capture-server`'s `captureToken`) may not call `/analyze*`. By default the interpretation arrives anyway, over the Engine's stream; this warning appears only if that event does not arrive in time and the `/analyze` recovery answers 403 (or with `interpretation: 'stream'`, where the closing `Final` asked the Engine nothing: then no interpretation was produced, and the warning says to use `'engine'` with a capture token). The same in a replay with `awaitInterpretation: true` (the default); the processor that waits for the interpretation replays with `awaitInterpretation: false` and calls no `/analyze*`, so it does not appear there. The closing `Final` asked for the interpretation and the Engine runs it on its own; read it with `client.analyze()` and your credential once the job ends `succeeded` with `interpretation: 'ready'` (§5.1, «A processed recording's interpretation»). With a capture token the session ends `complete` with its results. It also appears when your proxy closes `/analyze` to the token (`E_ROUTE_CLOSED`, `participant: true`), with another message: that proxy does not let the page request an interpretation (no packet asks the Engine for one) and it closes `/results` too, so the session ends `timeout` after `E_RESULTS_FORBIDDEN`; the message says to capture with `triggerAnalysis: false` and `results: 'skip'` (§3.7) |
| `interpretation.sse-timeout` | The Engine's end-of-interpretation event did not arrive in time (`analyzeTimeoutMs`, or 120 s if the stream never connected) and the stored one was read with `POST /analyze`. It names the cause: a stream that never connected, one that dropped during the wait (`SessionReport.streamDropsDuringWait`) — check that your proxy forwards `/stream/{userProtocolId}` — or an Engine slower than `analyzeTimeoutMs` |
| `analysis.in-progress` | `POST /analyze` answered `202` with `ANALYSIS_IN_PROGRESS`: the Engine is still generating this session's interpretation. `stop()` waits what the Engine asks (30 s when it does not say) and asks again, within `analyzeTimeoutMs`. Once per `202` |
| `analysis.regenerated` | `POST /analyze` answered `from_cache: false`: it generated a new interpretation because the `Final`'s was not stored. It may have been billed twice |
| `protocol.not-interpreted` | The Engine says the protocol is not interpreted (`interpreted: false`, Measurement): no taxonomy is sent and no analysis asked for, even if you passed `triggerAnalysis: true` or a `taxonomy` on the capture. Once per capture, live and recording. `interpretation` will be `null`: that is expected |
| `baseline.warning` | The user has no baseline, or has an expired one |
| `baseline.framesLost` | Only from `client.captureBaseline()` (§3.3, «The baseline, before any session»). A batch of frames was sent and the server confirmed **fewer** than it carried: the rest are not in the baseline and **nothing retries them**. The Engine can insert half a batch and fail half-way through the transaction, and that count still counts as «received» even though frames are missing inside |
| `context.failed` | `POST /context` or `PATCH /query` failed. ⚠️ If the session had already been created, **the pair may be left dirty**. With a 409 `POSITION_RESERVED` the text is different and the opposite: the Engine neither created nor closed anything, the pair is not dirty and **it must not be invalidated**, because that would close the attempt of whoever holds the position (§7.3) |
| `conflict.unknown-reason` | The Engine returned a 409 with a `reason` this SDK does not know. The error arrives anyway, with the reason **raw**: nothing is lost, but it is worth looking at |
| `conflict.ambiguous-goto` | The 409 carried `nextPosition` **and** `goTo` with different values. `nextPosition` is taken, which is the name the Engine sends |
| `conflict.earliestAt-assumed-utc` | The 409 carried `earliestAt` **with no zone designator** (neither `Z` nor `±hh:mm`). It has been read as UTC, instead of as local time, which is what `new Date()` would have done by default. If you see it, report it |

**During the capture**

| `code` | What it is telling you |
|---|---|
| `frames.landmarkCount` | Frames arrived with a number of landmarks different from the expected one |
| `frames.noPose` | In the baseline, frames with a face were sent without `headPose`; in a capture, frames were discarded for coming without it |
| `frames.malformed` | Baseline frames were not sent: their landmarks and blendshapes were neither a face (478 and 52) nor no face (both empty) — one empty and the other not, or a wrong count such as 468 + 52 |
| `frames.noFeaturesMeta` | Frames from kodec arrived without `featuresMeta` (the block that says how to read the landmarks). **They are not discarded** — the Engine accepts them with 202 —, but without that block it cannot compute `arousal`, and the analysis fails four steps later, at `/analyze`. When it happens, the whole of step 1 fails almost always |
| `backpressure` | Frames were thrown out of the buffer: sending does not keep pace with the capture |
| `step.duration-below-min` | With `stepDurations: 'warn'` (the default). The step lasted less than the Engine's `minTimeSeconds` (with 250 ms of tolerance): an early `end()`, or a short `run({ durationMs })`. The step closed anyway; the data of a step that is too short reaches the interpretation service. It carries `stepOrder`. With `'enforce'` it is the `E_STEP_DURATION` error (§7.2) |
| `step.duration-above-max` | On closing with `end()`, in both `stepDurations` modes; with `run({ durationMs })`, only with `'warn'` (with `'enforce'`, that `run()` rejects with `E_STEP_DURATION` before opening). The step lasted longer than the Engine's `maxTimeSeconds` (with 250 ms of tolerance). Closing the step is yours: the SDK does not close it, it only says so. `session.stepTiming()` gives `remainingMs` to close it in time. It carries `stepOrder` |
| `step.media-undeclared` | The step has more than one media, is not cyclic and which one was shown was not declared: the Engine will not know which question its readings belong to. The message lists the possible pids. It is fixed with `step(n).start({ mediaPid })` (§3.4, «Saying which media was shown») |
| `session.restarted-over-open` | The pair had an attempt still in `sending`. If it is a live capture, the Engine reuses its session for the `/context` and closes it with this capture's first packet: **that attempt is lost**. The position's context is kept: the Engine carries it over to the new session. If it is a **recording** with a current reservation (a reservation, or a recording being sent), the Engine protects it: the `/context` answers `POSITION_RESERVED` and closes nothing, unless the person confirms and you repeat with `discardPending: true` (§7.3). An attempt that has already expired, recording or not, is closed by the Engine at the `/context`. Also over an attempt in `processing` from another capture, with its own message: a live attempt is closed by this capture's first packet; one that is complete and still being computed is kept, and this capture ends with `E_CONFLICT` `ATTEMPT_COMPLETE`; a recording being processed gives `POSITION_RESERVED` at the `/context` (§3.4, «Reloading the page»). Over any open attempt, in `sending` or another capture's in `processing`, every `/cancel` of this capture carries its `captureId` and does not close the previous attempt (same section). |
| `abort.too-late` | Aborting was requested when the last `Final` had already been accepted: the session completes on the server and the interpretation has already been billed — unless the capture was made with `triggerAnalysis: false`, and then the message says so: the interpretation service is not called. **The position is not cancelled**, because there is nothing open to cancel |
| `abort.final-in-flight` | Aborting was requested with the last `Final` still on the network. **It is not cancelled**, on purpose: the SDK's `fetch` was aborted, so nobody can tell whether the server managed to accept it, and cancelling a capture that did arrive would destroy it — with the analysis already billed, unless it was captured with `triggerAnalysis: false`. If it did not arrive, the position stays locked until the Engine's sweep |

**Transcription** — read in this order

| `code` | What it is telling you |
|---|---|
| `stt` | The transcription could not be started. **Look at `blocker`** (§7.5): of the five reasons only `'video-cost-veto'` has an exit made for it, and `'ladder-exhausted'` a destructive one. With `reason: 'timeout'` instead of `blocker` it is not the gate: `startup.timeouts.speech.totalMs` ran out and the capture goes on without speech (§3.6). Both carry `messageKey` and `userMessage` |
| `startup.stalled` | A kodec load is not moving: `stage: 'speech'` (speech, `startup.timeouts.speech.stallMs` without a new byte) or `stage: 'face-model'` (the visual part, `vision.stallMs`), with `subStage`, the stalled sub-stage. It cuts nothing: for speech, the person can wait, cancel or go on without speech; for the visual part, wait, cancel or reload (§3.6). One per stall, with `messageKey` and `userMessage`; none with `stallMs: null` |
| `stt.autodetect` | ⚠️ **The language is NOT fixed.** On short utterances Whisper predicts English and returns the text **translated**, well punctuated and wrong. Nothing fails. Set `TranscribeConfig.language` |
| `stt.mainThread` | ⚠️ **The inference runs on the main thread**, so each turn STALLS the video while it lasts — from 5.4 to 18.4 s. It arrives in **two** cases: the worker did not start (look at `workerBlockedByCsp` and `workerFailedBecause`), or **it started and died half-way through the session** — and in that second case both fields come empty, because they are only filled in if the start-up fails. The message says which. When the gate opened only because of `allowWasmWorker` (WASM, no WebGPU), a worker that does not start no longer falls back to the main thread: there is no transcription (`transcriptionLoad.reason: 'needs-worker'`, `codec.error` with `wasm-needs-worker`); with WebGPU, or with an injected `transformers` module without `transformersUrl`, the fallback stays. On that path, stopping a capture or releasing the models frees the speech model's GPU memory as soon as the inference in progress ends (with `keepPrepared`, what is kept stays loaded until `client.release()`); the page's own memory is not returned until the tab closes, although it does not grow from one capture to the next: on a laptop with an AMD integrated GPU the page stays at about 0.9 GB after the models are released, against about 0.2 GB with a worker |
| `stt.cut` | The transcription was cut **half-way through the session**. The text you receive is incomplete |
| `stt.silent` | No text came out. Start with the `SessionReport`'s `transcription.vad`: the VAD discards ahead of the model |
| `stt.discarded` | ⚠️ **Speech from a step was thrown away.** One per affected step, with its `stepOrder`, as soon as the **first** `transcript-discarded` is attributed to it (by its timestamps, with kodec ≥ 4.1.3; see «How it is attributed» in §3.4). It fires with the first one and not when the step closes because discards arrive after the inference and keep arriving with the step already closed, even after the last one: there is no moment at which the total is final. That is why `cut` carries only the discard that triggered it, `{ reason, spokenMs }` —`spokenMs` is the anti-stuck audio when `reason` is `'anti-stuck'`, `null` if kodec did not say—, never text; the totals are in the `SessionReport`'s `stepsTranscription[].discarded` and `discardedMs`. The anti-stuck guard also triggers it for its step, **and in addition** `stt.speechDiscarded`: this one says which steps lost speech, that one that the anti-stuck guard fired in the session. kodec ≥ 4.1.3 retries the low-confidence 15 s cuts in halves before throwing them away (`retriedSplit`, `recoveredMs`), so what triggers this warning is what could not be saved even split in two. Edge case, only with the clock skewed: a discard with a time can fall on a step that is **not transcribed**. Then the warning fires with that `stepOrder` and the report gives `null` on that step, so the count does not appear there |
| `stt.speechDiscarded` | ⚠️ **Real speech was lost and the transcript looks complete.** kodec's VAD cuts by force every 15 s of voice with no pause and, at the **third** cut in a row, takes that stretch for continuous noise and **discards** it ahead of the model. Since kodec 4.1.2, a cut whose window has voice loudness does not count. If it fires, it is continuous noise with no voice, or `vad.minVoicedRatio: 0`, or a `vad.frameMs` so short that kodec switches that gate off on its own (both bring back the old behaviour). Once per session —and each discarded stretch also triggers `stt.discarded` for its step, once per step—; `cut` carries only `{ reason, discardedAudioMs }`, never text. **There is nothing to retry**. How much was lost is said by the `SessionReport`'s `transcription.discardedAntiStuck` and `transcription.discardedAntiStuckMs`, together with `vad.discardedNoise` |
| `capture.throttled` | The frame rate kodec measures fell to ≤25 % of this session's **own** for 3 windows in a row, with a step open (once per step). Typical cause: a hidden tab or a covered window the browser no longer composites. Cross-check with `SessionReport.hiddenMs` |
| `source.ended` | The `video` or `stream` source **ended** (the `<video>`'s `ended`, or the file's track) **with a step open**, with its `stepOrder`. With `run()` the step has already closed with its frames; with `start()`/`end()` call `end()`. No later step can be captured (§3.4, «Capturing from a video file», points 3 and 6). In the recording mode it arrives the same way, without `stepOrder`: the open step ends at that instant and no other opens («Recording a video or a stream, without a camera»). Not an error |
| `codec.error` | kodec threw an error. Counted by the SDK, because a failure inside the worker moves none of kodec's counters. `no-audio-track` comes out in every session without transcription and is informational (see below the table) |
| `transcribeSteps.unknownType` | You declared `transcribeSteps` with some step type that **does not exist in this session's plan** — the typical typo. It names the type that did not match and the ones the plan does carry. The types that do match **are still transcribed**; the unknown name simply does nothing |
| `transcribeSteps.noMatch` | ⚠️ **None** of the `transcribeSteps` types exists in the plan: no step of the session will be transcribed |
| `transcription.off-on-voice-step` | Live capture with `transcribe` off and a plan with `expectsSpeech: 'yes'` steps (where the person is expected to speak). It names their types: that speech will not be transcribed. A `transcribe` that is on but has no recogniser (none configured, or the device vetoed) does not warn here |
| `transcribeSteps.excludes-voice-step` | `transcribe` is on but `transcribeSteps` leaves out an `expectsSpeech: 'yes'` step. It names their types. `'any'`, `'no'` and `null` do not warn. A `transcribeSteps` that matches nothing gives this one and `transcribeSteps.noMatch` too: one cause, two warnings |
| `transcribeSteps.empty` | You declared `transcribeSteps: []` **in the configuration**: **no step of this session transcribes, on purpose or not**. It is not an error — it may be exactly what you wanted — but it is recorded, because the symptom is identical to that of an empty room |
| `transcribeSteps.malformed` | `transcribeSteps` is not an array — typically a stray string coming from an untyped `neuro.config.json`. It is treated as ABSENT (every step transcribes) instead of blowing up or silently switching the session off |
| `transcribeSteps.noGate` | You declared `transcribeSteps`, but your `SttProvider` (via `makeStt`) **does not implement `pause()` or `resume()`** — the interface marks them optional. Without `pause()` it transcribes ALL the steps, including the one you left out on purpose; without `resume()`, none (the session comes out silent) |
| `transcribeSteps.noTranscribe` | You declared `transcribeSteps` with `transcribe` off: there is no recogniser to gate, so the option does absolutely nothing until you also switch `transcribe` on |

**Results and analysis**

| `code` | What it is telling you |
|---|---|
| `hci.warning` | The Engine warned about a particular HCI (it comes in `hci`) (deprecated: the Engine stopped sending it on its development environment; it is still delivered while it arrives) |
| `hci.coverage` | HCI coverage below what was expected |
| `quality.warning` | **The early degradation signal** the stream exists for: the Engine says the quality of what reaches it is not good enough |
| `kpi.aggregate_only` | There are only aggregates; the raw results did not arrive |
| `analysis.degraded` | The analysis came out, but degraded |
| `lite.complete` | A *lite* analysis finished; **the canonical interpretation is still pending** |
| `audience.not-applied` | The audience requested was not applied |
| `analyze.progress` | **Deprecated: only with `interpretation: 'stream'` and no `onProgress`.** `POST /analyze/stream` is advancing. `message` names the phase: `analyze/stream: triage`, `emotional`, `ps`, `scientific`, `synthesis` or `done`. With `onProgress({ phase, route })` on the client the phases arrive there and not through `onWarning`. The narrative arrives in `onInterpretation` as soon as `synthesis` is seen; `done` (with `structured`/`metadata`, through `onInterpretationDetails`) may arrive after the session has ended |
| `correlation.replaced` | ⚠️ The Engine **replaced** the `X-Correlation-Id` you sent with one of its own, silently (an id outside its alphabet is not rejected: it is swapped for a new GUID and answers 200). `message` carries both values, the one you sent and the one it answered with. This SDK already validates `correlationId` when building the client against `[A-Za-z0-9._:-]`, so a character outside that alphabet should never arrive from here — but there are **two** possible causes, and the first is much more likely than the second: **(1)** your own proxy — see §2.9 — forwards the header BACK to the browser but does not forward it OUT to the Engine (or the other way round): they are two separate changes in the same proxy, and half a configuration is the most normal thing in the world — in that case what you see here is not a replacement by the Engine, it is your proxy generating or losing the header on its own. **(2)** the Engine changed its own accepted alphabet. Rule out (1) first: compare the real outgoing header (network tab, at your proxy) with the one you declared before suspecting the Engine |

**The stream**

| `code` | What it is telling you |
|---|---|
| `stream.unavailable` | `/stream/{up}` could not be opened after several attempts. **The capture runs in degraded mode**: there will be no early failure detection |
| `stream.unknown-event` | The stream emitted an event this version of the SDK does not handle |
| `stream.session-abandoned` | The Engine closed for inactivity an attempt of this enrolment: a live session, or **a recording's reservation** that expired (without an end notice, it lasts as long as the mechanic plus 5 minutes; with one, 72 hours). **It is not the person's error**, and it need not be this capture's: the stream is per enrolment and the warning says which mechanic. If it were this very capture's session, the next packet would already get `SESSION_ABANDONED` (§7.1). |
| `transport.rate-limited` | With a **capture token** (`capture-server`'s `captureToken`, or one your backend minted): the Engine limits each capture's requests per minute and answered 429 `CAPTURE_TOKEN_RATE_LIMIT`. It processed nothing, so the SDK **waits** what `Retry-After` says (60 s if absent) and sends **the same request** again, in the same order; a `Final` too. That wait does not count towards a packet's 30 s. The SDK does not wait more than 2 minutes at once nor more than 5 times in a row for the same request: beyond that, the 429 arrives as a failure. The cancel of `abort()` does not wait (it would keep the camera on for up to a minute): it is reported with that `reason` like any failed cancel. `message` names the route and the wait. With your tenant's normal token there is no limit and it does not come out |

**Recording mode**

| `code` | What it is telling you |
|---|---|
| `recording.rotate-to-portrait` | The phone or tablet is in landscape at the start. The camera **does not open** until it is put in portrait (on phone and tablet only portrait is recorded). On desktop and laptop it never comes out: there the recording is landscape. Asking the person to rotate is up to your interface |
| `recording.orientation-changed` | The phone or tablet was rotated during the recording (on desktop, resizing the window does not count). It does not stop: it is declared in `manifest.orientationChanges` and the processor decides with the manifest. There is nothing to do at the moment |
| `recording.storage-memory` | There is no IndexedDB (private mode?) and the recording is kept in memory. Warn the person not to close the tab: if it closes, the recording is lost |
| `recording.storage-blocked` | This browser's recordings database could not be opened before starting (almost always, another tab of this site has it open and does not let it be upgraded). The recording goes on, in memory: if the tab closes it is lost, and `listPendingRecordings()` will not find it. Ask the person to close the site's other tabs |
| `recording.not-resumable` | The recording was delivered, but its row could not be written to IndexedDB (quota or deadline): if the tab closes before it is uploaded, `listPendingRecordings()` may not find it. If it was because of the deadline, the row may still get written later and the recording appear in the list. Upload it before closing |
| `recording.release-failed` | The position's reservation was not released when aborting or losing a recording: either who holds the position could not be checked (`GET .../sessions` failed, and the SDK prefers **not** to release rather than blindly close another capture), or the `cancelSession` itself failed. The recording is discarded anyway and `abort()` ends anyway. The reservation stays alive until it expires (`reserved_until`: 72 h after the end notice; if the notice did not arrive, as long as the steps last plus 5 minutes, or 30 if some step declares no duration). Another capture does not replace it: it gets `POSITION_RESERVED`, and only `discardPending`, after the person confirms, closes it. `message` names the pair and the cause. If the `abort()` arrived with the end notice in flight, the release is made after that notice (at most your `requestTimeoutMs`, 15 s by default, plus 1 s, counted from the `abort()`), so this warning can arrive **after** `abort()` has finished |
| `recording.release-skipped` | When aborting or losing a recording with `recording.reserve`, the SDK did **not** release the reservation because it was no longer its own: `GET .../sessions` shows nothing open on the position (the reservation already expired or was closed), or what is open is **another capture** (another `captureId`, or none). The Engine releases by position, not by `captureId`, so releasing would have closed that other capture. No hung network is needed: a recording sends nothing while it records, and without an end notice its reservation expires after as long as the steps last plus 5 minutes; if the person takes longer and meanwhile the same position starts on another device or in another tab, that capture holds the position. `message` names the pair and, if there is one, the capture that holds it. There is nothing to do: the recording was already discarded. **Residue:** checking and releasing are two requests; if the reservation expired and another capture opened the position right between the two, the release would close it. It is a one-request window, small but not zero |
| `recording.clock-skew-unknown` | With `recording.reserve`: the server sent no `Date` header, so the reservation and its end notice carry the phone's uncorrected time. A phone more than 5 minutes ahead gets a 400; one behind may get `CAPTURE_OUT_OF_ORDER`. Check that your proxy lets `Date` through |
| `recording.end-notice-failed` | With `recording.reserve`: the Engine could not be told that the recording ended. **The recording is delivered anyway.** Four causes: a network failure or a 4xx/5xx; more than 10 s with no answer; an end earlier than the reservation's `capturedAt` (the phone's clock jumped back during the recording: the SDK does **not** send the notice, by its own decision, and the message names both instants); and a 409 `POSITION_RESERVED`, with its own text. In the first three, the reservation may expire earlier (as long as the mechanic lasts plus 5 minutes, or 30) instead of at 72 hours: if the notice was only slow, it may still arrive and extend it; the processor's `/context` records the end when it processes. If you process late and the reservation has already expired, the position may have been left free for another capture. With **409 `POSITION_RESERVED`** that has already happened: the reservation expired during the recording and **another capture holds the position**. The recording cannot be processed while that capture holds the position, nor ever if it completes it (`POSITION_ALREADY_COMPLETED`) |
| `recording.capture-discarded` | With `recording.reserve`: the Engine answered the end notice that **this recording was discarded** (somebody confirmed starting that position again). The recording is delivered anyway, but processing it will give `E_CAPTURE_DISCARDED`: there is no need to upload it, it can be deleted |
| `recording.pending-unreadable` | `listPendingRecordings()` could not read a pending recording right now (its chunks do not add up to its row's size, the assembly failed or did not answer in time) and **skipped it without deleting anything**; the warning carries its `captureId`. If what failed was the whole listing, the list comes out empty and the warning carries no `captureId`. It may be transient (another tab is writing it or deleted it). It is kept, not deleted, and it expires at 72 hours. Record again with a new `captureId` (`abandonUpload` touches nothing local) |
| `recording.sweep-skipped` | The expired recordings (more than 72 hours) of earlier visits could not be deleted: IndexedDB failed or did not answer in time. It is attempted at four moments: when creating a client in recording mode, when starting a recording, after each `release()` and before each `listPendingRecordings()`. It does not prevent recording nor make `release()` fail: it is retried at the next of those moments. If it repeats, the browser's storage is giving trouble |
| `recording.option-ignored` | You created the client with `mode: 'record'` and passed it options only the live capture uses (`transcribe`, `transcribeSteps`, `query`, `sleepBand`, `outcomeDeadlineMs`, `correlationId`, `makeStt` and the live callbacks: `onStatus`, `onResult`, `onInterpretation`, `onInterpretationDetails`, `onTranscript`, `onLive`, `onSignals`, `onLandmarks`). A recording does not read them: it loads no models, does not transcribe and sends no frames or states during the capture. It comes out **once**, when the client is created, and `message` names them all. `fps`, `batchMs`, `models`, `channels`, `kodec`, `onReport` and `onCodecEvent` are also named, marked as «still read by captureBaseline»: the recording does not use them, but `captureBaseline()` does, also in this mode. It is a warning and not an error on purpose, so that you can switch `mode` over the same configuration. On `createRecordingClient` the same warning names `startup.timeouts.vision` and `startup.timeouts.speech`: a recording loads no model, so they do nothing (`startup.timeouts.gateMs` is read) |
| `recording.audio-lost` | The microphone was disconnected or stopped giving sound (there is no audio track, or it ended). **The recording goes on**, without sound from that moment, and is delivered anyway: the gap is declared in `manifest.audioGaps` (a microphone muted and recovered is also declared there, with no warning). Tell the person to reconnect the microphone; what to do with the recording is the processor's decision. With a `stream` source the message names the stream's audio track, not a microphone; with a `<video>`, its soundtrack ending is the end of the file: `source.ended` is emitted and not this warning (the gap is still declared) |
| `recording.fps-high` | `{ type: 'stream' }` only. The stream's video could not be capped at 30 fps (or at the `recording.maxFps` you gave): the browser refused the constraint, or the track still delivers more. **The recording goes on** as it comes. The processor replays every frame of the file, so the Engine will take proportionally longer (at ~120 fps, about four times longer). Deliver a stream at 30 fps or less, e.g. `canvas.captureStream(30)` |
| `recording.audio-muted` | The microphone stopped giving sound (track muted: another application took it, or the system cut it) but it is still connected. Once per gap. **The recording goes on** and the gap is declared in `manifest.audioGaps`. Tell the person to check the microphone; if it comes back, the gap closes on its own. The message names the real source (`stream` or `<video>`), and with a `<video>` it is not emitted when the silence is the end of the file |
| `recording.video-muted` | The camera stopped giving an image (track muted: another application took it, or the system suspended it) but it was not closed. Once per gap. **The recording goes on** and the gap is declared in `manifest.videoGaps`; what to do with that stretch is the processor's decision. If the video track **ends**, on the other hand, the recording is lost (`E_RECORDING_LOST`) |
| `recording.late-chunk-dropped` | A chunk from the recorder arrived **after** the wait for late chunks (`LATE_CHUNK_GRACE_MS`) and was discarded: it will not be in the assembled recording. It can come out even after `result` resolved. It is the warning that accounts for a lost tail at the end of the file; it is not fatal |
| `recording.video-ended-after-steps` | The camera's video track **ended** after the last step, during the post-roll. It is not a loss (every step is complete and the recording is delivered), but the recorded tail is shorter than `stopMediaMs` says. It is not fatal |
| `recording.callback-failed` | Your `onRecording` threw an exception. The recording **was delivered anyway**: it is in `result`. The message carries your callback's error |

**Replay** (`@neurologyca/capture/replay`, experimental; the processor uses them, not a page with a person)

| `code` | What it is telling you |
|---|---|
| `replay.clock-skew-unknown` | Replay: the manifest carries no `serverClockSkewMs`; `capturedAt` is the start of the recording on the phone's clock, uncorrected (precision worse than ~1 s). A measured offset of 0 does not trigger it: only its absence |
| `replay.own-attempt-cancelled` | Replay: an earlier processing run of this same capture was cut in `sending`; it was cancelled and is being opened again (`cancel` does not discard the recording) |

⚠️ **And one that is NOT the SDK's and you will always see:** kodec emits an `error` with `code: 'no-audio-track'`
in **every** session without transcription. It is informational —it says why the audio features are zero,
not that something has broken— and it reaches you as the `codec.error` warning (`kodec raised "no-audio-track"`, once
per session) and in `SessionReport.codecErrors['no-audio-track']`. Do not treat it as a failure or send it to alerts.

### 7.5 · When the device is left without transcription

**Video is the guaranteed service; transcription is conditional.** If transcribing costs a device
its video, kodec switches transcription off and keeps the capture. That decision is not
ours and we do not revert it on your behalf: it is what stops a session from coming back with a pretty text
and unusable landmarks.

You find out through two different places, depending on when it happens:

| when | arrives as | what to look at |
|---|---|---|
| **Before starting** — the device was already vetoed, or it cannot | `onWarning({ code: 'stt' })` | `w.blocker` |
| **Half-way through the session** — it started well and kodec measured that it cost the video | `onWarning({ code: 'stt.cut' })` | `w.cut` |

#### `blocker`: which of the five, and which ones have a way out

```
'no-webgpu'           the browser offers no WebGPU
'ladder-exhausted'    an earlier load killed the tab here and no rung is left
'video-cost-veto'     transcribing was found to cost the video on this device
'no-memory-to-learn'  no localStorage: it cannot remember what it learns
'dtype-required'      you asked for an explicit `model` on WASM without saying the quantisation
```

⚠️ **Only `'video-cost-veto'` has an exit made for it.** `'no-webgpu'`, `'no-memory-to-learn'` and
`'dtype-required'` describe what the device or your configuration cannot do: offering a «retry transcription»
button on them is promising something that will not happen. `'ladder-exhausted'` has a destructive exit, and can
be false: it has its own section below.
That is why the reason travels in a field of its own and not inside the text of `message` — so that you can
branch without searching strings.

```ts runnable
import { forgetTranscriptionVeto, kodec, type ProtocolWarningEvent } from '@neurologyca/capture'

declare function showRetryButton(onClick: () => Promise<void>): void   // your UI

function onWarn(w: ProtocolWarningEvent) {
  if (w.code !== 'stt' || w.blocker !== 'video-cost-veto') return
  // Show the option to the person. NEVER call it yourself on start-up: see the warning below.
  showRetryButton(async () => {
    await forgetTranscriptionVeto(kodec)
  })
}
```

With the CDN `<script>` it is the same without `import`:
`NeuroCapture.forgetTranscriptionVeto(NeuroCapture.kodec)`.

**A provisional veto does not block a session that delivers video.** If the device was vetoed in a
session that barely delivered video (under 8 fps: a covered tab, a saturated machine), the veto is
stored as provisional, and the first session that proves it does deliver video and starts transcribing
deletes it. That
session waits up to ~3 s, before starting transcription, for kodec to measure more than 8 fps (about
1 s on a healthy machine); the following ones have no veto any more and do not wait at all. The deleted
veto is kept in that session's report, `SessionReport.transcriptionSetup.provisionalVetoLifted`, and
that is its only trace. If the capture does not go above 8 fps (nor if you set `fps` to 8 or less),
the veto applies, stays stored, and the warning above arrives.

#### ⚠️ Lifting it deletes a real measurement

The veto is not a preference: it is the result of having measured, on **this** device, that transcribing
stalls the video more than the pulse window can take. `forgetTranscriptionVeto()` throws that
measurement away.

That is why it goes **behind an explicit action of a person** — a button they press— and **never on
a start-up or an automatic retry**. An automatic un-veto turns the veto into a loop:
veto, forget, veto again, and lose video on every round.

If you only want to look without deleting, `readTranscriptionVeto(kodec)` tells you and touches nothing.

#### What this veto does **not** do

It does not expire on its own with time. It is withdrawn when something shows that the situation changed: the
executor changes, the browser is updated, or —if it was measured with the capture already below the floor— a
session measures above it. Time proves nothing, so it does not count.

⚠️ **And today it does not distinguish how many models it was measured with.** A veto taken with `hands` and `body`
switched on also vetoes the default configuration, which is face only. If your integration switches on
optional models to try them, bear in mind that what it learns there is paid for later by the cheap one.
It is a known gap in kodec.

#### `'ladder-exhausted'`: an exit that erases everything

Normally it means what it says: an earlier load of the speech model killed the tab on this device and origin, and
kodec will not try it again. That mark is what keeps a device that runs out of memory from losing the tab —and the
video with it— in every session.

⚠️ **With kodec 5.0.0 it could be false.** If something read kodec's state while the speech model was loading
(`learnedState()`, `safeConfiguration()`, `canTranscribe()`, `capabilities()`, another copy of the kodec module
on the page, or kodec's own `start()`), the load in progress was recorded as a death, and the device was left
`'ladder-exhausted'` on that origin for good. With this SDK up to 0.46.0 that happened when a capture or a baseline
started, or `cacheStatus()`, `captureCacheStatus()` or `readTranscriptionVeto()` ran, while a `prepare()` was still
loading the speech model. Since kodec 5.0.1 it is no longer recorded (this package requires kodec 5.0.2), with one limit kodec documents: a
duplicated tab, a window opened with `opener` and a same-origin iframe share the tab's identity, so reading kodec's
state in one while another is loading the speech model can still record a false mark. And **a mark already recorded
does not go away on its own**.

The only exit is kodec's `forgetMemoryLimit()`, reachable as `kodec.forgetMemoryLimit()`. The SDK never calls it, and
`forgetTranscriptionVeto()` does not either, because it is not the narrow door: it erases **everything** kodec learned
on this device and origin, the memory-ladder marks and a video-cost veto included. And it cannot tell a false mark
from a real one: on a device that really runs out of memory, the next load kills the tab once more, and kodec records
the mark again. So the rules of the veto apply, and more strictly: only behind an explicit action of the person, told
what it does, and **never on a start-up or an automatic retry**. Done automatically, on a device that really dies, it
loses the tab in every session.

```ts runnable
import { kodec, type ProtocolWarningEvent } from '@neurologyca/capture'

declare function showResetButton(label: string, onClick: () => void): void   // your UI

function onWarn(w: ProtocolWarningEvent) {
  if (w.code !== 'stt' || w.blocker !== 'ladder-exhausted') return
  // Only when the person presses it. NEVER on start-up or in an automatic retry.
  showResetButton('Reset what this device learned about transcription', () => {
    kodec.forgetMemoryLimit()   // erases EVERYTHING kodec learned here, a video-cost veto too
  })
}
```

With the CDN `<script>` it is the same without `import`: `NeuroCapture.kodec.forgetMemoryLimit()`. The next capture
tries the speech model again.

### 7.6 · Replay errors

Only whoever processes recordings with `replayRecording()` sees them (how it is used: [§5.4](#54--the-driver-inside-neurologycacapturereplay)). They arrive as a **rejection** of that promise, never through
`onError`, all of them inherit from `ReplayError` (and from `ProtocolUsageError`), and **the SDK retries none of them**.

| Class / `code` | When | What to do |
|---|---|---|
| `ManifestInvalidError` / `E_MANIFEST_INVALID` | The manifest does not validate against the decoded duration, leaves no pre-roll (its first step starts at the file's first frame or earlier), its end (`recordingEndedAt`) would fall before its start (`capturedAt`), or its steps are not those of the Engine's plan by order and type; `problems` carries the list | Reject the job; the recording cannot be processed as is |
| `NoFacePrerollError` / `E_NO_FACE_PREROLL` | No frame with a pose in the whole pre-roll (media time); no session was opened. If the message says the pre-roll **delivered no frame**, the first frame already fell in the step: nobody measured the face | Reject the job; in the second case, check the decoder and that `ptsMs` is relative to the first frame |
| `AlreadyProcessedError` / `E_ALREADY_PROCESSED` | That `captureId` is already `completed` | Do not retry: the results exist; read them with `admin.getResults(...)` |
| `OwnAttemptProcessingError` / `E_OWN_ATTEMPT_PROCESSING` | The own attempt is in `processing`: at least one step finished sending; it may be complete and being computed, or cut between steps | Retry later, not before ~6 min: after 300 s with no activity the Engine paints the cut attempt `abandoned` and the replay reopens it; if it was complete, the retry answers `E_ALREADY_PROCESSED`. More in §5.4, «An own `processing`» |
| `PositionBusyError` / `E_POSITION_BUSY` | Another attempt holds the position, or the own one could not be cancelled. With the position reservation, someone else's `sending` is answered by the Engine (409 `POSITION_RESERVED`) and the error carries `holder`; otherwise, `holder` is `null` | Retry later if `holder.deferred === false` (a live session ends within minutes); with `holder` `null` it is not known who holds it; never send `discardPending` |
| `FramesOutOfOrderError` / `E_FRAMES_OUT_OF_ORDER` | The PTS do not grow strictly or are negative | Check the demux (the remux is mandatory) |
| `FrameRotatedError` / `E_FRAME_ROTATED` | A `VideoFrame` arrives with `rotation` or `flip` | Rotate before calling |
| `FramesEndedEarlyError` / `E_FRAMES_ENDED_EARLY` | The frames run out with a step open or not started, inside the pre-roll, or none arrives | Check the decoding. If they run out with the session already open (in a step or between two), the session is aborted and the position cancelled; if they run out in the pre-roll or none arrives, the `/context` was never sent: the position was not taken |
| `KodecFailedError` / `E_KODEC` | kodec does not start, the pinned delegate does not come up or it fails on a frame | Check the GPU and the model URLs |
| `ReplayAbortedError` / `E_ABORTED` | The `signal` cancelled | Look at the warning that comes with it. With neither of those two warnings, the position was cancelled (or never taken) and the job can be repeated. With `abort.too-late` (the Engine had already accepted the last Final) or `abort.final-in-flight` (the last Final was on its way), the position was **not** cancelled: in the first case the results will arrive; in the second, perhaps. What each answer of a retry means: §5.4, «Cancelling» |
| `CaptureDiscardedError` / `E_CAPTURE_DISCARDED` | 409 `CAPTURE_DISCARDED`: the person discarded the recording. Only with the position reservation | Do not retry; delete the video |
| `CaptureOutOfOrderError` / `E_CAPTURE_OUT_OF_ORDER` | 409 `CAPTURE_OUT_OF_ORDER`: a later session has already been computed. Only with the position reservation | Do not retry |
| `UserBlockedError` / `E_USER_BLOCKED` | 403 from the Engine (told apart only by the status), also when cancelling the own attempt in the prior check | Do not retry |
| `UserGoneError` / `E_USER_GONE` | 404 from the Engine: user or position not found (only by the status), also when cancelling the own attempt in the prior check | Do not retry |
| `ReplayPipelineError` | Any live pipeline failure (`E_UPLOAD_FAILED`, `E_STEP_LOST`, `E_RESULTS_TIMEOUT`…); its `code` is the live one and `error` the whole `ProtocolError` | The same as live (§7.1) |

`E_EMPTY_STEP` (`EmptyStepError`), `E_UNKNOWN_OPTION` and `ProtocolConflictError` (the window 409s and
`POSITION_ALREADY_COMPLETED`) arrive just as live. `E_UNKNOWN_OPTION` also rejects, before any network
call, a malformed input: for example, a transcript segment whose `text` is not text or whose
`startMs`/`endMs` are not finite numbers. Without the position reservation, a 409 with `reason`
`POSITION_RESERVED`, `CAPTURE_DISCARDED` or `CAPTURE_OUT_OF_ORDER` arrives as a `ProtocolConflictError` with that `reason` (and its `holder`, `captureId`, `capturedAt` or `latestAnalysedAt`);
and someone else's `sending` does not reach the Engine: it is `E_POSITION_BUSY` locally, with `holder` `null`.

### 7.7 · The codes of the upload, the receiver, the proxy and the processor

The names look alike: `E_UPLOAD_FAILED` is the sending of the capture's or the replay's frames (§7.1, §7.6);
`E_UPLOAD_*` of `UploadRecordingError` is the phone's upload (§4.3); the HTTP codes of the receiver and the proxy are the
responses of §2.7; the processor's, §5.3.

| Origin | Where it arrives | Codes |
|---|---|---|
| Phone upload | `UploadRecordingError.code` | `E_UPLOAD_NETWORK`, `E_UPLOAD_NOT_NOTIFIED`, `E_UPLOAD_AUTH`, `E_UPLOAD_REJECTED`, `E_UPLOAD_CONFLICT`, `E_UPLOAD_TOO_LARGE`, `E_UPLOAD_LOCAL_UNREADABLE`, `E_UPLOAD_PROTOCOL`, `E_UPLOAD_ABORTED` |
| Receiver (HTTP) | `{ error: { code } }` | `E_UNAUTHORIZED`, `E_FORBIDDEN`, `E_BAD_REQUEST`, `E_UPLOAD_GONE`, `E_BUSY`, `E_NOT_FOUND`, `E_MANIFEST_INVALID`, `E_CAPTURE_ID_CONFLICT`, `E_MANIFEST_MISMATCH`, `E_TOO_LARGE`, `E_UNSUPPORTED_MEDIA_TYPE`, `E_TOO_MANY_OPEN`, `E_BODY_TOO_LARGE`, `E_ALREADY_COMPLETE`, `E_OFFSET_MISMATCH`, `E_LENGTH_REQUIRED`, `E_PART_TOO_LARGE`, `E_SIZE_MISMATCH`, `E_NOTIFY_FAILED`, `E_METHOD_NOT_ALLOWED`, `E_INTERNAL`, `E_STORAGE`, `E_UPLOAD_CONFLICT`; and, on the video (`mediaHandler`), `E_BAD_SIGNATURE`, `E_NOT_FOUND`, `E_METHOD_NOT_ALLOWED`, `E_INTERNAL`, `E_STORAGE` |
| Proxy (HTTP) | `{ error: { code } }` | `E_ROUTE_NOT_ALLOWED`, `E_METHOD_NOT_ALLOWED`, `E_FORBIDDEN`, `E_UNSUPPORTED_MEDIA_TYPE`, `E_BODY_TOO_LARGE`, `E_BAD_REQUEST`, `E_ENGINE`, `E_RATE_LIMITED`, `E_INTERNAL`; `E_ROUTE_CLOSED` (403, only with `participant: true`: `results`, `analyze` and `analyze-stream` are closed); plus the Engine's status and body as they are |
| `tokenUrl` and webhook (HTTP) | `{ error: { code } }` | `tokenUrl`: `E_UNAUTHORIZED`, `E_BODY_TOO_LARGE`, `E_BAD_REQUEST`, `E_NOT_FOUND`, `E_RATE_LIMITED`, `E_ENGINE`, `E_METHOD_NOT_ALLOWED`, `E_INTERNAL`; webhook: `E_UNAUTHORIZED`, `E_BODY_TOO_LARGE`, `E_BAD_REQUEST`, `E_METHOD_NOT_ALLOWED`, `E_INTERNAL` |
| Node adapter (`toNodeListener`) | `{ error: { code } }` | `E_BAD_REQUEST`, `E_INTERNAL`, `E_BODY_CONSUMED` (a body parser ate it first, §2.1) |
| Receiver methods | exception | `UploadBusyError` (`reason`: `'lease'`, `'reentrant'`, `'timeout'`), `UploadStateError` (`code`), `UploadStorageError` (`E_STORAGE`), `OnCompleteTimeoutError` |
| Processor client | `ProcessorError.code` | the processor's `error.code` (§5.3), or `E_PROCESSOR_HTTP` / `E_PROCESSOR_PROTOCOL` |

Each piece answers exactly those codes and no others.

## 8 · What there is not today

Said here so that nobody discovers it half-way through an integration:

- **There is no credential rotation in the packages.** No method rotates the `apiKey`. It is done outside
  the SDK (the Engine's credential administration, with an `admin` credential).
- **Revoking a credential does not invalidate tokens already minted.** The JWT validation checks signature, issuer,
  audience and expiry, and does not read the credential again. A minted token is valid until it expires: **60 minutes**
  by default (`expiresIn: 3600`). Blocking a user (`POST /users/{x}/block`) is immediate: it is read from the database
  on every request and answers `403 USER_BLOCKED`.
- **There is no «capture-only» token.** There is a single kind of token (`token_use: "developer"`), and its
  reach is the **scope of the credential** that minted it: `admin` or `read_all` (`read_all` by
  default). The scope is seen and changed from the Engine's credential administration. `POST /token` only accepts
  `{ apiKey }`, and there is no way to tie the token to a user or to an enrolment.
  - **What a `read_all` token can NOT do**: delete, block, unblock,
    enrol (`POST /user-protocols`) or read the state of users **created by another credential**
    (403 «…created with this credential»). Nor administer credentials.
    ⚠️ **On the users ITS credential created, it can do all of that**: delete them, block them,
    unblock them and enrol them. That is why the credential that mints the browser's
    tokens must not be the one that registers the users.
  - **What it CAN do, also with `read_all`**:
    - create users (`POST /users`);
    - modify any user of the tenant (`PATCH /users/{x}`);
    - list the whole directory (`GET /users`, with names and `externalId`);
    - list the tenant's credentials (from its credential administration);
    - read `/catalog/*`;
    - **capture and analyse on any `userProtocolId` of the tenant**, including `/analyze` with
      `reAnalyze: true`. The capture routes check ownership per tenant, not per credential.
  - **What to do today: two credentials.**
    - An `admin` one for `@neurologyca/capture-server` (registration, enrolment, results).
    - Another, `read_all`, only to mint the browser's tokens, created from the Engine's credential administration with `scope: "read_all"`.

    That trims the administrative part, but **not** the capture, the analysis or the directory. If your
    browser is opened by somebody you do not trust (a person arriving from a link), it is not enough: use the
    `capture-server` proxy (§2.1), with which the browser holds no token.
- **There is no way back from `DELETE /users`.** The Engine deletes **physically**: with no body it answers 400; with
  `{ confirm: <externalId> }` it answers 200 with `{ deleted, tenantPid, counts }` and the user disappears; repeating
  it gives 404. `admin.deleteUser()` sends that `confirm` for you. There is no recycle bin: ask for confirmation in
  your interface before calling. What the deletion reaches and what it does not, in
  [`PRIVACY.md` §10](PRIVACY.md#10--right-to-erasure-delete-users-really-deletes-and-there-is-no-going-back).
- **There is no route to discover the interpretation service's audiences**: you have to know the tenant's
  labels, and asking for one that does not resolve falls back **silently** to the default audience (the
  `audience.not-applied` warning is the only signal).
- **kodec's extra channels** (pulse, audio, hands, body) are accepted with a 202 and **discarded**.
- **Without `POST /token/capture` on your Engine there is no token scoped to a capture** for the processor: `tokenUrl`
  hands out the tenant's developer token, which can administer. `authorize` decides whether it is issued (§5.2); not
  what it can do. Where the Engine offers that route, `captureToken` (§2.5) scopes it to the capture.
- **There is no published S3 or GCS adapter.** `UploadStorage` is the interface (§2.6): you write the adapter.
- **Recording mode only records MP4/H.264**, because the processor accepts nothing else: a browser that would only
  record WebM —desktop Firefox— refuses on creating the session with `E_RECORDER_UNSUPPORTED`,
  before asking for anything (§4.5).
- **`flowMode: 'free'` is not run**: `captureProtocol` throws `FlowUnsupportedError` (`E_FLOW_UNSUPPORTED`).
- **A cyclic step's phases are not driven**: `describeStep` returns `phases` and `rounds` as data, and the
  choreography is yours (§6).
- **There is no concept of interruption**: no API, no type, no event. What there is is closing a step with `start`/`end`,
  `abort()` and, in recording, the declared gaps (§6).
- **`mechanic.instructions` is not read**: `getPlan` does not copy it. A step's prose, when the Engine gives it,
  comes in `delivery.instructions` (untyped; the SDK does not read it).
- **Measurement (`interpreted: false`) needs nothing of yours on the capture** (§6): the SDK
  decides it by `interpreted`. What is still yours is the configuration's `taxonomy.contextId` (required, though not
  sent), and `triggerAnalysis: false` only for a protocol that is interpreted and you do not want analysed.
