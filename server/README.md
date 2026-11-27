> **This repository is a read-only mirror** of `@neurologyca/capture-server`, published for reading and for installing from npm. It is released under a **proprietary license** (see `LICENSE`), not an open-source one: you may use the package as the license allows, and nothing in it grants a right to copy, modify or redistribute it beyond that. Issues and pull requests are not read here. Access to the SDK, its documentation and support goes through your **DevLab account**: https://devlab.neurologyca.com/

English · [Español](README.es.md)

# @neurologyca/capture-server

The server half of `@neurologyca/capture`: the integrator's whole backend, talking to Engine 2.0 over HTTP and nothing
else. The Engine proxy (`createEngineProxy`, which adds the token: the browser receives none), the upload receiver for
the recordings (`createUploadReceiver`), the processor client and its handlers (`tokenUrl`, webhook),
and the administration: creating users, enrolling them in protocols and reading results and analyses. It exists so
that the tenant's `apiKey` **never reaches the browser**: the integrator's backend is the one that holds it, mints the
tokens and makes the administration calls.

**The guide to this half is §2 of the integration guide**: each piece with its block that runs, its HTTP contracts
and its time limits. The guide ships inside `@neurologyca/capture`:
`node_modules/@neurologyca/capture/docs/INTEGRATION.md` (in Spanish,
`node_modules/@neurologyca/capture/docs/INTEGRATION.es.md`). This README is
the installation, the quick start and the inventory of the surface, for reference.

Use requires a Neurologyca account: the Engine credential (`apiKey`) comes with it. License: proprietary — see
`LICENSE`.

No runtime dependencies — neither `@neurologyca/kodec` nor `@mediapipe/tasks-vision`, which a backend
never executes.

## Installation and quick start

It installs from npmjs.com, with no token and no registry configuration. It goes only on the server (Node ≥ 22.12;
the main entry also runs on Workers), and it has no runtime dependencies. `dist/` has only its whitespace minified:
names are kept, so a stack trace still reads.

```bash
npm install @neurologyca/capture-server
```

The first thing a backend mounts is the Engine proxy: the block of the integration guide, §2.1, which the README of
`@neurologyca/capture` also reproduces. `ENGINE_BASE` is the absolute Engine URL, **`https:` unless it points at
loopback** (`localhost` exactly, `127.0.0.0/8` or `[::1]`; there is no option to allow `http:`), **without credentials,
query or fragment**: an `http:` URL that is not loopback, one with `user:password@`, a `?` or a `#`, or one that
cannot be parsed, is refused at construction with a `TypeError` that does not repeat it (`buildTenantKit`'s
`engineBase`, only passed on as data, still accepts `http:`). Each token mint is bounded at 20 s (`E_MINT_TIMEOUT`). The administration is built
like this:

```ts runnable
import { createEngineAdmin } from '@neurologyca/capture-server'

const admin = createEngineAdmin({
  baseUrl: 'https://engine.example.com',
  apiKey: process.env.ENGINE_API_KEY!,
  // Optional: receives the warnings that are not errors (e.g. that a protocol is archived, or that an
  // analysis came back "degraded"). Each call can pass its own to override it.
  onWarning: (msg) => console.warn('[engine-admin]', msg),
})
```

```ts
const user = await admin.createUser({ role: 'role_1' })   // a role NAME, and optional
const { userProtocolId } = await admin.enrol(user.externalId, '<protocol-pid>')
```

`createEngineAdmin` composes **a single** `createHttp` — one token cache, one credential —
over every function of the package. Each method corresponds to **one** documented Engine call
(or, in `listProtocolLibrary` and `analyzeForAudiences`, to a fixed and explicit number of them). An
integrator who prefers to call the Engine by hand can ignore this function without losing anything: each
exported function (`createUser`, `enrol`, `analyze`…) can also be used on its own, by passing it an
`http` you build yourself with `createHttp`.

> ⚠️ **The time budget is PER INSTANCE, not per call.** `fetch` is passed once to
> `createEngineAdmin`, and **all** its methods use that same one. This package imposes no limit
> of its own: the one that applies is your `fetch`'s.
>
> That matters because `analyze()` does not take as long as the others. The administration calls answer
> in milliseconds; **an analysis takes between 60 and 120 seconds**. If you build an instance with a `fetch` of 10 s —reasonable for the rest— your
> analysis endpoint **will always abort**, and the symptom will be "the Engine does not answer" instead of
> "my own budget is too short".
>
> **It is not fixed by wrapping the call:** the limit lives in the `fetch`, not in the method. Build
> **a second instance** only for the analysis, with its own budget:
>
> ```ts
> const admin   = createEngineAdmin({ baseUrl, apiKey, fetch: withTimeout(10_000) })
> const analyzer = createEngineAdmin({ baseUrl, apiKey, fetch: withTimeout(240_000) })
> ```

## Surface

| Method | What it does |
|---|---|
| `createUser`, `updateUser`, `listUsers`, `deleteUser` | CRUD of `app_user`, with the Engine's traps already solved (a generated UUID, the narrative validated before writing). `createUser` refuses (throws before calling the Engine) an `externalId` that is not a UUID, unless you pass `allowNonUuidExternalId: true`. **The role is a name** (`role: 'role_1'`), optional, and `AppUser.role` (`string \| null`) is read from the Engine's echo, never from what you sent; `roleId` is **refused** with an `Error`, because the Engine silently ignores it and the user would be created with no role. `timezone` (IANA) is accepted on create and on update; `updateUser` accepts `role: null` and `timezone: null` to remove them. `listUsers({ limit? })` returns `{ users, total }` — `total` can be **greater** than `users.length`: the Engine cuts at 100 by default and 500 at most — and it is **the tenant's whole directory**, which any token of the tenant can read. `deleteUser(externalId)` sends `{ confirm: externalId }` and returns `{ deleted, tenantPid, counts }`: it is a **physical and irreversible deletion** (see the privacy guide, §10) |
| `listProtocolLibrary` | Joins the six calls of `/catalog/*` into a tree of protocols. Each entry carries its `pid` —the public uuid— and **not** the catalogue's numeric id: that id does not serve to enrol |
| `enrol(externalId, protocolPid, opts?)`, `listEnrolments` | Enrols a user in a protocol by its **public uuid**. It does not read the catalogue: it translates the Engine's own answers — a `deprecated` arrives as its 409 and gives `E_PROTOCOL_DEPRECATED` (**terminal**, with `cause.publishedProtocolPid`), and a 404 gives `E_PROTOCOL_UNKNOWN` with the Engine's message inside. An `archived` one **is accepted just like a `published` one**: 201 with `protocolNotice`, because archiving is the normal retirement of a version and cutting off would strand whoever is halfway through. ⚠️ That notice **also goes out through `opts.onWarning`** (and through the admin's sink if you pass none): returning it was not enough, because a returned field is silently lost when the response is destructured and nobody notices the protocol is archived |
| `getResults`, `getProtocolResults`, `listSessions` | Reads aggregated/raw results and the sessions of a position, without waiting for the browser to stay open. `getResults` also returns `speech`: per step (the same keys as `aggResults`), `questionText` — the question shown, in the language of the person's narrative — and `transcript` — what was said —, each present only when it has text; `{}` when there is nothing, `null` when the Engine you talk to does not send the block yet. `getProtocolResults({ userProtocolId })` returns `{ mechanics }`, one entry per mechanic with a session (`protocolMechanicId`, `order`, `rawResults`, `aggResults`, `speech`); it needs the developer credential, a capture token cannot read it |
| `analyze` | Asks for the analysis of a position, optionally **for a specific `audience`** and with a `correlationId` of its own for that call. It refuses to return one with `status: "failed"`. A 200 does **not** guarantee a new analysis, not even with `reAnalyze: true` — look at `AnalyzeResult.keptPrevious` and, more authoritative, `AnalyzeResult.fromCache`. `AnalyzeResult.structured` is the interpretation's structured data, whole (`null` when the response carries none). If the Engine is still generating the analysis (its `202 ANALYSIS_IN_PROGRESS`), it neither throws nor warns: `interpretation: null` with **`AnalyzeResult.inProgress: true`** and **`AnalyzeResult.retryAfterMs`**, the wait it asks for before asking again (`null` when it does not say); on any other answer `inProgress: false`, `retryAfterMs: null` |
| `readScoreIndex` | Reads a 0–100 index the interpretation service computes for some domains from that structured data: `readScoreIndex(result.structured)` reads `wellness_index`, and another key can be passed as the second argument. It returns `{ value, band, indicatorsUsed, degradedSignals, status, label }` (`'ok' \| 'degraded' \| 'not_shown'`; with `not_shown`, `value`, `band` and `label` are `null`). `label` is the sentence to show next to the number, written by the interpretation service in the narrative's language: show it as it comes; it is `null` in interpretations stored before it existed. It returns `null` when the domain has no such index, when the interpretation predates it, or when the shape does not fit; in that last case it warns through `onWarning` with a message starting `score-index.malformed:`. Use `value` and `label` as they come, without recomputing or composing them; how to show it is in the integration guide |
| `analyzeForAudiences` | Two (or more) readings of the same session, one per audience, in series. **It no longer touches the person** (it does not send `PATCH /users`) **nor forces the recomputation** (it sends neither `re_analyze` nor `reAnalyze`): the Engine caches by `(session, audience)`, so asking for the same audience twice is a cheap read. It throws `E_AUDIENCE_KEPT_PREVIOUS` instead of returning a reading the Engine did not really generate for the requested audience. A reading still being generated comes back with `AudienceReading.inProgress: true` and its `retryAfterMs` |
| `getNextPosition` | The position to capture now: `{ userProtocolId, protocolMechanicId, order, mechanicName }`, or `null` if the enrolment is complete. **It is the pair `captureProtocol` needs in the browser** (`createProtocolClient` or `createRecordingClient`) — without it, this package could enrol someone and then not be able to say what to capture |
| `buildTenantKit(protocolPid, opts?)` | Generates a configuration kit (`{ kind, config, env, pending, notices }`) for a protocol of the tenant: it derives `taxonomy.contextId`/`hciId` from the protocol's group, lists the candidate subcontexts the Engine declares for the context and flags in `pending` every decision it cannot take for you (which subcontext each mechanic maps to, which role to use: the `env.ROLE` slot carries as `candidates` the valid names the Engine lists, absent if it lists none). `engineBase` **is not passed**: `admin.buildTenantKit` fills it with the `baseUrl` you built `createEngineAdmin` with, so that you can never hand over by mistake a kit pointing at an Engine other than the one you administer. `env.ENGINE_API_KEY` is always left empty — the generator runs where the credential lives, not where the kit is going to live. **It writes no file**: it is a pure function that returns the object in memory — dumping it to disk (for example `neuro.config.json`, `env.example` and a file with what is `pending`) is the job of whoever calls it, and before writing it is worth checking that nothing in the kit is a credential. ⚠️ **Where the candidates come from:** from `GET /catalog/contexts`, the `taxonomy.subcontexts` field of your protocol's context. They are the contexts the Engine assigns to your tenant, but it is a list of the Engine's, not a check that those ids resolve for your tenant. If your context is not among the assigned ones, the kit says so with a slot in `pending` (`taxonomy.contextId`) instead of claiming there are no subcontexts. ⚠️ **The candidates travel in `pending[].candidates`, not in `config`:** each mechanic's subcontext is your decision, so `config` does not carry it and each slot of `pending` carries its list of possible values (absent if there is no catalogue to cite or if it came back empty; `why` says which of the two). **Measurement:** a protocol the catalogue marks `interpreted: false` (a measurement-only protocol, never interpreted) gets `kind: 'measurement'`, with or without a context on its group: `config.taxonomy.contextId` is `MEASUREMENT_CONTEXT_ID` (`'measurement'`), a placeholder the browser package does not send once the Engine reports, at the start of the capture, that the protocol is not interpreted; `pending` keeps the `env.ROLE` slot; one `notice` says there will be no interpretation and to capture with `triggerAnalysis: false`. Every other kit is `kind: 'context'`. `ProtocolSummary.interpreted` (and `group.interpreted`) says it too, `null` when the catalogue does not |
| `validateNarrative` | Checks `voice` and `depth` **before** writing them. It can be called on its own, and it is worth it: the Engine accepts them without validating and the refusal comes later, with a 422 on `/analyze` — that is, **after the person has done the whole session** |
| `DEFAULT_NARRATIVE` | What `createUser` writes if you say nothing else: `{ voice: 'third', depth: 'professional', language: 'en' }` |
| `assertServerEnvironment` | Throws if it detects that this runs in a browser. It is the EXECUTION layer of the three that keep the credential out of the client, and it is already called on its own on every administration request; it is exported so that you can exercise it at start-up or in a test |

In addition, `createEnrolmentHandler` mounts a `(Request) => Promise<Response>` route for the flow where
the end user enrols themselves from a library — see its JSDoc (in the package's types) for the
one-line adapter to Express. It answers only `content-type: application/json` (otherwise 415) with a body of at most
16 KiB (otherwise 413), refuses `Sec-Fetch-Site: cross-site` (403), and gives the visitor the error's message only for
`E_PROTOCOL_UNKNOWN`, `E_USER_UNKNOWN` and `E_PROTOCOL_BASELINE`; any other 400 or 404 says `enrolment refused`.
Because it refuses cross-site requests, mount it on the same site as the page that calls it: it has no `cors` option.

### The HTTP pieces and the processor, by name

The inventory, for reference: the guide to each piece, with its code and its HTTP contracts, is §2 of the
integration guide, and what each error code means, its §7.7. Each HTTP piece is a WHATWG handler
`(Request) => Promise<Response>` that cannot be built without its gate (an `authorize`, or the processor's
signature on the webhook):

- **Startup reports:** `createStartupReportReceiver` (anonymous receiver of the browser's startup reports: `POST`
  only, `204`/`400`/`403`/`405`/`413`/`429`/`507`; it needs `allowedOrigins` and a `storage` of yours, and keeps only the
  validated body and its reception time). The guide to it is the «Startup reports» section below.
- **Token and Engine proxy:** `createTokenSource` (mints and caches the tenant's token; it is passed to
  `createEngineAdmin({ tokens })`), `createEngineProxy` (opens only the routes of
  `ENGINE_ROUTES`, with its own token; of the query it forwards only one lower-case `captureId` on
  `cancel`, which scopes the cancel to that capture, and any other `captureId` value there is a 400; on `/analyze` and
  `/analyze/stream` it forwards only `{ userProtocolId, protocolMechanicId }`, so a visitor can send neither
  `reAnalyze`, nor `audience`, nor `step`) and `ownsAll` (the ownership check, `userProtocol` and `user`, for its
  `authorize`). Proxy time limits: `ANALYZE_TIMEOUT_MS` (300 s, `POST /analyze`), `PROXY_TIMEOUT_MS` (120 s, the
  rest; the SSE has no total limit) and `proxyTimeoutMs(spec)`, which says which one applies to a route.
- **Experimental: `createEngineProxy({ participant: true })`**, for a page used by the person being captured, who must
  not read their own measurements. Default `false` (every route as without it); a value that is not a boolean is a
  `TypeError`. With `true`, `results`, `analyze` and `analyze-stream` answer 403 `E_ROUTE_CLOSED` without calling
  `authorize` or the Engine, and on `/process-kpn-emo` a `triggerAnalysis` (in any spelling) that is not `false` is
  rewritten to `false` before forwarding: the capture goes in whole, the interpretation is not asked for. The first
  rewrite is told once through `onError`, with `{ piece: 'proxy', route: 'frames' }`. The stream is not touched, and
  `baseline-get` and `baseline-post` stay open: if your backend asks for an interpretation of that session on its
  own, its `constellation.complete` still reaches the page through the stream. In the browser, capture with
  `captureProtocol({ results: 'skip' })` and read the results from your backend (`admin.getResults`).
- **Upload receiver:** `createUploadReceiver` (the receiver of `uploadRecording`: `handler`, `mediaHandler`,
  `signedUrl`, `manifest`, `notify`, `markNotified`, `pendingNotifications`, `remove`, `sweep`). Its errors:
  `UploadBusyError` (`E_BUSY`, with `reason`: `'lease'` if another process holds the capture's lease, `'reentrant'` if
  the call comes from inside its own `onComplete` or while it runs, `'timeout'` if the capture's lock was not
  free within `lockWaitMs`, 45 s; the routes then answer 503 `E_BUSY` with `Retry-After`), `UploadStateError`
  (`E_NOT_FOUND`, `E_UPLOAD_GONE`, `E_NOT_COMMITTED`: the capture's state does not allow what was asked) and
  `UploadStorageError` (`E_STORAGE`: the storage cannot answer safely; the receiver answers 500,
  never "there is nothing"). An `onComplete` that goes past `onCompleteTimeoutMs` (40 s) makes the request answer 503
  `E_NOTIFY_FAILED`, and it reaches `onError` as `OnCompleteTimeoutError`; **the capture's lock is not released
  while `onComplete` is still running** (two at once would notify twice), and if it finishes well afterwards, the
  capture is left notified.
- **`onError`, on every HTTP piece** (`createUploadReceiver`, `createEngineProxy`, `createWebhookHandler`,
  `createProcessorTokenHandler`): optional, `(error, { piece, route?, captureId? }) => void`
  (the context's type is `HandlerErrorContext`; the function's, `HandlerErrorHook`). It is called with each error that
  the piece turns into a 5xx —never with the request body nor with a token—, and whatever it does or throws does not
  change the response. Without it, those 500s and 503s leave no trace anywhere: log them there. With
  `participant: true` the proxy also calls it once, the first time it rewrites a `triggerAnalysis`.
- **Processor:** two variants, with the same pieces. With **Neurologyca's service** (the default where your
  DevLab offers it), `PROCESSOR_URL` and the outbound IP come from the DevLab console; `PROCESSOR_API_KEY` and
  `PROCESSOR_SECRET` are revealed by your organisation's admin team in `/account`, and «Include my key and the processor credentials», in the
  recording starter's zip, puts the current pair in from any active team (generating and activating a new pair is for
  the admin team only). The pair is **one per organisation**, shared by all its teams: when rotating, pass the new
  values to the backend of **every** team before activating them; until you activate, the service keeps signing with
  the previous secret: the handlers take a single `secret`, so mount a second instance of each with the previous one
  (and its own nonce store) and try it when the first answers 401, or deploy and activate back to back (integration
  guide §5.1). Until the data processing agreement (DPA) is signed, use it only for tests with people who have
  consented. Your backend exposes three public HTTPS routes (the signed
  video, `tokenUrl` and `webhookUrl`), which you may limit to that IP as defence in depth, never as authentication: the
  HMAC signature, which `createWebhookHandler` and `createProcessorTokenHandler` verify, is what authenticates.
  **Self-hosted** (coming later), the three go on an internal listener. The service cannot reach `localhost`: to test
  on your machine, a public HTTPS tunnel or a deployment. Integration guide §2.5 and §5.1.
  `createProcessorClient` (`submit`, `getJob`, `retry`; a per-call limit `PROCESSOR_TIMEOUT_MS`,
  30 s; its `url` and each job's `videoUrl`, `tokenUrl` and `webhookUrl` must be `https:` unless they point at loopback,
  or `allowInsecureHttp: true` for a private network the traffic never leaves, never with a user or a password, and
  `engineBaseUrl` is always `https:` or loopback) and `ProcessorError` (the processor's `code`, `status`, `retryAfterMs`; the error body is read up to
  `PROCESSOR_ERROR_BODY_MAX_BYTES`, 64 KiB). `submit` also takes THAT capture's parameters: `taxonomy`
  (`ProcessorJobTaxonomy`, `{ contextId, hciId?, subcontextId? }`), `language`, `transcribeSteps` (`[]`: no transcription;
  absent: no transcription with the service and, with a processor you host whose client fixes it, the ones in its configuration) and `interimWebhook` (absent: the client's default, on with the service). With the service,
  `taxonomy.contextId` and `language` are required (otherwise 400 `E_BAD_REQUEST`); a client that fixes them in its
  configuration refuses a different value (400 `E_JOB_PARAMS_CONFLICT`). A malformed value is a `TypeError` at the
  call, and only the ones you pass travel. An account whose access is disabled gets 403 `E_CLIENT_DISABLED` on
  `submit` and `retry`; its jobs in flight finish. For what the processor calls back: `verifyProcessorSignature`
  (`X-Neuro-Signature`, with WebCrypto; clock tolerance `CLOCK_TOLERANCE_MS`, 5 min), `memoryNonceStore` (nonces
  for `NONCE_TTL_MS`, 10 min; one per handler, never shared), `createWebhookHandler` (body up to
  `WEBHOOK_BODY_MAX`, 1 MiB) and `createProcessorTokenHandler` (the `tokenUrl`; body up to `TOKEN_BODY_MAX`, 64 KiB).
  By default it hands the processor the tenant's developer token, which is not scoped to the capture. With
  `captureToken: { baseUrl }` (the Engine's URL), it asks the Engine for a **capture token** instead
  (`POST /token/capture`). That token only serves that capture's ingestion, its plan and its mechanic's stream, lasts
  30 minutes, and the processor asks again when it expires. The developer token never leaves the server.
  Recommended wherever your Engine offers that route (without it, the processor, Neurologyca's service too, receives
  the tenant's developer token for a few minutes); if it does not offer it, leave it off.
- **The wait for the interpretation.** A deferred job ends `succeeded` when the indicators **and** the Engine's
  interpretation are ready, or when it is known that the interpretation will not come. Meanwhile it is `interpreting`
  (up to 300 s by default): `getJob` returns it as such, never as a partial `succeeded`, and it **counts as in flight**.
  - ⚠️ **Deploy the processor that waits with a `capture-server` that understands `interpreting`** (this one does). A
    `createProcessorClient` that does not know that status rejects with `E_PROCESSOR_PROTOCOL` the `submit` and `getJob`
    answers that say `interpreting`, for the whole wait (up to 300 s), even with `interimWebhook` off, and a `complete`
    the phone retries gets a 503 until the job ends.
  - **The `succeeded` carries `interpretation`** (`ProcessorInterpretation`), in the webhook and in `getJob`: `'ready'`
    (it is there, the analysis came out `complete`, and `admin.analyze()` reads it from the cache without paying for
    it again), `'degraded'` or `'failed'` (it arrived, but the analysis came out that way: the indicators are fine; no
    call reads the stored analysis without redoing it: each `admin.analyze()` costs about 25 s and LLM tokens, and
    returns the new one or, if worse, the stored one;
    **never in a loop**), `'timeout'` (it did not arrive in time; it is not a `failed`), `'unknown'`
    (it was asked for and how it ended is not known: the event arrived without a readable status, the processor
    restarted during the wait, or the session was already processed by an earlier job, `outcome: 'already-processed'`,
    and the processor did not hear how it ended; then it may already be in the cache) or `'not-requested'` (it was not
    asked for). The three causes of `'unknown'` are told apart by `outcome` (`already-processed`) and by
    `processor.interpretation.reconnects` (`e.processor` in the webhook, `job.processor` in `getJob`): `null` on the restart, a number when the watch heard the event with
    no readable status; then the analysis is stored, the Engine treats its status as `null` and `/analyze` serves it
    from the cache. When to ask for it: integration guide §5.1. The webhook passes it on only when it is one of those six;
    otherwise it omits it. The text never travels in the webhook, nor do the HCIs: read the HCIs with `admin.getResults(...)` and the text with
    `admin.analyze()`.
  - **The interim notice.** If `interimWebhook` is on (with the service, by default, and turned off per job in
    `submit`; self-hosted, in `PROCESSOR_CONFIG`, off by default), a signed **non-terminal** webhook arrives when the job enters `interpreting`: `status: 'interpreting'`, with `report`
    and `processor` set to `null`. `createWebhookHandler` accepts it. Its delivery is tracked apart, in `getJob().interimWebhook`. It carries no `outcome`,
    `errorCode`, `errorMessage` or `retryable` (the handler drops them even if sent). ⚠️ **Before turning it on, check
    your `onEvent`:** one that treats every status other than `succeeded` as a failure misreads `interpreting`, closes
    the job (the token renewal is then denied and the wait ends in a false `timeout`) and does not delete the video.
    Update the handler first, then turn `interimWebhook` on.
  - **Deletion rule: delete the video at `interpreting` or at `succeeded`, whichever comes first**, and do not close the
    job before `succeeded`. The terminal event does not require the interim one to have arrived, and the interim one may
    arrive **after** the terminal one (a retried delivery): it must reopen nothing. Declared cost: without the interim
    notice (off, or lost) the video lives in the receiver until the terminal event, up to 300 s longer than with it.
  - **The `authorize` of `createProcessorTokenHandler`** must count `interpreting` as in flight (the processor may renew
    its token while it waits) and compare the pair `(userProtocolId, protocolMechanicId)` with what you stored **for the
    job** at `submit`, not with `receiver.manifest(captureId)`: after the interim notice the upload, manifest included, is
    already deleted, and that comparison would deny the renewal (the wait would end in a false `timeout`).
- **Sub-entry `@neurologyca/capture-server/node`:** `toNodeListener(handler)` (mounts any of the handlers on
  `node:http` or Express) and `localDiskStorage({ dir })` (the receiver's storage on local disk). ⚠️
  `localDiskStorage` serves small deployments: each upload start walks every stored state to
  count the quota, so its cost grows with the captures you keep (~0.5 s with 1,000 and ~3.8 s
  with 5,000). Delete (`receiver.remove`) what has already been processed and, at scale, use an `UploadStorage` of
  your own.
- **The types you implement** (the contracts a third party fulfils, exported as types):
  - `UploadStorage`, the receiver's storage (S3, GCS, your database), with its state and result types:
    `UploadState`, `UploadTombstone`, `UploadLease`, `UploadInit`, `UploadCreateResult` and `UploadAppendResult`. `create`
    has to be atomic with the quota, `append` conditional on the offset, `lease` a time-bounded lock between
    processes, and `remove(id, null)` has to be able to delete even if the state cannot be read (it is the GDPR door).
    A wait on its own lock that runs out is rejected with `UploadBusyError(captureId, 'timeout')`, and whatever it
    cannot answer safely, with `UploadStorageError`.
  - `NonceStore`, the nonce store of the webhook and of the `tokenUrl`: `seen(nonce, now)` **has to be atomic**
    (check and record in a single step; in Redis, `SET NX PX`; in SQL, a primary key and
    `INSERT … ON CONFLICT DO NOTHING`), and each handler needs its own, separate in its storage too.
  - `TokenSource` (`get()` and `invalidate(refusedToken?)`), if you do not use `createTokenSource`, and `TokenCache`, the
    shared cache that `createTokenSource` accepts.
  - `HandlerErrorHook` and `HandlerErrorContext`, the shape of `onError`.
- **The other exported types** are the options and results of each function, named after the function:
  `CreateTokenSourceOptions`, `CreateEngineProxyOptions`, `EngineRoute`, `ProxyCors`,
  `CorsOptions`, `EngineRouteName`, `EngineRouteSpec`, `CreateUploadReceiverOptions`, `UploadReceiver`,
  `UploadStateCode`, `CreateProcessorClientOptions`, `ProcessorClient`, `ProcessorSubmit`, `ProcessorCallOptions`,
  `ProcessorJob`, `ProcessorJobStatus`, `ProcessorWebhookDelivery`, `ProcessorWebhookStatus`, `ProcessorPurpose`,
  `SignatureVerdict`, `CreateWebhookHandlerOptions`, `ProcessorWebhookEvent`, `ProcessorInterpretation`,
  `CreateProcessorTokenHandlerOptions`, `ProcessorTokenRequest` and, in `./node`, `LocalDiskStorageOptions`.

## Startup reports

The browser can send a report of how the capture's startup went (the SDK's `startup.report`, in the integration
guide's «startup screen» section). `createStartupReportReceiver` is the piece that receives it, validates it and keeps
it.

**It is anonymous by design.** The browser sends the report with `navigator.sendBeacon`, which cannot carry an
`Authorization` header or any header of its own, and it has to leave while the page is closing. So the receiver cannot
ask for a credential; what bounds the damage is: an exact list of origins, an optional `authorize`, a body cap, a
global and a per-client rate, and a strict validation. **Do not mount it where an unauthenticated write is not
acceptable.**

```ts runnable
import { createStartupReportReceiver } from '@neurologyca/capture-server'
import { localDiskStartupReports, toNodeListener } from '@neurologyca/capture-server/node'

const receiver = createStartupReportReceiver({
  storage: localDiskStartupReports({ dir: './data/startup-reports' }),
  // Required and non-empty: the exact origins (scheme://host[:port]) the page is served from. Another or no `Origin` is a 403.
  allowedOrigins: ['https://app.example.com'],
  // Optional: one more gate, for example your session cookie. Anything but `true` is a 403. Note that a report sent from
  // an expired session, or at pagehide, is then dropped: that is the case that matters most, so leave `authorize` out unless you need it.
  authorize: (req) => (req.headers.get('cookie') ?? '').includes('session='),
  // Optional: a key per client (never stored) to limit reports per client; `null` skips that limit for the request.
  // This trusts the first `x-forwarded-for` entry: only behind a proxy that sets or overwrites the header (or use your platform's client-IP header).
  clientKey: (req) => req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
  // Defaults: maxBodyBytes 65 536, maxPerMinute 600, maxPerClientPerMinute 60, retentionMs 14 days, maxBytes 100 MiB.
})

// Mount `receiver.handler` (a WHATWG handler, `(Request) => Promise<Response>`) on the route the page sends to
// (`startup.report.url`), or in Node: `http.createServer(toNodeListener(receiver.handler))`.
const listener = toNodeListener(receiver.handler)

// Reading: one report per `startupId` (the one with the highest `seq`, the last one the page sent for that startup).
// `raw: true` returns every record; `since` and `until` are epoch milliseconds of reception.
async function lastDay() {
  return receiver.read({ since: Date.now() - 86_400_000 })
}

// Retention: the receiver sweeps by itself, at most once an hour, when a report arrives, and when the storage is full;
// the sweep runs after the answer, never inside the request. A server that gets few
// reports (or none for days) can also run it from a cron; it returns how many stored items it removed.
async function nightly() {
  return receiver.sweep()
}
```

What it answers (the body is empty on success; an error carries `{ error: { code, message } }`):

| Status | When |
|---|---|
| `204` | The report was validated and stored |
| `400` | The body is not JSON, or is not a valid report |
| `403` | The `Origin` is missing or not in `allowedOrigins`, or `authorize` did not return `true` |
| `413` | The body is larger than `maxBodyBytes` (64 KiB by default) |
| `429` | Over the global rate (600 a minute) or over the per-client rate (60 a minute, only with `clientKey`); with `Retry-After`. A refusal for the per-client rate does not spend the global quota |
| `405` | Any method other than `POST` |
| `507` | `E_STORAGE_FULL`: the report does not fit in `maxBytes` (100 MiB by default); with `Retry-After: 60`. The receiver starts a sweep at the same time, which removes the oldest until what is stored is at 90 % of `maxBytes` (or lower, to leave room for the refused report), and reports are accepted again once it ends |

**Validation.** Schemas 1 and 2 are validated strictly: closed sets of keys and values for every enumeration, bounded strings
and arrays, and numbers from 0 to `Number.MAX_SAFE_INTEGER`. Every report carries `mode`, `'live'` (a live capture or a
baseline) or `'record'` (a recording), so the two can be told apart; one without it is refused with a 400. A report with a `schema` above 2 and a sound envelope is not
lost: it is stored with `unvalidated: true`, bounded in depth (8 levels) and in size, so an SDK ahead of your receiver
loses nothing in silence. Read those records knowing nobody checked their content.

**Preparation reports.** Besides those of a capture (`kind: 'capture'`) and a baseline (`'baseline'`), the reports of
a preparation before starting arrive (`kind: 'prepare'`), each with its own `startupId`. Every report carries `level`,
`cutBy` and `prepared`, and the receiver demands that they match `kind` (otherwise a 400): a preparation carries
`prepared: null` and, live, a `level` (`'memory'` or `'cache'`; in record mode, `null`); a capture or a baseline
carries `level: null` and `cutBy: null`, and in schema 1 a baseline also `prepared: null`. `cutBy: 'capture'` says a capture or a baseline
of this client cut the preparation short: the one that waited for what was prepared, or one that started while a preparation that asks for no model still waited for its diagnosis. To join a capture with the preparation
it used, its `prepared.prepareId` is that preparation's `startupId`: `read()` returns both. The `prepared` block of a
capture carries `prepareId`, `level` (always `'memory'`: only a preparation loaded into the page can be lent) and, for
`face` and `speech`, what the capture did with each part: `'adopted'`, `'stale'`, `'unused'` or `'not-prepared'`. A
preparation's `startupId` is not an Engine id: it only joins reports. A capture of a page that never prepared has
`prepared: null`, and a preparation nobody adopted simply has no capture pointing at it.

**Schema 2.** `@neurologyca/capture` sends `schema: 2` when the report carries something schema 1 does not admit,
above all with its `keepPrepared` option: the `prepared` block on a baseline; `prepared.origin` (`{ face, speech }`,
each `'prepare'`, `'previous-session'` or `null`), when what was lent came from an earlier capture or baseline;
`prepared.prepareId: null`, when no part comes from a preparation; `prepared.faceReloaded` (boolean), when kodec had
to load the face again; and `kept` (boolean, only with `kind: 'prepare'`), on a preparation served from what the
client kept. Each is validated when present and accepted when absent; a schema 2 report that breaks those rules gets
a 400. With `prepareId: null` there is no preparation to join: `prepared.origin` says where each part came from.

```ts runnable
import { createStartupReportReceiver } from '@neurologyca/capture-server'
import { localDiskStartupReports } from '@neurologyca/capture-server/node'

const receiver = createStartupReportReceiver({
  storage: localDiskStartupReports({ dir: './data/startup-reports' }),
  allowedOrigins: ['https://app.example.com'],
})

// Each capture with the preparation it adopted (when the page prepared first). `read()` returns one report per
// `startupId`, so the capture and its preparation come back as two reports to join on `prepared.prepareId`.
async function capturesWithTheirPreparation() {
  const reports = (await receiver.read({ since: Date.now() - 86_400_000 })).map((r) => r.report as any)
  const preparations = new Map(reports.filter((r) => r.kind === 'prepare').map((r) => [r.startupId, r]))
  return reports
    .filter((r) => r.kind === 'capture')
    .map((capture) => ({ capture, preparation: preparations.get(capture.prepared?.prepareId) ?? null }))
}
```

**What is kept, and what is not.** The record is the validated body and `receivedAt`, nothing else. No header is kept
(no `User-Agent`, `Referer` or cookie: the report carries its own `userAgent` field, `null` when the page sets
`startup.includeUserAgent: false`), no IP, and the `clientKey` is used
only for the rate and is never stored. The body travels as the page sent it: whatever you put in `context` is in the
report, so do not put there personal data you do not want in it.

**`localDiskStartupReports({ dir, maxFileBytes })`** (from `@neurologyca/capture-server/node`) keeps one JSONL file per
UTC day (`startup-YYYY-MM-DD.jsonl`) and rotates to a new one past `maxFileBytes` (10 MiB by default).
- **One process per directory.** Appends and sweeps share one queue inside the process; there is no lock between
  processes. Two servers writing to the same directory can interleave and corrupt lines.
- Retention is by whole UTC day, and `sweep()` returns how many **files** it removed. Today's file being written is
  never swept for size (a file of an earlier UTC day is, as any other), and a torn last line (a crash while writing) is skipped on read.
- It is for a small scale: each append lists the directory, and `read` reads files whole.
- **Without a persistent disk** (most serverless platforms) write your own adapter against `StartupReportStorage`:
  `append(record)`, `read({ since, until })`, `sweep(now, { retentionMs, maxBytes })` and `bytes()`, the bytes it
  stores now. The receiver counts each record it adds as its JSON line in UTF-8 plus one byte, and reads `bytes()` when
  the first report arrives and after each sweep.
- **`maxBytes` holds at write time.** The receiver keeps count of what is stored and answers 507 to a report that does
  not fit. Since today's file is never swept for size, keep `maxFileBytes` well below `maxBytes` (with the defaults,
  10 MiB against 100 MiB): if that file alone took almost all of `maxBytes`, reports would be refused until the next
  UTC day, when the first refused report starts a sweep that can remove it.

⚠️ **A flood can push real reports out.** When `maxBytes` fills up, the sweep removes the oldest files first, whatever
they hold, and new reports get 507 while it runs:
someone who sends valid reports at the allowed rate for long enough can make real ones age out sooner than their
retention. The origin list, `authorize` and `clientKey` are what keep that costly; watch the volume if it matters.

## Error handling

The **administration** functions —`createEngineAdmin` and its methods, and the standalone functions they wrap
(`createUser`, `enrol`, `getResults`, `analyze`, `buildTenantKit`…)— return a promise that rejects with an
`EngineAdminError` (`code`, `status?`, `retryAfterMs?`, `cause?`), and so does `createTokenSource().get()` when the
Engine refuses the mint. `cause` carries the
Engine's raw response for inspection — **never** the `apiKey` nor the token: check that no route of your backend
serialises these objects to a log or an error tracker without filtering them first.

The HTTP pieces and the processor client have their own errors, and none of them is an `EngineAdminError`:

- **The HTTP handlers** (`createEngineProxy`, `createUploadReceiver().handler` and
  `.mediaHandler`, `createWebhookHandler`, `createProcessorTokenHandler`) **never reject**: every failure is a
  response shaped `{ error: { code, message } }`, and a 5xx without the exception's message. To see it, pass
  `onError`.
- **The receiver's methods** (`notify`, `markNotified`, `remove`, `sweep`) reject with `UploadBusyError`
  (`E_BUSY`: `reason` `'lease'`, `'reentrant'` or `'timeout'`), `UploadStateError` (`E_NOT_FOUND`, `E_UPLOAD_GONE`,
  `E_NOT_COMMITTED`; from `notify` and `markNotified`), `UploadStorageError` (`E_STORAGE`), a `TypeError` if the
  `captureId` is not a lower-case uuid, and `notify` with your own `onComplete`'s error, as is. `remove` can
  reject with the error of reading the state **after having deleted the capture** (see its JSDoc). `sweep` gathers
  several into an `AggregateError`. `signedUrl` throws `TypeError` with options that are not valid and an `Error` if
  the upload is not committed or was deleted; `manifest` returns `null` in that case.
- **The processor client** rejects with `ProcessorError` (the processor's `code`, `status`, `retryAfterMs`,
  `problems`) or, when its limit runs out or your `signal` aborts, with the abort's own error (a `DOMException` named
  `TimeoutError`, or your `reason`): there is no HTTP status to give it. A network failure propagates as is.
- **The constructors** (`createTokenSource`, `createEngineProxy`, `createUploadReceiver`, `createProcessorClient`,
  `createWebhookHandler`, `createProcessorTokenHandler`, `localDiskStorage`) **throw
  `TypeError`** when built with options that are not valid: the start-up fails, never a request.

The twenty-one codes of `EngineAdminError`, so that you can branch without reading messages:

| `code` | When | What to do |
|---|---|---|
| `E_ROLE_UNKNOWN` | The role name does not exist in the Engine. The message names the valid ones and `cause.allowedRoles` carries them as a list (read from `GET /users?role=`; `null` if the Engine did not give them) | Use one from the list. What each one means is not documented: agree it with Neurologyca |
| `E_NARRATIVE_INVALID` | `voice` or `depth` outside what the Engine's analysis accepts | Use `validateNarrative()` **before** writing: the Engine accepts them without validating and the refusal arrives at `/analyze`, after the capture |
| `E_PROTOCOL_DRAFT` | Thrown **only by `buildTenantKit()`**, which reads the catalogue and sees the real `status`: the protocol exists but is not `published` | Do not generate a kit on it. `enrol()` no longer tells this case apart — the Engine separates "draft" from "does not exist" only in the English prose of its 404, and guessing by text is a silent failure waiting for somebody to rename it, so there both come out as `E_PROTOCOL_UNKNOWN` |
| `E_PROTOCOL_UNKNOWN` | The protocol does not exist | It is told apart from the previous one **on purpose**: the Engine returns the same 404 with the same text for both |
| `E_PROTOCOL_DEPRECATED` | The Engine refused the enrolment with a **409** whose `reason` is `PROTOCOL_DEPRECATED`. **Terminal**: a retired protocol does not become enrollable again | Enrol in the `published` protocol that replaces it. `cause.publishedProtocolPid` names it, or comes back `null` if the lineage has no published one. An `archived` protocol, on the other hand, **is accepted** — 201 with `protocolNotice` |
| `E_CATALOGUE_NO_PID` | A catalogue row arrived without the `pid` it has to be joined by. It is not an HTTP failure —the response was a 200— but a response that cannot be joined | Report it to Neurologyca: the catalogue answered in a shape that cannot be joined. Joining by a missing key compares `undefined` with `undefined`, **and in JavaScript `undefined === undefined` is true**: `.find()` would return the first row and `.filter()` all of them, a well-formed and false tree. That is why a missing key is never skipped nor accepted: it becomes this error, naming the endpoint and the field |
| `E_USER_EXISTS` | There is already an `app_user` with that `externalId` | Reuse it, or use another identifier |
| `E_USER_UNKNOWN` | There is no user with that `externalId` | Create it first |
| `E_USER_BLOCKED` | **On any route**: the Engine answered 403 with `reason: "USER_BLOCKED"` — the user was blocked with `POST /users/{x}/block`. `createHttp` translates it, so no method skips it | Do not retry: until they are unblocked (with an `admin` credential, or with the one that created the user), all their activity is refused. Tell the person, do not treat it as an Engine failure |
| `E_CREDENTIAL_FORBIDDEN` | `enrol()` or `deleteUser()`: 403 **without** `reason`. Another credential created the user, and a `read_all` one only reaches those it created. (A user of another tenant does not get here: the Engine only looks in yours and answers 404, `E_USER_UNKNOWN`) | Call with the credential that created the user, or with an `admin` one of the same tenant. The message includes the Engine's hint when it gives one |
| `E_PROTOCOL_BASELINE` | `enrol()` on the baseline protocol: the baseline capture itself creates it and it cannot be assigned (400) | Do not enrol in it: enrol in the protocol of the session you want |
| `E_CONTEXT_NOT_ASSIGNED` | `enrol()`, only on superadmin tenants: 409 `CONTEXT_NOT_ASSIGNED`, no context of the tenant includes that protocol (a normal tenant sees `E_PROTOCOL_UNKNOWN`) | Assign the context to the tenant in the Engine, or choose another protocol |
| `E_USER_AMBIGUOUS` | `enrol()`, only on superadmin tenants: 409 `AMBIGUOUS_EXTERNAL_ID`, that `externalId` exists in more than one tenant | `cause.candidates` lists `{ tenantPid, tenantName }`: choose the tenant explicitly |
| `E_PROTOCOL_STATE_CHANGED` | `enrol()`: 409 without `reason` — the protocol changed state between the Engine's check and its insert | Read the catalogue again (`listProtocolLibrary()`) and retry |
| `E_RATE_LIMITED` | The Engine rate-limited the call | Retry after `retryAfterMs`, which comes in the error |
| `E_ENGINE_HTTP` | Any other HTTP failure of the Engine | Look at `status` and `cause` |
| `E_MINT_TIMEOUT` | `POST /token` did not answer within the mint's limit (`TOKEN_MINT_TIMEOUT_MS`, 20 s). A hung shared cache never causes it: it has its own limit and is skipped | Retry: the hung mint is discarded and the next call mints again |
| `E_KIT_NO_CONTEXT` | `buildTenantKit()`: the protocol is interpreted (the catalogue does not say `interpreted: false`) but its group carries no context id in the catalogue — a kit without `taxonomy.contextId` is a kit the browser SDK refuses when building `createProtocolClient` or `createRecordingClient` | Fix it in the protocol's group, in the Engine. There is nothing to do from this package |
| `E_KIT_TAXONOMY_UNREADABLE` | `buildTenantKit()`: `GET /catalog/contexts` failed, or came back in a shape this generator does not recognise | Retry. If it persists, it is a failure of the Engine's contexts catalogue — a kit generated on an unreadable catalogue cannot name its slots honestly, so it refuses to generate it |
| `E_AUDIENCE_INVALID` | `analyze()` / `analyzeForAudiences()` received a blank `audience` (`''` or only spaces) | The Engine treats a blank value as **absent** and silently uses the person's — pass a real value, or leave the option out entirely |
| `E_AUDIENCE_KEPT_PREVIOUS` | `analyzeForAudiences` asked for a fresh reading for an audience and the Engine, with a 200, kept one analysed before — a PREVIOUS reading of this SAME audience (the Engine's storage already filters by audience, so it cannot be another's). See the next section | The reading was not added to the result. Decide whether to retry the whole call or to degrade without that audience; `cause` carries `{ audience, raw, readingsSoFar }` |

## `audience`, `fromCache` and `correlationId`

Three pieces of `analyze()` / `analyzeForAudiences()`.

### `audience` no longer touches the person

`AnalyzeOptions.audience` travels as `audience` in the body of `/analyze`, **per request** — the Engine falls back to
the `app_user`'s `audience` only if you leave it out. Choosing an audience does not need
`PATCH /users/{externalId}`, so two readings of the same session for two different audiences do not step on each
other: **`analyzeForAudiences()` sends no `PATCH`** — each reading carries its own `audience` in its own request, and **it no
longer forces the recomputation**: it does not send `re_analyze` (see below), because the Engine caches by
`(session, audience)`, so asking for the same audience twice is a cheap read, not a new bill.

⚠️ A blank `audience` (`''`, or only spaces) is refused **before** calling the Engine, with
`E_AUDIENCE_INVALID`: the Engine treats a blank value as ABSENT and silently uses the person's,
so letting it through would be promising an audience that was never applied.

`AnalyzeResult.audienceRequested` (what YOU asked for, or `null` if you asked for nothing) and
`AnalyzeResult.audienceEvidence` (`{ profileName, audienceApplied }` — what the Engine says, without
this package judging it) always travel.

⚠️ **`audience_applied` is the name of TWO different fields, in two different places of the same response.**
`metadata.audience_applied` belongs to the interpretation service and always stays `null`. The useful one is at the
**ROOT** of the response, next to `from_cache` (for example, `audience_applied: "coach"`).
`audienceEvidence.audienceApplied` reads the root first and `metadata` as a fallback. **Even so, it is not a
verification by equality**: the Engine says that its root field is "the effective audience" — when you send an
override it is an echo of what was asked, not proof that it was applied — so it is not compared with
`audienceRequested`, neither a `throw` nor a silence, a warning. When evidence is missing or disagrees, `onWarning`
says so — **once per `http` instance, not once per reading**: a batch of audiences on the same client only sees the
warning on the first reading that lacks evidence, not on each one.

### `fromCache` rules; `reAnalyzed` derives from it

`AnalyzeResult.fromCache` is **`boolean | null`**, read directly from `from_cache` at the root of
the response (it is also `true` when the response carries `re_analyze_kept_previous: true`). `null` means
that the Engine **did not say** — it is not the same as `false` —, and it happens in two cases: an Engine
version that does not report it, or
`/analyze/lite` and `/analyze/stream` (neither of them reports it).

`AnalyzeResult.reAnalyzed` is not an echo of `opts.reAnalyze`: asking for `reAnalyze: true` does not mean the
Engine kept the new analysis (it may serve the stored one, `keptPrevious: true`). When the Engine sends
`from_cache`, `reAnalyzed` is simply `fromCache === false` — the Engine's word, not an
inference about what was asked. Only when `fromCache` is `null` does it fall back to
(`opts.reAnalyze === true && !keptPrevious`), which can only repeat what
was ASKED, not what really happened.

Each `AudienceReading` carries **`AudienceReading.fromCache`** — same type, same authority (it was called
`AudienceReading.reAnalyzed` in earlier versions; `analyzeForAudiences()` does not ask for `re_analyze`).

There are two paths on which the Engine discards the analysis it has just generated and returns, with
**HTTP 200**, the one it already had stored — even when asked `re_analyze: true`:

1. Generating the analysis fails and there is a previous analysis: the previous one is returned instead of
   propagating the error.
2. The new analysis comes out of **worse quality** than the stored one (`complete` > `degraded` > `failed` >
   absent/unreadable): the old one is kept.

In both cases the response carries `re_analyze_kept_previous: true` at the root of the JSON, exposed
as `AnalyzeResult.keptPrevious`.

`analyzeForAudiences` is where this hurts most: if it kept the previous one, the prose you were going to store
under the audience just asked for may be a **PREVIOUS reading of that SAME audience** — the
Engine's storage already filters by audience, so it cannot belong to another one. That is why it throws
`E_AUDIENCE_KEPT_PREVIOUS` instead of returning it as if it were the fresh reading that had just been asked for: a
kept reading is not the one that was asked for.

### `correlationId`: for the analysis, never for the capture

`AnalyzeOptions.correlationId` travels as `X-Correlation-Id` on that call — the 4th argument of
`Http.request` (see the JSDoc of `Http` if you compose your own `createHttp`).
Typically it is the `correlationId` that the `SessionReport` of that same capture already carries
(`onReport`, browser half): that way a call to `admin.analyze()` made after the
person has already closed the tab ends up in the SAME trace as their capture.

⚠️ **Three limits, and all three cost if ignored:**

1. **It belongs to the analysis, not to the capture.** The Engine only reads the header on `/analyze`,
   `/analyze/lite` and `/analyze/stream`. `/process-kpn-emo` uses its own
   transaction id and ignores it, so no frame batch carries it.
2. If you leave it out, **no header is sent** and the Engine mints its own — deliberate: an id
   minted here, in your backend, would join no hop above this package, which is the only thing
   the field is for.
3. **An invalid id is not refused — it is silently replaced** by a new GUID, and the response stays at 200. It can
   only be detected one hop further up, by comparing the `X-Correlation-Id` header that comes back with the one you
   sent — the one `createEngineProxy` returns and exposes to the browser.

## What this separation protects today, and what it does not

This package exists so that the `apiKey` never reaches the browser, and for that it works. But there is a
limitation worth saying out loud:

**Today, a token minted with the `apiKey` authorises administration too** — `POST /users`, `PATCH /users`, `DELETE /users`, `POST /user-protocols`, captures and
`/analyze`, all with the same Bearer. With the `createEngineProxy` proxy that token stays in your backend: the
browser receives none. **Without that proxy** (the previous path, your own endpoint), the
token your backend hands the browser to capture **can also administer your tenant**, and what follows in
this section is for that path.

While that remains so, **this separation is a courtesy of our SDK, not a boundary**: it protects
against mistakes, not against an attacker — whoever wants to get around it will not use this package.

### Two credentials: `admin` here, `read_all` for the browser

What does exist already is a scope per credential, `admin` or `read_all`, and the token inherits the
one of the credential that minted it. The recommendation:

- one **`admin`** credential for this package (creation, enrolment, deletion, results);
- another **`read_all`** one, only to mint the tokens you hand to the browser.

It cuts back the administrative actions (deleting, blocking, enrolling) on users that ANOTHER credential created
—which is why the browser's `read_all` should not create anybody: over its own users it can do everything—, but
it is **not** a capture token: a
`read_all` token can still capture and analyse on any `userProtocolId` of the tenant,
read `GET /users` and use `PATCH /users`, `POST /users` and the credential administration. **There is no
"capture-only" token.** The full list, in the integration guide, §8.

The design is already prepared for the day a "capture-only" token exists: **everything in this package goes through
`createHttp`**, so the day the Engine issues an administration token separate from the capture
one, one file changes and neither your code nor ours notices.

Meanwhile, two things you can do and we recommend:

1. **That the capture token has the shortest life your flow allows**, and that you mint it per
   session instead of reusing it.
2. **That your proxy to the Engine lets only the capture routes through.** The full list —thirteen
   routes, taken from the transport and not from memory, marking which ones are reads— lives in a single
   place: the integration guide, §3.3, "What goes through the proxy, and why".
   It is not repeated here so that it does not diverge. **Do not open `POST /users` nor `POST /user-protocols`**: this
   package takes care of that from your backend.

   **And inside `/analyze`, filter `re_analyze` and `reAnalyze` out of the body before forwarding it — in any case.**
   That route does have to pass so that the browser can read its own interpretation, but `re_analyze: true` is what
   makes the Engine generate the analysis again instead of serving what is already stored — and with the capture token
   in hand, any visitor can send it in the body of their request and force a re-analysis in a loop, each one a new
   generation. The browser SDK never sends that field, and **`analyzeForAudiences()` no longer sends it ever
   either** (above) — this package only sends it if YOU pass `reAnalyze: true` to `analyze()` directly — and then it
   sends **both keys**, `reAnalyze` and `re_analyze` (the deployed Engine versions do not all read the same one: some
   read `reAnalyze` and ignore the old one, others still read `re_analyze`). That does not make the filter
   unnecessary: it is your backend that decides when to pay for a re-analysis, never a visitor with the capture token.
   Your proxy must remove **`re_analyze` and `reAnalyze`** from any body it forwards to `/analyze`, never trust the
   value the request carries. Better still, forward only `userProtocolId` and `protocolMechanicId`, as
   `createEngineProxy` does: `audience` and `step` in the body also make the Engine generate a new, billed analysis.
   The response field, `re_analyze_kept_previous`, did not change.
