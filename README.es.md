> **Este repositorio es un espejo de solo lectura** de `@neurologyca/capture`, publicado para poder leerlo e instalarlo desde npm. Se distribuye bajo una **licencia propietaria** (véase `LICENSE`), no de código abierto: puedes usar el paquete según permite la licencia, y nada en él concede derecho a copiarlo, modificarlo o redistribuirlo más allá de eso. Aquí no se leen incidencias ni pull requests. El acceso al SDK, a su documentación y al soporte pasa por tu **cuenta de DevLab**: https://devlab.neurologyca.com/

Español · [English](README.md)

# @neurologyca/capture

SDK empotrable que mete la captura del **Engine 2.0** de Neurologyca en la página de un integrador.
Graba a una persona con su webcam **siguiendo los steps de un protocolo**, manda los landmarks
biométricos al Engine y devuelve los **HCIs** (y, cuando el Engine puede, una interpretación).

La credencial del Engine (`apiKey`) **nunca llega al navegador**: la sostiene el backend del
integrador, que hace de proxy y pone él mismo el token. Con el proxy de `@neurologyca/capture-server`
(`createEngineProxy`), el navegador **tampoco recibe un token**: los clientes se crean sin `getToken`.
La integración es programática: no hay un componente hecho, la interfaz es tuya.

> **Este paquete habla sólo Engine 2.0.** El cliente de Engine 1.5 (`createNeuroClient`, `createCapture`,
> `EngineSession`, `siteKeyTokenProvider`, el bundle `v1`) se retiró, y ninguno de esos símbolos
> existe en el paquete.

Usarlo requiere una cuenta de Neurologyca: con ella llegan la credencial del Engine, los protocolos y los
identificadores de la taxonomía. Licencia: propietaria — ver `LICENSE`.

---

## 1 · Empieza aquí

Tres modos, y la guía de integración los cuenta de punta a punta:

- **En vivo:** la página crea `createProtocolClient` sin `getToken` y los frames van al Engine, por tu proxy, mientras
  la persona está delante (guía §3).
- **Grabación con subida:** el móvil graba con `createRecordingClient` (solo MP4/H.264) y sube con `uploadRecording`
  al receptor de tu backend (guía §4).
- **Procesado en servidor:** un servicio procesador repite la grabación contra el Engine y avisa a tu backend con un
  webhook firmado (guía §5). Dos variantes. **Con el servicio de Neurologyca** (por defecto, donde tu DevLab lo ofrece)
  no despliegas nada: la consola de DevLab da `PROCESSOR_URL` y la IP de salida del servicio, y `PROCESSOR_API_KEY` y
  `PROCESSOR_SECRET` (los revela el equipo de administración de tu organización; «Incluir mi key y las credenciales del procesador», en el zip del
  starter de grabación, mete la pareja vigente desde cualquier equipo activo; es una por organización); tu backend expone tres rutas HTTPS públicas
  (el vídeo, el token y el webhook), y cada `submit` lleva el `taxonomy`, el `language` y los `transcribeSteps` de esa
  captura. Hasta que se firme el acuerdo de tratamiento de datos (DPA), úsalo solo en pruebas con personas que hayan consentido. **Alojado por ti** (más adelante): podrás recibir el procesador (una imagen de contenedor) y su guía de
  alojamiento para ejecutarlo en tus servidores; entonces las tres rutas van en un listener interno.

⚠️ **El consentimiento es tuyo, y va antes de la llamada.** El SDK abre la cámara —y el micrófono si hay
transcripción (en grabación, siempre)— cuando tu código llama a `captureProtocol` (o a `captureBaseline`, o a `calibrateGaze` o `watchQuality`, que sólo abren la cámara). Recoge el
consentimiento **antes** y haz esa llamada sólo desde un gesto de la persona, después de que haya aceptado
(la guía de privacidad, §8).

⚠️ **La cámara sólo se abre en un contexto seguro:** sirve la página por `https://` (o desde `http://localhost`). Por
`http://` con una IP, `captureProtocol` rechaza con un `TypeError`; `classifyMediaError(e)` lo da como
`'insecure-context'`. Para probar en un móvil, usa un túnel HTTPS.

Son tres piezas: la página, una configuración pública y el backend.

### `index.html` — la página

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

El bundle no registra nada al cargarse: pone la API del paquete en `window.NeuroCapture`. Nada toca
la red ni la cámara hasta que la persona pulsa tu botón. La interfaz (qué se ve en cada step, cuánto
dura, el consentimiento) es tuya; `describeStep(step)` te da lo que el Engine dice de cada step, y
`session.stepTiming()`, cuánto lleva abierto el step frente al mínimo y el máximo del Engine, con los que el SDK
compara la duración real (`stepDurations`, la guía de opciones, §1.13). Lo que una página de captura suele necesitar
alrededor (pantalla encendida, aviso al cerrar, fallos de cámara, vertical, `POSITION_RESERVED`) está en
`@neurologyca/capture/helpers`, sin interfaz (guía §4.2).
Para **grabar en el móvil y subir después** (`createRecordingClient`, `uploadRecording`,
`listPendingRecordings`, `abandonUpload`), el bucle entero, ejecutado por los tests, está en
la guía de integración, §4.1.

`{{userProtocolId}}` y `{{protocolMechanicId}}` los **renderiza tu backend**. El primero lo devuelve
la inscripción (§3); el segundo se lee de `GET /user-protocols/{userProtocolId}` —
te lo da `admin.getNextPosition()` del paquete de servidor —
ver la guía de integración, «De dónde sale el `protocolMechanicId`».

> **El bundle, desde una CDN o desde tu origen.** `capture.global.js` es `dist/capture.global.js` del paquete
> (la entrada `./global`). El paquete es público en npmjs.com, así que unpkg y jsDelivr lo sirven:
> `https://cdn.jsdelivr.net/npm/@neurologyca/capture@<version>/dist/capture.global.js`. **Fija la versión exacta** en
> esa URL: sin ella, cada versión nueva llega a tu página sin que despliegues nada. También puedes copiar el fichero
> a tu propio origen, como hace la página de arriba (`/capture.global.js`).

> **MediaPipe no es una dependencia de este paquete, y no la instales «por si acaso».** Los ficheros de visión los
> descarga **kodec en tiempo de ejecución** desde `cdn.jsdelivr.net`, con la versión que kodec fija; nadie la importa,
> así que no va en `dependencies`. Si necesitas servirlos desde tu origen (CSP estricta, despliegue sin salida a
> internet), usa `kodec.visionUrl` y `kodec.wasmUrl`, y ahí sí instalas y sirves los ficheros tú; los del reconocedor
> de voz, con `transcribe.selfHost`. Los orígenes que hacen falta con la configuración por defecto están en
> la guía de privacidad, §5.

### `neuro.config.json` — la taxonomía, pública

Sin este fichero la captura **no arranca**: `createProtocolClient` exige `taxonomy.contextId`, y sin
él el Engine resolvería el objetivo por frase, en silencio y con 200.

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

Es **público por construcción**: viaja al navegador. Nunca lleva credenciales —
`defineTenantConfig()` intenta detectar claves con pinta de secreto y valores con pinta de JWT y
lanza, pero eso es una red de seguridad, no una garantía. Los identificadores de arriba son de
relleno; **los tuyos te llegan con la configuración con la que se te entrega la
integración**, y los fija quien administra tu tenant. Atajo: `admin.listProtocolLibrary()`
ya te devuelve `group.contextId` y `group.targetConstellationHciId` de cada protocolo — los dos pueden venir
`null`, y entonces pídeselos a quien administra tu tenant. ⚠️ El SDK no puede comprobarlos
antes de capturar: una errata aparece después, como un 422 de `/analyze`.

`subcontextByMechanic` existe porque el subcontexto depende de la **mecánica**, y equivocarse no
falla: produce un análisis con el ámbito equivocado y un 200.

### El backend — el proxy del Engine

Tu backend monta el proxy de `@neurologyca/capture-server`: abre sólo las rutas que el navegador
necesita, comprueba en cada petición que los ids son de quien llama, y pone él mismo el token del
Engine. El navegador no ve ni la credencial ni un token. Es el bloque de
la guía de integración, §2.1, tal cual:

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

`ENGINE_BASE` es la URL absoluta del Engine, **`https:` salvo que apunte a loopback** (`localhost` exactamente,
`127.0.0.0/8` o `[::1]`), **sin credenciales, query ni fragmento**: cualquier otra se rechaza al construir (un
`TypeError` que no la repite). El navegador rechaza igual un `baseUrl` con credenciales. Cada acuñación del token tiene un
tope de 20 s; pasado, `E_MINT_TIMEOUT` (y la siguiente petición vuelve a acuñar). Para grabar, el backend monta
además el receptor de subidas (`createUploadReceiver`): el proxy y el receptor están en la guía de integración,
§2.1 y §2.4, con sus contratos HTTP en §2.7. Las rutas que el proxy abre son las de su §3.3, «Lo que pasa por el
proxy, y por qué».

> **`getToken` sigue existiendo, opcional, para quien no use este proxy**, con una advertencia: lo que
> se acuña para el navegador es un token de developer de tu tenant, que puede llamar al Engine
> directamente. Ese camino está en la guía de integración, §2.9.

---

## 2 · Control fino: `createProtocolClient`

Con un bundler, el paquete se instala y se usa desde JavaScript: tu propia interfaz, un `MediaStream`
que ya tienes, y tú decides cuándo empieza y acaba cada step.

```bash
npm install @neurologyca/capture
```

Se instala desde npmjs.com, sin token ni configuración de registro. `@neurologyca/kodec`, el códec que hace la
captura en el dispositivo, entra como dependencia.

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

Y la captura, step a step:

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

`session.step(n)` también se abre y se cierra a mano (`start()` / `end()`) cuando quien decide es la
persona y no un temporizador. `client` expone además `getProtocolState()`, `retrieveResults()`,
`analyze()` y `getBaselineInfo()`.

**Antes de nada, pregunta si se puede capturar:** `getProtocolState(userProtocolId)` responde en una
llamada si esta persona puede grabar hoy y, si no, por qué y hasta cuándo — cadencia, sesión sucia o
protocolo terminado. Hazlo antes de abrir la cámara.

**Cargar los modelos antes de Start, y conservarlos:** `client.prepare()` carga la cara (y, si la pides, la voz)
mientras la persona hace otra cosa, y la siguiente `captureProtocol()` la adopta; `client.release()` la suelta. Con
`createProtocolClient({ …, keepPrepared: true })` (apagada por defecto, sólo en vivo) lo que cargó cada captura y cada
línea base sigue cargado para la siguiente, así que no hace falta volver a preparar entre capturas: cuesta la memoria
de esos modelos hasta `client.release()` o que la página se vaya, así que llama a `client.release()` cuando la
pantalla se vaya en todo cliente con la opción. En Safari y en iOS sólo se conserva la cara. El detalle, en la guía de
integración y en la referencia de opciones.

La superficie pública entera —tipos, clases de error, el seam de transcripción, los ajustes de
kodec— está en las declaraciones de tipos del paquete (`dist/index.d.ts`), que son la única fuente de
nombres fiable de este paquete.

---

## 3 · La mitad servidor: `@neurologyca/capture-server`

Dar de alta al usuario e inscribirlo en un protocolo es administración, y eso va con la `apiKey`: lo
hace tu backend, nunca el navegador.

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

`protocolPid` es el **uuid público** del protocolo y sale del catálogo
(`admin.listProtocolLibrary()`, campo `pid`). El Engine no acepta el id
numérico del catálogo: lo rechaza con un 400 que lo nombra. El `protocolMechanicId` que la
captura también necesita te lo da **`admin.getNextPosition(userProtocolId)`**, junto con el `order`
y el nombre de la mecánica — ver la guía de integración, «De dónde sale el `protocolMechanicId`».

La guía de esta mitad —el proxy, el receptor de subidas, el procesador y la administración— es la §2 de la guía de
integración; usuarios, inscripción, resultados, el inventario de su superficie y lo que esta separación **no**
protege, en **el README de `@neurologyca/capture-server`**.

---

## 4 · Transcripción

> **Transcripción y minificación.** Con el kodec que trae este paquete, minificar ya no rompe la
> transcripción. Sólo si fuerzas un kodec de la 2.1.0 a la 4.0.1 (o, con webpack, uno anterior a la 4.2.2),
> lee la guía «Transcripción y bundlers».

Está **apagada** salvo que la pidas, y no es un capricho de diseño: encenderla abre el micrófono y
descarga ~145 MB de reconocedor en el dispositivo de quien esté delante. Cuando está encendida, el
SDK adjunta el transcrito como `speech` en el último lote, y el Engine lo pliega en `context_text`
para la interpretación.

Y puede apagarse sola: el vídeo tiene prioridad, así que si kodec detecta que transcribir está costando la
captura en ese aparato, apaga la transcripción y conserva el vídeo. Te
llega por `onWarning` con el motivo en `blocker`, y de los cinco motivos posibles **sólo uno se
levanta**. Cómo enterarte y cómo ofrecer el reintento sin borrar una lectura real, en
la guía de integración, §7.5.

El SDK **no trae reconocedor propio**: la voz es responsabilidad de
`@neurologyca/kodec`, que ya es dueño del micrófono. Lo que queda
es el seam: `makeKodecStt` para usar el de kodec, o cualquier `SttProvider` tuyo.

---

## 5 · Lo que hoy no funciona, dicho en voz alta

- **No hay rotación de credenciales.** Ni en este paquete ni en el de servidor hay método para
  rotar la `apiKey` ni para revocar un token ya acuñado. Se rota fuera del SDK.
- **Un token de developer autoriza también administración.** Tras el
  proxy de `capture-server` el navegador no tiene ninguno; sin él (`getToken`), el que le entregas puede administrar
  tu tenant, y la separación en dos paquetes protege del error, no del atacante. Por eso importa qué rutas abre tu
  proxy — y por eso la tabla de la guía marca cuáles **no** hay que abrir.
- **El OpenAPI del Engine no coincide con el servidor en varios puntos.** El SDK sigue lo que el servidor responde;
  donde los dos discrepan, manda el servidor.

---

## 6 · Dónde seguir

Las guías viajan dentro de este paquete, en su carpeta `docs`, cada una en español y en inglés:

- **La guía de integración** (`INTEGRATION.md`, `INTEGRATION.es.md`): los tres modos, el servidor (proxy, receptor, procesador), el
  cliente, **la tabla de rutas del proxy** y **la de errores**.
- **La guía de privacidad** (`PRIVACY.md`, `PRIVACY.es.md`): **lo que tu registro de tratamiento necesita**: qué dato es (biométrico
  de categoría especial), qué sale del dispositivo, consentimiento, el derecho de supresión (un borrado **físico e
  irreversible**), y la telemetría que tienes.
- **«Transcripción y bundlers»** (`TRANSCRIPTION-AND-BUNDLERS.md`, `TRANSCRIPTION-AND-BUNDLERS.es.md`): la transcripción y tu minificador.
- **Las opciones del SDK** (`SDK-OPTIONS.md`, `SDK-OPTIONS.es.md`): **todas las opciones**, una por una: qué hace, su valor por defecto y
  **qué cuesta encenderla**.
- **El README de `@neurologyca/capture-server`:** la mitad servidor, su instalación y el inventario de su superficie.

Los ejemplos de referencia, en vivo y de grabación, enseñan una página y un backend enteros para cada modo.
Neurologyca los entrega con la integración.
