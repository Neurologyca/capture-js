Español · [English](INTEGRATION.md)

# Integrar `@neurologyca/capture` (Engine 2.0)

La guía de integración de `@neurologyca/capture` (navegador) y `@neurologyca/capture-server` (servidor). Cubre los
tres modos de captura, de punta a punta, con la API programática del paquete.

## 1 · Qué es esto: tres modos y quién hace qué

### 1.1 · Los tres modos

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

En los tres:
- **tú nunca decides cómo se habla con el Engine** (rutas, cabeceras, reintentos, reservas, liberaciones): lo hacen
  el SDK y `capture-server`;
- **tú siempre decides la interfaz y qué significa cada step** (con los datos que da `describeStep`);
- **la credencial del Engine nunca está en el navegador, y tras el proxy tampoco hay token**: el navegador habla con
  tu origen, y tu backend pone el token.

> 🔴 **Antes de capturar a nadie: [`PRIVACY.es.md`](PRIVACY.es.md).** Esto es **dato biométrico de
> categoría especial**, y ese documento es el inventario que tu registro de tratamiento necesita: qué
> sale del dispositivo, que el audio se capta **crudo**, que el transcrito **literal** entra en el
> prompt de un LLM, los ~145 MB que la transcripción descarga de un CDN de terceros, qué queda
> escrito en el terminal de la persona, y **qué borra —físicamente y sin vuelta atrás— el
> derecho de supresión**. Lleva también la sección de telemetría: qué mirar en `SessionReport` cuando algo va
> mal.

### 1.2 · Qué decides tú y qué decide el SDK

| Asunto | Tú | SDK / `capture-server` |
|---|---|---|
| Cómo se ve todo (pantallas, textos de interfaz, idioma) | ✔ | — |
| Recoger el consentimiento **antes** de `captureProtocol`/`captureBaseline`/`calibrateGaze`/`watchQuality`, y llamarlos sólo desde un gesto de la persona | ✔ ([`PRIVACY.es.md` §8](PRIVACY.es.md#8--consentimiento)) | — (abre la cámara en esa llamada, y el micrófono cuando toca; `calibrateGaze` y `watchQuality` sólo la cámara) |
| Cuánto dura un step cuando el Engine no lo dice | ✔ | — |
| Quién cierra un step (tope, botón, vídeo) | ✔, con `responseClock` como dato | — |
| Comprobar la duración de cada step contra el mínimo y el máximo del Engine | — | ✔ (`stepDurations`, §6) |
| Qué texto se enseña cuando hay varios, y declararlo (`mediaPid`) | ✔ | rechaza un `mediaPid` que no sea del step |
| Qué se dice en un step sin texto | ✔ | — |
| Si la persona puede rehacer, y qué pasa con un 409 | ✔, con `ConflictDetail` | traduce el 409 a una forma única |
| Rutas del Engine, validación, cabeceras, correlación, `reAnalyze` | — | ✔ (proxy) |
| Token: acuñar, cachear, inyectar | — | ✔ |
| Autenticar a su usuario delante del proxy y del receptor | ✔ (`authorize`) | se niega a construirse sin ella |
| Qué ids puede tocar cada usuario | ✔ (`authorize` con `ownsAll`, `checkManifest`) | lee los ids de la ruta o del cuerpo parseado; exige `checkManifest` y las dos comprobaciones de `ownsAll` |
| Cookie de sesión con `SameSite=Lax` o `Strict` | ✔ | rechaza `Content-Type` y `Sec-Fetch-Site` que no cuadran |
| Que `onComplete` sea idempotente por `captureId`, y reintentar lo no notificado | ✔ (`notify`, `pendingNotifications`) | serializa por `captureId`; el móvil reintenta el 503 |
| Reintentos, reanudación y tamaño de trozo | — | ✔ (el tamaño, del almacenamiento) |
| Cuándo se borra la copia local | — | ✔ (tras el 200 de `complete`) |
| Qué grabaciones pendientes subir en un dispositivo compartido | ✔ (filtrar por usuario) | el receptor rechaza las ajenas antes del primer byte |
| Avisar antes de cerrar y mantener la pantalla encendida | llamarlo, y decidir cuándo | ✔ (`guardUnload`, `keepScreenOn`, §4.2) |
| Pedir almacenamiento persistente | ✔ (`navigator.storage.persist()`, una línea) | — |
| Dónde se guarda la grabación (disco, S3, GCS) | ✔ (`UploadStorage`) | disco local por defecto |
| Retención de lo confirmado, y llamar a `sweep()` | ✔ | define qué es abandonado |
| Cuándo se envía al procesador y qué hacer con cada `errorCode` | ✔ (con la tabla de la guía) | — |
| Reserva en el Engine, su consumo y su liberación tras un fallo definitivo | — | ✔ (SDK y procesador) |
| `triggerAnalysis`, `sleepBand`, `captureId` propio | ✔ (opciones de hoy) | — |

### 1.3 · Instalar

Para el navegador hay dos formas, y no hacen lo mismo:

**(a) El bundle, sin `npm install`.** `dist/capture.global.js` pone la API del paquete en
`window.NeuroCapture` y no registra nada más al cargarse. Cópialo a tu propio origen y sírvelo:

```html
<script src="/capture.global.js"></script>
```

Expone la misma superficie que el paquete, a propósito: quien empiece
con el `<script>` y luego se mude a un bundler no tiene que reaprender ningún nombre.

> El paquete es público en npmjs.com, así que unpkg y jsDelivr también pueden servir `dist/capture.global.js`.
> Servirlo desde tu propio origen te deja fijar la versión y no depender de un tercero.

**(b) El paquete npm**, si usas un bundler. Se instala desde npmjs.com, sin token ni configuración de registro (trae
`@neurologyca/kodec` como dependencia):

```bash
npm install @neurologyca/capture
```

Importar el paquete **no registra nada** ni tiene efectos al cargarse (`"sideEffects": false`). La integración es la
vía programática (`createProtocolClient`, `createRecordingClient`), y el bundle la expone entera bajo
`window.NeuroCapture`.

Empaquetar y minificar el SDK con transcripción ya no la rompe: lo arregló kodec **4.0.2**, y este paquete depende de
kodec 5. [`TRANSCRIPTION-AND-BUNDLERS.es.md`](TRANSCRIPTION-AND-BUNDLERS.es.md) §6 explica quién sigue necesitando sus remedios: una
versión de kodec anterior a 4.0.2. Con **webpack** (Next.js incluido), kodec tiene que ser **4.2.2 o posterior**: en las
anteriores, webpack sustituye el `import()` con el que kodec carga MediaPipe por un módulo vacío, la compilación pasa con
el aviso «Critical dependency: the request of a dependency is an expression» y `init()` falla al ejecutarse, antes de
abrir la cámara, con «Cannot find module 'https://…'».

**(c) En tu backend, `@neurologyca/capture-server`** (`npm install @neurologyca/capture-server`). Va solo en el
servidor: importado en un bundle de navegador, su entrada `browser` lanza cuando el navegador la evalúa, es decir,
**al cargar la página**. El bundler la empaqueta sin quejarse: el error solo sale si alguien abre esa página.

## 2 · El servidor (`@neurologyca/capture-server`)

Cero dependencias de ejecución; Node ≥ 22.12 (`engines`), y la entrada principal también corre en Workers
(`exports["."]` publica `workerd`/`worker`). Cada pieza es un manejador WHATWG `(Request) => Promise<Response>` que **se
niega a construirse sin su función de autorización** (el webhook, sin su secreto: la firma del procesador es su
autorización); `toNodeListener` (de `@neurologyca/capture-server/node`) lo monta en `node:http`, Express o NestJS.
Cada pieza es además un **contrato HTTP** (§2.7): un backend en Python o Go lo implementa leyendo los bloques de esa
sección.

**Este es el camino recomendado, y es el oficial:** el navegador crea sus clientes **sin `getToken`**, con
`baseUrl: '/engine'`, y el proxy de esta sección pone el token del Engine en cada petición. El navegador no recibe
ninguno. `getToken` sigue existiendo, opcional, solo para quien no use este proxy (§2.9).

### 2.1 · La parte común: el token y el proxy del Engine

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

`createTokenSource` acuña con `POST {ENGINE}/token` y guarda el token hasta 60 s antes de que caduque
(`refreshMarginMs`), con una sola acuñación en vuelo; varios 401 sobre un mismo token cuestan una sola acuñación. Un 429
de `/token` es `EngineAdminError('E_RATE_LIMITED')`, y el proxy lo responde 503 `E_RATE_LIMITED` con `Retry-After`.
**Una acuñación tiene tope**:la lectura de la caché compartida, `POST /token` y su cuerpo, juntos, tienen
`TOKEN_MINT_TIMEOUT_MS` (20 s; `mintTimeoutMs` lo cambia, y tiene que quedar por debajo de los 30 s que el proxy espera
por un token, o el constructor lanza). Pasado, se aborta, todos los que esperaban esa acuñación reciben
`EngineAdminError('E_MINT_TIMEOUT')` (el proxy y los manejadores de token responden 502 `E_ENGINE`) y la acuñación se
descarta: la siguiente petición vuelve a acuñar, no se queda esperando una colgada, y la descartada ya no escribe en la
caché compartida aunque termine después. La caché tiene su propio tope, más corto (`TOKEN_CACHE_TIMEOUT_MS`, 2 s): una
caché que no contesta se salta (se acuña sin ella) y nunca es la causa de un `E_MINT_TIMEOUT`. Ningún error lleva la
`apiKey`. `ENGINE_BASE` es la URL **absoluta del Engine, `https:` salvo que apunte a loopback, sin credenciales, sin
query y sin fragmento**. Loopback es `localhost` (exactamente ese nombre), `127.0.0.0/8` y `[::1]`; un nombre de
contenedor o de la red local como `http://engine:8080` no lo es, y no hay opción para permitir `http:`: usa TLS, o
llega al Engine por loopback. `createTokenSource`, `createEngineProxy`, `createEngineAdmin`, el `captureToken.baseUrl`
de `createProcessorTokenHandler` y `processor.submit` (su `engineBaseUrl`) rechazan cualquier otra cosa —una URL
`http:` que no sea loopback, `user:pass@`, un `?` o un `#` (aunque estén vacíos), o una URL que no se puede analizar,
como `https//…`— con un `TypeError` al llamarlas, que nombra la función y la opción y no repite la URL: el `fetch` de
Node habría copiado la URL entera, contraseña incluida, en su error (el paquete de navegador hace lo mismo con su
`baseUrl`). `buildTenantKit` (su `engineBase`), que solo pasa la URL como dato, sigue aceptando `http:`, pero ni
credenciales ni query ni fragmento.

El proxy abre solo las 13 rutas que usa el SDK (`ENGINE_ROUTES`, §2.2), valida cada segmento y construye la URL del
Engine desde su plantilla (nunca concatena la recibida), descarta la query —salvo `?captureId=` en `cancel` (un uuid en
minúsculas; otro valor es 400)—, lee el cuerpo con tope (`maxBodyBytes`,
16 MiB por defecto) y **autoriza y reenvía el mismo objeto**: `JSON.parse` del cuerpo, rechazo (400) de dos claves de
primer nivel que coinciden al pasarlas a minúsculas, uuid en minúsculas, y reenvío de `JSON.stringify` de ese objeto.
En `/analyze` y `/analyze/stream` reenvía **solo `{ userProtocolId, protocolMechanicId }`**, los dos ids que autorizó,
que es exactamente lo que manda el SDK de navegador: `re_analyze`/`reAnalyze` en cualquier grafía, `audience`, `step` y
cualquier otra clave no llegan nunca al Engine (`step` se salta la caché de análisis y cada `audience` nueva es una
generación nueva, las dos facturadas a tu credencial). Más de 64 niveles de
anidamiento son 400 (`JSON.stringify` desborda la pila antes que `JSON.parse`). El Engine liga un cuerpo con dos
grafías a la **última** aparición de la clave, sin distinguir mayúsculas en ASCII y después de decodificar los
escapes (`UserProtocolId` cuenta como `UserProtocolId`); una `U` de ancho completo no liga. Sin el proxy, un cuerpo
con `userProtocolId` A y `UserProtocolId` B se autorizaría mirando A y el Engine lo ligaría a B. El proxy no depende de
ello: rechaza y re-serializa siempre.

**Dónde alojar el proxy: el tope de cuerpo.** El SDK corta cada paquete de frames a **3 000 000 bytes** como máximo (y
300 frames); un frame real pesa ~19,7 KB. Así que tu proxy, sea `capture-server` u otro, tiene que aceptar **al menos
4,5 MB** por petición. Fíjate en los topes por defecto de lo que pongas delante, que suelen ser menores: nginx
`client_max_body_size` 1 MiB, `body-parser` de Express 100 KB, las API routes de Next.js (Pages) 1 MB, las funciones de
Vercel 4,5 MB, AWS Lambda 6 MB. Un cuerpo de más vuelve como **413**, y el SDK lo trata como un fallo final del paquete
(`E_UPLOAD_FAILED`, §7.1) **al primer intento**: la sesión se pierde. Un tope suficiente no arregla una subida lenta:
a 30 fps la cámara produce unos 4,8 Mbps, y un enlace por debajo acumula frames hasta descartar los más viejos
(`backpressure`) o hasta que un paquete no llega dentro de `requestTimeoutMs` (15 s por intento). El **replay**
(`replayRecording`) corta solo por número de frames, así que quien reciba sus paquetes —el Engine, o, con un procesador
alojado por ti, un proxy si apuntas `engineBaseUrl` a uno— tiene que aceptar **al menos 10 MB** por petición.

**Los landmarks y los blendshapes viajan con 9 cifras significativas**, no con las 16-17 con que JavaScript escribe un
`float32`: `0.4906230866909027` sale como `0.490623087`. Nueve cifras devuelven exactamente el mismo `float32`, y el
Engine los lee como `float`, así que lo que guarda no cambia. Si tu proxy reescribe el cuerpo con otro lenguaje, que no
lea esos números como `double` para volver a escribirlos con más cifras: el Engine no las usaría, pero vuelven a viajar.

**Un 401 del Engine en `/analyze` y `/analyze/stream` no se reintenta** y llega tal cual: puede venir del servicio de
interpretación, no de tu token, y el mensaje del SDK no lo distingue. En las demás rutas, un 401 hace que el proxy
descarte ese token, vuelva a acuñar y reintente **una** vez; un segundo 401 llega al navegador. Los 401 de token del
Engine llevan `WWW-Authenticate: Bearer` (con `error="invalid_token"` cuando había token); el del servicio de
interpretación probablemente llega sin ella. Hoy el proxy no usa esa diferencia.

`analyzeTimeoutMs` del cliente no tiene tope superior en el SDK (solo suelo), pero tras el proxy el techo efectivo es
**300 s** en `/analyze` (`ANALYZE_TIMEOUT_MS`), 120 s en las rutas normales (`PROXY_TIMEOUT_MS`) y ninguno en
`/stream/*` y `/analyze/stream`.`proxyTimeoutMs(route)` dice cuál toca a cada una.

**La correlación (`X-Correlation-Id`) sobrevive al proxy en las dos direcciones.** El proxy la reenvía hacia el Engine
tal como llega del navegador, la devuelve con la respuesta, la expone (`access-control-expose-headers: X-Correlation-Id, Retry-After`) y, con `cors`, la admite en el preflight (`access-control-allow-headers: content-type, x-correlation-id`). El Engine solo la LEE en `/analyze`, `/analyze/stream` y `/analyze/lite`, y este SDK solo la manda en las dos primeras: cubre el análisis, no la
captura. Leerla de vuelta es la única forma de saber que el Engine sustituyó el id que mandaste por uno suyo, en
silencio y con un 200 (`onWarning({ code: 'correlation.replaced' })`, [§7.4](#74--avisos)). Si
haces de proxy a mano, lo que tienes que reenviar está en [§2.9](#29--sin-capture-server-el-camino-anterior).

### 2.2 · Qué ids trae cada ruta, y `ownsAll`

| # | `name` | Método y ruta | `up` | `pm` | `userId` | De dónde | Cuerpo |
|---|---|---|---|---|---|---|---|
| 1 | `protocol` | `GET /user-protocols/{up}` | ✔ | — | — | ruta | — |
| 2 | `plan` | `GET /user-protocols/{up}/mechanics/{pm}` | ✔ | ✔ | — | ruta | — |
| 3 | `sessions` | `GET /user-protocols/{up}/{pm}/sessions` | ✔ | ✔ | — | ruta | — |
| 4 | `baseline-get` | `GET /users/{userId}/baseline` | — | — | ✔ | ruta | — |
| 5 | `baseline-post` | `POST /users/{userId}/baseline` | — | — | ✔ | ruta | JSON |
| 6 | `stream` | `GET /stream/{up}` | ✔ | — | — | ruta | — |
| 7 | `context` | `POST /user-protocols/{up}/{pm}/context` | ✔ | ✔ | — | ruta | JSON |
| 8 | `query` | `PATCH /user-protocols/{up}/{pm}/query` | ✔ | ✔ | — | ruta | JSON |
| 9 | `frames` | `POST /process-kpn-emo` | ✔ | ✔ | — | **cuerpo** | JSON |
| 10 | `results` | `GET /results/{up}/{pm}` | ✔ | ✔ | — | ruta | — |
| 11 | `analyze-stream` | `POST /analyze/stream` | ✔ | ✔ | — | **cuerpo** | JSON |
| 12 | `analyze` | `POST /analyze` | ✔ | ✔ | — | **cuerpo** | JSON |
| 13 | `cancel` | `POST /user-protocols/{up}/{pm}/cancel` | ✔ | ✔ | — | ruta | vacío, con `Content-Type: application/json` |

(`up` = `userProtocolId`, `pm` = `protocolMechanicId`.) Cuándo pide el navegador cada una está en [§3.3](#33--lo-que-pasa-por-el-proxy-y-por-qué); qué no abrir, si
reenvías a mano, en [§2.9](#29--sin-capture-server-el-camino-anterior).

- `userProtocolId` y `protocolMechanicId` son uuid **en minúsculas**, en la ruta y en el cuerpo; otra grafía es 400
  `E_BAD_REQUEST`. El Engine los liga como `Guid` y un uuid en mayúsculas es el mismo para él y otro para tu base de
  datos.
- `userId` es tu `externalId`, y el proxy solo acepta `^[A-Za-z0-9_-]{1,128}$` tras decodificar. **Un `externalId`
  con `.`, `@` o `+` (un correo) recibe 404 `E_ROUTE_NOT_ALLOWED`** en las rutas de línea base, aunque el SDK lo
  codifique bien: usa identificadores opacos.
- `ownsAll(route, { userProtocol, user })` devuelve `true` solo si **todos** los ids de la ruta pasan su comprobación;
  las dos comprobaciones son obligatorias en el tipo, para que nadie olvide `userId`.
- `/analyze` exige los dos ids. El análisis del protocolo entero (sin `protocolMechanicId`) no pasa por el proxy: se
  pide desde el backend con `createEngineAdmin` (§2.10).

### 2.3 · La sesión del navegador: cookie, orígenes y el 401

Sin token en el navegador, la sesión es **tu cookie**, y el proxy y el receptor la protegen contra peticiones de otras
webs así:
- **La cookie, con `SameSite=Lax` o `Strict`.** Un formulario de otra web no puede mandar `Content-Type: application/json` sin preflight, y el proxy exige ese tipo en todo `POST`/`PATCH` (415 si no); el receptor exige
  `application/json` (inicio), `application/octet-stream` (trozos), `application/json` con `{}` o `X-Neuro-Upload: 1`
  (`complete`), y la ruta de abandono es un `DELETE`: todas fuerzan un preflight desde otro origen.
- **`Sec-Fetch-Site: cross-site`** sin `Origin`, o con un `Origin` fuera de `cors.origins`, es 403 `E_FORBIDDEN`. Un
  navegador que no manda esa cabecera solo cuenta con las dos defensas de arriba.
- **Otro origen (`cors`)**: con `cors.credentials` desde otro **sitio** (otro dominio registrable, como `*.run.app`), la
  cookie necesita `SameSite=None; Secure`; desde un subdominio del **mismo** sitio (página en `app.x.com`, proxy en
  `api.x.com`) basta `SameSite=Lax` con `Domain=x.com`. En los dos casos la defensa queda en el tipo,
  `X-Neuro-Upload` y `Sec-Fetch-Site`. `cors.origins` no admite `"null"` ni `"*"`, y cada entrada tiene que ser
  exactamente un origen.
- **Las dos mitades de otro origen.** El navegador solo manda la cookie a otro origen si la petición lo pide, así que
  con el proxy en otro origen hacen falta las dos: `cors: { origins: ['https://app.example'], credentials: true }` en
  el proxy y `credentials: 'include'` en el cliente (`createProtocolClient`, `createRecordingClient`; en
  `uploadRecording` y `urlTokenProvider` también existe, con el mismo nombre). Sin la del cliente, la cookie no viaja,
  `authorize` no ve sesión y todo es 403 `E_FORBIDDEN`. ⚠️ **El navegador solo manda las cookies que valen para el host
  del proxy**: una cookie solo de `app.x.com` no viaja a `api.x.com` (ponle `Domain=x.com`), y desde otro **sitio** la
  cookie es de terceros, que Safari/iOS bloquea por defecto y otros navegadores en modo privado: en ese caso, sirve
  el proxy bajo tu propio dominio para que sea el mismo sitio. Esto no saca nada del servidor: lo que viaja es la sesión de
  **tu** web, la que `authorize` necesita; la credencial del Engine nunca sale de tu backend. Si puedes servir el proxy
  en el **mismo** origen (un rewrite), no hace falta ninguna de las dos. Detrás del proxy no pases `getToken`: el proxy
  pone su propio token, y desde otro origen la cabecera `authorization` no pasa el preflight del proxy (solo acepta
  `content-type` y `x-correlation-id`, más lo que añadas en `cors.headers`).
- **El proxy no responde 401.** Su `authorize` devuelve un booleano: cualquier cosa distinta de `true` es 403
  `E_FORBIDDEN`. Si quieres un 401 «sin sesión», respóndelo **antes** del proxy, en tu propio enrutador. El
  receptor sí lo da: su `authorize` devuelve el sujeto, y `null` es 401 `E_UNAUTHORIZED`.
- **Un 500 que da el propio listener pierde las cabeceras CORS** (`toNodeListener`, cuando un manejador lanza o Node
  rechaza una cabecera al escribirla): un navegador de otro origen lo verá como un error de red, no como un 500. Los
  manejadores de este paquete no lanzan: responden su propio 500. El del receptor lleva CORS; el último recurso del
  proxy (una excepción fuera de `authorize`, que ningún camino conocido produce) sale sin CORS, igual que el del
  listener.

### 2.4 · El receptor de subidas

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

`receiver.handler` sirve las cinco rutas públicas de `uploadRecording` bajo `mountPath`: leer el estado (`GET /{captureId}`), empezar (`POST /{captureId}`, con el tamaño, el `mimeType` y el manifiesto), mandar un trozo (`POST /{captureId}/parts?offset=n`), confirmar (`POST /{captureId}/complete`, que guarda y llama a `onComplete`) y abandonar
una subida sin confirmar (`DELETE /{captureId}`). La que falta, el vídeo (la ruta 5 de §2.7), es
`receiver.mediaHandler` y nunca va en este listener: va en su propia ruta (§2.5). Cada ruta, con sus respuestas, en §2.7. Lo que se libera, quién y cuándo:

| Qué | Quién | Cuándo |
|---|---|---|
| La copia local (IndexedDB) | `uploadRecording`, con `rec.release()` | Tras el 200 de `complete` (guardado **y** notificado) o un 410 (ya procesada y borrada). Nunca antes |
| La reserva de la posición en el Engine (con `recording.reserve`) | **Nunca el navegador tras una subida.** La consume la repetición del procesador (mismo `captureId`); tras un fallo definitivo la libera el procesador con `releaseOwnReservation`; si no, la caduca el Engine (72 h tras el aviso de fin) | — |
| Los ficheros confirmados del receptor | El backend, con `receiver.remove(captureId)` | Tras el webhook `interpreting` o el `succeeded`, lo que llegue antes (§5.1), o por su política de retención |
| Las subidas a medias del receptor | El receptor con `sweep()`, o el dueño con `abandonUpload` | Pasado `abandonedAfterMs` sin tocar, o cuando el dueño lo pide |

Lo que conviene saber antes de desplegarlo:
- **`checkManifest` corre en la ruta de inicio, antes del primer byte**, y otra vez si el mismo sujeto repite el
  inicio. Pero el móvil reanuda con `GET` y sigue mandando trozos: **casi nunca repite el inicio**, así que un par
  revocado después del inicio no se vuelve a comprobar en los trozos ni en `complete`. El respaldo es tu
  `authorize` de `tokenUrl` (§2.5): que compruebe el par con la misma regla que `checkManifest`.
- **`checkManifest` corre bajo el candado de su captura**, acotado por `checkManifestTimeoutMs` (10 s): pasado, 503
  `E_BUSY` y no se crea nada. Que conteste rápido.
- **La cuota `maxOpenPerSubject` (3) cuenta solo subidas sin confirmar**: un sujeto con un par válido puede confirmar
  subidas sin límite, de hasta `maxBytes` (1 GiB) cada una. Lo acotan tu `checkManifest` y que borres
  (`receiver.remove`) lo ya procesado.
- **Un `state.json` que no se puede leer nunca impide todas las subidas**. Con
  `localDiskStorage`, al contar la cuota en la ruta de inicio: uno con la marca `committed` no cuenta contra
  nadie; uno sin ella cuenta como **una** subida abierta de **cada** sujeto que inicia, hasta que el barrido lo borre
  (pasado `tombstoneTtlMs`) o lo borres tú con `receiver.remove`. Con el `maxOpenPerSubject` por defecto (3)
  cuesta un hueco; ⚠️ **con `maxOpenPerSubject: 1` sí bloquea** todas las subidas nuevas mientras exista (429
  `E_TOO_MANY_OPEN`). Cada inicio que lo encuentra lo comunica a tu `onError` como `UploadStorageError` con
  `{ piece: 'receiver', route: 'start', captureId }`, y ese `captureId` es **el de la captura ilegible**, no el de la
  nueva: es la que hay que revisar o borrar.
- **Un trozo en vuelo por captura y proceso.** Un segundo trozo concurrente de la misma captura recibe 409
  `E_UPLOAD_CONFLICT` antes de leerse; el SDK lo reintenta.
- **`onComplete` tiene que ser idempotente por `captureId`**: el candado evita dos a la vez, no dos seguidas tras un
  fallo a medias. Con el procesador lo es solo: `POST /jobs` es idempotente por `captureId`.
- **`sweep()` lo llamas tú** (el receptor no arranca temporizadores: los Workers no los mantienen). Borra las subidas
  sin confirmar que llevan `abandonedAfterMs` (72 h) sin tocarse, **sin lápida**, y salta las que tienen el lease
  tomado. Después llama al `sweep` del propio almacenamiento, si lo tiene. Con `localDiskStorage`:
  - borra también una subida cuyo `state.json` no se puede analizar y que **no** tiene la marca `committed`, cuando
    ese fichero es más viejo que `tombstoneTtlMs` y ningún lease vivo la retiene;
  - **conserva** una así que **sí** tiene la marca (su vídeo puede ser la única copia: el móvil ya borró la suya) y la
    comunica a tu `onError` en cada barrido, como un `UploadStorageError` con `{ piece: 'receiver', captureId }`:
    revísala, o bórrala con `receiver.remove`;
  - conserva una lápida que no puede leer por un error de E/S, y cuenta como vivo un lease que no puede leer.
  Un fallo en una captura (un error de E/S que sigue tras los reintentos, un candado que no se libera) no corta el
  barrido de las demás, ni en el bucle del receptor ni en el del propio `localDiskStorage`: `sweep()` termina y luego
  rechaza con el primer error (o un `AggregateError`).
- **`receiver.remove(captureId)` es la puerta del RGPD**: borra la subida y, si estaba confirmada, deja una lápida
  durante `tombstoneTtlMs` (7 días por defecto, al menos 72 h) para que un móvil que todavía tenga su copia reciba 410
  y la libere en vez de volver a subirla. ⚠️ **Un `remove` que rechaza puede haber borrado ya la captura**: si el estado
  no se puede leer, borra igualmente sin lápida y vuelve a lanzar el error. Léelo como «el estado no se pudo
  leer», nunca como «no se borró nada»; repetirlo resuelve.
- **`notify` y `markNotified`:** `pendingNotifications()` lista lo confirmado y sin notificar, y `notify(captureId)`
  vuelve a correr `onComplete` bajo el candado. Rechazan con `UploadStateError`, cuyo `code` distingue «no existe»
  (`E_NOT_FOUND`), «borrada» (`E_UPLOAD_GONE`) y «sin confirmar» (`E_NOT_COMMITTED`); `notify` de una borrada
  resuelve sin hacer nada, para que un bucle de reintentos se pare ahí. Y `notify` puede rechazar con
  `UploadBusyError('lease')` **después** de que `onComplete` corriera, si el lease venció mientras tanto: es
  idempotente, y el siguiente intento la marca.
- **Escala de `localDiskStorage`** (en Windows/NTFS): cada `create` lee
  todos los `state.json` bajo un candado global; 38 ms con 0 capturas guardadas, 546 ms con 1 000 y 3 767 ms con
  5 000. Sirve a despliegues pequeños en una máquina con un disco local. Borra lo procesado, y a escala usa un
  `UploadStorage` propio con la cuota indexada (§2.6). Varios procesos en una misma máquina y un mismo disco están
  cubiertos (escritura posicional, `rename` atómico, lease por fichero); **un disco de red (NFS, SMB) no**.
- **El candado de fichero de `localDiskStorage` libera a quien lo retiene más de `maxHoldMs` (10 min)** aunque siga
  vivo: no hay *fencing*. Una operación sobre una captura tiene que durar muy por debajo de eso. Las demás ventanas
  residuales exigen que el proceso se pare (una pausa del recolector, un portátil suspendido).
- **`dir` tiene que ser privado de la cuenta del servicio**: la comprobación de que una ruta no sale de `dir` es
  léxica, y un *junction* o un enlace simbólico con nombre de captura dentro de `dir` haría que un borrado atravesara
  hasta su destino.

### 2.5 · Las rutas del procesador: el vídeo, `tokenUrl` y el webhook

El procesador llama a tu backend por tres rutas: descarga el vídeo (la URL firmada), pide el token del Engine
(`tokenUrl`) y avisa del resultado (`webhookUrl`). Dónde viven depende de quién aloja el procesador (§5.1): con el
servicio de Neurologyca, son **rutas HTTPS públicas**; alojado por ti, un listener interno. El bloque es el mismo en los
dos casos; solo cambia el origen, `base`.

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

- **Con el servicio de Neurologyca (por defecto): tres rutas HTTPS públicas.** `base` es el origen HTTPS público de tu
  backend (`PUBLIC_BASE_URL`), y de él salen la URL firmada del vídeo, `tokenUrl` y `webhookUrl`. El servicio acepta
  cualquier origen `https:` público. Rechaza en `submit` (400 `E_DESTINATION_NOT_ALLOWED`, §5.3) un `http:` o una URL
  con credenciales; un `localhost` o una dirección privada con `https:` se aceptan en `submit` y fallan cuando el servicio
  los llama: el trabajo falla `E_DESTINATION_NOT_ALLOWED` (reintentable) al pedir el token o al descargar, y un
  `webhookUrl` así no llega nunca (`webhook.status: 'failed'`); una redirección es `E_REDIRECT_REFUSED`. **Para probar en tu propia máquina**:
  el servicio no puede llamar a `localhost`. Usa un túnel HTTPS público (por ejemplo cloudflared o ngrok) y pon su
  origen en `PUBLIC_BASE_URL`, o despliega.
- **Limitar las tres rutas a la IP de salida del servicio es defensa en profundidad, no autenticación.** Esa IP (la da
  la consola de DevLab) es la misma para todas las cuentas: otra cuenta puede hacer que el servicio llame a tus rutas
  desde ella. Lo que te protege es la firma HMAC con tu `PROCESSOR_SECRET`, que `createWebhookHandler` y
  `createProcessorTokenHandler` verifican, y la firma de la URL del vídeo. No te saltes ninguna, limites por IP o no.
- **Alojado por ti (más adelante): un listener interno.** (1) Un listener que **no** se publica a internet, alcanzable
  solo desde la red del procesador; o (2), si tu backend solo tiene uno, rutas que tu balanceador solo deja alcanzar
  desde esa red. `base` es ese origen interno (`INTERNAL_URL`), y tiene que estar en la lista blanca de tu procesador
  (si no, `E_DESTINATION_NOT_ALLOWED`).
- **`createProcessorClient` solo envía por `https:`, o a loopback.** Su `url`, y la `videoUrl`, el `tokenUrl` y el
  `webhookUrl` de cada trabajo (también la `videoUrl` de `retry`), tienen que ser `https:` salvo que apunten a loopback
  (`localhost`, `127.0.0.0/8`, `::1`); si no, la llamada lanza un `TypeError` que nombra el campo y no repite el valor.
  Por `http:` viajarían en claro la clave de API del procesador, la URL firmada del vídeo y el token del Engine que
  sirve `tokenUrl`. Un origen interno `http:` que no es loopback, como una red de compose o un `receiver.signedUrl`
  construido con un `baseUrl` `http:`, necesita `createProcessorClient({ …, allowInsecureHttp: true })`, y solo en una
  red de la que ese tráfico no sale. Ninguna puede llevar usuario ni contraseña, `url` no lleva query ni fragmento, y
  `engineBaseUrl` es siempre `https:` o loopback, diga lo que diga `allowInsecureHttp`.
- **`mediaHandler` en su propia ruta o puerto, nunca como comodín.** Casa `/{captureId}/video` bajo **cualquier**
  prefijo: si tu enrutador le manda lo que no casa con nada, también contestaría bajo `/uploads/…` en el host público.
  La firma sigue protegiendo el vídeo, pero no lo expongas en más rutas que la suya.
- **La URL del vídeo es una credencial al portador en la query**, de 24 h por defecto y **nunca más de 7 días** ni más
  que la lápida (`min(tombstoneTtlMs, 7 days)`). No la registres (los registros de un proxy inverso la guardan);
  el procesador la guarda en su registro de trabajos; se revoca con `receiver.remove`, o rotando `urlSecret` (las
  invalida todas). Bajar `tombstoneTtlMs` no acorta las URLs ya emitidas.
- **`urlSecret` y `PROCESSOR_SECRET` tienen que ser distintos.** Con el mismo valor, quien tenga el secreto del
  procesador puede fabricar la URL del vídeo de **cualquier** captura, no solo de sus trabajos. Los dos, de al menos
  32 caracteres.
- **`exp` y `sig` se aceptan codificados con `%xx`** (`URLSearchParams` decodifica antes de comparar): es la misma
  credencial. Si construyes una caché o una lista de bloqueo, hazlo sobre los valores decodificados.
- **Un error de lectura a mitad del vídeo no puede cambiar el estado ya enviado**: el procesador ve una conexión que
  se cierra antes de `content-length` y comprueba el recuento de bytes.
- **`captureToken`, recomendado donde tu Engine ofrezca `POST /token/capture`.** Con `captureToken: { baseUrl }` (la
  URL del Engine), `createProcessorTokenHandler` entrega al procesador un **token de captura**: solo sirve para la
  ingesta de esa captura, su plan y el stream de su mecánica, dura 30 minutos y el procesador lo vuelve a pedir al
  caducar. El token de developer no sale de tu servidor. Sin él, el procesador —también el servicio de Neurologyca—
  recibe el token de developer del tenant durante unos minutos. Si tu Engine no ofrece esa ruta, déjalo apagado.
- **Sin `captureToken`, `tokenUrl` entrega el token de developer del tenant**: no está acotado a la captura y sirve para administrar.
  `authorize` decide **si** se emite, nunca **qué** puede hacer; por eso el ejemplo exige el `jobId` en curso
  (`interpreting` incluido) y compara el par con el que guardó **del trabajo** (§5.1). Con solo «el par casa con `receiver.manifest(captureId)`», quien tenga el secreto del procesador filtrado y cualquier
  captura confirmada todavía guardada, con su par, acuña tokens hasta que esa subida se borre. Cualquier respuesta
  distinta de `true` es 404 `E_NOT_FOUND`.
- **Los dos almacenes de nonces, separados**, y en un despliegue de varios procesos, **compartidos y atómicos**: un
  `NonceStore` tiene que registrar y contestar en un solo paso (`SET NX`, `INSERT … ON CONFLICT DO NOTHING`); un «leer y
  luego escribir» acepta reenvíos concurrentes. `memoryNonceStore` vale para un
  proceso. Construir los dos manejadores sobre el mismo objeto se rechaza, pero dos envoltorios sobre la misma tabla
  pasan esa comprobación: sepáralos también en su almacenamiento.

### 2.6 · Un almacenamiento propio (S3, GCS, una base de datos)

`UploadStorage` es la interfaz que implementa un adaptador (`UploadState`, `UploadTombstone`, `UploadLease`,
`UploadInit`, `UploadCreateResult`, `UploadAppendResult` se exportan con ella). Sus obligaciones:
- `partBytes` lo fija el almacenamiento: disco local 2 MiB; S3 multipart, partes de ≥ 5 MiB salvo la última y
  ≤ 10 000 partes (con 8 MiB, 78 GiB); GCS reanudable,
  múltiplos de 256 KiB y en orden.
- `create` es **atómico** con la cuota; `append` es **condicional** (escribe solo si el estado existe, no está
  confirmado y los bytes actuales son `expectedOffset`); `commit` cierra el multipart; `presign` es la prefirmada nativa
  (si existe, el receptor no firma la suya); `read` lee el objeto; `lease` es una fila con caducidad y escritura
  condicional, y su `release()` compara el testigo.
- `create(id, init, maxOpen, { onUnreadable })`: un estado que no puede leer al contar la cuota **no puede negar a
  todos los sujetos**. Si sabe que esa subida estaba confirmada, no cuenta; si no lo sabe, cuenta como una
  subida abierta de cada sujeto que crea. Lo comunica por `onUnreadable(captureId, error)` con el `captureId` ilegible:
  el receptor lo convierte en su `onError`. El cuarto argumento es opcional; un adaptador puede ignorarlo.
- `remove(id, null)` **no puede depender de poder leer el estado**: es la puerta del RGPD y tiene que abrirse también
  con datos corruptos.
- Un almacenamiento que no puede contestar con seguridad lanza `UploadStorageError` (`E_STORAGE`): el receptor
  responde 500 `E_STORAGE`, nunca «no hay nada». Una espera de candado agotada es `UploadBusyError(id, 'timeout')`
  (503 `E_BUSY`).
- `sweep?(now, { unreadableOlderThanMs, onCommittedUnreadable })` es opcional: recoge lo que el propio adaptador deja
  (lápidas vencidas, leases sueltos, temporales de una caída) y, con el segundo argumento, borra sin lápida las capturas
  con el estado ilegible más viejas que esa edad. Una que sepa **confirmada** la conserva y la comunica por
  `onCommittedUnreadable(captureId, error)`: el receptor lo convierte en su `onError`. Una edad que no sea un
  número finito y positivo de ms se rechaza con `TypeError`. El `sweep()` del receptor lo llama si existe, con
  `tombstoneTtlMs` como edad; un adaptador que ignore el segundo argumento deja esas capturas hasta un `remove`.

| Adaptador | `partBytes` | Estado (`bytes`, id de la subida, partes) | `lease` | `presign` |
|---|---|---|---|---|
| Disco local (`localDiskStorage`) | 2 MiB | `state.json` por `rename`, y la marca `committed` | fichero `lease` con `open('wx')` | — (firma el receptor) |
| S3 | 5–8 MiB | una fila con escritura condicional | fila con caducidad | URL prefirmada de `GetObject` |
| GCS | múltiplo de 256 KiB | una fila con escritura condicional | fila con caducidad | URL firmada V4 |

El paquete no trae adaptadores de S3 ni de GCS: lo escribes tú, cumpliendo las obligaciones de arriba.

### 2.7 · Los contratos HTTP, pieza a pieza

Si tu backend no es Node, esto es lo que tiene que hacer. Cada bloque es una petición y la respuesta exacta del
manejador de Node, comprobados en orden contra él.
`<*>` es un comodín; `<session>`, tu cookie de sesión; `<valid-signature>`, `<valid-exp>` y `<valid-sig>`, una firma
válida. Todos los errores tienen la forma `{ "error": { "code", "message" } }` (con campos al lado de `error` donde se
dice) y todas las respuestas llevan `Cache-Control: no-store`. Los bloques corren con el reloj parado en
2026-01-01T00:00:00Z (`1767225600000`): las horas que se leen en ellos salen de ahí.

**Proxy del Engine.** Orden de las comprobaciones (la primera que falla decide): `OPTIONS`/CORS; ruta (404
`E_ROUTE_NOT_ALLOWED`; un uuid en mayúsculas, 400 `E_BAD_REQUEST`) y método (405 `E_METHOD_NOT_ALLOWED`); origen (403
`E_FORBIDDEN`); tipo (415 `E_UNSUPPORTED_MEDIA_TYPE`); cuerpo (413 `E_BODY_TOO_LARGE`, 400 `E_BAD_REQUEST`); `authorize`
(403 `E_FORBIDDEN`; si lanza, 500 `E_INTERNAL`); acuñar (502 `E_ENGINE`, 503 `E_RATE_LIMITED`); reenvío, con el estado
y el cuerpo del Engine tal cual, también sus 4xx y 5xx; 502 `E_ENGINE` si el Engine no contesta o se pasa del plazo.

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

**Receptor de subidas.** `{captureId}` es un uuid en minúsculas; otra cosa, 400 `E_BAD_REQUEST`. El estado es el cuerpo
de toda respuesta 200/201 de las rutas 1–4: `{ bytes, size, committed, notified, partBytes, maxBytes }`; `committed`:
el vídeo está entero y es inmutable; `notified`: además, `onComplete` terminó. Antes que nada de cada ruta (1–4 y 6):
`OPTIONS` → CORS; autenticación → 401 `E_UNAUTHORIZED`; `Sec-Fetch-Site: cross-site` sin `Origin` o con uno fuera de la
lista → 403 `E_FORBIDDEN`; ruta desconocida → 404 `E_NOT_FOUND`; `{captureId}` → 400; método → 405
`E_METHOD_NOT_ALLOWED`; lápida → **410 `E_UPLOAD_GONE`** (solo existe tras borrar una confirmada). Las rutas que toman
el candado (2, 3, 4 y 6) pueden responder además **503 `E_BUSY`** con `Retry-After: 2` (`busyRetryAfterSec`), y
cualquiera, 500 `E_STORAGE` si el almacenamiento no puede contestar con seguridad. Los tipos se comparan sin parámetros
(`application/json; charset=utf-8` pasa).

| # | Petición | Respuestas |
|---|---|---|
| 1 | `GET {base}/{captureId}` | 200 estado · 404 `E_NOT_FOUND` (no existe **o es de otro sujeto**: no hay oráculo en la lectura, salvo la lápida, que responde 410 a cualquier sujeto autenticado; los ids son uuid v4 al azar) · 410 |
| 2 | `POST {base}/{captureId}` · `Content-Type: application/json` · `{ size, mimeType, manifest }` ≤ 1 MiB | 201 estado (creada) · 200 estado (ya era de este sujeto con los mismos datos) · 400 `E_BAD_REQUEST` (no es JSON) · 400 `E_MANIFEST_INVALID` (`size` no es un entero > 0; `mimeType` no es `video/*` o `audio/*` con parámetros de RFC 9110, en ASCII imprimible y ≤ 255 caracteres; el manifiesto no tiene `version` 1, el `captureId` de la ruta, el par en uuid minúsculas o `recorder.mimeType` igual a `mimeType`; o anida más de 64 niveles) · 403 `E_FORBIDDEN` (`checkManifest`) · 409 `E_CAPTURE_ID_CONFLICT` · 409 `E_MANIFEST_MISMATCH` · 410 · 413 `E_BODY_TOO_LARGE` (cuerpo > 1 MiB) · 413 `E_TOO_LARGE` (`size` > `maxBytes`) · 415 · 429 `E_TOO_MANY_OPEN` · 503 `E_BUSY` (también `checkManifest` pasado su plazo) |
| 3 | `POST {base}/{captureId}/parts?offset={n}` · `Content-Type: application/octet-stream` · `Content-Length` obligatorio | 200 estado · 400 `E_BAD_REQUEST` · 404 `E_NOT_FOUND` · 409 `E_ALREADY_COMPLETE` · 409 `E_OFFSET_MISMATCH` `{ error, bytes }` · 409 `E_UPLOAD_CONFLICT` (otro trozo de la misma captura en vuelo) · 410 · 411 `E_LENGTH_REQUIRED` · 413 `E_PART_TOO_LARGE` · 415 · 503 `E_BUSY` |
| 4 | `POST {base}/{captureId}/complete` · `Content-Type: application/json` y cuerpo `{}`, o `X-Neuro-Upload: 1` | 200 estado (`committed` y `notified`) · 400 `E_BAD_REQUEST` (el cuerpo no es `{}`) · 404 `E_NOT_FOUND` · 409 `E_SIZE_MISMATCH` `{ error, bytes, expected }` · 410 · 415 · 503 `E_NOTIFY_FAILED` + `Retry-After: 30` (`notifyRetryAfterSec`; confirmada, `onComplete` falló o se pasó de `onCompleteTimeoutMs`) · 503 `E_BUSY` (con `Retry-After: 30` mientras su `onComplete` sigue corriendo) |
| 5 | `GET {media}/{captureId}/video?exp={ms}&sig={b64url}` — **en `mediaHandler`**, no en `handler`; sin sesión: la firma es la autenticación | 200 el vídeo, `Content-Type` del inicio, `Content-Length`, `Content-Disposition: attachment` · 403 `E_BAD_SIGNATURE` · 404 `E_NOT_FOUND` (no existe o **no está confirmada**) · 405 · 500 `E_STORAGE` · 500 `E_INTERNAL` |
| 6 | `DELETE {base}/{captureId}` (el dueño abandona la suya; borra **sin** lápida) | 204 · 404 `E_NOT_FOUND` (no existe o es de otro) · 409 `E_ALREADY_COMPLETE` (confirmada: esa la borra el backend) · 410 · 503 `E_BUSY` |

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

**El vídeo** (`mediaHandler`, en su propia ruta, §2.5): sin sesión, la firma es la autenticación.
`HMAC-SHA256(urlSecret, "video.{captureId}.{exp}")` en base64url, con `exp` en ms epoch y en decimal canónico (sin
signo ni ceros a la izquierda; una sola grafía verifica), comparada en tiempo constante. Un `exp` o un `sig` repetido en
la query es 403. Con `storage.presign`, esta ruta no se usa.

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

**`tokenUrl` y el webhook.** Firma `X-Neuro-Signature: t=<epoch ms>,n=<uuid v4>,v1=<hex HMAC-SHA256(secret, "{purpose}.{t}.{n}.{rawBody}")>`, ±300 s (`CLOCK_TOLERANCE_MS`), nonce guardado 600 s (`NONCE_TTL_MS`), sobre los
**bytes** del cuerpo; `purpose` es `token` o `webhook`. Topes: 64 KiB (`TOKEN_BODY_MAX`) y 1 MiB (`WEBHOOK_BODY_MAX`).

- `tokenUrl`: `POST` con el cuerpo **exactamente** `{ jobId, captureId, userProtocolId, protocolMechanicId }` → 200
  `{ token, expiresAt }` · 400 `E_BAD_REQUEST` · 401 `E_UNAUTHORIZED` (la firma; el motivo, en el mensaje) · 404
  `E_NOT_FOUND` (`authorize` no dio `true`) · 405 · 413 `E_BODY_TOO_LARGE` · 500 `E_INTERNAL` (el almacén de nonces
  falló: no se acepta) · 502/503 si no se pudo acuñar.
- El webhook: `POST` con `X-Neuro-Delivery` y `X-Neuro-Job` (fuera de la firma: el `jobId` y el `captureId` que valen son
  los del cuerpo firmado) → 200 `{}` · 400 · 401 `E_UNAUTHORIZED` · 405 · 413 · 500 si `onEvent` lanza o falla el
  almacén de nonces (entonces no se acepta). Un 2xx detiene la entrega. Se reintenta (10 s, 30 s, 2 min, 10 min,
  30 min) ante red, un plazo vencido (el procesador espera **10 s** la respuesta), un 5xx, un 408 o un 429; **cualquier
  otro 4xx —también el 401 de una firma que no verifica— la da por perdida al primer intento**: mira `getJob`
  (`webhook.status: 'failed'`). Así que `onEvent` tiene que ser idempotente por `X-Neuro-Delivery` (`e.deliveryId`) y
  contestar rápido: si puede tardar (un `remove` que espera el candado), responde y termina el trabajo aparte, o cuenta
  con la repetición.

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

El backend también **llama** al procesador: `POST {processor}/jobs`, `GET /jobs/{id}` y `POST /jobs/{id}/retry`, con
`Authorization: Bearer <the processor client's apiKey>`. Ese contrato lo define el procesador;
`createProcessorClient` lo implementa, con un tiempo total de 30 s por llamada (`PROCESSOR_TIMEOUT_MS`). Una negativa
es `ProcessorError` con el `code` del procesador (`E_QUEUE_FULL`, `E_MANIFEST_INVALID`…), su `status` y su
`retryAfterMs`; `E_PROCESSOR_HTTP` si la respuesta de error no trae `code`, y `E_PROCESSOR_PROTOCOL` si un 2xx trae un
cuerpo que el cliente no entiende. Un plazo agotado o tu propio `signal` rechazan con el error del aborto, sin estado.

### 2.8 · Plazos, esperas y `onError`

- **`onError`** está en los cuatro manejadores (`createEngineProxy`, `createUploadReceiver` —sus rutas y
  `mediaHandler`—, `createWebhookHandler` y `createProcessorTokenHandler`; tipo
  `HandlerErrorHook`, con `{ piece, route?, captureId? }`, nunca el cuerpo ni un token): se llama con cada error que el
  manejador responde con un 5xx propio, y, desde `receiver.sweep()`, con cada subida confirmada que se conserva con el
  estado ilegible (§2.4), y, desde la ruta de inicio, con cada estado ilegible que encuentra al contar la cuota (con el
  `captureId` de esa captura). El 5xx del Engine que el proxy deja pasar tal cual no se comunica. Regístralo: sin él, esos
  5xx no dejan rastro en ninguna parte. Sus propios fallos se ignoran.
- **`onCompleteTimeoutMs`** (40 s): pasado, la petición de `complete` responde 503 `E_NOTIFY_FAILED` (reintentable) y
  `onError` recibe un `OnCompleteTimeoutError`, pero `onComplete` **no se para** y el candado y el lease no se sueltan
  hasta que termine (dos a la vez notificarían dos veces); si termina bien, la captura queda notificada. **Acota tu
  propio `onComplete`** (el cliente del procesador corta a los 30 s) y registra sus fallos con `onError`. Un fallo
  permanente (`ProcessorError('E_MANIFEST_INVALID')`) hay que resolverlo, o marcar la captura (`markNotified`), para
  parar los reintentos del móvil.
- **`lockWaitMs`** (45 s): ninguna espera detrás del candado de una captura pasa de ahí; después, 503 `E_BUSY` en las
  rutas (`Retry-After: 2`; `30` en `complete` mientras su `onComplete` sigue) y `UploadBusyError('timeout')` en los
  métodos.
- **Un `complete` puede durar `lockWaitMs + onCompleteTimeoutMs` (~85 s)**, más que el plazo de inactividad de 60 s de
  muchos proxies inversos: tu pasarela puede contestar **504** donde el receptor habría dado 503. El SDK trata un 504 en
  `complete` como un 503 y lo reintenta; si puedes, sube ese plazo por encima de 90 s.
- **Lo que el móvil ve al final depende de la última respuesta**: con un `onComplete` colgado más allá de
  todo el presupuesto, el móvil alterna `E_NOTIFY_FAILED` y `E_BUSY`; si la última fue `E_BUSY`, `uploadRecording`
  termina en `E_UPLOAD_NETWORK` con `status` 503, aunque la verdad sea «guardada, todavía sin notificar». Los dos son
  reintentables y la copia se conserva.
- **Cuerpos leídos antes de cualquier límite por sujeto**: la ruta 2 lee hasta 1 MiB y el proxy hasta
  16 MiB antes de que nada limite la concurrencia; N peticiones autenticadas a la vez retienen N × 1 MiB o N × 16 MiB
  de cuerpo, y el proxy, que lo decodifica, lo parsea y lo vuelve a serializar, varias veces eso en memoria.
  Acótalo en tu servidor (tamaño de cola, peticiones por sujeto).

### 2.9 · Sin `capture-server`: el camino anterior

Si tu backend no usa `createEngineProxy`, el navegador necesita un token (`getToken`) y tu
proxy reenvía a mano. **Lo que el navegador recibe es un token de developer de tu tenant**, que puede llamar al Engine
directamente y administrarlo ([§8](#8--lo-que-hoy-no-hay)); con el proxy de `capture-server` no hay token en el
navegador. `capture-server` no trae ningún manejador que le dé un token al navegador: esa ruta la escribes tú, y lo que
sigue es cómo hacerlo a mano.

`POST {ENGINE}/token` con `{ apiKey }` devuelve `{ token, expiresIn }`, donde **`expiresIn` está en
segundos**. El SDK espera `{ token, expiresAt? }` con **`expiresAt` en milisegundos epoch**:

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

Tres cosas que cuestan caro y no son obvias:

- **`urlTokenProvider` llama con `GET`.** Si tu endpoint sólo acepta `POST`, pide el otro método:
  `urlTokenProvider('/api/neuro/token', { method: 'POST' })`. Si el endpoint está en otro origen y decide por tu
  cookie, añade `credentials: 'include'` (§2.3). La llamada tiene un límite de 15 s
  (`{ timeoutMs }` lo cambia): un endpoint colgado ya no deja esperando para siempre al arranque ni
  al abandono, rechaza con `token endpoint did not respond within … ms`.
- **Los segundos de `expiresIn` puestos como `expiresAt` se descartan.** El SDK lo detecta (cualquier
  valor por debajo de 10¹²), emite `onWarning({ code: 'token.expiresAt' })` y cachea el token **sin
  caducidad**. El coste es un 401 hacia el minuto 61, del que se recupera re-acuñando una vez. Omitir
  `expiresAt` es equivalente y no genera aviso.
- **`POST /token` tiene límite de tasa: 10 por minuto por IP.** **Cachea el token**: es una petición por sesión en vez
  de una por usuario. El SDK, por su parte, deduplica los mints concurrentes.

⚠️ **Autentica ese endpoint, y acuña con una credencial `read_all` distinta de la que administra.**
Sin una comprobación de quién llama, es un minteador anónimo de tokens de tu tenant. Y lo que sale
de él **no es un token de captura**: es un token de developer de tu tenant, que puede todo lo que
permita el scope de su credencial (§8). Lo que haga tu proxy después reduce superficie, pero no es
una frontera: quien tiene el token en el navegador puede llamar al Engine directamente (§3.3).

El navegador pide contra tu origen (`baseUrl: '/engine'`) y tu proxy reenvía al Engine la cabecera
`Authorization: Bearer` que pone el SDK con el token de `getToken`. Así no dependes del CORS del Engine y el token viaja por una sola vía.

```nginx
location /engine/ {
  proxy_pass https://<your-engine-host>/;
  proxy_buffering off;          # essential: /stream/* is SSE, and buffered it does not flow
  proxy_read_timeout 1h;        # a long session keeps the SSE open
}
```

Dos requisitos que el proxy tiene que cumplir sí o sí:

- **`/stream/*` es Server-Sent Events.** Con buffering activado no llega ni un evento y la sesión
  parece colgada: sin resultados, sin error.
- **`POST /process-kpn-emo` lleva cuerpos grandes** (lotes de frames con 478 landmarks cada uno).
  Sube el límite de tamaño de cuerpo de tu proxy o verás 413 a mitad de captura.

#### ⚠️ La cabecera de correlación (`X-Correlation-Id`) tiene que sobrevivir el proxy EN LAS DOS DIRECCIONES

**El Engine LEE** `X-Correlation-Id` en tres endpoints — `/analyze`, `/analyze/stream` y
`/analyze/lite` — nunca en `/process-kpn-emo`. **Este SDK de navegador nunca llama a
`/analyze/lite`** — es otro producto (`GET`, multi-sesión) y `createProtocolClient` la rechaza por
nombre (§3.1) —, así que la cabecera sólo VIAJA, desde este paquete, en `/analyze` y
`/analyze/stream`. **El identificador cubre el análisis, no la captura** — ningún paquete de frames
lo lleva, ni falta que le hace.

Tu proxy tiene que hacer dos cosas, no una:

1. **Reenviar la cabecera hacia el Engine** tal como llega del navegador (`x-correlation-id` en la
   lista blanca de cabeceras salientes).
2. **Reenviarla DE VUELTA al navegador**, y **exponerla**: sin `Access-Control-Expose-Headers: X-Correlation-Id`, el navegador no puede leer la cabecera de la respuesta aunque tu proxy la haya
   reenviado de verdad — el `fetch` la recibe pero JavaScript no puede tocarla. Y esa lectura es la
   ÚNICA forma de detectar que el Engine sustituyó el id que mandaste:
   un id fuera de su alfabeto no se rechaza, se sustituye en silencio por un GUID nuevo y la
   respuesta sigue en 200 (`onWarning({ code: 'correlation.replaced' })`, §7.4).

Y si tu página y tu proxy no comparten origen, hace falta una tercera cosa que no tiene que ver con
`fetch` pero sí con el navegador: **`Access-Control-Allow-Headers` tiene que incluir
`X-Correlation-Id`** en la respuesta al preflight, o el navegador bloquea la petición entera antes de
que salga — con o sin la cabecera puesta.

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

Los ejemplos de referencia (en vivo y grabación), que Neurologyca entrega con la integración, sirven la página y el proxy desde el
mismo origen a propósito, así que el navegador nunca dispara ese preflight contra ellos — pero su
proxy, `createEngineProxy`, deja las dos cabeceras listas (y, con `cors`, el preflight) para el día
que sirvas la página desde otro origen: sin las dos, la correlación no sobrevive un proxy cruzado,
aunque sobreviva uno del mismo origen.

#### Lo que NO debes abrir

Si reenvías a mano: nada de administración. `createEngineProxy` ya no abre ninguna de estas (§2.2). En concreto:
**`/users` en todos sus métodos, incluidos `GET` y `/users/{x}/block`, SALVO `/users/{x}/baseline` (las filas 4 y 5
de la tabla de §3.3, si tu código usa el baseline); `POST /user-protocols`; la administración de credenciales del Engine; y `/catalog/*`.** De eso se encarga
`@neurologyca/capture-server` desde tu backend, donde vive la `apiKey`. El SDK de navegador no llama
a ninguna de ellas.

⚠️ **Cerrarlas reduce la superficie, pero no las hace inalcanzables.** El token que tiene el
navegador puede llamarlas directamente al Engine (§3.3). Lo que consiga con ellas depende del
scope de la credencial que lo acuñó: ver §8.

#### Cómo comprobar que no te falta ninguna

Haz una captura de prueba con la pestaña de red abierta y filtra por tu ruta de proxy: si algo
devuelve 404 y tu Engine no, es tu proxy. Ninguna petición del SDK va a `/taxonomy/*`:
si ves una, viene de otro código.

### 2.10 · Administrar el tenant: `createEngineAdmin`

La referencia completa de la administración —usuarios, inscripción, resultados, el manejador montable de inscripción
y lo que la separación en dos paquetes protege y lo que no— está en el README de `@neurologyca/capture-server`. Aquí, lo que
la captura necesita de ella: **de dónde salen los dos identificadores** que pide `captureProtocol`.
`createEngineAdmin({ tokens })` usa la misma `TokenSource` que el proxy y `tokenUrl`: una acuñación por hora para todo
el backend.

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

**El idioma de la interpretación es de la PERSONA.** Lo fija `narrative.language` al crearla (`narrativeLanguage` en el
Engine); si no lo pasas, `createUser` escribe `'en'` (`DEFAULT_NARRATIVE`) y la interpretación sale en inglés.
`transcribe.language` solo cambia la transcripción y `/analyze` no lleva idioma. El paquete no valida el valor. Para
cambiarlo en una persona que ya existe, `admin.updateUser(externalId, { narrative: { language: 'es' } })` y vuelve a
pedir la interpretación: `/analyze/stream` la genera siempre de nuevo (y se factura); `POST /analyze` devuelve la
guardada salvo con `reAnalyze: true`, que solo puede mandar tu backend (el proxy lo quita, §2.9).

`protocolPid` es el **uuid público** del protocolo, no el id numérico del catálogo. Lo da
`admin.listProtocolLibrary()` en el campo `pid` de cada entrada.

⚠️ **El id numérico no vale.** `POST /user-protocols` responde **400** a un número, nombrándolo. El campo sigue
tipado como «número o cadena» al otro lado a propósito, pero sólo para poder devolver ese 400
legible en vez de uno con el cuerpo vacío — no para aceptarlo.

⚠️ **No todo protocolo del catálogo es inscribible, y no siempre hay un sustituto.** `enrol()`
rechaza uno `deprecated` con `E_PROTOCOL_DEPRECATED` (terminal — el sexto motivo del `E_CONFLICT` de
la §7.1 es la misma cosa vista a mitad de captura, no al inscribir), pero **acepta** uno `archived`
igual que uno `published`, devolviendo `protocolNotice` en la respuesta. Ninguno de los dos casos garantiza que exista
una versión vigente de esa familia: `newProtocolPid`/`publishedProtocolPid` puede llegar `null` si el linaje no tiene
ningún protocolo `published`. No asumas que siempre hay uno: ver el manejo de errores en el README de
`@neurologyca/capture-server`.

⚠️ **Y lee el `protocolNotice`.** Si quien inscribe arrastra identificadores viejos y no mira ese aviso, **todas** las
inscripciones pueden caer sobre protocolos `archived`. Un protocolo archivado captura con normalidad —
archivar es la jubilación normal de una versión y cortar dejaría tirada a la gente que va a mitad—,
así que nada falla: simplemente mides contra una versión que ya no es la de referencia. Cuando
`protocolNotice.newProtocolPid` venga informado, reinscribe contra él.

#### De dónde sale el `protocolMechanicId`

`userProtocolId` te lo da `enrol()`. El `protocolMechanicId` te lo da **`admin.getNextPosition(userProtocolId)`**,
que devuelve la posición que toca capturar ahora:

```
{ userProtocolId, protocolMechanicId, order, mechanicName }
```

o `null` si la inscripción ya está completa. Es lo que necesita `captureProtocol`.

Otras dos vías:

- **`GET /user-protocols/{userProtocolId}`** a pelo desde tu backend, leyendo
  `nextProtocolMechanic.protocolMechanicId`. Es la ruta que `getNextPosition()` llama por dentro.
- **`client.getProtocolState(userProtocolId)`** desde el navegador: devuelve
  `next.protocolMechanicId` junto con la disponibilidad.

#### Los resultados no dependen del navegador

`admin.getResults(...)` y `admin.analyze(...)` leen la misma sesión desde tu backend cuando la
pestaña ya se cerró. Es la vía correcta para reintentar un análisis que falló por `E_AXES_MISSING`.

`admin.getResults(...)` trae además `speech`, por step: `questionText` (la pregunta mostrada, en el
idioma de la narrativa de la persona) y `transcript` (lo que se dijo), cada uno solo si tiene texto.
Es `null` si tu Engine aún no envía ese bloque. `admin.getProtocolResults({ userProtocolId })` lee
de una vez todas las mecánicas de una inscripción, cada una con su `speech`.

## 3 · En vivo

### 3.1 · El bucle

El navegador no lleva token: el proxy de §2.1 pone el suyo. Cómo se ve cada step y cuándo termina lo decides tú con
los datos del step (§6).

⚠️ **El consentimiento es tuyo, y va antes de la llamada.** El SDK abre la cámara —y el micrófono si hay transcripción
(en grabación, siempre)— cuando tu código llama a `captureProtocol` (o a `captureBaseline`, o a `calibrateGaze` o `watchQuality`, que sólo abren la cámara), no antes y sin preguntar
nada. Recoge el consentimiento **antes** de esa llamada y hazla sólo desde un gesto de la persona (un clic en tu botón,
después de aceptar): nada en el SDK garantiza ese momento, solo tú
([`PRIVACY.es.md` §8](PRIVACY.es.md#8--consentimiento)).

⚠️ **La cámara sólo se abre en un contexto seguro:** sirve la página por `https://` (o desde `http://localhost`). Por
`http://` con una IP, `captureProtocol` rechaza con un `TypeError`; `classifyMediaError(e)` lo da como
`'insecure-context'`. Para probar en un móvil, usa un túnel HTTPS.

Lo que en grabación es tuyo (§4.2) también vale en vivo: mantener la pantalla encendida (`keepScreenOn`), traducir un
fallo de cámara a un código (`classifyMediaError`) y preguntar ante `POSITION_RESERVED`, que en vivo es donde más se ve
(`startOrAsk`). Están en `@neurologyca/capture/helpers` y los explica §4.2.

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

`session.stepTiming()` (§6) da, bajo demanda, cuánto lleva abierto el step y si ya pasó el mínimo o el máximo que dice
el Engine: es lo que habilita un botón de «siguiente» o pinta una cuenta atrás. `describeStep` es la misma función en
`@neurologyca/capture` y en `@neurologyca/capture/record`.

El cliente, con todas sus opciones a la vista:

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

`taxonomy.contextId` es **obligatorio**: sin él, el servicio de interpretación resuelve el objetivo por la frase, en
silencio, con 200. El constructor lanza si falta, y lanza también si le pasas una opción de 1.5
(`narrative`, `lite_analysis`, `contextText`, `triggerAnalysis`, `interpretationTimeoutMs`), con el
motivo escrito en el mensaje. `triggerAnalysis` es el único de esos que **volvió, pero por captura**:
ver «Capturar sin interpretación», más abajo.

El handle expone nueve cosas:

| Método | Qué hace |
|---|---|
| `getProtocolState(userProtocolId)` | ¿Puede esta persona grabar hoy, y si no, por qué y hasta cuándo? Una llamada, tres peticiones debajo |
| `captureProtocol(opts)` | Abre la captura y devuelve el `ProtocolSessionHandle` |
| `retrieveResults(up, pm)` | Los HCIs guardados, sin capturar nada |
| `analyze(up, pm)` | Pide la interpretación. Lanza `AnalysisFailedError` si vuelve `status: "failed"` |
| `getBaselineInfo(userId)` | El baseline del usuario, o `null` si no tiene |
| `openStream(userProtocolId, opts?)` | Abre el stream de la asignación antes de su captura, para oír los eventos del baseline; el `captureProtocol` de ese `userProtocolId` en este cliente reutiliza su conexión. Ver §3.3, «Baseline antes de la captura» |
| `captureBaseline(opts)` | Graba el baseline del usuario y lo manda al Engine. `{ userId, source, durationMs?, onStarted?, onProgress?, signal?, qualityFlags?, onQualityFlags?, stopOn? }`. `durationMs` por defecto **30 000**, rango `[1 000, 60 000]`, entero — fuera de ahí lanza `BaselineRequestError` (§7.2) **antes** de abrir la cámara. Devuelve `{ complete, missingOrders, packetsReceived, packetsExpected, framesSent, framesReceived, framesReceivedWithoutFeaturesMeta, framesReceivedWithoutFace, framesSentWithoutFeaturesMeta, framesWithoutPose, framesSentWithoutFace, framesMalformedDropped, packets, baselineAttemptId?, qualityFlags }`. `baselineAttemptId` es el id del Engine para el intento (ausente cuando no lo manda; §3.3, «Baseline antes de la captura»). `complete` es `true` (el Engine confirmó la secuencia entera) o `null` (el Engine no lo informó); **nunca `false`**, porque una captura incompleta lanza `BaselineIncompleteError` (§7.2) en lugar de resolver — `framesReceivedWithoutFeaturesMeta` es lo que el SERVIDOR confirmó (`null` si no lo dijo); `framesReceivedWithoutFace` es el número de frames sin cara que contó el SERVIDOR, sumado en sus respuestas (`null` si no lo dijo); `framesSentWithoutFeaturesMeta` es lo que EL CLIENTE contó él mismo entre lo que sí mandó, nunca `null`; `framesWithoutPose` cuenta los frames ENVIADOS con cara y sin `headPose`; `framesSentWithoutFace`, los enviados sin cara (landmarks y blendshapes vacíos, `headPose: null`, sin `rppg`); `framesMalformedDropped`, los que NO se mandaron porque landmarks y blendshapes no concordaban (aviso `frames.malformed`). `qualityFlags` (`false` o `{ thresholds?, raiseMs?, clearMs?, gapMs? }`) apaga o ajusta los flags de calidad; un valor fuera de rango lanza `BaselineRequestError` y una clave desconocida `UnknownOptionError`, los dos **antes** de abrir la cámara. Vigilan desde el frame siguiente al primero con cara y pose hasta que se cierra la ventana: `onQualityFlags` salta con cada cambio en ese tramo, con `stepOrder: null`; el `qualityFlags` del resultado es su resumen (`steps: []`), `null` con `qualityFlags: false`; y `SessionReport.hiddenMs` cubre el mismo tramo. `stopOn` (`{ [flag]: ms }`, apagado por defecto) corta la línea base en ese tramo en cuanto un flag lleva levantado esos ms, contados desde que se levanta (así que `raiseMs + ms` sin cara para `no-face`): la promesa rechaza con `CaptureQualityError` (`flag`, `ms`) y **no se envía el Final**; los flags por frame cuentan tiempo de medio y un hueco o una pestaña oculta cortan su racha, `hidden` y `no-frames` cuentan tiempo de pared (`no-frames` nunca corta una pestaña oculta; `hidden` corta como tarde al volver, porque una pestaña oculta ralentiza los temporizadores); un flag que no se puede evaluar nunca corta. Un flag desconocido lanza `UnknownOptionError`, una duración que no es un número finito > 0 o un `stopOn` con `qualityFlags: false` lanza `BaselineRequestError`, los dos **antes** de abrir la cámara. Una sola captura por `userId` a la vez en esta página — una segunda mientras la primera sigue en vuelo también lanza `BaselineRequestError` (§7.2) |
| `calibrateGaze(opts)` | Calibra el tracker de la mirada antes de la baseline, como captura propia: abre la cámara, alimenta el tracker mientras `gaze.calibrate()` enseña sus puntos, para y resuelve con el `CalibrationReport` (también con `ok: false`). `{ gaze, source, onTarget, points?, managedBySdk?, onNotice?, signal?, onStarted? }` (`CalibrateGazeOptions`). No manda nada al Engine ni abre el micrófono. Sólo en vivo. Ver §3.3, «Calibrar la mirada antes de la baseline» |
| `watchQuality(opts)` | Vigila los quality flags de la cámara sin enviar nada al Engine, para colocar a la persona antes de la baseline: abre la cámara y resuelve, con el primer frame de kodec (con cara o sin ella), con un `QualityWatch` cuyo `stop()` resuelve con el `QualitySummary` y cuyo `done` rechaza si se pierde la cámara o aborta tu `signal`. `{ source, onQualityFlags?, onQualityValues?, qualityFlags?, signal?, onStarted? }` (`WatchQualityOptions`, al menos uno de los dos callbacks). No abre el micrófono. Sólo en vivo. Ver §3.3, «Comprobar la colocación antes de la baseline» |

La sesión se conduce por steps:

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

**El orden es estricto y no se salta ninguno.** Un hueco en la numeración deja el step esperando para
siempre mientras todas las respuestas siguen siendo 202. `session.plan` te da los steps ya ordenados
por `order` — el servidor no garantiza que vengan ordenados y quién es el último decide dónde va el
`triggerAnalysis`. Con `stepOrder: 'any'` (experimental) eso cambia: §3.7.

### 3.2 · `stop()` y su `CaptureOutcome`

**Lo que devuelve `stop()`**. En vivo, un `CaptureOutcome`
(el tipo se exporta del paquete): `status` (`'complete' | 'timeout' | 'invalidated' | 'cancelled'`),
y `hcis`, `hcisByStep`, `frameCount`, `interpretation` y `structured` tal como llegaron a `onResult` y a
`onInterpretation`. Lo que no llegó es `null`, nunca `0` ni `{}`: `interpretation` es `null` también con
`triggerAnalysis: false`, y `structured` también con `interpretation: 'stream'`, porque ahí llega después, en
`onInterpretationDetails`. Los callbacks siguen saltando igual; esto es el mismo dato, devuelto. Un
`stop()` con steps pendientes rechaza con `PlanIncompleteError` y no deja nada memorizado (el `stop()`
correcto de después funciona); desde el primero que pasa esa comprobación, **todas las llamadas
devuelven la misma promesa**, también por el handle del cliente. Tras `abort()` (o durante uno que aún
está cancelando, al que espera) resuelve con `status: 'cancelled'`; si ese `abort()` rechaza (por
ejemplo, porque tu `onWarning` lanzó dentro de él), el `stop()` que lo esperaba rechaza con el mismo
error. Si llamas a `abort()` mientras `stop()` espera, `stop()` también resuelve `cancelled`, sin
interpretación (la que llegue tarde se descarta), pero no siempre al acabar `abort()`: si en ese momento
hay una lectura de `/results` en curso, `stop()` la espera (acotada por el plazo de la petición) y
**conserva los HCIs que traiga, aunque lleguen después del `abort()`**. En ese caso `onResult` y el
estado `results-ready` llegan **después** de `cancelled`; si esa lectura vuelve vacía o falla, no hay
`onError` y `hcis` es `null`. Trata `cancelled` como el final de la sesión, no como «no hay datos»: mira
`hcis`. Tras `cancelled` no se llama a `onError`. Entre `stop()` y `abort()` se manda, como mucho, un `cancelSession`. Si el `stop()` falló, cada
llamada posterior rechaza con ese mismo error. En modo grabación resuelve con el `RecordingResult` (el mismo
objeto que `result`, con `storage` diciendo dónde están los bytes) y rechaza si la grabación se perdió
o se abortó.

**Qué dice `SessionReport.endedBy` después del último `step.end()`.** Dice **qué método cerró la
sesión**, y nada más: `'abort'` si se llamó a `abort()` (aunque sea después del último `end()`); si no, `'error'` si el
procesado falló o la sesión quedó inválida, y `'stop'` en otro caso. Por tanto:

- **Cierras con `stop()`** → `endedBy: 'stop'` (o `'error'` si el procesado falló o la sesión quedó
  inválida).
- **Cierras con `abort()` después del último `end()`** → `endedBy: 'abort'`, **siempre**. Si tu
  backend recoge los resultados y la página no necesita esperarlos, este es **el cierre normal de
  ese flujo, no un fallo**: el último `Final` ya fue aceptado, la sesión se completa en el servidor,
  **no se cancela la posición** y el SDK emite una vez el aviso `abort.too-late` (§7.4), que en ese
  flujo es informativo. Con `triggerAnalysis` (por defecto) la interpretación ya está facturada.

`endedBy` **nunca** dice si el análisis llegó: para eso, `onError` y tus propios resultados. Un
filtro de «sesiones sanas» sobre `endedBy === 'stop'` descartaría todas las de un flujo que cierra
con `abort()`, y conservaría alguna que falló.

### 3.3 · Lo que pasa por el proxy, y por qué

Con `createEngineProxy` (§2.1) las trece rutas que usa el SDK ya están abiertas (`ENGINE_ROUTES`, §2.2), y ninguna
otra; en las dos rutas de análisis el proxy además reenvía solo los dos ids (ni `re_analyze`, ni `reAnalyze`, ni
`audience`, ni `step`). Esta sección dice
qué pide el navegador por cada ruta y cuándo, lo que eso significa para tu producto (el orden de entrega de `stop()`,
qué cuenta como `complete`) y, si reenvías a mano (§2.9), lo que tu proxy tiene que abrir. Lo que **no** hay que abrir
y cómo comprobarlo está en §2.9.

**Si reenvías a mano, ésta es la tabla que decide si tu integración funciona o falla en silencio.** Son **trece
rutas** — seis de lectura y siete de escritura.

Abrir de menos casi nunca da un error claro: lo normal es que algo se degrade en silencio y el fallo
aparezca minutos después, con la captura ya hecha.

**No hay rutas de catálogo (`/taxonomy/*`).** El SDK no las pide, y si tu proxy las tenía abiertas puedes cerrarlas.
Los ids de tu taxonomía te llegan con la configuración con la que se te entrega la integración.

| # | Método | Ruta | Tipo | Cuándo la pide el navegador |
|---|---|---|---|---|
| 1 | `GET` | `/user-protocols/{userProtocolId}` | lectura | Al arrancar: posición siguiente, checklist, progreso, `baselineWarning` y disponibilidad |
| 2 | `GET` | `/user-protocols/{userProtocolId}/mechanics/{protocolMechanicId}` | lectura | El plan de steps de esta posición |
| 3 | `GET` | `/user-protocols/{userProtocolId}/{protocolMechanicId}/sessions` | lectura | Intentos previos: la guarda de sesión sucia, y luego en bucle de 3 s mientras se cierra |
| 4 | `GET` | `/users/{userId}/baseline` | lectura | Sólo si tu código llama a `getBaselineInfo()`. La captura no la usa |
| 5 | `POST` | `/users/{userId}/baseline` | escritura | Sólo si tu código llama a `captureBaseline()`. La captura no la usa |
| 6 | `GET` | `/stream/{userProtocolId}` | lectura (**SSE**) | Abierta durante toda la sesión; se reabre si se corta |
| 7 | `POST` | `/user-protocols/{userProtocolId}/{protocolMechanicId}/context` | escritura | **Una vez**, antes del primer frame: sella la taxonomía de la sesión |
| 8 | `PATCH` | `/user-protocols/{userProtocolId}/{protocolMechanicId}/query` | escritura | Sólo si configuras `query` (máx. 280 caracteres; **el SDK recorta a 280 antes de enviar**, así que el servidor nunca ve uno más largo) |
| 9 | `POST` | `/process-kpn-emo` | escritura | Cada lote de frames, y el `Final` de cada step |
| 10 | `GET` | `/results/{userProtocolId}/{protocolMechanicId}` | lectura | Al cerrar la sesión, y en `retrieveResults()` |
| 11 | `POST` | `/analyze/stream` | escritura (**SSE**) | Sólo con `interpretation: 'stream'`: la interpretación al cerrar |
| 12 | `POST` | `/analyze` | escritura | Al cerrar, **una vez**, si el aviso del Engine no llegó (sirve la guardada); y en `client.analyze()` |
| 13 | `POST` | `/user-protocols/{userProtocolId}/{protocolMechanicId}/cancel` | escritura | Cuando se llama a `abort()` y la sesión aún no había mandado su último `Final`. Libera la posición en el acto. Lleva `?captureId=`: si reenvías a mano, consérvalo |

⚠️ **Si no abres la 13, `abort()` sigue funcionando pero la posición queda bloqueada unos 5 minutos.**
El Engine sólo cierra una captura abandonada cuando pasa su barrido (a los 300 s), y
hasta entonces un índice único impide abrir otra sesión para esa misma posición: quien recargue la
página y vuelva a intentarlo se encuentra con que no puede empezar. No abrirla no rompe nada: solo renuncia a esa
liberación inmediata. `SessionReport.cancel` te dice si llegó.

#### ⚠️ Por defecto la interpretación la genera el Engine UNA vez, en el último `Final`; `stop()` la espera

Con `triggerAnalysis` (el defecto) e `interpretation: 'engine'` (el defecto), el último `Final` le pide al Engine la
interpretación: la genera **una sola vez** y la guarda. Tras ver la sesión `completed`, `stop()`:

1. **Espera el aviso de fin de interpretación** que el Engine publica en `/stream/{userProtocolId}` —sólo el de la
   mecánica de esta captura; el de otra posición se ignora— hasta `analyzeTimeoutMs`. La espera se despierta en cuanto
   el aviso llega y respeta `abort()`. Si el stream no llegó a conectarse nunca en la sesión, no puede llegar ningún
   aviso y la espera se acota a 120 s.
2. Si el aviso no llega, llama **una sola vez** a `POST /analyze`, que sirve la interpretación guardada
   (`from_cache: true`) y deja el aviso `interpretation.sse-timeout`, que nombra la causa: un stream que nunca conectó o
   que se cortó durante la espera (revisa que tu proxy reenvía `/stream/{userProtocolId}` y no lo corta), o un Engine
   más lento que `analyzeTimeoutMs`.
3. Si `/analyze` responde `from_cache: false`, la guardada no existía y generó otra (puede cobrarse dos veces): aviso
   `analysis.regenerated`.
4. Si `/analyze` responde `202` con `ANALYSIS_IN_PROGRESS`, el Engine todavía la está generando: aviso
   `analysis.in-progress`, espera lo que pide el Engine (`retryAfterSeconds` o `Retry-After`; 30 s si no lo dice, nunca menos de 1 s) sin
   dejar de escuchar el aviso del stream, y vuelve a preguntar, todo dentro de `analyzeTimeoutMs` contado desde el
   primer `202` (cada pregunta repetida tiene como plazo lo que queda, nunca menos de 10 s). Si se agota con el análisis aún en curso: `E_ANALYSIS_IN_PROGRESS` (`recoverable: true`) y estado
   `timeout`. No se pierde nada: léela después con `client.analyze()`.

**No abre `/analyze/stream`** y por tanto no emite `analyze.progress`. Si el aviso del Engine trae
`metadata.status: "failed"`, la interpretación se retiene (`E_ANALYSIS_FAILED`, estado `invalidated`) y **no** se llama a `/analyze` (regeneraría sobre lo
guardado).

`onInterpretation` lleva ya `structured` y `metadata` (y `fromCache` si vino de `/analyze` y el Engine lo dijo), y
`onInterpretationDetails` se dispara **una vez, justo después**, con el mismo cuerpo. `SessionReport.interpretationSource`
dice de dónde salió: `'sse'`, `'analyze-cache'`, `'analyze-generated'`, `'analyze'` (sin `from_cache`), `'stream'` o
`null` (no se entregó ninguna; una retenida tampoco cuenta). `SessionReport.interpretationMode` dice a quién se le pidió
generarla (`'engine'`, `'stream'` o `null` si no se pidió) y `SessionReport.streamDropsDuringWait` cuántas veces se cortó
el stream mientras `stop()` esperaba (`null` si no hubo esa espera). Bajo un token de captura este camino no depende de
`/analyze*`: espera el aviso por el stream, y sólo la recuperación por `/analyze` puede dar 403.

**`interpretation: 'stream'`, a petición.** `captureProtocol({ interpretation: 'stream' })` (por captura; el cliente la
rechaza igual que `triggerAnalysis`, el modo grabación también, y combinada con `triggerAnalysis: false` es un error de
opciones) vuelve al camino anterior: el `Final` no le pide la interpretación al Engine y `stop()` abre
`POST /analyze/stream` y, si falla, `/analyze`. Es **una** generación, **que el Engine no guarda**: tu backend no podrá
leerla después. El stream emite seis fases —`triage`, `emotional`, `ps`, `scientific`, `synthesis`, `done`—; con
`onProgress({ phase, route: 'analyze/stream' })` en el cliente las recibes por ahí y sin él siguen saliendo como
`analyze.progress` por `onWarning` (obsoleto). `phase` lleva el nombre del Engine tal cual (`emotional`). En este modo `synthesis` no trae `structured` ni `metadata`: llegan en `done`, ~6 s
después, por `onInterpretationDetails`.

#### ⚠️ `complete` exige HCIs **e** interpretación

El estado final de progreso sólo es `complete` si **llegaron los HCIs (`onResult`) y también la interpretación**. Si
la interpretación llega pero el `GET` de resultados nunca se entregó (`E_HTTP` o `E_RESULTS_EMPTY`), el resultado es
`timeout`, no `complete`; igual con `triggerAnalysis: false`. Con `timeout`, los HCIs se recuperan con
`client.retrieveResults(...)`.

#### Qué tienes cuando `stop()` resuelve

Por defecto (`'engine'`), al resolver `stop()` tienes la narrativa **con** `structured` y `metadata`: ya puedes guardar.
`stop()` puede tardar más que antes, porque espera al Engine hasta `analyzeTimeoutMs`. En el peor caso suma
`outcomeDeadlineMs` (el cierre de la sesión), la espera (`analyzeTimeoutMs`) y un `/analyze` (`analyzeTimeoutMs` otra
vez): unos 13 minutos con los valores por defecto. Con `interpretation: 'stream'`,
en cambio, `stop()` resuelve en cuanto el stream emite `synthesis`, **sin** `structured` ni `metadata`: si guardas ahí,
guardas `null` sin que nada falle. Espera a `onInterpretationDetails` o a un plazo acotado (20 s es más de 3× lo habitual)
y guarda entonces.

En `'stream'`, `/analyze` sigue abierta como recuperación: si el stream no llega a abrir, se corta a mitad o nunca manda
`synthesis`, el SDK llama **una vez** a `/analyze`. `/analyze/stream` **SIEMPRE genera**, así que nunca se llama dos
veces, y las dos rutas nunca se invocan a la vez.

#### Índices 0–100 dentro de la interpretación: `readScoreIndex`

En algunos dominios, el servicio de interpretación calcula un **índice de 0 a 100** y lo publica dentro de los datos
estructurados de la interpretación. Hoy el único es `wellness_index`, del dominio de chequeo de bienestar. Llega en el
mismo `structured` que ya recibes, y no hay que configurar nada para que llegue:

- en vivo, en `onInterpretation` y en `onInterpretationDetails`, y en `CaptureOutcome.structured` cuando `stop()`
  resuelve. Con `interpretation: 'stream'` llega en `onInterpretationDetails`, porque viaja en `done`; solo si el
  stream falla y responde la recuperación por `/analyze`, llega también en `onInterpretation` y en
  `CaptureOutcome.structured`;
- en tu backend, en `AnalyzeResult.structured` de `admin.analyze()` (`@neurologyca/capture-server`). Es el camino de la
  captura grabada y procesada después.

`readScoreIndex(structured, key = 'wellness_index')` lo lee y comprueba su forma. Está en `@neurologyca/capture` (también
en `@neurologyca/capture/helpers`) y en `@neurologyca/capture-server`. Devuelve `ScoreIndex`:

- `value`: entero de 0 a 100;
- `band`: la etiqueta del tramo; cada índice define las suyas;
- `indicatorsUsed` y `degradedSignals`: qué indicadores entraron en el cálculo y cuáles faltaron;
- `status`:
  - `'ok'`: estaban todos los indicadores;
  - `'degraded'`: faltaba uno o más y el número se calculó con los demás;
  - `'not_shown'`: faltaban demasiados; `value` y `band` llegan `null`;
- `label`: la frase que se muestra junto al índice, completa y en el idioma de la narrativa. La escribe el servicio de
  interpretación y, con `degraded`, ya dice que la lectura es menos fiable. Es `null` con `not_shown` y en las
  interpretaciones guardadas antes de que existiera.

Devuelve `null` en tres casos:

- el dominio no tiene ese índice: la clave no viene, ni siquiera como `null`;
- la interpretación es anterior al índice;
- la clave viene, pero con una forma que no cuadra. En ese caso avisa con `score-index.malformed` por `opts.onWarning`:
  en `@neurologyca/capture` el aviso es `{ code, message }`, y en `@neurologyca/capture-server` es un texto que empieza
  por `score-index.malformed:`.

Nunca lanza un error y nunca recalcula el número.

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

Para mostrarlo:

- **Usa `value` tal como llega.** Ya viene redondeado y no hay que recalcularlo.
- **Con `not_shown` no enseñes ningún número.**
- **Muestra `label` tal como llega**, junto al número: no la compongas, no la traduzcas y no le añadas texto. Con
  `degraded` ya avisa de que la lectura es menos fiable; lo más habitual es que falte un indicador que todavía no tiene
  valor en las primeras tomas de una persona.
- **En la práctica no llega a 100:** el máximo real de `wellness_index` ronda 94. No diseñes la escala esperando ver 100.
- **La narrativa no cita el número**: la frase que lo acompaña es `label`.
- **Las etiquetas de `band` son claves, no texto para mostrar.** Para `wellness_index` hoy son `low` (0–39), `medium`
  (40–59) y `high` (60–100). Sirven, por ejemplo, para elegir un color.
- **Si `label` llega `null` con `ok` o `degraded`**, la interpretación se guardó antes de que existiera. Enseña el número
  sin frase, no compongas una, y, si la quieres, reinterpreta desde tu backend (`reAnalyze: true` en `admin.analyze()`).
- **El texto de `label` puede cambiar sin una versión nueva del SDK:** no lo compares ni dependas de su redacción.

Dos casos en los que **no llega**:

- **Interpretaciones guardadas antes de que el índice existiera.** Si `/analyze` sirve una guardada (`from_cache: true`),
  llega sin él; una reinterpretación (`reAnalyze: true` en `admin.analyze()`) ya lo trae, salvo que el Engine conserve
  la anterior (`keptPrevious: true`). Como la interpretación se
  guarda por audiencia, puede que una audiencia de la misma sesión lo tenga y otra no.
- **El análisis ligero del Engine (`lite`)**, que no lo calcula.

Si en el futuro hay un índice con otro significado, llegará con **otra clave** y la misma forma: lo lees con la misma
función, pasando esa clave.

#### ⚠️ En `/analyze` y en `/analyze/stream`, solo los dos ids en el cuerpo (ni `re_analyze`, ni `reAnalyze`, ni `audience`, ni `step`): lo hace el proxy; si reenvías a mano, §2.9

Con `createEngineProxy` no tienes que hacer nada: en esas dos rutas el proxy reenvía solo
`{ userProtocolId, protocolMechanicId }`, así que ninguna grafía de `re_analyze` o `reanalyze`, ni `audience` ni `step`,
llega al Engine (§2.1). Lo que sigue explica por qué ese filtro es higiene y no protección, y qué tiene que
hacer un proxy a mano.

Ambas rutas **tienen que pasar** para que el navegador pueda leer su propia interpretación. En
`/analyze`, `reAnalyze: true` es lo que hace que el servicio de interpretación vuelva a ejecutar la síntesis en vez
de servir lo ya guardado — **y eso se factura**.

⚠️ **El filtro no para a nadie que quiera saltárselo.**

- **Sin `capture-server`, el navegador tiene el token** (§2.9). El SDK lo pone él mismo en `Authorization: Bearer`,
  así que cualquiera puede copiarlo de la pestaña de red y llamar al
  Engine sin pasar por tu proxy. CORS sólo frena al JavaScript de otros orígenes, no a `curl`. Detrás de
  `createEngineProxy` el navegador no tiene ninguno, y este punto deja de aplicar; los dos siguientes, no.
- **`/analyze` no comprueba scope.** Sólo exige un token de developer del tenant y que el `userProtocolId` sea del
  tenant. Con `reAnalyze: true` se salta la caché.
- **`/analyze/stream` llama al servicio de interpretación SIEMPRE.** No lee la caché de análisis ni `reAnalyze`.
  Y, si usas `interpretation: 'stream'`, es la ruta que tu proxy **debe** abrir: cada `POST` que pase por ella es una generación nueva,
  con filtro o sin él.

Conclusión: hoy **el coste de la generación no se puede blindar desde el proxy**. Filtrar la clave
quita el gesto trivial y deja clara la intención. Lo que acota de verdad es quién recibe un token
(el endpoint del §2.9, autenticado) y con qué credencial se acuña (§8).

**El SDK de navegador nunca manda ese campo** (envía exactamente `{ userProtocolId, protocolMechanicId }`); sólo lo
**puede** mandar la mitad servidor, desde tu backend, y sólo si tú mismo pasas `reAnalyze: true` a `analyze()`.
**`analyzeForAudiences()` no lo manda nunca**: `audience` viaja por petición y el Engine cachea por
`(session, audience)`, así que pedir la misma audiencia dos veces es una lectura de caché barata, no una factura nueva.
Tu proxy debe **eliminar `re_analyze` Y `reAnalyze` (y `audience` y `step`) de cualquier cuerpo que reenvíe a
`/analyze` o a `/analyze/stream`**, o mejor reenviar solo `userProtocolId` y `protocolMechanicId`, de todas formas — cualquier visitante puede seguir mandándolo a mano a tu proxy (y, sin `capture-server`, con el token
de developer que tiene el navegador, §2.9, directamente al Engine) —, nunca confiar en el valor que traiga la petición.

⚠️ **Son dos claves.** Según la versión del Engine, la clave de la petición es `re_analyze` o `reAnalyze`, y las
claves desconocidas se ignoran. Un proxy que sólo filtre `re_analyze` **deja pasar `reAnalyze: true`** y el visitante
fuerza un re-análisis facturado: filtra las dos. El campo de la **respuesta** es `re_analyze_kept_previous`. `audience`
y `step` también hacen que el Engine genere de nuevo (una audiencia nueva es otra clave de caché; `step` se salta la
caché), así que el proxy a mano más seguro hace lo mismo que `createEngineProxy` y reenvía solo los dos ids:

```js
if (path === '/engine/analyze' || path === '/engine/analyze/stream') {
  const { userProtocolId, protocolMechanicId } = JSON.parse(body || '{}')   // only the pair; every other key dropped
  body = JSON.stringify({ userProtocolId, protocolMechanicId })
}
```

#### ⚠️ Un 200 de `/analyze` no garantiza un análisis nuevo, ni con `re_analyze: true`

Si la llamada al servicio de interpretación falla, o si el análisis recién generado
sale de peor calidad que el que ya había guardado (`complete` > `degraded` >
`failed` > ausente), el Engine **descarta el análisis nuevo** y responde 200 con el anterior, marcado
con `re_analyze_kept_previous: true` en la raíz del JSON. Esto puede pasar aunque el cuerpo llevara
`re_analyze: true`.

Este SDK de navegador no lee ese campo hoy: trata
cualquier 200 con `interpretation` como una lectura buena, y como nunca manda `re_analyze` (arriba),
el caso más común — un análisis nuevo peor que el ya persistido — es el único de los dos que puede
alcanzarle, en un reintento sobre una sesión cuyo análisis anterior quedó `degraded` o `failed`. La
mitad servidor (`@neurologyca/capture-server`) sí lo lee: `analyze()` expone
`AnalyzeResult.keptPrevious` y, más autoritativo, `AnalyzeResult.fromCache`
(`boolean | null` — el propio `from_cache` de la raíz del JSON; `null` cuando el Engine no lo manda,
que es distinto de `false`); `analyzeForAudiences()` lanza `E_AUDIENCE_KEPT_PREVIOUS` en vez de
devolver una lectura que el Engine no generó para la audiencia que se acababa de pedir — ver el README de
`@neurologyca/capture-server`.

#### El baseline, antes de cualquier sesión

El baseline es un flujo aparte: no pertenece a ningún protocolo, no se interpreta, y **se puede
rehacer siempre**. El patrón es pedirlo al entrar y cuando caduca.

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

⚠️ **El 202 significa ENCOLADO, no «baseline actualizado».** El cálculo es asíncrono: un `GET`
inmediatamente después puede seguir diciendo que no hay baseline.

⚠️ **Un 202 en todas las peticiones no garantiza que exista el baseline.** El Engine informa en el paquete `Final` de
cuántos paquetes recibió y cuáles le faltan; si falta alguno **no calcula el baseline** y `captureBaseline()`
lanza `BaselineIncompleteError` (§7.2) en vez de resolver como si hubiera ido bien. Contra un Engine
que no lo informe, `complete` vale `null` y el SDK no lanza: no se puede distinguir «completo» de «no lo dijo».

⚠️ **`isValid` es `true` solo para un baseline que no ha caducado y que el Engine dio por válido.** Un baseline que el
Engine marcó como inválido, o uno caducado, da `false`. El SDK no expone el estado propio del `GET`, ni un id de
intento: el `GET` no lo lleva.

⚠️ **`lastUpdatedAt` y `expiryDays` son nulables**: el Engine
puede no mandarlos, y «ausente» no es lo mismo que «0» ni que «''». Compruébalos antes de usarlos
para pintar una fecha o una cuenta atrás.

Los errores de `captureBaseline()` están en la tabla de la §7.2, junto a `BaselineRequestError`.

#### Qué envía un baseline, y cómo se corta

- **Los frames sin cara se envían.** Dentro de la ventana del baseline, un frame sin cara (`landmarks` y
  `blendshapes` vacíos) viaja con `headPose: null` y sin `rppg`, y el Engine juzga el intento: uno con demasiados se
  guarda y sale `invalid` (lo dice su `baseline.computed`). Un frame con cara y sin pose también se envía
  (`framesWithoutPose`). Un frame que no es ni cara (478 landmarks y 52 blendshapes) ni sin cara (los dos vacíos)
  —uno vacío y el otro no, o un recuento erróneo como 468 + 52— no se envía nunca: cuenta en
  `framesMalformedDropped` y avisa `frames.malformed`. `framesSentWithoutFace` frente a `framesReceivedWithoutFace`
  (lo que contó el Engine) comprueba el camino de punta a punta. `captureProtocol` no cambia: sigue sin enviar ningún
  frame sin cara ni sin pose.
- **Por eso `E_EMPTY_STEP` es casi inalcanzable en un baseline**: lo que atrapaba, un intento sin cara, ahora lo juzga
  el Engine (`invalid`). El arranque no cambia: espera un primer frame con cara y pose y, sin él, falla con
  `E_CAPTURE` (`CaptureStartError`, etapa `'first-frame'`, motivo `'timeout'`) a los 15 s.
- **Una cámara perdida lo corta siempre**, con `{ type: 'webcam' }` y con `{ type: 'stream' }`: desde el primer frame
  hasta que se cierra la ventana, una pista de vídeo que termina, o que se encuentra `ended`, rechaza en el acto con
  `CaptureLostError` (`E_CAPTURE_LOST`) y **no se envía el Final**. Antes del primer frame es `CaptureStartError`. Una
  pista `muted`, o viva sin frames, no corta: se levanta `no-frames`, y `stopOn: { 'no-frames': n }` lo corta si
  quieres. Para que el fin de un fichero sea el fin de la fuente (el Final sale con lo capturado), usa
  `{ type: 'video' }`.
- **`stopOn`, solo si lo pides** (apagado por defecto; solo lo tiene `captureBaseline`, un protocolo nunca se corta por
  calidad). `stopOn: { 'no-face': 5000 }` corta cuando `no-face` lleva 5 000 ms levantado, con `CaptureQualityError`
  (`E_CAPTURE_QUALITY`, `flag`, `ms`) y sin Final. Las reglas:
  - solo vigila desde el frame siguiente al primero con cara y pose hasta que se cierra la ventana: nunca adelanta el
    `E_CAPTURE` del arranque;
  - la cuenta empieza cuando el flag se LEVANTA, así que el tiempo sin cara hasta el corte es `raiseMs + ms`; tiempo de
    medio para los flags por frame, tiempo de pared (un tic de 250 ms) para `no-frames` y `hidden`;
  - un hueco, o la pestaña oculta, cortan la cuenta de los flags por frame: un parón nunca corta por `no-face`.
    `no-frames` no se levanta con la pestaña oculta y su cuenta se pausa mientras tanto, así que nunca corta una pestaña
    oculta;
  - `stopOn: { hidden: n }` cuenta tiempo de pared, y una pestaña oculta frena los temporizadores a uno por segundo más
    o menos: el corte puede llegar hasta ~1 s tarde, o solo cuando la persona vuelve a la pestaña;
  - dos flags que cumplen en el mismo tic: gana el primero en el orden de `QUALITY_FLAGS`; el `ms` del error es la
    duración que pusiste;
  - un flag que no se puede evaluar en esa sesión (`low-light` sin la luz de la cara) nunca corta;
  - un flag desconocido lanza `UnknownOptionError`; una duración que no es un número finito > 0, o `stopOn` con
    `qualityFlags: false`, lanza `BaselineRequestError`; los dos antes de abrir la cámara.
- **Qué hacer con cada uno.** `E_CAPTURE_LOST`, `E_CAPTURE_QUALITY` y `E_CAPTURE` con `stage: 'first-frame'` (ninguna
  cara a tiempo) significan «repetir el baseline con la persona», una vez resuelta la causa; cualquier otro `E_CAPTURE`
  no es cosa de la persona (con `'face-model'`, ofrece recargar). Un corte tuyo con `signal` rechaza con
  `CaptureAbortedError` (`E_CAPTURE_ABORTED`).
- **Tras un corte no llega nada**: sin Final el Engine no guarda nada y cierra solo la sesión abierta; no llega
  `baseline.computed`, ni tampoco `session.abandoned`. No esperes ninguno: decide con el rechazo.

**Tu propio criterio: `onQualityFlags` y `signal`.** `stopOn` cuenta un flag cada vez. Para cortar por otra cosa
—dos flags juntos, tus propios tiempos— escucha los cambios y aborta con tu `AbortController`:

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

La cuenta vive en tu temporizador, así que va en tiempo de pared; `onQualityFlags` solo salta en un cambio, y un hueco
pasa los flags por frame a `unevaluated`, así que un parón la anula como lo haría `stopOn`.

#### Baseline antes de la captura: `client.openStream`

Para tener un baseline válido antes del protocolo, abre el stream de la asignación desde la pantalla de baseline, antes
de `captureProtocol`. El Engine informa por ese stream del estado del baseline de la persona, y el `captureProtocol` del
mismo `userProtocolId` que viene después, en el mismo cliente, escucha en esa misma conexión en vez de abrir una
segunda. Sirve igual si el baseline se hace en la misma página justo antes del protocolo o en otro momento: lo que
importa es que el stream esté abierto mientras se calcula el baseline.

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

Qué hace el ejemplo, y por qué:

- **`client.openStream(userProtocolId, options)`** abre `GET /stream/{userProtocolId}` con el token, el transporte y la
  reconexión del cliente, y devuelve un `ProtocolStreamHandle` (`userProtocolId`, `closed`, `close()`). Sus opciones,
  `OpenStreamOptions` ([`SDK-OPTIONS.es.md`](SDK-OPTIONS.es.md) §1.15), son todas opcionales: `onConnected`,
  `onBaselineStatus`, `onBaselineComputed`, `onWarning` (`stream.unavailable`, `stream.unknown-event`) y `onClose`. Una
  excepción que lance una de ellas se traga y no corta la conexión. No ocupa el hueco de captura del par. Una opción
  desconocida, una presente que no sea una función, o un `userProtocolId` que no sea un texto no vacío, lanza `UnknownOptionError` antes de abrir nada. Solo en
  vivo: `createRecordingClient` no lo tiene, y `createProtocolClient({ mode: 'record' })` lanza `UnknownOptionError` (una
  grabación no usa el stream).
- **Los dos eventos**, leídos del nivel superior de los datos del evento (no de un `payload`):
  - `baseline.status` → `onBaselineStatus(e)`, un `BaselineStatusEvent`: `{ status, baselineAttemptId, lastUpdatedAt, raw }`,
    con `status` un `BaselineState` (`'valid' | 'invalid' | 'expired' | 'missing'`). Llega justo después de cada conexión,
    y **otra vez en cada reconexión**. Con `'missing'`, `baselineAttemptId` y `lastUpdatedAt` son `null`; el id también es
    `null` en un baseline guardado antes de que el Engine registrara los ids de intento.
  - `baseline.computed` → `onBaselineComputed(e)`, un `BaselineComputedEvent`: `{ status, baselineAttemptId, timestamp, raw }`,
    con `status` `'valid' | 'invalid'`: un intento terminó de calcularse. El Engine lo manda a los streams de todas las
    asignaciones de la persona.
  - Un `status` fuera de su lista es `null`, y también un id o una fecha que no sea un texto no vacío; `raw` lleva los
    datos del evento tal como llegaron. Ausente no es cero.
- **La regla de decisión.**
  - **Primero, antes de capturar nada**: el primer `baseline.status`, justo después de conectar. `valid` → pasar al
    estudio sin capturar un baseline. Si no llega ninguno en unos segundos, consulta `getBaselineInfo()`. Solo cuando
    ninguno de los dos dice válido, llama a `captureBaseline()`.
  - Después, `valid` en cualquiera de los dos eventos (`baseline.status` o `baseline.computed`, sea de quien sea el intento que
    nombra el id) → pasar al estudio. Lo que se busca es un baseline válido, no «mi intento salió válido».
  - `invalid` en un `baseline.computed` o un `baseline.status` con el id de **tu** intento → repetir el baseline.
  - Nada de eso antes de tu tope → repetir, o consultar con `getBaselineInfo()`.
- **Empareja por `baselineAttemptId`, sin distinguir mayúsculas**, nunca por orden de llegada ni por reloj.
  `captureBaseline()` devuelve el id de tu intento en `BaselineCaptureResult.baselineAttemptId` (el del `Final`: dentro de
  una llamada el id puede cambiar), y `BaselineIncompleteError.baselineAttemptId` también lo lleva; los dos están ausentes
  (la clave no está) cuando el Engine no lo manda. Las fechas llegan en formatos distintos y de relojes distintos: no
  compares `lastUpdatedAt` con la hora a la que empezaste, ni dos fechas entre sí como texto.
- **`baseline.computed` puede llegar antes de que resuelva `captureBaseline()`**: guarda lo que llegue y emparéjalo al
  resolver, como hace el ejemplo con su conjunto de ids. También puede **llegar dos veces** para el mismo intento, y
  **puede perderse**: uno publicado mientras el stream reconecta no se vuelve a mandar. Lo cubre el `baseline.status` de
  la reconexión, con el id.
- **`baseline.status` describe el baseline guardado, no el último intento.** Un intento sin cara también se guarda, y sale
  `invalid` como cualquier otro intento inválido; un intento `invalid` sobre un baseline válido vigente deja `valid` con el
  id antiguo.
  Sin el id de tu intento, un `baseline.status` no es su resultado; con él, sí. El Engine lee un baseline guardado como
  inválido como `invalid` aunque ya haya caducado, y cualquier otro no caducado como `valid`.
- **Un tope de espera, siempre.** Hay caminos por los que no llega ningún `baseline.computed` (una sesión sin frames,
  un intento abandonado, un baseline cortado sin Final, un fallo dentro del Engine), y contra un Engine sin estos eventos `openStream` conecta y nunca
  llega un `baseline.status`: espera con un plazo, y recurre a `getBaselineInfo()`. Estos eventos solo existen donde el
  Engine los ha desplegado (hoy, su entorno de desarrollo).
- **Un token de captura puede hacer el baseline de su participante**: el `userId` de `captureBaseline` debe ser el
  `externalId` de la asignación para la que se emitió el token, o el Engine responde 403 (`CAPTURE_TOKEN_SCOPE`): `captureBaseline()` rechaza al primer
  intento con `BaselineRequestError`, y repetirlo con la persona no lo arregla, el `userId` sí. El
  Engine limita `/users/{userId}/baseline` por captura (su `captureId`) y minuto (20 `POST` y 10 `GET`): renovar el token de la misma captura no da cupo nuevo; al superarlos el SDK
  espera solo, con `transport.rate-limited` (§7.4). No llames a `getBaselineInfo()` más de una vez cada 6 s. Un proxy
  propio debe reenviar también `GET /users/{userId}/baseline`, no solo el `POST`: `getBaselineInfo()` es ese `GET`, y
  rechaza (un `HttpError`) cuando falta la ruta, como ante un 403, un 5xx o un fallo de red; solo resuelve `null` cuando
  el Engine dice que no hay baseline. El ejemplo lee un rechazo como «no válido».
- **El token vigente en cada reconexión.** El stream reconecta mientras está abierto, y el Engine lo cierra cuando
  caduca su token. Detrás del proxy de `capture-server` el proxy pone el token vigente en cada petición; con `getToken`,
  devuelve su `expiresAt` para que el transporte lo renueve.

Cuánto vive un handle:

- **Un handle sirve para una captura.** El `captureProtocol` del mismo `userProtocolId` en el mismo cliente escucha en
  su conexión, también una captura que aún estaba arrancando cuando llamaste a `openStream` (antes de abrir su stream).
  El handle y la conexión se cierran cuando termina esa captura, sea cual sea su final (`stop()`, una cancelación, una
  invalidación, un fallo de arranque cuando ya escuchaba): `onClose('capture-ended')`, antes del `onReport` de la
  captura. Un fallo de arranque antes de que escuche no toca el handle, y el reintento usa el mismo stream. Un `stop()`
  que rechaza con `PlanIncompleteError` no termina nada: el handle sigue abierto. Dos capturas de la misma asignación y
  distinta mecánica lo comparten hasta que termina la segunda.
- **Un handle que no llega a una captura se cierra con `close()`** (`onClose('closed')`): cuando la persona sale de la
  pantalla de baseline sin seguir, por ejemplo. Un `close()` mientras lo usa una captura para el handle en el acto (no
  más callbacks), y la conexión sigue hasta que termina esa captura. `close()` es idempotente y `closed` dice si está
  cerrado. `onClose` se llama una sola vez y de forma síncrona, y una excepción suya se traga. `StreamCloseReason`
  (`'closed' | 'capture-ended' | 'replaced'`) puede ganar motivos: deja una rama por defecto.
- **Otro `openStream` del mismo `userProtocolId`** sustituye a un handle que no usa ninguna captura
  (`onClose('replaced')` en el viejo, antes de devolver el nuevo). Mientras una captura de esa asignación usa el stream que
  este cliente tiene de ella (el de su handle, el suyo propio, o la conexión de un handle cerrado que sigue viva para su
  captura), lanza `StreamInUseError` (`E_STREAM_IN_USE`) hasta que termine esa captura: `openStream` nunca abre una
  segunda conexión a una asignación que ya tiene una en este cliente. No lo reabras desde `onClose('replaced')`: un
  `openStream` del mismo `userProtocolId` llamado desde ahí lanza `StreamInUseError`, porque el `openStream` que
  sustituyó al handle ya está abriendo el nuevo.
- **Un registro por cliente**: el `openStream` de un cliente nunca lo reutiliza la captura de otro, y un
  `captureProtocol` sin un handle abierto de su asignación abre su propio stream, como antes.
- **Durante el estudio**, `baseline.status` y `baseline.computed` solo llegan al handle: la captura ni los entrega ni
  avisa de ellos.
- **Límites conocidos.** Una conexión que muere sin cerrarse no se detecta: una captura enganchada a ella espera la
  interpretación durante todo `analyzeTimeoutMs` en vez de 120 s, y luego la lee con el mismo `/analyze`. Un 401 o un
  403 del stream se reintenta como cualquier cierre (§3.5). El SDK no expone el `status` del `GET`, que tampoco lleva el
  id del intento: su `isValid` ya exige `valid` (arriba). Una captura que se engancha a un handle cuyo stream conectó y
  luego no deja de fallar recibe el texto de `stream.unavailable` pensado para un stream que nunca se abrió (que no pudo
  abrir `/stream/{userProtocolId}`, que revises el proxy): el stream sí se abrió, y después cayó.

#### Calibrar la mirada antes de la baseline: `client.calibrateGaze`

El eyetracker (`createGazeTracker`, [`SDK-OPTIONS.es.md`](SDK-OPTIONS.es.md) §3.2) se alimenta de los frames de la
cámara: dentro de `captureProtocol` lo alimenta la captura. Para calibrarlo **antes** de la baseline, cuando aún no hay
ninguna captura en marcha, `client.calibrateGaze(opts)` es una captura propia: abre la cámara, pasa cada cara al tracker
mientras `gaze.calibrate()` enseña sus puntos, deja de leer la cámara y resuelve con el `CalibrationReport`. No manda nada al
Engine (ni petición, ni sesión, ni stream, ni informe de arranque), no abre el micrófono y no produce
`SessionReport`. El tracker calibrado se pasa luego a `captureProtocol({ gaze })`, y sus frames llevan `gaze` desde el
primero; los recalibrados siguen dentro del protocolo, como siempre.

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

Qué hace el ejemplo, y por qué:

- **El orden.** `createProtocolClient({ keepPrepared: true })` → `calibrateGaze({ gaze, source })` → leer el informe →
  `captureBaseline({ userId, source })` → `captureProtocol({ …, gaze, source })` → un `gaze.recalibrate()` corto antes
  del primer step → los estímulos → `client.release()`. Con `keepPrepared` la calibración toma prestado y devuelve el
  modelo de la cara como una baseline, así que se carga una vez para las tres capturas; sin la opción, tres veces.
  `client.release()` va al final, como en todo cliente con la opción.
- **La misma cámara y la misma `source` en las tres llamadas.** Abre la cámara una vez y pásala como
  `{ type: 'stream', stream }`: el SDK nunca para las pistas de un `stream` que le pasas, así que sigue abierta entre
  las llamadas. Otra cámara u otra resolución entre la calibración y el protocolo mueve la mirada, y nada lo avisa.
- **Leer el informe.** `ok`, `warnings` (`low-frame-rate`, `weak-vertical-signal`, `head-moved`, `glasses`), y
  `samples` frente a `points × 15` (15 muestras por punto) junto a `quality.framesPerSecond`: con 10 muestras ya sale
  `ok: true`, así que un `ok` con muchas menos muestras que `points × 15` vio poco la cara. `ok: false` resuelve; no
  lanza.
- **Repetir es volver a llamar con el mismo `gaze`.** Una calibración nueva borra la anterior al empezar, así que una
  repetición que falla deja `gaze.calibrated` en `false`; si quieres la anterior, guarda `gaze.history` antes de
  llamar. Con `managedBySdk: true` el SDK repite una vez por su cuenta cuando puede ayudar.
- **Cuánto dura.** ~41 s con los 25 puntos por defecto; hasta ~93 s con `managedBySdk` y una repetición. El
  recalibrado corto, ~14 s.
- **El arranque** tiene las etapas de la baseline sin `engine-session`: `engine-setup`, `device`, `camera`,
  `face-model`, `first-frame`, y `speech` siempre `skipped`. `onStartupStage` las recibe con
  `kind: 'calibration'`; no llega `startup.ready` y no se envía informe de arranque, ni con `startup.report`. El
  arranque termina con el primer `onTarget` (o `onNotice`, con `managedBySdk`).
- **Errores, con los códigos de la baseline**, para que sirva el mismo manejo: sin cara a tiempo es `CaptureStartError`
  (`E_CAPTURE`) con `stage: 'first-frame'`; un modelo de la cara que no carga, `stage: 'face-model'`; la cámara
  perdida a mitad, `CaptureLostError` (`E_CAPTURE_LOST`); tu `signal`, `CaptureAbortedError` (`E_CAPTURE_ABORTED`). Y
  dos propios, ambos antes de abrir la cámara: `CalibrationRequestError` (`E_CALIBRATION_REQUEST`) y
  `CalibrationInProgressError` (`E_CALIBRATION_IN_PROGRESS`), §7.2. Una captura cuyo `stop()` rechazó con
  `PlanIncompleteError` sigue en marcha hasta su `abort()`: hasta entonces `calibrateGaze` lanza
  `E_CALIBRATION_REQUEST`.
- **Sólo en vivo.** `createRecordingClient` no tiene `calibrateGaze`, a diferencia de `captureBaseline`, y en
  `createProtocolClient({ mode: 'record' })` lanza `UnknownOptionError`.
- **Pantalla completa antes de calibrar, y mantenerla.** La mirada sale en % de la ventana en la que se calibró
  (`gaze.calibratedWindow`). Una captura con ese tracker avisa `gaze.window-changed` (`onWarning`) cuando la ventana
  se queda quieta con otro tamaño; el zoom del navegador también lo dispara. La mirada se sigue enviando. Tras el aviso,
  vuelve a calibrar con un `calibrate()` completo: que `recalibrate()` baste no está medido.
- **Límites.** Nada avisa si la ventana pasa a otro monitor del mismo tamaño, con el zoom por pellizco, en un iframe
  desplazado, ni con otra cámara o resolución. Un `stream` sacado de un archivo de vídeo no se distingue de una cámara,
  así que se calibra aunque nadie siga los puntos. En el móvil, la barra de direcciones al aparecer u ocultarse cambia
  `innerHeight` más de 4 px y dispara el aviso.

#### Comprobar la colocación antes de la baseline: `client.watchQuality`

Una pantalla de colocación (si a la persona se la ve bien, y qué corregir) necesita los quality flags antes de que se
grabe nada. `client.watchQuality(opts)` los da sin enviar nada al Engine: abre la cámara, pasa cada frame de kodec al
mismo monitor de calidad que la baseline y la captura —los mismos siete flags, umbrales y estabilidad, con el mismo
`qualityFlags` del cliente y de la llamada—, y sigue hasta que la paras. Sin peticiones, sin sesión, sin stream, sin
informe de arranque, sin micrófono y sin `SessionReport`. Resuelve con un `QualityWatch`: `stop()` la termina y
resuelve con el `QualitySummary` (`steps: []`); `done` rechaza si algo la corta antes.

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

Qué hace el ejemplo, y por qué:

- **El orden.** `createProtocolClient({ keepPrepared: true })` → `prepare()` → `watchQuality({ source })` hasta que
  la persona está bien colocada → `stop()` → `calibrateGaze` si calibras la mirada (arriba) → `captureBaseline` →
  `captureProtocol` → `client.release()`. Con `keepPrepared` la vigilancia toma prestado y devuelve el modelo de la
  cara como una baseline, así que se carga una vez para todas las llamadas; la misma cámara y la misma `source` van a
  todas, abierta una vez como `{ type: 'stream', stream }` (el SDK nunca para las pistas de un `stream` que le pasas,
  acabe como acabe la vigilancia).
- **`prepare()` va antes de la vigilancia.** Mientras una vigilancia está en marcha, `prepare()` rechaza con
  `PrepareError` `'capture-in-progress'`, y una preparación que aún carga cuando empieza la vigilancia puede cortarse.
  Prepara mientras la persona lee las instrucciones, espérala, y luego vigila.
- **Desde el primer frame, con cara o sin ella.** La llamada resuelve con el primer frame de kodec, tenga cara o no: una
  persona fuera de la imagen es `no-face`, no un fallo. Los flags y valores de ese primer frame, y un `hidden` si la
  página ya está oculta, pueden llegar a tus callbacks antes de que la llamada resuelva. Una baseline, en cambio, espera
  a la primera cara para empezar a vigilar. La espera del primer frame solo falla si no llega **ningún** frame, a los
  15 s (más solo tras recargar un modelo, hasta `startup.timeouts.vision.totalMs`): `CaptureStartError` con
  `stage: 'first-frame'`, `reason: 'timeout'` y el mensaje `first-frame.no-frames`.
- **`onQualityFlags` y `onQualityValues`; al menos uno.** `onQualityFlags` oye cada cambio, el mismo
  `QualityFlagsEvent` que en una captura con `stepOrder: null`. `onQualityValues` oye cada frame que entrega kodec,
  `{ values, face, atMs }` (`QualityValuesEvent`): los valores para dibujar una guía continua (`null` es no medido).
  Una vigilancia sin ninguno lanza `QualityWatchRequestError`. Una excepción que lancen se traga.
- **`qualityFlags` siempre activos.** El `qualityFlags` de la llamada los ajusta clave a clave sobre el del cliente,
  pero una vigilancia nunca corre sin ellos: el `false` del cliente no se aplica (sin nada en la llamada, los valores por
  defecto), y `false` en la llamada, o un valor fuera de rango, lanza `QualityWatchRequestError`.
- **Ningún callback tras el final.** Cuando `stop()`, un corte o tu `signal` terminan la vigilancia, tus callbacks se
  desconectan: no llega un `cleared` final, así que limpia tu interfaz tú al parar.
- **Un `no-frames` tras una recarga.** Cuando kodec recarga el modelo de la cara a mitad (un contexto de GPU perdido,
  por ejemplo), durante un rato no llega ningún frame, y `no-frames` puede subir unos 3-4 s; baja con el siguiente frame.
- **Qué la corta.** Una cámara perdida (desenchufada, revocada, tomada por otra aplicación) hace que `done` rechace con
  `CaptureLostError` (`E_CAPTURE_LOST`); su `detectedBy` puede ser `'track-ended'`, `'track-state'` o
  `'codec-failed'` (el análisis de la cara dejó de funcionar), según el navegador: no decidas por uno. Tu `signal` la
  hace rechazar con `CaptureAbortedError`. Antes de que la llamada resuelva, los mismos fallos rechazan la propia
  llamada. Tras un corte, `stop()` sigue resolviendo con el resumen hasta el corte. Si nadie escucha `done`, su rechazo
  no llega a `unhandledrejection`.
- **Una cada vez.** Un segundo `watchQuality` con otro en marcha lanza `QualityWatchInProgressError`
  (`E_QUALITY_WATCH_IN_PROGRESS`), y también `captureProtocol`, `captureBaseline` y `calibrateGaze` mientras hay
  una vigilancia; una vigilancia con una captura o una baseline del cliente en marcha lanza `QualityWatchRequestError`
  (`E_QUALITY_WATCH_REQUEST`), y mientras calibra, `CalibrationInProgressError` (§7.2). Tras
  `await watch.stop()`, o un rechazo, el cliente queda libre en el acto.
- **React monta dos veces.** Con StrictMode un efecto corre, se limpia y vuelve a correr: aborta la primera vigilancia
  con su `signal` y que la segunda llamada espere a que la primera haya asentado.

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

- **Cuándo `keepPrepared` no ahorra la segunda carga.** La cara se vuelve a cargar tras la vigilancia si lo que
  preparó `prepare()` tiene la voz viva y kodec no la conserva al parar, tras un `client.release()` durante la
  vigilancia, y cuando kodec no devuelve la cara al parar (una recarga en vuelo o fallida, una cara que fallaba en cada
  frame, o un contexto de GPU perdido).
- **El arranque** tiene las etapas de la calibración: `engine-setup`, `device`, `camera`, `face-model`,
  `first-frame`, y `speech` siempre `skipped`, con `kind: 'quality-watch'` en `onStartupStage`; no se envía
  informe de arranque, ni con `startup.report`.
- **Solo en vivo, de una cámara.** `source` es `{ type: 'webcam' }` o `{ type: 'stream', stream }`; un cliente en
  `mode: 'record'` lanza `UnknownOptionError`. No hay `stopOn`: una vigilancia no corta nada, solo avisa.

### 3.4 · Opciones del cliente

Todas las opciones de `createProtocolClient` y de `captureProtocol`, con sus valores por defecto, están en
[`SDK-OPTIONS.es.md`](SDK-OPTIONS.es.md). Aquí, las que cambian el comportamiento de una captura de forma que no se ve en la
tabla: la calidad de captura, qué media se mostró, capturar sin interpretación, capturar desde un fichero, la pestaña estrangulada, qué pasa
después de un fallo, las capturas largas, cuánto se transcribió, un token de captura en el navegador y recargar la página.

#### Calidad de captura: `qualityFlags` y `onQualityFlags`

Siete flags, `QUALITY_FLAGS` (`no-face`, `head-pose`, `off-center`, `face-small`, `low-light`, `no-frames`, `hidden`),
vigilan cada captura en directo, cada baseline y cada `client.watchQuality()`, activos por defecto: `qualityFlags` en el cliente o en una llamada los
ajusta o los apaga, y `onQualityFlags` en una llamada oye cada cambio. Están para que puedas decirle a la persona qué
corregir mientras aún hay tiempo. No viajan a ningún sitio: el Engine recibe los mismos frames con ellos o sin ellos. El
SDK no pinta nada: los textos son tuyos, y la tabla propone uno por flag.

Los flags por frame se leen de cada frame que entrega kodec, también de los que una captura no envía:

| Flag | Se levanta cuando | Por defecto | Unidad | Fuente | Estado | Qué decirle a la persona |
|---|---|---|---|---|---|---|
| `no-face` | El frame no tiene cara (ningún landmark) | — | — | Los landmarks de kodec | Una regla, no un umbral | Mantén la cara visible, sin taparla con la mano, el pelo o las gafas |
| `head-pose` | La cabeza se inclina hacia arriba más de `pitchUpDeg` o hacia abajo más de `pitchDownDeg`, gira más de `yawDeg` o se ladea más de `rollDeg` (un límite por sentido, no por signo) | `pitchUpDeg` 10, `pitchDownDeg` 20, `yawDeg` 35, `rollDeg` 20 | grados, recortados a ±90 | La pose de la cabeza de kodec, los mismos ángulos que recibe el Engine | En la pose de la cabeza de kodec un pitch positivo es mirar abajo y uno negativo, mirar arriba, así que la banda permitida va de −10° a +20° | Pon la cámara a la altura de los ojos y mantén una postura estable |
| `off-center` | La fracción de la caja de la cara dentro del encuadre menos un margen por lado queda por debajo del mínimo | margen `offCenterMarginRatio` 0,07, mínimo `offCenterMinInsideRatio` 0,80 | fracciones del encuadre | La caja de los landmarks (necesita `featuresMeta`); una cara medio fuera del encuadre cuenta como descentrada | Nuestro, y tolerante por defecto; se ajustará con mediciones | Colócate en el centro de la imagen |
| `face-small` | La altura de la caja de la cara queda por debajo de una fracción de la altura del encuadre | `faceSmallMinHeightRatio` 0,15 | fracción de la altura del encuadre | La misma caja | Provisional | Acércate a la cámara |
| `low-light` | La luz mediana de la cara queda por debajo de `lowLightMinLuma` | ninguno: `null` no lo evalúa | luma, 0-255 | La luz de la cara (`values.faceLuma`), que entrega kodec 5.1.0 y posteriores; un frame sin lectura no se evalúa | Sin umbral por defecto hasta medirlo; puedes fijar uno | Luz de frente; evita una ventana o una lámpara detrás de ti |
| `no-frames` | Ningún frame durante más de 3 000 ms de tiempo de pared, o kodec avisa de un parón sin frames, lo que ocurra antes; baja con el siguiente frame. No se levanta con la pestaña oculta | 3 000 ms | ms | El reloj propio del SDK y kodec | Fijo | Revisa la cámara |
| `hidden` | La página está oculta (`document.visibilityState`); baja al volver a estar visible | — | — | El navegador | Fijo | Vuelve a esta pestaña |

Una oclusión fuerte acaba en `no-face` y un contraluz oscurece la cara (`low-light`): ninguno es un flag propio. Un
frame sin cara no evalúa ninguno de los demás flags por frame; uno sin `featuresMeta` no evalúa ni `off-center` ni
`face-small`.

- **El evento.** `onQualityFlags(e)` es una opción de cada llamada a `captureProtocol`, `captureBaseline` y `watchQuality`, no del
  cliente, y solo salta cuando cambian los flags levantados o los no evaluados:
  `{ flags, raised, cleared, unevaluated, atMs, stepOrder, values }`. `flags` son los levantados ahora; `raised` y `cleared`, lo que este cambio levantó y
  bajó; `unevaluated`, los flags por frame que ahora no se pueden evaluar (sin frames, sin cara, sin pose, sin
  `featuresMeta`, sin luz de la cara). `cleared` es solo «levantado → bajado»: un flag levantado que deja de poder
  evaluarse pasa a `unevaluated`, no a `cleared`. Cada lista sigue el orden de `QUALITY_FLAGS`. `atMs` es el reloj
  de pared (ms de época); `stepOrder` es el step del último frame, `null` fuera de un step y siempre en un baseline y en una vigilancia.
  Una excepción que lance se traga.
- **`values` no es un flujo continuo.** Es la última medida cuando ocurrió el cambio: `pitchDeg`, `yawDeg`,
  `rollDeg`, `insideRatio`, `faceHeightRatio`, `faceLuma`; `null` es no medido. Para un valor en vivo (una guía de
  centrado, por ejemplo) antes de la baseline, usa `client.watchQuality({ onQualityValues })`: los mismos valores en cada
  frame que entrega kodec (§3.3, «Comprobar la colocación antes de la baseline»). Durante una captura, `onLive` (la pose,
  ~30 Hz) y `onLandmarks` del cliente; no llegan durante `captureBaseline`, donde `values` es todo lo que hay.
- **Estabilidad.** Un flag por frame se levanta cuando su condición se ha cumplido durante `raiseMs` (500) y baja cuando
  ha dejado de cumplirse durante `clearMs` (500), en tiempo de medio (el `clientTsMs` de los frames). Empieza sin
  evaluar. Los flags de sesión cambian en el acto.
- **Huecos, y los dos relojes.** Un tic de reloj de pared cada 250 ms vigila los frames: tras más de `gapMs` (1 000) sin
  ninguno, los flags por frame pasan a `unevaluated` en ese momento (con su evento), y se vuelven a evaluar con los
  frames siguientes, con su cuenta desde cero; ese tiempo va a `unevaluatedMs`, y lo cubren `no-frames` o `hidden`.
  Tiempo de medio para las cuentas, tiempo de pared para el hueco: un parón o una pestaña oculta nunca congelan un
  `no-face` ni alimentan un corte.
- **La pestaña oculta.** El navegador frena los temporizadores de una pestaña oculta a uno por segundo más o menos: el
  tic, y el corte de `stopOn: { hidden }`, pueden llegar hasta ~1 s tarde, o solo cuando la persona vuelve. `no-frames`
  no se levanta con la pestaña oculta, y si ya estaba levantado sigue, pero su cuenta de `stopOn` se pausa mientras la
  pestaña está oculta.
- **Al cerrar**, `qualityFlags` en el `CaptureOutcome` de `stop()`, en el resultado de `captureBaseline` y en el
  `SessionReport`: `{ frames, unevaluatedMs, byFlag, steps }`. `byFlag[flag]` es `{ frames, ms, longestMs }` (frames
  recibidos mientras estaba levantado, tiempo levantado, el tramo más largo; tiempo de medio para los flags por frame,
  de pared para `no-frames` y `hidden`), o `null` cuando el flag no se evaluó nunca (`low-light` sin la luz de la
  cara). `steps` lleva lo mismo por step, con su `stepOrder`; un frame fuera de todo step cuenta solo en los totales, y
  un baseline tiene `steps: []`. Una vigilancia da el mismo resumen, con `steps: []`, en `stop()`. Con los flags apagados, `qualityFlags` es `null`. En una captura de protocolo
  vigilan hasta que `stop()` o `abort()` paran la cámara: la espera de los resultados y la interpretación que viene
  después no levanta nada ni suma nada, así que `byFlag.hidden` acaba ahí mientras `SessionReport.hiddenMs` sigue
  hasta que se cierra la sesión.
- **Configuración.** `qualityFlags: false | { thresholds?, raiseMs?, clearMs?, gapMs? }` en el cliente y en cada
  llamada. La llamada gana clave a clave, y `thresholds` campo a campo; `false` en una llamada los apaga, y un objeto en
  una llamada los enciende aunque el cliente dijera `false`. Rangos: [`SDK-OPTIONS.es.md`](SDK-OPTIONS.es.md) §1.16. Un
  valor fuera de rango lanza `UnknownOptionError` en `createProtocolClient` y `captureProtocol` y
  `BaselineRequestError` en `captureBaseline`; una clave desconocida, `UnknownOptionError`. **`watchQuality` es la
  excepción**: llamarla ya es pedir los flags, así que el `false` del cliente no los apaga ahí (sin nada en la llamada,
  los valores por defecto), y `false` en la llamada, como un valor fuera de rango, lanza `QualityWatchRequestError`.
- **Dónde no hay.** El modo grabación no tiene flags en directo: kodec no corre mientras se graba, y `captureProtocol`
  rechaza allí `qualityFlags` y `onQualityFlags` con `UnknownOptionError`. El replay del procesador resume la
  grabación en su `SessionReport.qualityFlags`, sin `onQualityFlags`, sin `hidden` ni `no-frames` (`null`) y leyendo
  los huecos de los tiempos de los propios frames. Un límite de esta versión: el replay **usa los valores por defecto**
  y no admite configuración de los flags.
- **No son la otra «calidad».** `quality.warning` (el stream del Engine), `SessionReport.captureQuality` (los fps y
  descartes de kodec) y `capture.throttled` (la caída de fps; solo en un protocolo) no cambian y no se repiten aquí.

#### Decir qué media se mostró

Si un step tiene **varios** medias y tu aplicación elige cuál enseña —por ejemplo, varias preguntas en el step de
respuesta, una por toma—, el Engine no puede saber cuál viste salvo que se lo digas. Se declara al abrir el step:

```ts
const answer = session.plan.steps.find((s) => s.media.length > 1)!   // the step that owns the media
const question = answer.media[weekIndex % answer.media.length]   // your rotation, not the SDK's

await session.step(answer.order).start({ mediaPid: question.pid })
// or: await session.step(answer.order).run({ durationMs: 60_000, mediaPid: question.pid })
```

El SDK lo manda como `mediaId` en **todos** los paquetes de ese step, y el Engine lo usa para el
`question_text` de ese step en lo que envía al servicio de interpretación. Cinco cosas que conviene saber:

- **Se declara en el step que ES DUEÑO del media**, que no siempre es donde se pinta. Si la pregunta se lee durante un
  step de lectura sin medias propios y pertenece al de respuesta, se declara en `answer.start()`.
- **Sólo se aceptan pids de ese step**: los de `media[].pid` o, en un step cíclico, los de
  `phases[].mediaPid`. Cualquier otro lanza `MediaUnknownError` (§7.2) **antes** de tocar nada, y el
  step sigue abierto a un `start()` correcto. Lo comprueba el SDK antes de enviar porque el Engine puede no hacerlo:
  según el Engine, un pid que no es de ese step o se acepta con un 202 — y el Engine se queda con el **primero** que
  recibe, así que un pid equivocado etiquetaría el análisis con una pregunta que nadie hizo, para siempre — o se
  rechaza con un 400 `KPN-EMO-MEDIA-MISMATCH`, que el SDK da como `MediaUnknownError` y que invalida la captura.
  Sólo la comprobación antes de enviar deja vivos el step y la captura.
- **Se declara una vez, en `start()` o `run()`.** `end()` no lo acepta: dos sitios permitirían decir
  una cosa al abrir y otra al cerrar, y el Engine se quedaría con la primera.
- **Sin declarar**, con más de un media y sin fases, sale el aviso `step.media-undeclared` (§7.4) con
  los pids posibles. Con un solo media no hace falta: el Engine lo resuelve solo.
- ⚠️ **Un Engine que no conozca el campo puede descartarlo en silencio, con un 202.**
  `SessionReport.steps[].mediaPid` dice lo que **se mandó**, nunca lo que se guardó; lo guardado se ve con
  `admin.getResults(...)`, en el `questionText` de ese step dentro de `speech` — que además depende de que el media
  tenga texto en el idioma de la narrativa.

#### Capturar sin interpretación

Se decide **por captura** si el Engine interpreta la sesión:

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

Con `false`, el `Final` del último step viaja con `triggerAnalysis: false` y `stop()` no llama a
`/analyze/stream` ni a `/analyze`. Los HCIs llegan igual. `complete` significa que llegaron: si
`/results` no se pudo leer (`E_HTTP`) o se quedó vacío (`E_RESULTS_EMPTY`), la sesión termina en
`timeout` — el mismo estado que `E_RESULTS_TIMEOUT`. Un aviso de interpretación terminada que llegue por el SSE durante esa captura **se ignora**.

`client.analyze(up, pm)` trabaja sobre la **última** sesión `completed` de ese par: es la tuya mientras no se complete
otra después. Según el contrato del Engine, genera la interpretación aunque esa sesión nunca la tuviera.
Si el Engine todavía la está generando (`202` con `ANALYSIS_IN_PROGRESS`), `client.analyze()` no espera ni lanza:
devuelve `interpretation: null` con **`inProgress: true`** y **`retryAfterMs`**, lo que pide esperar antes de volver a
preguntar (`null` si no lo dice). En cualquier otra respuesta, `inProgress: false` y `retryAfterMs: null`.

Lo que se pierde, **y nada falla para avisarte**:

- **La interpretación de esa sesión**: el Engine no llama al servicio de interpretación.

`SessionReport.triggerAnalysis` dice lo que se pidió (`false` también en un protocolo
que no se interpreta, con el aviso `protocol.not-interpreted`), para que una sesión sin `onInterpretation` no
se lea como rota. `mechanicComplete` no cambia: el último `Final` sigue cerrando la mecánica.

#### Capturar desde un fichero de vídeo

Con `source: { type: 'video', el }` hacen falta **las dos primeras cosas, no una u otra**. Arrancando el vídeo antes de
llamar a `captureProtocol` se pierden ~7 s del principio del fichero; arrancando en `onStarted`, alrededor de un
segundo; y arrancando en `onStarted` **y** rebobinando antes de `step.start()`, nada.

1. **Arranca el vídeo en `onStarted`**, no antes de llamar a `captureProtocol`. Antes, el vídeo corre
   mientras el SDK prepara la sesión; y esperar a que resuelva es tarde, porque la llamada espera el
   primer frame, que un vídeo en pausa no produce. Si el `<video>` sigue en pausa 0,5 s
   después de que arranque la fuente, `captureProtocol` lanza `CaptureStartError` diciéndolo. Si
   llamas a `play()` y aun así sigue en pausa, casi seguro es la política de autoplay: pon
   `video.muted = true`.
2. **Y rebobina antes de `step.start()`.** El punto 1 solo no basta: `onStarted` llega **antes** de
   que kodec cargue su modelo, así que el vídeo sigue corriendo sin capturarse durante esa carga y la
   preparación de la sesión. Rebobinar recupera ese
   tramo; el punto 1 es lo que evita que el SDK se quede esperando un primer frame que no llega. Con
   un clip muy corto y el modelo cargándose por primera vez, el fichero puede terminar antes de
   empezar: entonces `CaptureStartError` lo dice.
3. **El SDK escucha el `ended` del `<video>`** y lo trata como fin de la fuente. Con `run()`, el step cierra **en ese
   momento** con los frames que tenga; con `start()`/`end()`,
   el step sigue abierto hasta tu `end()`. En los dos casos llega una vez el aviso `source.ended` (con
   `stepOrder`) por `onWarning`, y un step posterior ya no se puede capturar (punto 6). `captureBaseline`
   también corta su ventana en el `ended` y manda lo capturado. **Para usar el mismo fichero en varios
   steps**, que no termine: pon `loop` en el `<video>` (un vídeo en bucle no emite `ended`) o rebobina
   antes de que acabe. Rebobinar **después** del `ended` no reabre la sesión.
4. Cuando el fichero termina, kodec avisa `capture-stalled` ~3 s después: con un `<video>` que ha
   terminado ya **no cuenta como error** en `SessionReport.codecErrors`.
5. **Mantén la ventana a la vista y compuesta mientras capturas.** Con `{ type: 'video' }` el SDK dibuja
   el `<video>` en un canvas desde un `requestAnimationFrame`, y el rAF lo
   frena el navegador cuando la ventana no se compone. ⚠️ **`visible` no significa compuesta**: una ventana tapada
   por otras, conducida sin interacción, puede dar `visibilityState: "visible"` y `hasFocus()` `true` con el rAF a
   **1,3 Hz**, y la captura sale a ~1 fps **sin ningún aviso**, con el Engine dándola por buena. Mira
   `SessionReport.captureQuality`:
   un ritmo sostenido de ~1 fps con un fichero a 30 es esto.
6. Alternativa: `{ type: 'stream', stream: new MediaStream(video.captureStream().getVideoTracks()) }`
   evita la copia al canvas (~60 copias HD por segundo) y **no dibuja desde un rAF**; que eso la haga resistente a una
   ventana tapada no está comprobado. A cambio **pierdes lo
   del punto 1**: el SDK no ve un `<video>`, así que un vídeo en pausa vuelve a esperar los 15 s del
   timeout. `onStarted` recibe un elemento de previsualización del SDK y no el tuyo, las pistas son
   tuyas (páralas tú), y `HTMLMediaElement.captureStream()` no existe en Safari.
   **Que la pista termine es el final del fichero, no una cámara perdida.** Al acabar el fichero la pista de
   `captureStream()` termina; con `{ type: 'stream' }` o `{ type: 'video' }`:
   - el step abierto **cierra normal** con `end()` y todos sus frames, y **cerrarlo en `ended` está
     bien**;
   - ni ese `track-ended` ni el `capture-stalled` que kodec avisa después **cuentan como error** en
     `SessionReport.codecErrors`, ni salen como aviso `codec.error`;
   - lo que ya no se puede es **capturar un step más**: tras el fin de la fuente, el siguiente
     `step(n).start()` lanza `SessionInvalidError` («the capture source ended»), y a partir de ahí
     `stop()`/`abort()` cancelan la posición (§3.4, «Después de un fallo»). ⚠️ Eso vale **sólo tras un
     `start()` que ya falló**: un `stop()` directo cuando el fichero se acaba con steps aún
     pendientes sigue lanzando `PlanIncompleteError` y deja la sesión viva; la salida ahí es
     `abort()`. Un fichero da para los steps que dure.
   Con la **webcam** nada cambia: la pista que muere con steps pendientes sigue siendo
   `E_CAPTURE_LOST` (§7.1). ⚠️ Si el `stream` que pasas es de **tu propia** cámara
   (`getUserMedia` tuyo) y se pierde a mitad de step, el SDK lo trata igual que un fichero que
   acaba: el step cierra con lo que tenga. Esa pista es tuya; vigila su `ended` tú.
7. **El canvas toma el tamaño real del vídeo**, y se reajusta al dibujar (un `src` puesto en `onStarted` o un
   `preload="none"` dan todavía `videoWidth` 0 al construirse).
8. **El audio del fichero.** Con `transcribe` activo, el SDK toma la banda sonora **del propio
   `<video>`** y se la pasa a kodec: se transcribe lo que se oye en el fichero, y salen también sus rasgos
   acústicos. **Nunca abre el micrófono** con una fuente `video`. Sin `transcribe`, sigue siendo sólo vídeo. **Dale el
   `src` al `<video>` antes de llamar a `captureProtocol`**: antes de cargar sus metadatos, `captureStream()` no trae
   ninguna pista (en Chrome), así que el SDK los espera hasta 5 s y, si no llegan, sigue sin el audio y la
   transcripción falla con su error explícito.
   Usa `video.captureStream()` donde existe (Chrome, Edge; `mozCaptureStream` en Firefox), que da el audio
   **aunque el `<video>` esté `muted`**. Donde
   no existe (Safari) lo saca por Web Audio, que **con el `<video>` en `muted` da silencio**; por eso ahí sólo se usa
   con el vídeo **sin** silenciar, y con `muted` no se
   añade ninguna pista y la transcripción falla con su error explícito («no audio track»), en vez de
   transcribir silencio. Esa vía en Safari **no está comprobada**. Por Web Audio el sonido del `<video>` pasa a
   salir por un `AudioContext` desde ese momento y para siempre en esa página (es una limitación del
   navegador); se sigue oyendo.

#### Cuando el navegador estrangula la pestaña

`run()` y tus propios topes por step viven de `setTimeout`, que Chrome espacia con la pestaña
oculta. Un step de 30 s puede durar más; `SessionReport.steps[].durationMs` lo enseña. El
SDK avisa con `capture.throttled` (§7.4) cuando los fps caen a ≤25 % de los **propios** de la sesión
durante 3 ventanas, y `SessionReport.hiddenMs` dice cuánto tiempo estuvo la página oculta. Con webcam
ocultarse no es un fallo y no hay aviso propio. Los paquetes parciales salen además por **tamaño**:
cada paquete lleva como máximo **300 frames y 3 000 000 bytes** de frames (el `Final` incluido), en orden temporal.
El único que puede pasar del tope de bytes es un paquete de un solo frame que por sí solo lo supere. Con `batchMs`
alto o `fps` > 30 los parciales salen antes de lo que marcaba el temporizador.

#### Después de un fallo

Cuando un fallo invalida la sesión (400 de uso, `E_CONFLICT`, `E_STEP_LOST`, `E_UPLOAD_FAILED`,
`E_CAPTURE_LOST`; y también el `start()` de un step pedido cuando una fuente `stream`/`video` ya terminó):

- `step(n).start()` y `run()` lanzan `SessionInvalidError` (§7.2) antes de mover nada; ningún `Final`
  sale con `mechanicComplete` ni `triggerAnalysis`, así que no se factura la interpretación.
- **`stop()` ya no lanza `PlanIncompleteError`** en una sesión inválida: cancela la posición
  **cuando es seguro**, emite `invalidated` y resuelve. `SessionReport.cancel` puede venir lleno.
  No cancela tras `E_CONFLICT` (la sesión ya está cerrada en el Engine) ni tras un `E_STEP_LOST` del
  último `Final` (el Engine pudo completar el step; cancelar la abandonaría).
- La salida es `abort()` o `stop()`: hasta entonces el par sigue bloqueado en esta página.

#### Capturas largas

El Engine agrega el step **entero** con cada paquete que procesa, así que su retraso crece con los frames ya
enviados. Retraso típico entre la llegada de un paquete y su procesado, en dos sesiones reales:

| frames acumulados | ~1 300 | ~2 650 | ~3 970 | ~5 250 | al `Final` |
|---|---|---|---|---|---|
| sesión A | 3 s | 6 s | 40 s | 96 s | **128 s** (5 888 frames) |
| sesión B | 3 s | 6 s | 41 s | 90 s | **262 s** (7 325 frames) |

Hasta ~2 600 frames (~1:40 a 26 fps) el cierre es cuestión de segundos; por encima, cada paquete
cuesta más de lo que tarda en llegar el siguiente y el retraso se acumula. El coste total crece de forma cuadrática
con la duración, así que 10 o 15 minutos pueden cerrar decenas de minutos después del `Final`. Por encima de 5
minutos no hay cifras. Para capturas largas:

- `createProtocolClient({ outcomeDeadlineMs })` más alto que los 240 s por defecto;
- `requestTimeoutMs` alto: `/results` pesa ~1,4-1,5 KB por frame (unos 9,81 MiB para 5 minutos,
  que con 120 000 bajan en 3,2 s);
- guarda `userProtocolId` y `protocolMechanicId` fuera de la pestaña: si salta `E_RESULTS_TIMEOUT`,
  `client.retrieveResults(userProtocolId, protocolMechanicId)` recupera la captura después;
- **no encadenes capturas largas**: comparten la cola del Engine, y una que llega detrás espera a las
  anteriores;
- `ProtocolClientConfig.fps` gobierna también `captureBaseline`.

#### Cuánto se transcribió de cada step

`SessionReport.transcription.stepsTranscription[]` tiene una entrada por **cada** step abierto. Además
de `{ order, type, transcribed }`, cada una trae ahora, **sin texto nunca**:

| Campo | Qué cuenta |
|---|---|
| `emitted` | Enunciados transcritos atribuidos al step |
| `spokenMs` | La suma de su `spokenMs`. Compárala con `steps[].durationMs`: los filtros del VAD de kodec (tramos de menos de 150 ms o sin sonoridad) la dejan algo por debajo aunque no se pierda nada |
| `cutsMaxLength` | Cuántos de esos enunciados cerró kodec a la fuerza por tope (`closedBy: 'max-length'`, 15 s sin una pausa) |
| `retriedSplit` | Cuántos de esos enunciados **rescató** kodec reintentando por mitades (`retried: true`): un corte de 15 s con confianza baja que antes se tiraba (kodec ≥ 4.1.3, ver [`TRANSCRIPTION-AND-BUNDLERS.es.md`](TRANSCRIPTION-AND-BUNDLERS.es.md) §9) |
| `recoveredMs` | La suma del `spokenMs` de esos enunciados rescatados: el habla que el reintento recuperó en el step |
| `discarded` | Eventos `transcript-discarded` del step, por cualquier motivo (sólo se cuentan). Las dos mitades fallidas de un reintento cuentan dos |
| `discardedAntiStuckMs` | Audio que tiró el anti-atasco de kodec en el step, en ms |
| `discardedMs` | **Toda** el habla que se tiró en el step, en ms: el `spokenMs` de cada descarte más el audio del anti-atasco (incluye `discardedAntiStuckMs`). Antes o después del modelo, es habla que no llegó a la transcripción |

**Todos son `null` en un step con `transcribed: false`** — nadie escuchaba, y un `0` diría que sí.
`emitted`, `spokenMs`, `cutsMaxLength`, `retriedSplit` y `recoveredMs` son `null` también en un step
que **seguía abierto** cuando cerraste (`abort()` a mitad de step): sin ventana cerrada no hay contra
qué atribuir. Lo que el step anterior ya tenía transcrito sí se cuenta: `abort()` lo recoge antes de
soltar kodec.
Esas cinco son `null` también si algún enunciado de la sesión no se pudo situar (sin reloj o
sin desglose por enunciado; `speech.windowPartial` y `speech.undetailed` dicen cuál), `cutsMaxLength`
si algún enunciado del step no dijo cómo se cerró, `retriedSplit` y `recoveredMs` si alguno no dijo si
se rescató (kodec anterior a 4.1.3), las tres de descartes si nadie recibía los eventos de kodec, y
`discardedMs` además en cuanto un descarte del step no dijo cuánta habla llevaba (kodec anterior a
4.1.3 no lo dice): una suma parcial se quedaría corta.

**Cómo se atribuye.** Los enunciados, por **sus propias marcas de tiempo** contra la ventana de cada
step — lo mismo que `sttByStep` —, nunca por cuándo llegaron. Los descartes, **igual, desde kodec
4.1.3**: cada `transcript-discarded` trae `startMs`/`endMs`/`spokenMs` en todos los motivos menos el
anti-atasco, y va al step con el que más se solapa — también si llega
cuando ese step ya cerró, o después del último. Un descarte fechado que no se solapa con ningún step no
va a ninguno (sigue en los totales de la sesión). Sin marca de tiempo —el anti-atasco siempre, un kodec
anterior a 4.1.3, o sin reloj de audio— se atribuye por llegada: al step abierto si transcribe y, si
no, al último step transcrito que cerró. Para el anti-atasco eso es exacto (salta con el audio, y el
audio sólo entra con un step transcrito abierto). El único caso que queda aproximado es un descarte
**sin** marca de tiempo de otro motivo: decidido después de la inferencia, uno de la cola del step N
puede contarse en el N+1 si este también transcribe.

**`onTranscript`**: cada elemento de `items[]` lleva el `closedBy` de kodec (`'silence'`,
`'max-length'` o `'flush'`; `null` si kodec no lo dio) y su `retried` (`true` si el texto se rescató
reintentando por mitades, `false` si no; `null` si kodec no lo dijo) y su `silero: SttSileroMeasure | null`, la medida del VAD Silero sobre ese enunciado (ventanas, ratio, media, máximo y si lo aceptó), o `{ error }` cuando la inferencia de Silero falla (`null` si kodec no la dio). Un elemento rescatado es un
enunciado normal —se atribuye a su step y viaja al Engine como cualquier otro—, pero su
`startMs`/`endMs`/`spokenMs` describen sólo las mitades que se salvaron. Y `stepOrder` **sigue significando lo mismo
que antes**: el step cuyo `Final` entregó ese trozo, no el step en que se dijo. La cola de un step
llega en el `onTranscript` del siguiente (ver [`TRANSCRIPTION-AND-BUNDLERS.es.md`](TRANSCRIPTION-AND-BUNDLERS.es.md) §8) — **también
cuando ese siguiente es un step que no transcribe** (`transcribeSteps` lo excluyó): verás texto con
el `stepOrder` de un step en el que nadie debía hablar. Para reatribuirlo usa el `startMs`/`endMs` de
cada elemento contra `SessionReport.steps`, nunca `stepOrder`.

#### Un token de captura en el navegador

El camino habitual no lleva token en el navegador (§2.1). Si tu backend emite en su lugar un token de captura
(`POST /token/capture`, con la API key), que solo sirve para esa captura, y se lo da a la página por `getToken`, la
captura necesita lo que el token de developer no:

- **El `captureId` del token, en `captureProtocol({ captureId })`.** Sin él el SDK acuña otro, y el Engine rechaza
  todos los paquetes.
- **Un token nuevo, con un `captureId` nuevo, en cada carga de la página** (abajo, «Recargar la página»).
- **Sin `query`**: el Engine no acepta `PATCH /query` con un token de captura.
- **La guarda de cadencia falla cerrada.** En un protocolo con cadencia entre posiciones, a partir de la segunda
  posición, `captureProtocol` rechaza con `E_CADENCE_UNKNOWN` (§7.2): con ese token la guarda no puede comprobarla.
  Comprueba la cadencia desde tu backend antes de entregar el token; `dangerouslyIgnoreCadence` se salta la guarda, bajo
  tu responsabilidad.
- **Dura 30 minutos**, y después el Engine corta su stream: tu `getToken` tiene que devolver uno nuevo cuando se le pida
  (el SDK vuelve a pedirlo tras un 401), y el SDK reconecta el stream.
- **Con `scope: participant`** el token no puede leer resultados: captura con `results: 'skip'` (§3.7);
  `retrieveResults` responde 403 con él. El stream le sigue abierto: una interpretación pedida en otro sitio (por tu
  backend, por ejemplo) llega igualmente a la página como `constellation.complete` por el stream.

#### Recargar la página

Recargar a mitad de una captura es **empezar una captura nueva**: un `captureId` nuevo (y, con un token de captura, un
token nuevo), desde el step 1. Su primer paquete cierra el intento que quedó abierto, como un reinicio del cliente.
Reutilizar el mismo `captureId` mientras esa sesión sigue viva no falla, y ese es el problema: un step ya enviado se
queda con trozos de los dos intentos, sin ningún error, y `stop()` acaba en `timeout` porque la sesión no es nueva.
Continuar a mitad no se ofrece todavía. Si el intento anterior ya estaba en `processing` (tras un Final), lo que pasa
depende del `captureId`:
- **Un `captureId` nuevo (la recarga normal):** la captura no espera. `onWarning` da `session.restarted-over-open`, el
  intento anterior se cierra al llegar el primer paquete, y la captura nueva sigue desde el step 1.
- **El mismo `captureId`:** `captureProtocol` sigue rechazando con `SessionDirtyError` (`E_SESSION_DIRTY`), ahora con un
  mensaje que lo dice: mintea un `captureId` nuevo. Sin él, el rechazo dura hasta 300 s después de su último paquete; no
  hay salida desde el navegador: tu backend lo cierra con el `/cancel` del Engine y la API key. `/cancel` no protege un
  intento completo: cierra el intento abierto aunque esté completo y calculándose (el caso de abajo). Pásale
  `?captureId=` con el `captureId` que reutilizaste, para que no cierre nada si otra captura ocupa la posición.
- **El intento anterior no tiene `captureId`** (lo dejó un cliente que no lo mandaba): `captureProtocol` rechaza con
  `SessionDirtyError`, como antes, hasta 300 s después de su último paquete. Reiniciar encima mezclaría las dos capturas
  en una sesión.
- **El intento anterior ya estaba completo y se está calculando:** el Engine lo protege y la captura nueva termina con
  `E_CONFLICT` y `reason: 'ATTEMPT_COMPLETE'` (la tabla de §7.3). Llega con el primer paquete de la captura nueva, no al
  arrancar: a los pocos segundos del step 1, o al cerrarlo si el step es corto (con `stepOrder: 'any'`, poco después de
  abrir el step siguiente). Para entonces la persona ya se está capturando. Enseña a la persona que ya estaba terminado, lee sus
  resultados cuando acabe y no reintentes la captura.
- **El intento anterior es una grabación que se está procesando** (modo grabación): la página no puede distinguirla antes
  de un intento en vivo. Sale el aviso y se abre la cámara, y después `captureProtocol` rechaza con
  `ProtocolConflictError` `reason: 'POSITION_RESERVED'` (§7.3), tras soltar la cámara. Espera a que la grabación se haya
  procesado: `discardPending: true` es para una grabación que espera o se está enviando, no para una que se procesa.

Siempre que una captura arranca con un intento abierto en la posición (en `sending`, lleve el `captureId` que lleve, o
el de otra captura en `processing`), todo `/cancel` que manda el SDK (un `abort()`, una cámara perdida, un envío
fallido) lleva `?captureId=` con el id de esta captura, así que nunca cierra el intento anterior, aunque ya esté
completo y calculándose. Solo una captura que arranca sin intento abierto manda su `/cancel` sin él.
`createEngineProxy` reenvía esa query; un proxy propio también tiene que reenviarla en `/cancel`, o ese cancel cierra
el intento anterior, completo o no.

Un límite conocido: contra un Engine que todavía no protege ese intento, una recarga en ese rato lo cierra como
reiniciado, y esa captura se pierde entera. Con `stepOrder: 'any'`, además §3.7 (el Final retenido, y reiniciar desde el step 1).

### 3.5 · El flujo de eventos (`/stream`)

El SDK abre `GET /stream/{userProtocolId}` por la sesión y lo reabre tras cada cierre, con esperas de 0,5 s a 10 s; si
no llega a conectar en tres intentos, avisa `stream.unavailable` y la captura
sigue (la reconciliación por HTTP no se pierde). Para abrirlo antes de la captura, desde la pantalla de baseline, y que
la captura lo reutilice: `client.openStream` (§3.3, «Baseline antes de la captura»). Dos cosas que son tuyas:
- **Ciérralo al cerrar la sesión de la persona.** Un `/stream` no tiene tiempo total y el `authorize` del proxy se
  evalúa una sola vez, al abrirlo: un flujo abierto sobrevive al cierre de sesión y a la revocación del acceso. Cierra
  la captura (`session.abort()` o `stop()`) cuando la persona sale, y **limita los flujos por usuario** en tu servidor:
  cada uno retiene una conexión con el Engine.
- **Sin `getToken`, un 401 o 403 de `/stream` se sigue reintentando** cada 10 s como mucho, una petición cada vez,
  hasta que la sesión termina: no hay a quién pedir otro token. Los 401 de `frames` y `analyze` sí son definitivos y
  llegan por `onError`.

### 3.6 · Pantalla de preparación y arranque lento

Entre el clic de la persona y el primer step pasan cosas que pueden tardar: las lecturas del Engine, el permiso de la
cámara, la carga visual de kodec (≈ 13,5 MB la primera vez con la cara sola, más con manos o cuerpo; de ellos, los bytes de `face-model` cuentan sólo el modelo de la cara) y, con transcripción, el reconocimiento de voz (≈ 170 MB: 145 MB de pesos, más el runtime y la librería).
En una red móvil lenta eso son minutos. El SDK no pinta nada: te cuenta cada etapa con una frase lista para enseñar,
pone un tope a lo que no depende de la persona, te deja cancelar y, si se lo pides, te envía un informe de cómo fue.
Las cargas pueden adelantarse a antes de Start: «Preparar antes de Start», más abajo.
La referencia campo a campo está en
[`SDK-OPTIONS.es.md` §7.2](SDK-OPTIONS.es.md#72--el-arranque-startup-onstartupstage-signal-y-su-informe); aquí, cómo se
monta la pantalla.

#### Las etapas y sus frases

`onStartupStage` (del cliente) se llama en cada cambio de una etapa: `engine-setup`, `device`, `camera`, `face-model`,
`first-frame`, `speech` y `engine-session`, en ese orden, salvo `device`, que corre en paralelo y nunca retrasa la
cámara. Cada evento trae `userMessage`, una frase corta para la persona en el idioma del arranque (`startup.locale`;
por defecto, el de la transcripción y, si no, el del navegador), y `messageKey`, su clave, por si prefieres tu texto
(`startup.messages`). Pinta `userMessage` y ya tienes la pantalla. Vale igual en `captureBaseline` y en grabación,
que sólo pasa por `engine-setup`, `device`, `camera` y `engine-session`. Mientras kodec carga lo visual y la voz llegan
también sus sub-etapas (`STARTUP_SUB_STAGES`; `parent` dice si son de `face-model` o de `speech`), sin frase
(`userMessage: null`): sirven para tu telemetría o para una barra más fina, y la pantalla puede ignorarlas.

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

#### Los plazos, y lo que cuestan

| Plazo | Defecto | Qué cubre | Corta por debajo de | Si vence |
|---|---|---|---|---|
| `startup.timeouts.vision.totalMs` | 120 s | Desde que se concede la cámara hasta que el modelo visual está listo: un permiso lento no lo gasta. Lo hace cumplir kodec, con lo que queda del plazo al empezar la carga | ~0,9 Mbps (≈ 13,5 MB, la cara sola) | `CaptureStartError` con `stage: 'face-model'` y `reason: 'timeout'`; la cámara se apaga y el hueco del par queda libre |
| `startup.timeouts.speech.totalMs` | 600 s | Todo el arranque de la voz: la espera de vídeo, la comprobación previa y la carga | ~2,3 Mbps (≈ 170 MB) | Aviso `stt` con `reason: 'timeout'`; la captura sigue sin voz |
| `startup.timeouts.vision.stallMs` | 20 s | Un tramo sin un byte nuevo del modelo de la cara (los ficheros `.task`, `face-asset`). Los bytes y el atasco de `face-model` son sólo de esos ficheros: el módulo y el WASM de MediaPipe (`vision-runtime`, `vision-create`) no cuentan bytes ni se atascan, así que una descarga del WASM parada no da aviso y acaba en `vision.totalMs` | — | Aviso `startup.stalled` con `stage: 'face-model'`; no corta nada |
| `startup.timeouts.speech.stallMs` | 20 s | Un tramo sin un byte nuevo de la voz, cuando kodec los cuenta (más abajo) | — | Aviso `startup.stalled` con `stage: 'speech'`; no corta nada |
| `startup.timeouts.gateMs` | 5 s | La comprobación previa de la voz y el diagnóstico del dispositivo | — | Lo que falte queda `unknown`; la captura no lo espera |

El permiso de la cámara, la espera de la orientación y tu `getToken` no tienen tope: dependen de la persona o de ti, y
`signal` los cancela. Los plazos se cambian en `startup.timeouts`; `null` quita uno y omitir la clave deja el defecto:

```ts
// …
const startup = { timeouts: { vision: { totalMs: 60_000 }, speech: { totalMs: null }, gateMs: 2_000 } }   // createProtocolClient({ …, startup })
```

⚠️ **Tras un plazo, parte de la carga puede seguir.** Al vencer, kodec corta sus propias descargas y el worker de la
voz, pero hay tres cosas que no puede cortar y abandona: la carga de la voz en el hilo principal (cuando no hay worker),
el `import()` del módulo de MediaPipe y la creación del modelo de la cara (`vision-create`, que descarga el WASM de
MediaPipe). Siguen en segundo plano, gastando datos de la persona y compitiendo con el envío
de fotogramas; el SDK nunca adjunta un reconocedor que llegue tarde, y la captura sigue sin voz. Un reintento en la
misma página **espera** a esa carga abandonada: kodec carga la voz de una en una, así que la sub-etapa queda en
`pending` con `pending: 'another-load'` mientras corre su propio plazo. Si tu público va con datos móviles, tenlo en
cuenta al elegir el plazo, o no enciendas la voz en esa pantalla.

⚠️ **Tras `face-model.timeout`, ofrece recargar, no reintentar.** `CaptureStartError.subStage` dice dónde estaba la
carga de kodec al vencer: tras `'vision-runtime'` (el módulo de MediaPipe), un reintento en la misma página vuelve a
esperar la importación colgada del módulo, aunque la red ya vaya bien, y vence otra vez: sólo recargar la página ayuda; tras `'face-asset'` o `'vision-create'`, reintentar sirve; con `null`
(el plazo venció antes de llamar a kodec, o el fallo no vino de su plazo) no se sabe. Recargar vale en los tres casos,
y por eso lo sugiere la frase de `face-model.timeout`.

Los bytes de `face-model` y su atasco los da kodec siempre. Los de `speech` (para pintar «X de Y MB») y su aviso de
atasco, sólo cuando kodec pre-descarga la voz: no en Safari ni en iOS, ni con un `model` explícito, un módulo
`transformers` inyectado, ni con WebGPU sin JSPI o WASM sin `selfHost.wasmPaths` (el detalle, en la fila `timeouts.speech.stallMs` de
`SDK-OPTIONS.es.md` §7.2). Ahí sólo los da `transcribe.progress: true`, y tiene coste: con un origen sin `Content-Length`, la librería copia el búfer entero en cada trozo, y en
un iPhone eso sube la memoria justo en la fase que ya cierra pestañas. Si sirves los pesos tú, mándalos con
`Content-Length` (la guía de transcripción, §10).

#### Cancelar: `signal`

`captureProtocol({ …, signal })` y `captureBaseline({ …, signal })` aceptan un `AbortSignal`. Abortado antes de que la
llamada resuelva, rechaza con `CaptureAbortedError` (`E_CAPTURE_ABORTED`), cuyo `stage` dice dónde estaba y cuyo
`userMessage` es la frase de `capture.aborted`. Antes de rechazar suelta lo abierto: la cámara, el micrófono y el
hueco del par. En vivo, si la cámara llegó a abrirse, `onReport` llega con `endedBy: 'abort'`; y si ya se había
llamado a `/context`, el SDK espera a que esa llamada acabe y cancela la sesión del Engine. Abortado después de
resolver no hace nada: la captura se termina con `abort()` o `stop()` del handle. En `captureBaseline` vale hasta que
el último paquete sale hacia el Engine; en grabación, hasta que `captureProtocol` resuelve. `classifyMediaError` da
`null` para este error: no es un fallo de la cámara.

#### Esperar, cancelar o seguir sin voz

Ante `startup.stalled` con `stage: 'speech'` (la descarga de la voz no avanza) la persona tiene tres salidas, y el
ejemplo de arriba las monta: **esperar** (no hagas nada: si los bytes vuelven, la etapa vuelve a `running`), **cancelar** (`abort()` del
`AbortController`) o **seguir sin voz**: abortar la captura que arranca y volver a llamar a
`captureProtocol({ …, transcribe: false })` **en el mismo cliente**, sin crear otro. Esa captura no pide el micrófono
ni transcribe, y no salen para ella los avisos de `transcribeSteps` ni `transcription.off-on-voice-step`. Lo que
cuesta: en un plan con steps de voz, esos steps llegan al Engine sin transcripción, y la interpretación no tendrá lo que
la persona dijo en ellos. Con algo preparado (subsección siguiente), la cara se adopta como siempre y la voz preparada se
suelta en cuanto la captura adopta la cara (`prepared.speech: 'unused'` en su informe); una preparación que aún no
había terminado resuelve `ready` con `transcription: 'aborted'` y `cutBy: 'capture'`, que no es un fallo. Seguir sin
voz vale también con la captura ya en marcha, pero entonces lo preparado ya es de esa captura (al pararse suelta la
voz) y la nueva vuelve a cargar la cara, de la caché HTTP del navegador: la cara preparada sólo se conserva si decides
**antes** de que la captura tenga la cara en marcha. Igual tras un fallo de `first-frame`: un reintento vuelve a cargar
la voz, salvo que lleve `transcribe: false`. Si nadie elige, decide el plazo de la voz: al vencer sale el aviso `stt` con `reason: 'timeout'` y la captura sigue sola, sin voz. Ese
mismo aviso, con `blocker` en vez de `reason`, dice que la puerta de kodec dijo que no (§7.5); su frase es la de
`speech.unavailable`. Si lo atascado es lo visual (`stage: 'face-model'`), no hay «sin voz» que valga: la persona puede
esperar, cancelar o recargar la página, que es lo que sugiere la frase de `face-model.stalled`.

#### Preparar antes de Start

**No es obligatorio.** Sin `prepare()` todo funciona como hasta ahora: la captura carga lo que necesita al pulsar
Start, con sus plazos, sus etapas y sus frases. `client.prepare()` sirve para mover esa espera a un momento en que la
persona hace otra cosa (rellenar un formulario, leer las instrucciones), y la siguiente `captureProtocol` del cliente
**adopta** lo cargado, sin ninguna opción. Nunca llama al Engine, así que funciona sin `getToken` ni proxy. Por defecto
prepara sólo la cara (`models: { face: true, speech: false }`); la voz, sólo si la pides con `models: { speech: true }`,
porque son ≈ 170 MB de datos de la persona, y pedirla en un cliente sin la transcripción de kodec (sin `transcribe`, con
`makeStt: null` o con un `makeStt` tuyo) lanza `E_UNKNOWN_OPTION`. Resuelve con un `PrepareResult` que dice cómo fue
(`outcome`: `ready`, `partial`, `failed` o `aborted`; `face`, `transcription`, `partialReason`, `messageKey` y
`userMessage`) y no rechaza por cómo fue la carga, salvo con `throwOnFailure: true`, y aun así sólo con `failed` o
`aborted`, nunca con `partial`: rechaza entonces con `PrepareError` (`E_PREPARE`), cuyo `result` es el mismo
`PrepareResult`. Las frases propias de una preparación son `prepare.speech-timeout`, `prepare.speech-error`,
`prepare.aborted` y, en una grabación que falla, `prepare.record-unsupported`. La referencia campo a campo está en la referencia de opciones, en el apartado del arranque.

⚠️ **En iPhone, y en Safari de escritorio, la preparación adelanta sólo la cara.** La voz no se adelanta en ningún
nivel: se descarga y se carga al empezar la captura, con sus plazos, así que si tu público usa iPhone no cuentes con
tener la voz lista antes de Start. Vale igual para cualquier navegador de iOS. El motivo, en palabras de kodec: «En
Safari/iOS la voz no se pre-descarga a la caché porque no se ha comprobado si esa descarga retiene el fichero entero en
la memoria de la pestaña; aparte, la transcripción usa allí el binario WASM plano porque WebGPU + JSPI no se ha
comprobado en iPhone». Con `models: { speech: true }`, el resultado lo dice con `transcription: 'not-prepared'` y
`partialReason: 'speech-not-prepared'`, sin frase: no es un fallo, es el dispositivo. En un iPhone sin WebGPU, que no
puede transcribir, no hay espera de voz que valga.

**Cuánto pesa y cuánto tarda.** Los tiempos son cuentas sobre los bytes, no una promesa: una red real con latencia
tarda más.

| Qué | Bytes | A 1 Mbps | A 3 Mbps | A 5 Mbps |
|---|---|---|---|---|
| Lo visual con la cara sola: el paquete de visión, el WASM de MediaPipe y el modelo de la cara | ≈ 13,5 MB | ~108 s | ~36 s | ~22 s |
| Manos o cuerpo, si `models` del cliente los pide | más: su propio modelo | — | — | — |
| La voz con el modelo por defecto: 145 MB de pesos, 22,5 MB de runtime y la librería | ≈ 170 MB | ~22,5 min | ~7,5 min | ~4,5 min |

- En frío, un dispositivo que prepara la cara y la voz gasta **≈ 185 MB** de datos, y los vuelve a gastar si el
  navegador borra su caché.
- El plazo de la voz por defecto (`startup.timeouts.speech.totalMs`, 600 s) la corta por debajo de ~2,3 Mbps.
- **La descarga de la voz no pide permiso de micrófono**: nada en el navegador le dice a la persona que se están
  bajando ≈ 170 MB. Cuándo es aceptable gastar eso en su tarifa lo decides tú; el SDK no descarga nada que no pidas.

**Cuánto tardará la voz.** `PrepareResult.estimatedSpeechMs` estima en ms lo que tardarán los pesos de la voz, a la
velocidad de la descarga del modelo de la cara de esa misma carga. Es **orientativa y tiende a pasarse**: esa velocidad
se toma mientras el WASM de visión (y la voz, si la pediste) bajan a la vez por la misma conexión, así que sale más
baja que la real; y cuenta sólo los pesos (el runtime y la librería añaden algo más). Es `null`, nunca `0`, cuando no
se puede estimar: sin bytes de la cara (no la pediste, o `level: 'cache'`, que no cuenta bytes), una descarga de la cara
de menos de 1 s (no se distingue de la caché), un modelo cuyo peso no se sabe (uno explícito) o pesos que ya están en
caché. Una captura la rellena también sin `prepare()`, con su propia descarga de la cara, en su informe de arranque
(`null` sin voz y en una línea base). Para una cuenta atrás en vivo, usa `bytes`, `total` y `bytesPerSec` de la
sub-etapa `stt-weights` en `onStartupStage`, donde kodec cuenta esos bytes (no en Safari ni en iOS):

```ts runnable
import type { StartupStageEvent } from '@neurologyca/capture'

// Seconds left of the speech weights, or null when kodec does not count them here.
function speechSecondsLeft(e: StartupStageEvent): number | null {
  if (e.stage !== 'stt-weights' || e.bytes === null || e.total === null || e.bytesPerSec === null || e.bytesPerSec <= 0) return null
  return Math.round((e.total - e.bytes) / e.bytesPerSec)
}
```

Con la voz adoptada, `SessionReport.modelDownload` queda `null` aunque pidas `transcribe.progress: true`: los bytes de
la voz los da la etapa `speech` del arranque.

**Los plazos de una preparación.** Son los del cliente (`startup.timeouts`); `timeouts` en la llamada los sustituye
sólo para ella. La cara cuenta `vision.totalMs` desde que la preparación la pide (no hay cámara); la voz, `speech.totalMs`
desde que se le pide a kodec, con su comprobación previa dentro (si vence antes de que conteste, también es
`speech-gate-timeout`). `gateMs` acota esa comprobación por fuera, desde la llamada, y **no corta nada**: si vence
antes de que conteste, la voz queda `not-prepared` con `partialReason: 'speech-gate-timeout'` y
`transcriptionGate.pending: true`, y `prepare()` resuelve mientras kodec sigue cargando por detrás hasta `release()` o tu
`signal` (si llega a cargarla, la captura la adopta igual). `speech-not-prepared`, en cambio, sólo sale donde la voz no
se adelanta: en Safari e iOS (y fuera de una ventana, donde no se sabe qué motor es), o donde kodec no puede decir si este
motor la retiene, cosa que kodec dice al instante, en la misma llamada, y con `level: 'cache'` cuando kodec no puede
pre-descargarla. Nada espera al diagnóstico del dispositivo
antes de pedir los modelos: la cara tarda como mucho `vision.totalMs` y `speech-gate-timeout` llega como mucho a
`gateMs`, los dos desde la llamada; sólo el resultado espera, antes de resolver, lo que quede del diagnóstico, como
mucho `gateMs`. `gateMs: null` espera a la puerta de la voz sin límite y no espera al diagnóstico (una preparación que no
pide ningún modelo sí, sin límite). Y con `vision.totalMs: null` y sin `signal`, una carga prestada a una captura que se
cuelgue mantiene los modelos prestados hasta que vuelva: renunciaste a los topes.

**Repetir, sustituir y soltar.**

- Llamar otra vez con opciones idénticas (el mismo `signal` incluido) mientras la anterior sigue, o está lista y sin
  usar, devuelve **la misma promesa**. **Cualquier diferencia sustituye**: la anterior resuelve `aborted`, lo cargado
  se suelta (aviso `prepare.released` con `reason: 'replaced'`) y se prepara entero lo pedido; la cara vuelve a salir
  de la caché del navegador, pero se crea de nuevo. Decide de una vez qué preparar.
- Un reintento tras un `partial` o un `failed` que pide sólo lo que ya tiene lo preparado, si ninguna captura lo ha
  tomado, lo reutiliza sin descargar: resuelve `ready` con el informe **original**, tal como fue, `partial` incluido.
  Sin `keepPrepared`, lo que una captura tomó alguna vez nunca se reutiliza; con la opción, sí (más abajo).
- `client.release()` suelta lo preparado que ninguna captura tiene y resuelve `aborted` una preparación en curso (aviso
  `prepare.released` con `reason: 'release'`, sólo si había algo cargado o cargando). Es síncrono e idempotente.
  **Llámalo antes de soltar un cliente**, por ejemplo al desmontar un componente: si no, el cliente y lo que cargó
  siguen vivos hasta que la página se va. Con `keepPrepared`, en todo cliente, haya preparado o no; y a mitad de una
  captura sí hace algo: cuando esa captura pare, no conservará nada (la captura sigue).
- Cuando la página se va (`pagehide`, también hacia la caché de páginas del navegador), el cliente suelta lo que
  preparó (`reason: 'pagehide'`), la preparación resuelve `aborted` y no se envía informe final: la última palabra en
  tu receptor es el parcial `unfinished`. Con `keepPrepared` suelta también lo conservado. Ocultar la pestaña
  (`visibilitychange`) no suelta nada.
- Con una captura o una línea base de este cliente en curso, hasta que su sesión termina, `prepare()` rechaza con
  `PrepareError` y `reason: 'capture-in-progress'`, con o sin `throwOnFailure`. Y empezar una captura o una línea base
  corta una preparación que no pide ningún modelo y aún espera el diagnóstico del dispositivo: termina `aborted` con
  `cutBy: 'capture'`, sin frase, sin informe con `on: 'failures'` y sin rechazo. Una que pide algún modelo ya se lo pidió
  a kodec cuando `prepare()` devuelve su promesa, y no se corta.
- Una captura que se cancela o falla mientras arranca devuelve lo preparado antes de que su promesa rechace: en cuanto
  rechaza, `prepare()` ya no contesta `capture-in-progress`.
- El aviso `prepare.stale` (con `part`, `fields` y `reason`: `'stale'` o `'already-adopted'`) dice que la captura no
  pudo usar una parte de lo preparado y la carga ella; no es un error de kodec. Como lo preparado sale de la misma
  configuración del cliente, no debería salir.

**Conservar los modelos entre capturas: `keepPrepared`.** Sin la opción, cada captura suelta al parar lo que usó, y la
siguiente vuelve a cargarlo: la voz, ≈ 145 MB de pesos que descargar más su runtime, se crea otra vez en memoria aunque
esté en la caché (lo que ocupa conservado: SDK-OPTIONS, §1.14). Con `createProtocolClient({ …, keepPrepared: true })`, apagada por defecto y sólo en vivo, lo que cargaron
`prepare()`, cada captura y cada línea base vuelve al cliente al parar, y lo adopta la captura siguiente; la línea base
adopta además la cara preparada. **La memoria se queda**: esos modelos siguen cargados en la página entre una captura
y otra, mientras la persona hace otra cosa, hasta `client.release()`, el `pagehide` o que kodec deje inservible una
parte (`prepare.released` con `reason: 'unusable'`). Por eso, con la opción, `client.release()` al desmontar hace falta
en todo cliente, haya preparado o no. **Lo recomendable con la opción**: una
`client.prepare({ models: { face: true, speech: true } })` antes de la primera captura o línea base; sin ella, la
primera captura sigue cargando la voz (en un portátil con GPU integrada AMD, unos 2 s más), y después no hay que
llamar a nada entre tomas. En Safari y en iOS sólo se conserva la cara, y dos clientes en la página doblan
la memoria. El detalle, en la referencia de opciones, en el apartado de `keepPrepared`.

**Caso 1: mientras rellena un formulario o lee las instrucciones.** Al enseñar el formulario, prepara la cara y la voz;
el botón Start llama a `captureProtocol`, que adopta. Si la persona pulsa antes de que termine, la captura espera lo que
falte (con sus plazos) y su pantalla ve los bytes; pero **si luego cancela, lo que se estaba descargando puede
perderse**, y la próxima vez se descarga de nuevo. Si la preparación dice que la voz no llega y la persona elige seguir
sin ella, Start lleva `transcribe: false`. En iPhone: la cara llega preparada; la voz, al pulsar Start.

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

**Caso 2: tras el consentimiento.** La voz, sólo después de que la persona acepte que se use su micrófono: su descarga
no pide ese permiso, pero ≈ 170 MB de datos merecen haber dicho que sí a algo. En iPhone: la llamada prepara la cara; la
voz se descarga al empezar, también tras el sí.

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

**Caso 3: sólo la cara, y la voz más tarde.** Prepara la cara en la bienvenida, lee `estimatedSpeechMs` y pide la voz
después. Con cara y voz a la vez kodec las descarga en paralelo, así que la estimación llega cuando la voz ya empezó: sirve
para esperar o no, no para decidir antes. Pedir la voz después **sustituye** lo preparado: la cara se crea otra vez,
desde la caché del navegador, y eso cuesta unos segundos. Al revés no: **una llamada más estrecha suelta lo ya cargado**
(`prepare()` con la cara sola después de pedir la voz suelta la voz). Y en un componente que se monta dos veces, pasa el
**mismo** `signal` (o ninguno): con un `AbortController` nuevo en cada montaje, cada uno sustituye al anterior y la
descarga vuelve a empezar. En iPhone: no hay voz que adelantar, y la estimación sirve para avisar de la espera al
empezar.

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

**Caso 4: calentar la caché en una página anterior.** En otra URL del mismo origen (una portada, una sala de espera) no
hay cliente que adopte, así que sólo se puede descargar a la caché del navegador: `prepareCapture({ level: 'cache' })`,
de la entrada principal, que acepta las mismas claves de configuración que `createProtocolClient` (y `prepare` para
elegir qué calentar, porque `models` ya es la selección de MediaPipe). Para que caliente lo mismo que pedirá la captura,
las dos páginas leen **la misma configuración**: con otra, nada falla, pero la captura descarga de nuevo lo que no
coincida. Lo que se gana es la descarga; crear los modelos en memoria al empezar sigue costando segundos. Una llamada
idéntica mientras otra sigue en curso comparte la descarga (un componente montado dos veces en el modo estricto de
React llama a kodec una vez), pero unos callbacks escritos en línea son una función nueva en cada render y hacen la
llamada distinta. `captureCacheStatus()` acepta el mismo objeto de configuración (ignora `onStartupStage`) y dice qué
está ya en la caché: sólo `speechWeights` y `sttRuntime` informan; `faceModel`, `sttLibrary` y `visionRuntime` son
siempre `'unknown'`, y `cached` es una foto del momento. En iPhone sólo calienta la cara: la voz se descarga al empezar.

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

`level: 'cache'` existe también en el cliente (`client.prepare({ level: 'cache' })`) y no deja nada en memoria: se
rechaza durante una captura como el otro, pero `release()` no lo termina (sólo su `signal`), y dos llamadas con opciones
distintas corren a la vez. No lo mezcles con Start en la misma página: una captura que empieza mientras corre no tiene
nada que adoptar, su voz espera detrás de la pre-descarga y la cara puede bajarse dos veces. Espera a que termine, o
usa `level: 'memory'`.

**Caso 5: el comportamiento de hoy, y una SPA.** No llames a nada: la captura carga al pulsar Start. Si un componente
prepara, suelta al desmontarlo con `client.release()`. En el modo estricto de React (que en desarrollo monta, desmonta
y vuelve a montar) eso suelta y prepara otra vez. En iPhone, igual que en cualquier otro sitio.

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

**Caso 6: grabación.** `prepare()` dice antes de pedir permisos si este dispositivo puede grabar, sin cargar nada; el
ejemplo está en el bucle de la grabación (§4.1). En iPhone, lo mismo: el diagnóstico no depende del motor.

**Caso 7: con línea base.** Prepara **antes** de `captureBaseline` o **después** de que termine, nunca durante: mientras
corre, `prepare()` rechaza con `capture-in-progress`. Una línea base que empieza justo después de llamar a `prepare()` no la
corta: los modelos ya se le pidieron a kodec. Sin `keepPrepared`, la línea base no adopta lo preparado, que queda para `captureProtocol`. Igual con una captura: prepara la siguiente **cuando la actual termine**. Con `keepPrepared`
basta la `prepare()` de antes de la línea base: la línea base adopta la cara, y entre tomas no hay que preparar nada.
En iPhone, lo mismo, con la cara sola.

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

**Con `keepPrepared` no hace falta nada de eso**: ni `await stop(); client.prepare()` entre capturas, ni `prepareNext()`.
La línea base adopta la cara preparada y deja la voz viva para la captura; cada captura devuelve al parar lo que
cargó, y la siguiente lo adopta. En iPhone, lo mismo, con la cara sola. Y donde se niega la transcripción (sin WebGPU
y sin `allowWasmWorker`), preparar entre capturas cuesta: la voz nunca se conserva, y una `prepare()` que la pide suelta
la cara conservada y la vuelve a cargar en cada toma. Allí, prepara una vez antes de la primera captura y no entre
capturas, o pide sólo la cara (`prepare({ models: { face: true } })`).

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

**Por qué puede fallar, qué ves y qué hacer.**

| Causa | Qué ves | Qué hacer |
|---|---|---|
| Red lenta | `startup.stalled` (con `stage` y `subStage`) y etapas `stalled`; al vencer el plazo, la parte `failed` con `reason: 'timeout'`: `partial` con `speech-timeout` (la voz) o `failed` (la cara) | Esperar; seguir sin voz con `captureProtocol({ …, transcribe: false })`, que conserva la cara preparada; empezar igual (la captura vuelve a intentar la voz, con sus plazos); preparar sólo la cara; u ofrecer la captura en diferido (más abajo) |
| Red caída o error HTTP | la parte `failed` con `reason: 'network'` (o `'error'`) | Reintentar `prepare()`: lo que se descargó entero queda en caché; o dejar que cargue la captura |
| La cara falla y la voz cargó | `outcome: 'failed'`, `face: 'failed'`, `transcription: 'ready'` | Empezar igual: la captura carga la cara ella misma y adopta la voz ya cargada, sin descargarla otra vez. Reintentar `prepare()` la sustituiría (la voz se crea de nuevo, desde la caché del navegador). **Si no se va a empezar**, `client.release()`: si no, ≈ 170 MB siguen cargados hasta que la página se va |
| Sin WebGPU (muchos Android) | `transcription: 'unavailable'`, `transcriptionGate.blocker: 'no-webgpu'`, `partial` con `speech-unavailable`; no se descargó nada | Seguir sin voz, u ofrecer la captura en diferido |
| Veto provisional (el dispositivo fue lento antes) | `transcription: 'pending'`, `transcriptionGate.vetoProvisional: true`: la voz se descargó igual. Si el veto tapa una negativa que seguiría al caducar (sin WebGPU y sin `allowWasmWorker`), no se descarga nada: `transcription: 'unavailable'`, `transcriptionGate.blocker: 'video-cost-veto'`, `partial` con `speech-unavailable` | Nada: la sesión decide al medir su vídeo. Esa descarga puede haberse gastado en balde. Con `'unavailable'`, como en la fila de arriba: seguir sin voz, u ofrecer la captura en diferido |
| Safari o iPhone, en cualquier nivel | `transcription: 'not-prepared'`, `partial` con `speech-not-prepared`; la cara sí se preparó | Nada que arreglar: la voz se carga al empezar la captura, con sus plazos. Enseña su espera en la pantalla de la captura, no en la de la preparación |
| `level: 'cache'` sin cuota o sin pre-descarga posible | la sub-etapa de los pesos (`stt-weights`) `skipped` con `blocker` `'no-quota'` o `'unsupported'`; `partial` con `speech-not-prepared`. Si sólo el runtime sale `skipped` (un ejecutor sin runtime que adelantar: WebGPU sin JSPI, o WASM sin `selfHost.wasmPaths`), o con `'no-quota'` cuando los pesos ya estaban en caché y no queda sitio para el runtime, los pesos están: `transcription: 'cached'`, y la captura descargará sólo el runtime | Seguir: la captura descargará la voz al empezar |
| `selfHost.wasmPaths` de texto y el host no sirve la pareja de onnxruntime de ese dispositivo | la sub-etapa `stt-runtime` `failed` con `'network'`; `partial` con `speech-error` y `messageKey: 'prepare.speech-error'`. En la captura, el aviso `stt` con `cut.code: 'stt-runtime-missing'` y la captura sigue sin voz | Servir bajo el prefijo la pareja que kodec pide (`ort-wasm-simd-threaded.jspi.{mjs,wasm}` con WebGPU y JSPI, `ort-wasm-simd-threaded.{mjs,wasm}` en el resto), o pasar `wasmPaths` como objeto (la guía de transcripción, §10) |
| El dispositivo no contesta a tiempo si puede transcribir | `transcription: 'not-prepared'`, `partial` con `speech-gate-timeout`, `transcriptionGate.pending: true` | Seguir: la captura volverá a preguntar |
| Start y luego Cancelar mientras se preparaba | `capture.aborted` de la captura; la parte que la captura esperaba se perdió. Una preparación ya resuelta no cambia; una que no, resuelve sin contar esa parte como fallo (`cutBy: 'capture'`) | Preparar otra vez si se va a volver a empezar |
| «No se ve la cara» (`first-frame`) tras empezar | sin `keepPrepared`, lo preparado ya lo usó esa captura: el reintento vuelve a cargar la voz. Con la opción, la captura fallida devuelve lo que puede (la voz) y el reintento lo adopta: la voz no se vuelve a cargar | Sin la opción: esperar la carga de la voz en la pantalla de la captura, o reintentar con `transcribe: false`. Con ella: reintentar |
| Pestaña oculta mientras prepara | según el navegador, sigue, se frena (atascos) o se para (iOS suspende la página); llega un parcial `unfinished` | Mirar `outcome` al volver; si falló, reintentar |
| Memoria: el sistema cierra la pestaña con los modelos cargados, sobre todo en móviles modestos | la página se recarga; queda el parcial `unfinished` si llegó a salir; si estaba cargando la voz, kodec lo aprende (`learned.attemptInFlight`) y la próxima vez puede negarla | Preparar la voz justo antes de Start, no al principio de un formulario largo; o sólo la cara |
| Recarga o navegación | lo preparado en memoria se pierde (`prepare.released` con `reason: 'pagehide'`); lo que está en caché sigue | Preparar otra vez en la página nueva |
| Abort o `release()` | `outcome: 'aborted'`, `prepare.released` | — |
| Otra configuración en la página que calienta y en la que captura | nada falla: la captura descarga lo que no coincide | Compartir la configuración (caso 4) |
| `prepare()` durante una captura o una línea base | `PrepareError` con `reason: 'capture-in-progress'` | Llamarla antes, o cuando termine |

**Los límites.**

| Límite | Qué quiere decir |
|---|---|
| En Safari y en iPhone sólo se adelanta la cara | La voz no se prepara ahí en ningún nivel: se carga al empezar la captura |
| Lo de `level: 'memory'` vive en la página | Se pierde al recargar, al navegar y al entrar en la caché de páginas del navegador |
| La caché es del navegador | Puede borrarla cuando quiera, sobre todo tras días sin visitar el sitio; no hay plazo que se pueda dar por hecho. El modelo de la cara, en la caché HTTP, se revalida pasada una hora |
| `cacheStatus` no sabe de la cara | `faceModel` es siempre `'unknown'` |
| Un cliente guarda una preparación, y la adopta una captura | Otra captura del mismo cliente en otro par carga normal; dos clientes en la página, cada uno con lo suyo, ocupan el doble: un cliente por página |
| Sin `keepPrepared`, la voz se suelta tras cada sesión | Cada captura necesita su preparación; con la opción no, a cambio de la memoria que se queda |
| La memoria preparada está ocupada | Mientras la persona hace otra cosa; con `keepPrepared`, también entre capturas, hasta `client.release()` o el `pagehide` |
| En Safari 16.x no se detecta que la cara pierda su contexto de GPU | Allí la cara puede quedarse sin caras en silencio; en el resto kodec la vuelve a cargar (`face.context-lost`, `prepare.face-lost`) |
| Los datos se gastan | Aunque la persona no llegue a empezar |

#### Si la voz no llega, ofrece la captura en diferido

Si tienes montado el modo grabación (§4), un arranque sin voz no tiene por qué acabar en una sesión sin voz: una
grabación se transcribe después, en el servidor. Cuando la voz no llega (`stt` con `reason: 'timeout'`, o con
`blocker` porque el dispositivo no puede) y antes de abrir el primer step, puedes cerrar la captura en vivo con
`session.abort()` y ofrecer grabarla. **Pide permiso antes**, porque cambia lo que sale del móvil: en vivo salen
landmarks; en grabación, el vídeo y el audio (§8 de la guía de privacidad). Una frase de ejemplo: «El reconocimiento
de voz no ha podido prepararse en este dispositivo. ¿Grabamos la sesión y la procesamos después? Tu vídeo y tu audio
saldrán del móvil hacia nuestro servidor.» Sólo con un sí llama a `captureProtocol` en modo grabación. Sin el modo
grabación montado, la captura sigue sin voz.

#### El informe de arranque

Cada arranque deja un `StartupReport`: las etapas con sus tiempos, el diagnóstico del dispositivo, cómo terminó
(`outcome`: `ready`, `partial`, `failed`, `aborted` o `unfinished`) y por qué. En vivo y en `captureBaseline` llega en
`SessionReport.startup`, por `onReport`, congelado al resolver o rechazar la llamada: es el mismo informe que se envía.
Para recibirlo también en tu servidor —el único camino en grabación, que no emite `SessionReport`, y el único que ve un
arranque que la persona abandonó cerrando la pestaña—, dale una URL (la misma opción vale en `createRecordingClient`):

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

- **Sin `report` no sale nada de la página.** Con `report.url`, el SDK envía el informe al terminar cada arranque,
  bien o mal, y uno parcial (`unfinished`) cada vez que la página se oculta o se cierra a medio arrancar, uno por
  episodio. Va con `navigator.sendBeacon` y, si no sale, con un único `fetch` con `keepalive`. Sin reintentos.
- **`on: 'failures'`** envía sólo lo que no fue bien: todo salvo `ready` y salvo un `partial` porque el dispositivo no
  puede transcribir, que es un hecho del dispositivo, o (en una preparación) porque la voz no se adelantó o su puerta
  no contestó a tiempo; tampoco una preparación que solo dejó sin terminar la captura que la tomó (tu abort de esa
  captura, o la captura siguió sin ella: `aborted` con `cutBy: 'capture'`).
- **`context`**: hasta 8 claves tuyas, con valores de hasta 128 caracteres, para cruzar el informe con tu usuario.
  Viajan tal cual: no metas ahí datos personales que no quieras en ese informe.
- **CSP:** la URL tiene que estar en `connect-src`.
- **El receptor:** `createStartupReportReceiver`, de `@neurologyca/capture-server`, lo recibe, lo valida y lo guarda
  (en disco con `localDiskStartupReports`, de `@neurologyca/capture-server/node`, o en tu propio almacenamiento). Es
  anónimo por diseño —`sendBeacon` no lleva cabeceras propias—, así que exige `allowedOrigins` y acota el tamaño y el
  ritmo; guarda sólo el cuerpo validado, sin cabeceras ni IP, durante 14 días o hasta 100 MiB por defecto, y al leer se
  queda con el último envío de cada arranque. El detalle, en el README de `@neurologyca/capture-server`.

**El informe de una preparación, y cómo juntarlo con el de la captura.** Cada `prepare()` y cada `prepareCapture()` es un
arranque propio, con su `startupId`, y deja su informe si `startup.report` lo pide (una llamada que devuelve la promesa
de otra no crea arranque). Lleva `kind: 'prepare'`; `level`, el nivel pedido (`'memory'` o `'cache'`; `null` en la de
una grabación, y siempre en una captura o una línea base); `cutBy: 'capture'` si la cortó una captura o una línea base de este cliente: la que esperaba lo preparado, o una que empezó mientras una preparación sin modelos aún esperaba su diagnóstico
(`null` en todo lo demás); y sólo sus etapas: `device`, `face-model` y `speech`, con sus sub-etapas. `mode` sigue
diciendo qué cliente lo produjo: `'live'` para `client.prepare()` en vivo y para `prepareCapture()`, `'record'` para la
de una grabación. `PrepareResult.report` es el informe de la preparación, congelado (el que se envía si `startup.report` lo pide; existe aunque no lo pida). La captura que adopta lleva su propio
informe, con su propio `startupId`, y en él el bloque `prepared`: `prepareId` (el `startupId` de la preparación),
`level` y, para `face` y para `speech`, `'adopted'` (lo usó), `'stale'` (había, con otra configuración: el aviso
`prepare.stale`), `'unused'` (había y no se usó) o `'not-prepared'` (no se pidió). Con `keepPrepared`, también una línea base lleva el bloque, y cuando lo prestado venía de una
captura o una línea base anterior el bloque lleva `origin`, por parte (`'prepare'`, `'previous-session'` o `null`), su
`prepareId` puede ser `null` (ninguna parte viene de un `prepare()`) y el informe es `schema: 2`; una preparación servida
de lo conservado lleva `kept: true`. Para juntar los dos en tu receptor,
busca el informe cuyo `startupId` es ese `prepareId`. Y en `onStartupStage` cada evento trae su `kind`: con una
preparación en marcha cuando empieza la captura llegan intercalados los eventos de dos `startupId`, y la pantalla de la
captura pinta los suyos (mientras espera lo preparado, el SDK le reenvía esas etapas con su `startupId`).

#### El diagnóstico del dispositivo

La etapa `device` mira, por capacidad y nunca por el user-agent, lo que decide si la captura y la voz pueden ir en este
dispositivo: el contexto seguro, `getUserMedia`, la ruta de captura de kodec, WebGPU por adaptador, JSPI, WASM SIMD,
`AudioWorklet`, el almacenamiento persistente y, en grabación, MP4. Corre en paralelo y acotada por `gateMs`, así que
nunca retrasa la cámara; lo que no conteste a tiempo queda `unknown`. Eso sí, `captureProtocol` (en vivo y en grabación) y
`captureBaseline` esperan al diagnóstico antes de resolver, como mucho lo que quede de `gateMs` (con `gateMs: null` no
lo esperan), así que subir `gateMs` puede alargar el arranque. Sale en `SessionReport.startup.device`, con un
veredicto en `capture` (`'ok'`, `'degraded'`, `'unsupported'`, o `null` si una comprobación que lo decide quedó sin
respuesta). Un dispositivo sin adaptador WebGPU puede hacer la captura y no reconocer la voz: es el `stt` con
`blocker: 'no-webgpu'`, y su frase dice qué hace falta.

⚠️ **El user-agent no dice la versión de iOS.** Safari en iOS 26 y 27 se anuncia como `iPhone OS 18_7`; sólo el
token `Version/` dice la versión real. Por eso el informe lleva, junto a `userAgent`, `uaVersionToken` (`Version/…`, o
`CriOS/…`, `FxiOS/…` y `EdgiOS/…` en Chrome, Firefox y Edge para iOS). Si agrupas por versión al analizar los informes, lee ése. El SDK no decide nada por el
user-agent.

#### El dispositivo de la captura: `SessionReport.device`

`SessionReport.device` dice en qué se hizo la captura. No es `SessionReport.startup.device`, que es la lista de
comprobaciones de capacidad del arranque (arriba). Llega en vivo, en `captureBaseline` y en el informe del replay
(§5.4), y **nunca se envía al Engine**: es tuyo, como el resto del informe.

| Campo | Qué es |
|---|---|
| `handheld` | `true` en un móvil o una tableta, `false` en un ordenador de sobremesa o un portátil, `null` cuando no se puede saber. Inferido del navegador, con la misma regla que la regla de vertical del modo grabación |
| `os` | `'ios'`, `'ipados'`, `'android'`, `'windows'`, `'macos'`, `'chromeos'`, `'linux'`, o `null` (sin user-agent, o uno que no conoce). Inferido |
| `browser` | La marca, no el motor (en iOS todos los navegadores usan WebKit): `'chrome'`, `'edge'`, `'safari'`, `'firefox'`, `'samsung'`, `'other'` (otra marca, o el WebView de una app), o `null` (sin user-agent). Inferido |
| `input` | La fuente que se pidió a la captura: `'camera'` (`{ type: 'webcam' }`), `'stream'` o `'video'`; `null` en un replay cuyo manifiesto no lo dice |
| `track` | La pista de vídeo tal como la entregó la fuente: `width`, `height`, `frameRate`, `facingMode` (`'user'`, `'environment'` o `null`) y `orientation` (`'portrait'` o `'landscape'`, del ancho y el alto). Medido; un campo que no se leyó es `null`, nunca `0` |

- **`track` es una instantánea**: se lee una vez, en el primer frame de la captura, tenga cara o no. Una rotación
  posterior no la actualiza. Es `null` cuando no llegó ningún frame (un abort o un arranque fallido antes del primer
  frame) o cuando la pista no se pudo leer. Con un `<video>`, `frameRate` y `facingMode` van `null`.
- **`device` siempre es un objeto** con una cámara, un stream o un vídeo, también con una fuente de frames propia
  (`makeSource`); entonces `track` es `null` cuando esa fuente no expone una pista de vídeo.
- **Los límites de la inferencia.** Lee el user-agent, los puntos táctiles y, en Chromium,
  `navigator.userAgentData.mobile` (sólo para `handheld`), nada más; no se mide ni se contrasta con una lista de
  dispositivos. Casos conocidos:
  - un móvil Android en modo «sitio de escritorio» sale `handheld: false` y `os: 'linux'`;
  - un iPhone en modo «sitio de escritorio» (user-agent de Mac con puntos táctiles) sale `os: 'ipados'`;
  - un portátil táctil y un Chromebook salen `handheld: false`;
  - un sistema que no conoce da `os: null`, y un navegador Chromium que se anuncia como Chrome da `'chrome'`.

  Úsalo para adaptar tus pantallas o agrupar tus informes, no para decidir si una captura vale.

**Antes de capturar: `describeDevice()`.** Da la parte inferida (`handheld`, `os`, `browser`) sin esperar al
informe. Está en `@neurologyca/capture/helpers`, y también en `@neurologyca/capture`, en
`@neurologyca/capture/record` y en el CDN. Lee `navigator`, o el `NavigatorLike` que le pases; sin ninguno de los
dos, los tres campos van `null`. Nunca lanza.

```ts runnable
import { describeDevice } from '@neurologyca/capture/helpers'

const device = describeDevice()
if (device.handheld === true) {
  // a phone or a tablet: show your portrait layout
}
console.log(device.os, device.browser) // 'android' 'chrome', say; null when it cannot be told
```

En grabación no conoce `recording.handheld`: si ahí fuerzas la detección, tu valor es el que llevan la grabación y el
`device` del replay, no lo que contesta `describeDevice()`.

### 3.7 · Experimental

**Experimental.** Las opciones de esta sección no están congeladas y pueden cambiar; pruébalas contra tu Engine antes de
capturar a personas reales. Ninguna cambia nada si no la pasas: sin ellas, la captura es la de §3.1 a §3.6. Sus filas
están en [`SDK-OPTIONS.es.md`](SDK-OPTIONS.es.md) §3 y §7.

#### `results: 'skip'`: cerrar una captura sin leer sus resultados

Para una página que usa la persona capturada, que no debe leer sus propias mediciones. Su token puede cerrar la
captura pero no leer resultados: un token de captura emitido con `scope: participant` (con él, `/results` responde 403,
y también `client.retrieveResults`), o tu proxy con `participant: true` (abajo). Con
`captureProtocol({ results: 'skip', triggerAnalysis: false })` la captura termina en `complete` en cuanto el Engine da
la sesión por `completed`, sin leer `/results`: `stop()` devuelve `hcis`, `hcisByStep` y `frameCount` a `null`, y no
hay `onResult`. Los resultados los lee después tu backend (`admin.getResults`). `'skip'` exige
`triggerAnalysis: false`: cualquier otro valor lanza `UnknownOptionError` antes de tocar nada.

⚠️ **`complete` necesita una sesión creada después de que empezara la captura.** Una página recargada con el mismo
`captureId` reutiliza la sesión que ya existía, nunca se ve como nueva, y la captura acaba en `timeout` aunque esté
entera. Pasa un `captureId` nuevo en cada carga de la página (§3.4, «Recargar la página»).

**El 403 reconocido.** Con `results: 'fetch'` (el defecto) y un token que no puede leer resultados, `/results`
responde 403. Cuando el SDK lo reconoce —el `CAPTURE_TOKEN_SCOPE` del Engine, que también da a un token de captura
normal fuera de su ámbito (otra mecánica u otra captura), o el `E_ROUTE_CLOSED` de tu proxy— corta al momento con
`E_RESULTS_FORBIDDEN` (`recoverable: false`, sin reintentos; §7.1). En `/analyze*`, el mismo 403 da el aviso
`analysis.out-of-token-scope`. Cualquier otro 403 se lee como antes.

**El proxy para el participante: `participant`.** `createEngineProxy({ participant: true })` cierra `results`,
`analyze` y `analyze-stream` con un 403 `E_ROUTE_CLOSED` y no deja que ningún paquete pida la interpretación; el
detalle está en el README de `capture-server`. No toca el stream: si tu backend pide una
interpretación de esa sesión, su `constellation.complete` llega igualmente a la página por el stream.

#### `stepOrder: 'any'`: los steps en el orden en que los presentas

⚠️ **Todavía no recomendado.** Hasta que el Engine despliegue su arreglo, una sesión cuyos steps no corrieron en el
orden del plan se queda sin las HCIs de sesión, y un protocolo interpretado recibe una interpretación peor. Con
`'strict'` (el defecto) no cambia nada.

Con `captureProtocol({ stepOrder: 'any' })` abres cualquier step del plan por su `order`, una vez cada uno; un step
fuera del plan, o uno que ya corrió, lanza `StepSequenceError` como siempre. El `mediaPid` que declaras se comprueba
contra el step que abres (`E_MEDIA_UNKNOWN`). El SDK te da `PlanStep.pid` y `order`; la clave de tus bloques a los
steps del guion es **tuya**, el SDK no puede adivinarla. Cada paquete de un step lleva su `PlanStep.pid` como `stepPid`.

**Steps opcionales.** `stop()` admite steps que no corrieron si todos son `optional: true` en el plan; uno
obligatorio sigue lanzando `PlanIncompleteError`, y también un step que quedó abierto. Terminar sin los opcionales
exige un Engine que acepte la cuenta declarada (hoy solo su entorno de desarrollo): sin ello, `stop()` acaba en
`timeout` sin ninguna otra señal.

**El Final se retiene.** `end()` (y `run()`) manda los paquetes parciales del step y **retiene su Final**, porque
solo la llamada siguiente dice si era el último. El siguiente `start()` o `run()` **abre su step en el acto** y el Final
retenido sale en segundo plano, como un Final normal; `stop()` cierra la mecánica con él. Los Finals salen de uno en uno,
en el orden en que corrieron los steps, y ningún paquete de un step posterior sale antes que ellos. `step-complete` llega
cuando el Final se acepta, no cuando se retiene. Así que:

- **Que `start()` resuelva no significa que el step anterior haya entrado**, y que resuelva `end()` tampoco. El
  `step-complete` de un step puede llegar con el siguiente ya abierto.
- **Un fallo de un Final enviado en segundo plano llega por `onError`**, en el momento y una vez, con el `stepOrder` del
  step que falló y el estado `invalidated`. Un 400 de uso del Engine llega igual, con el `code` `E_MEDIA_UNKNOWN` o
  `E_STEP_SEQUENCE`. Después no se manda nada más: el `end()` del step abierto resuelve, el siguiente `start()` lanza
  `SessionInvalidError` y `stop()` resuelve con `invalidated`. Un 400 de uso sobre un paquete del step que
  sigue abierto se lanza desde su `end()`, como con `'strict'`, y uno sobre el step de cierre rechaza `stop()`.
- **Un step sin ningún fotograma utilizable sigue fallando en su propio `end()`**, con `EmptyStepError`, sin esperar a nada;
  no manda nada y se puede volver a abrir.
- **`stop()` espera a todos los Finals que queden por mandar** antes del de cierre. Con una conexión lenta la espera está
  ahí, no entre steps. Mientras esperan, el step abierto guarda hasta 1200 fotogramas (unos 40 s a 30 fps); a partir de ahí
  descarta los más antiguos, con el aviso `backpressure`.
- **Llama a `stop()` en cuanto acabe el último `end()`.** Más de 300 s después, el Final de cierre llega cuando el
  Engine ya dio la sesión por perdida: un 409.
- **Cerrar la pestaña entre el último `end()` y el final de `stop()` pierde la captura entera**: los Finals pendientes y el
  de cierre no salen nunca, y nada lo rescata en `pagehide`. Es un límite de este modo.
- **Una cámara perdida con un Final retenido y ningún step abierto** no hace nada al momento: `stop()` cierra normal
  con el Final retenido, y el siguiente `start()` lo descarta junto con los que queden por mandar, emite `E_CAPTURE_LOST` con el `stepOrder` del step que
  se negó a abrir, y falla con `SessionInvalidError`.
- **Recargar con un Final retenido**: el step retenido se queda sin su Final en el Engine. Solo se arregla si vuelves a
  presentar ese step; si alguien reanuda a mitad, la sesión no cierra nunca y muere por inactividad.
- **Reiniciar exige que el primer step presentado sea el step 1.** Un `captureId` nuevo sobre una sesión todavía viva
  cuyo primer step presentado no es el step 1 es un 409 con `restartRequired: true`, como antes, y además el intento
  viejo queda vivo 300 s más.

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

El bloque de arriba solo construye el cliente: `captureInYourOrder` es lo que llamas desde el botón.

## 4 · Grabación con subida

### 4.1 · El bucle entero

**Experimental.** El móvil graba y sube, y el procesador de §5 convierte esa grabación en HCIs. El manifiesto **no está
congelado** y puede cambiar: el bucle de abajo sólo lee de él `captureId` y `userProtocolId`. Pruébalo contra tu Engine
antes de capturar a personas de verdad.

**Cómo se enciende.** `mode: 'record'` en `createProtocolClient`, o `createRecordingClient` de `@neurologyca/capture/record` (más abajo, «Si tu página sólo graba»). Sin indicarlo es `'live'` y nada de §3 cambia. No existe `'auto'`: eres tú quien decide. Los cinco ajustes (`recording.videoBitsPerSecond`, `recording.prerollMs`, `recording.postrollMs`, `recording.reserve`, `recording.handheld`) y sus valores por defecto, provisionales, están en [`SDK-OPTIONS.es.md`](SDK-OPTIONS.es.md) §1.10.

**El tipo del handle.** Con `createProtocolClient` en modo grabación, `captureProtocol` devuelve en ejecución un `RecordingSessionHandle`, aunque su tipo declarado sea `ProtocolSessionHandle` (es el mismo método para los dos modos). Además de `plan`, `step`, `stop` y `abort`, tiene `result` —la promesa que se resuelve con `{ blob, manifest, release }` o se rechaza si la grabación se pierde— y `trackStimulus(order, element)`, que mete en el manifiesto la línea de tiempo del vídeo o audio que muestras en ese step. En TypeScript, convierte el handle con `as unknown as RecordingSessionHandle` (su `stop()` resuelve con el `RecordingResult`, el mismo objeto que `result`, y por eso no es un subtipo de `ProtocolSessionHandle`); el tipo se exporta del paquete. Sólo es válido cuando el cliente se creó con `mode: 'record'`: en vivo esos dos campos no existen. Con `createRecordingClient` (párrafo siguiente) no hace falta convertir nada: su `captureProtocol` ya está tipado como `RecordingSessionHandle`.

**Si tu página sólo graba y le importa el peso, importa de `@neurologyca/capture/record`.** Es una segunda entrada del mismo paquete cuyo grafo de módulos **no importa kodec**: un móvil barato no se descarga el código de la captura en vivo. (Los modelos no cambian: el modo grabación no descarga ninguno por ninguna entrada.) Da `createRecordingClient`, que es `createProtocolClient` con `mode: 'record'` sin la mitad en vivo: las mismas comprobaciones al construir, la misma sesión de grabación y el mismo manifiesto, `retrieveResults`, `analyze`, `getBaselineInfo` y `getProtocolState`, pero sin `mode`, sin `captureBaseline` y sin ninguna opción del vivo: pasarle `fps`, `transcribe` o un callback del vivo lanza `E_UNKNOWN_OPTION` al construir, en vez del aviso `recording.option-ignored`. De la misma entrada salen `validateManifest`, `urlTokenProvider`, `defineTenantConfig`, los tipos de la grabación y todas las clases de error que puede lanzar. Sus opciones están en [`SDK-OPTIONS.es.md`](SDK-OPTIONS.es.md) §1.11. Comparte con el cliente principal el hueco de una captura por par, en ESM y en CommonJS. Bajo `require`, en cambio, las clases de error están duplicadas por entrada: ni `instanceof` entre entradas con `require`: compara el `code`. El bundle CDN sigue llevando kodec: no hay `<script>` de sólo grabación.

**El bucle entero.** Sin `getToken`: la página habla con tu proxy (`createEngineProxy` de `@neurologyca/capture-server`, que pone el token del Engine) y sube a tu receptor (`createUploadReceiver`), los dos en tu backend.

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

El backend (proxy y receptor) está en [§2.1](#21--la-parte-común-el-token-y-el-proxy-del-engine) y [§2.4](#24--el-receptor-de-subidas).
En una página de verdad, este bucle va envuelto en lo que es tuyo (pantalla encendida, aviso antes de
cerrar, vertical, `POSITION_RESERVED`): §4.2 lo enseña entero, hasta el final de la subida.

**Qué pasa cuando algo falla a mitad.**

- **El micrófono se corta o se silencia**: la grabación **se entrega igual** y el tramo se declara en `audioGaps` (avisos `recording.audio-lost` y `recording.audio-muted`). Es una decisión de producto, la del estándar de la industria: perder una grabación entera por unos segundos de silencio es peor que entregarla con el hueco marcado; qué hacer con ese tramo lo decide el procesador.
- **La cámara se silencia** (otra aplicación la toma, el sistema la suspende): igual, se declara en `videoGaps` y sale `recording.video-muted`. Si la pista de vídeo **termina**, en cambio, la grabación **se pierde**.
- **Se pierde la grabación** (la pista de vídeo termina, el grabador falla, o el dispositivo no puede guardar un trozo): llega `E_RECORDING_LOST` por `onError` con `recoverable: false`. También cuando el motivo es que no cabe en el dispositivo: ahí, además, `result` se rechaza con `StorageFullError` (`E_STORAGE_FULL`). No se entrega nada. `onError` llega al empezar la limpieza; los trozos se borran después, y cuando `result` se rechaza ya están borrados. **Llama a `abort()`** después de un `E_RECORDING_LOST` y repite la grabación.
- **`step(n).start()` puede rechazar de forma asíncrona** en este modo, porque la pérdida de la grabación puede llegar mientras lo esperas. En vivo `start()` sólo rechaza al llamarlo.

**Grabar un vídeo o un stream, sin cámara.** Además de `{ type: 'webcam' }`, el modo grabación acepta
`{ type: 'stream', stream }` y `{ type: 'video', el }`, pensado para demos, pruebas y CI. Un `stream` se graba con su
audio tal cual y un **clon** de su pista de vídeo limitado a 30 fps (`recording.maxFps` lo cambia); **sus pistas son tuyas**: el SDK no
las para ni las toca, y si paras la de vídeo, es el fin de la fuente. Si el navegador no deja limitar el clon, se graba
tal cual y llega una vez el aviso `recording.fps-high`. Un `<video>` se graba dibujado en un canvas a 30 fps como mucho (`recording.maxFps`),
con la banda sonora del
propio fichero (§3.4, «Capturar desde un fichero de vídeo», punto 8): el SDK espera a sus metadatos, así que dale un
`src` antes de llamar, y **arráncalo tú** (en `onStarted`, como en vivo). Con estas dos fuentes no hay espera de
vertical, y **el fin del fichero o del stream no pierde la grabación**: llega una vez el aviso `source.ended`, el step
abierto **termina en ese instante** (un `run()` en marcha se despierta; con `start()`/`end()`, tu `end()` cierra el step
en el instante del fin aunque llegue más tarde, porque después ya no se graba ningún fotograma nuevo de la persona;
con un `<video>` se sigue grabando su último fotograma, quieto, durante el post-roll, para que el step
quede dentro del fichero), y **ningún step posterior se puede abrir** (`SessionInvalidError`): un fichero da para los steps que dure, y si quedan, `abort()`. Un
`<video>` que no carga sus metadatos en 15 s, o que da error al cargar, rechaza con `CaptureStartError`. Con un `stream`
cuyas pistas terminan **todas**, que el grabador del navegador siga grabando **no está comprobado**. `{ type: 'frames' }` se rechaza con `E_UNKNOWN_OPTION`.

**Cancelar una creación que espera.** Con `createProtocolClient` directamente no hay una vía pública para cancelar una creación de grabación que está esperando a que la persona gire el móvil o conceda el permiso: tendrías que esperar a que termine o falle.

**Antes de pedir permisos: `prepare()` como diagnóstico.** En grabación, `prepare()` (de `createRecordingClient` o de
`createProtocolClient({ mode: 'record' })`) no carga nada: ni kodec ni modelos, no pide la cámara (sólo mira que
`getUserMedia` exista) y no contacta nunca con el Engine; sólo envía su informe si `startup.report` lo pide. Pasa las
comprobaciones de la grabación y dos más, cada una acotada por `gateMs` (lo que no contesta a tiempo queda `unknown`):
`indexeddb` (se puede abrir una base, que es donde vive la grabación; sin ella no se puede grabar) y `storage-quota` (el
espacio libre; avisa por debajo de 150 MB). Resuelve `ready`, `failed` (falló una comprobación sin la que no se puede
grabar: `capture: 'unsupported'`) o `aborted` (por su `signal`). Un `failed` trae la frase `prepare.record-unsupported`
(`messageKey` y `userMessage`): `device` y `capture` dicen por qué. Acepta `signal`, `throwOnFailure` y `timeouts.gateMs`, y se acepta aunque haya una
grabación del cliente en marcha; `release()` no hace nada. Con `createProtocolClient({ mode: 'record' })`,
`cacheStatus()` rechaza con `E_UNKNOWN_OPTION`: una grabación no carga modelos.

```ts runnable
import { createRecordingClient } from '@neurologyca/capture/record'

const client = createRecordingClient({ baseUrl: '/engine', taxonomy: { contextId: 'your_context_id' } })

// Before asking for the camera: can this device record? No models, no camera, no Engine.
const check = await client.prepare()
// A failed check carries `prepare.record-unsupported` to show; the device checks say which one (indexeddb, media-recorder-mp4…).
const blocking = check.outcome === 'failed' ? check.device.filter((d) => d.status === 'fail').map((d) => d.id) : []
const lowOnSpace = check.device.some((d) => d.id === 'storage-quota' && d.status === 'warn')
```

### 4.2 · Lo que hacía el elemento, y ahora es tuyo

**El momento del consentimiento no tiene helper**: nada en el SDK lo garantiza. Recoge el consentimiento antes de
llamar a `captureProtocol` y llama sólo desde un gesto de la persona (§3.1;
[`PRIVACY.es.md` §8](PRIVACY.es.md#8--consentimiento)). En grabación el micrófono se pide siempre. Las otras cinco cosas
son de plataforma, y están en `@neurologyca/capture/helpers` (también en `@neurologyca/capture` y en
`window.NeuroCapture`), sin DOM, sin estilos y sin textos. Qué se enseña a la persona sigue siendo tuyo.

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

- **`keepScreenOn()`** pide `navigator.wakeLock` y lo vuelve a pedir cuando la pestaña vuelve a estar visible: un
  móvil que apaga la pantalla puede silenciar la cámara. `supported` dice que
  la API **existe**, no que el bloqueo esté tomado: una petición que el navegador niega (una Permissions-Policy, el
  ahorro de batería, una pestaña oculta) se traga, porque mantener la pantalla encendida es lo mejor posible y nunca
  para una captura. ⚠️ **Un bloqueo que el navegador suelta con la pestaña todavía visible no se vuelve a pedir hasta
  el siguiente `visibilitychange`**: el helper solo escucha ese evento. Sin la API, no hace
  nada y lo dice (`supported: false`).
- **`guardUnload(isUnsafe)`** pone un `beforeunload` que solo avisa mientras `isUnsafe()` da `true`. El texto lo pone
  el navegador, y en móvil puede no salir ninguno (en Chrome para Android, al cerrar la pestaña no
  sale ninguno; ahí protege la copia local que encuentra `listPendingRecordings`). Instálalo solo durante el tramo inseguro y llama a la función que
  devuelve en cuanto acabe: un `beforeunload` instalado saca la página de la caché atrás/adelante de Firefox aunque
  `isUnsafe()` diga `false` (según las reglas documentadas de Firefox).
- **`classifyMediaError(e, env?)`** traduce a códigos los nombres que dan los navegadores, sacados de su documentación
  pública: `'denied'`, `'no-device'`, `'in-use'`, `'constraints'`, más
  `'insecure-context'` (sin contexto seguro o sin `navigator.mediaDevices`; los campos que no pasas en `env` se leen de
  la página, uno a uno), `'no-frames'` (`E_CAPTURE`) y `'camera-lost'` (`E_CAPTURE_LOST`: se perdió la cámara con la captura en marcha), `'recorder-unsupported'` (`E_RECORDER_UNSUPPORTED`: un
  navegador que solo grabaría WebM). Cualquier otro error (un 409, la red) da `null`. Con transcripción, cámara y
  micrófono son un solo permiso.
- **`waitForPortraitOrientation({ handheld?, signal? })`** aplica la misma regla que el modo grabación (vertical en
  móvil y tableta, apaisado en escritorio, §4.5) y resuelve `{ handheld, waited }`. Es una promesa, nunca un aviso:
  qué enseñar mientras espera es tuyo. Sin `window` (un render en servidor) no espera.
- **`startOrAsk(start, ask)`** llama a `start(false)`; si rechaza con `POSITION_RESERVED`, llama a `ask(holder)` con
  el `conflict.holder` del 409, y solo si la respuesta es `true` repite con `start(true)`. Si es `false`, resuelve
  `null`. El SDK nunca descarta por su cuenta (§7.3). `discardPending` en grabación necesita `recording.reserve` (sin
  reserva no hay nada que descartar). Si el `holder` ya está recibiendo fotogramas
  (`holder.receivingPackets: true`), no pregunta: el Engine rechazaría el descarte, así que vuelve a lanzar el
  `POSITION_RESERVED`. Espera y prueba más tarde.
- **`navigator.storage.persist()`** no tiene helper: es una línea, y en Firefox abre un permiso, que es interfaz. En
  Android el almacenamiento «best-effort» se desaloja con presión de disco, y reanudar tras cerrar depende de él.

### 4.3 · `uploadRecording`: códigos y qué hacer con cada uno

`uploadRecording(rec, { url })` sube por trozos de exactamente el `partBytes` del receptor, reanuda donde se quedó,
reintenta ante la red, un 5xx, un 408 o un 429 (`retries`, 6 por defecto, respetando `Retry-After`), y **solo borra la
copia local** tras el 200 de `complete` (guardada **y** notificada) o un 410 (ya procesada y borrada). Con Web Locks,
dos subidas de la misma grabación en un navegador van una detrás de otra. Si no puede, rechaza con
`UploadRecordingError` (`code`, `status`, `retryable`, `retryAfterMs`):

| Código | Cuándo | `retryable` | Qué hace el integrador |
|---|---|---|---|
| `E_UPLOAD_NETWORK` | Reintentos agotados ante red (o un intento pasado su plazo), 5xx (salvo `E_NOTIFY_FAILED`; incluye 503 `E_BUSY`, con su `Retry-After`), 408, 429 (salvo `E_TOO_MANY_OPEN`) o un 409 `E_UPLOAD_CONFLICT` de una parte | sí | Volver a llamar más tarde; la copia sigue |
| `E_UPLOAD_NOT_NOTIFIED` | Reintentos agotados ante 503 `E_NOTIFY_FAILED`: el receptor guardó, pero su `onComplete` falló | sí | Volver a llamar más tarde; la copia sigue. El backend también puede `receiver.notify()` |
| `E_UPLOAD_AUTH` | 401: sin sesión | sí, tras volver a iniciar sesión | Reautenticar y volver a llamar |
| `E_UPLOAD_REJECTED` | 403 (`checkManifest`, `Sec-Fetch-Site`), 400, 413 (salvo `E_TOO_LARGE`), 415, 429 `E_TOO_MANY_OPEN` | no | No es de este usuario o está mal formada. Con `E_TOO_MANY_OPEN`: `abandonUpload` de las suyas sin copia local |
| `E_UPLOAD_CONFLICT` | 409 que no es una resincronización (`E_CAPTURE_ID_CONFLICT`, `E_MANIFEST_MISMATCH`, `E_SIZE_MISMATCH`) | no | Defecto: avisar; no se reintenta |
| `E_UPLOAD_TOO_LARGE` | `size > maxBytes` (antes de enviar nada) | no | Grabar más corto o con menos bitrate |
| `E_UPLOAD_LOCAL_UNREADABLE` | La copia local no se puede leer (`NotReadableError`: desalojada, o borrada por otra pestaña) | no | La grabación se perdió en el móvil; `abandonUpload` |
| `E_UPLOAD_PROTOCOL` | El receptor contesta algo imposible (`bytes` fuera de `0..size`, resincronizaciones sin avance, reinicios agotados, más de `2 × ⌈size / partBytes⌉ + 8` peticiones de parte en una pasada) | no | Defecto del receptor |
| `E_UPLOAD_ABORTED` | `signal` | sí | — |

- **Plazo por intento**: rutas 1, 2 y 6, 60 s; `complete`, 120 s;
  una parte, 60 s más `partBytes` a 16 KiB/s (~188 s con 2 MiB). Un intento vencido cuenta como fallo de red, nunca
  como `E_UPLOAD_ABORTED`.
- **`E_UPLOAD_NETWORK` con `status` 503 en `complete` puede querer decir «guardada, todavía notificando»** (§2.8): el
  código final depende solo de la última respuesta, y un `onComplete` colgado alterna `E_NOTIFY_FAILED` y
  `E_BUSY`. Los dos son reintentables y la copia se conserva: vuelve a llamar más tarde.
- **Un 504 en `complete` se reintenta como un 503** (§2.8): un `complete` puede durar más que el plazo de inactividad de
  tu pasarela.
- **Una grabación de 0 bytes** es un `TypeError` antes de la primera petición, no un `UploadRecordingError`.
- **`upload.not-persistent`** (§7.4) avisa al empezar si la grabación vive solo en memoria
  (`RecordingResult.storage: 'memory'`): si la pestaña se cierra antes de terminar, se pierde. **`upload.release-failed`**
  dice que se subió entera pero su copia local no se pudo borrar (`released: false` en la resolución).

### 4.4 · Pendientes, dispositivos compartidos y qué se libera cuándo

Lo que se libera, quién y cuándo (la copia local, la reserva del Engine, los ficheros del receptor y las subidas a
medias) es la tabla de [§2.4](#24--el-receptor-de-subidas). Lo que toca al navegador:

- **`listPendingRecordings()`** devuelve, como `RecordingResult` (con su `release()`), las grabaciones completas que
  una visita anterior no subió. Antes de devolver barre lo que pasa de 72 h (desde el primer trozo) y,
  **ese barrido no borra las grabaciones cuya subida está en marcha** en esta pestaña o en otra (las que
  tienen tomado o en espera el candado `neuro-upload:<captureId>`, leído al **empezar** el barrido). La lista
  las sigue devolviendo: subir una que ya sube en otra pestaña espera su turno detrás de ese candado. Una subida que empieza
  entre esa lectura y el borrado, o en un navegador sin Web Locks, todavía puede perder sus trozos justo en el borde de
  las 72 h; falla seguro (`E_UPLOAD_LOCAL_UNREADABLE`), y nunca se manda nada corrupto.
- **Un dispositivo compartido guarda las de todos.** Filtra por `manifest.userProtocolId` del usuario actual antes de
  subir (el bucle de §4.1 lo hace). El receptor, de todas formas, rechaza una captura ajena en la ruta de inicio,
  antes del primer byte (`checkManifest`, §2.4).
- **`recording.pending-unreadable`**: una pendiente que ahora no se puede leer se **salta, nunca se borra**.
  Puede ser pasajero (otra pestaña la está escribiendo o la borró); caduca a las 72 h.
- **`abandonUpload(captureId, { url })`** libera en el receptor una subida tuya sin confirmar, y con ella su cuota
  (`maxOpenPerSubject`). **No toca la copia local**: para descartarla, `release()` de esa grabación.
- **`E_CAPTURE_ID_IN_USE`**: un `captureId` que ya tiene una grabación (o trozos de una) en este navegador se
  niega **antes de pedir la cámara**, sin tocar lo guardado (§7.2).
- **`release()` borra por `captureId`.** Tras un `abandonUpload` por una copia ilegible, un `release()` podría borrar
  una grabación nueva que reutilizara ese id en otra pestaña: por eso, si no pasas un `captureId` propio, el SDK acuña
  uno nuevo por grabación. Si pasas el tuyo, que sea nuevo en cada grabación.

**La subida.** El blob pesa decenas de megabytes y desde un móvil sube despacio: una subida móvil típica ronda 1,75 Mbps, y una red inestable puede cortar a mitad la subida de un fichero de 23 MB. La hace `uploadRecording`, por trozos y reanudable, contra el receptor de `@neurologyca/capture-server` (el bucle de §4.1; los códigos, §4.3). Si subes por tu cuenta, hazla **reanudable** (por trozos, con reintento), no una sola petición, y **cuando hayas subido, llama a `release()`**: hasta entonces el SDK conserva los trozos en IndexedDB para que un fallo de red no pierda la grabación, y las que quedan sin liberar se barren pasadas 72 horas, en cuanto en ese dispositivo se crea un cliente en modo grabación, empieza una grabación, se llama a `release()` o a `listPendingRecordings()`.

**Cuándo puede cerrarse la página.** Un usuario que lee «puedes cerrar» cierra, y si la pestaña se cierra con la
subida a medias, la grabación se pierde. No invites a cerrar
hasta que la subida haya terminado y hayas llamado a `release()`. El SDK no pone ningún aviso
`beforeunload` por su cuenta: `guardUnload` (§4.2) lo
instala cuando tú lo llamas, y en móvil el navegador puede no mostrarlo.

**La reserva en el Engine** (`recording.reserve`), apagada por defecto. Necesita un Engine que admita la reserva. Es una opción del cliente (`createProtocolClient({ mode: 'record', recording: { reserve: true } })` o `createRecordingClient`). Con ella, antes de grabar el SDK reserva la posición (`/context` con `captureId`, `deferred: true` y `capturedAt`, la hora de empezar en el reloj **del servidor**: la del móvil corregida con `serverClockSkewMs`, en ms enteros). Sin esa corrección, un móvil más de 5 minutos adelantado recibiría un 400 y uno atrasado podría recibir `CAPTURE_OUT_OF_ORDER` sobre su propia reserva. Si el servidor no mandó cabecera `Date`, se usa el reloj del móvil y sale el aviso `recording.clock-skew-unknown`. Al terminar de grabar, **antes** de `onRecording`, el SDK avisa del fin (`/context` con `captureId` y `recordingEndedAt`), y la reserva pasa a durar 72 horas desde ese fin; sin ese aviso dura lo que la mecánica más 5 minutos (30 si algún step no declara duración). Si el aviso falla o tarda más de 10 s, **la grabación se entrega igual**, con el aviso `recording.end-notice-failed`; si el Engine contesta que la grabación fue descartada, con `recording.capture-discarded`. Si se llama a `abort()` mientras el aviso de fin está en vuelo, `abort()` vuelve enseguida, pero el SDK **espera a que el aviso termine (como mucho tu `requestTimeoutMs`, 15 s por defecto, más 1 s) antes de liberar la reserva**: un aviso que llegara al Engine después de la liberación crearía una reserva nueva de 72 horas para una grabación ya borrada. Ese plazo se cuenta desde el `abort()`, no desde que empezó el aviso: un aviso que aún esperaba su token ya no sale nunca, y uno que ya salió empezó antes su propio plazo. Y antes de liberar, el SDK comprueba con `GET .../sessions` que lo abierto en la posición es **esta** grabación: el Engine libera por posición, no por `captureId`, y si la reserva caducó durante la grabación (hasta el aviso de fin dura lo que los steps más 5 minutos) otra captura de la misma persona puede ocupar ya la posición. Si no es suya, no libera y avisa `recording.release-skipped`; si no puede comprobarlo, no libera y avisa `recording.release-failed`. Mientras dura, la reserva protege la posición: una captura en vivo de esa posición recibe `POSITION_RESERVED` (§7.3).

### 4.5 · El manifiesto, la orientación y el bitrate

**Qué entrega.** Una sola vez, al terminar el último step, `onRecording` te da `{ blob, manifest, release }`: el vídeo con su audio, un manifiesto que dice en qué milisegundo de la grabación empieza y acaba cada step y con qué estímulo, y la función para liberar la copia local. El manifiesto declara además lo que le pasó a la grabación por el camino: los periodos en que la página estuvo oculta (`hidden`), los giros del móvil (`orientationChanges`), los tramos sin micrófono (`audioGaps`) y sin imagen de cámara (`videoGaps`), y la línea de tiempo del estímulo de cada step (`stimulus`). `validateManifest(manifest, { durationMs })` devuelve la lista de problemas de un manifiesto, vacía si es válido. Con `durationMs` (la duración del fichero ya decodificado) sólo rechaza **fronteras de step** que caigan más allá: lo declarado (`hidden`, `audioGaps`, `videoGaps`, `orientationChanges`, `stimulus`) puede llegar hasta `stopMediaMs`, el instante en que se paró el grabador, aunque el fichero acabe antes, y quien procesa lo recorta a lo que decodificó. Un iPhone puede entregar un fichero que acaba ~1,1 s antes del `stop`. Por eso, tras el último step, la grabación sigue **2 s más** (`recording.postrollMs`, provisional) antes de parar el grabador: esa cola la pierde el post-roll, no un step. Cuesta 2 s por grabación. En este modo **no se descarga ningún modelo, no se transcribe y no se manda ningún frame al Engine** durante la captura. Mientras la grabación espera a ser procesada, la posición queda libre, salvo con `recording.reserve`: entonces la ocupa una reserva, que `GET .../sessions` lista como un intento en `sending` (no existe ningún estado `awaiting_recording`). La guarda de sesión del modo grabación no distingue una reserva de una captura a medias. Sin `recording.reserve` rechaza con `E_SESSION_DIRTY` cualquier intento abierto, incluida la reserva de una grabación anterior o de esta misma captura, porque una grabación nunca cierra otro intento; con `recording.reserve`, un `sending` lo contesta el Engine (§4.4, «La reserva en el Engine») y un `processing` se rechaza igual. En vivo, una reserva vigente se contesta con `POSITION_RESERVED` (§7.3).

**Solo se graba MP4 con vídeo H.264**, porque el procesador no acepta otra cosa. El SDK pide `video/mp4;codecs=avc1,mp4a.40.2` (H.264 + AAC) y, si el navegador no lo admite, `video/mp4;codecs=avc1` (H.264, con el audio que elija el navegador); nunca un MP4 sin códec declarado. Los navegadores habituales eligen el primero. Un navegador que no admite ninguno de los dos rechaza la creación con `E_RECORDER_UNSUPPORTED` **antes de pedir nada**: antes de llamar al Engine, sin girar el móvil, sin cámara y sin reserva. Chrome y Edge de escritorio, Chrome de Android y Safari de iOS graban MP4; Firefox de escritorio solo WebM, así que se niega. Ofrécele el modo vivo u otro navegador; no hay reintento posible. `classifyMediaError` lo traduce a `'recorder-unsupported'` (§4.2).

**Vertical en móvil y tableta; apaisado en escritorio.** En un móvil o una tableta se graba en vertical. Si no lo está al empezar, la creación espera y sale el aviso `recording.rotate-to-portrait`: pedir a la persona que lo gire es cosa de tu interfaz, y `waitForPortraitOrientation()` (§4.2) te deja esperarlo antes de crear la sesión, con la misma regla. Si la persona lo gira durante la grabación, no se corta: se declara en `orientationChanges` y sale `recording.orientation-changed`. En un **escritorio o portátil** se graba apaisado: no hay aviso ni espera, la cámara se abre en el acto, y redimensionar la ventana no se declara. El manifiesto lo dice en `client.handheld` (`true` móvil o tableta, `false` escritorio, `null` si no se sabe). Qué cuenta como móvil o tableta se deduce del navegador (`navigator.userAgentData.mobile`, el `userAgent` y, para el iPad, los puntos táctiles): es una deducción, no una comprobación en el dispositivo. Un móvil **Android** en modo «sitio de escritorio» se toma por escritorio (manda un UA de escritorio y `mobile: false`); en iPhone o iPad, «Solicitar sitio web de escritorio» manda un UA de Mac con `maxTouchPoints` 5, y se cuenta correctamente como móvil o tableta. Un portátil Windows táctil cuenta como escritorio, y también ChromeOS (UA `CrOS`, Chromebooks táctiles incluidos). En un escritorio sólo se declara un giro **real de la pantalla** (`screen.orientation`, p. ej. un convertible); nunca un cambio de tamaño de ventana.

**Si el dispositivo se detecta mal**, hay dos salidas. `recording.handheld` (`true` exige vertical; `false` graba apaisado sin espera): un Android TV, un Quest o un kiosco que se toman por móvil se arreglan con `handheld: false`. O abortar la captura. La opción manda sobre la deducción y es el valor que queda en `manifest.client.handheld`; ausente, decide la deducción. Las opciones de `recording` se validan al crear el cliente: un valor inválido (por ejemplo `handheld: null`, un número negativo o una clave mal escrita) lanza `E_UNKNOWN_OPTION` en ese momento, no al final de la grabación.

#### Bitrate: cuándo tocarlo

**El valor por defecto es 4 Mbps y, salvo que tengas una razón medida, déjalo así.** Con el codificador de un móvil Android de gama alta a 6, 4 y 3 Mbps en una sola toma, a 4 Mbps los landmarks se desviaron 0,30 px de media y 0,67 px en el p95 respecto a los de 6 Mbps, frente a un suelo de ruido de 0,89 y 1,35 px, y los blendshapes quedaron en el suelo en media y p95. Es un valor intermedio y **sigue siendo ajustable** (más abajo). Lo que se cambia al tocarlo es un intercambio: un bitrate más bajo da un fichero más pequeño y una subida más corta, pero comprime más la imagen, y esa imagen es lo que kodec mide después, en el procesador. Un bitrate más alto hace lo contrario: más peso, más tiempo de subida y una imagen más fiel.

**Cuánto pesa y cuánto tarda en subir.** Los tamaños salen de bitrate × duración ÷ 8, sumando 128 kbps de audio (lo que pide el SDK) al bitrate de vídeo; el tiempo, de dividir el tamaño por la velocidad de subida. Esa velocidad, **1,75 Mbps**, es la de un móvil subiendo por una sola conexión: la tuya puede ser mejor o peor. Los tamaños y tiempos son cálculo, no una grabación hecha a cada bitrate, y suponen que el móvil cumple el bitrate pedido.

| Bitrate de vídeo | Sesión de 3 min | Subida a 1,75 Mbps | Sesión de 10 min | Subida a 1,75 Mbps |
|---|---|---|---|---|
| 6 Mbps | unos 138 MB | unos 10,5 min | unos 460 MB | unos 35 min |
| **4 Mbps (por defecto)** | unos 93 MB | unos 7,1 min | unos 310 MB | unos 24 min |
| 3 Mbps | unos 70 MB | unos 5,4 min | unos 235 MB | unos 18 min |

**La calidad, en cifras.** Se recodificó con libx264 una grabación de 30 s a distintos bitrates y se comparó cada versión con el original, midiendo cuánto se desplazan los landmarks. Como vara de medir se usó el suelo de ruido: lo que ya se mueven los landmarks sólo por procesar el mismo vídeo en CPU o en GPU, 0,89 px de media y 1,35 px en el percentil 95. Resultado:

| Bitrate | Desviación media de los landmarks | Percentil 95 | Frente al suelo de ruido |
|---|---|---|---|
| 6 Mbps | 0,39 px | 1,16 px | por debajo en media y en p95 |
| 4 Mbps | 0,51 px | 1,43 px | por debajo en media; el p95 lo supera un 6 % |
| 3 Mbps | 0,62 px | 1,78 px | por debajo en media; el p95 lo supera |

Los blendshapes son **más sensibles** que la posición de los landmarks: ya a 6 Mbps su desviación (media 0,0048, p95 0,0226) supera el suelo de ruido (0,0034 y 0,0165), y crece al bajar el bitrate. Los blendshapes entran directamente en los HCIs, pero el efecto sobre los HCIs **no está cuantificado**.

**Tres salvedades, que importan tanto como los números.**

- La recodificación se hizo con libx264, que comprime mejor que el codificador por hardware de un móvil al mismo bitrate. Los números son **optimistas** respecto a lo que daría el móvil.
- El original ya era una grabación del móvil a unos 6 Mbps, así que se mide la degradación **respecto a esa grabación**, no respecto a la escena real.
- Es un móvil, una cara y buena luz. Con poca luz o mucho movimiento, comprimir probablemente cuesta más calidad.

**Qué hacer.**

- **Déjalo en 4 Mbps** (el valor por defecto) salvo razón medida. El tiempo de subida del valor por defecto (unos 7 min por cada 3 min grabados a 1,75 Mbps) es un **cálculo**, no una medición.
- **Súbelo a 6 Mbps** (`6_000_000`) si tu público graba con luz difícil o si necesitas la máxima fidelidad: pesa un 50 % más y tarda otro 50 % en subir. Con poca luz, comprimir probablemente cuesta más calidad.
- **No bajes de 4 Mbps sin medir.** 3 Mbps es una decisión de margen, no una degradación medida: a 3 Mbps el percentil 95 de los landmarks ya supera el suelo de ruido, y las cifras salen de **una sola toma**, con buena luz y en un solo móvil. Por eso 4 Mbps es el mínimo que recomendamos y cualquier valor menor es un experimento.
- Bajar el bitrate sirve para públicos con **poca velocidad de subida**. Pero antes de bajarlo, piensa en la subida: una subida **reanudable** (por trozos, con reintento) pesa más que el bitrate. Un fichero de 23 MB subido de una pieza puede cortarse en una red inestable, y por trozos de 2 MB llega. Un bitrate bajo con una subida frágil sigue perdiendo grabaciones.
- **El móvil no siempre cumple lo que le pides.** Pidiendo 6 Mbps, el bitrate del contenedor (audio incluido) fue de 6,08 Mbps en un móvil Android de gama alta y 5,80 Mbps en un móvil iOS. El Android también cumplió 4 y 3 Mbps: 4,07 y 3,09 Mbps de contenedor. El manifiesto guarda lo **pedido** (`recorder.requestedVideoBitsPerSecond`); el bitrate real se lee del fichero (ffprobe lo da).

**Cómo se fija.** Con `createProtocolClient` o `createRecordingClient`, la opción `recording.videoBitsPerSecond`, en bits por segundo (`4_000_000` son 4 Mbps; el valor por defecto es `4_000_000`). Sólo cuenta con `mode: 'record'`. Ausente, vale el valor por defecto. El cliente exige un entero de 1 a 50 000 000 (el tope rechaza erratas: ningún móvil codifica a eso) y lanza `E_UNKNOWN_OPTION` al construirse.

## 5 · Procesado en servidor

### 5.1 · Mandar al procesador

El procesador es un servicio aparte, en dos variantes:

- **Con el servicio de Neurologyca** (por defecto, donde tu DevLab lo ofrece): no despliegas nada. Los datos vienen de
  la consola de DevLab: `PROCESSOR_URL` (la dirección estable del servicio) y su IP de salida, en el kit;
  `PROCESSOR_API_KEY` y `PROCESSOR_SECRET`, que el equipo de administración de tu organización revela en `/account`, y
  que «Incluir mi key y las credenciales del procesador», en el zip del starter de grabación, mete desde cualquier equipo activo (la pareja vigente).
  Generar y activar una pareja nueva es solo del equipo de administración. Tu backend expone las tres rutas HTTPS
  públicas de §2.5. Hasta que se firme el acuerdo de tratamiento de datos (DPA), úsalo solo en pruebas con personas que hayan consentido.
- **Alojado por ti** (más adelante; hoy el procesado en servidor es el servicio de Neurologyca): podrás recibir el
  procesador (una imagen de contenedor) y su guía de alojamiento para ejecutarlo en tus servidores. Tu backend expone
  las tres rutas en un listener interno (§2.5).

**Las reglas de la cuenta con el servicio.** Neurologyca no revela nunca la credencial de una cuenta: sale de la
consola de DevLab, como arriba. La pareja es **una por organización**, compartida por todos sus equipos. Si se filtra,
Neurologyca desactiva el acceso de la cuenta al procesador (`E_CLIENT_DISABLED`, §5.3; los trabajos en curso
terminan), el equipo de administración rota la clave o el secreto en dos pasos —la consola muestra los valores nuevos
como pendientes, los pasas al backend de **cada** equipo que use el servicio y solo entonces los activas— y el acceso se
reactiva. Así ningún webhook se firma con un secreto que alguno de esos backends aún no tiene.

⚠️ **Entre desplegar y activar hay una ventana.** El servicio sigue firmando con el secreto anterior (y aceptando la
clave anterior), y un backend que ya solo tiene los valores nuevos falla: el webhook recibe 401 y se pierde (§5.2),
`tokenUrl` responde 401 y el trabajo falla `E_TOKEN_FAILED`, y, si rotaste la clave, `submit` recibe 401
`E_UNAUTHORIZED`. `createWebhookHandler` y `createProcessorTokenHandler` toman un solo `secret`; para aceptar los dos
durante la ventana, monta una segunda instancia de cada uno con el secreto anterior y su propio almacén de nonces, y
encadénalas antes de `toNodeListener`:
`async (req) => { const copy = req.clone(); const r = await next(req); return r.status === 401 ? previous(copy) : r }`,
con `next` la instancia del secreto nuevo y `previous` la del anterior. Sigue llamando a `submit` con la clave anterior hasta activar. Si no, despliega
y activa seguidos, sin trabajos en curso. Los webhooks que caigan en medio se
recuperan con `getJob` (`webhook.status: 'failed'`).
El zip del starter de grabación trae además un `UPLOAD_URL_SECRET` aleatorio, distinto de `PROCESSOR_SECRET`.

El modo 3 de punta a punta es el bloque de [§2.5](#25--las-rutas-del-procesador-el-vídeo-tokenurl-y-el-webhook) más lo
que sigue:

- **`onComplete` llama a `submit(captureId)`, y tiene que ser idempotente por `captureId`.** Lo es sin hacer nada:
  `POST /jobs` es idempotente por `captureId` dentro de tu cuenta (un `captureId` ya conocido responde 200 con su
  `{ jobId, status }`, y `submit` lo devuelve con `existing: true`). `submit` firma la URL del vídeo contra `base`, el
  origen de §2.5 (`receiver.signedUrl(captureId, { baseUrl: … })`), adjunta el manifiesto guardado
  (`receiver.manifest(captureId)`), pasa `tokenUrl` y `webhookUrl` sobre el mismo origen, y guarda con el `jobId` el par
  del manifiesto (lo necesita `tokenUrl` cuando la subida ya no está).
- **Cada `submit` lleva los parámetros de ESA captura.** `taxonomy` (`ProcessorJobTaxonomy`: `contextId` obligatorio,
  `hciId` y `subcontextId` opcionales; el mismo `taxonomy.contextId` de la configuración de la página), `language` (el
  idioma de la sesión, p. ej. `'es'`), `transcribeSteps` (los tipos de step que se transcriben; `[]`, ninguno; ausente, ninguno con el servicio y, con un procesador alojado por ti cuyo cliente lo fija, los de su configuración)
  y, opcional, `interimWebhook` (el aviso intermedio `interpreting`; ausente, el valor por defecto del cliente: encendido
  con el servicio). Con el servicio, `taxonomy.contextId` y `language` son obligatorios: sin ellos, 400
  `E_BAD_REQUEST`. Un procesador alojado por ti cuyo cliente fija esos parámetros en su configuración acepta los mismos
  valores o ninguno: uno distinto es 400 `E_JOB_PARAMS_CONFLICT`. `createProcessorClient` los valida antes de enviarlos
  (un valor mal formado es un `TypeError` en la llamada) y solo manda los que pasas.
- **Lo que se quedó sin enviar lo reintentas tú.** Un `onComplete` que falla deja la captura confirmada y sin notificar:
  el móvil recibe 503 `E_NOTIFY_FAILED` y reintenta, pero si se rinde, `receiver.pendingNotifications()` lista lo
  confirmado y sin notificar y `receiver.notify(captureId)` vuelve a correr `onComplete`. Llámalos desde tu
  planificador (§2.4).
- **Una negativa del procesador es `ProcessorError`**, con su `code` (el `error.code` del procesador), su `status`, su
  `retryAfterMs` y, si los trae, sus `problems`. El 429 `E_QUEUE_FULL` (más de 50 trabajos sin terminar por cliente: el
  límite efectivo es 51) se reintenta más tarde, con espera creciente (el servicio no manda `Retry-After`, así que
  `retryAfterMs` llega vacío); `receiver.pendingNotifications()` + `notify()` desde tu planificador lo cubren. `E_PROCESSOR_HTTP` es una respuesta de error sin `code`, y
  `E_PROCESSOR_PROTOCOL` un 2xx que el cliente no entiende. Cada llamada tiene un tope total de 30 s
  (`PROCESSOR_TIMEOUT_MS`); pasado, rechaza con el error del aborto, sin estado.
- **El estado de un trabajo** se lee con `processor.getJob(jobId)` (`status`, `outcome`, `errorCode`, `retryable`,
  `attempt`, `waits`, `report`, `interpretation`, el estado de entrega del webhook y el del aviso intermedio,
  `interimWebhook`); el webhook (§5.2) es el aviso, y `getJob`, la forma
  de mirar uno que no llegó.
- **La interpretación de una grabación procesada: el trabajo espera por ella.** La pide el último `Final` y el Engine
  la hace por su cuenta: llama al servicio de interpretación, la guarda y emite su evento de fin. Tarda más que la
  propia repetición, así que el procesador la espera escuchando el stream del Engine:
  - **`interpreting`.** Al acabar la repetición con éxito, si se pidió interpretación, el trabajo pasa a
    `interpreting` (hasta 300 s por defecto, `PROCESSOR_INTERPRETATION_TIMEOUT_MS`). `getJob` lo devuelve así, nunca
    como un `succeeded` a medias: **cuenta como en curso**. No acaba nunca en `failed`.
  - **`succeeded` lleva `interpretation`**, en el webhook y en `getJob`, con el estado en que acabó el análisis:
    `'ready'` (llegó el evento de fin con el análisis `complete`), `'degraded'` o `'failed'` (llegó, pero el
    análisis salió `degraded` o `failed`: los indicadores están bien, y el trabajo acaba `succeeded` igual),
    `'timeout'` (venció el plazo sin evento; **no es un fallo**), `'unknown'` (se pidió y no se sabe cómo acabó: el
    evento llegó sin un estado legible, el procesador se reinició durante la espera, **o** la sesión ya estaba procesada
    por un trabajo anterior —`outcome: 'already-processed'`, un reenvío o un reintento— y el procesador no oyó cómo
    acabó; en ese caso puede estar ya en la caché) o `'not-requested'` (`triggerAnalysis: false`, `interpreted: false`,
    o el Engine dijo que se la saltaba). El texto nunca viaja en el webhook.

    **Las tres causas de `'unknown'` se distinguen así**, en el `outcome` del trabajo y el bloque
    `processor.interpretation` (`e.processor` en el webhook, `job.processor` en `getJob`; no está dentro de `report`,
    que es `null` cuando el trabajo no se procesó): `outcome: 'already-processed'` es la sesión ya procesada; si no, `reconnects: null` es el reinicio
    durante la espera (al arrancar, el procesador no sabe cuánto esperó ni cuántas veces reconectó, así que no lo
    inventa), y `reconnects` con un número es que la escucha **oyó** el evento, pero sin un `metadata.status` legible.
    En ese último caso el análisis **sí está guardado** y el Engine trata su estado como desconocido (`null`: ni
    `degraded` ni `failed`), así que `/analyze` lo sirve de la caché, como un `'ready'`.

    De dónde sale el estado: el Engine publica su evento de fin con **cualquier** respuesta correcta del servicio de
    interpretación, salga como salga el análisis, y el evento trae ese cuerpo intacto; el procesador lee de él **solo**
    `metadata.status`, y lo compara exacto, como el Engine.
  - **Leer los resultados desde tu backend.** El webhook no trae HCIs ni el texto. Con `succeeded`, lee los HCIs con
    `admin.getResults({ userProtocolId, protocolMechanicId })` (el par que guardaste con el `jobId`; `admin` es
    `createEngineAdmin`, §2.10) y, según `interpretation`, la interpretación con `admin.analyze(...)`.
  - **Cuándo pedirla con tu credencial (`admin.analyze()` desde el backend, `client.analyze()` desde la página).**
    - `'ready'`: ya. Sale de la caché (`from_cache: true`) y no se paga dos veces; suele contestar en menos de un
      segundo.
    - `'degraded'` o `'failed'`: **no hay ninguna llamada que lea el análisis guardado sin rehacerlo.** El Engine no
      sirve de la caché un análisis guardado como `degraded` o `failed`: cada llamada a `/analyze` **lo rehace**,
      aunque no mandes `re_analyze`. Una llamada cuesta unos 25 s y tokens de LLM, y devuelve el análisis nuevo o, si el
      nuevo sale peor, conserva y devuelve el guardado (`AnalyzeResult.keptPrevious`). Pídela una vez si la
      necesitas; **nunca en bucle**.
    - `'unknown'` con `reconnects` numérico y sin `already-processed` (el evento llegó sin estado legible): como
      `'ready'`, sale de la caché.
    - `'timeout'` o el resto de `'unknown'`: se puede pedir, pero **se paga**: si no está guardada, el Engine la genera
      en ese momento.
    - `'not-requested'`: no hay nada que pedir.

    Por qué importa esperar: pedida justo al terminar la repetición, puede salir `from_cache: false` (se genera otra y
    se paga dos veces); pedida cuando ya está guardada, `from_cache: true`.
  - **La regla del borrado: borra el vídeo en `interpreting` o en `succeeded`, lo que llegue antes**, y no cierres el
    trabajo hasta el `succeeded` (el `onEvent` de §2.5). El aviso `interpreting` es un webhook firmado **no terminal**
    que el procesador manda al entrar en `interpreting`, sin `report` y sin campos de fallo. El terminal no exige que
    haya llegado el intermedio, y el intermedio puede llegar **después** del terminal (una entrega reintentada): no
    vuelve a abrir nada.
  - **El `authorize` de `tokenUrl` en `interpreting`.** El trabajo sigue en curso y el procesador puede renovar su
    token mientras espera, pero la subida, manifiesto incluido, ya está borrada. Por eso el ejemplo de §2.5 compara el
    par con lo que guardaste **del trabajo** al hacer el `submit`, nunca con `receiver.manifest(captureId)`: esa
    comparación denegaría la renovación y la espera acabaría en un `timeout` falso, sin que veas por qué.
  - **El coste de `interimWebhook: false`.** El aviso intermedio se manda mientras `interimWebhook` está encendido: con
    el servicio, por defecto (se apaga por trabajo con `interimWebhook: false` en `submit`); alojado por ti, si el
    cliente lo tiene en `PROCESSOR_CONFIG` (apagado por defecto). Sin él (apagado, o con su entrega perdida), el
    vídeo vive en tu receptor hasta el `succeeded`: **hasta 300 s más**. ⚠️ **Antes de activarlo, comprueba tu
    `onEvent`**: uno que trata como fallo todo lo que no es `succeeded` lee mal `interpreting`, cierra el trabajo (la
    renovación del token se deniega y la espera acaba en un `timeout` falso) y no borra el vídeo.

El procesador **solo acepta MP4/H.264** (`E_MEDIA_UNSUPPORTED` para WebM), y el modo grabación no graba otra cosa
(§4.5).

### 5.2 · `tokenUrl` y el webhook

- **Sin `captureToken` (§2.5), el token que entrega `tokenUrl` es el token de developer del tenant**, no uno acotado a la captura: sirve
  para administrar. `authorize` decide **si** se emite, nunca **qué** puede hacer. Por eso el ejemplo de §2.5 exige que
  el `jobId` sea el que devolvió `submit` **y que siga en curso** (`jobs.inFlight`; `interpreting` cuenta como en curso),
  y que el par sea el que guardaste **de ese trabajo**, no el de `receiver.manifest(captureId)`, que tras el aviso
  `interpreting` ya no existe (§5.1). Cualquier
  respuesta distinta de `true` es 404 `E_NOT_FOUND`.
- **Vuelve a comprobar el par en `tokenUrl`**: el móvil casi nunca repite el inicio de la subida, así que un par
  revocado después del inicio no se vuelve a mirar en los trozos ni en `complete`. Que `authorize` use la misma regla
  que `checkManifest`.
- **Un 2xx detiene la entrega del webhook.** Se reintenta (10 s, 30 s, 2 min, 10 min, 30 min) ante red, un plazo
  vencido (el procesador espera **10 s** la respuesta), un 5xx, un 408 o un 429; **cualquier otro 4xx —también el 401 de
  una firma que no verifica— la da por perdida al primer intento**: mira `getJob` (`webhook.status: 'failed'`). Contesta
  rápido: si `onEvent` puede tardar (un `remove` que espera el candado), responde y termina el trabajo aparte, o cuenta
  con la repetición. Por eso tiene que ser **idempotente por `deliveryId`** (`X-Neuro-Delivery`). Esa cabecera, como `X-Neuro-Job`, va **fuera** de la
  firma: lo que vale es el cuerpo firmado (`jobId`, `captureId`, `status`, `interpretation`, `outcome`, `errorCode`,
  `retryable`).
- **Actúa solo sobre el trabajo que guardaste y sigue en curso**, como en `tokenUrl`: con el secreto del procesador
  filtrado, un webhook falso borraría cualquier captura confirmada.
- **En `interpreting` o en `succeeded`, lo que llegue antes, `receiver.remove(captureId)`** (§5.1): es la puerta del RGPD y deja una lápida para que un móvil que aún
  tenga su copia reciba 410 y la libere. `succeeded` con `outcome: 'already-processed'` también es un éxito (el intento
  ya estaba `completed` en el Engine).
- **Los dos almacenes de nonces, separados** y, con varios procesos, compartidos y atómicos (§2.5).

### 5.3 · Qué hacer con cada `errorCode`

El catálogo de errores del procesador, con lo que hace tu backend. «/retry» dice si el trabajo queda `retryable`;
«Reserva», si el procesador libera la reserva del móvil en el Engine (`releaseOwnReservation`, §5.4). Los códigos de
origen «api» llegan al llamar (`ProcessorError.code`); los demás, como `errorCode` del webhook y de `getJob`.

**Los tres de configuración**: `E_REDIRECT_REFUSED`, `E_DESTINATION_NOT_ALLOWED` de red y `E_VIDEO_TOO_LARGE`
son reintentables, pero **corrige la configuración o manda una `videoUrl` nueva, y luego `retry`; no es un reintento a
ciegas, no hay tope de intentos y la reserva del móvil no se libera** (la caduca el Engine: 72 h tras el aviso de
fin). Un `/retry` vacío con la configuración igual falla otra vez con el mismo código.

| Código | Origen | Cuándo | /retry | Reserva | Qué hace tu backend |
|---|---|---|---|---|---|
| `E_UNAUTHORIZED` | api (401) | Sin credencial o credencial errónea | — | — | Revisar `PROCESSOR_API_KEY` |
| `E_BAD_REQUEST` | api (400; 413 si el cuerpo pasa de 4 MiB) | Cuerpo mal formado; o, con el servicio de Neurologyca, un trabajo sin `taxonomy.contextId` o sin `language`; o un `retry` sin `videoUrl` de un trabajo que falló hace más de 7 días (su URL se borró) | — | — | Defecto tuyo: no reintentar; con el servicio, manda los dos en cada `submit`. El `retry` tardío, repítelo con `{ videoUrl }` nueva |
| `E_CLIENT_DISABLED` | api (403) | El acceso de tu cuenta al procesador está desactivado: lo rechazan `POST /jobs` y `/retry`, y `getJob` sigue respondiendo | — | — | Los trabajos en curso terminan. Tras una filtración, rota en dos pasos en el backend de cada equipo (§5.1) y espera a que se reactive; si no, habla con Neurologyca |
| `E_JOB_PARAMS_CONFLICT` | api (400) | Alojado por ti: el cliente fija `taxonomy`, `language`, `transcribeSteps` o `interimWebhook` en su configuración y el trabajo trae otro valor | — | — | Manda los de la configuración del cliente, o ninguno |
| `E_NOT_FOUND` | api (404) | Ruta o trabajo inexistente, o de otro cliente | — | — | Revisar el `jobId` guardado |
| `E_MANIFEST_INVALID` | api (400) / media / SDK | La forma falla, no valida contra la duración o el contenedor, o los steps no son los del plan | no | sí (salvo api) | La grabación no es procesable tal cual: no reintentar. En `submit`, márcala (`markNotified`) para parar los reintentos del móvil (§2.8) |
| `E_DESTINATION_NOT_ALLOWED` | api (400) / net | Esquema, origen o IP fuera de las reglas del procesador | api: —; net: sí | no | Corrige la configuración (con el servicio, un origen HTTPS público en `PUBLIC_BASE_URL`, nunca `localhost`, o un `engineBaseUrl` que no es un Engine que el servicio admite: usa el `ENGINE_BASE` de tu cuenta; alojado por ti, la lista blanca e `INTERNAL_URL`) o manda una `videoUrl` nueva, y luego `retry`; no es un reintento a ciegas |
| `E_REDIRECT_REFUSED` | net | Un 3xx en la descarga o en `tokenUrl` | sí, con `videoUrl` nueva | no | Corrige la configuración o manda una `videoUrl` nueva, y luego `retry`; no es un reintento a ciegas |
| `E_QUEUE_FULL` | api (429) | Más de 50 trabajos sin terminar del cliente | — | — | Reintentar `submit` más tarde, con espera creciente: sin `Retry-After`, `retryAfterMs` llega vacío |
| `E_NOT_RETRYABLE` | api (409) | `/retry` sobre un trabajo que no está `failed` o no es reintentable | — | — | No reintentar |
| `E_PURGE_PENDING` | api (503, `Retry-After: 5`) | `/retry` mientras se borran los ficheros del trabajo | — | — | Reintentar `retry` tras 5 s |
| `E_STARTING` / `E_STOPPING` | api (503) | Arrancando o parando | — | — | Reintentar más tarde |
| `E_GPU_UNAVAILABLE` | api (503) / browser | Modo `gpu` sin GPU real | sí | no | Revisar el anfitrión; `retry` cuando acepte trabajos |
| `E_CHROME_SANDBOX` | api (503) / browser | Chrome murió al arrancar por el sandbox | sí | no | Revisar el anfitrión (`CHROME_SANDBOX`); `retry` |
| `E_STT_FAILED` | api (503) / stt | El worker de transcripción no arrancó o cayó | sí | no | `retry` |
| `E_DOWNLOAD_FAILED` | net | Red, 5xx, 408 o 429 tras 3 intentos | sí | no | `retry` más tarde |
| `E_DOWNLOAD_FAILED` | net | Otro 4xx de la URL del vídeo (ni 401/403, ni 408/429), al primer intento: típicamente `mediaHandler` sin montar donde apunta `signedUrl` | no | sí | Esta captura no se recupera: un `submit` con el mismo `captureId` devuelve el trabajo que ya existe y `/retry` da 409 `E_NOT_RETRYABLE`. Corrige la ruta para las siguientes |
| `E_VIDEO_URL_EXPIRED` | net | 401/403 de la descarga | sí, con `videoUrl` nueva | no | `retry` con una URL nueva (el ejemplo de §2.5) |
| `E_VIDEO_TOO_LARGE` | net | Pasa de `PROCESSOR_MAX_VIDEO_BYTES` | sí, tras subir el tope o con `videoUrl` nueva | no | Corrige la configuración o manda una `videoUrl` nueva, y luego `retry`; no es un reintento a ciegas |
| `E_CLIENT_SECRET_UNREADABLE` | procesador | El servicio no puede abrir el secreto de tu cuenta | sí | no | Avisar a Neurologyca; `retry` cuando lo confirme (el webhook puede no llegar: se reintenta unos 43 min; míralo con `getJob`) |
| `E_TOKEN_FAILED` | net | `tokenUrl` respondió un 4xx (p. ej. 404 de tu `authorize` o 401 de la firma: al primer intento), o no respondió bien tras 3 intentos (red, 15 s, 5xx, 408, 429) | sí | no | Revisar tu `tokenUrl`; `retry` |
| `E_MEDIA_UNSUPPORTED` | media | No es MP4/H.264 | no | sí | No reintentar; borrar la subida por tu retención |
| `E_MEDIA_INVALID` / `E_ROTATION_UNRESOLVED` | media / page | El fichero no se remuxa, no tiene vídeo, sus PTS no casan, o la rotación no se resuelve | no | sí | No reintentar |
| `E_NO_FACE_PREROLL` / `E_EMPTY_STEP` | SDK | Sin cara en el pre-roll, o un step sin frames con pose | no | sí | No reintentar: repetir la grabación con la persona |
| `E_FRAMES_OUT_OF_ORDER` / `E_FRAME_ROTATED` / `E_FRAMES_ENDED_EARLY` | SDK | Un defecto de demux o de rotación del procesador | no | sí | Reportarlo |
| `E_KODEC` | SDK | kodec no arranca o falla con un frame | sí | no | `retry` |
| `E_POSITION_BUSY` | SDK | Posición ocupada, tras las esperas del propio procesador (30, 60, 120, 240, 300 y 300 s; ninguna si la ocupa una grabación) | sí | no | `retry` más tarde |
| `E_OWN_ATTEMPT_PROCESSING` | SDK | El intento propio está en `processing` (ya esperó 3 × 360 s) | sí | no | `retry` más tarde |
| `E_ALREADY_PROCESSED` | SDK | No es un fallo: el trabajo acaba `succeeded` `already-processed` | — | — | Tratarlo como éxito |
| `E_CAPTURE_DISCARDED` | SDK (reserva) | La persona descartó la grabación | no | sí | No reintentar; borrar el vídeo |
| `E_CAPTURE_OUT_OF_ORDER` | SDK (reserva) | Ya hay una sesión posterior calculada | no | sí | No reintentar |
| `E_USER_BLOCKED` / `E_USER_GONE` | SDK | 403 / 404 del Engine | no | sí | No reintentar |
| `E_POSITION_COMPLETED` | procesador | Otra captura completó la posición | no | sí | No reintentar |
| `E_CONFLICT` | SDK | Otros 409 de ventana; el `reason`, en el mensaje | no | sí | No reintentar; el motivo, §7.3 |
| `E_SESSION_ABANDONED` | procesador | El Engine abandonó la sesión a mitad | sí | no | `retry` |
| `E_UPLOAD_FAILED`, `E_STEP_LOST`, `E_RESULTS_TIMEOUT`, `E_PROCESSING`… | SDK | Fallos de tubería del vivo (§7.1) | sí | no | `retry` (si el intento ya se completó, la repetición contesta `E_ALREADY_PROCESSED` y el trabajo acaba `succeeded`) |
| `E_PROCESSOR_HANG` / `E_JOB_TIMEOUT` / `E_PROCESSOR_RESTARTED` | browser / queue | 60 s sin latido, 120 min activos, o el proceso cayó o paró | sí | no | `retry` |
| `E_INTERNAL` | cualquiera | Excepción sin tipo, o ffprobe/ffmpeg que no acaba o no se ejecuta | sí | no | `retry`; si se repite, reportarlo |

`E_ABORTED` nunca llega al backend: el procesador lo traduce a `E_PROCESSOR_HANG` o a `E_JOB_TIMEOUT`. Un fallo que no
vas a reintentar cierra el trabajo: deja de dar tokens por él en `tokenUrl` (`jobs.done`, §2.5), y conserva o borra la
captura según tu retención.

### 5.4 · El conductor por dentro: `@neurologyca/capture/replay`

**Experimental, y no es para tu backend.** Es la otra mitad del modo grabación: el SDK repite contra el Engine una grabación hecha con `mode: 'record'`, como si fuera en vivo. Lo conduce el procesador (§5.1) por dentro; si procesas con él, no lo llamas tú, y esta sección explica qué hace y por qué falla cuando falla. Lo que depende de la reserva del Engine va detrás de una opción interna apagada por defecto (más abajo, «Lo que depende de la reserva del Engine»).

**Para quién es.** Para el procesador, no para una página con una persona delante. Corre en el navegador: una página de Chrome headless, con **una página y un kodec nuevos por trabajo**. `replayRecording(config, input)` pasa cada frame decodificado por kodec en modo offline, abre y cierra cada step en las fronteras que dice el manifiesto, reparte la transcripción por step y conduce **la misma sesión que el vivo**, así que el Engine recibe el mismo contrato: `/context`, `/process-kpn-emo` por step con su Final, y los resultados. La entrada `@neurologyca/capture/replay` carga kodec y la sesión del vivo, no carga el grabador, y nunca abre la cámara ni el micrófono.

**Qué no hace, y es tuyo.** Descargar el fichero; el remux (obligatorio para todos los formatos); decodificar con WebCodecs; rotar los frames (kodec nunca rota); transcribir el audio y corregir el desfase entre audio y vídeo del grabador; rechazar antes de empezar un vídeo sin cara en el pre-roll; y reintentar un trabajo. **El SDK no reintenta ningún fallo de la repetición.** No hay bundle CDN de repetición: el procesador carga el ESM.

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

**`ReplayConfig`, campo a campo.** Las opciones, con sus valores por defecto, están en [`SDK-OPTIONS.es.md`](SDK-OPTIONS.es.md) §1.12. `getToken` o `tokenUrl` (exactamente uno), `engineBaseUrl` y `taxonomy.contextId` son obligatorios. `onWarning` y `onError` reciben lo mismo que en vivo; un `onError` de la sesión durante el bucle de frames, además, **termina la repetición** (abajo). Sin `onWarning`, el SDK lo dice una vez por `console.warn`, como el cliente en vivo: sin él se pierden avisos como `abort.too-late`. `transcribeSteps` tiene la semántica del vivo: qué tipos de step llevan transcripción. Y tres plazos de pared: `stepDeadlineMs` (cada `end()`), `sttFlushDeadlineMs` (el vaciado de la transcripción del último step) y `outcomeDeadlineMs` (la espera de los resultados tras el último Final). Y `awaitInterpretation` (`true` por defecto): con `false`, `stop()` cierra con los resultados y no llama a `/analyze*`; el último `Final` sigue pidiendo la interpretación y quien conduce la repetición la espera por su cuenta, que es lo que hace el procesador (§5.1). Una opción desconocida, un plazo fuera de rango o un `awaitInterpretation` que no sea booleano lanzan `E_UNKNOWN_OPTION` antes de ninguna llamada de red.

**`ReplayInput`, campo a campo.**

- `manifest`: el manifiesto que entregó la grabación, tal cual.
- `durationMs`: la duración **del último frame decodificado**, nunca la de la cabecera del contenedor (un WebM puede no traerla, y un iPhone puede entregar un fichero ~1,1 s más corto que su `stop`). Se valida el manifiesto contra ella.
- `frames`: un `AsyncIterable<{ frame: VideoFrame; ptsMs: number }>` con **todos** los frames (pre-roll, steps, huecos y post-roll), **derechos** y **en orden**. `ptsMs` es relativo al **primer frame decodificado**: empieza en 0 o más y crece estrictamente. El SDK los pide de uno en uno y **cierra cada `VideoFrame`**, también en cualquier fallo; tú no cierres ninguno. Un frame con `rotation` o `flip` es `E_FRAME_ROTATED`; un PTS negativo, repetido o que retrocede es `E_FRAMES_OUT_OF_ORDER`.
- `ptsOffsetMs` (por defecto 0): los milisegundos entre el primer frame del fichero y el 0 del reloj del manifiesto. El instante de medio de un frame es `ptsOffsetMs + ptsMs`.
- `transcript`: `{ segments, model, language }`, la transcripción ya hecha. Cada segmento (`{ startMs, endMs, text }`) va en ms **del reloj del manifiesto**, ya corregido el desfase de audio. Se valida al entrar, antes de ninguna llamada de red: `text` tiene que ser texto y `startMs`/`endMs` números finitos, o es `E_UNKNOWN_OPTION`. Un segmento en blanco o de longitud nula sí se acepta: se descarta y se cuenta en el informe. `model` y `language` viajan en cada tramo de `sttByStep` (el Engine los guarda y no los pasa al servicio de interpretación).
- `kodec`: `{ delegate, visionUrl?, wasmUrl?, faceModel? }`. **El delegate es fijo**: `'GPU'` o `'CPU'`, nunca `'auto'`, porque es lo que hace la repetición repetible (el mismo delegate da los mismos landmarks bit a bit). Un GPU fijado que no sube **falla** (`E_KODEC`) en vez de bajar a CPU. Las tres URLs sirven los modelos desde tu red: por defecto kodec los baja de jsDelivr y de storage.googleapis.com.
- `signal`: un `AbortSignal` para cancelar (abajo, «Cancelar»).

**La contrapresión: no se descarta ningún frame.** En vivo, si la subida no da abasto, la sesión descarta los frames más antiguos y avisa con `backpressure`. En repetición no: el SDK **deja de pedir frames** a tu iterable mientras el búfer del step tiene `REPLAY_MAX_BUFFERED` (600) frames, y sigue cuando hay sitio. Tu decodificador debe producir bajo demanda, no por delante.

**La hora de la captura.** `capturedAt` es el inicio de la grabación en el reloj del **servidor**: `manifest.recordingStartedAtMs + manifest.serverClockSkewMs`, redondeado a ms enteros (igual que `recordingEndedAt`), con la precisión de la cabecera `Date` (~1 s). Las ventanas de cada step se sellan **exactamente** en `capturedAt + startMediaMs` y `capturedAt + endMediaMs` del manifiesto, no en el instante del frame que cruza la frontera (ese desvío va al informe). Si el manifiesto no trae `serverClockSkewMs`, se usa el reloj del móvil sin corregir y sale el aviso `replay.clock-skew-unknown`. Un desfase medido de 0 no lo provoca: sólo su ausencia. Si `recordingEndedAt` quedara antes de `capturedAt` (un `stopMediaMs` negativo), es `E_MANIFEST_INVALID` antes de ninguna llamada de red, con la reserva de posición activa o sin ella: la grabación es incoherente en sí misma (con la reserva, el Engine también la rechazaría con un 400).

**La guarda de la posición.** Antes de abrir nada, el SDK lee los intentos de `(userProtocolId, protocolMechanicId)`:

- Si el `captureId` del manifiesto ya está `completed`: `E_ALREADY_PROCESSED`; si está en `processing`: `E_OWN_ATTEMPT_PROCESSING`. Una captura no se procesa dos veces.
- Si el propio está en `sending`: es **la reserva del móvil o un procesado anterior que se cortó**, y el Engine no permite distinguirlos (`GET .../sessions` no dice si ya recibió frames). Se cancela y se vuelve a abrir, con el aviso `replay.own-attempt-cancelled` (cancelar no descarta la grabación). Si no se puede cancelar: `E_POSITION_BUSY`, salvo que el Engine conteste 403 (`E_USER_BLOCKED`) o 404 (`E_USER_GONE`). Reabrir vuelve a pasar la asignación y las ventanas: si la asignación se retiró entre la grabación y el procesado, el Engine lo dirá con su 409.
- Si otra captura tiene la posición en `sending`: **con la reserva de posición, contesta el Engine**: el `/context` del procesador recibe 409 `POSITION_RESERVED` sin tocar nada, y es `E_POSITION_BUSY` con `holder` (quién ocupa: una grabación o una captura en vivo). Dos excepciones: si la grabación es anterior a la última sesión calculada, el Engine contesta antes `CAPTURE_OUT_OF_ORDER` (`E_CAPTURE_OUT_OF_ORDER`), que tampoco toca a quien ocupa; y si quien ocupa caduca justo entre la consulta y el `/context` (antes de eso, `GET .../sessions` ya lo da como `abandoned`), el Engine lo cierra (`timeout_abandoned`), como haría su barrido, y la repetición sale adelante. Sin la reserva de posición, `E_POSITION_BUSY` en local, sin `holder`. Otra captura en `processing`, o en un estado desconocido: `E_POSITION_BUSY` en local, sin tocarla.
- La repetición **nunca** manda `discardPending`.

Después, los steps del manifiesto se comparan con el plan del Engine **por orden y por tipo**, antes de abrir nada y otra vez con el plan que leyó la sesión: si el tenant cambió la mecánica entre la grabación y el procesado, es `E_MANIFEST_INVALID` (la sesión se aborta si ya estaba abierta).

**Qué devuelve.** `ReplayResult` es `{ captureId, report, results }`: el `captureId` del manifiesto, el `SessionReport` de la sesión y el `ProtocolResultEvent` con los HCIs. Si los resultados llegaron, la repetición termina bien aunque falle después la interpretación (ese error llega igual a `onError`). En el informe:

- `report.replay` es el bloque propio de la repetición: por step, los frames pasados a kodec (`fed`), los aceptados por el Engine (`sent`), los que kodec rechazó (`kodecNull`) y los que no tenían pose (`poseless`), y los desvíos de cada frontera en ms de vídeo (`startDeltaMs`, `endDeltaMs`, `null` si ningún frame la cruzó); los frames fuera de los steps (`outsideSteps`); los contadores de la transcripción (`assignedByStep`, `discardedOutsideSteps`, `discardedUntranscribed`, `discardedDegenerate`, `discardedBlank`, `clipped`, más `model` y `language`); el coste (`kodecMsP50`, `kodecMsP95`, `null` sin frames, y `totalMs`); y el origen (`captureId`, `sdkVersion`, `delegate`, `ptsOffsetMs`, `clockSkewKnown`).
- Van a **`null`** lo que mide la página del procesador y no la grabación: `clock`, `hiddenMs`, `speech.maxArrivalLagMs` y `speech.outsideSession`. Ausente no es cero.
- `device` sale del manifiesto y describe **el dispositivo que grabó**, nunca el servidor del procesador (§3.6, «El dispositivo de la captura»). `handheld` es el de la grabación, con `recording.handheld` si lo pusiste; `os` y `browser` salen del user-agent del manifiesto, y un user-agent de Mac con `handheld: true` sale `'ipados'`, porque el manifiesto no guarda los puntos táctiles; `input` es el `client.input` del manifiesto (`null` en un manifiesto sin él). En `track`, `frameRate` es la tasa **grabada**, con el tope de `recording.maxFps` (30 por defecto), no la de la cámara; con `client.input: 'video'`, `frameRate` y `facingMode` van `null`, como en vivo; un `<video>` grabado cuyo manifiesto no lleva `client.input` da esa tasa con tope en lugar de `null`.
- `transcription.emitted` cuenta los segmentos **entregados** a la sesión, no frases que un modelo emitiera: la transcripción llega hecha. Y `speech.outOfOrder` cuenta segmentos de la transcripción que se solapan, no saltos de reloj.

**Lo que hace distinto del vivo, a propósito.**

- **La distancia entre steps** es la de la grabación: las ventanas llevan las fronteras del manifiesto. Lo que el Engine ve de reloj de pared (cuándo llega cada paquete, cuánto tarda un `end()`) es el ritmo del procesado, que no tiene nada que ver con lo que duró el step.
- **El delegate** está fijado (`'GPU'` o `'CPU'`); en vivo kodec elige y puede bajar a CPU.
- **El modelo de transcripción** es el del procesador, no el Whisper de kodec. Cada tramo de `sttByStep` lleva `sttModel` y `language`; en vivo no.
- **El reparto de la transcripción** usa el **punto medio**: cada segmento va al step cuya ventana `[start, end)` contiene su punto medio. En vivo decide el mayor solape. Coinciden mientras un segmento cruce como mucho una frontera; cuando no (un segmento más largo que su step), las marcas que viajan se recortan a la ventana de su step y se cuenta en `replay.transcription.clipped`. Por eso el `spokenMs` sumado de un step puede superar su duración, algo que el vivo no produce. Lo que cae en el pre-roll, en un hueco, en el post-roll o en un step sin transcripción se descarta y se cuenta.
- **Cualquier `onError` de la sesión durante el bucle de frames termina la repetición**, `E_PROCESSING` incluido: en vivo la persona puede seguir el plan; un procesador no tiene a nadie delante. Uno que llegue durante el `stop()`, con los resultados ya dentro, no la termina (arriba, «Qué devuelve»).
- **La cadencia no se comprueba** (`dangerouslyIgnoreCadence`): en vivo se compara con ahora, y una repetición tendría que compararse con cuándo se grabó. Nadie la vuelve a comprobar en local; con la captura diferida el Engine evalúa las ventanas con `capturedAt`, pero la cadencia entre sesiones no la impone el Engine.
- **Sin la reserva de posición, la sesión queda fechada con la hora del procesado**, no con la de la grabación (abajo).
- La espera del primer frame con pose se resuelve en tiempo de vídeo, no con los 15 s de pared del vivo: si el pre-roll entero no da ninguno, `E_NO_FACE_PREROLL`.

**Lo que depende de la reserva del Engine.** Va detrás de una opción interna, apagada por defecto: encenderla contra un Engine sin la reserva haría que el `/context` del procesador reutilizara una sesión ajena.

- El `/context` del procesador con `captureId`, `deferred: true`, `capturedAt` y `recordingEndedAt`. Sin ella se manda el `/context` del vivo, y por eso **la sesión queda fechada con la hora del procesado**.
- La traducción de tres 409 a sus códigos propios: `POSITION_RESERVED` → `E_POSITION_BUSY` con `holder`, `CAPTURE_DISCARDED` → `E_CAPTURE_DISCARDED` y `CAPTURE_OUT_OF_ORDER` → `E_CAPTURE_OUT_OF_ORDER`. **Sin la reserva de posición esos tres códigos no se emiten:** un 409 con uno de esos `reason` llega como `ProtocolConflictError` con ese `reason` (y sus campos: `holder`, `captureId`, `capturedAt`, `latestAnalysedAt`). Con o sin ella, esos tres `reason` son conocidos y ya no dan el aviso `conflict.unknown-reason`.
- Un `sending` ajeno no se rechaza en local: lo contesta el Engine, con `holder` (arriba, «La guarda de la posición»).

**Cómo reconoce la sesión su intento completado.** Por el `captureId`, cuando el Engine lo devuelve en los intentos, y no por ser más nuevo que lo que había al empezar, que es la regla del vivo. Con la reserva de posición, la reserva que hace el móvil se convierte en la sesión con el primer paquete y conserva su fecha de creación. Con la regla del vivo, esa repetición acabaría siempre en `E_RESULTS_TIMEOUT` con los resultados ya calculados. Si ningún intento trae `captureId`, se usa la regla del vivo.

**Cancelar.** Con `input.signal`, la repetición rechaza con `E_ABORTED`, aborta la sesión (para kodec y libera el hueco de una captura por par) y, salvo en los dos casos del final de esta lista, cancela la posición. Una `signal` ya abortada rechaza al momento. Todas las esperas del SDK corren contra ella: la comprobación de la posición, la lectura del plan, el siguiente frame de tu iterable, el `processFrame` de kodec, el sitio en el búfer, el `end()` de cada step y el `stop()`. Lo que **no** puede interrumpir:

- **Un cuelgue síncrono**, dentro de kodec o dentro de tu iterable de frames, no suelta el hilo, así que no corre nada hasta que vuelva. Ahí sólo queda cerrar la página.
- **Una cancelación mientras está en vuelo el `/context`** (u otra petición del arranque de la sesión) espera a que esa petición termine: el transporte la acota a 15 s. Después se aborta y se cancela.
- **Una cancelación que llega cuando el Engine ya aceptó el último Final** (durante el `stop()`) rechaza con `E_ABORTED` y lo libera todo en local, pero **no cancela la posición** (sale el aviso `abort.too-late`): el Engine está completando esa captura y los resultados llegarán.
- **Una cancelación que llega con el último Final de camino** (durante el `end()` del último step) tampoco cancela la posición (sale el aviso `abort.final-in-flight`): nadie sabe si el Engine lo recibió, porque la propia petición se cortó. Si lo recibió, los resultados llegarán; si no, no llegan, y la posición queda tomada en `sending` hasta que el Engine barre las sesiones abandonadas (300 s sin actividad) o un reintento la cancela.

**Reintentar después de un `E_ABORTED` con uno de esos dos avisos.** El SDK no reintenta. Si repites el mismo trabajo, la comprobación previa contesta según lo que encuentre, y no todas las respuestas significan «los resultados existen». Cada paquete lleva el `captureId` del manifiesto y el Engine lo devuelve en los intentos, así que lo normal son las dos primeras filas:

| Lo que contesta el reintento | Qué significa | Qué hacer |
|---|---|---|
| `E_ALREADY_PROCESSED`, con el intento propio en `completed` | Los resultados existen | Leerlos con `admin.getResults(...)` |
| `E_OWN_ATTEMPT_PROCESSING` | El Engine aún los calcula, o el intento quedó cortado tras el `Final` de un step | Esperar ~6 min y reintentar |
| Abre y procesa, con el aviso `replay.own-attempt-cancelled` | El intento propio seguía en `sending`: el Engine no recibió el Final (el caso `abort.final-in-flight` en que no llegó) | Nada: es el reprocesado. Riesgo declarado: si el Engine hubiera aceptado el Final y el intento aún no hubiera pasado a `processing`, este reintento lo cancelaría |
| `E_POSITION_BUSY` | Otro intento ocupa la posición: puede ser **otra captura** (una sesión en vivo que la tomó cuando quedó libre), uno propio sin `captureId` registrado, o el propio en `sending` que no se pudo cancelar | No dar los resultados por existentes: buscar el `captureId` propio con `admin.listSessions(...)` antes de concluir nada |
| `ProtocolConflictError` con `reason: 'POSITION_ALREADY_COMPLETED'` | La mecánica ya está completada, **quizá por otra captura**: si fuera la nuestra con su `captureId`, la respuesta habría sido `E_ALREADY_PROCESSED` | Comprobar con `admin.listSessions(...)` de quién es el intento completado |

**Un `processing` propio.** `E_OWN_ATTEMPT_PROCESSING` no dice lo mismo el primer minuto que tres semanas después: `GET .../sessions` calcula el estado al leer y, pasados 300 s desde el último paquete, pinta `abandoned` un intento cortado, y la repetición lo reabre con el mismo `captureId`; uno completo termina `completed` y el reintento contesta `E_ALREADY_PROCESSED`. ⚠️ Ese cálculo no tiene la excepción que sí tiene el barrido para un intento con todos sus steps enviados: con motores lentos, también un intento enviado entero sale como `abandoned` pasados 300 s aunque en la base siga en `processing`, y la repetición lo reabre y **reutiliza esa misma sesión** (el `/context` con el mismo `captureId` reutiliza lo propio antes de mirar la caducidad): se mezclan dos envíos del mismo vídeo. El Engine deduplica por `(step, n_file)` y el troceado del mismo vídeo es probablemente el mismo. Un `processing` con todos sus steps enviados que los motores no cierran nunca sigue siendo cosa del Engine: el SDK nunca cancela un `processing`. La ruta `POST /user-protocols/{userProtocolId}/{protocolMechanicId}/cancel` lo acepta, pero la llama un operador, o lo desbloquea el soporte del Engine; cancelar descarta lo que el Engine estuviera calculando, y no marca el `captureId` como descartado.

#### Liberar la reserva tras un fallo definitivo (`releaseOwnReservation`)

Cuando un trabajo falla para siempre, la posición puede quedar tomada por **nuestra** reserva en `sending`: la del móvil, o la de un procesado nuestro que se cortó. `releaseOwnReservation(config, target)` la libera, y sólo a ella. Consulta `GET .../sessions` y manda el `cancel` **únicamente** si lo abierto en la posición lleva el `captureId` del trabajo **y** está en `sending`. Es la misma comprobación que hace la grabación al liberar su reserva, no una copia.

Nunca cancela un `processing`, ni el propio: al menos un step ya terminó de enviarse, y cancelarlo destruiría una captura que es del Engine. Tampoco cancela otra captura, porque el `cancel` del Engine cierra lo que haya abierto en la posición, no un `captureId`. Por eso **es seguro llamarla siempre**, tras cualquier fallo definitivo, sin mirar antes el código del error. Queda la ventana de una petición entre la consulta y el `cancel` (abajo, en «Más límites declarados»).

Devuelve `{ released, reason, error }`. `released` es `true` sólo con `reason: 'cancelled'`. Las otras cinco razones dicen por qué no liberó:

- `nothing-open`: no hay nada abierto en la posición. También cuando la consulta mostró nuestro `sending` pero el `cancel` contestó `cancelled: false` con `no_open_session` o `POSITION_ALREADY_COMPLETED`: la reserva se cerró entre la consulta y el `cancel`, y no queda nada nuestro abierto.
- `not-ours`: lo abierto es de otra captura, o no tiene `captureId`.
- `not-sending`: lo abierto es nuestro, pero no está en `sending` (por ejemplo, `processing`).
- `check-failed`: la consulta falló. No se cancela nada, porque es el lado seguro.
- `cancel-failed`: el `cancel` falló, o el Engine contestó `cancelled: false` con cualquier otro motivo.

`error` guarda la causa para tu registro: `{ code, message }` en `check-failed` y `cancel-failed` (y en el `nothing-open` que viene del `cancel`), `null` en los demás casos. `code` es el `reason` del Engine o `http_<status>` cuando lo hay, y `null` cuando no (un fallo de red); `message` es el texto del fallo.

No lanza por la red. Sí lanza `E_UNKNOWN_OPTION`, antes de ninguna petición, si falta `engineBaseUrl`, `getToken`, `userProtocolId`, `protocolMechanicId` o `captureId`, o si el `captureId` no es un uuid. Pásale el mismo `engineBaseUrl` que a `replayRecording` (en el procesador, su proxy local), para que la petición salga por el mismo sitio.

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

**Más límites declarados.**

- **Sin pre-roll no hay repetición.** Un manifiesto cuyo primer step empieza en el primer frame del fichero o antes (`steps[0].startMediaMs - ptsOffsetMs <= 0`) se rechaza con `E_MANIFEST_INVALID` antes de ninguna llamada de red: no habría frame con el que demostrar una cara. Si el manifiesto deja pre-roll pero el primer frame que llega ya cae en el step (un decodificador que se saltó el principio, o PTS que no son relativos al primer frame), es `E_NO_FACE_PREROLL`, y el mensaje dice que el pre-roll **no entregó ningún frame**: nadie midió la ausencia de una cara.
- **Un `getToken` propio que se cuelga al volver a acuñar el token** (caducó, o un 401 pide otro) no tiene plazo del SDK: el proveedor es tuyo. Con `tokenUrl`, en cambio, el SDK corta esa petición a los 15 s. El token se acuña al empezar, en la comprobación de la posición; se supone que dura todo el trabajo (un JWT de 3 600 s hoy lo hace). Si se vuelve a pedir a mitad, lo que tarde se suma al plazo del step, y sólo la `signal` saca de un cuelgue.
- **Los 15 s del transporte acotan sólo hasta que llegan las cabeceras de la respuesta.** Ni la lectura del cuerpo ni la obtención de las cabeceras de autenticación (un `getToken` propio incluido) tienen plazo. Es igual en vivo.
- **El `cancel` del `sending` propio cierra lo que esté abierto en la posición, no un `captureId`**. Si entre la consulta de la guarda y ese `cancel` el intento propio caducara y otra captura abriera la posición, el `cancel` cerraría la otra. Es una carrera estrecha; el SDK no puede cerrarla.
- **Con la reserva de posición, una repetición en curso no está protegida de un descarte ajeno**. La sesión del procesador es diferida, así que otra captura de la misma posición recibe `POSITION_RESERVED`; si la persona confirma y esa captura se repite con `discardPending: true`, el Engine cierra la del procesador como descartada (`discarded_by_user`), también si ya está en `processing`, y ese `captureId` ya no se podrá procesar. Qué ve entonces la repetición depende del momento: un paquete posterior recibe `CAPTURE_DISCARDED` (`E_CAPTURE_DISCARDED`).
- Un iterable que se acaba vacío, dentro del pre-roll, con un step abierto o sin empezar: `E_FRAMES_ENDED_EARLY`. Cerrar un step exige un frame en `endMediaMs` o después; el post-roll de 2 s de la grabación lo garantiza.

Los errores, uno por uno y qué hacer con cada uno: [§7.6](#76--errores-de-la-repetición).

## 6 · Los datos del step

`describeStep(step, { lang })` devuelve lo que el Engine dice de un step, **sin ninguna regla por tipo**: `minSeconds`,
`maxSeconds` (o `null`), `responseClock` (`'paused'`, `'running'` u otro valor, **sin interpretar**), `deliveryMode`, el
primer texto legible para `lang` con su `mediaPid` (y `lang` es el idioma **encontrado**, no el pedido: se busca la
etiqueta exacta, después su subetiqueta primaria y después `en`, cada una en **todos** los media del step, y si no, el
primer texto del primero), todos los textos (`texts`), los `assets` http(s), las fases, las rondas, las bandas de la
barra (`bands`, de `delivery.arc`, con los colores tal como los da el Engine) y `unknown`: lo que el Engine **no** dice
— `'duration'` si no hay ni mínimo ni máximo, `'text'` sin texto legible, `'responseClock'` sin `response_clock`, y
`'bands'` sólo si `delivery.arc` llega sin ninguna banda válida (sin `arc`, `bands` es `null` y no aparece aquí). `description` no se devuelve: es texto de autoría del catálogo.

**Por qué el SDK no trae una tabla por tipo.** Dos protocolos pueden expresar la misma intención («lee la pregunta;
ahora respóndela») con el texto en steps opuestos, y ningún dato del plan distingue un tramo de lectura silenciosa de un
baseline neutro; cualquier regla que acierte en las dos familias es una tabla por tipo. Lo que falta del Engine está
en §8.

**Qué decides tú:** cuánto dura un step sin duración, quién lo cierra (tope, botón o los dos; `responseClock` es un
dato), qué texto enseñas cuando hay varios —y declararlo con su `mediaPid`, que el SDK rechaza si no es del step
(§3.4, «Decir qué media se mostró»)—, y qué se dice en un step sin texto. En grabación, el manifiesto anota cómo se
cerró cada step (`endedBy`): `run()` graba `'timer'` y `end()`, `'gesture'`; el step que cerró el fin de la fuente (un fichero o un stream que terminó) graba `'source'`, lo esperara `run()` o `end()`. El procesador no lo lee.

**Cuando `responseClock` es `null`** (`unknown` lo incluye; muchos tipos de step no traen `response_clock`): el Engine
no dice si el step es de lectura o de respuesta. Lo que hace un integrador: no inferirlo del nombre del tipo; decidirlo
por protocolo, con su propio conocimiento del contenido (lo que dice `delivery.instructions` en prosa); si no lo sabe,
tratar el step como de respuesta con un botón para cerrarlo y, si trae `maxSeconds`, ese tope; y declararlo como
decisión suya. La regla «`paused` = lectura, si no = respuesta» de los ejemplos solo vale cuando el dato viene.

**La duración contra el Engine.** `stepDurations: 'warn'` (por defecto) avisa `step.duration-below-min` o
`step.duration-above-max` cuando un step dura fuera de `[minSeconds, maxSeconds]`, con 250 ms de tolerancia;
`'enforce'` hace que `run()` rechace un `durationMs` fuera de rango
antes de abrir el step y que un `end()` antes del mínimo rechace con `E_STEP_DURATION` dejando el step abierto (llama
otra vez a `end()` cuando `stepTiming().minReached` sea `true`). Pasado el máximo, en `end()` siempre es solo un aviso:
cerrar el step es tuyo. Sin mínimo ni máximo no se comprueba nada; un extremo de `0` (o que no es un número positivo)
cuenta como ausente, y un mínimo mayor que el máximo se trata como si no hubiera ninguno de los dos.
`session.stepTiming()` da, bajo demanda y sin reloj propio, `{ order, elapsedMs, minMs, maxMs, minReached, maxReached, remainingMs }` del step abierto (en grabación, en tiempo de medio), o `null` sin step
abierto, con la sesión ya fallida o cerrada, o con una fuente `stream`/`video` que ya terminó: es lo que pinta una
cuenta atrás o habilita un botón. Tres cosas que conviene saber:
- **Los avisos de duración salen por defecto**, y no cambian lo que se envía.
- **Los avisos de `end()` salen con el step ya cerrado.** Un `end()` llamado desde tu `onWarning` recibe
  `E_STEP_SEQUENCE` (el step ya no está abierto), y un `run()` que se rechazaría igual (fuera de orden, sesión cerrada)
  da ese error, no `E_STEP_DURATION`. ⚠️ Un `abort()` llamado dentro de `onWarning` en ese momento hace que el `end()`
  en curso **resuelva sin haber enviado nada**: pasa con cualquier aviso que sale con el step ya cerrado
  (`frames.noPose`, por ejemplo), no solo con estos (§7.4).
- **Con una fuente `stream`/`video` que terminó a mitad de step** (el fichero se acabó), `'enforce'` baja a `'warn'`
  en ese `end()`: no queda nada que esperar, así que el step cierra y el aviso dice que quedó corto.

Lo que duró **de verdad** cada step lo dice `SessionReport.steps` (`{ order, startedMs, endedMs, durationMs }`).

**El texto que lee la persona viene en `plan.steps[].media[].body`**, con una clave por idioma (`describeStep` lo da en
`text` y `texts`).

Si el step espera que la persona hable lo dice `PlanStep.expectsSpeech` (`'yes'`, `'no'`, `'any'` o `null`, como cadena tal
cual la manda el Engine; `describeStep` lo copia a `StepFacts.expectsSpeech`), y `PlanStep.presentationSeconds` trae los
segundos de presentación del step (o `null`). Con una captura en vivo, el SDK avisa si hay steps `'yes'` y la
transcripción está apagada (`transcription.off-on-voice-step`) o `transcribeSteps` los deja fuera
(`transcribeSteps.excludes-voice-step`).

⚠️ No pongas tú el texto de los steps de pregunta: el catálogo lo declara en `media[].body` (no hay `plan.prompt`), y
quien diseña el protocolo puede cambiarlo sin tocar tu código.

Lo mismo con las duraciones: `minTimeSeconds` y `maxTimeSeconds` traen la ventana de respuesta que el catálogo declara
para cada step, y `delivery` (un objeto, `StepDelivery`) trae `response_clock`. `null` en un extremo significa que ese
extremo no aplica, nunca que sea `0`.
Comprobarla es del SDK (`stepDurations`, arriba); **cerrar** el step sigue siendo tuyo: con `start()`/`end()`/`run()`
decides cuándo, y `describeStep(step)` te da `maxSeconds` y el reloj.

**Measurement, sin pasos manuales.** Un protocolo con `interpreted: false` (Measurement) se captura como cualquier otro.
El SDK lee `interpreted` en `GET /user-protocols/{up}` antes de abrir la sesión y, si es `false`, **no envía
taxonomía** y **no pide análisis**: lee los HCIs de los resultados y `stop()` acaba `complete`, con
`interpretation: null`. En el modo grabación lo deja en el manifiesto (`interpreted: false`, con
`triggerAnalysis: false`), y la repetición del procesador hace lo mismo sin preguntar. Si el Engine no da `interpreted`
y `/analyze` responde 409 `PROTOCOL_NOT_ANALYSED`, la sesión también acaba `complete`. La configuración del cliente
sigue exigiendo un `taxonomy.contextId`, aunque en Measurement no se envíe. `triggerAnalysis: false` sigue sirviendo
para no analizar un protocolo que sí se interpreta. Cuando se aplica, llega una vez el aviso
`protocol.not-interpreted`. `client.analyze()` sobre un protocolo así sigue lanzando `ProtocolConflictError` con
`PROTOCOL_NOT_ANALYSED`: no hay nada que analizar.

**Lo que el SDK no hace con un plan** (para que nadie lo busque): `flowMode: 'free'` no se ejecuta, `captureProtocol`
lanza `FlowUnsupportedError` (`E_FLOW_UNSUPPORTED`); `mechanic.instructions`
no se lee (`getPlan` no lo copia); las fases de un step cíclico (`phases`, `rounds`) se devuelven como datos y **no
se conducen**: la coreografía de fases es tuya; y no hay concepto de interrupción (ni API, ni tipo, ni evento): lo que
hay es cerrar un step con `start`/`end`, `abort()`, y en grabación los huecos declarados (`hidden`, `audioGaps`,
`videoGaps`). Los cuatro están también en §8.

## 7 · Errores y avisos

Hay tres familias —fallos de tubería (§7.1), errores de uso (§7.2) y avisos (§7.4)—, y confundirlas es la mitad
del problema. `E_CONFLICT` tiene su propia sección (§7.3); los códigos de la subida, del receptor, del proxy y del
procesador son otra cosa (§7.7).

### 7.1 · Fallos de tubería (`onError`)

Son objetos `{ code, message, recoverable, stepOrder? }`. **`recoverable` está siempre presente.**
Trátalo así: **mientras corren los steps**, cualquier valor distinto de `true`
da la **captura** por perdida (`abort()`). ⚠️ **Después de capturar, no.** Los códigos de después de
`stop()` (`E_RESULTS_TIMEOUT`, `E_INTERPRETATION_TIMEOUT`, `E_AXES_MISSING` y los demás de `/analyze`)
también llegan con `recoverable: false`, pero el Engine ya tiene la toma: abortar ahí la
destruiría. Para esos, sigue la columna «qué hacer» de su fila (normalmente reintentar `/analyze` o
recuperar resultados).
Sólo `E_CONFLICT` lleva además dos campos: `reason` (el motivo del 409, en texto) y `conflict` (el
mismo motivo con el resto de los datos, tipado — ver su fila más abajo).

| Código | Qué significa de verdad | Qué hacer |
|---|---|---|
| **`E_AXES_MISSING`** | El servicio de interpretación rechazó el análisis con 422 `Missing Circumplex axes`: le faltaba un eje del par que necesita. **Si lo ves, casi seguro es que a tus frames les falta `featuresMeta`** — el bloque por frame que dice cómo leer los landmarks, sin el cual el Engine no puede calcular `arousal`. El SDK lo manda siempre; sólo te puede pasar con una fuente de frames propia | **No recaptures a nadie.** Los HCIs están calculados y guardados, así que basta volver a llamar a `/analyze` sobre la misma inscripción. Si usas `makeSource` propio, comprueba que cada frame lleva `featuresMeta` |
| `E_NARRATIVE_REJECTED` | 422 por un `narrativeVoice` / `narrativeDepth` inválido. El Engine los acepta con 200 y el servicio de interpretación los rechaza **después** de la captura | Recuperable sin recapturar: corrige con `PATCH /users` (`narrativeVoice: second\|third`, `narrativeDepth: standard\|professional`) y vuelve a llamar a `/analyze` |
| `E_TAXONOMY_REJECTED` | Un 422 de `/analyze` que no encaja en los anteriores. Dos casos, y el mensaje dice cuál: **un `detail` de ámbito de taxonomía** (`Unknown context: …`, `Unknown subcontext: …` o `Subcontext '…' does not belong to context '…'`), o **un `detail` que este SDK no conoce**, y entonces no afirma ninguna causa | ⚠️ **Ámbito: hay dos causas con el mismo texto, y piden arreglos opuestos.** El servicio de interpretación resuelve los ids **por tenant** («unknown (or not visible)»). Si el id es **erróneo** para el protocolo, la taxonomía se congela al capturar y hay que recapturar la posición. Si el id es **válido pero tu tenant no lo ve** (no tiene el permiso) o no está enlazado a ese contexto, se arregla en el servicio de interpretación **sin recapturar**, y `/analyze` sobre la misma inscripción funciona después. Antes de volver a grabar a nadie, compara el id con la taxonomía para la que se hizo el protocolo y, si es correcto, pide a Neurologyca que compruebe si tu tenant lo ve. ⚠️ **Los ids no se validan antes de capturar** (el Engine no tiene `GET /taxonomy/*`), así que **una errata en un id llega aquí**, después de la captura. `detail` desconocido: lee el `detail`, que es la única descripción fiable; los HCIs ya están guardados, así que arregla lo que nombre y vuelve a llamar a `/analyze` **antes** de decidir recapturar |
| `E_TENANT_UNKNOWN` | 422 `Unknown tenant`: el servicio de interpretación no tiene activo tu tenant (pasa con un tenant recién creado). Un 422 aquí significa que la credencial **sí** se aceptó: la hermana 403, `Tenant not permitted for this credential`, es la de credencial | **No recaptures.** No es la captura ni la taxonomía: Neurologyca tiene que crear o activar el tenant en el servicio de interpretación. Cuando exista, vuelve a llamar a `/analyze` sobre la misma inscripción |
| `E_ANALYSIS_FAILED` | El análisis volvió con `metadata.status: "failed"`: el nodo de síntesis no corrió. **HTTP 200 con 127 caracteres de plantilla en inglés** | **No lo enseñes como resultado.** El campo `warnings` de la raíz del payload trae el motivo. Los HCIs siguen siendo válidos |
| `E_FRAMES_DISCARDED` | `kpi_source=frames_discarded`: El servicio de interpretación tiró todos los frames y analizó desde agregados. Respuesta 200 | Casi siempre el número de landmarks. Comprueba la versión de kodec: se esperan **478** (468 cara + 10 iris) y con 468 el Engine responde 202 a todo y la sesión no cierra nunca |
| `E_STEP_LOST` | El `Final` de un step murió sin que se pueda saber si el servidor lo marcó. **No se reintenta a propósito**: un paquete tardío sobre una sesión ya completa crea una sesión zombi que inutiliza el par | La sesión está perdida. Espera a que el barrido la libere (**~5 min**, marcada `abandoned`) y reintenta |
| `E_UPLOAD_FAILED` | Un lote parcial no llegó: agotó sus reintentos ante fallos de red o 5xx (3 intentos, tope de 30 s; también si cada intento venció `requestTimeoutMs`), o el servidor lo rechazó con un 4xx, que es final **al primer intento** — p. ej. un **413** de un proxy cuyo tope de cuerpo es menor que el paquete (§2.1, «Dónde alojar el proxy») | La sesión queda inválida. Reintenta cuando el par se libere |
| `E_CAPTURE_LOST` | **En una captura de protocolo, sólo con `{ type: 'webcam' }`** (una línea base es distinta: ver abajo). La **pista de vídeo de la cámara terminó** (`track-ended` de kodec) con la sesión viva: cámara desconectada o permiso retirado. Con `{ type: 'stream' }` o `{ type: 'video' }` no se emite: que la pista termine es el final del fichero, el step abierto cierra normal y lo que falla es el **siguiente** `start()`, con `SessionInvalidError` (§3.4, «Capturar desde un fichero de vídeo», punto 6). `recoverable: false`; lleva `stepOrder` si había un step abierto en ese instante y va sin él si no. **Invalida la sesión aunque no hubiera step abierto**: una pista muerta no puede capturar el siguiente — **salvo si el último step ya cerró su puerta**: entonces no queda nada que perder, se ignora y sólo se cuenta en `SessionReport.codecErrors`. Una pista de **audio** que termina no lo da (la biometría sigue; se cuenta en `codecErrors`). **Tampoco mientras la captura arranca**, hasta que abre su sesión en el Engine (primer frame y transcripción incluidos): la captura aún no existe, y el arranque falla una sola vez con `CaptureStartError` (`'source'`/`'error'`); si el SDK abrió el micrófono del mismo dispositivo, su `track-ended` de audio sigue avisando como `codec.error` y contando. **En una línea base** (`captureBaseline`), con `{ type: 'webcam' }` **y** con `{ type: 'stream' }`: si la pista de vídeo termina (`track-ended` de kodec) o se ve `ended` (el SDK lee su estado cada 250 ms y una vez más al cerrar la ventana: un `track.stop()` de la página no lanza ningún evento), desde el primer frame hasta que cierra la ventana, la promesa rechaza en el acto con `CaptureLostError` (`detectedBy`) y **no se envía el Final**; ahí que un stream termine ya no es el final de la fuente (para eso, `{ type: 'video' }`). Una pista `muted` o viva sin frames no corta (se levanta el flag `no-frames`); una pista de audio que termina no corta y se cuenta en `codecErrors`; con el Final ya entregado nada corta | La captura está incompleta: **no la des por buena**. Llama a `abort()` (cancela la posición cuando es seguro) y repite cuando haya cámara. En una línea base no hay nada que llamar: vuelve a capturarla cuando haya cámara |
| `E_RECORDING_LOST` | Modo grabación: la grabación se perdió con la sesión viva — la pista de **vídeo** de la cámara terminó (una de audio no: ver `recording.audio-lost` en §7.4), el grabador falló o el dispositivo no pudo guardar un trozo. `recoverable: false`. No se emite cuando la pérdida la causa tu propio `abort()`. No se entrega nada. `onError` llega **al empezar** la limpieza, no al acabarla: los trozos se borran después, y cuando `result` se rechaza ya están borrados | Llama a `abort()` (libera la reserva si la había) y repite la grabación |
| `E_PROCESSING` | El Engine reportó un error de procesado por el SSE | La sesión se invalida. Los resultados parciales se emiten igualmente si algún intento llegó a completar |
| `E_RESULTS_TIMEOUT` | Pasó `outcomeDeadlineMs` (por defecto 240 s) desde el último `Final` sin que apareciera un intento completado. **No es una pérdida**: el Engine aceptó la captura y la sigue procesando, y en capturas largas es lo normal (ver «Capturas largas» en §3.4). Una captura dada por perdida puede llegar entera horas después | **No recaptures**: gastarías otra posición y la medición ya está en el Engine. Recupérala más tarde con `client.retrieveResults(userProtocolId, protocolMechanicId)` —o `admin.getResults` desde tu backend—, así que **guarda esos dos ids fuera de la pestaña**: sin ellos, cerrarla sí pierde la medición. Para capturas largas, sube `outcomeDeadlineMs` |
| `E_RESULTS_EMPTY` | El intento completó y `/results` siguió vacío | Sí es un fallo real. Guarda el par y repórtalo |
| `E_RESULTS_FORBIDDEN` | `GET /results` contestó un 403 que el SDK reconoce: el `CAPTURE_TOKEN_SCOPE` del Engine (este token no puede leer resultados, o es un token de captura fuera de su ámbito) o el `E_ROUTE_CLOSED` de tu proxy. `recoverable: false` y **no se reintenta**: ninguna lectura nueva arregla un token que no puede leer. Cualquier otro 403 (el `E_FORBIDDEN` de tu proxy, un cuerpo desconocido) sigue siendo una lectura fallida, que se relee hasta el plazo (`E_HTTP`). La sesión sigue como sin resultados: con `triggerAnalysis: false` acaba `timeout`; si no, sigue esperando la interpretación y acaba `timeout` | La captura llegó al Engine. Pasa `captureProtocol({ results: 'skip' })` con este token y lee los resultados desde tu backend (`admin.getResults`) |
| `E_INTERPRETATION_TIMEOUT` | Hubo HCIs pero no interpretación: el aviso del Engine no llegó (o el stream calló, con `interpretation: 'stream'`) y `/analyze` no la dio | Enseña los HCIs. Reintenta `/analyze` desde tu backend más tarde |
| `E_ANALYSIS_IN_PROGRESS` | Hubo HCIs y el Engine seguía generando la interpretación (`202 ANALYSIS_IN_PROGRESS`) cuando se agotó `analyzeTimeoutMs`. `recoverable: true`: **no es una pérdida** | Enseña los HCIs y lee la interpretación más tarde con `client.analyze()` (mira `inProgress`) o desde tu backend con `admin.analyze()` |
| `E_HTTP` | `GET /results` falló repetidamente por transporte | Casi siempre el proxy o la red. Revisa la §3.3 |
| `E_MEDIA_UNKNOWN`, `E_STEP_SEQUENCE` | Solo con `stepOrder: 'any'` (§3.7): el Engine rechazó con un 400 el medio, o el step, de un step que ya estaba cerrado. `stepOrder` dice cuál. Con el step abierto los mismos errores se lanzan desde su `end()`, los del step de cierre rechazan `stop()`, y con `'strict'` se lanzan siempre desde `end()` (§7.2) | El plan y el Engine no coinciden: es un error de integración. Haz `abort()`, arréglalo y repite la captura |
| `E_CONFLICT` | *(Esta fila describe el `E_CONFLICT` que llega por `onError`, el sitio 2 de §7.3. Las excepciones de `captureProtocol` y de `client.analyze()` se leen igual, `e.reason` y `e.conflict.<field>`: §7.3.)* El Engine rechazó la escritura **a mitad de captura** con un 409 y dijo por qué, en `error.reason` (o, igual, `error.conflict.reason`): `SESSION_ABANDONED` (reiniciar la mecánica desde el step 1; `conflict.expected` dice desde dónde) · `POSITION_ALREADY_COMPLETED` (**no recapturar**: volver a llamar a `/analyze`, e ir a `conflict.goToPosition`) · `MECHANIC_EXPIRED` (irrecuperable; ir a `conflict.goToPosition` **si lo trae**: puede llegar `null`. Si además `conflict.earliestAt` también es `null`, no queda ningún campo accionable: pasa cuando la mecánica que acaba de caducar era la última del protocolo, o cuando todas las posiciones que quedan por delante están también fuera de su propia ventana ahora mismo. Es un estado real del protocolo —«no hay ningún paso disponible ahora mismo, no hay acción de captura que ofrecer»—, no un fallo) · `MECHANIC_NOT_YET_AVAILABLE` (reintentar en `conflict.earliestAt`, **que ya es un `Date` parseado — no un string que reconvertir**) · `MUST_START_AT_FIRST_POSITION` (capturar primero la de `conflict.goToPosition` — **de inmediato, no es un reintento**) · `PROTOCOL_DEPRECATED` (el protocolo fue retirado a mitad de ciclo de vida. Terminal: no reintentar esta sesión, empezar el protocolo `published` que lo sustituye) | Ramifica **primero por `reason`, nunca por `expired`**: los motivos de la celda de la izquierda ya dicen qué hacer. Para los tres motivos de calendario (`MECHANIC_EXPIRED`, `MECHANIC_NOT_YET_AVAILABLE`, `MUST_START_AT_FIRST_POSITION`) la regla del Engine coincide: ramifica **por qué campo viene relleno** —si `goTo` no es `null`, sigue ahí; si no, reintenta en `earliestAt`; si los dos son `null`, no hay nada capturable ahora—. `MUST_START_AT_FIRST_POSITION` trae siempre `expired: false`, con `goTo` relleno y `earliestAt: null`. No extiendas esa regla a `POSITION_ALREADY_COMPLETED`: ese motivo usa `nextPosition`, y navegar sin volver a llamar a `/analyze` primero sería un error. `conflict.expired === null` significa que el servidor no lo mandó (es lo que trae `POSITION_ALREADY_COMPLETED`); no es un `false`. ⚠️ **`recoverable` es siempre `false` aquí**, para todos los motivos y para uno que este SDK no reconozca: la sesión de ESTA captura ya está perdida (mismo criterio que `E_STEP_LOST`, que también es `false` aunque un reintento a los ~5 min suela funcionar). La guía de qué hacer a continuación vive en `reason`, no en `recoverable`. `conflict.raw` lleva el cuerpo del 409 entero, por si el Engine añade un campo que este SDK todavía no lee. Nada aquí reintenta solo: reiniciar una mecánica pone a una persona otra vez delante de la cámara |

Los códigos **`E_AUTH`, `E_NETWORK` y `E_STREAM` ya no existen**: estaban declarados y no los emitía
nadie, así que un integrador podía escribir una rama que nunca se ejecutaría.

### 7.2 · Errores de uso

Son excepciones, no fallos de sesión: nada se ha roto y quien llama puede corregir. Todas heredan de
`ProtocolUsageError`, así que se discriminan con `instanceof` además de por `code`.

⚠️ **«Síncrono» no es la propiedad que las une — sólo UNA lo es de verdad, y sólo por un camino.**
La mayoría llega como un **rechazo de promesa**: `CadenceError`, `SessionDirtyError`,
`FlowUnsupportedError` y `TaxonomyInvalidError` salen de `createProtocolSession`/`captureProtocol`,
que es `async`; `AnalysisFailedError` sale de un método `async` distinto, **`client.analyze()`**
— su propia fila, tres párrafos más abajo, ya lo dice.
`BaselineRequestError` sale de un TERCER método `async`,
**`client.captureBaseline()`** — su guardia contra una segunda captura concurrente del mismo usuario
corre ANTES de cualquier `await` dentro de la función, así que dos llamadas seguidas en el mismo tick
nunca compiten entre sí; eso no la hace síncrona de verdad, sólo determinista — sigue siendo, como
las demás, un rechazo de promesa.
Las tres rutas terminan igual: sin `await` (o `.catch()`) alrededor de la llamada, un
`try { … } catch` no atrapa nada, igual que la excepción de conflicto de la §7.3. El único caso
genuinamente síncrono es `StepSequenceError`, y sólo cuando llega por `s.step(order).start()` —
deliberadamente NO `async` para que un orden incorrecto llegue a un `click` sin `await`
; llamado en cambio como `.end()` o `.run()`, el
mismo `StepSequenceError` —y `EmptyStepError`, que nunca es síncrono— vuelven a ser un rechazo. Lo
que de verdad las une, síncronas o no: llegan **directamente a quien llama**, nunca por `onError`,
salvo un 400 del Engine sobre un step ya cerrado con `stepOrder: 'any'` (§3.7).

| Clase | `code` | Cuándo |
|---|---|---|
| `TaxonomyInvalidError` | `E_TAXONOMY_INVALID` | Hay `situationId` sin `hciId`. Se comprueba **antes** de abrir la cámara. Una errata en un id no se detecta aquí: llega después de la captura, como `E_TAXONOMY_REJECTED` (§7.1) |
| `SessionDirtyError` | `E_SESSION_DIRTY` | El par tiene una sesión sin cerrar, o ya hay una captura en vuelo en esta página. **Ninguna opción se salta la comprobación**; sobre un intento en `processing`, lo que lo evita es un `captureId` nuevo en cada carga de la página (§3.4, «Recargar la página») |
| `CadenceError` | `E_CADENCE_BLOCKED` / `E_CADENCE_UNKNOWN` | La posición no toca todavía. Trae `availableAt` como campo para pintar la cuenta atrás. Se salta —bajo tu responsabilidad— con `dangerouslyIgnoreCadence` |
| `PlanIncompleteError` | `E_PLAN_INCOMPLETE` | Se pidió cerrar con steps sin capturar |
| `StepSequenceError` | `E_STEP_SEQUENCE` | Un step fuera de orden |
| `StepDurationError` | `E_STEP_DURATION` | Sólo con `stepDurations: 'enforce'` (`SDK-OPTIONS.es.md` §1.13), en vivo y en grabación. Un `run({ durationMs })` fuera del `[minTimeSeconds, maxTimeSeconds]` del Engine rechaza **antes de abrir el step**; un `end()` por debajo del mínimo rechaza **con el step todavía abierto**: llama a `end()` otra vez cuando `session.stepTiming().minReached` sea `true`. En `end()`, pasado el máximo nunca es un error, sólo el aviso `step.duration-above-max` (con `'enforce'`, un `run({ durationMs })` por encima del máximo sí lo es, antes de abrir). Con una fuente `stream`/`video` que ya terminó no salta nunca (no queda nada que esperar). Un `run()` que se rechazaría igual (fuera de orden, sesión cerrada) da ese error, no éste |
| `FlowUnsupportedError` | `E_FLOW_UNSUPPORTED` | El `flowMode` de la mecánica no está soportado |
| `EmptyStepError` | `E_EMPTY_STEP` | Un step se cerró sin un solo frame. Casi inalcanzable en un baseline: sus frames sin cara se envían, y el Engine juzga el intento (`invalid`) |
| `CaptureStartError` | `E_CAPTURE` | Se concedió la cámara pero kodec no produjo ningún frame usable. Se distingue así de un `getUserMedia` denegado, que llega como `DOMException` del navegador. Con `{ type: 'video', el }` lanza **en menos de un segundo** si el `<video>` sigue en pausa, o ya terminó, y lo dice: arráncalo con `play()` **dentro de `onStarted`**. Lleva siempre `stage` y `reason`: `'face-model'` (`'timeout'`: venció `startup.timeouts.vision.totalMs`; `'error'`: falló la carga), `'first-frame'` (`'timeout'`: 15 s sin fotograma) o `'source'` (`'paused'` o `'metadata'`: el `<video>`; `'error'`: kodec se negó a arrancar con esa fuente, por ejemplo sin pista de vídeo, o la fuente ya había terminado: un `stream` cuya pista de vídeo se paró o cuyo dispositivo desapareció, o un `<video>` que ya acabó, falla antes de cargar nada con «the capture source has already ended: pass a live stream or a video that is still playing»; una webcam cuya imagen se para mientras la captura arranca, antes de que abra su sesión en el Engine (también con un primer frame ya visto, o mientras arranca la transcripción, sin esperar a que acabe de cargar el modelo de voz), falla con «the camera stopped sending video while the capture was starting: check that no other app is using it and try again», sin `E_CAPTURE_LOST` ni `invalidated` (en una línea base, con webcam o con stream, una pista de vídeo que termina antes del primer frame falla en el acto, `'source'`/`'error'`, sin agotar la espera del primer frame: con webcam con este mismo error, con stream con «the capture source has already ended: pass a live stream or a video that is still playing»); el SDK nunca para las pistas de un stream tuyo, así que uno vivo sirve para una captura tras otra), y `userMessage`, la frase para la persona (§3.6) |
| `CaptureAbortedError` | `E_CAPTURE_ABORTED` | Cancelaste la captura con `signal` (§3.6), al arrancar o, en un baseline o en una vigilancia de calidad (`watchQuality`, cuyo `done` rechaza con él), con ella en marcha. `stage` dice dónde estaba y `userMessage` trae la frase de `capture.aborted`. No es un fallo de la cámara: `classifyMediaError` da `null` |
| `CaptureLostError` | `E_CAPTURE_LOST` | Se perdió la cámara con la captura en marcha, o (en una vigilancia de calidad) el análisis de la cara dejó de funcionar: `detectedBy` es `'track-ended'` (terminó su pista de vídeo), `'track-state'` (su estado dice que la imagen se paró) o `'codec-failed'` (solo en una vigilancia de calidad: el análisis de la cara de kodec dejó de funcionar y no pudo recuperarse). `classifyMediaError` da `'camera-lost'`. No trae `messageKey` ni `userMessage`: lo que lee la persona es tuyo |
| `CaptureQualityError` | `E_CAPTURE_QUALITY` | Se cortó la captura porque un flag de calidad se mantuvo levantado, como pediste con `stopOn`: `flag` dice cuál y `ms` cuánto tiempo. No es un fallo de la cámara: `classifyMediaError` da `null`. No trae `messageKey` ni `userMessage` |
| `UnknownOptionError` | `E_UNKNOWN_OPTION` | `createProtocolClient` o `createRecordingClient` recibieron una clave que no tienen (lanza al construir el cliente; si es de cada captura, como `signal`, el mensaje dice que va en `captureProtocol`), o `captureProtocol` recibió una opción que no tiene, **o una opción que sí tiene con un valor inválido**: un `captureId` que no es un uuid, un `durationMs` fuera de rango. Lanza **antes** de tocar la cámara, el SSE o la red. Si la opción es del cliente —`fps`, `batchMs`, `transcribe`…—, el mensaje dice que va en `createProtocolClient`. También `step(n).start()` y `step(n).run()`: `start()` lanza en el acto, `run()` rechaza. Un `mediaId` ahí dice que se llama `mediaPid` |
| `MediaUnknownError` | `E_MEDIA_UNKNOWN` | El `mediaPid` de `step(n).start()`/`run()` no es de ese step (ni de sus `media[]` ni de sus `phases[]`), o no es un texto. Lanza **antes** de mover nada: el step sigue abierto a un `start()` correcto. El mensaje trae los pids que habría aceptado. También llega en el `end()` si el propio Engine rechaza el pid con un 400 `KPN-EMO-MEDIA` —el plan y su catálogo no coinciden—, en vez de un `E_UPLOAD_FAILED` sin pista. ⚠️ **Ese segundo caso no se recupera**: el step ya está cerrado y no se puede reabrir, y la sesión queda inválida. Haz `abort()` y repite la captura. Ver §3.4, «Decir qué media se mostró» |
| `SessionInvalidError` | `E_SESSION_INVALID` | Pediste abrir un step (`step(n).start()`/`run()`) en una sesión que ya falló: un 400 que el Engine rechazó, un conflicto, una subida perdida o fallida, la cámara perdida (`E_CAPTURE_LOST`) o una fuente `stream`/`video` que ya terminó (el fichero se acabó: no hay más que capturar). Abrirlo mandaría frames que el Engine no puede completar y, en el último step, un `Final` que cobraría. Lanza **antes** de mover nada. El mensaje nombra la causa original. La salida es `abort()`: hasta entonces este par queda bloqueado en esta página |
| `RecorderUnsupportedError` | `E_RECORDER_UNSUPPORTED` | Modo grabación: el navegador no puede grabar H.264 en MP4, lo único que acepta el procesador (Firefox de escritorio solo da WebM). Llega al crear la sesión, antes de cualquier llamada al Engine, de la orientación, de la cámara y de la reserva. También si el navegador acepta el formato pero su `MediaRecorder` se niega al crearse (tras la cámara): entonces lleva el error del navegador en `cause`. Ofrecer el modo vivo u otro navegador (Chrome, Edge, Safari); no hay reintento posible |
| `RecordingLostError` | `E_RECORDING_LOST` | Modo grabación: la pista terminó, el grabador falló o la sesión se abortó. No se entrega nada. Llamar a `abort()` si no se llamó, y repetir la grabación |
| `StorageFullError` | `E_STORAGE_FULL` | Modo grabación: el dispositivo no tiene sitio en IndexedDB. Liberar espacio y repetir |
| `CaptureIdInUseError` | `E_CAPTURE_ID_IN_USE` | Modo grabación: pasaste un `captureId` que ya tiene una grabación (o trozos de una) guardada en este navegador, subida o no. Se niega **antes** de pedir la cámara (ni permiso, ni vista previa, ni petición de girar el móvil) y de reservar nada, y sin tocar lo guardado, porque grabar encima mezclaría las dos. Usa un `captureId` nuevo. Si `listPendingRecordings()` devuelve esa captura, súbela o llama a su `release()` para descartar la copia local (`abandonUpload` no toca nada local). Los trozos sueltos sin grabación caducan a las 72 horas |
| `AnalysisFailedError` | `E_ANALYSIS_FAILED` | `client.analyze()` recibió un análisis fallido. Lleva `raw` con la respuesta entera |
| `BaselineRequestError` | `E_BASELINE_REQUEST` | Lanzada por `client.captureBaseline()`, nunca por `captureProtocol`. **Antes** de abrir la cámara: un `durationMs` fuera de `[1 000, 60 000]` o que no es un entero, una duración de `stopOn` que no es un número finito > 0 o un `stopOn` con `qualityFlags: false`, o un `userId` vacío. **Durante** la subida, el servidor la rechaza por motivos que no son todos iguales — algunos fallan a la primera porque son deterministas (un `userId` que no existe en este tenant, casi siempre un id interno donde iba el `external_id`, el mismo valor que se manda como `user` en `POST /user-protocols`; frames vacíos o un `kpnfile` malformado; el catálogo sin protocolo de baseline configurado), otros sólo tras agotar sus reintentos (un 5xx o un fallo de red transitorio). Una **segunda** `client.captureBaseline()` para el **mismo `userId`** mientras la primera sigue en vuelo en esta página también lanza esto: el servidor resuelve la captura de baseline abierta por `app_user` a secas, así que dos a la vez se mezclan en una sola sesión |
| `BaselineIncompleteError` | `E_BASELINE_INCOMPLETE` | **Todas las peticiones salieron bien y aun así no hay baseline.** El Engine sólo lo calcula si recibió la secuencia de paquetes entera; si falta alguno responde `202` igual y no calcula nada. El `Final` informa de ello y esto se lanza en vez de resolver como si hubiera ido bien. `missingOrders` lleva los `order` que no llegaron, o `null` cuando el que detecta el hueco es el propio SDK —compara los paquetes que mandó contra los que el Engine dice esperar, que es un caso que el Engine **no puede** ver porque deduce el total del `order` más alto recibido—. **No hay reintento posible:** los frames ya no están en memoria, hay que repetir la captura entera. `baselineAttemptId` lleva el id del intento, ausente cuando el Engine no lo mandó |
| `StreamInUseError` | `E_STREAM_IN_USE` | Lo lanza `client.openStream()`, de forma síncrona, mientras una captura de ese `userProtocolId` usa el stream que este cliente tiene de ella: un handle con una captura escuchando en él, una captura con su propio stream, o la conexión de un handle cerrado que sigue viva para su captura. Vuelve a llamarlo cuando termine esa captura (§3.3, «Baseline antes de la captura») |
| `CalibrationRequestError` | `E_CALIBRATION_REQUEST` | Lo lanza `client.calibrateGaze()` **antes** de abrir la cámara: sus opciones están mal formadas (un `gaze` que no es un tracker de `createGazeTracker()`, un `onTarget` que no es una función, `managedBySdk: true` sin `onNotice`, una `source` ausente o distinta de `{ type: 'webcam' }` o `{ type: 'stream', stream }`), o hay una captura o una baseline de este cliente en curso (una captura cuyo `stop()` rechazó con un error de uso, como `E_PLAN_INCOMPLETE`, sigue en curso hasta su `abort()`). Una clave desconocida es `E_UNKNOWN_OPTION` |
| `CalibrationInProgressError` | `E_CALIBRATION_IN_PROGRESS` | Lo lanzan **antes** de abrir la cámara: `client.calibrateGaze()` mientras este cliente calibra, o mientras se calibra ese tracker de mirada (con un `calibrateGaze()` de cualquier cliente, o con su propio `calibrate()` o `recalibrate()`); `captureProtocol()` mientras este cliente calibra, o cuando su `gaze` lo está calibrando un `calibrateGaze()` de cualquier cliente; `captureBaseline()` mientras este cliente calibra. Espera a que termine la calibración |
| `QualityWatchRequestError` | `E_QUALITY_WATCH_REQUEST` | Lo lanza `client.watchQuality()` **antes** de abrir la cámara: sus opciones están mal formadas (una `source` ausente o distinta de `{ type: 'webcam' }` o `{ type: 'stream', stream }`, un callback que no es una función, ni `onQualityFlags` ni `onQualityValues`, o `qualityFlags: false`), o hay una captura o una baseline de este cliente en curso. Una clave desconocida (también `stopOn`: una vigilancia no corta nada) es `E_UNKNOWN_OPTION` |
| `QualityWatchInProgressError` | `E_QUALITY_WATCH_IN_PROGRESS` | Lo lanzan **antes** de abrir la cámara: `client.watchQuality()` mientras otra vigilancia de este cliente está en marcha, y `captureProtocol()`, `captureBaseline()` y `calibrateGaze()` mientras este cliente vigila la calidad. Detén antes la vigilancia |

⚠️ **`AnalysisFailedError` no es la única excepción de `client.analyze()` — hay otras
DOS, y ninguna de las dos extiende `ProtocolUsageError`** (a diferencia de las veintisiete de arriba):

| Clase | `code` | Cuándo |
|---|---|---|
| `ProtocolConflictError` | `E_CONFLICT` | El Engine respondió con un 409 reconocido (uno de los `CONFLICT_REASONS`: los once de la tabla de §7.3). Misma clase, y la misma forma, que lanza el preflight de `captureProtocol`; no necesita cámara ninguna: ver §7.3, sitio 3 |
| `HttpError` | — (`status` en vez de `code`) | Cualquier otro no-2xx que no encaje en ningún conflicto reconocido. Lleva `status` y `body` con la respuesta cruda |

Llama a `client.analyze()` dentro de un `try/catch` (o con `.catch()`): el método puede rechazar.

### 7.3 · `E_CONFLICT`: una sola forma

Un 409 del Engine llega **con una sola forma**, lanzado o recibido, y se lee siempre igual: `e.code`
(`'E_CONFLICT'`), `e.reason` (el motivo; el mismo valor está en `e.conflict.reason`) y `e.conflict.<field>`, de tipo
`ConflictDetail`: `expired`, `goToPosition`, `earliestAt`, `expected`, `rule`, `hint`, `holder`, `captureId`,
`capturedAt`, `latestAnalysedAt` y `raw` (el cuerpo del 409 entero). Un campo que el Engine no mandó es `null`, nunca
`false`. `recoverable` es siempre `false`: la sesión de **esta** captura ya está perdida, y qué hacer después lo dice
`reason`, no `recoverable`.

Llega por tres sitios, todos con esa misma forma:

1. **`ProtocolConflictError`, lanzada por `captureProtocol`**, cuando `postContext`/`patchQuery` fallan con 409: el
   **paso 7** de la apertura, es decir **DESPUÉS** de que la cámara y kodec ya están corriendo
   (paso 5) y el SSE ya está abierto (paso 6), **nunca antes**. `captureProtocol` es `async`: es un **rechazo de
   promesa** —sin `await` (o `.catch()`) alrededor de la llamada, un `try { … } catch` no atrapa nada—, igual que la
   mayoría de la §7.2. Atrápala con `instanceof`.
2. **El error de tubería, por `onError`**: `{ code: 'E_CONFLICT', message, recoverable, stepOrder?, reason, conflict }`
   (su fila en §7.1). **`stepOrder` está presente cuando ocurre A MITAD DE CAPTURA** (un lote de frames rechazado con
   409), pero **no siempre**: la misma forma llega también **AL CERRAR la sesión**, cuando `stop()` reintenta
   `/analyze` por su cuenta y el Engine responde 409, y ahí no hay ningún step al que atribuirlo. No lo trates como si
   viniera siempre. En este camino, el único motivo que `/analyze` construye por sí mismo es `PROTOCOL_DEPRECATED`; el
   SDK trata igual los demás, por si llegan.
3. **`ProtocolConflictError`, lanzada por `client.analyze()`** para un 409 reconocido; cualquier otro
   no-2xx es `HttpError` (§7.2). **No hace falta cámara**: `client.analyze()` pide la interpretación de una posición,
   también de una sesión que terminó hace tiempo. Por eso nunca lleva `stepOrder`. Como la 1, es un rechazo de
   promesa.

Las 1 y 3 nunca llegan por `onError`: sólo si tú atrapas la excepción del método que las lanza.

**Qué hacer con cada `reason`** (ramifica **primero por `reason`, nunca por `expired`**; el detalle de cada uno, con
sus fuentes, en la fila de `E_CONFLICT` de §7.1):

| `reason` | Qué hacer |
|---|---|
| `SESSION_ABANDONED` | Reiniciar la mecánica desde el step 1; `conflict.expected` dice desde dónde. Lo enviado se descarta |
| `POSITION_ALREADY_COMPLETED` | **No recapturar**: volver a llamar a `/analyze` si lo que faltó fue el análisis, e ir a `conflict.goToPosition` |
| `MECHANIC_EXPIRED` | Irrecuperable. Ir a `conflict.goToPosition` si lo trae; si `goToPosition` y `earliestAt` son los dos `null`, no queda nada capturable ahora en este protocolo |
| `MECHANIC_NOT_YET_AVAILABLE` | Reintentar en `conflict.earliestAt` (ya es un `Date` parseado) |
| `MUST_START_AT_FIRST_POSITION` | Capturar primero la de `conflict.goToPosition`, de inmediato: no es un reintento |
| `PROTOCOL_DEPRECATED` | Terminal: empezar el protocolo `published` que lo sustituye |
| `POSITION_RESERVED` | Una grabación (o, en grabación, cualquier intento) ocupa la posición: preguntar a la persona (`startOrAsk`, §4.2) y, sólo con su sí, repetir con `discardPending: true` (abajo) |
| `CAPTURE_DISCARDED` | La grabación fue descartada: no se podrá procesar (§7.6) |
| `CAPTURE_OUT_OF_ORDER` | Ya hay una sesión posterior calculada: no reintentar (§7.6) |
| `CAPTURE_CANCELLED` | Sólo en modo grabación: el aviso de fin de una grabación cuya reserva ya se había cancelado (o cerrado por `CAPTURE_OUT_OF_ORDER`). No reserva nada y no se reintenta; el SDK lo dice con `recording.end-notice-failed` y entrega la grabación igual (procesarla reserva de nuevo) |
| `ATTEMPT_COMPLETE` | El intento anterior ya estaba completo y se está calculando (el Engine rechaza reiniciarlo encima). En una captura en vivo termina con `E_CONFLICT`: el paquete no se reenvía y no se cancela nada (`replayRecording` lo lanza como `ProtocolConflictError` con `reason: 'ATTEMPT_COMPLETE'`, sin traducirlo a un error propio del replay). Enseña a la persona que ya estaba terminado y lee los resultados de ese intento cuando acabe; no reintentes la captura. `conflict.raw.stepsDeclared` trae los pasos que declaró el intento |
| `PROTOCOL_NOT_ANALYSED` | `/analyze` sobre un protocolo que no se interpreta (Measurement, `interpreted: false`): los HCIs ya llegaron, lo que no hay es interpretación. El SDK no llama a `/analyze` cuando el Engine dice `interpreted: false`, y si aun así llega (un Engine sin `interpreted`), la sesión acaba `complete`: es el final normal (§6) |
| cualquier otro | Llega crudo, con el aviso `conflict.unknown-reason` (§7.4): mira `conflict.raw` |

Nada aquí reintenta solo: reiniciar una mecánica pone a una persona otra vez delante de la cámara.

**Misma cosa, dos vistas.** El aviso `position.completed` y el motivo `POSITION_ALREADY_COMPLETED` describen lo mismo:
el primero se ve **antes** de intentar capturar (comprobación de estado, §7.4); el segundo es el 409 que
`POST /context` devuelve **al escribir** si de todos modos se llega ahí. Si los dos hablan, el 409 es el que tiene la
última palabra porque llegó más tarde en el tiempo, no porque sea "más autoritativo" — el aviso pudo quedar
desactualizado entre que se leyó el estado y que se escribió.

⚠️ **La cadencia: la guarda del cliente es la única defensa.** `CadenceError` es la guarda del preflight para el reloj
de `timeBetweenSessionsSeconds`: se calcula en el cliente, evita encender la cámara, y sólo se salta con
`dangerouslyIgnoreCadence`. El Engine no aplica ese reloj: saltarse `CadenceError` con `dangerouslyIgnoreCadence`
antes de tiempo no produce un 409 `MECHANIC_NOT_YET_AVAILABLE` — produce un **202**, crea una sesión que nadie puede
usar, y la posición queda bloqueada hasta que un barrido la libera (~5 min). Saltarla sólo cambia un rechazo limpio
por una sesión rota.

**Los motivos de ventana también pueden llegar en `POST /process-kpn-emo`.** La guarda se dispara **justo antes de
crear una sesión nueva**, y `/process-kpn-emo` crea sesión con el primer paquete de una mecánica (o el primero tras un
abandono): el mismo punto que `POST /context`. `MECHANIC_EXPIRED` llega de **dos** formas (la ventana se cierra a
mitad de captura, o el primer paquete de una mecánica llega tarde, después de cerrada su ventana, sin que hubiera
sesión abierta todavía); `SESSION_ABANDONED` y `POSITION_ALREADY_COMPLETED` llegan directas. Este SDK no manda ningún
paquete a `/process-kpn-emo` antes de que `/context` haya resuelto, así que `MECHANIC_NOT_YET_AVAILABLE` y
`MUST_START_AT_FIRST_POSITION` se agotan casi siempre en `/context`; verlos llegar a `/process-kpn-emo` es raro, no
imposible (queda la carrera entre que `/context` aprueba y llega el primer paquete).

⚠️ **`protocolNotice` no se lee antes de capturar.** `GET /user-protocols/{up}` puede traer un aviso de ciclo de vida
pendiente, y el SDK no lo mira: **la cámara se abre igual** y el rechazo llega en el primer frame enviado a
`/process-kpn-emo` (una de las formas de 409 de arriba), en vez de antes del gesto de la persona.

Y así se ven los sitios 1 y 2 en código — `CONFLICT_REASONS` y `CONFLICT_WARNINGS` para no fijar la
lista a mano, y `ProtocolConflictError` para distinguir la excepción con `instanceof`:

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

**`POSITION_RESERVED`: una grabación ocupa la posición**. Pasa cuando una grabación (`mode: 'record'` con `recording.reserve`) reservó la posición y espera a procesarse, o cuando se está enviando. Una captura **en vivo** en otro sitio no lo provoca: el Engine reutiliza esa sesión, como siempre, y el primer paquete de esta captura la cierra. `captureProtocol` rechaza con `ProtocolConflictError` `reason: 'POSITION_RESERVED'`, después de soltar la cámara; `error.conflict.holder` dice cuál (los datos del 409 van en `conflict`, de tipo `ConflictDetail`, la misma forma que en `onError`): `deferred` (`true`: una grabación; en vivo no verás otra cosa), `finished` (la grabación terminó), `receivingPackets` (ya le llegan frames), y `capturedAt` / `recordingEndedAt` cuando aplican. Un campo que el Engine no mandó es `null`, nunca `false`. **Pregunta a la persona**: descartar cierra para siempre a quien ocupa la posición. Una grabación ya no se podrá procesar (`E_CAPTURE_DISCARDED`); con `mode: 'record'`, quien ocupa puede ser también una captura en vivo, que se corta a mitad (abajo). Sólo si dice que sí, repite la captura con `discardPending: true`. El SDK nunca lo manda por su cuenta. Sobre un intento que ve en `processing`, sólo llega al Engine (con la opción) cuando ese intento es de otra captura (§3.4, «Recargar la página»); con el mismo `captureId`, o sin ninguno, rechaza con `SessionDirtyError` antes de llegar.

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

Esa pregunta es de tu interfaz. `startOrAsk` (§4.2) es
exactamente este bloque, y resuelve `null` cuando la persona dice que no. Un `POSITION_RESERVED` a mitad de captura no
pregunta: es el fallo de siempre.

Con `mode: 'record'`, `discardPending` sólo tiene sentido con `recording.reserve` (sin reserva lanza `E_UNKNOWN_OPTION`), y ahí quien ocupa puede ser también una captura **en vivo** (`holder.deferred: false`): descartarla la corta a mitad, y su siguiente paquete recibe un 409 `CAPTURE_DISCARDED`. `CAPTURE_OUT_OF_ORDER` no llega nunca a una captura en vivo: es del procesador (§7.6) y de la reserva de una grabación.

### 7.4 · Avisos

`onWarning` no es ruido, y **ésta es la lista completa** — no una selección. Un
aviso que no está documentado es un aviso que nadie mira. Dos cosas de cómo llegan:

- **Los avisos de duración salen por defecto** (`stepDurations: 'warn'`): `step.duration-below-min` y
  `step.duration-above-max` llegan sin que configures nada (§6).
- ⚠️ **Un `abort()` dentro de tu `onWarning`, mientras un `end()` está en curso, hace que ese `end()` resuelva sin
  haber enviado nada.** Pasa con cualquier aviso que sale con el step ya cerrado (los de duración, `frames.noPose`,
  `frames.noFeaturesMeta`). La sesión se aborta igual; lo que no hay es un error en ese `end()` que lo diga. Si tu
  `onWarning` puede abortar, no leas la resolución de ese `end()` como «step enviado». Un `end()` llamado desde
  `onWarning` recibe `E_STEP_SEQUENCE`.

**Subida de una grabación (`uploadRecording`)**

| `code` | Qué te está diciendo |
|---|---|
| `upload.not-persistent` | La grabación que empiezas a subir vive sólo en memoria (`RecordingResult.storage: 'memory'`): si la pestaña se cierra antes de que termine la subida, se pierde y no se puede reanudar. Pide a la persona que no cierre |
| `upload.release-failed` | La grabación se subió entera, pero no se pudo borrar su copia local. La resolución de `uploadRecording` lo dice también (`released: false`). La borra el barrido de 72 horas; hasta entonces `listPendingRecordings()` puede volver a listarla, y subirla otra vez termina al momento sin enviar nada (el receptor dice que ya está guardada y notificada, o contesta 410 si el backend ya la borró) |

**Arranque y configuración**

| `code` | Qué te está diciendo |
|---|---|
| `config.insecure-base-url` | La `baseUrl` no es `https:`. En producción eso manda biometría en claro |
| `contract.version` | El Engine anunció una versión de contrato distinta de 2. Lo que sigue puede no encajar |
| `target.inferred` | El SDK dedujo un identificador que no le diste explícitamente |
| `token.expiresAt` | Tu endpoint de token devolvió una caducidad que no se pudo usar (o venía en segundos, no en ms) |
| `token.missing` | Creaste el cliente sin `getToken` y con una `baseUrl` absoluta que **no es el origen de la página** (o sin origen de página con el que compararla): ninguna petición llevará `Authorization`. Sólo está bien detrás de un proxy que ponga su propio token (el de `@neurologyca/capture-server`); el Engine directo contesta 401 a todo. Apunta `baseUrl` a tu proxy (p. ej. `/engine`) o pasa `getToken`. No sale con `credentials: 'include'`, que declara tu proxy en otro origen (§2.3). Sale una vez, al crear el cliente |
| `quality-watch.close-failed` | Sólo de `client.watchQuality()`, cuando falla su arranque y cerrar la vigilancia también falla (un fallo del SDK): el mensaje lleva el de ese segundo error. La llamada sigue rechazando con el error del propio arranque, que es el que hay que atender. Una vez por arranque fallido |

**Estado de la inscripción**

| `code` | Qué te está diciendo |
|---|---|
| `position.completed` | Esa posición ya estaba completada para esta inscripción |
| `session.unknown-state` | Hay un intento en un estado que este SDK no reconoce. **Se trata como abierto y se rechaza capturar** — si el estado es terminal de verdad, repórtalo |
| `analysis.out-of-token-scope` | Un token de captura (`captureToken` de `capture-server`) no puede llamar a `/analyze*`. Por defecto la interpretación llega igual, por el stream del Engine; este aviso sale sólo si ese aviso no llega a tiempo y la recuperación por `/analyze` da 403 (o con `interpretation: 'stream'`, donde el último `Final` no le pidió nada al Engine: entonces no se produjo interpretación, y el aviso dice que uses `'engine'` con un token de captura). Lo mismo en una repetición con `awaitInterpretation: true` (el valor por defecto); el procesador que espera la interpretación repite con `awaitInterpretation: false` y no llama a `/analyze*`, así que en él no sale. La interpretación la pidió el último `Final` y la hace el Engine por su cuenta; léela con `client.analyze()` y tu credencial cuando el trabajo acabe `succeeded` con `interpretation: 'ready'` (§5.1, «La interpretación de una grabación procesada»). Con un token de captura la sesión acaba `complete` con sus resultados. También sale cuando tu proxy le cierra `/analyze` al token (`E_ROUTE_CLOSED`, `participant: true`), con otro mensaje: ese proxy no deja que la página pida una interpretación (ningún paquete se la pide al Engine) y cierra también `/results`, así que la sesión acaba `timeout` tras `E_RESULTS_FORBIDDEN`; el mensaje dice que captures con `triggerAnalysis: false` y `results: 'skip'` (§3.7) |
| `interpretation.sse-timeout` | El aviso de fin de interpretación del Engine no llegó en el plazo (`analyzeTimeoutMs`, o 120 s si el stream nunca se conectó) y se leyó la guardada con `POST /analyze`. Nombra la causa: un stream que nunca conectó, uno que se cortó durante la espera (`SessionReport.streamDropsDuringWait`) —revisa que tu proxy reenvía `/stream/{userProtocolId}`— o un Engine más lento que `analyzeTimeoutMs` |
| `analysis.in-progress` | `POST /analyze` respondió `202` con `ANALYSIS_IN_PROGRESS`: el Engine todavía está generando la interpretación de esta sesión. `stop()` espera lo que pide el Engine (30 s si no lo dice) y vuelve a preguntar, dentro de `analyzeTimeoutMs`. Sale una vez por cada `202` |
| `analysis.regenerated` | `POST /analyze` respondió `from_cache: false`: generó una interpretación nueva porque la del `Final` no estaba guardada. Puede haberse cobrado dos veces |
| `protocol.not-interpreted` | El Engine dice que el protocolo no se interpreta (`interpreted: false`, Measurement): no se envía taxonomía ni se pide análisis, aunque pasaras `triggerAnalysis: true` o una `taxonomy` en la captura. Una vez por captura, en vivo y al grabar. `interpretation` será `null`: es lo esperado |
| `baseline.warning` | El usuario no tiene baseline, o la tiene caducada |
| `baseline.framesLost` | Sólo desde `client.captureBaseline()` (§3.3, «El baseline, antes de cualquier sesión»). Un lote de frames se mandó y el servidor confirmó **menos** de los que llevaba: el resto no está en el baseline y **nada los reintenta**. El Engine puede insertar la mitad de un lote y fallar a media transacción, y ese recuento cuenta igual como «recibido» aunque falten frames dentro |
| `context.failed` | Falló `POST /context` o `PATCH /query`. ⚠️ Si la sesión ya se había creado, **el par puede quedar sucio**. Con un 409 `POSITION_RESERVED` el texto es otro y lo contrario: el Engine no creó ni cerró nada, el par no está sucio y **no hay que invalidarlo**, porque se cerraría el intento de quien ocupa la posición (§7.3) |
| `conflict.unknown-reason` | El Engine devolvió un 409 con un `reason` que este SDK no conoce. El error llega igual, con el motivo **crudo**: no se pierde nada, pero conviene mirarlo |
| `conflict.ambiguous-goto` | El 409 traía `nextPosition` **y** `goTo` con valores distintos. Se toma `nextPosition`, que es el nombre que manda el Engine |
| `conflict.earliestAt-assumed-utc` | El 409 traía `earliestAt` **sin designador de zona** (ni `Z` ni `±hh:mm`). Se ha leído como UTC, en vez de como hora local, que es lo que `new Date()` habría hecho por defecto. Si lo ves, repórtalo |

**Durante la captura**

| `code` | Qué te está diciendo |
|---|---|
| `frames.landmarkCount` | Llegaron frames con un número de landmarks distinto del esperado |
| `frames.noPose` | En el baseline, se enviaron frames con cara sin `headPose`; en una captura, se descartaron frames por venir sin él |
| `frames.malformed` | No se enviaron frames del baseline: sus landmarks y blendshapes no eran ni una cara (478 y 52) ni sin cara (los dos vacíos) — uno vacío y el otro no, o un recuento erróneo como 468 + 52 |
| `frames.noFeaturesMeta` | Llegaron frames de kodec sin `featuresMeta` (el bloque que dice cómo leer los landmarks). **No se descartan** — el Engine los acepta con 202 —, pero sin ese bloque no puede calcular `arousal`, y el análisis falla cuatro pasos después, en `/analyze`. Cuando pasa, casi siempre falla el step 1 completo |
| `backpressure` | Se tiraron frames del búfer: el envío no sigue el ritmo de la captura |
| `step.duration-below-min` | Con `stepDurations: 'warn'` (el defecto). El step duró menos que el `minTimeSeconds` del Engine (con 250 ms de tolerancia): un `end()` temprano, o un `run({ durationMs })` corto. El step se cerró igual; los datos de un step demasiado corto llegan al servicio de interpretación. Lleva `stepOrder`. Con `'enforce'` es el error `E_STEP_DURATION` (§7.2) |
| `step.duration-above-max` | Al cerrar con `end()`, en los dos modos de `stepDurations`; con `run({ durationMs })`, sólo con `'warn'` (con `'enforce'`, ese `run()` rechaza con `E_STEP_DURATION` antes de abrir). El step duró más que el `maxTimeSeconds` del Engine (con 250 ms de tolerancia). Cerrar el step es tuyo: el SDK no lo cierra, sólo lo dice. `session.stepTiming()` da `remainingMs` para cerrarlo a tiempo. Lleva `stepOrder` |
| `step.media-undeclared` | El step tiene más de un media, no es cíclico y no se declaró cuál se mostró: el Engine no sabrá contra qué pregunta midió. El mensaje lista los pids posibles. Se arregla con `step(n).start({ mediaPid })` (§3.4, «Decir qué media se mostró») |
| `session.restarted-over-open` | El par tenía un intento todavía en `sending`. Si es una captura en vivo, el Engine reutiliza su sesión para el `/context` y la cierra con el primer paquete de esta captura: **ese intento se pierde**. El contexto de la posición sí se conserva: el Engine lo arrastra a la sesión nueva. Si es una **grabación** con la reserva vigente (una reserva, o una grabación enviándose), el Engine la protege: el `/context` contesta `POSITION_RESERVED` y no cierra nada, salvo que la persona confirme y repitas con `discardPending: true` (§7.3). Un intento ya caducado, sea grabación o no, lo cierra el Engine en el `/context`. También sobre un intento en `processing` de otra captura, con su propio mensaje: un intento en vivo lo cierra el primer paquete de esta captura; uno completo que se está calculando se conserva, y esta captura termina con `E_CONFLICT` `ATTEMPT_COMPLETE`; una grabación que se está procesando da `POSITION_RESERVED` en el `/context` (§3.4, «Recargar la página»). Sobre cualquier intento abierto, en `sending` o el de otra captura en `processing`, todo `/cancel` de esta captura lleva su `captureId` y no cierra el intento anterior (la misma sección). |
| `abort.too-late` | Se pidió abortar cuando el último `Final` ya se había aceptado: la sesión se completa en el servidor y la interpretación ya está facturada — salvo que la captura se hiciera con `triggerAnalysis: false`, y entonces el mensaje lo dice: no se llama al servicio de interpretación. **No se cancela la posición**, porque no hay nada abierto que cancelar |
| `abort.final-in-flight` | Se pidió abortar con el último `Final` todavía en la red. **No se cancela**, a propósito: el `fetch` del SDK se abortó, así que nadie puede decir si el servidor llegó a aceptarlo, y cancelar una captura que sí llegó la destruiría — con el análisis ya facturado, salvo que se capturara con `triggerAnalysis: false`. Si no llegó, la posición queda bloqueada hasta el barrido del Engine |

**Transcripción** — leer en este orden

| `code` | Qué te está diciendo |
|---|---|
| `stt` | No se pudo arrancar la transcripción. **Mira `blocker`** (§7.5): de los cinco motivos sólo `'video-cost-veto'` tiene una salida hecha para él, y `'ladder-exhausted'` una destructiva. Con `reason: 'timeout'` en vez de `blocker` no es la puerta: venció `startup.timeouts.speech.totalMs` y la captura sigue sin voz (§3.6). Los dos traen `messageKey` y `userMessage` |
| `startup.stalled` | Una carga de kodec no avanza: `stage: 'speech'` (la voz, `startup.timeouts.speech.stallMs` sin un byte nuevo) o `stage: 'face-model'` (lo visual, `vision.stallMs`), con `subStage`, la sub-etapa atascada. No corta nada: con la voz, la persona puede esperar, cancelar o seguir sin voz; con lo visual, esperar, cancelar o recargar (§3.6). Uno por atasco, con `messageKey` y `userMessage`; ninguno con `stallMs: null` |
| `stt.autodetect` | ⚠️ **El idioma NO está fijado.** Sobre enunciados cortos Whisper predice inglés y devuelve el texto **traducido**, bien puntuado y equivocado. Nada falla. Fija `TranscribeConfig.language` |
| `stt.mainThread` | ⚠️ **La inferencia corre en el hilo principal**, así que cada intervención DETIENE el vídeo mientras dura — de 5,4 a 18,4 s. Llega en **dos** casos: el worker no arrancó (mira `workerBlockedByCsp` y `workerFailedBecause`), o **arrancó y se murió a media sesión** — y en ese segundo caso los dos campos vienen vacíos, porque sólo se rellenan si falla el arranque. El mensaje distingue cuál. Cuando la puerta abrió sólo por `allowWasmWorker` (WASM, sin WebGPU), un worker que no arranca ya no cae al hilo principal: no hay transcripción (`transcriptionLoad.reason: 'needs-worker'`, `codec.error` con `wasm-needs-worker`); con WebGPU, o con un módulo `transformers` inyectado sin `transformersUrl`, la caída sigue. En esa ruta, parar una captura o soltar los modelos libera la memoria de GPU de la voz en cuanto acaba la inferencia en curso (con `keepPrepared`, lo conservado sigue cargado hasta `client.release()`); la memoria de la propia página no se devuelve hasta cerrar la pestaña, aunque no crece de una captura a otra: en un portátil con GPU integrada AMD la página se queda en unos 0,9 GB tras soltar los modelos, frente a unos 0,2 GB con worker |
| `stt.cut` | La transcripción se cortó **a mitad de sesión**. El texto que recibas está incompleto |
| `stt.silent` | No salió texto. Empieza por `transcription.vad` del `SessionReport`: el VAD descarta antes que el modelo |
| `stt.discarded` | ⚠️ **Se tiró habla de un step.** Uno por cada step afectado, con su `stepOrder`, en cuanto se le atribuye el **primer** `transcript-discarded` (por sus marcas de tiempo, con kodec ≥ 4.1.3; ver «Cómo se atribuye» en §3.4). Salta con el primero y no al cerrar el step porque los descartes llegan después de la inferencia y siguen llegando con el step ya cerrado, incluso tras el último: no hay un momento en que el total sea definitivo. Por eso `cut` lleva sólo el descarte que lo disparó, `{ reason, spokenMs }` —`spokenMs` es el audio del anti-atasco cuando `reason` es `'anti-stuck'`, `null` si kodec no lo dijo—, nunca texto; los totales están en `stepsTranscription[].discarded` y `discardedMs` del `SessionReport`. El anti-atasco también lo dispara para su step, **y además** `stt.speechDiscarded`: éste dice qué steps perdieron habla, aquél que el anti-atasco saltó en la sesión. kodec ≥ 4.1.3 reintenta por mitades los cortes de 15 s de confianza baja antes de tirarlos (`retriedSplit`, `recoveredMs`), así que lo que dispara este aviso es lo que ni partido en dos se salvó. Caso límite, solo con el reloj desviado: un descarte con hora puede caer en un step **no transcrito**. Entonces el aviso salta con ese `stepOrder` y el informe da `null` en ese step, así que la cuenta no aparece allí |
| `stt.speechDiscarded` | ⚠️ **Se perdió habla real y la transcripción parece completa.** El VAD de kodec corta a la fuerza cada 15 s de voz sin pausa y, al **tercer** corte seguido, da ese tramo por ruido continuo y lo **descarta** antes del modelo. Desde kodec 4.1.2, un corte cuya ventana tiene sonoridad de voz no cuenta. Si salta, es ruido continuo sin voz, o `vad.minVoicedRatio: 0`, o un `vad.frameMs` tan corto que kodec apaga esa puerta solo (los dos devuelven el comportamiento viejo). Una vez por sesión —y cada tramo descartado dispara además `stt.discarded` para su step, una vez por step—; `cut` lleva sólo `{ reason, discardedAudioMs }`, nunca texto. **No hay nada que reintentar**. Cuánto se perdió lo dicen `transcription.discardedAntiStuck` y `transcription.discardedAntiStuckMs` del `SessionReport`, junto a `vad.discardedNoise` |
| `capture.throttled` | La tasa de fotogramas que mide kodec cayó a ≤25 % de la **propia** de esta sesión durante 3 ventanas seguidas, con un step abierto (una vez por step). Causa típica: pestaña oculta o ventana tapada que el navegador ya no compone. Cruza con `SessionReport.hiddenMs` |
| `source.ended` | La fuente `video` o `stream` **terminó** (el `ended` del `<video>`, o la pista del fichero) **con un step abierto**, con su `stepOrder`. Con `run()` el step ya cerró con sus frames; con `start()`/`end()` llama a `end()`. Ningún step posterior se puede capturar (§3.4, «Capturar desde un fichero de vídeo», puntos 3 y 6). En el modo grabación sale igual, sin `stepOrder`: el step abierto termina en ese instante y no se abre otro («Grabar un vídeo o un stream, sin cámara»). No es un error |
| `codec.error` | kodec lanzó un error. Contado por el SDK, porque un fallo dentro del worker no mueve ningún contador de kodec. `no-audio-track` sale en toda sesión sin transcripción y es informativo (ver debajo de la tabla) |
| `transcribeSteps.unknownType` | Declaraste `transcribeSteps` con algún tipo de step que **no existe en el plan de esta sesión** — la típica errata. Nombra el tipo que no casó y los que sí trae el plan. Los tipos que sí casan **se siguen transcribiendo**; el nombre desconocido simplemente no hace nada |
| `transcribeSteps.noMatch` | ⚠️ **Ninguno** de los tipos de `transcribeSteps` existe en el plan: ningún step de la sesión se transcribirá |
| `transcription.off-on-voice-step` | Captura en vivo con `transcribe` apagado y un plan con steps `expectsSpeech: 'yes'` (donde se espera que la persona hable). Nombra sus tipos: esa voz no se transcribirá. Un `transcribe` encendido pero sin reconocedor (ninguno configurado, o vetado en el dispositivo) no avisa aquí |
| `transcribeSteps.excludes-voice-step` | `transcribe` está encendido pero `transcribeSteps` deja fuera un step `expectsSpeech: 'yes'`. Nombra sus tipos. `'any'`, `'no'` y `null` no avisan. Un `transcribeSteps` que no coincide con nada da este y además `transcribeSteps.noMatch`: una causa, dos avisos |
| `transcribeSteps.empty` | Declaraste `transcribeSteps: []` **en la configuración**: **ningún step de esta sesión transcribe, a propósito o no**. No es un error — puede ser justo lo que querías — pero queda constancia, porque el síntoma es idéntico al de una sala vacía |
| `transcribeSteps.malformed` | `transcribeSteps` no es un array — típicamente una cadena suelta llegada de un `neuro.config.json` sin tipar. Se trata como AUSENTE (todos los steps transcriben) en vez de reventar o apagar la sesión en silencio |
| `transcribeSteps.noGate` | Declaraste `transcribeSteps`, pero tu `SttProvider` (vía `makeStt`) **no implementa `pause()` o `resume()`** — la interfaz los marca opcionales. Sin `pause()` transcribe TODOS los steps, incluido el que dejaste fuera a propósito; sin `resume()`, ninguno (la sesión sale muda) |
| `transcribeSteps.noTranscribe` | Declaraste `transcribeSteps` con `transcribe` apagado: no hay reconocedor que gatear, así que la opción no hace absolutamente nada hasta que también enciendas `transcribe` |

**Resultados y análisis**

| `code` | Qué te está diciendo |
|---|---|
| `hci.warning` | El Engine avisó sobre un HCI concreto (viene en `hci`) (obsoleto: el Engine dejó de mandarlo en su entorno de desarrollo; se sigue entregando mientras llegue) |
| `hci.coverage` | Cobertura de HCIs por debajo de lo esperado |
| `quality.warning` | **La señal de degradación temprana** por la que existe el stream: el Engine dice que la calidad de lo que le llega no da |
| `kpi.aggregate_only` | Sólo hay agregados; no llegaron los resultados en bruto |
| `analysis.degraded` | El análisis salió, pero degradado |
| `lite.complete` | Terminó un análisis *lite*; **la interpretación canónica sigue pendiente** |
| `audience.not-applied` | La audiencia pedida no se aplicó |
| `analyze.progress` | **Obsoleto: sólo con `interpretation: 'stream'` y sin `onProgress`.** Avanza `POST /analyze/stream`. `message` nombra la fase: `analyze/stream: triage`, `emotional`, `ps`, `scientific`, `synthesis` o `done`. Con `onProgress({ phase, route })` en el cliente las fases llegan por ahí y no por `onWarning`. La narrativa llega en `onInterpretation` en cuanto se ve `synthesis`; `done` (con `structured`/`metadata`, por `onInterpretationDetails`) puede llegar después de que la sesión haya terminado |
| `correlation.replaced` | ⚠️ El Engine **sustituyó** el `X-Correlation-Id` que mandaste por uno propio, en silencio (un id fuera de su alfabeto no se rechaza: se cambia por un GUID nuevo y responde 200). `message` trae los dos valores, el que mandaste y el que contestó. Este SDK ya valida `correlationId` al construir el cliente contra `[A-Za-z0-9._:-]`, así que un carácter fuera de ese alfabeto no debería llegar nunca desde aquí — pero hay **dos** causas posibles, y la primera es mucho más probable que la segunda: **(1)** tu propio proxy — ver §2.9 — reenvía la cabecera de VUELTA al navegador pero no la reenvía de IDA hacia el Engine (o al revés): son dos cambios separados en el mismo proxy, y media configuración es lo más normal del mundo — en ese caso lo que ves aquí no es una sustitución del Engine, es tu proxy generando o perdiendo la cabecera por su cuenta. **(2)** el Engine cambió su propio alfabeto aceptado. Descarta la (1) primero: compara la cabecera saliente real (pestaña de red, en tu proxy) con la que declaraste antes de sospechar del Engine |

**El stream**

| `code` | Qué te está diciendo |
|---|---|
| `stream.unavailable` | No se pudo abrir `/stream/{up}` tras varios intentos. **Se captura en modo degradado**: no habrá detección temprana de fallos |
| `stream.unknown-event` | El stream emitió un evento que esta versión del SDK no maneja |
| `stream.session-abandoned` | El Engine cerró por inactividad un intento de esta inscripción: una sesión en vivo, o la **reserva de una grabación** que caducó (sin aviso de fin, dura lo que la mecánica más 5 minutos; con él, 72 horas). **No es un error de la persona**, y no tiene por qué ser de esta captura: el stream es por inscripción y el aviso dice qué mecánica. Si fuera la sesión de esta misma captura, el siguiente paquete ya recibiría `SESSION_ABANDONED` (§7.1). |
| `transport.rate-limited` | Con un **token de captura** (el `captureToken` de `capture-server`, o uno que mintió tu backend): el Engine limita las peticiones de cada captura por minuto y contestó 429 `CAPTURE_TOKEN_RATE_LIMIT`. No procesó nada, así que el SDK **espera** lo que diga `Retry-After` (60 s si no viene) y manda **la misma petición** otra vez, en el mismo orden; un `Final` también. Esa espera no cuenta en los 30 s de un paquete. El SDK no espera más de 2 minutos de una vez ni más de 5 veces seguidas la misma petición: pasado eso, el 429 llega como fallo. El cancelar de `abort()` no espera (dejaría la cámara encendida hasta un minuto): se informa con ese `reason` como cualquier cancelación fallida. `message` nombra la ruta y la espera. Con el token normal de tu tenant no hay límite y no sale |

**Modo grabación**

| `code` | Qué te está diciendo |
|---|---|
| `recording.rotate-to-portrait` | El móvil o la tableta está en apaisado al empezar. La cámara **no se abre** hasta que se ponga en vertical (en móvil y tableta sólo se graba en vertical). En escritorio y portátil no sale nunca: allí se graba apaisado. Pedir el giro a la persona es cosa de tu interfaz |
| `recording.orientation-changed` | El móvil o la tableta se giró durante la grabación (en escritorio, redimensionar la ventana no cuenta). No se para: queda declarado en `manifest.orientationChanges` y el procesador decide con el manifiesto. No hay nada que hacer en el momento |
| `recording.storage-memory` | No hay IndexedDB (¿modo privado?) y la grabación se guarda en memoria. Avisa a la persona de que no cierre la pestaña: si se cierra, la grabación se pierde |
| `recording.storage-blocked` | La base de grabaciones de este navegador no se pudo abrir antes de empezar (casi siempre, otra pestaña de este sitio la tiene abierta y no deja actualizarla). La grabación sigue, en memoria: si se cierra la pestaña se pierde, y `listPendingRecordings()` no la encontrará. Pide a la persona que cierre las otras pestañas del sitio |
| `recording.not-resumable` | La grabación se entregó, pero no se pudo escribir su fila en IndexedDB (cuota o plazo): si la pestaña se cierra antes de subirla, `listPendingRecordings()` puede no encontrarla. Si fue por plazo, la fila puede llegar a escribirse después y la grabación aparecer en la lista. Súbela antes de cerrar |
| `recording.release-failed` | No se liberó la reserva de la posición al abortar o perder una grabación: o no se pudo comprobar quién ocupa la posición (falló `GET .../sessions`, y el SDK prefiere **no** liberar antes que cerrar a ciegas otra captura), o falló el propio `cancelSession`. La grabación se descarta igual y `abort()` termina igual. La reserva queda viva hasta que caduque (`reserved_until`: 72 h después del aviso de fin; si el aviso no llegó, lo que duren los steps más 5 minutos, o 30 si alguno no declara duración). Otra captura no la sustituye: recibe `POSITION_RESERVED`, y sólo `discardPending`, tras confirmar la persona, la cierra. `message` nombra el par y la causa. Si el `abort()` llegó con el aviso de fin en vuelo, la liberación se hace después de ese aviso (como mucho tu `requestTimeoutMs`, 15 s por defecto, más 1 s, contados desde el `abort()`), así que este aviso puede llegar **después** de que `abort()` haya terminado |
| `recording.release-skipped` | Al abortar o perder una grabación con `recording.reserve`, el SDK **no** liberó la reserva porque ya no era suya: `GET .../sessions` no muestra nada abierto en la posición (la reserva ya caducó o se cerró), o lo abierto es **otra captura** (otro `captureId`, o ninguno). El Engine libera por posición, no por `captureId`, así que liberar habría cerrado esa otra captura. No hace falta ninguna red colgada: una grabación no manda nada mientras graba, y sin aviso de fin su reserva caduca a lo que duren los steps más 5 minutos; si la persona se alarga y entretanto empieza la misma posición en otro dispositivo o en otra pestaña, esa captura ocupa la posición. `message` nombra el par y, si la hay, la captura que la ocupa. No hay nada que hacer: la grabación ya se descartó. **Residuo:** comprobar y liberar son dos peticiones; si la reserva caducara y otra captura abriera la posición justo entre las dos, la liberación la cerraría. Es una ventana de una petición, pequeña pero no cero |
| `recording.clock-skew-unknown` | Con `recording.reserve`: el servidor no mandó cabecera `Date`, así que la reserva y su aviso de fin llevan la hora del móvil sin corregir. Un móvil más de 5 minutos adelantado recibe un 400; uno atrasado puede recibir `CAPTURE_OUT_OF_ORDER`. Revisa que tu proxy deje pasar `Date` |
| `recording.end-notice-failed` | Con `recording.reserve`: no se pudo avisar al Engine de que la grabación terminó. **La grabación se entrega igual.** Cuatro causas: un fallo de red o un 4xx/5xx; más de 10 s sin respuesta; un fin anterior al `capturedAt` de la reserva (el reloj del móvil saltó atrás durante la grabación: el SDK **no** manda el aviso, por decisión propia, y el mensaje nombra los dos instantes); y un 409 `POSITION_RESERVED`, con su propio texto. En las tres primeras, la reserva puede caducar antes (lo que dure la mecánica más 5 minutos, o 30) en vez de a las 72 horas: si el aviso sólo tardó, aún puede llegar y alargarla; el `/context` del procesador registra el fin cuando procese. Si procesas tarde y la reserva ya caducó, la posición pudo quedar libre para otra captura. Con **409 `POSITION_RESERVED`** eso ya pasó: la reserva caducó durante la grabación y **otra captura ocupa la posición**. La grabación no se podrá procesar mientras esa captura ocupe la posición, ni nunca si la completa (`POSITION_ALREADY_COMPLETED`) |
| `recording.capture-discarded` | Con `recording.reserve`: el Engine contestó al aviso de fin que **esta grabación fue descartada** (alguien confirmó empezar de nuevo esa posición). La grabación se entrega igual, pero procesarla dará `E_CAPTURE_DISCARDED`: no hace falta subirla, se puede borrar |
| `recording.pending-unreadable` | `listPendingRecordings()` no pudo leer una grabación pendiente ahora (sus trozos no suman el tamaño de su fila, el ensamblado falló o no contestó a tiempo) y la **saltó sin borrar nada**; el aviso lleva su `captureId`. Si lo que falló fue el listado entero, la lista sale vacía y el aviso no trae `captureId`. Puede ser pasajero (otra pestaña la está escribiendo o la borró). Se conserva, no se borra, y caduca a las 72 horas. Graba de nuevo con un `captureId` nuevo (`abandonUpload` no toca nada local) |
| `recording.sweep-skipped` | No se pudieron borrar las grabaciones caducadas (más de 72 horas) de visitas anteriores: IndexedDB falló o no respondió a tiempo. Se intenta en cuatro momentos: al crear un cliente en modo grabación, al empezar una grabación, después de cada `release()` y antes de cada `listPendingRecordings()`. No impide grabar ni hace fallar `release()`: se reintenta en el siguiente de esos momentos. Si se repite, el almacenamiento del navegador está dando problemas |
| `recording.option-ignored` | Creaste el cliente con `mode: 'record'` y le pasaste opciones que sólo usa la captura en vivo (`transcribe`, `transcribeSteps`, `query`, `sleepBand`, `outcomeDeadlineMs`, `correlationId`, `makeStt` y los callbacks del vivo: `onStatus`, `onResult`, `onInterpretation`, `onInterpretationDetails`, `onTranscript`, `onLive`, `onSignals`, `onLandmarks`). Una grabación no las lee: no carga modelos, no transcribe y no manda frames ni estados durante la captura. Sale **una vez**, al crear el cliente, y `message` las nombra todas. `fps`, `batchMs`, `models`, `channels`, `kodec`, `onReport` y `onCodecEvent` también se nombran, marcadas como «still read by captureBaseline»: la grabación no las usa, pero `captureBaseline()` sí, también en este modo. Es un aviso y no un error a propósito, para que puedas alternar `mode` sobre una misma configuración. En `createRecordingClient` el mismo aviso nombra `startup.timeouts.vision` y `startup.timeouts.speech`: una grabación no carga modelos, así que no hacen nada (`startup.timeouts.gateMs` sí se lee) |
| `recording.audio-lost` | El micrófono se desconectó o dejó de dar sonido (no hay pista de audio, o terminó). **La grabación sigue**, sin sonido desde ese momento, y se entrega igual: el hueco queda declarado en `manifest.audioGaps` (un micrófono silenciado y recuperado también se declara ahí, sin aviso). Dile a la persona que vuelva a conectar el micrófono; qué hacer con la grabación lo decide el procesador. Con una fuente `stream` el mensaje nombra la pista de audio del stream, no un micrófono; con un `<video>`, que su banda sonora termine es el fin del fichero: sale `source.ended` y no este aviso (el hueco se sigue declarando) |
| `recording.fps-high` | Sólo con `{ type: 'stream' }`. El vídeo del stream no se pudo limitar a 30 fps (o al `recording.maxFps` que hayas dado): el navegador rechazó la restricción, o la pista sigue dando más. **La grabación sigue** tal cual. El procesador reproduce cada fotograma del fichero, así que el Engine tardará más en proporción (a ~120 fps, unas cuatro veces más). Entrega un stream a 30 fps o menos, por ejemplo `canvas.captureStream(30)` |
| `recording.audio-muted` | El micrófono dejó de dar sonido (pista silenciada: otra aplicación lo tomó, o el sistema lo cortó) pero sigue conectado. Una vez por hueco. **La grabación sigue** y el hueco se declara en `manifest.audioGaps`. Dile a la persona que revise el micrófono; si vuelve, el hueco se cierra solo. El mensaje nombra la fuente real (`stream` o `<video>`), y con un `<video>` no sale cuando el silencio es el fin del fichero |
| `recording.video-muted` | La cámara dejó de dar imagen (pista silenciada: otra aplicación la tomó, o el sistema la suspendió) pero no se cerró. Una vez por hueco. **La grabación sigue** y el hueco se declara en `manifest.videoGaps`; qué hacer con ese tramo lo decide el procesador. Si la pista de vídeo **termina**, en cambio, la grabación se pierde (`E_RECORDING_LOST`) |
| `recording.late-chunk-dropped` | Un trozo del grabador llegó **después** de la espera de trozos tardíos (`LATE_CHUNK_GRACE_MS`) y se descartó: no estará en la grabación ensamblada. Puede salir incluso después de que `result` se resolviera. Es el aviso que atribuye una cola perdida al final del fichero; no es fatal |
| `recording.video-ended-after-steps` | La pista de vídeo de la cámara **terminó** después del último step, durante el post-roll. No es una pérdida (todos los steps están completos y la grabación se entrega), pero la cola grabada es más corta de lo que dice `stopMediaMs`. No es fatal |
| `recording.callback-failed` | Tu `onRecording` lanzó una excepción. La grabación **se entregó igual**: está en `result`. El mensaje trae el error de tu callback |

**Repetición** (`@neurologyca/capture/replay`, experimental; los usa el procesador, no una página con persona)

| `code` | Qué te está diciendo |
|---|---|
| `replay.clock-skew-unknown` | Repetición: el manifiesto no trae `serverClockSkewMs`; `capturedAt` es el inicio de la grabación en el reloj del móvil, sin corregir (precisión peor que ~1 s). Un desfase medido de 0 no lo provoca: sólo su ausencia |
| `replay.own-attempt-cancelled` | Repetición: un procesado anterior de esta misma captura se cortó en `sending`; se canceló y se vuelve a abrir (`cancel` no descarta la grabación) |

⚠️ **Y uno que NO es del SDK y verás siempre:** kodec emite un `error` con `code: 'no-audio-track'`
en **toda** sesión sin transcripción. Es informativo —dice por qué las features de audio son cero,
no que algo se haya roto— y te llega como el aviso `codec.error` (`kodec raised "no-audio-track"`, una
vez por sesión) y en `SessionReport.codecErrors['no-audio-track']`. No lo trates como fallo ni lo mandes a
alertas.

### 7.5 · Cuando el aparato se queda sin transcripción

**El vídeo es el servicio garantizado; la transcripción es condicional.** Si transcribir le cuesta
el vídeo a un aparato, kodec apaga la transcripción y conserva la captura. Esa decisión no es
nuestra y no la revertimos por tu cuenta: es lo que evita que una sesión vuelva con un texto bonito
y unos landmarks inservibles.

Te enteras por dos sitios distintos, según cuándo pase:

| cuándo | llega como | qué mirar |
|---|---|---|
| **Antes de empezar** — el aparato ya venía vetado, o no puede | `onWarning({ code: 'stt' })` | `w.blocker` |
| **A mitad de sesión** — empezó bien y kodec midió que costaba el vídeo | `onWarning({ code: 'stt.cut' })` | `w.cut` |

#### `blocker`: cuál de los cinco, y cuáles tienen salida

```
'no-webgpu'           the browser offers no WebGPU
'ladder-exhausted'    an earlier load killed the tab here and no rung is left
'video-cost-veto'     transcribing was found to cost the video on this device
'no-memory-to-learn'  no localStorage: it cannot remember what it learns
'dtype-required'      you asked for an explicit `model` on WASM without saying the quantisation
```

⚠️ **Sólo `'video-cost-veto'` tiene una salida hecha para él.** `'no-webgpu'`, `'no-memory-to-learn'` y
`'dtype-required'` describen lo que el aparato o tu configuración no pueden hacer: ofrecer un botón de «reintentar
transcripción» en ellos es prometer algo que no va a ocurrir. `'ladder-exhausted'` tiene una salida destructiva, y
puede ser falso: tiene su propia sección más abajo.
Por eso el motivo viaja en un campo propio y no dentro del texto de `message` — para que puedas
ramificar sin buscar cadenas.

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

Con el `<script>` del CDN es lo mismo sin `import`:
`NeuroCapture.forgetTranscriptionVeto(NeuroCapture.kodec)`.

**Un veto provisional no bloquea una sesión que da vídeo.** Si el aparato quedó vetado en una sesión
que apenas daba vídeo (por debajo de 8 fps: una pestaña tapada, un equipo saturado), el veto se guarda
como provisional, y la primera sesión que demuestre que sí lo da y arranque la transcripción lo borra. Esa sesión espera hasta
~3 s, antes de arrancar la transcripción, a que kodec mida más de 8 fps (en un equipo sano, alrededor
de 1 s); las siguientes ya no tienen veto y no esperan nada. El veto borrado queda en el informe de esa
sesión, `SessionReport.transcriptionSetup.provisionalVetoLifted`, y es su único rastro. Si la captura
no pasa de 8 fps (tampoco si fijas `fps` en 8 o menos), el veto se aplica, sigue guardado y llega el
aviso de arriba.

#### ⚠️ Levantarlo borra una medida real

El veto no es una preferencia: es el resultado de haber medido, en **este** aparato, que transcribir
detiene el vídeo más de lo que la ventana del pulso aguanta. `forgetTranscriptionVeto()` tira esa
medida.

Por eso va **detrás de una acción explícita de una persona** — un botón que ella pulsa— y **nunca en
un arranque ni en un reintento automático**. Un desveto automático convierte el veto en un bucle:
vetar, olvidar, volver a vetar, y perder vídeo en cada vuelta.

Si sólo quieres mirar sin borrar, `readTranscriptionVeto(kodec)` te lo cuenta y no toca nada.

#### Lo que este veto **no** hace

No se caduca solo por tiempo. Se retira cuando algo demuestra que la situación cambió: cambia el
ejecutor, se actualiza el navegador, o —si se midió con la captura ya por debajo del suelo— una
sesión mide por encima. El tiempo no demuestra nada, así que no cuenta.

⚠️ **Y hoy no distingue con cuántos modelos se midió.** Un veto tomado con `hands` y `body`
encendidos también veta a la configuración por defecto, que es sólo cara. Si tu integración enciende
modelos opcionales para probar, ten en cuenta que lo que aprenda ahí lo paga después la barata.
Es un hueco conocido de kodec.

#### `'ladder-exhausted'`: una salida que lo borra todo

Normalmente significa lo que dice: una carga anterior del modelo de voz mató la pestaña en este aparato y en este
origen, y kodec no la vuelve a intentar. Esa marca es lo que evita que un aparato que se queda sin memoria pierda la
pestaña —y el vídeo con ella— en cada sesión.

⚠️ **Con kodec 5.0.0 podía ser falsa.** Si algo leía el estado de kodec mientras se cargaba el modelo de voz
(`learnedState()`, `safeConfiguration()`, `canTranscribe()`, `capabilities()`, otra copia del módulo de kodec en la
página, o el propio `start()` de kodec), la carga en curso se registraba como una muerte, y el aparato quedaba
`'ladder-exhausted'` en ese origen para siempre. Con este SDK hasta la 0.46.0 pasaba al arrancar una captura o un
baseline, o al llamar a `cacheStatus()`, `captureCacheStatus()` o `readTranscriptionVeto()`, mientras un `prepare()`
seguía cargando el modelo de voz. Desde kodec 5.0.1 ya no se registra (este paquete exige kodec 5.0.2), con un límite que kodec documenta: una pestaña
duplicada, una ventana abierta con `opener` y un iframe del mismo origen comparten la identidad de la pestaña, así que
leer el estado de kodec en una mientras otra carga el modelo de voz aún puede registrar una marca falsa. Y **una marca
ya registrada no se va sola**.

La única salida es `forgetMemoryLimit()` de kodec, a mano como `kodec.forgetMemoryLimit()`. El SDK nunca la llama, ni
tampoco `forgetTranscriptionVeto()`, porque no es la puerta estrecha: borra **todo** lo que kodec aprendió en este
aparato y en este origen, las marcas de la escalera de memoria y también un veto de coste de vídeo. Y no distingue una
marca falsa de una real: en un aparato que de verdad se queda sin memoria, la siguiente carga vuelve a matar la pestaña
una vez, y kodec vuelve a registrar la marca. Así que valen las reglas del veto, y más estrictas: sólo detrás de una
acción explícita de la persona, que sabe lo que hace, y **nunca en un arranque ni en un reintento automático**. Hecho
solo, en un aparato que muere de verdad, pierde la pestaña en cada sesión.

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

Con el `<script>` del CDN es lo mismo sin `import`: `NeuroCapture.kodec.forgetMemoryLimit()`. La siguiente captura
vuelve a intentar el modelo de voz.

### 7.6 · Errores de la repetición

Solo los ve quien procesa grabaciones con `replayRecording()` (cómo se usa: [§5.4](#54--el-conductor-por-dentro-neurologycacapturereplay)). Llegan como **rechazo** de esa promesa, nunca por
`onError`, todos heredan de `ReplayError` (y de `ProtocolUsageError`), y **el SDK no reintenta ninguno**.

| Clase / `code` | Cuándo | Qué hacer |
|---|---|---|
| `ManifestInvalidError` / `E_MANIFEST_INVALID` | El manifiesto no valida contra la duración decodificada, no deja pre-roll (su primer step empieza en el primer frame del fichero o antes), su fin (`recordingEndedAt`) quedaría antes de su inicio (`capturedAt`), o sus steps no son los del plan del Engine por orden y tipo; `problems` trae la lista | Rechazar el trabajo; la grabación no es procesable tal cual |
| `NoFacePrerollError` / `E_NO_FACE_PREROLL` | Ningún frame con pose en todo el pre-roll (tiempo de medio); no se abrió sesión. Si el mensaje dice que el pre-roll **no entregó ningún frame**, el primer frame ya caía en el step: nadie midió la cara | Rechazar el trabajo; en el segundo caso, revisar el decodificador y que `ptsMs` sea relativo al primer frame |
| `AlreadyProcessedError` / `E_ALREADY_PROCESSED` | Ese `captureId` ya está `completed` | No reintentar: los resultados existen; léelos con `admin.getResults(...)` |
| `OwnAttemptProcessingError` / `E_OWN_ATTEMPT_PROCESSING` | El intento propio está en `processing`: al menos un step terminó de enviarse; puede estar completo y calculándose, o cortado entre steps | Reintentar más tarde, no antes de ~6 min: pasados 300 s sin actividad el Engine pinta `abandoned` el intento cortado y la repetición lo reabre; si estaba completo, el reintento contesta `E_ALREADY_PROCESSED`. Más en §5.4, «Un `processing` propio» |
| `PositionBusyError` / `E_POSITION_BUSY` | Otro intento ocupa la posición, o el propio no se pudo cancelar. Con la reserva de posición, un `sending` ajeno lo contesta el Engine (409 `POSITION_RESERVED`) y el error trae `holder`; si no, `holder` es `null` | Reintentar más tarde si `holder.deferred === false` (una sesión en vivo acaba en minutos); con `holder` `null` no se sabe quién ocupa; nunca mandar `discardPending` |
| `FramesOutOfOrderError` / `E_FRAMES_OUT_OF_ORDER` | Los PTS no crecen estrictamente o son negativos | Revisar el demux (el remux es obligatorio) |
| `FrameRotatedError` / `E_FRAME_ROTATED` | Llega un `VideoFrame` con `rotation` o `flip` | Rotar antes de llamar |
| `FramesEndedEarlyError` / `E_FRAMES_ENDED_EARLY` | Se acaban los frames con un step abierto o sin empezar, dentro del pre-roll, o no llega ninguno | Revisar la decodificación. Si se acaban con la sesión ya abierta (en un step o entre dos), la sesión se aborta y la posición se cancela; si se acaban en el pre-roll o no llega ninguno, no se llegó a mandar el `/context`: la posición no se tomó |
| `KodecFailedError` / `E_KODEC` | kodec no arranca, el delegate fijado no sube o falla con un frame | Revisar GPU y URLs de modelos |
| `ReplayAbortedError` / `E_ABORTED` | La `signal` canceló | Mirar el aviso que lo acompaña. Sin ninguno de esos dos avisos, la posición se canceló (o no llegó a tomarse) y el trabajo se puede repetir. Con `abort.too-late` (el Engine ya había aceptado el último Final) o `abort.final-in-flight` (el último Final iba de camino), la posición **no** se canceló: en el primer caso los resultados llegarán; en el segundo, quizá. Qué significa cada respuesta de un reintento: §5.4, «Cancelar» |
| `CaptureDiscardedError` / `E_CAPTURE_DISCARDED` | 409 `CAPTURE_DISCARDED`: la persona descartó la grabación. Sólo con la reserva de posición | No reintentar; borrar el vídeo |
| `CaptureOutOfOrderError` / `E_CAPTURE_OUT_OF_ORDER` | 409 `CAPTURE_OUT_OF_ORDER`: ya hay una sesión posterior calculada. Sólo con la reserva de posición | No reintentar |
| `UserBlockedError` / `E_USER_BLOCKED` | 403 del Engine (distinguido solo por el estado), también al cancelar el intento propio en la comprobación previa | No reintentar |
| `UserGoneError` / `E_USER_GONE` | 404 del Engine: usuario o posición no encontrados (solo por el estado), también al cancelar el intento propio en la comprobación previa | No reintentar |
| `ReplayPipelineError` | Cualquier fallo de tubería del vivo (`E_UPLOAD_FAILED`, `E_STEP_LOST`, `E_RESULTS_TIMEOUT`…); su `code` es el del vivo y `error` el `ProtocolError` entero | Lo mismo que en vivo (§7.1) |

`E_EMPTY_STEP` (`EmptyStepError`), `E_UNKNOWN_OPTION` y `ProtocolConflictError` (los 409 de ventana y
`POSITION_ALREADY_COMPLETED`) llegan igual que en vivo. `E_UNKNOWN_OPTION` también rechaza, antes de ninguna llamada
de red, una entrada mal formada: por ejemplo, un segmento de la transcripción cuyo `text` no es texto o cuyos
`startMs`/`endMs` no son números finitos. Sin la reserva de posición, un 409 con `reason`
`POSITION_RESERVED`, `CAPTURE_DISCARDED` o `CAPTURE_OUT_OF_ORDER` llega como `ProtocolConflictError` con ese `reason` (y su `holder`, `captureId`, `capturedAt` o `latestAnalysedAt`);
y un `sending` ajeno no llega al Engine: es `E_POSITION_BUSY` en local, con `holder` `null`.

### 7.7 · Los códigos de la subida, del receptor, del proxy y del procesador

Los nombres se parecen: `E_UPLOAD_FAILED` es el envío de frames de la captura o de la repetición (§7.1, §7.6);
`E_UPLOAD_*` de `UploadRecordingError` es la subida del móvil (§4.3); los códigos HTTP del receptor y del proxy son las
respuestas de §2.7; los del procesador, §5.3.

| Origen | Dónde llega | Códigos |
|---|---|---|
| Subida del móvil | `UploadRecordingError.code` | `E_UPLOAD_NETWORK`, `E_UPLOAD_NOT_NOTIFIED`, `E_UPLOAD_AUTH`, `E_UPLOAD_REJECTED`, `E_UPLOAD_CONFLICT`, `E_UPLOAD_TOO_LARGE`, `E_UPLOAD_LOCAL_UNREADABLE`, `E_UPLOAD_PROTOCOL`, `E_UPLOAD_ABORTED` |
| Receptor (HTTP) | `{ error: { code } }` | `E_UNAUTHORIZED`, `E_FORBIDDEN`, `E_BAD_REQUEST`, `E_UPLOAD_GONE`, `E_BUSY`, `E_NOT_FOUND`, `E_MANIFEST_INVALID`, `E_CAPTURE_ID_CONFLICT`, `E_MANIFEST_MISMATCH`, `E_TOO_LARGE`, `E_UNSUPPORTED_MEDIA_TYPE`, `E_TOO_MANY_OPEN`, `E_BODY_TOO_LARGE`, `E_ALREADY_COMPLETE`, `E_OFFSET_MISMATCH`, `E_LENGTH_REQUIRED`, `E_PART_TOO_LARGE`, `E_SIZE_MISMATCH`, `E_NOTIFY_FAILED`, `E_METHOD_NOT_ALLOWED`, `E_INTERNAL`, `E_STORAGE`, `E_UPLOAD_CONFLICT`; y, en el vídeo (`mediaHandler`), `E_BAD_SIGNATURE`, `E_NOT_FOUND`, `E_METHOD_NOT_ALLOWED`, `E_INTERNAL`, `E_STORAGE` |
| Proxy (HTTP) | `{ error: { code } }` | `E_ROUTE_NOT_ALLOWED`, `E_METHOD_NOT_ALLOWED`, `E_FORBIDDEN`, `E_UNSUPPORTED_MEDIA_TYPE`, `E_BODY_TOO_LARGE`, `E_BAD_REQUEST`, `E_ENGINE`, `E_RATE_LIMITED`, `E_INTERNAL`; `E_ROUTE_CLOSED` (403, solo con `participant: true`: `results`, `analyze` y `analyze-stream` están cerradas); más el estado y el cuerpo del Engine tal cual |
| `tokenUrl` y webhook (HTTP) | `{ error: { code } }` | `tokenUrl`: `E_UNAUTHORIZED`, `E_BODY_TOO_LARGE`, `E_BAD_REQUEST`, `E_NOT_FOUND`, `E_RATE_LIMITED`, `E_ENGINE`, `E_METHOD_NOT_ALLOWED`, `E_INTERNAL`; webhook: `E_UNAUTHORIZED`, `E_BODY_TOO_LARGE`, `E_BAD_REQUEST`, `E_METHOD_NOT_ALLOWED`, `E_INTERNAL` |
| Adaptador de Node (`toNodeListener`) | `{ error: { code } }` | `E_BAD_REQUEST`, `E_INTERNAL`, `E_BODY_CONSUMED` (un analizador de cuerpo se lo comió antes, §2.1) |
| Métodos del receptor | excepción | `UploadBusyError` (`reason`: `'lease'`, `'reentrant'`, `'timeout'`), `UploadStateError` (`code`), `UploadStorageError` (`E_STORAGE`), `OnCompleteTimeoutError` |
| Cliente del procesador | `ProcessorError.code` | el `error.code` del procesador (§5.3), o `E_PROCESSOR_HTTP` / `E_PROCESSOR_PROTOCOL` |

Cada pieza responde exactamente esos códigos y ninguno más.

## 8 · Lo que hoy no hay

Dicho aquí para que nadie lo descubra a mitad de una integración:

- **No hay rotación de credenciales en los paquetes.** Ningún método rota la `apiKey`. Se hace fuera
  del SDK (la administración de credenciales del Engine, con una credencial `admin`).
- **Revocar una credencial no invalida los tokens ya acuñados.** La validación del JWT comprueba firma, emisor,
  audiencia y caducidad, y no vuelve a leer la credencial. Un token acuñado vale hasta que caduca: **60 minutos** por
  defecto (`expiresIn: 3600`). Bloquear a un usuario (`POST /users/{x}/block`) sí es inmediato: se lee de la base en
  cada petición y responde `403 USER_BLOCKED`.
- **No hay un token de «sólo captura».** Hay un único tipo de token (`token_use: "developer"`), y su
  alcance es el **scope de la credencial** que lo acuñó: `admin` o `read_all` (`read_all` por
  defecto). El scope se ve y se cambia desde la administración de credenciales del Engine. `POST /token` sólo acepta
  `{ apiKey }`, y no hay forma de atar el token a un usuario ni a una inscripción.
  - **Lo que un token `read_all` NO puede**: borrar, bloquear, desbloquear,
    inscribir (`POST /user-protocols`) ni leer el estado de usuarios **creados por otra credencial**
    (403 «…created with this credential»). Tampoco administrar credenciales.
    ⚠️ **Sobre los usuarios que creó SU credencial, sí puede todo eso**: borrarlos, bloquearlos,
    desbloquearlos e inscribirlos. Por eso la credencial que acuña los tokens
    del navegador no debe ser la que da de alta a los usuarios.
  - **Lo que SÍ puede, también con `read_all`**:
    - crear usuarios (`POST /users`);
    - modificar cualquier usuario del tenant (`PATCH /users/{x}`);
    - listar el directorio entero (`GET /users`, con nombres y `externalId`);
    - listar las credenciales del tenant (desde su administración de credenciales);
    - leer `/catalog/*`;
    - **capturar y analizar sobre cualquier `userProtocolId` del tenant**, incluido `/analyze` con
      `reAnalyze: true`. Las rutas de captura comprueban la propiedad por tenant, no por credencial.
  - **Qué hacer hoy: dos credenciales.**
    - Una `admin` para `@neurologyca/capture-server` (alta, inscripción, resultados).
    - Otra `read_all` sólo para acuñar los tokens del navegador, creada desde la administración de credenciales del Engine con `scope: "read_all"`.

    Eso recorta lo administrativo, pero **no** la captura, el análisis ni el directorio. Si tu
    navegador lo abre alguien en quien no confías (una persona que llega por un enlace), no basta: usa el proxy de
    `capture-server` (§2.1), con el que el navegador no tiene token.
- **No hay vuelta atrás de `DELETE /users`.** El Engine borra **físicamente**: sin cuerpo responde 400; con
  `{ confirm: <externalId> }` responde 200 con `{ deleted, tenantPid, counts }` y el usuario desaparece; repetirlo da
  404. `admin.deleteUser()` manda ese `confirm` por ti. No hay papelera: pide la confirmación en tu interfaz antes de
  llamar. Qué alcanza el borrado y qué no, en
  [`PRIVACY.es.md` §10](PRIVACY.es.md#10--derecho-de-supresión-delete-users-borra-de-verdad-y-no-tiene-vuelta-atrás).
- **No hay ruta para descubrir las audiencias** del servicio de interpretación: hay que conocer las etiquetas del
  tenant, y pedir una que no resuelve cae **en silencio** a la audiencia por defecto (el aviso
  `audience.not-applied` es la única señal).
- **Los canales extra de kodec** (pulse, audio, hands, body) se aceptan con 202 y **se descartan**.
- **Sin `POST /token/capture` en tu Engine no hay un token acotado a una captura** para el procesador: `tokenUrl`
  entrega el token de developer del tenant, que sirve para administrar. `authorize` decide si se emite (§5.2); qué
  puede hacer, no. Donde el Engine ofrece esa ruta, `captureToken` (§2.5) lo acota a la captura.
- **No hay adaptador de S3 ni de GCS publicado.** `UploadStorage` es la interfaz (§2.6): el adaptador lo escribes tú.
- **El modo grabación solo graba MP4/H.264**, porque el procesador no acepta otra cosa: un navegador que solo
  grabaría WebM —Firefox de escritorio— se niega al crear la sesión con `E_RECORDER_UNSUPPORTED`,
  antes de pedir nada (§4.5).
- **`flowMode: 'free'` no se ejecuta**: `captureProtocol` lanza `FlowUnsupportedError` (`E_FLOW_UNSUPPORTED`).
- **Las fases de un step cíclico no se conducen**: `describeStep` devuelve `phases` y `rounds` como datos, y la
  coreografía es tuya (§6).
- **No hay concepto de interrupción**: ni API, ni tipo, ni evento. Lo que hay es cerrar un step con `start`/`end`,
  `abort()` y, en grabación, los huecos declarados (§6).
- **`mechanic.instructions` no se lee**: `getPlan` no lo copia. La prosa de un step, cuando el Engine la da,
  viene en `delivery.instructions` (sin tipar; el SDK no la lee).
- **Measurement (`interpreted: false`) no pide nada tuyo en la captura** (§6): el SDK lo
  decide por `interpreted`. Lo que sigue siendo tuyo es el `taxonomy.contextId` de la configuración (obligatorio, aunque
  no se envíe), y `triggerAnalysis: false` sólo para un protocolo que sí se interpreta y no quieres analizar.
