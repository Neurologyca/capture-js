# Changelog

All notable changes to `@neurologyca/capture-server` are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/). This package follows semver on a `0.x` line: a minor version may
break, and every breaking change is listed under **Breaking**.

`@neurologyca/capture-server` is the backend half of the Neurologyca capture SDK; `@neurologyca/capture` is the browser
half, with its own changelog. The integration guide is `docs/INTEGRATION.md` in `@neurologyca/capture`; on a backend
that does not install that package, read it in the repository named in this package's `package.json`.

## [0.22.0-rc.0] - 2026-11-27

This is a release candidate, published with the `next` tag: `latest` does not move. Install it with
`npm install @neurologyca/capture-server@next` or with the exact version.

Nothing breaks: without the new option, every route of the Engine proxy behaves as in 0.21.0. Pair it with
`@neurologyca/capture` 0.47.0-rc.0, whose `results: 'skip'` is the browser half of `participant`.

### Added

- **`createEngineProxy({ participant: true })`** (experimental), for a page used by the person being captured, who
  must not read their own measurements. The default is `false`; a value that is not a boolean throws `TypeError`.
  With `true`:
  - `results`, `analyze` and `analyze-stream` answer `403 E_ROUTE_CLOSED` without calling `authorize` or the
    Engine;
  - on `/process-kpn-emo`, a `triggerAnalysis` (in any spelling) that is not `false` is rewritten to `false` before
    forwarding: the capture goes in whole, and the interpretation is not asked for. The first rewrite is reported once
    through `onError`, with `{ piece: 'proxy', route: 'frames' }`;
  - the stream is not touched, and `baseline-get` and `baseline-post` stay open: if your backend asks for an
    interpretation of that session on its own, its `constellation.complete` still reaches the page through the stream.

  In the browser, capture with `captureProtocol({ results: 'skip' })` and read the results from your backend.
- **`E_ROUTE_CLOSED`**: the code of that 403, in the proxy's usual error body (`{ error: { code, message } }`).

### Changed

- **`bugs.url`** in `package.json` now points to the organization's support page.
- **`SECURITY.md`**: vulnerabilities are reported by email to a dedicated security address; it links the
  organization's security policy, which prevails over it, and asks not to include personal, face or voice data in
  reports.

### Fixed

- **The `baseUrl` of `createTokenSource` and `createEngineProxy`, the `url` of `createProcessorClient`, the
  `captureToken.baseUrl` of `createProcessorTokenHandler` and the base of the upload receiver's signed URLs now have
  their trailing slashes removed in linear time**: it could take quadratic time on a value with many repeated slashes.
  The results are identical.

## [0.21.0] - 2026-11-19

The first public release of `@neurologyca/capture-server` on npmjs.com. It holds your credential for the Neurologyca
Engine, the cloud API that computes the results, so that it never reaches the browser. It has no runtime
dependencies. Pair it with `@neurologyca/capture` 0.46.0 (which runs in the browser on `@neurologyca/kodec` 5.0.0,
the on-device analysis library): a 0.20.x backend refuses the startup reports of a face model that fails its
integrity check. If you are installing the package for the first time, start with its README and the integration
guide (see above); the section below is only for upgrading from the private previews.

### Upgrading from the private previews

The private previews (up to 0.20.1) were installed from a private registry. From this version on, the package comes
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
2. **Node.js `>=22.12`, before installing.** `engines.node` is now `>=22.12` (it was `>=20.3`): see **Breaking**.
   Upgrade the Node.js used to install and build, locally, in CI and in Dockerfiles, and the one your server process
   runs on; `node -v` must print 22.12 or later.
3. **Update the versions, without installing yet.** On a 0.x line `^0.20.1` does not reach `0.21.0`, nor does
   `^0.45.0` reach `0.46.0`, and the preview versions are not on npmjs. Edit the ranges in `package.json`, each only
   in the project that already uses that package: `"@neurologyca/capture-server": "^0.21.0"` in the project that runs
   your backend, and `"@neurologyca/capture": "^0.46.0"` in the project that runs in the browser. Adapt your code to
   the server changes under **Breaking**: an `https:` Engine URL (also the `engineBaseUrl` of a processor job) with
   no query or fragment, no `createTokenHandler`, `https:` processor URLs (or `allowInsecureHttp: true` on a private
   network), and `content-type: application/json` on the requests to `createEnrolmentHandler`. Step 4 installs.
4. **Regenerate the lockfile and install.** Your lockfile still resolves `@neurologyca/*` to the old registry. Delete
   the lockfile **and** `node_modules` (npm keeps a hidden lockfile there that can bring the old addresses back), then
   run `npm install` once. This also re-resolves your other dependencies within their ranges: review the diff before
   you commit it.
5. **Check.** `npm ls @neurologyca/capture @neurologyca/capture-server @neurologyca/kodec` shows the new versions of
   the packages this project uses: capture-server 0.21.0, plus capture 0.46.0 and kodec 5.0.0 where capture is
   installed. No lockfile names the old registry's host any more.

### Breaking

Relative to 0.20.1, the last private preview; if you are installing for the first time, nothing here applies to you.
Coming from an older preview, also read the changelog inside the preview you have installed: this list does not
repeat what changed before 0.20.1.

- **`createTokenHandler` is removed**, with its `CreateTokenHandlerOptions` type. It handed the browser an Engine
  token for your account, which could call the Engine directly and administer the account. The credential itself
  stayed on your server; the tokens it handed out carried its powers until they expired. What to do instead:
  - Use `createEngineProxy`: the page then needs no `getToken` and holds no credential at all. This is the path the
    integration guide follows, and the recommended one.
  - If your page must hold a token (no proxy, `getToken` in the browser), write that route yourself, behind your own
    authentication, as the integration guide shows in "Without `capture-server`: the previous path".
    `createTokenSource(...).get()` already returns `{ token, expiresAt }` (`expiresAt` in epoch milliseconds), the
    shape `getToken` expects. Create that token source with an Engine API key with scope `read_all`, never the key
    you use for administration. A token of that scope is not read-only: the integration guide lists what a token of
    that scope can do in the browser, which is why the proxy is the recommended path.
- **An Engine `baseUrl` that a credential is sent to must be `https:`, unless it points at loopback.** It applies to
  the `baseUrl` of `createTokenSource`, `createEngineProxy` and `createEngineAdmin`, to the `captureToken.baseUrl`
  of `createProcessorTokenHandler`, and to the `engineBaseUrl` of a job sent with `createProcessorClient` (the
  processor sends the Engine token there). Loopback is `localhost` (exactly that host name), `127.0.0.0/8` and `[::1]`; a
  name such as `sub.localhost` or `localhost.example.com` is not, and neither is a container or LAN host name such as
  `http://engine:8080`. There is no option to allow `http:`: use TLS, or reach the Engine through loopback. Any other
  `http:` URL throws a `TypeError` when the function is called, with the name of the function and of the option, and
  without repeating the URL; for example (do not match on the message text):
  `createEngineProxy: baseUrl must use https: unless it points at loopback (localhost, 127.0.0.0/8 or ::1) (the value is not repeated here)`.
  `buildTenantKit`'s `engineBase`, which this package only passes on as data, still accepts `http:`.
- **An Engine base URL may carry no query and no fragment**: a `?` or a `#` anywhere in it, even an empty one such as
  `https://engine.example/?`, throws a `TypeError` wherever an Engine base URL is accepted (`createTokenSource`,
  `createEngineProxy`, `createEngineAdmin`, `buildTenantKit`, the `captureToken.baseUrl` of
  `createProcessorTokenHandler` and the `engineBaseUrl` of a processor job). Every path is appended to the base as
  text, so a `?` or a `#` would turn the rest of the address into a query or drop it. The message, which you should
  not match on, now reads `… must be the absolute http(s) URL of the Engine, without credentials, query or fragment
  (the value is not repeated here)`.
- **`createProcessorClient` sends only over `https:`, unless a URL points at loopback or you set
  `allowInsecureHttp: true`.** It applies to its `url` (checked when the client is created) and to each job's
  `videoUrl`, `tokenUrl` and `webhookUrl`, and the `videoUrl` of `retry` (checked when you call them, before any
  request). Over `http:` the processor's API key, the video's signed URL and the Engine token served at `tokenUrl`
  would travel in clear. The new option `allowInsecureHttp` (`boolean`, default `false`) lets `http:` through to any
  host; use it only on a private network the traffic never leaves, such as a compose network. A signed URL from
  `receiver.signedUrl` built with an `http:` `baseUrl` that is not loopback needs it too. None of these URLs may carry
  a user name or a password, and `url` may carry no `?` or `#` at all, with or without the option; `engineBaseUrl`
  stays `https:` or loopback whatever the option says. A refused URL throws a `TypeError` that names the function and
  the field and does not repeat the URL; for example (do not match on the message text):
  `ProcessorClient.submit: videoUrl must use https: unless it points at loopback (localhost, 127.0.0.0/8 or ::1) or allowInsecureHttp is true (the value is not repeated here)`.
- **`createEnrolmentHandler` answers only a same-site JSON request.** A request without
  `content-type: application/json` (parameters such as `charset` are allowed) gets `415`, one with
  `Sec-Fetch-Site: cross-site` gets `403`, both before your `getSessionUser` and `rateLimit` run, and a body over
  16 KiB gets `413`. Send the enrolment from your page with `fetch` and a JSON body; a cross-site HTML form can no
  longer enrol a signed-in visitor.
- **`engines.node` is `>=22.12`** (it was `>=20.3`). Older Node.js versions are not supported, at install or at
  runtime: under one, npm warns on install, and refuses with `engine-strict`.

### Added

- **`createStartupReportReceiver` accepts the reason `integrity`**, which `@neurologyca/capture` 0.46.0 reports when
  a face model fails its integrity check. With capture-server 0.20.x those reports are refused with
  `400 E_BAD_REQUEST`, so upgrade both packages together.
- **`SECURITY.md`**: how to report a vulnerability privately, and which versions receive security fixes.

### Changed

- **`sideEffects: false`** in `package.json`: a bundler may drop the pieces of the package you do not import.
- **Every published `.js` and `.cjs` file carries a license banner**: a `/*! … */` comment with the package name and
  version, the copyright holder, the SPDX identifier `LicenseRef-Neurologyca-SDK-1.0` and the address of the license.
  The license requires keeping this notice; if you re-bundle, configure your minifier to keep `/*!` comments.
- `package.json` now names the homepage and the repository, and a page for reporting a problem besides the support
  address.
- **`createEngineProxy` forwards only `{ userProtocolId, protocolMechanicId }` on `/analyze` and `/analyze/stream`.**
  Every other key of the body (`re_analyze` and `reAnalyze` in any spelling, as before, and now also `audience`,
  `step` and anything else) is dropped: each of them could make the Engine generate a new, billed analysis on a
  visitor's request. The browser package sends exactly those two fields, so nothing changes for it.
- **Token mints do not follow redirects.** `createTokenSource`, `createEngineAdmin` and the `captureToken` mint of
  `createProcessorTokenHandler` refuse a redirect from the Engine instead of sending the API key or the token to
  wherever it points; the mint fails as a network error does.
- **`createEngineAdmin` refuses a token answer without a token and a positive `expiresIn`** with
  `E_ENGINE_HTTP`, instead of caching and sending an empty token.
- **An id of `.` or `..` is refused** (`TypeError`, before any request) by `updateUser`, `deleteUser`,
  `listEnrolments`, `getNextPosition`, `getResults`, `getProtocolResults` and `listSessions`, and as a job id by
  `createProcessorClient`'s `getJob` and `retry`: in a path, the URL
  parser would collapse it into another route.
- **`createEnrolmentHandler` gives the visitor the error's message only for `E_PROTOCOL_UNKNOWN`, `E_USER_UNKNOWN`
  and `E_PROTOCOL_BASELINE`.** Any other `400` or `404` keeps its status with `{ "error": "enrolment refused" }`,
  so the Engine's own message never reaches the visitor.
