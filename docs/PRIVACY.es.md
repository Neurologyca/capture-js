Español · [English](PRIVACY.md)

# Privacidad, consentimiento y telemetría

Este documento existe para que puedas **escribir tu registro de actividades de tratamiento** antes de
desplegar `@neurologyca/capture`. No es una política de privacidad de ejemplo ni una lista de buenas
intenciones: es el inventario de qué dato se capta, qué sale del dispositivo, a quién llega, qué
queda escrito en el terminal de la persona, qué puedes borrar y qué **no**.

> **No es asesoramiento legal.** Describe comportamiento técnico verificable. La calificación
> jurídica de estos datos, la base legal aplicable y la evaluación de impacto dependen de tu
> jurisdicción, de tu finalidad y de a quién captures.

Describe esta versión del paquete y la versión de `@neurologyca/kodec` (el códec que corre en el navegador) que fija
como dependencia.

---

## 1 · Qué categoría de dato es esto

**Dato biométrico, y en la práctica de categoría especial.** El SDK no envía imágenes, pero envía
**478 puntos 3D de la geometría de una cara**, 52 coeficientes de expresión (en el orden de MediaPipe FaceLandmarker) y la pose de la
cabeza, hasta 30 veces por segundo, durante toda la sesión. Bajo el RGPD eso es dato personal; si se
trata con el fin de identificar de forma unívoca a una persona, entra en el **artículo 9**. En
Illinois, Texas o Washington, la BIPA y sus equivalentes tienen definiciones propias que pueden
alcanzarlo.

**Que no sea una fotografía no lo saca del ámbito.** Y la finalidad del producto agrava la
clasificación, no la alivia: lo que se infiere de esos puntos son **estados afectivos** de una
persona concreta. Planifica el consentimiento, la base jurídica y la retención como lo harías con
cualquier dato biométrico.

Volumen, para que la cifra no sea abstracta: una captura de **dos steps** de unos 30 s cada uno manda del orden de
**1600 frames** al Engine, y el cuerpo de `/results` de esa captura ronda los **2 MB**.

---

## 2 · Qué sale del dispositivo, exactamente

El SDK arranca kodec con `skipWs: true`: **el WebSocket de kodec no se usa**. Todo lo que sale va por HTTP a tu
proxy, en lotes (`POST /process-kpn-emo` cada 5 s por defecto).

| | Sale | Cuándo |
|---|---|---|
| `landmarks` | 478 puntos 3D de la cara | siempre |
| `blendshapes` | 52 coeficientes de expresión | siempre |
| `headPose` | pitch / yaw / roll | siempre |
| `featuresMeta` | Cómo leer los landmarks: resolución del fotograma, delegado CPU/GPU, modo, umbrales, ruta de captura y la marca de tiempo de cada frame. Metadatos del aparato, no biométricos | siempre |
| `gaze` | Punto y región de la mirada, `isFixating`, dispersión y el rectángulo del estímulo, en % de la ventana. Dato de comportamiento: **dónde mira la persona y a qué** | sólo en vivo, si pasas un `gaze` (de `createGazeTracker`) a `captureProtocol`, y tras calibrar |
| `speech.text` y `sttByStep` | **el transcrito literal** de la sesión entera y, aparte, partido por step con sus tiempos, en el `Final` del último step | sólo con transcripción encendida (§4) |
| `rppg` | 3 escalares de color — la señal cardíaca | sólo si pides `channels.pulse` |
| `audio` | 10 escalares de voz: energía, ZCR, VAD, f0, `voiced`, HNR, centroide, rolloff, F1, F2 | sólo si pides `channels.audio` |
| `hands`, `body` | recuento de manos y presencia de cuerpo | sólo si pides `channels.hands` / `channels.body` |

Los cuatro últimos están **apagados por defecto** (`ChannelSelection`). Si los enciendes, salen del dispositivo. Hoy,
el Engine con el que trabaja este paquete los acepta (202) sin usarlos en el análisis: no aparecen en lo que recibe el
servicio de interpretación, y los HCIs de un análisis son faciales y de mirada. Eso es comportamiento del Engine, no
del SDK, y puede cambiar: declara lo que mandas, se use o no.

**En vivo, por el camino de este SDK, lo que NO sale nunca:** ni un píxel de vídeo, ni una muestra de audio. El fotograma se
procesa en un `OffscreenCanvas` y se descarta; el audio pasa por el `AudioWorklet` y sólo salen
coeficientes.

**En modo grabación es al revés: se graba vídeo y audio.** Con `createRecordingClient` (o
`mode: 'record'`) el dispositivo (móvil, tableta o escritorio) graba vídeo y audio (el audio, crudo
como en §3) y guarda la grabación por trozos en IndexedDB (`neuro-capture-recordings`) hasta que se sube o se
libera: `uploadRecording` borra la copia local cuando el receptor la guardó y la notificó, `release()` la borra sin
subirla, y un `abort()` antes de que se entregue o una grabación que se pierde (la pista de vídeo terminó, el grabador
falló o no hubo sitio: `E_RECORDING_LOST`, `E_STORAGE_FULL`) la borran sin entregarla. Lo que nadie libera caduca a
las **72 h** del primer trozo y se barre la siguiente vez que esa página crea un cliente de grabación, empieza una
grabación, libera o lista las pendientes; si nadie vuelve, sigue en el dispositivo hasta que el navegador o la persona
borren los datos del sitio. La grabación se sube **a tu receptor** (`createUploadReceiver` de
`@neurologyca/capture-server`, en tu almacenamiento), y el procesador que la reproduce la descarga de ahí con una URL
firmada (§10). Borrar la copia de tu receptor es de tu backend (`receiver.remove(captureId)`, tras el webhook
`interpreting` o el `succeeded`, lo que llegue antes, o según tu retención).

**Con la grabación viaja su manifiesto**, y lleva más que ids. Además de `captureId`, `userProtocolId`,
`protocolMechanicId` y las fronteras de cada step, lleva el `userAgent` completo del navegador, `sdkVersion`,
`handheld` (si es móvil o tableta), la fuente de la que se grabó (`client.input`: `camera`, `stream` o `video`), el
códec, la tasa de bits y la resolución del grabador, la orientación y
`facingMode`, los tramos con la pestaña oculta, los huecos de audio y de vídeo, las muestras de tiempo del estímulo y
`serverClockSkewMs`. Se guarda en IndexedDB con el vídeo, se sube a tu receptor y lo lee el procesador. El user-agent,
junto a la IP que ve tu receptor, se clasifica igual que los logs de §6.

⚠️ **Una precisión que importa para tu ficha.** La documentación de kodec advierte de que su trama
KPN lleva un **espectrograma log-mel de 80 bandas** de la voz, del que «no se puede descartar una
reconstrucción parcial del contenido». **Ese bloque viaja por el WebSocket de kodec, que este SDK no
abre.** Lo que el canal `channels.audio` pone en el frame del Engine son los **diez escalares** de la
tabla, no el espectrograma (`BackendFrame`). Aun así: f0, los formantes (F1/F2) y el
HNR **describen la voz de una persona concreta**. Son datos de voz, no métricas agregadas.

Y la versión de kodec de la que depende este paquete no tiene ninguna vía que transmita audio
crudo: el audio que sale del dispositivo, en modo grabación, va solo dentro del vídeo grabado.

---

## 3 · El audio se capta CRUDO, y eso lo hace más identificable

Cuando la transcripción está encendida, el SDK abre el micrófono así:

```ts
// how the SDK asks for the microphone when transcription is on
await navigator.mediaDevices.getUserMedia({
  video: true,
  audio: { autoGainControl: false, noiseSuppression: false, echoCancellation: false },
})
```

**Sin control automático de ganancia, sin supresión de ruido y sin cancelación de eco.** Es
deliberado: kodec deriva de ese mismo micrófono las características afectivas —energía (activación),
shimmer, HNR— y el AGC normaliza el volumen de forma continua, que es justo lo que las destruye.

**La consecuencia hay que decirla entera: la señal cruda es *más* identificativa que la procesada.**
Conserva la dinámica real de la voz, el ruido de fondo de la sala y el timbre sin normalizar. Un
tratamiento que asuma «audio de calidad telefónica, difícil de atribuir» está describiendo otra cosa.

Dos límites más que kodec declara y conviene no prometer por encima de ellos:

- **`audio_quality.trust` sólo ve la capa del navegador.** No detecta el AGC de unos auriculares
  Bluetooth, las mejoras de micrófono de Windows ni el aislamiento de voz de macOS/iOS.
- **En iOS el valor es `unknown`**, porque WebKit no implementa esa restricción. `unknown` **no es
  «apagado»**: es «no se sabe».

---

## 4 · La transcripción literal entra en el prompt de un LLM

No es un resumen, ni una lista de palabras clave, ni una puntuación. **Es lo que la persona dijo.**

El recorrido, de punta a punta (lo que llegó al Engine se puede leer desde tu backend, §9.4):

1. **Dónde se transcribe depende del modo.** En vivo, Whisper corre **en el navegador** y el audio no se transmite a
   ninguna parte. **En modo grabación, el audio sale del dispositivo dentro de la grabación** y el transcrito lo
   produce el procesador, en el servidor, a partir del vídeo subido; cada step lleva en `sttByStep` el modelo que lo
   transcribió (`sttModel`).
2. El texto de toda la sesión viaja como `speech.text`, y partido por step en `sttByStep`, en el `Final` del último
   step (en vivo lo adjunta el SDK en el navegador; en grabación, la reproducción del procesador).
3. El Engine lo pliega en **`engine_output.session.context_text`**.
4. Hoy, con el Engine con el que trabaja este paquete, ese campo viaja **literal** en lo que recibe el servicio de
   interpretación, que lo usa para redactar la interpretación con un LLM. Viaja además **por step**, como
   `steps[].transcript`, sacado de `sttByStep`.

Lo que hoy llega con él: `speech.text` entero; la frase de `PATCH /query` como `context_phrase`; `reason` y `source`
de `POST /context` dentro de cada step. Hoy **no llegan** `speech.startMs`/`endMs`/`spokenMs`, `language`, `accuracy`,
`list` ni `sttCutBy`. Qué campos pasa el Engine al servicio de interpretación lo decide el Engine, no este SDK:
no se puede inspeccionar desde fuera; lo que sí puedes leer es lo que llegó al Engine (§9.4).

Tres cosas que esto obliga a poner en la ficha:

- **Todo lo que se diga delante del micrófono mientras un step está abierto puede acabar en el
  prompt**, incluido lo que diga un tercero que pase por la sala. El SDK pausa el reconocedor entre
  steps a propósito, pero dentro de un step no filtra nada.
- **Hoy, ningún identificador de la persona acompaña al texto.** En lo que recibe el servicio de interpretación no
  aparecen `name`, `externalId`, `app_user` ni variantes. Lo que viaja son `tenant_id`, `tenant_name`, `protocol`,
  `user_protocol_id`, `protocol_mechanic_id`, `narrative` y `engine_output`. **Eso permite que el `name` del usuario
  sea una etiqueta opaca sin degradar el informe**, y es la mitigación más barata que tienes.
- **Fija el idioma de la transcripción**: con `createProtocolClient` es `transcribe.language`; si no lo fijas, kodec
  cae al idioma de la página. Una página en inglés capturando en español devuelve **texto traducido,
  bien puntuado y equivocado** — y eso es un dato personal inexacto, con lo que eso implica.

---

## 5 · Activar transcripción descarga ~145 MB de un CDN de terceros

Encender la transcripción hace que **el dispositivo de la persona que tienes delante** pida a
servidores que no son tuyos, ni nuestros:

| Qué | De dónde, por defecto (lo decide kodec) |
|---|---|
| Runtime y `.task` de MediaPipe (siempre, con o sin transcripción) | `cdn.jsdelivr.net` y `storage.googleapis.com` |
| transformers.js 4.2.0 | `cdn.jsdelivr.net` |
| **Los pesos de Whisper — `onnx-community/whisper-base` q4, ~145 MB** | el hub de Hugging Face (`huggingface.co` → `*.hf.co`) |
| Los binarios de onnxruntime-web | En la ruta WebGPU con JSPI, `cdn.jsdelivr.net`; en las demás, de donde decida transformers.js |
| El modelo Silero VAD (`@ricky0123/vad-web` 0.0.30, ~2,2 MB; sólo si pides `transcribe.sileroVad`, apagado por defecto) | `cdn.jsdelivr.net` |

**Eso revela a esos terceros la IP del usuario final, su user-agent y un patrón de uso**, aunque
ningún dato capturado les llegue. Y no es una descarga menor: en red móvil, tener el modelo listo puede llevar
**95,5 s**.

Se descarga **una vez por origen** y queda en el **Cache Storage** del navegador (§7).

### Autoalojarlo: qué se puede

| Activo | ¿Autoalojable desde el SDK? | Cómo |
|---|---|---|
| Módulo de MediaPipe | **Sí** | `kodec: { visionUrl }` |
| WASM de MediaPipe | **Sí** | `kodec: { wasmUrl }` |
| `.task` de cara / manos / cuerpo | **Sí** | `kodec: { faceModel, handModel, poseModel }` |
| transformers.js | **Sí** | `transcribe.selfHost.transformersUrl` (o `transcribe.transformers`, el módulo ya importado por tu bundler) |
| **Pesos de Whisper (~145 MB)** | **Sí** | `transcribe.selfHost.modelHost` |
| Los binarios de onnxruntime-web | **Sí** | `transcribe.selfHost.wasmPaths` |
| El modelo Silero VAD (sólo si lo pides) | **Sí** | `transcribe.sileroVad: { url }` |

`KodecTuning` reenvía las tres primeras. Las tres de la voz van en `TranscribeConfig.selfHost`
(`{ modelHost, transformersUrl, wasmPaths }`), que el SDK reenvía a `enableLocalTranscription()` de kodec **clave a
clave**, y sólo las que tienen valor: una clave que dejas fuera, o que llega `undefined` porque su variable de entorno
no estaba puesta, no se manda, y kodec usa su CDN para ese fichero. `selfHost` vale en tu configuración y en el
`transcribe` del `neuro.config.json` del tenant, que se fusionan campo a campo
([`SDK-OPTIONS.es.md` §1.5](SDK-OPTIONS.es.md#15--voz)). Las tres hacen falta juntas para un despliegue sin terceros: son
tres descargas distintas desde tres sitios. `wasmPaths` vale en cualquier ruta, no sólo en la de WebGPU con JSPI:
kodec usa las rutas propias antes que las de la librería al cargar el reconocedor, y el SDK también se las pasa a la
comprobación previa de kodec (`canTranscribe`).

**Silero, aparte.** `transcribe.sileroVad` (apagado por defecto) se reenvía a kodec tal cual, y en su forma de objeto
lleva `url` (`TranscribeConfig.sileroVad`): kodec descarga el modelo de esa URL y, sin ella, de `cdn.jsdelivr.net`;
con `true` o `'measure'` usa siempre la de por defecto. Si lo enciendes en un despliegue sin terceros, pásale
`{ url }` con tu copia del modelo.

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

⚠️ **`wasmPaths` como cadena es un prefijo que acaba en `/`, y bajo él kodec pide una pareja concreta.** Con WebGPU y
JSPI, `ort-wasm-simd-threaded.jspi.mjs` y `ort-wasm-simd-threaded.jspi.wasm`; con WASM, y en WebKit (Safari, y
cualquier navegador en iOS), `ort-wasm-simd-threaded.mjs` y `ort-wasm-simd-threaded.wasm`. Sirve las dos parejas. Si
falta un fichero de la que toca, la voz no arranca: aviso `stt` con `cut.code: 'stt-runtime-missing'` y la URL que falta
(la guía de transcripción, §10). `TranscribeConfig.selfHost.wasmPaths` acepta también un objeto, `{ wasm, mjs }`, que
apunta a los ficheros exactos; en WebKit, a esos dos de la compilación simple. Afecta sólo a la voz; la cara no se ve
afectada.

Así que, para un despliegue sensible a la privacidad, **las opciones reales son tres**: aceptar la descarga de
terceros y declararla, no encender la transcripción, o **autoalojarlo todo** (las tres de visión, las tres de la
voz y, si encendiste Silero, su `url`).

**Compruébalo en tu despliegue.** El SDK entrega esas URL a kodec; qué descarga kodec con ellas es de kodec. Antes de
declarar «sin terceros», abre la pestaña de red del navegador en una captura real con transcripción y confirma que
ninguna petición sale de tu origen.

**CSP.** Si tu página lleva una `Content-Security-Policy` estricta, esas descargas se bloquean y la
transcripción no arranca: el síntoma llega como `transcription.workerBlockedByCsp` en el informe de
sesión (§9). Sin autoalojar, tendrás que permitir al menos `cdn.jsdelivr.net`, `storage.googleapis.com`,
`huggingface.co` y `*.hf.co`. Autoalojándolo todo, sólo tu propio origen, **siempre que Silero esté apagado o lleve
su `url`**: con `sileroVad` encendido y sin `url`, el modelo sigue saliendo de `cdn.jsdelivr.net`, y hay que
permitirlo.

⚠️ Y un aviso independiente que se lee junto a éste: **quien decide esas URLs decide qué código corre
en tu página.** `visionUrl`, `transformersUrl` y `wasmPaths` cargan **código**, no datos. Fíjalas en
tu build; nunca las tomes de una query string ni de una configuración remota editable. Eso incluye el
`neuro.config.json` del tenant si alguien que no eres tú puede editarlo: es público, y un `selfHost` en él decide
qué código carga tu página.

### Preparar antes de empezar adelanta esas peticiones

`client.prepare()` y `prepareCapture()` descargan lo mismo, de los mismos sitios y con la misma configuración (`kodec.*`
y `transcribe.selfHost` valen igual), pero **antes de que la persona empiece**: mientras rellena un formulario o lee
las instrucciones, quizá antes de decidir si empieza, y aunque no llegue a empezar nunca. Así, la IP y el momento de
uso llegan a esos terceros antes, y en sesiones que no acaban en ninguna captura. Por defecto se prepara sólo la cara,
unos **13,5 MB** (el paquete de visión, el WASM de MediaPipe y el modelo de la cara); la voz, unos **170 MB** (145 MB
de pesos, 22,5 MB del runtime de onnxruntime y la librería), sólo si la pides con `models: { speech: true }` (o
`prepare: { speech: true }` en `prepareCapture`). En Safari y en iOS la voz no se prepara: se descarga al empezar la
captura, como sin `prepare()`.

**Descargar la voz no pide permiso de micrófono** y no abre la cámara: la persona no ve ningún diálogo, así que nada le
dice que se están gastando esos datos de su tarifa. Pide la voz cuando sea aceptable gastarlos, por ejemplo después
de que la persona acepte que se use su micrófono (§8). La preparación nunca llama al Engine ni envía nada capturado:
no hay nada capturado.

---

## 6 · Identificadores: qué viaja en una URL y acabará en logs

**El `userProtocolId` va en la ruta de casi todas las llamadas**:
`GET /user-protocols/{up}`, `GET /user-protocols/{up}/mechanics/{pm}`,
`GET /user-protocols/{up}/{pm}/sessions`, `GET /results/{up}/{pm}`, `POST …/{pm}/context`,
`PATCH …/{pm}/query`, `GET /stream/{up}`.

Dos identificadores más viajan en una URL:

- **El baseline lleva el `externalId` del usuario en la ruta**: `GET /users/{externalId}/baseline` y
  `POST /users/{externalId}/baseline`. Es el identificador que tú eliges para la persona: si es su email o su nombre,
  acaba en los mismos logs. Otra razón para que sea una etiqueta opaca (§10, punto 2).
- **La cancelación de una posición lleva el `captureId` en la query**: `POST …/{pm}/cancel?captureId=…`. Si el
  `captureId` es tuyo, no metas en él datos personales (§9).

Consecuencia práctica, y hay que escribirla en la ficha: **esos identificadores quedarán en los
access-logs de tu proxy, de tu CDN y de cualquier balanceador por el que pase, junto a la IP y el
user-agent de la persona.** El `userProtocolId` es la clave primaria de una captura biométrica; tratar esos logs como
«logs de servidor sin datos personales» sería un error de clasificación. Decide su retención igual
que decides la de los resultados.

Lo que **no** viaja en una URL, y conviene saberlo para no sobre-declarar:

- **El token no.** Detrás del proxy de `@neurologyca/capture-server` (`createEngineProxy`), el
  navegador no tiene token: lo pone el proxy y ninguna petición del navegador lleva `Authorization`. Si integras
  sin ese proxy (`getToken`), va en la cabecera `Authorization`, también en el SSE: el stream se abre con
  `fetch`, no con `EventSource`.
- **La `apiKey` del tenant no llega jamás al navegador.** La sostiene tu backend
  ([`INTEGRATION.es.md` §2.1](INTEGRATION.es.md#21--la-parte-común-el-token-y-el-proxy-del-engine)).
- **`kodecSessionId`** (en el informe de sesión, §9) es el id que kodec genera para esa captura y
  viaja **una sola vez** ahí. Deliberadamente **no** se usa el `userProtocolId` para eso: el paquete
  de kodec se reenvía a `onSignals` a ritmo de frame, y poner ahí la clave primaria biométrica la
  metería en tu telemetría treinta veces por segundo.

⚠️ **Si el navegador recibe un token (`getToken`, sin el proxy de `capture-server`), ese token autoriza también
administrar tu tenant**: con él funcionan `POST` / `PATCH` / `DELETE /users`, `POST /user-protocols` y `/analyze`. La
separación navegador/servidor de los dos paquetes **protege del error, no del atacante**. Qué rutas abre tu
proxy está tabulado en [`INTEGRATION.es.md` §3.3](INTEGRATION.es.md), y la lista de las que **no** hay que
abrir, en su §2.9.

---

## 7 · Qué queda escrito en el dispositivo de la persona

Las cuatro primeras filas las escribe kodec; la grabación, este SDK; el transcrito no toca el disco.

| Qué | Dónde | Qué contiene | Caducidad | Cómo se borra |
|---|---|---|---|---|
| Registro de la «escalera de memoria» | `localStorage`, clave **`kodec.stt.v4`** | Sólo hechos del **aparato**: si una configuración mató la pestaña y con qué binario, el peor parón y la peor latencia medidos, la versión mayor del navegador, marcas de tiempo de carga del modelo. **Ni texto, ni tiempos de habla, ni identificadores de persona** | **Ninguna.** Persiste indefinidamente | `forgetMemoryLimit()` de kodec borra la clave entera |
| Nonce de pestaña | **`sessionStorage`**, clave **`kodec.stt.tab`** | Un identificador aleatorio de **esa pestaña**, para que dos pestañas no se pisen el registro | **Muere con la pestaña** (sobrevive a una recarga, por diseño) | Cerrar la pestaña |
| Claves obsoletas | `localStorage`, **`kodec.stt.v3`** y **`kodec.stt.intentando.v2`** | Registros de versiones anteriores | — | **Kodec las borra él mismo** al leer el registro; no se migran |
| Pesos del modelo de voz | **Cache Storage** (lo hace transformers.js) | ~145 MB de Whisper. No es dato personal, pero **delata que este origen usó transcripción** | Hasta que el navegador o la persona borren los datos del sitio | `forgetMemoryLimit()` **no** lo toca |
| Grabación en modo grabación (sólo `createRecordingClient` o `mode: 'record'`) | **IndexedDB**, base `neuro-capture-recordings` (versión 2): el almacén `chunks` (los trozos) y el almacén `recordings` (una fila por grabación completa) | **El vídeo y el audio de la persona**, por trozos; y, por grabación completa, su manifiesto (con `captureId`, `userProtocolId`, `protocolMechanicId`, las fronteras de cada step, el `userAgent` del navegador y los datos del grabador y del aparato que enumera §2), el tipo y el tamaño | Caduca a las **72 h** del primer trozo, pero sólo se borra cuando esa página vuelve a usar la grabación; si no vuelve, hasta que se borren los datos del sitio. El barrido **salta** una grabación cuya subida está en marcha (§7, abajo) | `uploadRecording` (tras guardarse y notificarse en tu receptor), `release()`, un `abort()` antes de entregarse, o una grabación que se pierde (`E_RECORDING_LOST`, `E_STORAGE_FULL`) |
| Transcrito acumulado de la sesión | **Memoria** de kodec, no disco | **El texto literal y sus tiempos de habla** | Hasta que se suelte | El SDK lo suelta al cerrar (abajo) |

**Lo que deja preparar.** Lo que `prepare()` descarga queda donde lo deja una captura: los pesos de la voz en el
**Cache Storage** (la fila de arriba) y los ficheros de la cara en la caché HTTP del navegador. Queda **en el navegador
de la persona** aunque no llegue a capturar, hasta que el navegador o la persona borren los datos del sitio; con
`level: 'cache'` (y con `prepareCapture()`, desde otra página) eso es todo lo que hace. `level: 'memory'` carga además
los modelos en la memoria de la página, y sin `keepPrepared` los sueltan `client.release()`, el cierre de la página o
la captura que los usa.

**Lo que conserva `keepPrepared`.** Con la opción, la captura no los suelta: el cliente conserva, entre una captura y
la siguiente, lo preparado y lo que cargaron las propias capturas y líneas base, hasta `client.release()`, el cierre de
la página (`pagehide`, también al entrar en la bfcache) o que kodec deje inservible una parte. Quien los suelta eres
tú, con `client.release()`, o el navegador al irse la página. Lo que se conserva son modelos, no lo capturado: el
transcrito de cada sesión se suelta al cerrarla igual (abajo), y nada pasa a disco. Pero el modelo de la cara de
MediaPipe **puede arrastrar estado del último fotograma** de una captura a la siguiente (kodec reinicia sus marcas de
tiempo en cada sesión, no ese estado interno), y la persona de la captura siguiente puede ser otra. Si en tu caso un
mismo aparato pasa de una persona a otra y eso no es aceptable, no actives la opción, o llama a `client.release()`
entre una persona y la siguiente.

✅ **El transcrito en memoria lo suelta el SDK por ti.** Al cerrar la captura, el SDK le pide a kodec el transcrito
con `sessionSpeech({ consume: true })`, que lo devuelve y lo libera de kodec. Lo que queda vivo a partir de ahí es la
copia que el SDK te entrega y **la que tú guardes**. Si tu política tiene un plazo de retención de cliente, empieza a
contarlo ahí.

**En vivo, el cliente no persiste en disco nada de lo capturado.** No hay buffer de sesión, ni
cola, ni copia de respaldo de landmarks o audio. **En modo grabación sí se persiste** (la fila de la grabación, en la
tabla): el vídeo y el audio quedan en IndexedDB hasta que se suben, se liberan o se pierden. Lo que nadie
libera caduca a las 72 h del primer trozo, pero sólo se borra la siguiente vez que esa página usa la
grabación (crea un cliente de grabación, graba, libera o lista las pendientes); si no vuelve, sigue en
el dispositivo hasta que el navegador o la persona borren los datos del sitio (§2).

Tres precisiones que cambian lo que puedes declarar:

- **El barrido de las 72 h salta una grabación cuya subida está en marcha**, en esa pestaña o en otra: la que tiene
  tomado o en espera el candado `neuro-upload:<captureId>` (Web Locks), leído al empezar el barrido. Sin Web Locks, o
  en el borde exacto de las 72 h, una subida todavía puede perder sus trozos; falla seguro
  (`E_UPLOAD_LOCAL_UNREADABLE`), nunca manda nada corrupto
  ([`INTEGRATION.es.md` §4.4](INTEGRATION.es.md#44--pendientes-dispositivos-compartidos-y-qué-se-libera-cuándo)).
- **Una grabación que el SDK niega no abre la cámara ni escribe nada.** Un `captureId` que ya tiene una grabación (o
  trozos de una) en ese navegador se niega con `E_CAPTURE_ID_IN_USE` antes de pedir la cámara, sin tocar lo guardado;
  un navegador que no puede grabar MP4/H.264 se niega con `E_RECORDER_UNSUPPORTED` antes de la cámara, de la
  orientación y de cualquier llamada al Engine. En los dos casos no hay permiso pedido, ni vista previa, ni trozos.
- **Un dispositivo compartido guarda las grabaciones de todos** hasta que se suben: la lista de pendientes las
  devuelve todas, y filtrar por `manifest.userProtocolId` del usuario actual antes de subir es tuyo (el receptor, de
  todas formas, rechaza una captura ajena antes del primer byte).

---

## 8 · Consentimiento

**Kodec no puede verificar el consentimiento, y este SDK tampoco. El momento lo pones tú.** El SDK sólo abre la
cámara, y el micrófono cuando toca (abajo), cuando tu código llama a `captureProtocol`, a `captureBaseline`, a
`calibrateGaze` o a `watchQuality`. Lo que tienes que hacer: recoger el consentimiento **antes** de esa llamada, hacerla sólo desde un gesto de la persona (un
clic en tu botón, después de que haya aceptado) y no llamarla nunca sin él. Ese gesto es el punto donde tu recogida
de consentimiento tiene que estar ya hecha, no después.

**Cuándo se pide el micrófono, por modo:**
- **En vivo**, sólo si hay transcripción. Sin ella la petición de permisos es únicamente de cámara.
- **En modo grabación, siempre**: se graba el audio con el vídeo, y no hay transcripción que lo decida.
- **El baseline (`captureBaseline`)**, nunca: sólo cámara.
- **La calibración de la mirada (`calibrateGaze`)**, nunca: sólo cámara, y no se transmite nada de ella — los
  fotogramas sólo alimentan el seguidor de mirada en el dispositivo.
- **La vigilancia de calidad (`watchQuality`)**, nunca: sólo cámara, y no se transmite nada de ella — los
  fotogramas sólo alimentan los quality flags en el dispositivo.

Pedir el micrófono cambia el diálogo de permisos que ve la persona, y cambia la categoría de dato que
tratas.

Lo que un consentimiento informado tiene que poder decir aquí, con los hechos de este documento:

- Que se captará **la geometría de su cara** hasta 30 veces por segundo, y que eso es dato
  biométrico.
- En vivo: que **no se graba vídeo ni audio**, y que ninguna imagen sale del dispositivo (§2). En
  modo grabación: que **se graba su vídeo y su audio**, que se guarda en su dispositivo hasta
  subirse, y adónde se sube y quién lo borra (§2).
- Si sigues su mirada (`gaze`, sólo en vivo): que se registra **dónde mira y a qué** (§2).
- Si hay transcripción: que **lo que diga se transcribe y el texto se envía**, dónde se transcribe (en vivo, en su
  navegador; en modo grabación, en el servidor del procesador, a partir del audio subido), y que ese texto lo lee
  un modelo de lenguaje para redactar la interpretación (§4).
- Si hay transcripción en vivo: que su dispositivo **descargará ~145 MB desde servidores de terceros**, y
  cuáles (§5).
- Qué finalidad tiene la interpretación, quién la lee y **cuánto tiempo se conserva** — y lo que la
  §10 dice sobre el borrado.

⚠️ **En vivo, quién enciende la transcripción.** Sin `transcribe` ni en tu configuración ni en el
fichero de tenant, no hay transcripción ni micrófono. Pero un `transcribe` en el `neuro.config.json` del tenant la
enciende aunque tu código no lo pida, y `transcribe: false` en tu configuración la apaga siempre. Si
no quieres micrófono, pasa `transcribe: false`. Un permiso de micrófono que la persona no esperaba es
un problema de consentimiento, no un detalle de configuración.

---

## 9 · Telemetría: `SessionReport` es lo único que tienes

Es **la única telemetría de cliente del SDK**, y sin ella no se puede diagnosticar una captura de campo: un
reconocedor roto y una sala en silencio, por ejemplo, sólo se distinguen leyéndolo (§9.1).

Se recibe una sola vez por captura, por `onReport`:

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

Se dispara **exactamente una vez**, por el primer camino terminal que llegue: un `stop()` limpio, un
`abort()`, o una sesión que terminó de otra forma. **No viaja en el POST**: es tuyo y se queda en tu lado.

**Qué lleva:** contadores, milisegundos, booleanos y códigos de error; textos de configuración y del aparato (idioma de
la transcripción y de dónde salió, modelo, `dtype`, backend y artefacto del reconocedor, delegado y ruta
de captura); mensajes de error de diagnóstico (por qué no arrancó el worker de
voz, el motivo de la cancelación); e identificadores técnicos de la captura (el id de sesión de kodec,
`correlationId`, `captureId` y, por step, su `type` y su `mediaPid`). **No lleva texto transcrito, ni
landmarks, ni el `userProtocolId`.** Tres de esos identificadores pueden ser **tuyos**: el prefijo de
`correlationId` lo eliges tú (`correlationId` del cliente), `captureId` puede ser un uuid que pases
tú a `captureProtocol`, y el informe de un baseline (`captureBaseline`) lleva como `correlationId`
`baseline-<externalId>`, con el `externalId` del usuario. **No metas datos personales en ellos**: viajan en este informe y en las
peticiones al Engine. Con esa condición, el informe se puede enviar a tu telemetría sin
reclasificarlo.

### 9.1 · Empieza SIEMPRE por `transcription.vad`

**Los demás contadores miden lo que llegó al modelo. El VAD descarta antes.** Así que una sala en
silencio y un reconocedor roto **se ven idénticos** si no lees este bloque primero. Un informe como éste:

```
emitted: 0 · discardedRepetitionLoop: 0 · discardedEmpty: 0 · discardedLowConfidence: 0
discardedBySilero: 0 · confidenceMeasured: 0 · pending: 0
vad: { utterances: 6, voicedFrames: 1096 }   ← the microphone, perfect
```

tiene la forma exacta de una habitación vacía, con el VAD demostrando lo contrario.

| Lectura | Qué significa | Qué hacer |
|---|---|---|
| `transcription === null` | Nunca se adjuntó reconocedor: transcripción apagada, o el arranque del STT falló | Busca el aviso `stt`, que lleva la causa escrita |
| `vad === null` | Kodec no contó nada | El transcriptor no llegó a existir, o la versión no lo reportaba |
| `vad.utterances === 0`, `voicedFrames` bajo | **Nadie habló, o el micro no sonaba** | Micrófono silenciado en el sistema, o entrada muerta elegida por el navegador |
| **`vad.utterances > 0` y `emitted === 0`** | **El micro funcionó y el modelo no emitió nada** | Mira primero los `discarded*`; después `inferenceErrors` y `codecErrors` |

Ese último caso es tan concreto que el SDK **ya te avisa solo**: emite el aviso `stt.silent`, con tres
guardas para no dar falsos positivos. Con kodec 4.0.2 o posterior sus causas comunes son los descartes por baja
confianza, los bucles de repetición o Silero: mira los `discarded*` de la tabla de §9.2. La guía «Transcripción y
bundlers» dice cómo distinguirlas: [`TRANSCRIPTION-AND-BUNDLERS.es.md`](TRANSCRIPTION-AND-BUNDLERS.es.md).

### 9.2 · El resto del bloque `transcription`

| Campo | Para qué |
|---|---|
| `emitted` | Utterances con texto. `0` es un cero **medido**; `null` es «no se midió» |
| `inferenceErrors` | Inferencias que **lanzaron** (kodec ≥ 4.0.2). Junto a `vad.utterances`, distingue un transcriptor roto de una sala en silencio |
| `discardedEmpty`, `discardedLowConfidence`, `discardedBySilero`, `discardedRepetitionLoop`, `discardedAnnotationOnly` | Qué filtro se comió las utterances. Uno por encima de cero **nombra** al culpable |
| `retriedSplit`, `recoveredMs` | Cortes `max-length` de 15 s con confianza baja que kodec reintentó partidos en dos mitades en vez de tirarlos, y los ms de habla que eso rescató (kodec ≥ 4.1.3; `null` con uno anterior). Su cociente dice si el reintento compensa en tus capturas |
| `discardedAntiStuck`, `discardedAntiStuckMs` | Habla que el **VAD** tiró como ruido continuo tras tres cortes forzados de 15 s sin pausa: nunca llegó al modelo, así que ningún contador de arriba la ve. Cuántos tramos y cuántos ms sumaban. Típico de respuestas largas sin pausas; léelo con `vad.discardedNoise`. `null` si nadie contaba, y `discardedAntiStuckMs` también `null` si algún descarte no dijo su duración. Lo cuenta el SDK sin leer el texto del evento |
| `confidenceMeasured` / `confidenceUnmeasurable` | Si la inferencia llegó a ejecutarse. ⚠️ Cuentan **por instancia** del transcriptor, no por sesión |
| `confidenceFilter: 'inoperative'` | `discardedLowConfidence` **no** es fiable en esa sesión |
| `modelLoad` | Lo que costó tener el modelo listo. **`null` es la respuesta a «¿llegaron los pesos?»** |
| `usesWorker: false` | La inferencia corrió en el hilo principal: **congelaciones de 5,4–18,4 s** de vídeo. Reencuadra un recuento de frames pobre |
| `workerBlockedByCsp`, `workerFailedBecause` | Tu CSP, o por qué no arrancó el worker |
| `pending`, `lostOnClose`, `flushTimedOut`, `flushMs` | La cola al cerrar: explica la latencia y predice el texto perdido. ⚠️ `flushMs` es el vaciado del **último** step, y puede incluir la inferencia de la cola del step anterior si aún estaba en la cadena de kodec: su `flush()` espera a la cadena entera |
| `cutBy` | Kodec **apagó** la transcripción a mitad. `when` dice si fue en la puerta o en marcha |
| `stepsTranscription[]` | Una entrada por **cada** step abierto: `{ order, type, transcribed }` y, por step y **sin texto**, `emitted`, `spokenMs`, `cutsMaxLength` (cortes forzados `max-length`), `retriedSplit` y `recoveredMs` (enunciados rescatados por el reintento por mitades, y su habla), `discarded` (eventos `transcript-discarded`, sólo contados), `discardedAntiStuckMs` y `discardedMs` (toda el habla tirada en el step, anti-atasco incluido). Todo `null` en un step con `transcribed: false`. Los enunciados se atribuyen por sus marcas de tiempo, y los descartes también desde kodec 4.1.3, que las pone en todos menos el anti-atasco; sin marca de tiempo, al step transcrito abierto o al último que cerró. El SDK nunca lee el texto de un descarte. Detalle en [`INTEGRATION.es.md`](INTEGRATION.es.md), «Cuánto se transcribió de cada step» |

### 9.3 · Lo demás del informe

- **`clock`** — el reloj de frames. Mide, por frame, `arrival − kodec timestamp`. Un `slopeMsPerSec` que crece es la
  tubería quedándose atrás; `head` y `tail` comparan el principio con el final. **`clock === null` significa que no
  llegó ni un frame**, que es el diagnóstico de una cámara que nunca fijó una cara. `saturated` marca que algún
  percentil se salió de escala — no invalida el `p50` que viene al lado.
- **`speech`** — `unattributed`, `undetailed`, `windowPartial`, `maxArrivalLagMs`, `outOfOrder`,
  `outsideSession`. **Lee `maxArrivalLagMs` primero** cuando el transcrito por step parece mal
  atribuido: es el único que ve el fallo conocido (una pestaña oculta suspende el `AudioContext` y
  todas las marcas quedan adelantadas por igual, lo que mantiene la secuencia monótona y engaña a los
  otros dos). ⚠️ Es un número **sin umbral**: un step que acaba en silencio reporta segundos aquí por
  construcción.
- **`codecErrors`** — cuántas veces disparó cada código de error de kodec, **contado por el SDK**. Es
  lo único del informe que **no depende de que kodec pueda ver su propio fallo**, y por eso existe:
  una inferencia que muere dentro del worker no mueve ningún contador de kodec, que entonces afirma
  un `0`.
- **`hiddenMs`** — milisegundos con `document.hidden` mientras la sesión estaba abierta (desde 0.21.0);
  `null` si no hay `document`. Cruza con el aviso `capture.throttled`. **`cancel`** puede venir lleno
  tras un `stop()` en una sesión inválida: dice si el SDK canceló la posición y por qué razón no.
- **`alignmentMisses` / `framesBeforeFirstPacket`** — «llegó tarde» y «aún no había llegado nada» son
  fallos distintos y se cuentan por separado a propósito.
- **`endedBy`** — ⚠️ **trampa**: dice **cómo cerró el ciclo de vida**, no si el análisis llegó. Un
  `endedBy: 'stop'` convive perfectamente con una interpretación que nunca llegó. Para eso, `onError`.
- **`captureQuality`** — **los fps que kodec mide de sí mismo**, resumidos sobre toda la sesión a
  partir del evento que emite una vez por ventana cerrada de ~1 s. Lleva `fps` (la última ventana),
  `minFps`, `maxFps`, `windows`, `delegate`, `capture` y `droppedTotal`. Son **tres** cifras de tasa
  y no una a propósito: la dispersión dentro de una misma sesión es mayor que casi cualquier
  diferencia que alguien querría concluir de un número suelto. **`minFps` es el que explica una
  sesión sin pulso** — el estimador deja de estimar por debajo de 8 fps. Y `delegate: "CPU"` explica
  una sesión lenta entera: en CPU la tasa cae a alrededor de una cuarta parte. `droppedTotal` satura
  en 65 535, igual que en el cable.
- **`transcriptionSetup`** — con qué se montó el reconocedor: `backend`, `model`, `dtype`,
  `artifact`, `language`, `languageSource`, `usesWorker`, `sileroReady`, `modelReason`,
  `deviceFellBackFrom`, `diarization`, `provisionalVetoLifted` (el veto provisional que esta sesión
  borró al demostrar que da vídeo, o `null`: `executor`, `browser` —la versión mayor del navegador—,
  `reason`, `stallMs`, `latencyMs`, `baseFps`, `provisional`, `model`, `atEpochMs` y `magnitude`; hasta
  entonces sólo vivían en el almacenamiento del navegador). Dos que valen por sí solos: **`usesWorker: false` significa
  que cada intervención DETIENE el vídeo mientras dura**, y **`languageSource`** dice de dónde salió
  el idioma — si pone que se autodetectó, el texto puede volver traducido al inglés sin que nada
  falle.
- **`modelDownload`** — si los pesos llegaron, agregado por fichero: `files`, `filesDone`,
  `loadedBytes`, `totalBytes`, `totalKnown`. ⚠️ **`totalKnown: false` es lo normal**, no un fallo:
  sin `Content-Length` no hay total contra el que comparar, y entonces el porcentaje que se ve
  durante la descarga no significa nada.
- **`transcriptionLoad`** — cómo acabó la carga del modelo de voz, tal como la contó kodec: `outcome`, `stage` (en qué
  sub-etapa acabó), `reason` y `ms`. `null` si no llegó a intentarse o no se informó (sin transcripción, con un
  proveedor propio, con un plazo vencido antes de la carga o tras un abort durante el arranque de la voz): `null` no
  quiere decir que todo fuera bien.
- **`kodecSessionId`** — correlaciona este informe con los logs de kodec: lo estampa en cada paquete
  y en cada `utteranceId`.
- **`device`** — en qué se hizo la captura
  ([`INTEGRATION.es.md` §3.6](INTEGRATION.es.md#36--pantalla-de-preparación-y-arranque-lento), «El dispositivo de la
  captura»): clases gruesas inferidas del navegador (`handheld`, `os`, `browser`), la fuente (`input`) y la pista de
  vídeo en el primer frame (`track`: tamaño, tasa, qué cámara, orientación). **Sin identificadores ni versiones**: ni
  el user-agent, ni el modelo del dispositivo, ni la versión del navegador o del sistema. Queda donde queda el resto
  del informe: en el navegador y en lo que hagas con `onReport`; en captura diferida, en el informe del replay, que el
  procesador guarda y sirve por su API como el resto de ese informe. **Nunca se envía al Engine.** **No** depende de
  `startup.includeUserAgent`: esa opción gobierna sólo el user-agent del informe de arranque (§9.5), y `device` no
  lleva user-agent, sólo clases derivadas de él, así que no hay nada que quitar. Y no es
  `SessionReport.startup.device`, que es la lista de comprobaciones de capacidad del arranque.

### 9.4 · Comprobar qué llegó al Engine

Cuando algo va mal, `admin.getResults({ userProtocolId, protocolMechanicId })` desde **tu backend** dice qué guardó el
Engine de esa sesión: los agregados (`aggResults`), y en `speech`, por step, la pregunta que se mostró
(`questionText`) y lo que se dijo (`transcript`). Sirve para comprobar si el transcrito llegó de verdad, a qué step,
y si los agregados traen datos.

Tres cosas antes de usarlo:

- **Es una lectura de tu backend**, con la credencial que ya tienes: no la hagas desde el navegador.
- 🔴 **`speech` contiene el transcrito literal.** Es dato personal de categoría especial: no lo
  pegues en un ticket, ni en un chat, ni en un log que no tenga la misma retención que los
  resultados.
- Un análisis fallido responde **HTTP 200 con `status: "failed"`** y un texto de plantilla — el código HTTP no te
  sirve para detectarlo. Y `completeness.synthesis: "partial"` **no** significa «la síntesis salió a medias», sino
  que algún nodo anterior no fue `ok`.

### 9.5 · El informe de arranque

Además del `SessionReport`, cada arranque deja un `StartupReport`: cómo fue, etapa a etapa, desde la llamada hasta que
la captura empezó ([`INTEGRATION.es.md` §3.6](INTEGRATION.es.md#36--pantalla-de-preparación-y-arranque-lento)). En vivo y en el
baseline llega en `SessionReport.startup`; en grabación sólo te llega si lo envías.

**Qué lleva:** las etapas con su estado, su motivo y sus milisegundos, y las sub-etapas de las cargas de kodec; los
bytes de las descargas, cuando kodec los cuenta, y si salieron de la caché o de la red, cuando lo sabe; el diagnóstico del dispositivo, que son capacidades (contexto seguro, WebGPU, almacenamiento…);
lo que kodec recuerda de este dispositivo (`learned`); la versión del SDK; si fue una captura en vivo o una grabación (`mode`); un `startupId` aleatorio, que no sale de
nada del Engine; la hora de inicio; y, salvo que lo quites, el `userAgent` del navegador y su `uaVersionToken`. **No
lleva biometría, ni texto transcrito, ni tokens, ni claves, ni ids del Engine** (ni `userProtocolId`, ni
`protocolMechanicId`, ni `captureId`).

**Los informes de una preparación** (`kind: 'prepare'`) van al mismo `startup.report.url` que los de captura (en
`prepareCapture()`, al de su `startup`) y llevan lo mismo, con las mismas reglas de `includeUserAgent` y `context`: las
etapas `device`, `face-model` y `speech` con sus sub-etapas, bytes y procedencia; el diagnóstico; `learned`; la
respuesta de la puerta de la voz (`transcriptionGate`); `estimatedSpeechMs`; y `level` y `cutBy`. En la preparación de
una grabación, el diagnóstico incluye `indexeddb` y `storage-quota`, que lleva los MB libres del dispositivo,
redondeados. El informe de la captura que usa lo preparado lleva el bloque `prepared`, cuyo `prepareId` es el
`startupId` aleatorio de la preparación: junta los dos informes, no identifica a nadie. **No llevan** biometría (no
se capturó nada), ni texto, ni ids del Engine, ni la lectura de la caché (`PrepareResult.cache` se queda en la página).
Ojo con una consecuencia: una preparación envía su informe aunque la persona no llegue a empezar, así que tu receptor
recibe informes de visitas que nunca capturaron.

- **El user-agent.** `startup.includeUserAgent: false` lo quita del envío **y** de `SessionReport.startup` (la opción
  va fuera de `startup.report`, así que vale también sin `url`). Va por defecto porque es lo que explica un arranque
  que falla en un modelo de móvil concreto; `uaVersionToken` (`Version/…`, `CriOS/…`, `FxiOS/…` o `EdgiOS/…`) guarda la versión real, que el
  resto del user-agent de iOS no dice. No toca `SessionReport.device`, que no lleva user-agent (§9.3).
- **`context`.** Lo pones tú (`startup.report.context`: hasta 8 claves, valores de hasta 128 caracteres) y viaja tal
  cual. Si pones ahí un identificador de tu usuario, el informe pasa a ser dato personal: trátalo como tal.
- **Adónde va.** Sin `startup.report.url`, a ninguna parte: no sale de la página. Con ella, a **tu** URL y a ninguna
  otra. **Nada llega a Neurologyca automáticamente.**
- **Cuánto se guarda.** El receptor de `@neurologyca/capture-server` (`createStartupReportReceiver`) guarda sólo el
  cuerpo validado y la hora de llegada —ninguna cabecera, ni la IP— y lo barre como mucho una vez por hora, al llegar un informe (o cuando
  llamas a `sweep()`): borra lo que pasa de 14 días. Nunca guarda más de 100 MiB: un informe que no cabe se rechaza y
  un barrido borra lo más antiguo para hacer sitio, sin borrar nunca el fichero en el que está escribiendo. Los dos límites son los de por defecto y se configuran.

---

## 10 · Derecho de supresión: `DELETE /users` borra de verdad, y no tiene vuelta atrás

El borrado de un usuario exige confirmación en el cuerpo. Hoy, con el Engine con el que trabaja este paquete, una
respuesta 200 significa que el Engine dice haberlo borrado ya (no programado), con el recuento de lo borrado:

```
DELETE /users/{externalId}   (no body)               → 400 «To confirm, 'confirm' must repeat the user's external id.»
DELETE /users/{externalId}   { confirm: externalId } → 200 { deleted, tenantPid, counts }
                                                       the user and what counts lists are gone
DELETE again                                         → 404
```

`admin.deleteUser(externalId)` manda ese cuerpo `{ confirm }` por ti y devuelve
`{ deleted, tenantPid, counts }`. `counts` dice qué se fue con el usuario, por tipo (fotogramas,
sesiones, inscripciones…); es `null` si el Engine no lo dice, nunca ceros.

⚠️ **Trátalo como irreversible.** Ni este SDK ni el de servidor ofrecen forma de deshacerlo, y con una respuesta 200
lo que `counts` cuenta ya no está en el Engine. Una respuesta 204 sin cuerpo es otro caso: el borrado queda programado
(punto 1, abajo). Pide la confirmación en **tu** interfaz antes de llamar, no después.

**Lo que no hay.** No hay ruta para deshacer una **inscripción** sin borrar al usuario:

```
DELETE /user-protocols/{up}                → 405
PATCH  /user-protocols/{up}                → 405
POST   /user-protocols/{up}/invalidate     → 404
DELETE /user-protocols/{up}/{pm}/sessions  → 405
```

**Qué hacer con esto:**

1. **Borra con la credencial adecuada.** Un token `read_all` sólo alcanza a los usuarios que creó
   esa misma credencial; con uno que creó otra, `deleteUser` falla con `E_CREDENTIAL_FORBIDDEN`. Un usuario que no
   existe, o que es de otro tenant (el Engine sólo busca en el tuyo), da `E_USER_UNKNOWN`. ⚠️ Si el Engine responde
   **204 sin cuerpo** (un Engine que programa el borrado a plazo en vez de ejecutarlo), `deleteUser` lo rechaza con
   `E_ENGINE_HTTP` porque la respuesta no dice qué se borró, pero **el Engine sí actuó**: el usuario queda marcado
   para borrarse. No lo leas como «no se borró nada».
2. **Minimiza en el origen igualmente.** El `externalId` y el `name` los eliges tú; hoy **ningún
   identificador de usuario llega al servicio de interpretación** (§4), pero el `externalId` sí viaja en la ruta del
   baseline y acaba en logs (§6): úsalos como **etiquetas opacas**
   y guarda la correspondencia con la persona real en tu propio sistema.
3. **Guarda `counts` como constancia** de cada supresión que ejecutes: es lo que el Engine dice que
   borró.
4. **Lo que `counts` no cubre:** lo que haya salido **del Engine** —lo que el servicio de interpretación haya
   guardado de sus análisis—. `counts` declara lo que el Engine borró; trata el resto en tu acuerdo de encargo del
   tratamiento. Y lo que **tú** guardaste (interpretaciones, resultados) lo borras tú.

### En tu receptor de subidas: el vídeo grabado, y cuándo se borra

En modo grabación, el vídeo y el audio de la persona (y su manifiesto) acaban en **tu** almacenamiento, el del
receptor de `@neurologyca/capture-server` (`createUploadReceiver`; disco local con `localDiskStorage`, o un
`UploadStorage` tuyo). Lo que el receptor borra solo, lo que borras tú, y cuánto dura cada cosa (detalle en
[`INTEGRATION.es.md` §2.4](INTEGRATION.es.md#24--el-receptor-de-subidas)):

- **`receiver.remove(captureId)` es la puerta del RGPD.** Borra la subida (el vídeo, el manifiesto y su estado) y,
  si estaba confirmada, deja una **lápida** que sólo lleva el `captureId` y dos fechas —ni vídeo ni manifiesto— durante
  `tombstoneTtlMs` (**7 días** por defecto, nunca menos de 72 h), para que un móvil que aún tenga su copia reciba
  410 y la libere en vez de volver a subirla. ⚠️ Un `remove` que rechaza puede haber borrado ya la captura (si su
  estado no se podía leer, borra igualmente y vuelve a lanzar el error): repítelo, nunca lo leas como «no se
  borró nada». Llámalo tras el webhook `interpreting` o el `succeeded` del procesador, lo que llegue antes, o según
  tu retención.
- **Lo que nunca terminó de subirse se borra solo, pero sólo si llamas a `receiver.sweep()`** (el receptor no
  arranca temporizadores): una subida sin confirmar que lleva `abandonedAfterMs` (**72 h** por defecto, la vida de
  la copia del móvil) sin tocarse se borra **sin lápida**. Con `localDiskStorage`, `sweep()`
  borra también una subida cuyo estado ya no se puede leer, sin la marca de confirmada, cuando es más vieja que
  `tombstoneTtlMs`; una ilegible **con** esa marca (su vídeo puede ser la única copia) se **conserva** y se te
  comunica por `onError` en cada barrido, para que la revises o la borres con `remove`.
- **Lo confirmado no caduca solo.** Un vídeo confirmado y no borrado se queda en tu almacenamiento hasta que llames a
  `remove`: su retención es tuya, y tiene que estar en tu registro de tratamiento.
- **La URL firmada del vídeo es una credencial al portador.** La que firma `receiver.signedUrl` (para que el
  procesador lo descargue) vale **24 h** por defecto y **nunca más de 7 días** ni más que la lápida. Quien la
  tenga descarga el vídeo: no la registres (un proxy inverso guarda la query en sus registros). Se revoca con
  `remove`, o rotando el secreto de firma, que las invalida todas.

El procesador descarga el vídeo por esa URL para reproducirlo y analizarlo. Qué copias de trabajo guarda y durante
cuánto depende de quién opere ese servicio: pídelo por escrito y ponlo en tu registro de tratamiento. **Con el servicio
de Neurologyca.** Hasta que se firme el acuerdo de tratamiento de datos (DPA), úsalo solo en pruebas con personas que hayan consentido.

⚠️ **Tampoco hay rotación ni revocación de credenciales** en ninguno de los dos paquetes: ni de la
`apiKey` ni de un token ya acuñado. Se rota fuera del SDK ([`INTEGRATION.es.md` §8](INTEGRATION.es.md)).

---

## 11 · Resumen para la ficha de tratamiento

| Pregunta | Respuesta corta |
|---|---|
| **Categoría** | Biométrico derivado; en la práctica, artículo 9 RGPD (§1) |
| **Qué se transmite** | 478 landmarks, 52 blendshapes, `headPose`, `featuresMeta`; en vivo y si lo pides, `gaze` (dónde mira); más el transcrito literal si se activa (§2, §4). En modo grabación, además, el vídeo, el audio y el manifiesto con el user-agent (§2) |
| **Qué NO se transmite** | En vivo, por el camino de este SDK, ninguna imagen ni muestra de audio. En modo grabación, el vídeo y el audio se graban, se guardan en el dispositivo y se suben a tu receptor (§2) |
| **Audio** | Crudo, sin AGC ni supresión de ruido — **más identificativo** (§3) |
| **Tratamiento automatizado** | La interpretación la redacta un LLM sobre el transcrito literal. Se transcribe en el navegador en vivo, y en el servidor del procesador en modo grabación (§4) |
| **Terceros en el dispositivo** | Por defecto, jsDelivr, Google Storage y Hugging Face (~145 MB con transcripción): IP revelada. Autoalojable entero (`kodec.*`, `transcribe.selfHost` y, si encendiste Silero, `transcribe.sileroVad.url`). `prepare()` adelanta esas peticiones a antes de empezar, sin pedir permiso de micrófono (§5) |
| **Escritura en el terminal** | `kodec.stt.v4` (localStorage, sin caducidad), `kodec.stt.tab` (sessionStorage), pesos en Cache Storage (§7); en modo grabación, el vídeo, el audio y el manifiesto en IndexedDB hasta subirse o liberarse; lo que no, caduca a las 72 h pero sólo se borra cuando esa página vuelve a grabar, liberar o listar pendientes (y nunca mientras se sube), y si no vuelve, hasta que se borren los datos del sitio (§2, §7) |
| **Identificadores en logs** | `userProtocolId` en las rutas, `externalId` en la del baseline, `captureId` en la query de la cancelación; token en cabecera, nunca en URL (§6) |
| **Consentimiento** | Lo recoges tú, antes de llamar a `captureProtocol`, `captureBaseline`, `calibrateGaze` o `watchQuality`, que es cuando el SDK abre la cámara (y el micrófono: en vivo con transcripción, en grabación siempre; nunca en el baseline, en la calibración ni en la vigilancia de calidad). El SDK no lo verifica (§8) |
| **Supresión** | `deleteUser`: hoy, con respuesta 200, el Engine dice haber borrado ya lo que `counts` cuenta, sin forma de deshacerlo desde los paquetes; con 204, el borrado queda programado (§10). En modo grabación, el vídeo de tu receptor se borra con `receiver.remove` (lápida de 7 días, sólo metadatos); lo no confirmado, con `sweep()` a las 72 h (§10) |
| **Credenciales al portador** | La URL firmada del vídeo: 24 h por defecto, nunca más de 7 días; no la registres (§10) |
| **Telemetría del integrador** | `SessionReport`: contadores, sin texto ni landmarks; el dispositivo en clases gruesas, sin identificadores ni versiones, nunca enviado al Engine (§9) |
| **Informe de arranque** | Etapas, tiempos, diagnóstico por capacidad y, salvo `includeUserAgent: false`, el user-agent; sin biometría, texto ni ids del Engine. Sólo sale con `startup.report.url`, y sólo a tu URL; el receptor lo guarda 14 días o 100 MiB por defecto (§9.5) |

Documentación relacionada: [`README`](../README.es.md) · [`INTEGRATION.es.md`](INTEGRATION.es.md) ·
[`SDK-OPTIONS.es.md`](SDK-OPTIONS.es.md) · [`TRANSCRIPTION-AND-BUNDLERS.es.md`](TRANSCRIPTION-AND-BUNDLERS.es.md) · el README de
`@neurologyca/capture-server`.
