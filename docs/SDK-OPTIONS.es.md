Español · [English](SDK-OPTIONS.md)

# `@neurologyca/capture` — referencia de opciones

Cada perilla que el paquete expone hoy, con **qué hace, su valor por defecto y qué cuesta
encenderla**. Esa tercera columna es la razón de ser de este documento: la mayoría de las opciones
de este SDK están apagadas porque encenderlas se paga en fotogramas por segundo, en megabytes que
descarga el dispositivo de quien está delante, o en un permiso del navegador que la persona ve.

> **Esto es Engine 2.0 y nada más.** El camino 1.5 se retiró entero y ninguno de sus símbolos existe
> ya en el paquete.

El elemento `<neuro-capture>` está retirado, y con él sus atributos: todo se configura en las opciones de los
clientes de abajo.

**Qué NO es este documento.** No es la guía de integración —eso es
[`INTEGRATION.es.md`](INTEGRATION.es.md), con la tabla de rutas del proxy y la de errores—, ni el resumen
del paquete —eso es el [`README`](../README.es.md)—. Aquí sólo están las opciones.

**Ausente no es cero.** En todo este SDK un campo que no se midió llega `null` o no llega; nunca `0`,
que se leería como «medido y perfecto». Lo mismo vale para las opciones: no ponerlas no es ponerlas
a cero — es dejar que decida el valor por defecto, que a veces es de kodec y no nuestro.

---

## 1 · `ProtocolClientConfig` — el cliente

`createProtocolClient(config)`. La interfaz declara **40 campos públicos**. La cuenta ya incluye
el modo grabación (§1.10: tres públicos, `mode`, `onRecording` y `recording`), `stepDurations` (§1.13), `keepPrepared` (§1.14), `qualityFlags` (§1.16) y las dos del arranque, `startup` y `onStartupStage` (§7.2).
Una clave que no es ninguna de ellas lanza `E_UNKNOWN_OPTION` al construir el cliente, igual que en
`createRecordingClient`; si es una opción de cada captura (`signal`, `captureId`…), el mensaje dice que va en
`captureProtocol`.

Ejemplo con casi todo puesto a la vez, para ver la forma:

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

### 1.1 · Origen y credencial

| Opción | Tipo | Por defecto | Qué hace y qué cuesta |
|---|---|---|---|
| `getToken` | `TokenProvider` | ausente | **Opcional**: detrás del proxy de `@neurologyca/capture-server` no se pasa, y entonces ninguna petición lleva `Authorization` (el proxy pone su token) y un 401 es definitivo. Sin él y con una `baseUrl` absoluta que no es el origen de la página (o sin origen de página con el que compararla), sale el aviso `token.missing`. Si lo pasas, devuelve `{ token, expiresAt? }`. `expiresAt` va en **milisegundos epoch**; si le pasas los segundos de `expiresIn`, el SDK descarta el valor, emite `onWarning({ code: 'token.expiresAt' })` y cachea el token sin caducidad. `urlTokenProvider(url)` es la implementación empaquetada y llama con **`GET`**; `urlTokenProvider(url, { method: 'POST' })` para el otro verbo; `{ timeoutMs }` (por defecto 15 000) acota la espera a un endpoint colgado |
| `baseUrl` | `string` | del `tenant` | Base del Engine. Casi siempre una ruta relativa a tu proxy (`'/engine'`), no el host del Engine. **Gana sobre `tenant.engineBaseUrl`.** Un `http://` absoluto que no sea `localhost`/`127.0.0.1` produce `onWarning({ code: 'config.insecure-base-url' })`: sería biometría en claro. Una ruta relativa nunca se marca, porque hereda el esquema de la página. Una base con credenciales (`https://user:password@…`) hace lanzar al constructor un `TypeError` que no repite la URL: el navegador nunca la acepta y su error la copiaría entera a tus logs |
| `tenant` | `TenantConfig` | ausente | El `neuro.config.json` del tenant, ya validado por `defineTenantConfig()`. Aporta `engineBaseUrl`, `taxonomy`, `batchMs`, `fps`, `transcribe` y `transcribeSteps` de una vez. **Nunca lleva credenciales** (§2) |
| `credentials` | `'omit' \| 'same-origin' \| 'include'` | ausente (el del navegador, `'same-origin'`) | El modo `credentials` de las peticiones del cliente **al Engine o a tu proxy**, incluidos `GET /stream/{userProtocolId}` y `POST /analyze/stream` (no el informe de arranque, que siempre lleva cookies). Pon `'include'` cuando tu proxy vive en **otro origen** y su `authorize` decide por una cookie de sesión; la otra mitad está en el proxy: `cors: { origins: ['https://app.example'], credentials: true }` (tu origen exacto). ⚠️ **El navegador solo manda las cookies que valen para el host del proxy.** En un subdominio del **mismo sitio** (página en `app.x.com`, proxy en `api.x.com`) la cookie necesita `Domain=x.com`, y `SameSite=Lax` basta. En **otro sitio** (como `*.run.app`) es una cookie de terceros (`SameSite=None; Secure`) que **Safari/iOS bloquea por defecto** y otros navegadores bloquean en modo privado: ahí pon el proxy bajo tu propio dominio. Solo viaja tu sesión: la credencial del Engine sigue en tu servidor. Detrás del proxy, sin `getToken`. Con `'include'` no sale el aviso `token.missing`. Es opción del cliente, no del fichero `tenant`. Otro valor lanza `E_UNKNOWN_OPTION` al construir el cliente. `urlTokenProvider(url, { credentials })` acepta la misma; `uploadRecording` tiene la suya y no hereda esta |

Falta `baseUrl` **y** `tenant.engineBaseUrl` → el constructor lanza. Una base con credenciales, también (`TypeError`).

### 1.2 · Taxonomía y contexto

| Opción | Tipo | Por defecto | Qué hace y qué cuesta |
|---|---|---|---|
| `taxonomy` | `Taxonomy2` | del `tenant` | `{ contextId, subcontextId?, hciId?, situationId? }`. **`contextId` es obligatorio**: sin él el constructor lanza, porque el servicio de interpretación resolvería el objetivo por la frase, en silencio y con 200. Antes de abrir la cámara sólo se comprueba que `situationId` traiga `hciId`. Los ids **no** se validan contra el catálogo (el Engine no ofrece `GET /taxonomy/*`): una errata aparece después de la captura, como un 422 de `/analyze` |
| `query` | `string` | ausente | Frase de contexto de la sesión (`PATCH …/query`). Llega al servicio de interpretación como `context_phrase`. **Máximo 280 caracteres, y el SDK los recorta SIN avisar** antes de enviar: no esperes un error si te pasas, espera una frase cortada. Cuesta una petición más por sesión |

### 1.3 · Ritmo de la captura

| Opción | Tipo | Por defecto | Qué hace y qué cuesta |
|---|---|---|---|
| `batchMs` | `number` | **5000** | Cada cuánto se vacía el lote parcial de fotogramas. Bajarlo son más peticiones y menos pérdida si algo se corta; subirlo es lo contrario. Un valor `<= 0` se ignora y vuelve a 5000. Además cada paquete se corta por tamaño, a 300 frames o 3 000 000 bytes, lo que llegue antes: un frame real pesa ~19,7 KB, así que a 30 fps el corte por tamaño, a ~150 frames, llega a la vez que los 5 s de `batchMs`. ⚠️ **El `Final` guarda 2,5 s de distancia con el parcial anterior**: con `step.run()` el SDK manda lo que tiene 3 s antes del final del step y deja el resto para el `Final`, que sale sin esperar si ese paquete se acepta en menos de ~0,5 s (por encima de ~50 fps un corte por tamaño puede caer en esos 3 s y el cierre espera lo que quede), y con `start()`/`end()` el cierre espera lo que falte. El motivo: si el `Final` llega menos de 1 s detrás del penúltimo paquete, los HCIs del penúltimo pueden quedar fuera del agregado que publica `/results`; con 2-3 s de distancia, no. Lo esperado sale en `SessionReport.finalGapWaitMs` |
| `fps` | `number` | **lo que decida kodec** | Fotogramas por segundo pedidos a la captura. Si no lo pones, **no se le pasa nada a kodec** y manda su propio valor por defecto — que es distinto de fijar un número. Sube el coste en CPU/GPU y el tamaño de los lotes. ⚠️ **Va aquí, en el cliente, y no en `captureProtocol`**: pasado a `captureProtocol` lanza `UnknownOptionError` . ⚠️ **También gobierna `captureBaseline`**: bajarlo para el protocolo baja la cadencia a la que se calibra el baseline |
| `sleepBand` | `boolean` | **ausente** | ¿Hubo una **ventana de sueño** entre la sesión anterior de este sujeto y ésta? Viaja en cada paquete y elige la constante de decaimiento de la deuda de fatiga del Engine (`MFL_2026`): **4 h si durmió, 20 h si no**. ⚠️ **El SDK no puede calcularlo y no lo intenta**: es un hecho sobre la noche del sujeto que sólo conoce tu aplicación — el Engine no lo deduce del hueco entre sesiones, porque un hueco no distingue una noche de una tarde. **Ausente es una respuesta correcta y distinta de `false`**: las dos decaen a 20 h, pero el Engine registra «nadie lo reportó» aparte de «reportaron despierto», así que no lo rellenes con un valor inventado. Se puede pisar por captura desde `captureProtocol({ sleepBand })`, y **ese override gana** — es el nivel que importa, porque la respuesta correcta cambia entre una captura de la mañana y otra de la tarde del mismo día, mientras que un cliente suele construirse una vez |

### 1.4 · Tiempos de espera

| Opción | Tipo | Por defecto | Qué hace y qué cuesta |
|---|---|---|---|
| `analyzeTimeoutMs` | `number` | **280 000** | Lo que como mucho espera `stop()` por la interpretación: el aviso de fin de interpretación del Engine (por defecto; 120 s si el stream nunca se conectó), y con `interpretation: 'stream'` el tope de `POST /analyze/stream`. Después, `POST /analyze` (una vez) usa el mismo número; si responde `202 ANALYSIS_IN_PROGRESS`, la espera a que el Engine termine (aviso `analysis.in-progress`) dura como mucho otro tanto, contado desde ese primer `202`: cada `POST /analyze` que repite tiene como plazo propio lo que queda de esa espera, nunca menos de 10 s, así que el cierre acaba unos 10 s después de ese tope como mucho (el plazo cubre la petición hasta su respuesta, no la lectura del cuerpo ni una renovación del token). **Mínimo 180 000: por debajo, el constructor lanza.** No es «cuánto tarda un análisis» — es «que se quede por encima de toda la cadena de proxies del integrador». Ver el porqué debajo |
| `requestTimeoutMs` | `number` | **15 000** | Tope del resto de peticiones HTTP. Subirlo sostiene redes malas y retrasa la detección de un proxy caído. ⚠️ **En capturas largas, súbelo**: `/results` pesa ~1,4-1,5 KB por frame (unos 9,81 MiB para 5 minutos) y 15 s no bastan para bajarlo por un proxy normal. Si no llega, la sesión acaba en `E_HTTP` sin `onResult` aunque los datos estén guardados. 120 000 basta para 5 minutos de captura |
| `outcomeDeadlineMs` | `number` | **240 000** | Cuánto espera `stop()`, tras el último `Final`, a que el Engine cierre la sesión antes de dar `E_RESULTS_TIMEOUT`. **Sólo se admite más largo** (por debajo, o `NaN`/`Infinity`, el constructor lanza). ⚠️ **El cierre del Engine crece con los frames enviados**, porque reagrega el step entero en cada paquete (p. ej., 128 s para 5 888 frames y 262 s para 7 325 — tabla en `INTEGRATION.es.md` §3.4). Súbelo para capturas largas. `E_RESULTS_TIMEOUT` **no es una pérdida** en ningún caso: `client.retrieveResults(userProtocolId, protocolMechanicId)` la recupera después |

⚠️ **Quién genera la interpretación.** Con `triggerAnalysis` (el defecto) e `interpretation: 'engine'` (el defecto), el último
`Final` le pide al Engine la interpretación: la genera una sola vez y la guarda. `stop()` espera su aviso de fin en
`/stream/{userProtocolId}` hasta `analyzeTimeoutMs` y, si no llega, llama una vez a `POST /analyze`, que sirve la guardada
(`interpretation.sse-timeout`; si generó otra, `analysis.regenerated`). No abre `/analyze/stream`. `onInterpretation` trae
ya `structured` y `metadata`, y `onInterpretationDetails` se dispara una vez justo después con el mismo cuerpo. En el peor
caso `stop()` suma `outcomeDeadlineMs` + `analyzeTimeoutMs` (la espera) + `analyzeTimeoutMs` (un `/analyze`): unos 13
minutos con los valores por defecto. El detalle está en
[`INTEGRATION.es.md` §3.3](INTEGRATION.es.md#33--lo-que-pasa-por-el-proxy-y-por-qué).

⚠️ **`interpretation: 'stream'` (por captura) vuelve al camino anterior.** `stop()` abre `POST /analyze/stream` (seis fases,
`onProgress`) y, si falla, `/analyze`. Es una generación que el Engine no guarda. Ahí `synthesis` no trae
`structured`/`metadata`: llegan en `done`, unos segundos después, por `onInterpretationDetails`, y si guardas al resolver
`stop()` guardas sin ellos. Ver
[`INTEGRATION.es.md` §3.3 «Qué tienes cuando `stop()` resuelve»](INTEGRATION.es.md#qué-tienes-cuando-stop-resuelve).

**Por qué el defecto es tan alto, y por qué no es «cuánto tarda un análisis».** Esto describe
`/analyze` —la recuperación—, que corre si el aviso del Engine no llega (o, con `interpretation: 'stream'`, si el stream falla). Un
`/analyze` con éxito sobre una sesión mínima puede rondar los 119,7 s **de viaje completo**, de los cuales
`metadata.latency_ms` reporta **103,6 s de generación**. El servicio de interpretación tiene un
timeout global de **120,0 s**, que **aplica a la generación, no al viaje completo**.

⚠️ **Son dos relojes distintos y confundirlos exagera el peligro.** El viaje incluye el salto del
Engine; el techo no. El margen real es **103,6 de 120 — el 86 % del presupuesto en una sesión
mínima**, no el roce de tres décimas que sugiere comparar las dos cifras grandes. Sigue siendo
estrecho, y sigue estando **aguas arriba de este SDK**: ningún plazo de este lado lo mueve.

Subir `analyzeTimeoutMs` **no rescata ni un análisis más**: nada que haga este SDK consigue que el
servicio de interpretación espere más tiempo del que ya espera. Lo que compra subirlo es **diagnóstico,
no tasa de éxito**. La cadena de plazos tiene que ordenarse de dentro afuera —el servicio de
interpretación en el centro, luego
el backend del integrador, luego este SDK, luego el proxy de borde (nginx u otro)— **para que el
primero en rendirse sea siempre el que puede explicar por qué**. Un despliegue real: backend
del integrador a **240 s**, este SDK a **280 s**, nginx a **300 s**. Si el SDK cortara antes que el
backend, quien captura recibiría **un error de red sin dueño** en vez del 504 legible del servicio de
interpretación o el 502 del backend con su traza. La regla, en una frase: **el SDK tiene que rendirse el último**,
porque es el único de la cadena que no puede explicar por qué se rindió.

⚠️ **No lo compenses reintentando `/analyze`.** No reintentes contra el techo del servicio de
interpretación: no es un fallo transitorio, así que reintentar no lo evita, y se cruza **más**
cuanto más real —más larga— es la sesión. Reintentar un análisis de casi dos minutos duplica la carga
sobre un servicio que ya opera al límite. Si tu proxy o tu backend implementan su propio reintento de
`/analyze`, este es el motivo para no hacerlo.

### 1.5 · Voz

| Opción | Tipo | Por defecto | Qué hace y qué cuesta |
|---|---|---|---|
| `transcribe` | `TranscribeConfig \| false` | **apagada** | `false` y ausente son lo mismo; **sólo un objeto la enciende**. Encenderla abre el flujo de cámara **con audio** (un permiso, un micrófono, compartido con el reconocedor) y descarga **~145 MB** de reconocedor la primera vez. El detalle campo por campo, en la §4 |
| `transcribeSteps` | `string[]` | **todos los steps** | En qué TIPOS de step (`PlanStep.type`) sigue transcribiendo el reconocedor mientras está abierto. **Ausente significa TODOS**, igual que antes de que esta opción existiera — sólo un array explícito apaga algún step. Pensada para un protocolo que alterna un step donde SUENA una locución por los altavoces (nadie debe hablar) con uno donde SÍ responde la persona: sin esto, lo que la locución filtre al micrófono puede acabar en `speech.text` → `context_text`, presentado como «las palabras del sujeto». Varios avisos posibles. Antes de abrir la cámara: **`transcribeSteps.unknownType`** (algún tipo que no existe en el plan — los que casan se siguen transcribiendo; el desconocido no hace nada), **`transcribeSteps.noMatch`** (NINGÚN tipo casa — no se transcribe ningún step), **`transcribeSteps.excludes-voice-step`** (`transcribeSteps` deja fuera un step con `expectsSpeech: 'yes'`), **`transcription.off-on-voice-step`** (`transcribe` apagado con un step `expectsSpeech: 'yes'`), **`transcribeSteps.empty`** (`[]` explícito, sólo alcanzable desde la config — apaga TODA la sesión, y puede ser justo lo que querías), **`transcribeSteps.malformed`** (no es un array — típico de un `neuro.config.json` sin tipar; se trata como ausente) y **`transcribeSteps.noTranscribe`** (declaraste esto con `transcribe` apagado: no hay nada que gatear). Después, al arrancar el reconocedor: **`transcribeSteps.noGate`** (tu `SttProvider` no tiene `pause()` **o** no tiene `resume()` — faltar sólo `resume()` es el caso mudo: `pause()` sí cierra, nada vuelve a abrir, y la sesión entera sale sin una palabra). ⚠️ **De cuántos, y cuáles, siempre visible**: `SessionReport.transcription.stepsTranscription` lista `{ order, type, transcribed }` (más, por step, `emitted`, `spokenMs`, `cutsMaxLength`, `retriedSplit`, `recoveredMs`, `discarded`, `discardedAntiStuckMs` y `discardedMs`, `null` en los no transcritos — ver `INTEGRATION.es.md`, «Cuánto se transcribió de cada step») de **cada step abierto esta sesión, no sólo los cerrados** — su propia longitud es el denominador («cerré 2 de 3»), sin el cual «cerré el que tocaba» y «cerré todos por error» se leerían igual. Es lo único que distingue «declaré el tipo equivocado, uno que SÍ existe en el plan» (nada avisa de eso) de una sesión que transcribió de verdad |

Precedencia, y NO es la misma para las dos. `transcribeSteps` sí es sustitución simple:
`config.transcribeSteps ?? tenant.transcribeSteps` — un valor explícito en la config gana entero
sobre el fichero de tenant; ausente deja que el fichero decida. `transcribe` es una FUSIÓN campo a
campo, no una sustitución: un objeto explícito en la config gana **sólo en los campos que trae**, y
todo lo demás del `transcribe` del tenant (idioma, `selfHost`, elección de modelo…) sobrevive. Eso
incluye el caso `{}`: un `{}` explícito significa «enciéndela, sin opinión sobre cómo», y el tenant
sigue decidiendo el resto. `config.transcribe === false` la apaga siempre, diga lo que diga el
tenant.

### 1.6 · Los catorce callbacks

Ninguno es obligatorio y ninguno cuesta nada si no lo pones — no hay trabajo que se haga «por si
acaso». Contados sobre los campos `on…` de la interfaz son **catorce**: estos trece (doce de la captura en
vivo y `onStartupStage`, que vale también en grabación) y `onRecording`, que sólo existe en modo grabación y está en §1.10.

| Callback | Cuándo | Qué conviene saber |
|---|---|---|
| `onStatus` | En cada cambio de fase | `{ status, stepOrder? }` |
| `onResult` | Cuando termina la captura (`stop()`), con los HCIs; durante la sesión no llega nada | Trae `hcis`, `hcisByStep`, `frameCount` y el `raw` entero |
| `onInterpretation` | Cuando hay interpretación | Por defecto llega con `structured`/`metadata` y, si vino de `POST /analyze` y el Engine lo dijo, `fromCache`. Con `interpretation: 'stream'` llega tras `synthesis`, sin `structured`/`metadata` completos — ver `onInterpretationDetails`. `SessionReport.interpretationSource` dice de dónde salió: `'sse'`, `'analyze-cache'`, `'analyze-generated'`, `'analyze'`, `'stream'` o `null` |
| `onInterpretationDetails` | **Como mucho una vez**, justo después de `onInterpretation` por defecto; con `interpretation: 'stream'`, sólo si `done` llega a tiempo y normalmente DESPUÉS de que `stop()` haya resuelto | `{ structured?, metadata?, raw }`. Nadie lo espera dentro del SDK. ⚠️ En `'stream'`, si vas a persistir `structured`/`metadata`, espera a este callback (con plazo acotado) antes de guardar. Ver §1.4 y `INTEGRATION.es.md` §3.3 |
| `onProgress` | Sólo con `interpretation: 'stream'` | `({ phase, route: 'analyze/stream' })` en el cliente. `phase` lleva el nombre de fase del Engine (`emotional`). Con `onProgress` las fases no salen por `onWarning`; sin él siguen saliendo como `analyze.progress` (obsoleto) |
| `onWarning` | Avisos | **No es ruido.** Los que más dicen están listados en [`INTEGRATION.es.md` §7.4](INTEGRATION.es.md#74--avisos) |
| `onError` | Fallos de tubería | `{ code, message, recoverable, stepOrder? }`. Los errores de **uso** no llegan por aquí: llegan directamente a quien los provocó, no siempre de forma síncrona (INTEGRATION.es.md §7.2), salvo un 400 del Engine sobre un step ya cerrado con `stepOrder: 'any'` (§3.7). `E_CONFLICT` lleva además `reason` y `conflict` (los motivos del 409, tipados en `CONFLICT_REASONS` — `INTEGRATION.es.md` §7.3) |
| `onTranscript` | Por cada trozo de habla | `{ startMs, endMs, spokenMs, text, stepOrder, items? }`. El texto **no sale del dispositivo** por este canal. Cada elemento de `items` lleva el `closedBy` de kodec (`'silence'`, `'max-length'` o `'flush'`; `null` si no lo dio) y su `retried` (`true` si kodec rescató ese texto reintentando por mitades un corte de baja confianza; `null` si no lo dijo — kodec anterior a 4.1.3). ⚠️ `stepOrder` es el step cuyo `Final` **entregó** el trozo, no aquel en que se dijo: la cola de un step llega en el siguiente, **aunque ese siguiente no transcriba** (`transcribeSteps` lo excluyó) — para reatribuirla usa el `startMs`/`endMs` de cada elemento, nunca `stepOrder`. Cada elemento lleva también `silero: SttSileroMeasure \| null`, la medida del VAD Silero sobre ese enunciado (ventanas, ratio, media, máximo y si lo aceptó), o `{ error }` si la inferencia de Silero falló; `null` si kodec no la dio |
| `onLive` | ~30 Hz | Sólo la pose de la cabeza. Barato. No durante `captureBaseline` |
| `onSignals` | ~30 Hz | El paquete de kodec **entero** (pulso, audio, manos, cuerpo, gamma, cara), para pintar. **No viaja al Engine** |
| `onLandmarks` | ~30 Hz | 478 landmarks + 52 blendshapes por fotograma, para pintar una malla. El más caro de los tres si repintas en cada uno. No durante `captureBaseline` |
| `onCodecEvent` | Eventos de ciclo de vida de kodec | **Un canal, no dieciséis callbacks.** `FORWARDED_CODEC_EVENTS` (exportado como **valor**, para que puedas ramificar sin copiar una lista que caduca) lleva hoy **16 nombres**, entre ellos `load-stage` (cada cambio en las etapas de una carga de kodec: lo mismo que el SDK convierte en las sub-etapas del arranque, §7.2). `packet` y `landmarks` **no** están: van a 30 Hz y tienen canal propio |
| `onReport` | **Exactamente una vez** por captura | El `SessionReport`. **No forma parte del POST.** Es la única telemetría que tienes cuando algo va mal. Lleva `hiddenMs` (ms con la página oculta mientras la sesión estaba abierta; `null` sin `document`), y `cancel` —el resultado de `cancelSession`— puede venir lleno tras un `stop()` en una sesión inválida, que cancela cuando es seguro en vez de lanzar `PlanIncompleteError` |
| `onStartupStage` | En cada cambio de una etapa del arranque | Un `StartupStageEvent` con la etapa, su estado y una frase lista para la persona (`userMessage`). También en grabación y en `captureBaseline`. Si lanza, se ignora. Ver §7.2 |

⚠️ **`hcis` y `hcisByStep` son `Record<string, number>`: SÓLO números finitos.** `parseResults`
descarta en silencio cualquier valor que no lo sea, así que un HCI con forma de objeto —los del
bloque de sesión del Engine, por ejemplo— **no puede aparecer ahí**. Lo que sobreviva de ellos está
en `raw`, que llega entero y sin tocar: si vas a persistir un HCI de sesión, léelo de `raw`, no de
`hcis`.

De los dieciséis eventos de `onCodecEvent`, dos merecen cablearse el primer día:
`transcript-discarded` (el habla que kodec tiró y por qué — no sale del dispositivo salvo que la
mandes tú) y `capture-quality` (los fps que kodec mide una vez por segundo).

### 1.7 · Las tres opciones que cuestan fotogramas

| Opción | Tipo | Por defecto | Qué hace y qué cuesta |
|---|---|---|---|
| `models` | `ModelSelection` | **`{}`** — sólo cara | Cargar manos y/o cuerpo. **Caro** (§5) |
| `channels` | `ChannelSelection` | **`{}`** — nada extra | Qué canales opcionales de kodec se pegan a cada fotograma que viaja al Engine. **El Engine los acepta con 202 y hoy no los usa** (§5) |
| `kodec` | `KodecTuning` | **`{}`** | Las perillas propias de kodec: delegado, ruta de captura y URLs de modelos autoalojados. **Nada de aquí cambia un valor por defecto**: lo que no se pone, no se pasa (§6) |

### 1.8 · Las cinco opciones que el constructor rechaza

No se ignoran: **lanza**, con el motivo escrito en el mensaje. El silencio aquí significaría que un
integrador cree haber configurado algo que no viaja.

| Clave | Por qué no existe en 2.0 |
|---|---|
| `narrative` | El navegador no puede escribirla: vive en el `app_user` y se pone con `POST`/`PATCH /users` desde la mitad servidor. **Sí llega al servicio de interpretación**, así que es una regla de encaminamiento, no una opción muerta |
| `lite_analysis` | `/analyze/lite` es otro producto (`GET`, multisesión) y queda fuera de alcance |
| `contextText` | En 2.0 no hay canal para `context_text` más allá del transcrito de voz |
| `triggerAnalysis` | **Existe por captura, no en el cliente**: `captureProtocol({ triggerAnalysis: false })` (§3). En el cliente se sigue rechazando porque se aplicaría en silencio a todas las capturas de un handle que suele construirse una vez. El mensaje dice qué cuesta `false`: la interpretación de esa sesión |
| `interpretation` | **Existe por captura, no en el cliente**: `captureProtocol({ interpretation: 'engine' \| 'stream' })` (§3). En el cliente se rechaza por la misma razón que `triggerAnalysis` |
| `interpretationTimeoutMs` | Se llama `analyzeTimeoutMs` |

### 1.9 · Identificador de correlación

| Opción | Tipo | Por defecto | Qué hace y qué cuesta |
|---|---|---|---|
| `correlationId` | `string` | **minteado** (un `crypto.randomUUID()`, o un id de repliegue en contexto inseguro) | Un PREFIJO, no el id completo, para el `X-Correlation-Id` que el Engine **LEE** en `/analyze`, `/analyze/stream` y `/analyze/lite` — **nunca** en `/process-kpn-emo` (ver el aviso más abajo). Este SDK nunca llama a `/analyze/lite` (otro producto, fuera de alcance — §1.8), así que desde aquí la cabecera sólo VIAJA en `/analyze` y `/analyze/stream`. Se valida al **CONSTRUIR** el cliente, antes de abrir la cámara: 1-119 caracteres de `[A-Za-z0-9._:-]` (ASCII) — el mismo juego que acepta el Engine. El presupuesto no es el 128 del Engine: cada captura añade `:` más un sufijo de 8 caracteres, y validar contra 128 aquí dejaría pasar un prefijo que sólo falla en `captureProtocol()`, con la cámara ya encendida |

El handle expone `correlationPrefix` — el prefijo resuelto, tuyo o minteado — para poder abrir un
ticket de soporte antes de que exista ninguna captura. Cada captura deriva su propio id completo,
`<prefix>:<suffix>`, y ese id completo es lo que llega en `SessionReport.correlationId` — no el
prefijo.

⚠️ **Un carácter fuera del alfabeto no se rechaza en el Engine: se SUSTITUYE en silencio** por un
GUID nuevo y la petición responde 200 igual — indetectable desde el cable si
tu proxy no reenvía la cabecera de vuelta. Por eso este SDK lo rechaza aquí, en la construcción, y
por eso `onWarning({ code: 'correlation.replaced' })` (`INTEGRATION.es.md` §7.4) es la única señal si
pasa de todos modos con un alfabeto que el Engine cambió por su cuenta.

⚠️ **Los tres límites, sin los cuales esto no sirve para nada:**

1. **La ingesta NO acepta esta cabecera.** El Engine la lee sólo en `/analyze`, `/analyze/lite` y
   `/analyze/stream` — `/process-kpn-emo` usa su propio id de transacción y la ignora. El identificador cubre el **análisis**, nunca la captura: ningún paquete
   de frames lo lleva.
2. **Tu proxy tiene que reenviarla en las dos direcciones**: hacia el Engine, para que el análisis la
   reciba, y de vuelta al navegador, para poder detectar si el Engine la sustituyó.
3. **Hacen falta `Access-Control-Allow-Headers` y `Access-Control-Expose-Headers`** en cuanto tu
   proxy sirve un origen distinto del navegador — sin las dos, la cabecera no sale ni se puede leer
   de vuelta. El código del proxy de ejemplo, con las dos, está en
   [`INTEGRATION.es.md` §2.9](INTEGRATION.es.md#29--sin-capture-server-el-camino-anterior); el proxy de
   `capture-server` ya las pone ([§2.1](INTEGRATION.es.md#21--la-parte-común-el-token-y-el-proxy-del-engine)).

### 1.10 · Modo grabación (experimental)

Tres campos públicos del cliente, ya incluidos en la cuenta de §1. **Todo lo de esta sección es provisional**: los valores por defecto pueden cambiar sin romper la versión mayor mientras el manifiesto no esté congelado. Qué entrega el modo y qué te toca a ti: [`INTEGRATION.es.md`](INTEGRATION.es.md#41--el-bucle-entero).

| Opción | Tipo | Por defecto | Qué hace y qué cuesta |
|---|---|---|---|
| `mode` | `'live' \| 'record'` | **`'live'`** | `'live'` es lo de siempre y nada cambia para quien no lo toca. `'record'` graba el vídeo en el dispositivo para procesarlo después: **no descarga ningún modelo ni transcribe**, y no manda frames al Engine durante la captura. **Solo graba MP4 con vídeo H.264** (lo único que acepta el procesador): un navegador que no puede (Firefox de escritorio) se niega al crear la sesión con `E_RECORDER_UNSUPPORTED` (`RecorderUnsupportedError`), antes de llamar al Engine, de la cámara y de la reserva; no hay opción para pedir WebM ([`INTEGRATION.es.md` §4.5](INTEGRATION.es.md#45--el-manifiesto-la-orientación-y-el-bitrate)). Cualquier otro valor —`'auto'` incluido, que no existe en la v1— lanza `UnknownOptionError` antes de tocar la cámara. **Provisional** |
| `onRecording` | `(r: RecordingResult) => void` | ausente | Se llama una vez, con `{ blob, manifest, release }`, cuando la grabación está completa. Sólo en `mode: 'record'`. Si lanza, la grabación se entrega igual y sale el aviso `recording.callback-failed`. Llama a `release()` cuando hayas subido el blob. **Provisional** |
| `recording.videoBitsPerSecond` | `number` | **`4_000_000`** | Bitrate que se pide al codificador del vídeo, en bits por segundo: un entero de 1 a 50 000 000; fuera de ese rango (0, negativos, decimales, NaN) el cliente lanza `E_UNKNOWN_OPTION` al construirse, y ausente no es cero. Más alto pesa más el fichero y tarda más en subir (la subida desde un móvil suele ser el cuello de botella); más bajo comprime más la imagen, y eso mueve lo que kodec mide. El valor por defecto es 4 Mbps; súbelo a 6 si la luz es difícil. **No bajes de 4 Mbps sin medir** (4_000_000): por debajo, la desviación de los landmarks supera el suelo de ruido. El móvil puede no cumplirlo al céntimo (como bitrate del contenedor con audio, p. ej. 6,08 y 5,80 Mbps en dos móviles recientes pidiendo 6). Queda en `manifest.recorder.requestedVideoBitsPerSecond`. Cuándo y por qué tocarlo: [«Bitrate: cuándo tocarlo»](INTEGRATION.es.md#bitrate-cuándo-tocarlo). **Provisional** |
| `recording.prerollMs` | `number` | **`2000`** | Milisegundos que se graba la cara antes del step 1. El manifiesto declara lo realmente medido, no este valor. **Provisional** |
| `recording.postrollMs` | `number` | **`2000`** | Milisegundos que se sigue grabando **después** del último step, antes de parar el grabador. Existe porque un iPhone puede entregar un fichero que acaba ~1,1 s antes del `stop`, y sin margen esa cola se comería el final del último step y el procesador rechazaría la grabación entera. El manifiesto declara en `stopMediaMs` cuándo se paró de verdad. Cuesta esos milisegundos por grabación. **Provisional** |
| `recording.reserve` | `boolean` | **`false`** | Reserva la posición en el Engine (`/context` diferido, en la hora del servidor) al empezar a grabar, y avisa del fin al terminar. **Requiere un Engine con la reserva de posición**: confirma que el tuyo la tiene antes de activarla. En grabación, `captureProtocol({ discardPending: true })` (§3) **la exige**: sin ella lanza `E_UNKNOWN_OPTION`. Detalle en [`INTEGRATION.es.md` §4.4](INTEGRATION.es.md#44--pendientes-dispositivos-compartidos-y-qué-se-libera-cuándo). **Provisional** |
| `recording.handheld` | `boolean` | ausente | Fuerza si el dispositivo es móvil o tableta (`true`: se exige vertical y se espera) o escritorio (`false`: se graba apaisado, sin aviso ni espera). Ausente = se deduce del navegador (`userAgentData.mobile`, el `userAgent` y los puntos táctiles), una deducción heurística. Es la salida cuando se deduce mal (p. ej. un Android en «sitio de escritorio», que se toma por escritorio); la otra es abortar. Es también el valor que queda en `manifest.client.handheld`. **Todas las opciones de `recording` se validan al construir el cliente**: una clave desconocida, un `handheld` o `reserve` que no sea booleano, o un `videoBitsPerSecond`, `prerollMs` o `postrollMs` que no sea un número finito mayor o igual que 0 lanzan `E_UNKNOWN_OPTION` |
| `recording.maxFps` | `number` | `30` | Los fotogramas por segundo que lleva como mucho la grabación, sea cual sea la fuente: la cámara se pide a esa frecuencia, un `<video>` se dibuja a ella y un `stream` se graba con un clon de su vídeo limitado a ella (si el navegador no lo deja, aviso `recording.fps-high`). De 1 a 120; otro valor lanza `E_UNKNOWN_OPTION` al construir el cliente. Importa porque el procesador reproduce **cada** fotograma del fichero y el tiempo del Engine crece con ellos (a ~120 fps, la respuesta puede tardar ~575 s). Cámbialo sólo si sabes por qué |

Además, `CaptureProtocolOpts.captureId` (una captura): el identificador de la captura, con forma de uuid; ausente = lo minta el SDK, uno nuevo por grabación. Cualquier otra forma lanza `UnknownOptionError` antes de ninguna llamada de red. En grabación, un `captureId` que ya tiene una grabación (o trozos de una) guardada en este navegador, subida o no, se niega con `E_CAPTURE_ID_IN_USE` (`CaptureIdInUseError`) **antes de pedir la cámara**, sin tocar lo guardado: si pasas el tuyo, que sea nuevo en cada grabación. Se lee de vuelta en `SessionReport.captureId` (`null` en el baseline).

### 1.11 · `createRecordingClient` — sólo grabar, sin kodec (experimental)

Si tu página **sólo graba**, importa de `@neurologyca/capture/record` en vez de `@neurologyca/capture`. Esa entrada no importa kodec en ningún punto de su grafo de módulos, así que al móvil no le llega el código de la captura en vivo. Los modelos no cambian: el modo grabación no descarga ninguno por ninguna de las dos entradas; lo que se ahorra es el peso del código.

`createRecordingClient(config)` es `createProtocolClient({ mode: 'record' })` sin la mitad en vivo, y sus opciones (`RecordingClientConfig`) son **sólo** las que lee una grabación: `tenant`, `baseUrl`, `getToken`, `taxonomy`, `requestTimeoutMs`, `credentials`, `analyzeTimeoutMs`, `stepDurations` (§1.13), `onWarning`, `onError`, `onRecording`, `recording` (las cinco de §1.10, con los mismos valores por defecto y la misma validación), `startup` y `onStartupStage` (§7.2). No hay `mode`. Cualquier otra opción (`fps`, `transcribe`, `models`, `onStatus`…) es un error de tipos y, en ejecución, lanza `E_UNKNOWN_OPTION` al construir el cliente, nombrando `createProtocolClient`; no es un aviso, como sí lo es `recording.option-ignored` en el cliente principal.

| | `createProtocolClient({ mode: 'record' })` | `createRecordingClient` |
|---|---|---|
| Importa kodec (código, no modelos) | Sí | **No** |
| Tipo de `captureProtocol` | `ProtocolSessionHandle` (hay que convertirlo con `as unknown as RecordingSessionHandle`) | `RecordingSessionHandle` |
| Opción del vivo | Aviso `recording.option-ignored` | `E_UNKNOWN_OPTION` |
| `retrieveResults`, `analyze`, `getBaselineInfo`, `getProtocolState` | Sí | Sí |
| `prepare`, `release`, `cacheStatus` | `prepare()` es el diagnóstico de la grabación (§7.2), `release()` no hace nada y `cacheStatus()` rechaza con `E_UNKNOWN_OPTION` (una grabación no tiene modelos) | `prepare()` y `release()`, los mismos; no hay `cacheStatus` |
| `captureBaseline` | Sí (es una captura en vivo) | No |

**El hueco de una captura por par es el mismo** para los dos clientes: una grabación abierta con uno impide empezar otra con el otro sobre el mismo `(userProtocolId, protocolMechanicId)`. Vale en **ESM y en CommonJS** (el hueco vive en un registro global, así que también lo comparten dos copias instaladas del paquete). ⚠️ Lo que no se comparte bajo CommonJS son las clases de error: cada entrada lleva las suyas, ni `instanceof` entre entradas con `require`: compara el `code`. El bundle CDN (`capture.global.js`) sigue llevando kodec; no hay versión de sólo grabación.

### 1.12 · `replayRecording` — repetir una grabación (experimental)

`replayRecording(config, input)`, de `@neurologyca/capture/replay`. No es `createProtocolClient` ni cuenta en §1: es la entrada del **procesador**, que repite contra el Engine una grabación hecha con `mode: 'record'`. Para qué sirve, qué hace distinto del vivo y sus límites: [`INTEGRATION.es.md`](INTEGRATION.es.md#54--el-conductor-por-dentro-neurologycacapturereplay); sus errores, §7.6 de ese documento. **Experimental**: la conduce un servicio procesador ([`INTEGRATION.es.md` §5.1](INTEGRATION.es.md#51--mandar-al-procesador)); si procesas con él, no la llamas tú. Lo que depende de la reserva de posición del Engine va detrás de una opción interna, apagada por defecto.

**`ReplayConfig`** declara **11 campos públicos**. Todo se valida al entrar, antes de ninguna llamada de red: una opción desconocida o un valor inválido lanzan `E_UNKNOWN_OPTION`. Lo mismo vale para `ReplayInput`, cada segmento de la transcripción incluido.

| Opción | Tipo | Por defecto | Qué hace |
|---|---|---|---|
| `getToken` | `TokenProvider` | — | El token del procesador, de su propio backend. **Exactamente uno** de `getToken` y `tokenUrl`. Si se cuelga al volver a acuñar el token a mitad del trabajo, el SDK no lo corta: el proveedor es tuyo |
| `tokenUrl` | `string` | — | Atajo: `urlTokenProvider(tokenUrl)`, que corta la petición a los 15 s |
| `engineBaseUrl` | `string` | **obligatorio** | El Engine, o el proxy de tu backend. Con `http:` fuera de `localhost` avisa (`config.insecure-base-url`), como en vivo. Con credenciales (`user:password@`) rechaza con un `TypeError` que no repite la URL, como en vivo |
| `taxonomy` | `Taxonomy2` | **obligatorio** | Como en vivo: sin `contextId`, lanza |
| `onWarning` | `(w: ProtocolWarningEvent) => void` | ausente | Los avisos de la sesión y los dos de la repetición (`replay.clock-skew-unknown`, `replay.own-attempt-cancelled`). Ausente, el SDK lo avisa una vez por `console.warn`, como el cliente en vivo |
| `onError` | `(e: ProtocolError) => void` | ausente | Cada `ProtocolError` de la sesión. Durante el bucle de frames, cualquiera **termina la repetición**, que rechaza con él (`E_PROCESSING` incluido) |
| `transcribeSteps` | `string[]` | ausente = todos | Qué tipos de step llevan transcripción, con la semántica del vivo. Lo que cae en un step que no transcribe se descarta y se cuenta |
| `outcomeDeadlineMs` | `number` | **`600_000`** (`REPLAY_OUTCOME_DEADLINE_MS`) | Espera de los resultados tras el último Final. El cierre del Engine crece de forma superlineal con los frames (p. ej., 329 s para 7 886 frames), y una sesión larga puede rondar los 18 000 |
| `sttFlushDeadlineMs` | `number` | **`20_000`** (el del vivo) | El vaciado de la transcripción del último step. Con la transcripción hecha es inmediato; el plazo sigue siendo configurable |
| `stepDeadlineMs` | `number` | **`150_000`** (`REPLAY_STEP_DEADLINE_MS`) | Cada `end()` de step. La cuenta: al llamar a `end()` quedan como mucho 600 frames en el búfer. Un paquete de corte lleva 299 frames (el último se queda para el siguiente) y el cierre del step vacía mientras queden **más de** 300, así que 600 salen como 2 parciales de 299 y el Final con 2: 3 paquetes. Con 1 más en vuelo, 4 envíos, cada uno acotado por el tope de 30 s del transporte, más los 2,5 s de separación mínima del Final: 122,5 s, redondeado con margen. En vivo son 90 s. El replay corta los paquetes solo por número de frames, no por bytes: habla con el Engine desde un servidor, y esta cuenta depende de ello |
| `awaitInterpretation` | `boolean` | **`true`** | `false`: `stop()` cierra con los resultados y no llama a `/analyze*`; el último `Final` sigue pidiendo la interpretación (`triggerAnalysis: true`), y quien conduce la repetición la espera por su cuenta. El procesador lo pone a `false`; un valor que no sea booleano lanza `E_UNKNOWN_OPTION`. |

Los tres plazos deben ser un número de milisegundos mayor que 0 y menor que 2³¹: `setTimeout` dispara al instante desde 2³¹, así que un valor mayor no sería una espera larga sino un fallo inmediato.

**`ReplayInput`**, siete campos, todos públicos:

| Campo | Tipo | Por defecto | Qué es |
|---|---|---|---|
| `manifest` | `RecordingManifest` | **obligatorio** | El manifiesto de la grabación. Se valida contra `durationMs` y se compara con el plan del Engine por orden y tipo |
| `durationMs` | `number` | **obligatorio** | La duración del **último frame decodificado**, nunca la de la cabecera del contenedor. Mayor que 0 |
| `frames` | `AsyncIterable<{ frame: VideoFrame; ptsMs: number }>` | **obligatorio** | Todos los frames, derechos y en orden; `ptsMs` relativo al primer frame decodificado, desde 0 y estrictamente creciente. El SDK cierra cada `VideoFrame` |
| `ptsOffsetMs` | `number` | **`0`** | Milisegundos entre el primer frame del fichero y el 0 del reloj del manifiesto |
| `transcript` | `ReplayTranscript` | **obligatorio** | `{ segments: ReplaySegment[], model, language }`; cada segmento `{ startMs, endMs, text }` en ms del reloj del manifiesto. Sin habla, `segments: []` |
| `kodec` | `ReplayKodecOptions` | **obligatorio** | `{ delegate, visionUrl?, wasmUrl?, faceModel? }`. `delegate` es `'GPU'` o `'CPU'`, nunca `'auto'`; las URLs sirven los modelos desde tu red (por defecto, jsDelivr y storage.googleapis.com). Otra clave lanza |
| `signal` | `AbortSignal` | ausente | Cancela con `E_ABORTED`. Lo que no puede interrumpir está en `INTEGRATION.es.md` |

La repetición **no comprueba la duración de los steps** (§1.13): el móvil ya lo hizo al grabar, y repetirlo duplicaría sus avisos en el informe del procesador.

**Constantes exportadas:** `REPLAY_MAX_BUFFERED` (**600**: frames del búfer de un step antes de que el SDK deje de pedir frames; el doble del tope de un paquete, 300; un paquete de corte lleva 299. Sin opción pública), `REPLAY_STEP_DEADLINE_MS` (**150 000**) y `REPLAY_OUTCOME_DEADLINE_MS` (**600 000**).

### 1.13 · `stepDurations` — la duración del step contra el Engine

En los dos clientes (`createProtocolClient`, los dos modos, y `createRecordingClient`). El plan del Engine trae, por
step, `minTimeSeconds` y `maxTimeSeconds`; son **datos del Engine, iguales para todo tipo de step**, y el SDK sólo
compara contra ellos la duración real del step. **Quién cierra el step y cuánto dura uno sin límites siguen siendo
tuyos.** Sin mínimo ni máximo del Engine no se comprueba nada (ausente no es cero); un límite que no sea un número
positivo (`0`, `null`) no cuenta como límite, y un mínimo mayor que el máximo se trata como si no hubiera ninguno.

| Opción | Tipo | Por defecto | Qué hace |
|---|---|---|---|
| `stepDurations` | `'warn' \| 'enforce' \| 'off'` | **`'warn'`** | `'warn'`: un `end()` por debajo del mínimo cierra el step y avisa `step.duration-below-min`; un `run({ durationMs })` fuera de `[min, max]` corre y avisa `step.duration-below-min` o `step.duration-above-max`. `'enforce'`: ese `run()` rechaza con `E_STEP_DURATION` (`StepDurationError`) **antes de abrir el step**, y un `end()` por debajo del mínimo rechaza con `E_STEP_DURATION` **dejando el step abierto**: vuelve a llamar a `end()` más tarde. **Pasado el máximo, en los dos modos, sólo hay aviso** (`step.duration-above-max`): cerrar el step es tuyo. `'off'` no comprueba nada: ni avisos ni rechazo; `stepTiming()` sigue dando los límites del Engine. Para una demo o una prueba que cierra los steps con su propio reloj. Cualquier otro valor lanza `E_UNKNOWN_OPTION` al construir el cliente |

- **Tolerancia: 250 ms.** Un `end()` hasta 250 ms antes
  del mínimo, o hasta 250 ms después del máximo, no avisa ni rechaza; un `run()` igual.
- **Qué se mide.** En vivo, el reloj de la sesión desde `start()`; en grabación, el **tiempo de medio** (el del
  manifiesto). `run()` se comprueba con su `durationMs`, antes de abrir; su cierre por temporizador ya no se vuelve a
  comprobar.
- **`session.stepTiming()`** (en vivo y en grabación): el estado del step abierto, leído bajo demanda —sin reloj ni
  evento propio—, `{ order, elapsedMs, minMs, maxMs, minReached, maxReached, remainingMs }` (tipo `StepTiming`).
  `null` si no hay step abierto o la sesión ya terminó o falló. `minMs`/`maxMs`/`minReached`/`maxReached`/`remainingMs`
  son `null` donde el Engine no da límite. `minReached` usa el mismo reloj, redondeo y tolerancia que `end()`: si dice
  `true`, un `end()` en `'enforce'` en ese instante no rechaza. `remainingMs` es lo que falta hasta el máximo, nunca
  negativo.
- Una sesión que ya falló o se abortó no comprueba duraciones: su error de verdad no queda tapado por un
  `E_STEP_DURATION`. En un `run()` que se rechaza de todos modos (step fuera de orden, sesión cerrada, `mediaPid`
  ajeno) gana ese error y no sale aviso de duración.
- **Con una fuente `stream` o `video` que ya terminó** (el fichero se acabó a mitad del step), `end()` nunca rechaza
  por duración, ni con `'enforce'`: no queda nada que capturar, así que esperar al mínimo sería esperar a nada. El
  aviso `step.duration-below-min` sí sale, porque el step quedó corto, y `stepTiming()` da `null`.
- Los avisos de duración de `end()` salen **con el step ya cerrado**: si tu `onWarning` llama a `end()` otra vez,
  recibe `E_STEP_SEQUENCE` y no pasa nada más.

### 1.14 · `keepPrepared` — conservar los modelos entre capturas

Sólo en vivo, en `createProtocolClient`. Está apagada por defecto porque lo conservado ocupa la memoria de la página
mientras la persona hace otra cosa, y en un móvil modesto eso cuenta.

| Opción | Tipo | Por defecto | Qué hace y qué cuesta |
|---|---|---|---|
| `keepPrepared` | `boolean` | **`false`** | Conserva entre las capturas de este cliente los modelos que se cargaron: lo preparado con `prepare()` y también lo que cargó la propia captura o la propia línea base, aunque no hubiera `prepare()`. Cuando una captura o una línea base para, los modelos que usó y los que no usó (la cara, y la voz, cargada o aún cargando) vuelven al cliente, y la captura siguiente los adopta sin descargar ni crear nada. Lo recomendable es una `client.prepare({ models: { face: true, speech: true } })` antes de la primera captura (abajo). Cuesta la memoria de esos modelos (la voz son ~145 MB de pesos que descargar, más su runtime) hasta que los sueltan `client.release()`, el `pagehide` o kodec: en un portátil con GPU integrada AMD, con worker de la voz, mientras se conservan la página ocupa ~1 GB y el proceso de GPU 0,7–0,9 GB, frente a ~0,2 GB y 0,2–0,45 GB sin la opción, y vuelven a bajar con `release()`. En móviles no está medido. Un valor que no sea booleano lanza `E_UNKNOWN_OPTION` |

- **`prepare()` tras una captura.** La regla «lo que se prestó a una captura nunca se reutiliza» vale sólo sin la
  opción. Con ella, una `prepare()` que pide lo que ya se conserva (las mismas partes o menos) resuelve sin cargar nada:
  un `PrepareResult` nuevo (su propio `report.startupId`, su `cache`, su `totalMs` y su diagnóstico del dispositivo),
  sus etapas llegan ya cerradas por `onStartupStage`, una por parte, y su informe lleva `kept: true` (`schema: 2`). Si
  la voz conservada aún se está asentando tras la parada, o aún carga, la espera primero. Si aún carga y su puerta no
  ha contestado, la espera como mucho `gateMs` (el `timeouts.gateMs` de la llamada, o el de `startup.timeouts`), como
  una preparación nueva espera a su puerta: entonces resuelve `partial` con `speech-gate-timeout` y la voz sigue
  conservada, cargando; con `gateMs: null` la espera lo que tarde. La voz que este navegador no adelantaría
  (Safari, iOS) cuenta como conservada: `partial` con `speech-not-prepared`, como una preparación nueva. La voz
  conservada se juzga con la respuesta de la puerta con la que se cargó: `'pending'` con un veto provisional,
  `'unavailable'` si se negó la transcripción. Pedir una parte que no se conserva suelta lo conservado y prepara de
  nuevo, como sin la opción (`prepare.released` con `'replaced'`). Una `prepare()` que no pide ningún modelo y una de
  nivel `'cache'` nunca sueltan lo conservado, y abortar el `signal` de una `prepare()` que espera una voz conservada
  la deja conservada. **Tras una captura no hace falta volver a llamar a `prepare()`**: la siguiente adopta lo que
  quedó.
- **Lo recomendable: una `prepare()` antes de la primera captura.** Con la opción, llama una vez a
  `client.prepare({ models: { face: true, speech: true } })` antes de la primera captura o línea base. La opción
  conserva lo que una captura cargó para la siguiente, pero no adelanta nada: sin esa `prepare()`, la primera captura
  carga su cara y su voz como sin la opción, y en un portátil con GPU integrada AMD sale unos 2 s más lenta. Después no
  hay que llamar a nada entre tomas: cada captura adopta lo que dejó la anterior.
- **Donde se niega la transcripción, no prepares entre capturas.** En un dispositivo sin WebGPU y sin `allowWasmWorker`
  la voz nunca se conserva, así que una `prepare({ models: { face: true, speech: true } })` entre capturas pide una parte
  que no está: suelta la cara conservada (`prepare.released` con `'replaced'`) y la vuelve a cargar en cada toma. Allí,
  prepara una vez antes de la primera captura y no vuelvas a preparar entre capturas, o pide sólo la cara
  (`prepare({ models: { face: true } })`).
- **`captureBaseline`** adopta, con la opción, la cara que cargó `prepare()`, o la que conservó una captura o una línea
  base anterior (`origin: 'previous-session'`), en lugar de cargar la suya, y su informe lleva el bloque `prepared`
  (`schema: 2`). La voz preparada no la usa y sigue viva para la captura siguiente. Sin la
  opción, la línea base nunca adopta.
- **`calibrateGaze`** toma prestado y devuelve, con la opción, como `captureBaseline`: adopta la cara que cargó
  `prepare()`, o la que conservó una captura, una línea base o una calibración anterior, en lugar de cargar la suya, no
  usa la voz (sigue conservada), y deja su cara conservada para la línea base y la captura que siguen. No tiene informe.
  Sin la opción, una calibración nunca adopta y carga su propia cara cada vez.
- **`watchQuality`** toma prestado y devuelve, con la opción, como `calibrateGaze`: adopta la cara que cargó
  `prepare()`, o la que conservó una captura, una línea base, una calibración o una vigilancia anterior, no usa la voz, y
  deja su cara conservada para las llamadas que siguen. No tiene informe. Mientras hay una vigilancia en marcha,
  `prepare()` rechaza con `PrepareError` `'capture-in-progress'`: prepara antes de vigilar. Sin la opción, una vigilancia
  nunca adopta.
- **`client.release()` hace falta en todo cliente con la opción, haya preparado o no**: lo que una captura dejó
  conservado mantiene vivos el cliente y sus modelos (su oyente de `pagehide`) hasta que la página se va. Y a mitad de
  una captura o de una línea base **sí hace algo**: la sesión sigue, pero cuando pare no conservará nada, y lo que tenía
  se suelta entonces, con un `prepare.released` (`'release'`) sólo si se le prestaron modelos (preparados, o conservados por
  una captura o línea base anterior) y alguna parte que no adoptó seguía cargada o cargando; lo que cargó ella misma y lo
  prestado que adoptó se sueltan sin aviso. La opción sigue valiendo para las capturas
  siguientes. Con la captura ya parada, mientras espera sus resultados, `release()` suelta lo conservado en el acto (sin
  worker de la voz, kodec libera la memoria de GPU de la voz cuando acaba la inferencia que aún corra en ella).
- **`pagehide`, también al entrar en la bfcache**, suelta lo conservado en el acto (`prepare.released` con
  `'pagehide'`), y las capturas y líneas base en curso no conservarán nada cuando paren. Una página que vuelve de la bfcache
  no tiene nada conservado: su captura siguiente carga de cero.
- **Lo que suelta kodec.** Una parte conservada que kodec deja inservible mientras espera la captura siguiente (su
  motor murió o siguió fallando, no se asentó a tiempo —una voz que aún transcribe al parar tiene 45 s—, dejó de dar
  fotogramas, perdió su contexto de GPU o falló al volver a cargarse) se suelta sola, con `prepare.released` y
  `'unusable'` (fila del aviso, §7.2). Una parte que `prepare()` aún cargaba y cuya carga falla no avisa: ya lo dice el
  resultado de la preparación. Una captura que falla al arrancar también devuelve lo que kodec puede devolverle, y el reintento
  lo adopta; sólo una captura que falló y cuyo `stop()` de kodec no pudo devolver nada los suelta, sin ese aviso.
- **Safari e iOS: sólo la cara.** Allí kodec no conserva la voz, y la línea base no toma una preparación cuya voz está
  cargada o cargando: carga su propia cara y deja la preparación intacta.
- **La voz en el hilo principal.** Con WebGPU, una voz que cayó al hilo principal al cargarse porque su worker no
  arrancó (aviso `stt.mainThread`) se conserva como cualquier otra, con su motor tal cual. Una voz cuyo worker murió a
  mitad de sesión no se conserva (`'unusable'`, si se había prestado viva). Cuando la puerta abrió sólo por
  `allowWasmWorker` (WASM, sin WebGPU) no hay caída al hilo principal: sin worker no hay transcripción
  (`transcriptionLoad.reason: 'needs-worker'`).
- **Dos clientes en la misma página** conservan cada uno lo suyo y ocupan el doble: un cliente por página.
- **Lo conservado sólo se ve en los informes** (`prepared.origin`, `prepared.prepareId: null`, `kept`; §7.2):
  `client.cacheStatus()` lee la caché del navegador, no la memoria.
- **Modo grabación.** `createProtocolClient({ mode: 'record', keepPrepared })` la ignora con el aviso
  `recording.option-ignored`, que lo explica: una grabación no carga modelos, y `captureBaseline` no conserva nada en
  modo grabación. `createRecordingClient` la rechaza con `E_UNKNOWN_OPTION`, como cualquier clave que no conoce.

### 1.15 · `client.openStream` — `OpenStreamOptions`

Solo en vivo, en `createProtocolClient` (no en `createRecordingClient`; con `mode: 'record'` lanza
`E_UNKNOWN_OPTION`). `client.openStream(userProtocolId, opts?)` abre el stream de la asignación antes de su captura, para
oír los eventos del baseline mientras la persona lo hace, y el `captureProtocol` de ese `userProtocolId` en el mismo
cliente reutiliza su conexión. Cuesta una conexión con el Engine mientras el handle esté abierto. El flujo entero, la
regla de decisión y los límites están en [`INTEGRATION.es.md`](INTEGRATION.es.md) §3.3, «Baseline antes de la captura».

Las cinco opciones son callbacks, todas opcionales; una excepción que lance una se traga y no corta la conexión.
Cualquier otra clave lanza `E_UNKNOWN_OPTION` antes de abrir nada. También una de las cinco cuando está y no es una
función, y un `userProtocolId` que no sea un texto no vacío.

| Opción | Recibe | Cuándo |
|---|---|---|
| `onConnected` | — | El stream conectó, otra vez tras cada reconexión |
| `onBaselineStatus` | `BaselineStatusEvent`: `{ status, baselineAttemptId, lastUpdatedAt, raw }` | `baseline.status`, el estado del baseline guardado (un `BaselineState`: `'valid' \| 'invalid' \| 'expired' \| 'missing'`, o `null`), tras cada conexión |
| `onBaselineComputed` | `BaselineComputedEvent`: `{ status, baselineAttemptId, timestamp, raw }` | `baseline.computed`, un intento terminó de calcularse (`'valid' \| 'invalid'`, o `null`) |
| `onWarning` | `ProtocolWarningEvent` | `stream.unavailable` (una vez, si no ha conectado en tres intentos) y `stream.unknown-event` (una vez por evento desconocido) |
| `onClose` | `StreamCloseReason`: `'closed' \| 'capture-ended' \| 'replaced'` | Una vez, de forma síncrona: `close()`, el final de la última captura que lo usó, u otro `openStream` de la misma asignación. Puede ganar motivos |

Devuelve un `ProtocolStreamHandle`: `userProtocolId`, `closed` y `close()` (idempotente). Mientras una captura de esa
asignación usa el stream que este cliente tiene de ella, `openStream` lanza `StreamInUseError` (`E_STREAM_IN_USE`);
también lanza si se llama desde dentro de un `onClose('replaced')` de la misma asignación.

### 1.16 · `qualityFlags` — la calidad de captura

Los siete flags de calidad de captura, qué significan, qué decirle a la persona en cada uno y cómo se comportan
(estabilidad, huecos, la pestaña oculta, el resumen al cerrar) están en [`INTEGRATION.es.md`](INTEGRATION.es.md) §3.4,
«Calidad de captura»; cómo uno corta un baseline, en la §3.3. Aquí, las opciones y sus rangos.

| Opción | Tipo | Por defecto | Qué hace y qué cuesta |
|---|---|---|---|
| `qualityFlags` | `false \| QualityFlagsConfig` | **activos, con sus valores por defecto** | Los flags de calidad de captura, sobre cada `captureProtocol`, `captureBaseline` y `watchQuality` (§1.17) de este cliente: `QUALITY_FLAGS` los lista (`'no-face'`, `'head-pose'`, `'off-center'`, `'face-small'`, `'low-light'`, `'no-frames'`, `'hidden'`). `false` los apaga (salvo en `watchQuality`, que entonces usa los valores por defecto, §1.17); `{ thresholds?, raiseMs?, clearMs?, gapMs? }` los ajusta (`raiseMs` y `clearMs` **500**, `gapMs` **1 000**). El `qualityFlags` de una llamada manda sobre este, clave a clave. Un valor fuera de rango o una clave desconocida lanza `UnknownOptionError` al construir el cliente. **Solo en vivo**: con `mode: 'record'` el aviso `recording.option-ignored` dice que `captureBaseline` lo sigue leyendo, y `createRecordingClient` no lo tiene. Cada captura toma además `onQualityFlags` y `qualityFlags` (§3) |

El mismo `qualityFlags` va en cada llamada a `captureProtocol`, `captureBaseline` y `watchQuality`: la llamada gana clave a clave y
`thresholds` campo a campo; `false` en la llamada apaga los flags para ella, y un objeto los enciende aunque el cliente
dijera `false`. Fuera de rango lanza `UnknownOptionError` en `createProtocolClient` y `captureProtocol`, y
`BaselineRequestError` en `captureBaseline`, siempre antes de abrir la cámara. En `watchQuality`, `false` en la llamada y
un valor fuera de rango lanzan `QualityWatchRequestError`, y el `false` del cliente no se aplica: una vigilancia siempre
corre con los flags (§1.17).

| Clave | Por defecto | Rango | Unidad | Flag | Estado |
|---|---|---|---|---|---|
| `raiseMs` | 500 | ≥ 0 | ms de tiempo de medio | cada flag por frame | — |
| `clearMs` | 500 | ≥ 0 | ms de tiempo de medio | cada flag por frame | — |
| `gapMs` | 1 000 | > 0 | ms de tiempo de pared | cada flag por frame | — |
| `thresholds.pitchUpDeg` | 10 | (0, 90] | grados | `head-pose` | Mirar arriba (pitch negativo); en la pose de la cabeza de kodec un pitch positivo es mirar abajo |
| `thresholds.pitchDownDeg` | 20 | (0, 90] | grados | `head-pose` | Mirar abajo (pitch positivo) |
| `thresholds.yawDeg` | 35 | (0, 90] | grados | `head-pose` | Propuesto |
| `thresholds.rollDeg` | 20 | (0, 90] | grados | `head-pose` | Propuesto |
| `thresholds.offCenterMarginRatio` | 0,07 | [0, 0,5) | fracción del encuadre, por lado | `off-center` | Nuestro, tolerante |
| `thresholds.offCenterMinInsideRatio` | 0,80 | (0, 1] | fracción de la caja de la cara | `off-center` | Nuestro, tolerante |
| `thresholds.faceSmallMinHeightRatio` | 0,15 | (0, 1] | fracción de la altura del encuadre | `face-small` | Provisional |
| `thresholds.lowLightMinLuma` | `null` | (0, 255] o `null` | luma 0-255 | `low-light` | Sin valor por defecto hasta medirlo: `null` no lo evalúa, y sin la luz de la cara de kodec nunca se evalúa |

`no-frames` (más de 3 000 ms sin frame, o el parón de kodec) y `hidden` no tienen nada que ajustar.

Las opciones de cada llamada que lo acompañan:

| Opción | De | Qué hace |
|---|---|---|
| `onQualityFlags` | `captureProtocol`, `captureBaseline`, `watchQuality` | `(e: QualityFlagsEvent) => void`, en cada cambio de los flags levantados o no evaluados; una excepción que lance se traga |
| `onQualityValues` | solo `watchQuality` | `(e: QualityValuesEvent) => void`, en cada frame que entrega kodec (§1.17) |
| `stopOn` | solo `captureBaseline` | `StopOnConfig`, `{ [flag]: ms }`: corta el baseline con `CaptureQualityError` cuando un flag lleva ese tiempo levantado. Apagado por defecto. Un flag desconocido lanza `UnknownOptionError`; una duración que no es un número finito > 0, o `stopOn` con `qualityFlags: false`, `BaselineRequestError` |

**El modo grabación y el replay.** `createRecordingClient` no tiene la opción, y `captureProtocol` en `mode: 'record'`
rechaza `qualityFlags` y `onQualityFlags` con `UnknownOptionError`. El replay del procesador resume la grabación en
`SessionReport.qualityFlags` con los valores por defecto: `ReplayConfig` no admite configuración de los flags en esta
versión.

### 1.17 · `client.watchQuality` — los quality flags sin enviar nada

`client.watchQuality(opts: WatchQualityOptions): Promise<QualityWatch>` abre la cámara y avisa de los quality flags de la
§1.16 desde el primer frame de kodec, con cara o sin ella, hasta que la paras. No envía nada al Engine, no abre el
micrófono, no envía informe de arranque y no produce `SessionReport`. Cómo se usa, con un ejemplo que corre:
[`INTEGRATION.es.md`](INTEGRATION.es.md) §3.3, «Comprobar la colocación antes de la baseline». **Solo en vivo**: en
`mode: 'record'` lanza `UnknownOptionError`.

| `WatchQualityOptions` | Tipo | Por defecto | Qué hace |
|---|---|---|---|
| `source` | `CaptureSource` | obligatoria | `{ type: 'webcam' }` o `{ type: 'stream', stream }`. Las pistas de un stream que le pasas nunca se paran |
| `onQualityFlags` | `(e: QualityFlagsEvent) => void` | ausente | Cada cambio de los flags: el mismo evento que el de una captura, con `stepOrder: null` |
| `onQualityValues` | `(e: QualityValuesEvent) => void` | ausente | Los valores medidos de cada frame que entrega kodec. Uno de los dos callbacks es obligatorio |
| `qualityFlags` | `QualityFlagsConfig` | el del cliente | Como en `captureBaseline`: gana sobre el del cliente clave a clave. `false` no se admite; con el `false` del cliente y nada aquí, los valores por defecto |
| `signal` | `AbortSignal` | ausente | Cancela en cualquier momento: antes de que la llamada resuelva, rechaza; después, rechaza `done`. Las dos con `CaptureAbortedError` |
| `onStarted` | `(v: HTMLVideoElement) => void` | ausente | El `<video>` con la cámara, como en `captureBaseline` |

Una opción mal formada, ningún callback, `qualityFlags: false` o un valor fuera de rango lanza
`QualityWatchRequestError` (`E_QUALITY_WATCH_REQUEST`) antes de abrir la cámara; una clave desconocida, `stopOn`
incluida (una vigilancia no corta nada), `UnknownOptionError`. Las excepciones que lancen los callbacks se tragan, y
ninguno se llama después de que la vigilancia acabe.

| `QualityValuesEvent` | Tipo | Qué es |
|---|---|---|
| `values` | `QualityValues` | Los valores de este frame, los mismos que `QualityFlagsEvent.values`; `null` es no medido |
| `face` | `boolean` | El frame trae una cara completa |
| `atMs` | `number` | Reloj de pared de la entrega, ms desde epoch (como `QualityFlagsEvent.atMs`) |

| `QualityWatch` | Tipo | Qué es |
|---|---|---|
| `stop()` | `() => Promise<QualitySummary>` | Para la vigilancia y la cámara que abrió el SDK (nunca las pistas de un stream que le pasas) y resuelve con el resumen, `steps: []`. Siempre la misma promesa; tras un corte resuelve con el resumen hasta el corte. Nunca rechaza |
| `done` | `Promise<QualitySummary>` | Resuelve con el resumen cuando la vigilancia acaba por `stop()`; rechaza con `CaptureLostError` (la cámara perdida, o el análisis de la cara que dejó de funcionar: `detectedBy` `'track-ended'`, `'track-state'` o `'codec-failed'`) o `CaptureAbortedError` (`signal`) si algo la corta antes. Si nadie la escucha, su rechazo no llega a `unhandledrejection` |

---

## 2 · `TenantConfig` — el `neuro.config.json`

**Público por construcción**: este fichero viaja al navegador, así que todo lo que lleva es
world-readable. Seis campos de primer nivel.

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

| Campo | Tipo | Por defecto | Qué hace y qué cuesta |
|---|---|---|---|
| `engineBaseUrl` | `string` | **obligatorio** | La base del Engine. Normalmente la ruta de tu proxy |
| `taxonomy.contextId` | `string` | **obligatorio** | El contexto del servicio de interpretación |
| `taxonomy.hciId` | `string` | ausente | El CHCI. Declararlo no añade ninguna llamada de validación |
| `taxonomy.situationId` | `string` | ausente | La situación. **Exige `hciId`**: sin él, `TaxonomyInvalidError` antes de abrir la cámara |
| `taxonomy.subcontextByMechanic` | `Record<string, string>` | ausente | Subcontexto **por mecánica**, que es como está el catálogo. Equivocarse **no falla**: produce un análisis con el ámbito equivocado y un 200 |
| `taxonomy.subcontextId` | `string` | ausente | Alternativa fija, para protocolos cuyas posiciones comparten mecánica. `subcontextByMechanic` gana cuando la mecánica está mapeada |
| `batchMs` / `fps` / `transcribeSteps` | ver §1 | ausentes | Los mismos de `ProtocolClientConfig`, y **lo explícito gana entero** |
| `transcribe` | ver §1.5 | ausente | Igual que los anteriores salvo que **no gana entero: se fusiona campo a campo** con lo explícito de la config — ver §1.5 |

**`defineTenantConfig()` es una red de seguridad, no una garantía.** Recorre el objeto entero
—incluidos los niveles anidados y los **valores** de cadena— y lanza si encuentra una clave cuyo
nombre normalizado contiene uno de **nueve fragmentos** (`secret`, `apikey`, `securitykey`, `token`,
`password`, `credential`, `privatekey`, `passwd`, `bearer`) o un valor con forma de JWT. `securitykey` sigue en la lista aunque nombre la
credencial del camino 1.5, que **ya no existe**: quitarla sería una regresión silenciosa para quien
copie una configuración vieja. No reconoce todas las formas de disfrazar un secreto: las
credenciales viven en el entorno de tu backend y sólo ahí.

---

## 3 · `CaptureProtocolOpts` — una captura

`client.captureProtocol(opts)`. Diecinueve campos. **Cualquier otro
lanza `UnknownOptionError` antes de tocar la cámara**, y si la opción es del cliente dice que va en
`createProtocolClient`. Un valor `undefined` no cuenta como opción.

⚠️ **`{ type: 'video', el }` dibuja el `<video>` en un canvas** en cada `requestAnimationFrame`. Si ya
tienes el fichero, `{ type: 'stream', stream: new MediaStream(video.captureStream().getVideoTracks()) }`
se ahorra esa copia (el canvas hace ~60 copias HD por segundo, y los frames capturados son los
mismos), a cambio de perder las protecciones de `{ type: 'video' }`:
el vídeo en pausa y el `capture-stalled` del final dejan de estar protegidos, las
pistas son tuyas y no existe en Safari (`INTEGRATION.es.md` §3.4, «Capturar desde un fichero de vídeo»).
⚠️ Con la pestaña en segundo plano, el navegador frena el `requestAnimationFrame` que dibuja el
canvas y la captura puede caer a ~1 frame/s. Mantén la pestaña visible.

| Opción | Tipo | Por defecto | Qué hace y qué cuesta |
|---|---|---|---|
| `userProtocolId` | `string` | **obligatorio** | La inscripción |
| `protocolMechanicId` | `string` | **obligatorio** | La posición que se captura |
| `source` | `CaptureSource` | **obligatorio** | `{ type: 'webcam' }`, `{ type: 'stream', stream }` o `{ type: 'video', el }`. `webcam` es el único que pide permiso. Con `{ type: 'video', el }` y `transcribe` se transcribe el audio del propio fichero, sin micrófono, y su `ended` es el fin de la fuente (`INTEGRATION.es.md` §3.4, puntos 3 y 8); y el modo grabación acepta también `stream` y `video` |
| `taxonomy` | `Partial<Taxonomy2>` | la del cliente | Anulación por sesión |
| `onStarted` | `(v: HTMLVideoElement) => void` | ausente | Te entrega el `<video>` para que lo montes donde quieras. ⚠️ **Con `{ type: 'video', el }` es EL sitio para arrancar el vídeo** (`v.play()`): arrancarlo antes de llamar a `captureProtocol` lo hace correr durante la preparación del SDK (varios segundos del fichero sin capturar), y después de que resuelva es tarde, porque la llamada espera el primer frame. Si sigue en pausa 0,5 s después de que arranque la fuente, `captureProtocol` lanza `CaptureStartError` diciéndolo (si llamaste a `play()`, casi seguro es la política de autoplay: `muted = true`). ⚠️ `onStarted` llega **antes** de que kodec cargue el modelo, así que el vídeo aún corre sin capturarse unos instantes: lo que protege el principio del fichero es **rebobinar antes de `step.start()`** |
| `dangerouslyIgnoreCadence` | `boolean` | **`false`** | Se salta **sólo** la guarda de cadencia. **Nunca** la de sesión sucia, que no se puede saltar con ninguna opción. Se llama así por lo que cuesta: un `force` se copia como conjuro |
| `sleepBand` | `boolean` | la del cliente | Pisa el `sleepBand` del cliente **para esta captura**, y gana. Qué significa y por qué el SDK no puede calcularlo: §1 |
| `captureId` | `string` (uuid) | minteado | El identificador de la captura; ver §1.10. Una forma que no sea uuid lanza `UnknownOptionError` |
| `triggerAnalysis` | `boolean` | **ausente = `true`** | ¿Se le pide al Engine que interprete esta captura? **Ausente es sí**, exactamente lo que hacían todas las capturas antes de que la opción existiera; sólo un `false` explícito la apaga. Con `false` el `Final` del último step viaja con `triggerAnalysis: false` y `stop()` termina en `complete` justo después de `onResult`, **sin esperar el aviso del Engine ni llamar a `/analyze` o `/analyze/stream`** — y en `timeout` si `/results` no llegó a entregarse (`E_HTTP`/`E_RESULTS_EMPTY`): nunca un `complete` sin `onResult`. Los HCIs no cambian. Un evento de fin de la interpretación que llegue por el SSE durante una captura así **se ignora**: el stream es por inscripción, así que sería de otra posición. ⚠️ **Lo que pierdes, y nada falla para avisarte:** la interpretación de esa sesión (no se llama al servicio de interpretación). La interpretación se puede pedir **después** con `client.analyze(up, pm)`, que trabaja sobre la **última** sesión `completed` de ese par (según el contrato del Engine) — la tuya, si no se ha completado otra después. `SessionReport.triggerAnalysis` deja constancia de lo que se pidió, para que una interpretación ausente no se lea como un fallo. `mechanicComplete` **no** cambia: sigue cerrando la mecánica. Va por captura y no por cliente: `createProtocolClient` la sigue rechazando (§1.8) |
| `interpretation` | `'engine' \| 'stream'` | **ausente = `'engine'`** | Quién genera la interpretación. `'engine'`: la genera el Engine una sola vez en el último `Final`, la guarda, y `stop()` espera su aviso (y llama una vez a `/analyze` si no llega). `'stream'`: el `Final` no la pide y `stop()` abre `/analyze/stream` (con `onProgress`) y, si falla, `/analyze`; una generación que el Engine **no guarda**. Con `triggerAnalysis: false` es un error de opciones; en el modo grabación se rechaza. Tipo exportado: `InterpretationMode` |
| `results` | `'fetch' \| 'skip'` | **ausente = `'fetch'`** | **Experimental.** `'skip'`: la captura termina en `complete` en cuanto el Engine da la sesión por `completed` (leída por `/sessions`, como siempre), **sin leer `/results`**: `stop()` devuelve `hcis`, `hcisByStep` y `frameCount` a `null`, y no hay `onResult` ni `results-ready`. Sin una sesión `completed` nueva dentro de `outcomeDeadlineMs`, `E_RESULTS_TIMEOUT` y `timeout`, como con `'fetch'`; un `processing.error` termina en `invalidated`, y tampoco entonces se leen los resultados. Sirve para un token que puede cerrar su captura pero no leer resultados (el Engine responde 403 ahí); los resultados los lee después quien pueda, con `client.retrieveResults(up, pm)`. ⚠️ `complete` necesita una sesión creada **después** de que empezara la captura: si ya existía una sesión de ese par con el mismo `captureId` (una página recargada con el mismo id), no se ve nunca y la captura acaba en `timeout` aunque esté entera — mintea un `captureId` nuevo en cada carga. **Exige `triggerAnalysis: false`**: cualquier otro valor (ausente incluido) lanza `UnknownOptionError` antes de tocar nada, y también un valor que no sea `'fetch'` ni `'skip'`. **Sólo en vivo**: en `mode: 'record'` y en `createRecordingClient` lanza `UnknownOptionError`. Ver [`INTEGRATION.es.md` §3.7](INTEGRATION.es.md#37--experimental) |
| `stepOrder` | `'strict' \| 'any'` | **ausente = `'strict'`** | **Experimental, todavía no recomendado**: hasta que el Engine despliegue su arreglo, una sesión cuyos steps no corrieron en el orden del plan se queda sin las HCIs de sesión, y un protocolo interpretado recibe una interpretación peor. `'strict'`: los steps corren en el orden del plan, exactamente como antes de que la opción existiera, y los paquetes son los mismos. `'any'`: los steps del plan se abren en cualquier orden y la captura puede terminar sin los `optional` que no se mostraron; cada paquete de un step lleva además el `PlanStep.pid` de ese step como `stepPid` (sólo si tiene forma de uuid), y `step` sigue siendo el `order` del plan. Cualquier otro valor lanza `UnknownOptionError` antes de tocar nada. **Sólo en vivo**: en `mode: 'record'` y en `createRecordingClient` lanza `UnknownOptionError` (el modo grabación lo admitirá más adelante). Con `'any'` el Final de cada step se retiene hasta el step siguiente o `stop()`: qué cambia eso, y sus límites, en [`INTEGRATION.es.md` §3.7](INTEGRATION.es.md#37--experimental) |
| `discardPending` | `boolean` | ausente | Sólo tras un 409 `POSITION_RESERVED` **y después de que la persona confirme**: repite la captura cerrando como **descartado** a quien ocupa la posición: una grabación pendiente o una que se envía, que ya no se podrá procesar; en `mode: 'record'` (que exige `recording.reserve`), también una captura en vivo, que se corta a mitad. Sólo `true` manda algo; el SDK nunca lo manda por su cuenta. Sobre un intento que el SDK ve en `processing`, sólo llega al Engine con la opción cuando ese intento es de otra captura (una recarga con un `captureId` nuevo); con el mismo `captureId`, o sin ninguno, rechaza antes con `E_SESSION_DIRTY`. Requiere la reserva de posición del Engine (`INTEGRATION.es.md` §7.3) |
| `mediaClock` | `() => number \| null` | ausente | Se llama en **cada frame**, en el momento en que se monta, y lo que devuelve viaja como `mediaTimeMs`: la posición del reproductor del estímulo en ese instante, en ms enteros. Devuelve `Math.round(video.currentTime * 1000)` del `<video>` del estímulo (no el de la cámara), o `null` en un step sin estímulo o cuando ya terminó. Léelo aquí y no al enviar: un paquete son ~6,6 s, y leído al enviarlo todos sus frames llevarían el mismo valor. `null`, `NaN`, un negativo o una función que lanza dejan el campo fuera, y el frame se envía igual. En `mode: 'record'` no se lee: usa `trackStimulus(order, el)` (`INTEGRATION.es.md` §4.1), y la repetición calcula `mediaTimeMs` desde el manifiesto |
| `gaze` | `GazeTracker` | ausente | El eyetracker, de `createGazeTracker()`. Con él, cada frame de kodec pasa por el eyetracker y, una vez calibrado, viaja con su bloque `gaze` (la mirada y dónde está el estímulo, en % de la ventana); sin él la captura no cambia. La calibración y los recalibrados los pide la app y los dibuja ella: §3.2. También puede llegar ya calibrado por `client.calibrateGaze()` (§3.2): sus frames llevan `gaze` desde el primero. Mientras un `calibrateGaze()` de cualquier cliente lo calibra, `captureProtocol` lanza `CalibrationInProgressError` antes de abrir la cámara. **Sólo en vivo**: en `mode: 'record'` lanza `UnknownOptionError` |
| `signal` | `AbortSignal` | ausente | Cancela el arranque. Abortado antes de que `captureProtocol` resuelva, rechaza con `CaptureAbortedError` (`E_CAPTURE_ABORTED`; su `stage` dice dónde estaba) tras soltar lo abierto: la cámara, el micrófono, el hueco del par y, si ya se había llamado a `/context`, la sesión del Engine (el SDK espera a que esa llamada acabe y la cancela). Abortado después, no hace nada: termina con `abort()` o `stop()` del handle. En grabación, igual hasta que `captureProtocol` resuelve. En `captureBaseline` vale hasta que el último paquete sale hacia el Engine. Ver §7.2 |
| `transcribe` | `false` | la del cliente | Esta captura **sin micrófono ni transcripción**, en un cliente que transcribe: la salida «seguir sin voz» sin crear otro cliente. **Sólo cabe `false`**: la transcripción se configura en el cliente (`createProtocolClient({ transcribe })`), y cualquier otro valor (`true`, un objeto, `null`, una cadena, `0`) rechaza con `UnknownOptionError` (`E_UNKNOWN_OPTION`) antes de tocar nada. Con `false` no se pide el micrófono, no se transcribe nada, el informe del arranque dice `transcription: 'not-requested'` y no salen para esta captura ni los avisos de `transcribeSteps` del cliente ni `transcription.off-on-voice-step`; los steps de voz llegan al Engine sin transcripción. Lo preparado con `prepare()`: la cara se adopta como siempre y la voz se suelta en cuanto el arranque adopta la cara (`prepared.speech: 'unused'`); no cuenta como fallo de la preparación. Una vez que una captura arrancó con lo preparado, ya no está: su cierre suelta la voz, así que tras un fallo de `first-frame` («no se ve la cara») un reintento vuelve a cargar la voz; `transcribe: false` sigue siendo la salida para no esperarla (la cara se carga otra vez, de la caché del navegador). **Sólo en vivo**: en `mode: 'record'` lanza `UnknownOptionError`, y `createRecordingClient` no la conoce |
| `qualityFlags` | `false \| QualityFlagsConfig` | el del cliente | Los flags de calidad de esta captura: manda sobre el del cliente clave a clave, y `thresholds` campo a campo; `false` los apaga para esta captura. Un valor fuera de rango o una clave desconocida lanza `UnknownOptionError` antes de tocar nada. **Solo en vivo**: en `mode: 'record'` lanza `UnknownOptionError`. Ver §1.16 |
| `onQualityFlags` | `(e: QualityFlagsEvent) => void` | ausente | Cada cambio de los flags de calidad levantados o no evaluados de esta captura, con `stepOrder` y los últimos `values` (`INTEGRATION.es.md` §3.4, «Calidad de captura»). Una excepción que lance se traga. **Solo en vivo**: en `mode: 'record'` lanza `UnknownOptionError` |

---

### 3.1 · `StepStartOpts` / `StepRunOpts` — un step

`session.step(n).start(opts?)` y `session.step(n).run(opts)`. **Cualquier otra clave
lanza `UnknownOptionError`** (`start()` en el acto, `run()` como rechazo), y `mediaId` dice que se
llama `mediaPid`. También lanza si `opts` no es un objeto —`start(pid)` a secas— o si a `run()` le
falta un `durationMs` positivo. Un valor `undefined` no cuenta como opción. `end()` no lleva opciones.
`run()` y `end()` comparan además la duración con el mínimo y el máximo del Engine (`stepDurations`, §1.13), y
`session.stepTiming()` dice cuánto lleva el step abierto.

| Opción | Tipo | Por defecto | Qué hace y qué cuesta |
|---|---|---|---|
| `durationMs` | `number` | **obligatorio en `run()`** | Cuánto dura el step: abre, espera y cierra en una sola llamada |
| `mediaPid` | `string` | **ausente = no declarado** | El media que se le **mostró** a la persona en este step, por su `pid` de `plan.steps[].media[]` (o `phases[].mediaPid` en un step cíclico). Viaja como `mediaId` en todos los paquetes del step. Un pid que no es de ese step lanza `MediaUnknownError` antes de mover nada. Se declara en el step **dueño** del media, que no siempre es donde se pinta. `null` equivale a ausente. ⚠️ No todos los despliegues del Engine guardan este campo: confírmalo antes de depender de él (`INTEGRATION.es.md` §3.4, «Decir qué media se mostró») |

### 3.2 · `gaze` — la mirada (eyetracker)

La mirada se calcula con **los mismos frames de kodec que ya se envían**: no se carga un segundo
MediaPipe y el SDK no pinta nada. El SDK lleva el proceso (cuánto dura cada punto, cuándo se mide, los
recalibrados) y la app sólo dibuja el punto que le pide `onTarget`.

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

- **Coordenadas: 0-100 en % de la ventana del navegador**, con el origen arriba a la izquierda y el
  centro en (50, 50). Pinta cada punto en ese mismo espacio (`position: fixed`, `left: x%`, `top: y%`,
  mejor a pantalla completa): la mirada sale en el espacio en el que se calibró.
- **El bloque `gaze` de cada frame** (`FrameGaze`): `region` es la mirada estable (el centro de la
  ventana de fijación), `point` la estimación filtrada, `spread` la dispersión RMS de los últimos
  150 ms en las mismas unidades (por debajo de 3,5 es fijación, `isFixating`), y `stimulus` el
  rectángulo de la **imagen** del estímulo en la ventana (`x`, `y`, `w`, `h`): sin las bandas negras de
  `object-fit: contain`, con lo recortado de `cover`, y `null` sin `setStimulus`.
- **Sin calibrar, los frames van sin `gaze`.** Un eyetracker que falla no corta la captura: el frame se
  envía igual, sin el bloque.
- `calibrate()` y `recalibrate()` necesitan **una captura en marcha**, porque se alimentan de sus
  frames: la de `captureProtocol`, o la de `client.calibrateGaze()`, que calibra antes de la baseline (abajo). Devuelven un informe (`CalibrationReport`, `RecalibrationReport`) y quedan en `gaze.history`.
  `recalibrate({ correct: false })` sólo mide cuánto se desvió la mirada, sin corregir. Los puntos por
  defecto son `DEFAULT_CALIBRATION_POINTS` y `DEFAULT_RECALIBRATION_POINTS`; `points` los cambia.
- `createGazeTracker({ glasses: true })` es el modo gafas: recalibrados más largos y con mediana.
- **No hay paso de centrado** tras la calibración: `onTarget` ya no recibe `phase: 'center'`, y el
  informe trae siempre `centered: false`, `offset` (0, 0) y `gainY` 1 (se mantienen para no cambiar su forma). El
  recalibrado fija el desplazamiento **al final**, con la mediana de sus puntos, y corrige menos cuanto más discrepan
  entre sí: un punto mal mirado ya no desplaza todo lo que viene después.
- **El modelo** resta la cabeza al iris con coeficientes fijos (giro, cabeceo y la altura de la cara en la
  imagen, por si la persona se hunde en la silla) y usa la apertura de los párpados para la vertical. En una prueba
  de 8 cuadrantes (17 sesiones, cada una evaluada sin haberla usado para ajustar):
  87,4 % de acierto frente a 73,3 % del modelo anterior. La mejora está al moverse (36 → 73 %, 31 → 76 % con gafas);
  con la cabeza quieta los dos dan 95-99 %. Límite: con la cabeza girada más de ~15° la vertical se pierde.
- **El informe de la calibración dice si salió fiable.** `quality.framesPerSecond` (caras de kodec por segundo
  mientras se calibraba), `quality.verticalSignal` (correlación entre la posición vertical del iris y la altura del
  punto mirado) y `quality.headPitchSdDeg` (cuánto varió el cabeceo entre los puntos, en grados), y `warnings`
  (`CalibrationWarning`): `low-frame-rate` (menos de 20 caras por segundo: el equipo iba cargado),
  `weak-vertical-signal` (correlación por debajo de 0,5: no distingue arriba de abajo; repetir la calibración puede
  arreglarlo), `head-moved` (más de 5°: siguió los puntos con la cabeza; repetirla pidiendo mover sólo los ojos) y
  `glasses`. La app decide: repetir la calibración o marcar esa mirada como poco fiable.
- **Lo que más importa al calibrar: la cabeza quieta, sólo se mueven los ojos.** Si la persona sigue los puntos con
  la cabeza, la calibración no enseña cómo se mueven sus ojos y ningún modelo lo arregla después. Díselo **antes** del
  primer punto. Texto recomendado: «Mira cada punto moviendo sólo los ojos. Deja la cabeza quieta.» / «Look at each
  point moving only your eyes. Keep your head still.»
- **Quién decide repetirla: `managedBySdk`.**
  - `false` (por defecto): el SDK enseña los puntos una vez y la app lee `warnings`. Si trae
    `head-moved` o `weak-vertical-signal`, lo recomendable es avisar («Has movido la cabeza. Vamos a repetirla:
    deja la cabeza quieta y mueve sólo los ojos.» / «You moved your head. Let's do it again: keep your head still
    and move only your eyes.») y volver a llamar a `calibrate()`. Con `low-frame-rate` repetir no suele ayudar.
  - `true`: lo decide el SDK. Pide las instrucciones antes del primer punto y, si la calibración sale con
    `head-moved` o `weak-vertical-signal`, pide el aviso de repetir y vuelve a enseñar los puntos **una sola vez**.
    Necesita `onNotice`, que recibe `{ kind: 'instructions' }` o `{ kind: 'repeat', reasons, attempt }`; la app
    pinta el texto y lo quita con `null`. Cada aviso dura 5 s antes de los puntos. El informe es el del último
    intento, con `attempts` (1 o 2) y `repeatedFor` (los avisos que hicieron repetir).

```ts
const r = await gaze.calibrate({
  managedBySdk: true,
  onTarget: (t) => drawPoint(t),
  onNotice: (n) => showMessage(n === null ? null : n.kind === 'instructions' ? TEXT_INSTRUCTIONS : TEXT_REPEAT),
})
```
- **Menos puntos, calibración más corta.** `points` acepta cualquier lista. En la prueba de cuadrantes (19
  sesiones, sin conexión): 25 puntos 88,8 %, 13 puntos 88,3 % (la mitad de tiempo, ~21 s), 9 puntos 86,9 %. Los 13
  son la rejilla 3×3 en 10/50/90 más (30, 30), (70, 30), (30, 70) y (70, 70). Sin confirmar todavía en una captura en directo.
- La mirada se recalcula **en cada refresco de pantalla** con la última cara de kodec, como el eyetracker original:
  su suavizado y sus tiempos están ajustados para eso. En la prueba de 8 cuadrantes: 96-98 % de
  acierto así, 85 % recalculando una vez por cara. Con la pestaña oculta el navegador no refresca y sólo cuenta cada cara.
- **`client.calibrateGaze(opts)`: calibrar antes de la baseline.** Una captura propia del cliente en vivo
  (`CalibrateGazeOptions`: `gaze`, `source` y `onTarget`; `points`, `managedBySdk` y `onNotice` como en
  `calibrate()`; y `signal` y `onStarted`, como en `captureBaseline`): abre la cámara sin micrófono, alimenta el
  tracker mientras corre `gaze.calibrate()`, deja de leer la cámara y resuelve con el `CalibrationReport` (también con
  `ok: false`). `source` es `{ type: 'webcam' }` o `{ type: 'stream', stream }`, cuyas pistas nunca se paran;
  `{ type: 'video' }` se rechaza. Nada llega al Engine y no se envía informe de arranque. El tracker se pasa luego a
  `captureProtocol({ gaze })` ya calibrado: sus frames llevan `gaze` desde el primero, y cuando vuelven las caras tras
  más de 1 000 ms sin ninguna el suavizado empieza de nuevo, así que el final de la calibración no pesa en el primer
  step. Con `keepPrepared` toma prestada y devuelve la cara como una línea base (§1.14). Una a la vez por cliente y por
  tracker (`CalibrationInProgressError`, `E_CALIBRATION_IN_PROGRESS`); opciones mal formadas, o una captura o una
  línea base del cliente en marcha, `CalibrationRequestError` (`E_CALIBRATION_REQUEST`). Sólo en vivo: en
  `mode: 'record'` lanza `UnknownOptionError`, y `createRecordingClient` no lo tiene. El flujo entero, sus errores
  y cuánto dura: [`INTEGRATION.es.md`](INTEGRATION.es.md) §3.3, «Calibrar la mirada antes de la baseline».
- **`gaze.calibratedWindow`**: la ventana (`{ width, height }`, `innerWidth` x `innerHeight`) al empezar la
  calibración, si terminó `ok: true` (aunque el tamaño cambiara entretanto); `null` si no, sin calibración, y desde que
  empieza una nueva (también `gaze.history.calibration`). `recalibrate()` no la cambia.
- **`gaze.window-changed`** (`onWarning`): con un tracker calibrado, la captura compara el tamaño de la ventana
  (`innerWidth` x `innerHeight`) con el de la calibración cuando lleva 500 ms quieto; con más de 4 px de diferencia en
  algún lado, un aviso por episodio, con los dos tamaños. La mirada se sigue enviando. En el móvil, la barra de
  direcciones al aparecer u ocultarse cambia `innerHeight` más de 4 px y lo dispara. Calla mientras el tracker no está
  calibrado y mientras está en `calibrate()` o `recalibrate()`. Entra en pantalla completa antes de calibrar y mantenla;
  el zoom del navegador también lo dispara. Tras el aviso, un `calibrate()` completo: que `recalibrate()` baste no está
  medido. No ve una ventana movida a otro monitor del mismo tamaño, el zoom por pellizco, un iframe desplazado, ni otra
  cámara o resolución.
- **Sólo en vivo.** `gaze` en `mode: 'record'` o en `createRecordingClient` lanza `UnknownOptionError`:
  una grabación se procesa más tarde, sin la pantalla en la que se calibró.
- ⚠️ **Con el modelo anterior (un portátil, una persona):** error de 7-9
  unidades con la cabeza quieta y de 27-46 al moverse. Las regiones se distinguen bien; el punto exacto no.

## 4 · `TranscribeConfig` — la voz

**Trece campos.** Todos se pasan tal cual al proveedor; con el proveedor de kodec (`makeKodecStt`) llegan a
`enableLocalTranscription()`.

El precio de entrada, antes de mirar ninguna opción: **el micrófono** y **~145 MB** de reconocedor
en el dispositivo de quien está delante.

| Opción | Tipo | Por defecto | Qué hace y qué cuesta |
|---|---|---|---|
| `language` | `string \| null` | **el idioma de la página** | ⚠️ **Omitirlo no es autodetección**: kodec fija el `<html lang>` (o `navigator.language`). `null` es lo que pide autodetección, y con las locuciones de 2-6 s que produce el VAD, Whisper predice inglés y devuelve el texto **traducido**, bien puntuado y mal, sin un solo error. Qué pasó de las tres cosas se lee en `SessionReport.transcriptionSetup.languageSource` |
| `model` | `string` | el de kodec | Id o URL del modelo. **Emparéjalo con `dtype`** |
| `dtype` | `string` | el de kodec | 🔴 Un `model` explícito sobre un ejecutor WASM **sin `dtype`** es un **rechazo**, no un repliegue (`blocker: 'dtype-required'`). Se ve sólo en campo: un portátil con WebGPU no está en ese camino, así que la configuración funciona en tu máquina y se niega en el móvil. `q8`/`int8`/`uint8` no arrancan hoy; `fp32` funciona y cuadruplica la descarga |
| `allowWasmWorker` | `boolean` | **`false`** | **La opción más valiosa de esta tabla.** Permite transcribir en dispositivos **sin WebGPU utilizable**, que si no nunca podrán tener voz. Levanta **sólo** el requisito de WebGPU: la escalera de memoria y el veto por coste de vídeo siguen consultándose. Lo que aceptas es el primer intento: en un móvil iOS sin WebGPU, cargar los pesos perdió la pestaña 4 de 4 veces. Y el coste que ningún «sin parones» enseña: en un móvil Android de gama alta el texto llegó **21-25 s** después de hablar, tras **95,5 s** para tener el modelo listo. Con esta opción el Worker es la condición: si la puerta abrió sólo por ella y el Worker no arranca, **no hay transcripción** (ya no se cae al hilo principal, que congelaba el vídeo): llega un `codec.error` con `wasm-needs-worker` (con `workerFailedBecause` y `workerBlockedByCsp`), el aviso `stt` lleva en su mensaje `SessionReport.transcriptionLoad` con `reason: 'needs-worker'` y la captura sigue sin voz |
| `device` | `'webgpu' \| 'wasm' \| null` | autodetección | ⚠️ **Casi nunca es lo que quieres.** `'wasm'` **se salta el veto por coste de vídeo**: lo que una sesión anterior aprendió en ese dispositivo sobre la transcripción matando la captura no vuelve a llegarle a nadie. Existe porque WebGPU tiene fallos documentados en Safari/iOS. Un martillo, no un interruptor |
| `minAvgLogprob` | `number \| null` | **-1.0, activo** (kodec) | Descarta transcripciones por debajo del umbral. `null` **mide sin filtrar** — «apagado» aquí es un valor, no una ausencia. Lo descartado sigue siendo observable en `transcript-discarded` y en `SttDiagnostics.discardedLowConfidence`. ⚠️ Desde kodec 4.1.3 un corte `max-length` de 15 s que queda por debajo **no se tira de entrada**: se reintenta partido en dos mitades (sólo con la inferencia en el worker), y lo rescatado sale con `retried: true`; cuéntalo en `SttDiagnostics.retriedSplit` / `recoveredMs` (ver `TRANSCRIPTION-AND-BUNDLERS.es.md` §9). Bajar el umbral no es la vía: según kodec, el habla real limpia puntúa hasta −1,198 en su corpus público |
| `vad` | `Record<string, unknown>` | el de kodec | Umbral, silencio, longitud mínima/máxima de locución y `minVoicedRatio` (0.30 por defecto): la única defensa contra Whisper inventando frases sobre ruido que corre **antes** de pagar la inferencia. ⚠️ **Ponlo a 0 si el caso de uso incluye susurros**: susurrar no es sonoro y se descarta |
| `sileroVad` | `false \| true \| 'measure' \| {…}` | **`false`** | Silero como compuerta por locución. `'measure'` lo carga y **anota su veredicto sin descartar nada** — modo calibración. Cuesta **2,2 MB** de modelo y **~46 ms por segundo** de audio, y reutiliza la sesión de onnxruntime que ya está cargada |
| `diarization` | `boolean \| {…}` | **`false`** | Separación de hablantes en kodec. Este SDK todavía no expone el hablante en `SttUtterance`: encenderla hoy no te da ningún campo nuevo |
| `progress` | `boolean` | **`false`** | Emite `model-progress` para pintar una barra. 🔴 **No es por el número de eventos:** con callback de progreso, transformers.js lee el cuerpo por trozos, y en un origen sin `Content-Length` reasigna y copia el búfer entero **en cada trozo** — miles de copias de un búfer de 145 MB que crece, justo en los dispositivos cuya pestaña ya muere de memoria. También es lo que hace que `SessionReport.modelDownload` deje de ser `null` y, donde kodec no pre-descarga la voz, lo único que da bytes y atasco a la etapa `speech` del arranque (§7.2, `timeouts.speech.stallMs`). ⚠️ **Con la voz adoptada de `prepare()`, `SessionReport.modelDownload` queda `null` aunque `progress` sea `true`**: el reconocedor adoptado ya está cargado y no tiene progreso que contar; los bytes de esa descarga están en la etapa `speech` del informe de arranque |
| `repetitionLoop` | `boolean \| {…}` | el de kodec | El filtro de bucles de repetición. **El SDK no elige umbral a propósito:** las dos poblaciones casi se tocan (36 tokens repetidos en habla real contra 40 en el caso patológico más corto), y la risa, un «no no no» y un cántico son exactamente los momentos que a un códec afectivo le importan. Mide primero con `SttDiagnostics.discardedRepetitionLoop` |
| `transformers` | `unknown` | ausente | Un módulo de transformers.js **ya importado**. Saca la librería del camino de red entera |
| `selfHost` | `{ modelHost?, transformersUrl?, wasmPaths? }` (`wasmPaths`: un prefijo de texto que acaba en `/`, bajo el que kodec pide la pareja de onnxruntime del dispositivo, u objeto `{ wasm?, mjs? }` que llega a kodec tal cual; qué pareja servir, y el fallo `stt-runtime-missing`, en la guía de transcripción, §10) | los CDN de kodec | De dónde salen los ficheros del reconocedor. Sin esto, **cada sesión revela la IP del usuario final a un CDN de terceros** — que no es un compromiso que nadie deba descubrir en una revisión de privacidad. Los tres hacen falta juntos para un despliegue realmente offline o con CSP estricta |

**Dos opciones de kodec que esta interfaz deliberadamente NO lleva**: `proxy` (el worker proxy de
onnxruntime, que por palabras de kodec «no se consiguió hacer funcionar en absoluto») y
`transcriberUrl` (marcada `@deprecated … Ignored.` en kodec: lo único que hace es un `console.warn`). Una opción pública inerte es
peor que una que falta.

---

## 5 · `ModelSelection` y `ChannelSelection` — el precio en fotogramas

Son dos cosas distintas que se confunden: **`models` decide qué calcula kodec**, y **`channels`
decide qué de lo calculado se pega al fotograma que viaja al Engine**.

### 5.1 · `ModelSelection` — qué modelos carga kodec

```ts
// …
const models = { hands: true, body: false }
```

Dos campos, `hands` y `body`, los dos `false` por defecto. La cara siempre está y no se negocia: es
lo que produce los landmarks que el Engine consume.

**El precio en un móvil Android de gama alta** (rangos de varias sesiones):

| Qué se carga | fps |
|---|---|
| Sólo cara | **8,2 – 21,2** |
| Cara + manos | **2,2 – 9,5** |
| Cara + manos + cuerpo | **0 – 7,0** |

⚠️ Son **rangos** a propósito: la dispersión dentro de una misma sesión (13 → 8,8 → 10,4 en una sola
sesión) es mayor que la mayoría de diferencias que alguien querría concluir. Y hay un efecto de
segundo orden: **el estimador de pulso deja de estimar por debajo de 8 fps**, así que encender las
manos es la diferencia entre que el pulso funcione y que no.

### 5.2 · `ChannelSelection` — y lo que el Engine hace con ellos

```ts
// …
const channels = { pulse: true, audio: false, hands: false, body: false }
```

Cuatro campos —`pulse`, `audio`, `hands`, `body`—, los cuatro `false` por defecto. Apagado significa
que **la clave no está en el fotograma**, no que esté presente y vacía: el esquema del Engine es
estricto.

> 🔴 **El Engine acepta `rppg`, `audio`, `hands` y `body` con 202 y los descarta.** Ninguno llega al
> servicio de interpretación. Los HCIs que devuelve un análisis son **todos faciales y de mirada**; no
> hay ni uno derivado de pulso, voz, manos o cuerpo.

Lo que eso significa como decisión: **hoy estos canales cuestan fps en el cliente y no producen nada
en el Engine.** El coste no está en el cable —son ~0,92 % del paquete— sino en que tener algo que
mandar obliga a cargar los modelos de la §5.1. El mecanismo se mantiene porque se espera que manos y
cuerpo acaben pidiéndose, y el SDK avisa cuando enciendes uno.

Lo que sí siguen sirviendo, y por eso existen: **pintarlos en el cliente**. `onSignals` te entrega el
paquete entero sin que nada de esto esté encendido y sin que nada viaje.

---

## 6 · `KodecTuning` — las perillas de kodec

Siete campos. **Nada de aquí cambia un valor por defecto:** lo que no se pone, no se pasa, y kodec aplica el suyo.

| Opción | Tipo | Por defecto | Qué hace y qué cuesta |
|---|---|---|---|
| `delegate` | `'auto' \| 'GPU' \| 'CPU'` | el de kodec | **La que tiene dientes.** En un portátil con GPU integrada AMD, con los tres modelos cargados: **26,9 fps en GPU contra 11,1 en CPU** en modo VIDEO, y **21,6 contra 7,2** en modo IMAGE. Fijar `'CPU'` además **desactiva el repliegue automático de kodec**, así que la inicialización falla en vez de degradarse en silencio — que es justo lo que quiere quien está diagnosticando un driver |
| `capture` | `'auto' \| 'mstp' \| 'rvfc'` | el de kodec | La ruta de captura de fotogramas |
| `visionUrl` | `string` | el CDN de kodec | Dónde está MediaPipe Tasks Vision |
| `wasmUrl` | `string` | el CDN de kodec | Dónde están los binarios WASM |
| `faceModel` / `handModel` / `poseModel` | `string` | los de kodec | Los tres modelos, autoalojados |

Las cuatro URL existen para despliegues que **no pueden** —o no deben— alcanzar un CDN de terceros.
Con la transcripción encendida el dispositivo del usuario final descarga ~145 MB, y una CSP estricta
lo bloquea; ahí es donde estas opciones dejan de ser un lujo.

---

## 7 · Lo demás que el paquete exporta

Valores y tipos que no son configuración pero sí superficie pública, y que se usan poco hasta que
hacen falta mucho.

| Símbolo | Para qué |
|---|---|
| `KodecSttRefused` | La excepción que lanza el seam de transcripción cuando kodec dice que no. Lleva el motivo estructurado en `.detail`. **Un `catch` que no la conozca sólo ve un `Error` genérico**, y ahí se pierde la diferencia entre «este aparato no puede» y «este aparato ya midió que le cuesta el vídeo» |
| `STT_BLOCKERS` | Los cinco motivos posibles, **como valor** y no sólo como tipo: se puede iterar, y un `switch` exhaustivo se puede comprobar contra él |
| `sttBlockerOf(e)` | Saca el motivo de un error, o `undefined` si no lo lleva. Lee un motivo de `STT_BLOCKERS` tal cual, o el `reason` del objeto de corte de kodec (`TranscriptionCut`) cuando dice `when: 'at-the-gate'`, que es la negativa de la propia puerta de kodec. Deliberadamente estrecho: nunca devuelve el objeto, ni un corte a mitad de sesión (`'while-running'`), porque eso convertiría el campo en algo sobre lo que nadie puede ramificar |
| `normalizeSource(src)` | Convierte un `MediaStream`, un `<video>` o un `CaptureSource` en un `CaptureSource`. Útil si montas tu propia fuente de frames y quieres aceptar las tres formas sin repetir la comprobación. `{ type: 'frames' }` (repetición) lanza `E_UNKNOWN_OPTION` en vez de caer en la webcam |
| `StepDurationError` | El error `E_STEP_DURATION` de `stepDurations: 'enforce'` (§1.13). Un `ProtocolUsageError`, como los demás errores de uso. También en `@neurologyca/capture/record` |
| `StepTiming`, `StepDurationsMode` | Los tipos de `session.stepTiming()` y de la opción `stepDurations` (§1.13). También en `@neurologyca/capture/record` |
| `createGazeTracker(opts?)`, `DEFAULT_CALIBRATION_POINTS`, `DEFAULT_RECALIBRATION_POINTS` | El eyetracker que se pasa como `captureProtocol({ gaze })`, y sus rejillas por defecto: 25 puntos para calibrar y 5 para recalibrar (§3.2) |
| `CalibrateGazeOptions`, `CalibrationRequestError`, `CalibrationInProgressError` | Las opciones de `client.calibrateGaze()` y lo que lanza antes de abrir la cámara: `E_CALIBRATION_REQUEST` (opciones mal formadas, o una captura o una línea base del cliente en marcha) y `E_CALIBRATION_IN_PROGRESS` (una calibración ya en marcha en ese cliente o en ese tracker). Los dos son `ProtocolUsageError` (§3.2; [`INTEGRATION.es.md`](INTEGRATION.es.md) §7.2) |
| `WatchQualityOptions`, `QualityValuesEvent`, `QualityWatch`, `QualityWatchRequestError`, `QualityWatchInProgressError` | Las opciones de `client.watchQuality()`, su evento por frame, con qué resuelve, y lo que lanza antes de abrir la cámara: `E_QUALITY_WATCH_REQUEST` (opciones mal formadas, o una captura o una línea base del cliente en marcha) y `E_QUALITY_WATCH_IN_PROGRESS` (una vigilancia ya en marcha en ese cliente; también lo lanzan `captureProtocol`, `captureBaseline` y `calibrateGaze` mientras está en marcha). Los dos son `ProtocolUsageError` (§1.17; [`INTEGRATION.es.md`](INTEGRATION.es.md) §7.2) |
| `consumeSse(stream, onEvent)` | Lector de SSE puro: consume un `ReadableStream` y llama a `onEvent(event, data)` por cada trama, con el JSON ya parseado. Sin `fetch` y sin DOM. Tiene un tope de 4 MB de búfer, para que un stream que nunca cierre una trama no se coma la memoria de la pestaña |
| `PlanStep.pid` | **Experimental** (sólo se envía con `stepOrder: 'any'`, [`INTEGRATION.es.md` §3.7](INTEGRATION.es.md#37--experimental)). El id público del step en el guion del Engine, en todo plan (`plan.steps[].pid`); `null` cuando el Engine no lo manda. Con `stepOrder: 'any'` viaja como `stepPid` en los paquetes del step (§3); con `'strict'` nada lo envía |

### 7.1 · `@neurologyca/capture/helpers` — plataforma y datos, sin DOM, estilos ni textos

Lo que hacía `<neuro-capture>` (retirado) y ahora es tuyo (pantalla encendida, aviso al cerrar la pestaña, fallos de cámara y
micro, vertical, `POSITION_RESERVED`), como cinco funciones del SDK para que no lo copie cada integrador a su manera.
Están en su propia entrada, `@neurologyca/capture/helpers`, **y también en `.` y en `window.NeuroCapture`** (el CDN).
Ninguna crea un elemento, inyecta un estilo ni lleva una frase para la persona: devuelven datos y el texto es tuyo.
La entrada no importa kodec, ni la sesión, ni el transporte, ni el plan, así que cabe en una página que sólo graba.

| Símbolo | Para qué |
|---|---|
| `keepScreenOn()` | Pide `navigator.wakeLock` (`'screen'`) y lo vuelve a pedir cuando la pestaña vuelve a estar visible (el navegador lo suelta al ocultarla). Devuelve `{ supported, release }`: sin la API (o sin `document`), `supported: false` y un `release()` que no hace nada. **`supported: true` sólo dice que la API existe, no que el bloqueo esté cogido**: si el navegador rechaza la petición (una Permissions-Policy, el ahorro de batería, la pestaña oculta) el SDK se lo calla y sigue, porque mantener la pantalla encendida es un «mejor esfuerzo» que nunca para una captura. `release()` lo suelta para siempre, también un bloqueo que llegue después de llamarlo. Una pantalla que se apaga puede silenciar la cámara |
| `guardUnload(isUnsafe?)` | Instala un `beforeunload` que avisa al cerrar la pestaña mientras `isUnsafe()` dé `true` (por defecto, siempre) y devuelve la función que lo quita. El texto lo pone el navegador; en móvil puede no salir nada. Un `beforeunload` instalado saca la página de la caché atrás/adelante en Firefox aunque `isUnsafe()` diga `false`: instálalo sólo durante el tramo inseguro (una grabación sin subir) y quítalo en cuanto acabe. El SDK no instala ninguno por su cuenta |
| `classifyMediaError(e, env?)` | Traduce un fallo de `getUserMedia`, de `MediaRecorder` o del SDK a un `MediaProblem`, o `null` si no es un fallo de medios (un 409, la red). Cada campo de `env` que no des (`isSecureContext`, `hasMediaDevices`) se lee de la página (`isSecureContext`, `navigator.mediaDevices`), campo a campo: un `env` parcial no pierde `'insecure-context'`. Tabla abajo |
| `MediaProblem` | `'denied' \| 'no-device' \| 'in-use' \| 'constraints' \| 'insecure-context' \| 'no-frames' \| 'recorder-unsupported' \| 'model-load'` |
| `waitForPortraitOrientation(opts?)` | La misma regla de vertical que aplica el modo grabación: en móvil y tableta espera a que el dispositivo esté en vertical; en escritorio resuelve al momento, y sin `window` (render en servidor, un worker) también, con `handheld` el que hayas dado o `null`. Devuelve `{ handheld, waited }`; `opts.handheld` sustituye a la detección (como `recording.handheld`) y `opts.signal` la aborta (la promesa se rechaza). Qué enseñar mientras espera es tuyo |
| `startOrAsk(start, ask)` | Llama a `start(false)`; si el Engine responde 409 `POSITION_RESERVED`, llama a tu `ask(holder)` (`holder` es el `PositionHolder` del 409, o `null`) y sólo si devuelve `true` repite con `start(true)` — pásalo como `discardPending`. Con `false`, resuelve `null`. Cualquier otro error pasa intacto. Con `holder.receivingPackets: true` no pregunta y vuelve a lanzar el `POSITION_RESERVED`: esa grabación ya se está enviando y el Engine no deja descartarla. El SDK nunca descarta por su cuenta |
| `PositionHolder` | El tipo del argumento de `ask`; también exportado desde `/helpers` |
| `describeDevice(nav?)` | Lo que dice el navegador del dispositivo, antes de capturar: `{ handheld, os, browser }` (`CaptureDevice`), inferido del user-agent, de los puntos táctiles y, en Chromium, de `userAgentData.mobile` (sólo para `handheld`), nunca medido; un campo que no se puede saber va `null`, y los tres sin `navigator`. `nav` (`NavigatorLike`: `userAgent`, `maxTouchPoints?`, `userAgentData?`) sustituye al de la página. La misma clasificación que `SessionReport.device`, sin `input` ni `track`, que sólo conoce una captura; sus límites, en [`INTEGRATION.es.md` §3.6](INTEGRATION.es.md#36--pantalla-de-preparación-y-arranque-lento), «El dispositivo de la captura». Nunca lanza. También en `@neurologyca/capture/record`, donde no conoce `recording.handheld` |
| `CaptureDevice`, `CaptureTrackInfo`, `SessionDevice`, `NavigatorLike` | Los tipos de `describeDevice` y de `SessionReport.device` (`SessionDevice`: `CaptureDevice` más `input` y `track`); también exportados desde `/record` y `/replay` |

**`classifyMediaError`: la tabla.** ⚠️ Sale de la documentación pública de cada nombre de `DOMException`, no de
probarlo navegador por navegador. Con transcripción, cámara y micrófono son un solo permiso.

| Error | Código |
|---|---|
| `NotAllowedError`, `SecurityError` | `'denied'` |
| `NotFoundError` | `'no-device'` |
| `NotReadableError`, `AbortError` | `'in-use'` |
| `OverconstrainedError` | `'constraints'` |
| Cualquiera de los de arriba en una página no segura (`isSecureContext: false`) o sin `mediaDevices`; y, sin `mediaDevices`, **cualquier** `TypeError` (su mensaje cambia de un navegador a otro, así que no se distingue el de `navigator.mediaDevices.getUserMedia` de otro) | `'insecure-context'` |
| `CaptureStartError` (`E_CAPTURE`) con `stage: 'face-model'` (el modelo de la cara no cargó) | `'model-load'` |
| `CaptureStartError` (`E_CAPTURE`) en cualquier otra etapa (la fuente no dio fotogramas, o kodec se negó a arrancar con ella) | `'no-frames'` |
| `CaptureAbortedError` (`E_CAPTURE_ABORTED`: cancelaste el arranque) | `null` |
| `PrepareError` (`E_PREPARE`: la preparación falló, se canceló o había una captura arrancando) | `null` |
| `RecorderUnsupportedError` (`E_RECORDER_UNSUPPORTED`) | `'recorder-unsupported'` |
| Cualquier otra cosa | `null` |

Las dos clases del SDK se reconocen también por su `code`, no sólo con `instanceof`: en CommonJS cada entrada lleva su
propia copia de las clases.

### 7.2 · El arranque: `startup`, `onStartupStage`, `signal` y su informe

Todo `captureProtocol()` —en vivo y en grabación— y todo `captureBaseline()`, `client.calibrateGaze()` y `client.watchQuality()` tienen un **arranque**: lo que pasa desde que la llamada se acepta hasta que resuelve o rechaza. Una opción mal puesta se rechaza antes del arranque, sin etapas ni informe. Un rechazo de las lecturas del Engine (`E_SESSION_DIRTY`, la cadencia, una posición ocupada, un `captureId` en uso) tampoco cuenta como arranque: `engine-setup` termina `failed` con `reason: 'refused'` y no hay informe. Lo gobiernan dos opciones del cliente, `startup` (`StartupOptions`) y `onStartupStage`, en `createProtocolClient` y en `createRecordingClient` (no se pueden pasar a `captureProtocol()`), y una de cada captura, `signal` (§3). Una clave desconocida, también anidada, lanza `E_UNKNOWN_OPTION` al construir el cliente. Cómo se usan juntas, con un ejemplo que corre: [`INTEGRATION.es.md` §3.6](INTEGRATION.es.md#36--pantalla-de-preparación-y-arranque-lento).

#### `startup`

| Clave | Tipo | Por defecto | Qué hace |
|---|---|---|---|
| `timeouts.vision.totalMs` | `number \| null` | **120 000** | Lo que puede tardar la carga visual de kodec (la cara, y manos y cuerpo si `models` los pide), contado **desde que se concede la cámara**: un permiso lento no lo gasta. Lo hace cumplir kodec: el SDK le pasa lo que queda del plazo justo antes de empezar la carga. Si vence, la llamada rechaza con `CaptureStartError` (`stage: 'face-model'`, `reason: 'timeout'`), la cámara se apaga, el hueco del par queda libre y `onReport` llega con su `startup`. Son ~15–25 MB: corta por debajo de ~1–1,7 Mbps |
| `timeouts.vision.stallMs` | `number \| null` | 20 000 | Lo que puede pasar la carga del modelo de la cara (`face-asset`) sin un byte nuevo antes de que kodec la marque `stalled`: `face-model` pasa a `stalled` y sale el aviso `startup.stalled` con `stage: 'face-model'`. **Avisa, no corta**, una vez por atasco. Con `null`, el estado cambia igual a los 20 s fijos de kodec (y el evento trae su `userMessage`), pero no sale el aviso. Si la fuente no le pasa el umbral a kodec, kodec usa sus 20 s y el aviso cita esa cifra. Sólo cubre los ficheros `.task`: el módulo y el WASM de MediaPipe no cuentan bytes ni se atascan, así que una descarga del WASM parada no avisa y acaba en `vision.totalMs` |
| `timeouts.speech.totalMs` | `number \| null` | **600 000** | Lo que puede tardar **todo** el arranque de la voz: la espera de vídeo, la comprobación previa y la carga del modelo, también con un proveedor propio de `makeStt`. Si vence, aviso `stt` con `reason: 'timeout'`, la etapa `speech` termina `failed` y la captura **sigue sin voz**. Un solo reloj: con el proveedor de kodec, el SDK acota la espera y la comprobación y le pasa a kodec lo que queda para la carga. Cómo acabó la carga se lee en `SessionReport.transcriptionLoad` (`{ outcome, stage, reason, ms }`): un `reason: 'timeout'` ahí siempre viene con este aviso, pero no al revés, porque `null` es «la carga no llegó a intentarse», no «todo fue bien» (también si el plazo vence en la espera o la comprobación, antes de la carga, y tras un abort durante el arranque de la voz). Son ≈ 170 MB (145 MB de pesos, el runtime y la librería): corta por debajo de ~2,3 Mbps |
| `timeouts.speech.stallMs` | `number \| null` | 20 000 | Sin un byte nuevo de la voz (`stt-weights` o `stt-runtime`) durante este tiempo, kodec marca la sub-etapa `stalled`, `speech` pasa a `stalled` y sale el aviso `startup.stalled`: **avisa, no corta**, una vez por atasco. kodec cuenta los bytes de la voz por defecto sólo cuando la pre-descarga: no en Safari ni en iOS, y sólo con el modelo que kodec elige para el dispositivo, transformers.js 4.2.0 por URL en el worker y onnxruntime como pareja `{ wasm, mjs }` (WebGPU con JSPI; `selfHost.wasmPaths` como objeto con las dos claves; o como texto, salvo con WebGPU sin JSPI). WebGPU sin JSPI, WASM sin `wasmPaths`, un módulo `transformers` inyectado o un `model` explícito significan que no hay bytes ni atasco de la voz por defecto; ahí sólo los da `transcribe.progress: true`, y entonces este plazo vale para `stt-weights`. Con `null`, el estado cambia igual a los 20 s fijos de kodec (y el evento trae su `userMessage`), pero no sale el aviso. `stt-library` y `stt-session`, que no cuentan bytes, nunca se atascan, y un proveedor propio que no use kodec no recibe aviso de atasco. Con un `makeStt` propio (también `makeKodecStt()` sin `limits`) este umbral no le llega a kodec: kodec usa sus 20 s y el aviso cita esa cifra |
| `timeouts.gateMs` | `number \| null` | 5 000 | Lo que se espera a la comprobación previa de la voz (`canTranscribe`) y al diagnóstico del dispositivo. Lo que no conteste a tiempo queda sin saber (`unknown`) y la voz sigue el camino de kodec. **Acota el diagnóstico, nunca la captura**, pero la llamada espera, antes de resolver, lo que quede de él: subirlo puede alargar el arranque. Con `null`, la comprobación previa se espera lo que tarde y la llamada resuelve sin esperar al diagnóstico (el informe puede quedar con `device` en `running`). En una preparación es un plazo exterior que no corta nada, y `null` espera a la puerta de la voz lo que tarde, y al diagnóstico sólo una preparación que no pide ningún modelo (más abajo, «Qué hace `client.prepare()` con cada parte») |
| `locale` | `'es' \| 'en'` | ver debajo | El idioma de las frases |
| `messages` | `Partial<Record<StartupMessageKey, string>>` | ausente | Sustituye frases, clave a clave. Una clave que no existe lanza `E_UNKNOWN_OPTION` |
| `report.url` | `string` | — | A dónde se envía el informe de arranque: una URL http(s), absoluta o relativa. **Sin `report` no sale nada de la página** |
| `report.on` | `'all' \| 'failures'` | `'all'` | Con `'failures'` sólo se envían los arranques que no fueron bien (la tabla de `outcome`, abajo) |
| `report.context` | `Record<string, string>` | ausente | Hasta 8 claves con valores de hasta 128 caracteres, que viajan tal cual en el informe para cruzarlo con tu usuario. El SDK no pone nada ahí |
| `includeUserAgent` | `boolean` | `true` | Con `false`, `userAgent` y `uaVersionToken` salen `null` en el envío **y** en `SessionReport.startup`. Va fuera de `report` porque también gobierna el informe de la sesión cuando no hay `report.url` |

Cada `*Ms` es `null` o un número finito mayor que 0 (un 0 lanza `E_UNKNOWN_OPTION`); `null` quita ese tope y omitir la clave deja el defecto. Los defectos están elegidos para cortar sólo lo que de otro modo parecería no acabar nunca; bájalos si tu pantalla prefiere esperas cortas. `getUserMedia`, la espera de la orientación y `getToken` no tienen tope: dependen de la persona o de ti, y `signal` las cancela. En `createRecordingClient`, `startup.timeouts.vision` y `startup.timeouts.speech` no hacen nada (una grabación no carga modelos) y avisan `recording.option-ignored`; `startup.timeouts.gateMs` sí se lee.

**El idioma.** Sin `locale`, las frases salen en el idioma de `transcribe.language` (ya fusionado con el del tenant) si empieza por `es` o `en`; si no, en el de `navigator.language` con la misma regla; si tampoco, en inglés. En grabación cuenta el `transcribe.language` del tenant, no un `transcribe` del cliente, que una grabación no lee.

#### `onStartupStage` y `StartupStageEvent`

Se llama en cada cambio de una etapa, con un `StartupStageEvent`. Lo que no se sabe es `null` (o `'unknown'`), nunca `0`, salvo `ms`, que es 0 en una de las siete etapas que nunca empezó (en una sub-etapa es la cifra de kodec, o `null` si no la sabe). Si tu callback lanza, el SDK lo ignora y sigue.

| Campo | Qué es |
|---|---|
| `startupId` | Aleatorio por arranque; el mismo que lleva su informe |
| `kind` | De qué arranque es el evento: `'capture'`, `'baseline'`, `'prepare'` (una preparación), `'calibration'` (`client.calibrateGaze()`) o `'quality-watch'` (`client.watchQuality()`, que, como una calibración, no congela ni envía informe). Con una preparación en marcha pueden llegar eventos de dos `startupId` intercalados |
| `stage` / `parent` | La etapa (tabla de abajo) o una sub-etapa de la carga de kodec (`STARTUP_SUB_STAGES`: `vision-runtime`, `face-asset` y `vision-create` bajo `face-model`; `stt-library`, `stt-weights`, `stt-runtime`, `stt-session` y `vad` bajo `speech`). `parent` es la etapa de una sub-etapa y `null` en las siete etapas. Una sub-etapa trae `pending` (`'provisional-video-veto'` o `'another-load'`) cuando espera, su `ms` puede ser `null` y no trae frase (`messageKey` `null`). Una sub-etapa dice la última palabra de kodec (puede volver de `failed` a `running` si kodec reintenta); cuando su etapa termina, las que siguen abiertas se cierran con el estado y el motivo de su etapa, y lo que kodec diga después ya no cuenta |
| `status` / `reason` / `blocker` | Su estado; `reason` sólo con `failed`, `blocker` sólo con `skipped` |
| `ms` | Lo que lleva o llevó la etapa (0 si nunca empezó); en `face-model`, desde la cámara concedida. En una sub-etapa, el de kodec, o `null` si no lo sabe |
| `bytes` / `total` / `bytesPerSec` | En las sub-etapas que descargan (`face-asset`, `stt-weights`, `stt-runtime`), los suyos; en `face-model` y `speech`, la suma de las suyas. `null` cuando kodec no los da (en la voz, ver `timeouts.speech.stallMs`). `total` es `null` mientras alguna no diga su tamaño. `bytesPerSec` lo calcula el SDK sobre los últimos 2 s, y es `null` con menos de dos muestras |
| `source` | `'cache' \| 'network' \| 'unknown'`. En una sub-etapa, lo que dice kodec; en `face-model` y `speech`, `'network'` si alguna de sus sub-etapas vino de la red y `'cache'` si todas salieron de la caché. Con el host por defecto de kodec, `face-asset` no puede saberlo (no manda `Timing-Allow-Origin`) y queda `'unknown'` |
| `messageKey` / `userMessage` | La clave de la frase y su texto, en el idioma del arranque. `null` en una etapa que falla `unsupported`: la fuente no se pudo usar y explicarlo es cosa tuya |

#### Las etapas

`STARTUP_STAGES` las lista en orden. Una grabación sólo pasa por `engine-setup`, `device`, `camera` y `engine-session`. Una calibración pasa por `engine-setup`, `device`, `camera`, `face-model`, `first-frame` y `speech` (siempre `skipped`, con `'not-requested'`), nunca por `engine-session`: no llega `startup.ready`, y su arranque termina con el primer `onTarget` u `onNotice`.

| Etapa | Empieza | Termina `done` | Termina `failed` o `skipped` |
|---|---|---|---|
| `engine-setup` | Al aceptarse la llamada | Antes de abrir la cámara | Una lectura del Engine falla (`error`) o rechaza la captura (`refused`, sin informe); un abort (`aborted`) |
| `device` | A la vez, en paralelo: nunca retrasa la cámara | Con el diagnóstico, al vencer `gateMs`, o cuando el arranque falla, se aborta o se rechaza (lo que no contestó queda `unknown`) | Nunca falla: sus resultados son `pass`, `warn`, `fail` o `unknown` |
| `camera` | `getUserMedia` | Pista concedida | Un error de cámara (`error`) o un abort; con una fuente `stream` o `video`, `skipped` con `blocker: 'not-requested'` |
| `face-model` | Cámara concedida | Modelo visual listo | `vision.totalMs` (`timeout`), un error de carga (`error`), kodec se niega a arrancar con la fuente antes de cargar nada (`unsupported`) o un abort |
| `first-frame` | Tras `face-model` | Primer fotograma | 15 s sin fotograma (`timeout`), un `<video>` que no arranca (`unsupported`) o un abort |
| `speech` | Al empezar a arrancar la voz | La voz lista | `speech.totalMs` (`timeout`), un error (`error`) o un abort; `skipped` con el `blocker` de kodec si la puerta dice que no, o con `'not-requested'` sin transcripción (siempre en `captureBaseline` y en una calibración). En una preparación, además, `'not-prepared'` (la voz no se adelantó en este dispositivo o nivel; la captura la descargará al empezar) y `'gate-timeout'` (la puerta de la voz no contestó dentro de `gateMs`, contado desde la llamada); ninguno de los dos lleva frase |
| `engine-session` | Tras `speech` | La llamada resuelve | `/context` o `/query` fallan (`error`) o un abort. En `captureBaseline` cubre la captura entera, hasta la respuesta del Engine; en grabación, también abrir una fuente `stream` o `video` |

**Estados** (`StartupStageStatus`): `pending`, `running`, `stalled` (no es final: una sub-etapa vuelve a `running` con el siguiente byte, y su etapa cuando ninguna sigue atascada), `done`, `failed` y `skipped`. **Motivos de `failed`** (`StartupFailReason`): `timeout`, `network`, `aborted`, `refused`, `unsupported`, `integrity` y `error`; una sub-etapa trae el de kodec (`timeout`, `aborted`, `network`, `integrity` o `error`), también cuando `CaptureStartError.reason` dice `'error'`. Un atasco no termina nada, así que no es un motivo. Una sub-etapa ya completa (`bytes` igual a `total`) que kodec marque `stalled` mientras otra sigue descargando queda así en su registro, pero no atasca su etapa ni avisa.

#### Los códigos

| Código | Cuándo | Por dónde |
|---|---|---|
| Aviso `startup.stalled` | `face-model` o `speech` pasan a `stalled` porque kodec marcó atascada una de sus sub-etapas (sin un byte nuevo durante `vision.stallMs` o `speech.stallMs`; ver esas filas). Uno por episodio de la etapa, aunque se atasque más de una sub-etapa; si los bytes vuelven, la etapa vuelve a `running` sin aviso. Con `stallMs: null`, ninguno | `onWarning` (con `stage`, `subStage` —la sub-etapa que abrió el atasco—, `messageKey` y `userMessage`) y `onStartupStage` (`stalled`) |
| Aviso `stt` con `reason: 'timeout'` | Venció `speech.totalMs`. La captura sigue sin voz | `onWarning` (con `stage: 'speech'`, `messageKey: 'speech.timeout'` y `userMessage`) |
| Aviso `stt` con `subStage: 'stt-runtime'` y `reason: 'network'` | Con `selfHost.wasmPaths` de texto, el host no sirve un fichero de la pareja de onnxruntime que kodec pide bajo ese prefijo (contestó 404 o 410). En `cut`, los datos de kodec: `{ code: 'stt-runtime-missing', url, status, variant, wasmPaths }`. La etapa `speech` termina `failed` con `'network'` y la captura sigue sin voz. `SessionReport.transcriptionLoad` registra esta carga como `failed` con `stage: 'stt-runtime'` y `reason: 'network'`, como la etapa. Sirve esa pareja bajo el prefijo, o pasa `wasmPaths` como objeto (la guía de transcripción, §10) | `onWarning` (con `stage: 'speech'`, sin `messageKey`) |
| Aviso `stt` con `subStage: 'stt-weights'` y `reason: 'integrity'` | Un fichero del modelo de voz que kodec descargó por adelantado no pasó su comprobación de integridad (una descarga corrupta o una red que lo altera); kodec no lo carga por ninguna otra vía. La etapa `speech` termina `failed` con `'integrity'` y la captura sigue sin voz. `SessionReport.transcriptionLoad` registra esta carga como `failed` con `stage: 'stt-weights'` y `reason: 'integrity'`. Recargar lo vuelve a descargar (la guía de transcripción, §10) | `onWarning` (con `stage: 'speech'`, sin `messageKey`) |
| Aviso `stt` con `blocker` | La puerta de kodec dijo que no ([`INTEGRATION.es.md` §7.5](INTEGRATION.es.md#75--cuando-el-aparato-se-queda-sin-transcripción)) | `onWarning` (con `messageKey: 'speech.unavailable'` y `userMessage`) |
| `CaptureStartError` (`E_CAPTURE`) | Lleva siempre `stage` y `reason`: `'camera'` con `'timeout'` (reservado: hoy ninguna fuente pública lo produce, porque la espera del permiso de la cámara no tiene plazo); `'face-model'` con `'timeout'`, `'error'` o `'integrity'` (el modelo facial no pasó la comprobación de integridad de kodec, una comparación de huella: una descarga dañada o una red que lo altera; la captura no se reintenta sin esa comprobación, `subStage` es `'face-asset'` y el mensaje es `face-model.integrity`); `'first-frame'` con `'timeout'`, o con `'error'` si el análisis facial dejó de funcionar al empezar y no se pudo volver a cargar: los modelos preparados (`prepare.face-lost`) o los que cargó la captura y perdieron su contexto de GPU (`face.context-lost`) (`first-frame.face-reload-failed`); en una vigilancia de calidad (`client.watchQuality()`), `'first-frame'` con `'timeout'` lleva `first-frame.no-frames`, sea cual sea la fuente; `'source'` con `'paused'` o `'metadata'` (un `<video>` en pausa o sin metadatos) o con `'error'` (kodec se negó a arrancar antes de cargar nada: una fuente sin pista de vídeo, o un navegador sin la ruta de captura; el error original va en `cause`). Lleva también `subStage`: con `'face-model'`/`'integrity'` es `'face-asset'`; con `'face-model'`/`'timeout'`, dónde estaba la carga de kodec cuando venció (`'vision-runtime'`, `'face-asset'` o `'vision-create'`; tras `'vision-runtime'`, un reintento en la misma página vuelve a esperar la importación colgada del módulo y sólo recargar la página ayuda); `null` si el plazo venció antes de llamar a kodec, o si el plazo no lo cortó kodec, y en cualquier otro caso | Rechazo de `captureProtocol` / `captureBaseline` |
| `CaptureAbortedError` (`E_CAPTURE_ABORTED`) | Abortaste con `signal`; `stage` dice en qué etapa estaba | Rechazo de `captureProtocol` / `captureBaseline` |
| `PrepareError` (`E_PREPARE`) | `reason` (`PrepareErrorReason`): `'failed'` o `'aborted'` (la preparación terminó así; `result` es su `PrepareResult`) o `'capture-in-progress'` (una captura o una línea base de este cliente está en curso, hasta que la sesión termina; `result: null`). Trae `messageKey` y `userMessage` del resultado (`null` con `'capture-in-progress'`) | Rechazo de `prepare()` |
| Aviso `prepare.released` | Se soltaron los modelos preparados que había cargados o cargando, con `reason`: `'release'` (`release()`), `'pagehide'` (la página se fue), `'replaced'` (otra `prepare()` los sustituyó) o `'abort'` (abortaste la preparación con `signal`); con `keepPrepared`, también `'unusable'` (con `part`): kodec dejó inservible una parte de lo guardado —su motor murió, su motor siguió fallando, no se asentó a tiempo, dejó de dar fotogramas, perdió su contexto de GPU o falló al volver a cargarse— y esa parte se suelta (si no queda nada vivo, se suelta todo, con un solo aviso: su `part` es la primera parte muerta, la cara antes que la voz, y el mensaje nombra cada parte muerta con su motivo). Sin nada cargado ni cargando, no sale | `onWarning` (con `reason`; con `'unusable'`, también `part`) |
| Aviso `prepare.face-lost` | Los modelos faciales preparados rechazaron sus primeros fotogramas, o perdieron su contexto de GPU (el mensaje dice cuál), y kodec los vuelve a cargar, una vez. Con o sin `keepPrepared`. No es un `codec.error` ni cuenta en `codecErrors`. Tampoco lo es el `capture-stalled` con `cause: 'main-thread-blocked'` cuyo hueco cae en esa recarga, que va de la pérdida al primer fotograma después de que la cara esté lista (kodec recarga en el hilo principal, y la primera inferencia del modelo recargado lo bloquea unos segundos; con un margen de un segundo a cada lado, el periodo con que kodec lo mide, y, si no llega ningún fotograma, hasta 10 s después de que la cara esté lista; si la cara no llega a estar lista, la ventana sigue abierta hasta que acaba la captura, como mucho el plazo con que el SDK acota la recarga, `startup.timeouts.vision.totalMs`, 120 000 ms si es `null`): es la propia recarga. Uno que empieza antes de la pérdida o acaba después (una inferencia larga pegada a la recarga), y cualquier otro `capture-stalled`, siguen siendo `codec.error` y cuentan. El bloque `prepared` dice la recarga con `face: 'adopted'` y `faceReloaded: true`, y la espera del primer frame vuelve a empezar una vez con `startup.timeouts.vision.totalMs` (sin ese plazo, con la del primer frame). Si esa recarga falla antes del primer frame, el arranque falla en el acto (`CaptureStartError` con `'first-frame'`/`'error'` y la clave `first-frame.face-reload-failed`) | `onWarning` (con `part: 'face'` y `fields: null`) |
| Aviso `face.context-lost` | El análisis facial que cargó la propia captura (no uno preparado) perdió su contexto de GPU (un reinicio del driver, la vuelta de una suspensión, un fallo del proceso de la GPU) y kodec lo vuelve a cargar, una vez; mientras tanto no hay fotogramas. Es un evento recuperado: no es un `codec.error` ni cuenta en `codecErrors`. Tampoco lo es el `capture-stalled` con `cause: 'main-thread-blocked'` cuyo hueco cae en esa recarga, que va de la pérdida al primer fotograma después de que la cara esté lista (kodec recarga en el hilo principal, y la primera inferencia del modelo recargado lo bloquea unos segundos; con un margen de un segundo a cada lado, el periodo con que kodec lo mide, y, si no llega ningún fotograma, hasta 10 s después de que la cara esté lista; si la cara no llega a estar lista, la ventana sigue abierta hasta que acaba la captura, como mucho el plazo con que el SDK acota la recarga, `startup.timeouts.vision.totalMs`, 120 000 ms si es `null`): es la propia recarga. Uno que empieza antes de la pérdida o acaba después (una inferencia larga pegada a la recarga), y cualquier otro `capture-stalled`, siguen siendo `codec.error` y cuentan. Antes del primer frame, la espera del primer frame vuelve a empezar una vez con `startup.timeouts.vision.totalMs`, y si esa recarga falla el arranque falla en el acto con la clave `first-frame.face-reload-failed`. Después del primer frame, el SDK acota la recarga con `startup.timeouts.vision.totalMs` (120 000 ms si es `null`): si no vuelve a tiempo, la captura falla como cuando kodec no puede recargar la cara (`codec.error` con `capture-failed`, contado en `codecErrors`, y kodec parado). Una segunda pérdida en la misma captura es ese mismo fallo. En Safari 16.x kodec no puede vigilar el contexto: allí la pérdida sigue sin avisar | `onWarning` (con `part: 'face'` y `fields: null`) |
| Aviso `prepare.stale` | La captura no pudo usar una parte de lo preparado (`part`: `'face'` o `'speech'`) y carga ella lo que necesita. `reason` `'stale'`: se preparó con otras opciones de carga, que nombra `fields`, y lo preparado se suelta. `reason` `'already-adopted'` (`fields: null`): otra captura anterior ya lo había tomado. No es un `codec.error` ni cuenta en `codecErrors`; el bloque `prepared` del informe de arranque lo dice como `'stale'` o `'unused'` | `onWarning` (con `part`, `fields` y `reason`) |

Los dos errores traen `messageKey` y `userMessage` (`null` con `stage: 'source'`, que no tiene frase; la etapa en la que cae falla `unsupported`, también sin frase). `classifyMediaError` da `'model-load'` para `stage: 'face-model'` y `null` para `CaptureAbortedError` (§7.1).

#### Las frases: `STARTUP_MESSAGE_KEYS` y `STARTUP_MESSAGES`

`STARTUP_MESSAGE_KEYS` lista las veintidós claves y `STARTUP_MESSAGES` trae el texto de cada una en español y en inglés (`STARTUP_MESSAGES.es` y `STARTUP_MESSAGES.en`), corto y sin jerga, listo para enseñarlo. Las sustituyes clave a clave con `startup.messages`. Las de `face-model.*` hablan del análisis facial y no de la cámara, porque el modelo se carga igual con cualquier fuente y en una preparación; la única que cambia con la fuente es la del primer frame.

| Clave | Cuándo sale |
|---|---|
| `startup.preparing` | En cualquier momento sin frase propia (las lecturas, el diagnóstico, la cámara) |
| `face-model.running` | Mientras carga lo visual |
| `face-model.cached` | Lo visual ya estaba en el dispositivo: kodec dice que `face-asset` salió de la caché (con el host por defecto de kodec no puede saberlo, así que no sale) |
| `speech.running` | Mientras se descarga el reconocimiento de voz; con los MB cuando kodec los da |
| `speech.stalled` | La descarga de la voz no avanza (`startup.stalled`) |
| `face-model.stalled` | La carga de lo visual no avanza (`startup.stalled` con `stage: 'face-model'`); sugiere esperar o recargar |
| `speech.timeout` | La voz no llegó a tiempo; se sigue sin ella |
| `speech.unavailable` | Este dispositivo no puede transcribir la voz; la captura sigue sin ella |
| `face-model.timeout` | No se pudo preparar el análisis facial a tiempo; sugiere recargar la página |
| `face-model.error` | Falló la carga de lo visual; sugiere recargar o probar otra red |
| `face-model.integrity` | El modelo facial no pasó la comprobación de integridad (una descarga dañada o una red que lo altera); sugiere recargar para descargarlo de nuevo o probar otra red |
| `first-frame.timeout` | Con la webcam, no se ve a la persona |
| `first-frame.timeout-media` | Con tu `stream` o tu `<video>` (y en el diferido, que reproduce fotogramas grabados), no se ve ninguna cara en el vídeo (no le pide a nadie que se ponga frente a la cámara). Si tu `stream` es una cámara en directo, sustitúyela en `startup.messages` |
| `first-frame.face-reload-failed` | El análisis facial dejó de funcionar al empezar y no se pudo volver a preparar (tras `prepare.face-lost` o `face.context-lost`); sugiere recargar la página |
| `first-frame.no-frames` | En una vigilancia de calidad (`client.watchQuality()`), la cámara no entrega ninguna imagen, sea cual sea la fuente; pide comprobar que no esté tapada ni en uso por otra aplicación |
| `camera.timeout` | La cámara no respondió a tiempo; sugiere recargar la página (reservada, como `stage: 'camera'` en `CaptureStartError`) |
| `capture.aborted` | Se canceló |
| `startup.ready` | Listo: `engine-session` terminó |
| `prepare.speech-timeout` | En una preparación, la voz no terminó de descargarse a tiempo; se puede empezar igualmente |
| `prepare.speech-error` | En una preparación, la voz no se pudo descargar; se puede empezar igualmente |
| `prepare.aborted` | Se canceló la preparación |
| `prepare.record-unsupported` | En la preparación de una grabación, falló una comprobación sin la que no se puede grabar; se puede probar con otro navegador o dispositivo |

Dos marcas en el texto, también en el tuyo: `{loadedMb}` y `{totalMb}` se sustituyen por megabytes enteros, y un tramo entre `[` y `]` desaparece entero si le falta alguno de sus valores (así `speech.running` sólo dice los MB cuando se saben).

#### El diagnóstico: `DeviceCheckId`

La etapa `device` mira el dispositivo **por capacidad, nunca por el user-agent**, en paralelo con el resto y acotada por `gateMs`. Cada comprobación es un `DeviceCheck`, `{ id, status, measured, reason }`, con `status` `'pass'`, `'warn'`, `'fail'` o `'unknown'` (lo que no contestó a tiempo lleva `reason: 'no-answer'`; lo que lanzó, `'error'`).

| `DeviceCheckId` | Qué mira | Dónde |
|---|---|---|
| `secure-context` | `isSecureContext` | Siempre |
| `get-user-media` | Que exista `navigator.mediaDevices.getUserMedia` | Siempre |
| `capture-route` | La ruta de captura de kodec | En vivo y en `captureBaseline` |
| `webgpu-adapter` | Si kodec obtiene un adaptador WebGPU (por adaptador: anunciar `navigator.gpu` no basta); `fail` con `no-webgpu` | En vivo, con transcripción |
| `jspi` | JSPI; `warn` con `untested-path` sólo si kodec tomaría ese camino para la voz, y `warn` con `held-back` si kodec lo retiene (`jspiHeldBack`) | En vivo y en `captureBaseline` |
| `wasm-simd` | WebAssembly con SIMD | Siempre |
| `audio-worklet` | `AudioWorkletNode` | En vivo y en `captureBaseline` |
| `storage-persisted` | `navigator.storage.persisted()` | Siempre |
| `media-recorder-mp4` | Que `MediaRecorder` grabe MP4 con H.264 | En grabación |
| `indexeddb` | Que se pueda abrir una base de IndexedDB, donde vive la grabación: abre una base de prueba propia, la cierra y la borra, nunca la de las grabaciones; `fail` con `unavailable` (no hay IndexedDB) o `error` | En la preparación de una grabación |
| `storage-quota` | El espacio libre (`navigator.storage.estimate()`, en MB redondeados); `warn` con `low` por debajo de 150 MB, unos cinco minutos de grabación; `unknown` con `unavailable` si el navegador no lo da, o con `error` si la respuesta no trae las dos cifras (o falla) | En la preparación de una grabación |

El informe lo resume en `capture`: `'unsupported'` si falla una comprobación de la que depende la captura (`secure-context`, `get-user-media`, `capture-route` o `media-recorder-mp4`); `null` si alguna de ésas quedó `unknown` y ninguna falló; `'degraded'` si alguna de la captura (ésas, `wasm-simd` y, en grabación, `storage-persisted` y `storage-quota`) da `warn` o `fail`; y `'ok'` si no. En la preparación de una grabación, `indexeddb` también es de las que deciden: si falla, `'unsupported'`. Las de la voz nunca degradan la captura, y no hay `fail` por versión de navegador.

#### El informe: `SessionReport.startup`

Una calibración (`client.calibrateGaze()`) y una vigilancia de calidad (`client.watchQuality()`) no congelan informe: nada va a `report.url`, no tienen `SessionReport`, y `StartupReport.kind` nunca dice `'calibration'` ni `'quality-watch'`. Todo otro arranque produce un `StartupReport`: JSON plano, el mismo que se envía a `report.url` y el que llega en `SessionReport.startup` (en vivo y en `captureBaseline`). Se congela al resolver o rechazar la llamada y ya no cambia: un `stop()` horas después no lo toca. `SessionReport.startup` es `null` sólo en una repetición (`replayRecording`). La grabación no emite `SessionReport`: su informe sólo te llega por `report.url`.

| Campo | Qué es |
|---|---|
| `schema` / `seq` | `1`, o `2` cuando el informe lleva un campo o un valor que el esquema 1 no admite: el bloque `prepared` en un `captureBaseline`, `prepared.origin`, `prepared.prepareId: null`, `prepared.faceReloaded` o `kept`. Sin `keepPrepared` todo informe es `1`, salvo el de una cara preparada que kodec volvió a cargar (`faceReloaded`). `seq` sube con cada envío del mismo arranque (los parciales, y luego el final) |
| `startupId` / `kind` / `mode` | El id del arranque; `'capture'`, `'baseline'` o `'prepare'` (una preparación); y `'live'` (en vivo, en `captureBaseline` y en la preparación en vivo) o `'record'` (una grabación y su preparación) |
| `level` / `cutBy` / `prepared` | `level`: el nivel de una preparación (`PrepareLevel`, `'memory'` o `'cache'`; `null` en la de una grabación, y siempre en una captura o un `captureBaseline`). `cutBy`: `'capture'` si la cortó una captura o una línea base de este cliente (la que esperaba lo preparado, o una que empezó mientras una preparación sin modelos aún esperaba su diagnóstico); si no, `null`. `prepared`: en una captura, la preparación que recibió (`PreparedBlock`: `prepareId`, el `startupId` de la preparación, para juntar los dos informes; `level`; y `face` y `speech`, cada uno un `PreparedPartUse`: `'adopted'`, `'stale'`, `'unused'` o `'not-prepared'`; y `faceReloaded: true` cuando kodec tuvo que volver a cargar la cara, tras `prepare.face-lost`, y si no, ausente); `null` sin preparación, y siempre en una preparación. En un `captureBaseline`, sólo con `keepPrepared` (§1.14). Con `keepPrepared`, cuando lo prestado venía de una captura o una línea base anterior, lleva además `origin` (`{ face, speech }`, cada uno un `PreparedOrigin` o `null`), lo usara o no: `'prepare'` si la parte la cargó `prepare()`, aunque se conservara a través de una parada; `'previous-session'` si la cargó o la usó una sesión anterior y volvió; `null` si no estaba entre lo conservado. Entonces `'not-prepared'` quiere decir que la parte no estaba entre lo conservado, y `prepareId` es el del `prepare()` del que viene alguna parte, o `null` si no viene ninguna. Una preparación prestada por primera vez no lleva `origin` |
| `sdkVersion` / `kodecVersion` | La versión del SDK y la de kodec que corrió (su `VERSION`); `kodecVersion` es `null` en el modo grabación, que no carga kodec |
| `at` / `totalMs` | Cuándo empezó (ISO) y cuánto duró |
| `outcome` / `partialReason` | Cómo terminó (tabla de abajo) |
| `capture` / `transcription` | El veredicto del diagnóstico; `transcription`: `'ready'`, `'pending'`, `'unavailable'`, `'failed'` o `'not-requested'`, y en una preparación también `'cached'` y `'not-prepared'` |
| `estimatedSpeechMs` | Lo que se estima que tardará la voz en descargarse (en una preparación, y en una captura a partir de su propia descarga del modelo de la cara): los MB de pesos del modelo de voz a la velocidad que tuvo esa descarga. Solo los pesos, y orientativa: tiende a pasarse. `null` (nunca `0`) si no se puede estimar: no se contaron bytes de la cara, esa descarga duró menos de 1 s, no se sabe cuánto pesa el modelo (uno explícito, o la comprobación del dispositivo no había contestado al cerrarse el informe) o los pesos ya están en caché. Siempre `null` en una captura que no pidió voz y en una línea base; una preparación la da aunque no prepare la voz, para decidir si pedirla después. Se calcula al cerrarse el informe |
| `stages` | Un `StartupStageRecord` por etapa y, detrás de `face-model` y de `speech`, uno por cada sub-etapa que kodec llegó a anunciar (en el orden de `STARTUP_SUB_STAGES`, con `parent` y `pending`): `ms` es `null` si nunca empezó; una etapa que seguía en marcha al congelarse (por ejemplo `device` con `gateMs: null`) queda `running` con su `ms` real y `source: 'unknown'` |
| `device` | Las comprobaciones (`DeviceCheck`) |
| `learned` / `transcriptionGate` | Lo que kodec sabe de este dispositivo y lo que dijo su comprobación previa de la voz (`transcriptionGate` lleva `effectiveExecutor`, `expectedArtifact` —`'webgpu' \| 'plain' \| 'explicit'`— y `vetoProvisional`, `null` si kodec no lo da. En el informe final de una preparación que pide la voz, `vetoProvisional` es `true` sólo cuando la voz se descargó o se cargó con un veto provisional que aún puede caducar; cuando ese veto tapa una negativa que seguiría (`blocker: 'video-cost-veto'`, `transcription: 'unavailable'`) es `false`, mientras que el informe de una captura en ese dispositivo dice `true`. `learned.veto` dice `'provisional'` en los dos); `null` en grabación (y `transcriptionGate`, también sin voz) |
| `kept` | `true` en una preparación que `keepPrepared` sirvió de lo que el cliente ya conservaba, sin cargar nada; si no, ausente, y siempre fuera de una preparación |
| `userAgent` / `uaVersionToken` / `context` | Ver `includeUserAgent` y `report.context` |

| `outcome` | Cuándo |
|---|---|
| `ready` | Resolvió y la voz pedida está lista (o no se pidió); en una preparación, también cuando la captura que la tomó dejó una parte sin terminar (tu abort de esa captura, o la captura siguió sin ella, como al seguir sin voz) y lo demás está listo (`cutBy: 'capture'`) |
| `partial` | Resolvió sin la voz pedida; `partialReason`: `'speech-timeout'`, `'speech-error'` o `'speech-unavailable'` (la puerta dijo que no); en una preparación también `'speech-not-prepared'` (la voz no se adelantó) y `'speech-gate-timeout'` (la puerta no contestó a tiempo) |
| `failed` | Rechazó por un fallo (`E_CAPTURE`, la cámara, `/context`, una lectura del Engine) |
| `aborted` | Rechazó por `signal`; en una preparación, también cuando la captura que la tomó dejó sin terminar todas las partes pedidas (tu abort de esa captura, o la captura siguió sin ellas), o cuando una captura o una línea base de este cliente empezó mientras la preparación aún no cargaba nada (`cutBy: 'capture'`): no es un fallo, no lleva frase ni rechaza con `throwOnFailure` |
| `unfinished` | El envío parcial de un arranque que aún no terminó |

Con `report.on: 'failures'` se envían todos salvo `ready` y `partial` con `'speech-unavailable'`, `'speech-not-prepared'` o `'speech-gate-timeout'`, que son hechos del dispositivo o del nivel y no fallos. En una preparación tampoco se envía `aborted` con `cutBy: 'capture'` (la captura que la tomó dejó sin terminar todo lo pedido, o una captura o una línea base empezó antes de que cargara nada): una parte cortada así no cuenta como fallo.

**El envío.** Con `navigator.sendBeacon` (cuerpo `text/plain`, sin preflight CORS); si no está o devuelve `false`, un único `fetch` con `keepalive`, `mode: 'no-cors'` y `credentials: 'include'`; si también falla, se descarta, sin reintentos. Mientras el arranque sigue en marcha, cada vez que la página se oculta (`visibilitychange`) o se cierra (`pagehide`) sale un informe `unfinished`, uno por episodio (volver a verla, o un `pageshow`, abre otro). El final lleva `seq` igual a los parciales más uno, y tras él no sale nada más de ese arranque. Quien lea los informes se queda con el `seq` mayor de cada `startupId` (el receptor de `@neurologyca/capture-server` ya lo hace).

#### `PrepareOptions` y `RecordingPrepareOptions`: las opciones de una preparación

Son los tipos de las opciones de `client.prepare(opts)`, que carga (`'memory'`) o descarga a la caché del navegador (`'cache'`) los modelos antes de `captureProtocol()`, sin llamar nunca al Engine; la siguiente captura en vivo del cliente adopta lo cargado. Con una captura o una línea base de este cliente en marcha (desde que `captureProtocol()` acepta la llamada hasta que la sesión termina) rechaza con `PrepareError` `'capture-in-progress'`, con o sin `throwOnFailure`. Llamada otra vez con opciones idénticas (el mismo `signal` incluido) mientras la anterior sigue en curso, o está lista y sin usar, devuelve la misma promesa; cualquier diferencia la sustituye: la anterior resuelve `'aborted'` y lo que tenía cargado se suelta (aviso `prepare.released` con `'replaced'`). `client.release()` suelta lo preparado que ninguna captura tiene y resuelve `'aborted'` una preparación `'memory'` en curso (una de nivel `'cache'` sólo termina con su `signal`); es síncrono e idempotente, y es lo que llama quien desmonta un componente que preparó. `client.cacheStatus()` dice si los ficheros de los modelos ya están en la caché de este navegador, sin red, y contesta todo `'unknown'` si no responde dentro de `startup.timeouts.gateMs`. Una clave desconocida, también anidada, un `level` que no sea uno de los dos valores o un plazo inválido lanzan `E_UNKNOWN_OPTION`.

| Opción | Tipo | Defecto | Qué hace |
|---|---|---|---|
| `level` | `'memory' \| 'cache'` | `'memory'` | `'memory'` carga los modelos en esta página; `'cache'` sólo los descarga |
| `models` | `{ face?: boolean, speech?: boolean }` | `{ face: true, speech: false }` | Qué preparar. `speech: true` exige la transcripción de kodec incluida: con `transcribe` apagado, `makeStt: null` o un `makeStt` propio lanza `E_UNKNOWN_OPTION`, porque prepararía un modelo que ninguna captura adoptaría |
| `timeouts` | como `startup.timeouts` | los del cliente | Plazos de esta llamada, sobre los del cliente: omitir deja el del cliente y `null` lo quita. Lo que cuenta cada uno en una preparación, debajo |
| `signal` | `AbortSignal` | ausente | Aborta la preparación: resuelve `'aborted'` en el acto, suelta lo que hubiera cargado (`prepare.released` con `'abort'`) y deja de descargar. `null` lanza `E_UNKNOWN_OPTION`: para no pasar ninguno, omítelo. Abortado después de resolver no suelta lo cargado (para eso, `client.release()`); sólo corta lo que kodec siguiera cargando, como la voz tras `speech-gate-timeout` |
| `throwOnFailure` | `boolean` | `false` | `true`: rechaza con `PrepareError` cuando `outcome` es `'failed'` o `'aborted'`, en lugar de resolver. **Nunca con `'partial'`**: la voz que no llega es un resultado, no una excepción. Tampoco con un `'aborted'` con `cutBy: 'capture'` (lo cortó la captura de este cliente, no es un fallo) |

En una grabación (`RecordingPrepareOptions`) la preparación sólo diagnostica el dispositivo: acepta `signal`, `throwOnFailure` y `timeouts.gateMs`; `models` y `level` lanzan `E_UNKNOWN_OPTION`. `createRecordingClient(…).prepare()` y `createProtocolClient({ mode: 'record' }).prepare()` hacen lo mismo: no cargan nada, no piden la cámara (sólo miran que exista) y no contactan con el Engine (sólo envían su informe si `startup.report` lo pide). Pasan las comprobaciones de la grabación más `indexeddb` y `storage-quota`, cada una acotada por `gateMs` (lo que no contesta a tiempo queda `unknown`). El resultado es `'ready'`, `'failed'` (falló una comprobación sin la que no se puede grabar, `capture: 'unsupported'`; con la frase `prepare.record-unsupported`: `device` dice qué comprobación) o `'aborted'` (por su `signal`), con `face` y `transcription` en `'not-requested'`, `level`, `cache` y `estimatedSpeechMs` en `null`, y un informe `kind: 'prepare'`, `mode: 'record'`, `level: null`, `kodecVersion: null`. Se acepta aunque haya una grabación del cliente en marcha. `release()` existe y no hace nada.

#### Qué hace `client.prepare()` con cada parte, y sus límites

- **Qué descarga.** La cara, unos **13,5 MB** (el paquete de visión, el WASM de MediaPipe y el modelo de la cara; manos y cuerpo, si `models` los pide, añaden su modelo). La voz, sólo con `models: { speech: true }`, unos **170 MB** (145 MB de pesos, 22,5 MB del runtime de onnxruntime y la librería). Descargar la voz **no pide permiso de micrófono**: nada en la pantalla le dice a la persona que se están gastando esos datos. Sin cámara, sin micrófono y sin el Engine: `prepare()` funciona igual sin `getToken` ni proxy.
- **En Safari y en iOS sólo se prepara la cara**, en cualquier nivel. En palabras de kodec: «En Safari/iOS la voz no se pre-descarga a la caché porque no se ha comprobado si esa descarga retiene el fichero entero en la memoria de la pestaña; aparte, la transcripción usa allí el binario WASM plano porque WebGPU + JSPI no se ha comprobado en iPhone». El resultado lo dice con `transcription: 'not-prepared'` y `partialReason: 'speech-not-prepared'`, sin frase ni aviso, y la voz se descarga al empezar la captura, con sus topes. Con sólo la voz pedida no se carga nada y el resultado es el mismo `'partial'`. Lo que decide es la respuesta de kodec, que se lee al instante, en la misma llamada, no el user-agent.
- **Los plazos.** `timeouts.vision` y `timeouts.speech` corren desde que la preparación pide los modelos a kodec (no hay cámara que esperar), y los hace cumplir kodec; el de la voz cubre también su puerta, y si vence antes de que la puerta conteste también es `speech-gate-timeout`. `timeouts.gateMs` es un plazo **exterior que no corta nada**: si la puerta de la voz no contesta dentro de él, contado desde la llamada, la voz queda `transcription: 'not-prepared'` con `partialReason: 'speech-gate-timeout'` y `transcriptionGate.pending: true`, y `prepare()` resuelve; kodec sigue cargándola hasta `client.release()` o el `signal`, una captura posterior puede adoptarla igual, y una respuesta tardía no cambia ni el resultado ni el informe. Nada espera al diagnóstico del dispositivo antes de pedir los modelos: la cara tarda como mucho `vision.totalMs` desde la llamada, y `speech-gate-timeout` llega como mucho a `gateMs`. Sólo el resultado espera, antes de resolver, lo que quede del diagnóstico, como mucho `gateMs` desde la llamada.
- **`gateMs: null`** espera a la puerta de la voz lo que tarde: `gateMs` no produce `speech-gate-timeout`; sólo sale si vence `speech.totalMs` antes de que conteste la puerta. El resultado no espera al diagnóstico (el informe puede quedar con `device` en `running`), salvo en una preparación que no pide ningún modelo, que es el diagnóstico y lo espera lo que tarde. En una captura, `null` hace que la comprobación previa de la voz se espere sin tope y que la llamada resuelva sin esperar al diagnóstico (fila `timeouts.gateMs`).
- **Quitar los topes tiene su precio.** Con `vision.totalMs: null` y sin `signal`, una carga preparada que se cuelga deja los modelos prestados a la captura que la espera hasta que vuelva.
- **Repetir, sustituir, reintentar.** Con opciones idénticas (el mismo `signal` incluido) devuelve la misma promesa. Cualquier diferencia sustituye: la anterior resuelve `'aborted'` y suelta lo que tuviera; también **una llamada más estrecha suelta una voz ya cargada** (`prepare()` después de `prepare({ models: { speech: true } })`), y dos montajes con `AbortController` distintos reinician la descarga. Un reintento tras `'partial'` o `'failed'` que pide sólo lo que ya tiene lo preparado (nunca prestado a una captura) lo reutiliza sin descargar: resuelve `'ready'` y trae en `report` el informe ORIGINAL tal cual, `'partial'` incluido. Si no, prepara de nuevo todo lo pedido. **Sin `keepPrepared`, lo que se prestó a una captura nunca se reutiliza**: tras una captura, `prepare()` es siempre una preparación nueva. Con la opción, lo que una captura devolvió sí se reutiliza (§1.14).
- **Con una captura.** `captureProtocol()` en vivo adopta lo preparado; si aún carga, la captura espera lo que falte con sus propios topes (la cara, `vision.totalMs` desde la cámara concedida; la voz, lo que quede de `speech.totalMs`), y su `onStartupStage` recibe también esas etapas con el `startupId` de la captura (un atasco avisa una sola vez, por la captura). Si después abortas esa captura, la parte que esperaba se corta y no cuenta como fallo de la preparación (`cutBy: 'capture'`): habrá que descargarla otra vez. **`captureBaseline` no adopta** sin `keepPrepared`: lo preparado queda para `captureProtocol` (con la opción adopta la cara, §1.14). Una preparación que pide algún modelo ya se lo ha pedido a kodec cuando `prepare()` devuelve su promesa, así que una línea base que empieza justo después no la corta. Empezar una captura o una línea base **sólo corta una preparación que no pide ningún modelo y aún espera su diagnóstico**: termina `'aborted'` con `cutBy: 'capture'`, sin frase, sin informe de fallo y sin rechazo. Mientras una captura o una línea base del cliente siga en curso, `prepare()` rechaza con `'capture-in-progress'`: prepara cuando termine.
- **`pagehide`** (también al entrar en la bfcache): el cliente suelta lo preparado que ninguna captura tiene (`prepare.released` con `'pagehide'`), la preparación en curso resuelve `'aborted'` y no se envía informe final (el último es el parcial `unfinished`). Con `keepPrepared` suelta también lo conservado, y las capturas en curso no conservarán nada cuando paren (§1.14). Ocultar la pestaña no suelta nada.
- **`level: 'cache'`** se rechaza durante una captura como `'memory'`, pero `client.release()` no lo termina (sólo su `signal`), dos llamadas con opciones distintas corren a la vez y no deja nada en memoria. Una captura que empieza mientras corre no lo usa: carga como siempre, y su voz espera detrás de la descarga (`pending: 'another-load'`).

#### `PrepareResult`, campo a campo

Lo que resuelve `prepare()` (y `prepareCapture()`); con `throwOnFailure` viaja en `PrepareError.result`.

| Campo | Qué es |
|---|---|
| `outcome` | `'ready'`: lo pedido está listo (la voz cargada con un veto provisional, también: `transcription: 'pending'`). `'partial'`: la cara está (o no se pidió) y la voz no llegó. `'failed'`: la cara pedida falló, **aunque la voz cargara** (entonces `transcription: 'ready'` y la voz se conserva para la captura siguiente), o sólo se pidió voz y falló. `'aborted'`: su `signal`, `client.release()`, otra `prepare()` que la sustituyó, `pagehide`, o la cortó la captura (`cutBy`) |
| `partialReason` | Con `'partial'`: `'speech-timeout'` y `'speech-error'` (la descarga), `'speech-unavailable'` (la puerta de kodec dijo que no: no se descargó nada), `'speech-not-prepared'` (no se adelantó: Safari/iOS, o donde kodec no puede decir si este motor la retiene, o `level: 'cache'` sin pre-descarga posible) y `'speech-gate-timeout'` (no contestó a tiempo); si no, `null` |
| `level` | `PrepareLevel` pedido; `null` en una grabación |
| `face` | `'ready'` (en memoria), `'cached'` (en la caché), `'failed'`, `'aborted'` o `'not-requested'` |
| `transcription` | `'ready'`, `'cached'` (nivel de caché: los pesos de la voz, el grueso de la descarga, y el runtime de onnxruntime están en la caché del navegador, y ningún fichero de la voz falló; no asegura la librería —si está en caché no se puede saber nunca— ni, en un ejecutor sin runtime que adelantar —WebGPU sin JSPI, WASM sin `selfHost.wasmPaths`, o un objeto sin las dos claves—, el runtime, que entonces sale `skipped` con `'unsupported'`, o con `'no-quota'` cuando los pesos ya estaban en caché y no queda sitio para el runtime; la captura descarga lo que falte al empezar; tampoco que el navegador no desaloje la caché), `'pending'` (cargada con un veto provisional por coste de vídeo: la sesión decide al medir su vídeo; un veto provisional que tapa una negativa que seguiría al caducar, sin WebGPU y sin `allowWasmWorker`, no descarga nada y da `'unavailable'` con el `blocker` del veto), `'unavailable'`, `'not-prepared'` (no se adelantó; en el nivel de caché, los pesos no se pudieron pre-descargar), `'failed'`, `'aborted'` o `'not-requested'` |
| `capture` | El veredicto del diagnóstico, como en el informe |
| `transcriptionGate` | Con la voz pedida, lo que contestó la puerta de kodec (`pending: true` si no contestó dentro de `gateMs`); su forma, la del informe |
| `estimatedSpeechMs` | Como en el informe |
| `cache` | Lo que dice la lectura de la caché (`PrepareCacheStatus`) al entregar el resultado: corre al lado de la carga y nunca la retrasa (`sttRuntime: 'unknown'` si la puerta aún no había contestado, fila `sttRuntime` más abajo); `null` si la lectura aún no había contestado, y en una grabación |
| `cutBy` | `'capture'` si la cortó una captura o una línea base de este cliente (la que esperaba lo preparado, o una que empezó mientras una preparación sin modelos aún esperaba su diagnóstico); si no, `null` |
| `stages` / `device` | Las del informe |
| `report` | El informe de esta preparación (`kind: 'prepare'`), congelado: el mismo que se envía si `startup.report` lo pide, y existe aunque no lo pida; tras `pagehide`, el parcial `unfinished` |
| `messageKey` / `userMessage` | La frase del resultado: `startup.ready`; `prepare.aborted` (ninguna con `cutBy: 'capture'`); `face-model.timeout`, `face-model.error` o `face-model.integrity` si falló la cara; `prepare.speech-timeout`, `prepare.speech-error` o `speech.unavailable` para la voz; `prepare.record-unsupported` en una grabación que falla; ninguna con `'speech-not-prepared'` ni `'speech-gate-timeout'` |

#### `client.release()`: suelta lo preparado, y llámalo antes de soltar el cliente

`client.release()` suelta lo preparado que ninguna captura tiene (sin `keepPrepared`, con una captura en marcha no hace nada: lo suelta la sesión), resuelve `'aborted'` una preparación `'memory'` en curso y emite `prepare.released` con `'release'` si había algo cargado o cargando. Es síncrono e idempotente. **Llámalo antes de soltar un cliente que preparó** (un componente que se desmonta, el doble montaje de React StrictMode): si no, el oyente de `pagehide` mantiene vivos el cliente y sus modelos hasta que la página se va. **Con `keepPrepared`, en todo cliente, haya preparado o no**: suelta también lo que las capturas dejaron conservado, y una captura o una línea base en curso sigue, pero no conservará nada cuando pare (§1.14). En React es el `return () => client.release()` de su `useEffect`; sin framework:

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

#### `client.cacheStatus()` y `PrepareCacheStatus`

`client.cacheStatus()` (y `captureCacheStatus()` sin cliente) dice qué está ya en la caché de este navegador con la configuración del cliente, sin red, sin descargar y sin informe. Cada campo es un `CacheState`: `'cached'`, `'not-cached'` o `'unknown'` (no se pudo saber). Todo `'unknown'` si la lectura no contesta dentro de `startup.timeouts.gateMs` (`null`: sin tope). En una grabación rechaza con `E_UNKNOWN_OPTION`: no hay modelos. `'cached'` es una foto del momento: el navegador puede vaciar la caché cuando quiera.

| Campo | Qué mira |
|---|---|
| `speechWeights` | Todos los ficheros de los pesos de la voz. `'unknown'` con un `model` cuya lista de ficheros kodec no conoce |
| `sttRuntime` | El `.wasm` de onnxruntime del ejecutor en el que correría la carga de la voz: el de `transcribe.device` si lo pones; si no, el que da la puerta de kodec con las mismas opciones que la captura (WASM en un dispositivo sin WebGPU con `allowWasmWorker`, o sin JSPI), y WebGPU si la puerta está cerrada (salvo con un veto provisional, abajo) o falla; si la puerta no ha contestado a tiempo, sólo `sttRuntime` sale `'unknown'` y el resto es lo leído, porque la caché se lee sin esperarla (a tiempo: dentro de `gateMs`; con `gateMs: null`, que no espera a la puerta, antes de terminar de leer la caché; en una preparación, antes de entregar el resultado). Una preparación no vuelve a preguntar a la puerta: la que pide la voz usa la respuesta de la puerta de su carga, y las demás la de su diagnóstico del dispositivo. Con un veto provisional por coste de vídeo la puerta está cerrada, pero se juzga el runtime del ejecutor que correría al caducar el veto (aquel para el que kodec descarga la voz), igual en `client.cacheStatus()`, `captureCacheStatus()` y en toda preparación; con la puerta cerrada por cualquier otra cosa (un veto definitivo, o uno provisional que seguiría negándose al caducar) es el de WebGPU. `speechWeights` no depende del ejecutor. Con `selfHost.wasmPaths` de texto, el de la pareja bajo ese prefijo; `'unknown'` cuando ese ejecutor no tiene fichero que nombrar (WebGPU sin JSPI con un prefijo, o WASM sin `wasmPaths`) |
| `faceModel` / `sttLibrary` / `visionRuntime` | Siempre `'unknown'`: viven en la caché HTTP del navegador, que no se puede consultar |

Sin Cache API, con un módulo `transformers` inyectado o con un `selfHost.transformersUrl` propio, los dos de la voz salen `'unknown'`. El detalle, en la guía de transcripción (§11).

#### `prepareCapture(opts)` y `captureCacheStatus(opts)`: preparar sin cliente

`prepareCapture(opts)` (`PrepareCaptureOptions`), de la entrada principal, descarga los modelos a la caché del navegador desde una página anterior a la de la captura, sin cliente y sin llamar nunca al Engine. Acepta las claves de configuración de `createProtocolClient` con la misma forma (`transcribe`, combinado con `tenant.transcribe` igual que en el cliente, `tenant`, `models`, `kodec`, `startup`, `onStartupStage`, `onWarning`), de modo que la configuración compartida (`transcribe`, `tenant`, `models`, `kodec`, `startup`) puede ser la misma que la de la página de la captura, y además `level`, `prepare`, `signal` y `throwOnFailure`. Resuelve con el mismo `PrepareResult` (`level: 'cache'`; `face: 'cached'` cuando se calienta la cara) y deja un informe `kind: 'prepare'` si `startup.report` lo pide. Una llamada idéntica mientras otra sigue en curso (un componente montado dos veces, el doble montaje de React StrictMode) devuelve la misma promesa y kodec descarga una sola vez; una vez resuelta, la siguiente es una preparación nueva. «Idéntica» incluye los callbacks por identidad: un `onStartupStage` o un `onWarning` escritos en línea son una función nueva en cada render, y hacen distintas dos llamadas que parecían iguales. Llamadas distintas corren a la vez.

| Opción | Tipo | Defecto | Qué hace |
|---|---|---|---|
| `level` | `'cache'` | obligatoria | El único valor: sin cliente nadie adoptaría un modelo cargado en la página, así que `'memory'` lanza `E_UNKNOWN_OPTION` |
| `prepare` | `{ face?: boolean, speech?: boolean }` | `{ face: true, speech: false }` | Qué descargar (aquí `models` es la selección de MediaPipe del cliente). `speech: true` con la transcripción apagada lanza `E_UNKNOWN_OPTION` |

Una clave del cliente que aquí no significa nada (`baseUrl`, `getToken`, los callbacks de la sesión…) lanza `E_UNKNOWN_OPTION` diciéndolo. `captureCacheStatus(opts)` (`CaptureCacheStatusOptions`) es `client.cacheStatus()` sin cliente: las mismas claves de configuración, sin `level`, `prepare`, `signal` ni `throwOnFailure` (`onStartupStage` se acepta y se ignora, para que un mismo objeto de configuración sirva a las dos funciones); devuelve los cinco campos de `PrepareCacheStatus` tal cual, sin red ni informe, y todo `'unknown'` si no responde dentro de `startup.timeouts.gateMs`. `sttRuntime`, como en `client.cacheStatus()` arriba.

## 8 · Tabla de precios, junta

Todo lo que está apagado por defecto en este SDK, y por qué:

| Encender | Se paga en | Cuánto |
|---|---|---|
| `transcribe` | permiso + descarga + latencia | El micrófono, **~145 MB**, y —sin worker— cada inferencia **detiene la captura de vídeo** mientras dura: en un portátil, de ~42 fps a ~20 |
| `models.hands` | fotogramas | De **8,2-21,2** fps a **2,2-9,5** (un móvil Android de gama alta), y el pulso deja de estimarse por debajo de 8 |
| `models.body` | fotogramas | Con los tres: **0-7,0** fps (el mismo móvil) |
| `channels.*` | fotogramas, **sin contrapartida hoy** | ~0,92 % del paquete en el cable, pero **el Engine los descarta** (§5.2). El coste real es cargar los modelos que los alimentan |
| `sileroVad` | descarga + CPU | **2,2 MB** y **~46 ms por segundo** de audio |
| `progress` | memoria | Cambia cómo transformers.js lee la respuesta: sin `Content-Length`, copia el búfer entero en cada trozo |
| `onLandmarks` / `onSignals` | tu propio repintado | 30 Hz. El SDK no hace nada si no pones el callback |
| `kodec.delegate: 'CPU'` | fotogramas | **26,9 → 11,1 fps** (VIDEO) en un portátil con GPU integrada AMD, y desactiva el repliegue |
| `transcribe.device: 'wasm'` | seguridad | Se salta el veto por coste de vídeo. Usa `allowWasmWorker` |
| `dangerouslyIgnoreCadence` | validez del dato | Se salta la cadencia que el protocolo define entre sesiones |
| `triggerAnalysis: false` | la interpretación | Esa sesión no se interpreta. Se puede pedir después con `client.analyze()` |

---

## 9 · Cómo se cuentan los campos

- **Los recuentos** (40 campos públicos del cliente, 11 de `ReplayConfig` y 7 de `ReplayInput`, 14 callbacks, 5 de `OpenStreamOptions`, 16 eventos reenviados, 13 campos de `TranscribeConfig`, 7 de `KodecTuning`, 9 fragmentos prohibidos) están
  contados sobre la **estructura** de los tipos públicos —los campos de cada interfaz, los elementos de cada lista—.
- **Las cifras de fps** (un móvil Android de gama alta, un portátil con GPU integrada AMD) son rangos de sesiones reales, no garantías: mide en tus
  dispositivos.
- **Donde el OpenAPI del Engine y lo que responde su servidor discrepan**, esta guía describe lo que hace el
  servidor.
