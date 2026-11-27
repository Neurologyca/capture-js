# Changelog

All notable changes to `@neurologyca/capture` are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/). This package follows semver on a `0.x` line: a minor version may
break, and every breaking change is listed under **Breaking**.

`@neurologyca/capture` is the browser half of the Neurologyca capture SDK; `@neurologyca/capture-server` is the backend
half, with its own changelog. The integration guides ship in this package, in its docs folder.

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

