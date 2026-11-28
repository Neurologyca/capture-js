> **Este repositorio es un espejo de solo lectura** de `@neurologyca/capture-server`, publicado para poder leerlo e instalarlo desde npm. Se distribuye bajo una **licencia propietaria** (véase `LICENSE`), no de código abierto: puedes usar el paquete según permite la licencia, y nada en él concede derecho a copiarlo, modificarlo o redistribuirlo más allá de eso. Aquí no se leen incidencias ni pull requests. El acceso al SDK, a su documentación y al soporte pasa por tu **cuenta de DevLab**: https://devlab.neurologyca.com/

Español · [English](README.md)

# @neurologyca/capture-server

Mitad servidor de `@neurologyca/capture`: el backend entero del integrador, hablando con el Engine 2.0 por HTTP y nada
más. El proxy del Engine (`createEngineProxy`, que pone el token: el navegador no recibe ninguno), el receptor de
subidas de las grabaciones (`createUploadReceiver`), el cliente del procesador y sus manejadores (`tokenUrl`, webhook),
y la administración: alta de usuarios, inscripción en protocolos y lectura de resultados y análisis. Existe para que
la `apiKey` del tenant **nunca llegue al navegador**: el backend del integrador es quien la sostiene, acuña los tokens
y hace las llamadas de administración.

**La guía de esta mitad es la §2 de la guía de integración**: cada pieza con su bloque que corre, sus contratos HTTP
y sus plazos. La guía viaja dentro de `@neurologyca/capture`:
`node_modules/@neurologyca/capture/docs/INTEGRATION.es.md` (en inglés,
`node_modules/@neurologyca/capture/docs/INTEGRATION.md`). Este README es la
instalación, el arranque y el inventario de la superficie, como referencia.

Usarlo requiere una cuenta de Neurologyca: con ella llega la credencial del Engine (`apiKey`). Licencia: propietaria —
ver `LICENSE`.

Sin dependencias de ejecución — ni `@neurologyca/kodec` ni `@mediapipe/tasks-vision`, que un backend
no ejecuta nunca.

## Instalación y arranque rápido

Se instala desde npmjs.com, sin token ni configuración de registro. Va solo en el servidor (Node ≥ 22.12; la entrada
principal corre también en Workers), y no tiene dependencias de ejecución. `dist/` sólo lleva minificados los
espacios: los nombres se conservan, así que una traza de pila se sigue leyendo.

```bash
npm install @neurologyca/capture-server
```

Lo primero que monta un backend es el proxy del Engine: el bloque de la guía de integración, §2.1, que también
reproduce el README de `@neurologyca/capture`. `ENGINE_BASE` es la URL absoluta del Engine, **`https:` salvo que
apunte a loopback** (`localhost` exactamente, `127.0.0.0/8` o `[::1]`; no hay opción para permitir `http:`), **sin
credenciales, query ni fragmento**: una URL `http:` que no sea loopback, una con `user:password@`, un `?` o un `#`, o
una que no se puede analizar, se rechaza al construir con un `TypeError` que no la repite (el `engineBase` de
`buildTenantKit`, que solo se pasa como dato, sigue aceptando `http:`). Cada acuñación del token tiene un tope de 20 s
(`E_MINT_TIMEOUT`). La administración se construye así:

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

`createEngineAdmin` compone **un único** `createHttp` — un solo caché de token, una sola credencial —
sobre todas las funciones del paquete. Cada método corresponde a **una** llamada al Engine documentada
(o, en `listProtocolLibrary` y `analyzeForAudiences`, a un número fijo y explícito de ellas). Un
integrador que prefiera llamar al Engine a mano puede ignorar esta función sin perder nada: cada
función exportada (`createUser`, `enrol`, `analyze`…) también se usa suelta, pasándole tú mismo un
`http` construido con `createHttp`.

> ⚠️ **El presupuesto de tiempo es POR INSTANCIA, no por llamada.** `fetch` se pasa una sola vez a
> `createEngineAdmin`, y **todos** sus métodos usan ese mismo. Este paquete no impone ningún tope
> propio: el que rija es el de tu `fetch`.
>
> Eso importa porque `analyze()` no dura lo que las demás. Las llamadas de administración responden
> en milisegundos; **un análisis tarda entre 60 y 120 segundos**. Si construyes una instancia con un `fetch` de 10 s —razonable para el resto— tu
> endpoint de análisis **abortará siempre**, y el síntoma será «el Engine no responde» en lugar de
> «mi propio presupuesto es demasiado corto».
>
> **No se arregla envolviendo la llamada:** el tope vive en el `fetch`, no en el método. Construye
> **una segunda instancia** sólo para el análisis, con su propio presupuesto:
>
> ```ts
> const admin   = createEngineAdmin({ baseUrl, apiKey, fetch: withTimeout(10_000) })
> const analyzer = createEngineAdmin({ baseUrl, apiKey, fetch: withTimeout(240_000) })
> ```

## Superficie

| Método | Qué hace |
|---|---|
| `createUser`, `updateUser`, `listUsers`, `deleteUser` | CRUD de `app_user`, con las trampas del Engine ya resueltas (UUID generado, narrativa validada antes de escribir). `createUser` rechaza (lanza antes de llamar al Engine) un `externalId` que no es un UUID, salvo que pases `allowNonUuidExternalId: true`. **El rol es un nombre** (`role: 'role_1'`), opcional, y `AppUser.role` (`string \| null`) se lee del eco del Engine, nunca de lo que mandaste; `roleId` se **rechaza** con un `Error`, porque el Engine lo ignora en silencio y el usuario se crearía sin rol. `timezone` (IANA) se acepta al crear y al modificar; `updateUser` acepta `role: null` y `timezone: null` para quitarlos. `listUsers({ limit? })` devuelve `{ users, total }` — `total` puede ser **mayor** que `users.length`: el Engine corta en 100 por defecto y 500 como máximo — y es **el directorio entero del tenant**, que cualquier token del tenant puede leer. `deleteUser(externalId)` manda `{ confirm: externalId }` y devuelve `{ deleted, tenantPid, counts }`: es un **borrado físico e irreversible** (ver la guía de privacidad, §10) |
| `listProtocolLibrary` | Cruza las seis llamadas de `/catalog/*` en un árbol de protocolos. Cada entrada trae su `pid` —el uuid público— y **no** el id numérico del catálogo: ese id no sirve para inscribir |
| `enrol(externalId, protocolPid, opts?)`, `listEnrolments` | Inscribe un usuario en un protocolo por su **uuid público**. No lee el catálogo: traduce las respuestas del propio Engine — un `deprecated` llega como su 409 y da `E_PROTOCOL_DEPRECATED` (**terminal**, con `cause.publishedProtocolPid`), y un 404 da `E_PROTOCOL_UNKNOWN` con el mensaje del Engine dentro. Un `archived` **se acepta igual que un `published`**: 201 con `protocolNotice`, porque archivar es la jubilación normal de una versión y cortar dejaría tirado a quien va a mitad. ⚠️ Ese aviso **también sale por `opts.onWarning`** (y por el sink del admin si no pasas ninguno): devolverlo no bastaba, porque un campo devuelto se pierde en silencio al desestructurar la respuesta y nadie se entera de que el protocolo está archivado |
| `getResults`, `getProtocolResults`, `listSessions` | Lee resultados agregados/en bruto y las sesiones de una posición, sin esperar a que el navegador siga abierto. `getResults` devuelve también `speech`: por step (las mismas claves que `aggResults`), `questionText` —la pregunta mostrada, en el idioma de la narrativa de la persona— y `transcript` —lo que se dijo—, cada uno presente solo si tiene texto; `{}` si no hay nada, `null` si el Engine al que hablas aún no envía el bloque. `getProtocolResults({ userProtocolId })` devuelve `{ mechanics }`, una entrada por mecánica con sesión (`protocolMechanicId`, `order`, `rawResults`, `aggResults`, `speech`); necesita la credencial de desarrollador, un token de captura no puede leerla |
| `analyze` | Pide el análisis de una posición, opcionalmente **para una `audience` concreta** y con un `correlationId` propio para esa llamada. Se niega a devolver uno con `status: "failed"`. Un 200 **no** garantiza un análisis nuevo, ni con `reAnalyze: true` — mira `AnalyzeResult.keptPrevious` y, más autoritativo, `AnalyzeResult.fromCache`. `AnalyzeResult.structured` son los datos estructurados de la interpretación, enteros (`null` si la respuesta no los trae). Si el Engine todavía está generando el análisis (su `202 ANALYSIS_IN_PROGRESS`), ni lanza ni avisa: `interpretation: null` con **`AnalyzeResult.inProgress: true`** y **`AnalyzeResult.retryAfterMs`**, lo que pide esperar antes de volver a preguntar (`null` si no lo dice); en cualquier otra respuesta `inProgress: false`, `retryAfterMs: null` |
| `readScoreIndex` | Lee de esos datos estructurados un índice de 0 a 100 que el servicio de interpretación calcula en algunos dominios: `readScoreIndex(result.structured)` lee `wellness_index`, y como segundo argumento se puede pasar otra clave. Devuelve `{ value, band, indicatorsUsed, degradedSignals, status, label }` (`'ok' \| 'degraded' \| 'not_shown'`; con `not_shown`, `value`, `band` y `label` son `null`). `label` es la frase que se muestra junto al número, escrita por el servicio de interpretación en el idioma de la narrativa: muéstrala tal cual; es `null` en interpretaciones guardadas antes de que existiera. Devuelve `null` si el dominio no tiene ese índice, si la interpretación es anterior a él o si la forma no cuadra; en este último caso avisa por `onWarning` con un mensaje que empieza por `score-index.malformed:`. Usa `value` y `label` tal como llegan, sin recalcularlos ni componerlos; cómo mostrarlo está en la guía de integración |
| `analyzeForAudiences` | Dos (o más) lecturas de la misma sesión, una por audiencia, en serie. **Ya no toca a la persona** (no manda `PATCH /users`) **ni fuerza el recálculo** (no manda `re_analyze` ni `reAnalyze`): el Engine cachea por `(session, audience)`, así que pedir la misma audiencia dos veces es una lectura barata. Lanza `E_AUDIENCE_KEPT_PREVIOUS` en vez de devolver una lectura que el Engine no generó de verdad para la audiencia pedida. Una lectura que todavía se está generando vuelve con `AudienceReading.inProgress: true` y su `retryAfterMs` |
| `getNextPosition` | La posición que toca capturar ahora: `{ userProtocolId, protocolMechanicId, order, mechanicName }`, o `null` si la inscripción está completa. **Es el par que necesita `captureProtocol` en el navegador** (`createProtocolClient` o `createRecordingClient`) — sin esto, este paquete podría inscribir a alguien y luego no saber decir qué capturar |
| `buildTenantKit(protocolPid, opts?)` | Genera un kit de configuración (`{ kind, config, env, pending, notices }`) para un protocolo del tenant: deriva `taxonomy.contextId`/`hciId` del grupo del protocolo, lista los subcontextos candidatos que el Engine declara para el contexto y señala en `pending` cada decisión que no puede tomar por ti (a qué subcontexto corresponde cada mecánica, qué rol usar: el hueco `env.ROLE` trae como `candidates` los nombres válidos que lista el Engine, ausente si no los lista). `engineBase` **no se pasa**: `admin.buildTenantKit` lo rellena con la `baseUrl` con la que construiste `createEngineAdmin`, para que nunca puedas entregar por error un kit apuntando a un Engine distinto del que administras. `env.ENGINE_API_KEY` siempre queda vacío — el generador corre donde vive la credencial, no donde va a vivir el kit. **No escribe ningún fichero**: es una función pura que devuelve el objeto en memoria — volcarlo a disco (por ejemplo `neuro.config.json`, `env.example` y un fichero con lo que queda en `pending`) es trabajo de quien la llama, y antes de escribir conviene comprobar que nada del kit es una credencial. ⚠️ **De dónde salen los candidatos:** de `GET /catalog/contexts`, el campo `taxonomy.subcontexts` del contexto de tu protocolo. Son los contextos que el Engine asigna a tu tenant, pero es una lista del Engine, no una comprobación de que esos ids se resuelvan para tu tenant. Si tu contexto no está entre los asignados, el kit lo dice con un hueco en `pending` (`taxonomy.contextId`) en vez de afirmar que no hay subcontextos. ⚠️ **Los candidatos viajan en `pending[].candidates`, no en `config`:** el subcontexto de cada mecánica es una decisión tuya, así que `config` no lo trae y cada hueco de `pending` lleva su lista de valores posibles (ausente si no hay catálogo que citar o si vino vacío; `why` dice cuál de los dos). **Measurement:** un protocolo que el catálogo marca `interpreted: false` (se mide, nunca se interpreta) da `kind: 'measurement'`, tenga o no contexto su grupo: `config.taxonomy.contextId` es `MEASUREMENT_CONTEXT_ID` (`'measurement'`), un marcador que el paquete del navegador no envía una vez que el Engine dice, al empezar la captura, que el protocolo no se interpreta; `pending` conserva el hueco `env.ROLE`; un `notice` dice que no habrá interpretación y que se capture con `triggerAnalysis: false`. Todo otro kit es `kind: 'context'`. `ProtocolSummary.interpreted` (y `group.interpreted`) lo dice también, `null` si el catálogo no lo dice |
| `validateNarrative` | Comprueba `voice` y `depth` **antes** de escribirlos. Se puede llamar suelta, y merece la pena: el Engine los acepta sin validar y el rechazo llega después, con un 422 en `/analyze` — es decir, **después de que la persona haya hecho la sesión entera** |
| `DEFAULT_NARRATIVE` | Lo que `createUser` escribe si no dices otra cosa: `{ voice: 'third', depth: 'professional', language: 'en' }` |
| `assertServerEnvironment` | Lanza si detecta que esto corre en un navegador. Es la capa de EJECUCIÓN de las tres que mantienen la credencial fuera del cliente, y ya se llama sola en cada petición de administración; se exporta para que puedas ejercitarla en un arranque o en un test |

Además, `createEnrolmentHandler` monta una ruta `(Request) => Promise<Response>` para el flujo donde
el propio usuario final se inscribe desde una biblioteca — ver su JSDoc (en los tipos del paquete) para el
adaptador de una línea a Express. Solo responde a `content-type: application/json` (si no, 415) con un cuerpo de 16 KiB
como mucho (si no, 413), rechaza `Sec-Fetch-Site: cross-site` (403) y solo le da al visitante el mensaje del error con
`E_PROTOCOL_UNKNOWN`, `E_USER_UNKNOWN` y `E_PROTOCOL_BASELINE`; cualquier otro 400 o 404 dice `enrolment refused`.
Como rechaza las peticiones entre sitios, móntala en el mismo sitio que la página que la llama: no tiene opción `cors`.

### Las piezas HTTP y el procesador, por su nombre

El inventario, como referencia: la guía de cada pieza, con su código y sus contratos HTTP, es la §2 de la guía de
integración, y lo que significa cada código de error, su §7.7. Cada pieza HTTP es un manejador WHATWG
`(Request) => Promise<Response>` que no se deja construir sin su puerta (un `authorize`, o la firma del procesador
en el webhook):

- **Informes de arranque:** `createStartupReportReceiver` (receptor anónimo de los informes de arranque del
  navegador: solo `POST`, `204`/`400`/`403`/`405`/`413`/`429`/`507`; exige `allowedOrigins` y un `storage` tuyo, y guarda
  solo el cuerpo validado y su hora de recepción). Su guía es la sección «Informes de arranque» más abajo.
- **Token y proxy del Engine:** `createTokenSource` (acuña y cachea el token del tenant; se le pasa a
  `createEngineAdmin({ tokens })`), `createEngineProxy` (abre solo las rutas de
  `ENGINE_ROUTES`, con su propio token; de la query solo reenvía un `captureId` en minúsculas en `cancel`,
  que acota el corte a esa captura, y cualquier otro valor de `captureId` ahí es un 400; en `/analyze` y
  `/analyze/stream` reenvía solo `{ userProtocolId, protocolMechanicId }`, así que un visitante no puede mandar ni
  `reAnalyze`, ni `audience`, ni `step`) y `ownsAll` (la comprobación de dueño, `userProtocol` y `user`, para su
  `authorize`). Plazos del proxy: `ANALYZE_TIMEOUT_MS` (300 s, `POST /analyze`), `PROXY_TIMEOUT_MS` (120 s, el resto;
  el SSE no tiene plazo total) y `proxyTimeoutMs(spec)`, que dice cuál toca a una ruta.
- **Experimental: `createEngineProxy({ participant: true })`**, para una página que usa la persona capturada, que no
  debe leer sus propias mediciones. Por defecto `false` (todas las rutas como sin ella); un valor que no es booleano es
  un `TypeError`. Con `true`, `results`, `analyze` y `analyze-stream` responden 403 `E_ROUTE_CLOSED` sin llamar a
  `authorize` ni al Engine, y en `/process-kpn-emo` un `triggerAnalysis` (con cualquier grafía) que no sea `false` se
  reescribe a `false` antes de reenviarlo: la captura entra entera, la interpretación no se pide. La primera
  reescritura se avisa una vez por `onError`, con `{ piece: 'proxy', route: 'frames' }`. El stream no se toca, y
  `baseline-get` y `baseline-post` siguen abiertas: si tu backend pide por su cuenta una interpretación de esa sesión,
  su `constellation.complete` sigue llegando a la página por el stream. En el navegador, captura con
  `captureProtocol({ results: 'skip' })` y lee los resultados desde tu backend (`admin.getResults`).
- **Receptor de subidas:** `createUploadReceiver` (el receptor de `uploadRecording`: `handler`, `mediaHandler`,
  `signedUrl`, `manifest`, `notify`, `markNotified`, `pendingNotifications`, `remove`, `sweep`). Sus errores:
  `UploadBusyError` (`E_BUSY`, con `reason`: `'lease'` si otro proceso tiene el lease de la captura, `'reentrant'` si
  la llamada viene de dentro de su propio `onComplete` o mientras corre, `'timeout'` si el candado de la captura no
  quedó libre en `lockWaitMs`, 45 s; las rutas responden entonces 503 `E_BUSY` con `Retry-After`), `UploadStateError`
  (`E_NOT_FOUND`, `E_UPLOAD_GONE`, `E_NOT_COMMITTED`: el estado de la captura no permite lo pedido) y
  `UploadStorageError` (`E_STORAGE`: el almacenamiento no puede responder con seguridad; el receptor contesta 500,
  nunca «no hay nada»). Un `onComplete` que pasa de `onCompleteTimeoutMs` (40 s) hace que la petición responda 503
  `E_NOTIFY_FAILED`, y le llega a `onError` como `OnCompleteTimeoutError`; **el candado de la captura no se suelta
  mientras `onComplete` siga corriendo** (dos a la vez notificarían dos veces), y si termina bien después, la captura
  queda notificada.
- **`onError`, en todas las piezas HTTP** (`createUploadReceiver`, `createEngineProxy`, `createWebhookHandler`,
  `createProcessorTokenHandler`): opcional, `(error, { piece, route?, captureId? }) => void`
  (el tipo del contexto es `HandlerErrorContext`; el de la función, `HandlerErrorHook`). Se llama con cada error que
  la pieza convierte en un 5xx —nunca con el cuerpo de la petición ni con un token—, y lo que haga o lance no cambia
  la respuesta. Sin él, esos 500 y 503 no dejan rastro en ningún sitio: regístralos ahí. Con
  `participant: true` el proxy también lo llama una vez, la primera vez que reescribe un `triggerAnalysis`.
- **Procesador:** dos variantes, con las mismas piezas. Con el **servicio de Neurologyca** (por defecto, donde tu
  DevLab lo ofrece), `PROCESSOR_URL` y la IP de salida vienen de la consola de DevLab; `PROCESSOR_API_KEY` y
  `PROCESSOR_SECRET` los revela el equipo de administración de tu organización en `/account`, y «Incluir mi key y las credenciales del procesador»,
  en el zip del starter de grabación, mete la pareja vigente desde cualquier equipo activo (generar y activar una
  pareja nueva es solo del equipo de administración). La pareja es **una por organización**, compartida por todos sus
  equipos: al rotar, pasa los valores nuevos al backend de **cada** equipo antes de activarlos; hasta que los actives,
  el servicio sigue firmando con el secreto anterior: los manejadores toman un solo `secret`, así que monta una segunda
  instancia de cada uno con el anterior (y su propio almacén de nonces) y pruébala cuando la primera responda 401, o
  despliega y activa seguidos (guía de integración §5.1). Hasta que se firme el acuerdo de tratamiento de datos (DPA),
  úsalo solo en pruebas con personas que hayan consentido. Tu backend expone tres rutas HTTPS públicas
  (el vídeo firmado, `tokenUrl` y `webhookUrl`), que puedes limitar a esa IP como defensa en profundidad, nunca como
  autenticación: la firma HMAC, que verifican `createWebhookHandler` y `createProcessorTokenHandler`, es la que
  autentica. **Alojado por ti** (más adelante), las tres van en un listener interno. El servicio no llega a
  `localhost`: para probar en tu máquina, un túnel HTTPS público o un despliegue. Guía de integración §2.5 y §5.1.
  `createProcessorClient` (`submit`, `getJob`, `retry`; plazo por llamada `PROCESSOR_TIMEOUT_MS`,
  30 s; su `url` y la `videoUrl`, el `tokenUrl` y el `webhookUrl` de cada trabajo tienen que ser `https:` salvo que
  apunten a loopback, o `allowInsecureHttp: true` para una red privada de la que ese tráfico no sale, nunca con usuario
  ni contraseña, y `engineBaseUrl` es siempre `https:` o loopback) y `ProcessorError` (el `code` del procesador, `status`, `retryAfterMs`; el cuerpo de error se lee hasta
  `PROCESSOR_ERROR_BODY_MAX_BYTES`, 64 KiB). `submit` acepta, además, los parámetros de ESA captura: `taxonomy`
  (`ProcessorJobTaxonomy`, `{ contextId, hciId?, subcontextId? }`), `language`, `transcribeSteps` (`[]`: sin transcripción;
  ausente: sin transcripción con el servicio y, con un procesador alojado por ti cuyo cliente lo fija, los de su configuración) e `interimWebhook` (ausente: el valor por defecto del cliente, encendido con el servicio). Con el
  servicio, `taxonomy.contextId` y `language` son obligatorios (si no, 400 `E_BAD_REQUEST`); un cliente que los fija en
  su configuración rechaza un valor distinto (400 `E_JOB_PARAMS_CONFLICT`). Un valor mal formado es un `TypeError` en
  la llamada, y solo viajan los que pasas. Una cuenta con el acceso desactivado recibe 403 `E_CLIENT_DISABLED` en
  `submit` y `retry`; sus trabajos en curso terminan. Para lo que el procesador llama de vuelta: `verifyProcessorSignature`
  (`X-Neuro-Signature`, con WebCrypto; tolerancia de reloj `CLOCK_TOLERANCE_MS`, 5 min), `memoryNonceStore` (nonces
  durante `NONCE_TTL_MS`, 10 min; uno por manejador, nunca compartido), `createWebhookHandler` (cuerpo hasta
  `WEBHOOK_BODY_MAX`, 1 MiB) y `createProcessorTokenHandler` (el `tokenUrl`; cuerpo hasta `TOKEN_BODY_MAX`, 64 KiB).
  Por defecto entrega al procesador el token de desarrollador del tenant, que no está acotado a la captura. Con
  `captureToken: { baseUrl }` (la URL del Engine), pide en su lugar al Engine un **token de captura**
  (`POST /token/capture`). Ese token solo sirve para la ingesta de esa captura, su plan y el stream de su mecánica,
  dura 30 minutos, y el procesador vuelve a pedirlo al caducar. El token de desarrollador nunca sale del servidor.
  Recomendado donde tu Engine ofrezca esa ruta (sin él, el procesador, también el servicio de Neurologyca, recibe el
  token de desarrollador del tenant durante unos minutos); si no la ofrece, déjalo apagado.
- **La espera de la interpretación.** Un trabajo diferido acaba `succeeded` cuando los indicadores **y** la
  interpretación del Engine están listos, o cuando consta que no llegará. Entretanto está en `interpreting` (hasta
  300 s por defecto): `getJob` lo devuelve así, nunca como un `succeeded` a medias, y **cuenta como en curso**.
  - ⚠️ **Despliega el procesador que espera con un `capture-server` que entienda `interpreting`** (este lo entiende). Un
    `createProcessorClient` que no conoce ese estado rechaza con `E_PROCESSOR_PROTOCOL` las respuestas de `submit` y
    `getJob` que dicen `interpreting`, durante toda la espera (hasta 300 s), aunque `interimWebhook` esté apagado, y un
    `complete` que el móvil reintenta recibe un 503 hasta que el trabajo acaba.
  - **El `succeeded` lleva `interpretation`** (`ProcessorInterpretation`), en el webhook y en `getJob`: `'ready'` (ya
    está, el análisis salió `complete`, y `admin.analyze()` la lee de la caché sin pagarla otra vez), `'degraded'` o
    `'failed'` (llegó, pero el análisis salió así: los indicadores están bien; no hay llamada que lea el análisis
    guardado sin rehacerlo: cada `admin.analyze()` cuesta unos 25 s y tokens de LLM, y devuelve el nuevo o, si sale
    peor, el guardado; **nunca en bucle**), `'timeout'`
    (no llegó a tiempo; no es un `failed`), `'unknown'` (se pidió y no se sabe cómo acabó: el evento llegó sin un estado
    legible, el procesador se reinició durante la espera, o la sesión ya estaba procesada por un trabajo anterior,
    `outcome: 'already-processed'`, y el procesador no oyó cómo acabó; entonces puede estar ya en la caché) o
    `'not-requested'` (no se pidió). Las tres causas de `'unknown'` se distinguen por `outcome` (`already-processed`) y
    por `processor.interpretation.reconnects` (`e.processor` en el webhook, `job.processor` en `getJob`): `null` en el reinicio, un número si la escucha oyó el evento sin
    estado legible; en ese caso el análisis está guardado, el Engine trata su estado como `null` y `/analyze` lo sirve
    de la caché. Cuándo pedirla: guía de integración §5.1. El webhook solo lo pasa si es uno de
    esos seis; si no, lo omite. El texto nunca
    viaja en el webhook, ni los HCIs: los HCIs se leen con `admin.getResults(...)` y el texto con `admin.analyze()`.
  - **El aviso intermedio.** Si `interimWebhook` está encendido (con el servicio, por defecto, y se apaga por trabajo
    en `submit`; alojado por ti, en `PROCESSOR_CONFIG`, apagado por defecto), al entrar en `interpreting` llega un webhook firmado **no terminal**, `status: 'interpreting'`, con
    `report` y `processor` a `null`. `createWebhookHandler` lo acepta. Su entrega se sigue aparte, en `getJob().interimWebhook`. No lleva `outcome`,
    `errorCode`, `errorMessage` ni `retryable` (el manejador los quita aunque vengan). ⚠️ **Antes de activarlo, revisa
    tu `onEvent`:** uno que trata como fallo todo lo que no es `succeeded` lee mal `interpreting`, cierra el trabajo
    (la renovación del token se deniega y la espera acaba en un `timeout` falso) y no borra el vídeo. Actualiza el
    manejador primero y activa `interimWebhook` después.
  - **Regla de borrado: borra el vídeo en `interpreting` o en `succeeded`, lo que llegue antes**, y no cierres el
    trabajo hasta el `succeeded`. El terminal no exige que haya llegado el intermedio, y el intermedio puede llegar
    **después** del terminal (una entrega reintentada): no debe volver a abrir nada. Coste declarado: sin el aviso
    intermedio (apagado, o perdido) el vídeo vive en el receptor hasta el terminal, hasta 300 s más que con él.
  - **El `authorize` de `createProcessorTokenHandler`** tiene que contar `interpreting` como en curso (el procesador
    puede renovar el token mientras espera) y comparar el par `(userProtocolId, protocolMechanicId)` con lo que
    guardaste **del trabajo** al hacer el `submit`, no con `receiver.manifest(captureId)`: tras el aviso intermedio la
    subida, manifiesto incluido, ya está borrada, y esa comparación denegaría la renovación (la espera acabaría en un
    `timeout` falso).
- **Subentrada `@neurologyca/capture-server/node`:** `toNodeListener(handler)` (monta cualquiera de los manejadores en
  `node:http` o Express) y `localDiskStorage({ dir })` (el almacenamiento del receptor en disco local). ⚠️
  `localDiskStorage` sirve a despliegues pequeños: cada inicio de subida recorre todos los estados guardados para
  contar la cuota, así que su coste crece con las capturas que guardas (~0,5 s con 1 000 y ~3,8 s
  con 5 000). Borra (`receiver.remove`) lo ya procesado y, a escala, usa un `UploadStorage` propio.
- **Los tipos que implementas tú** (los contratos que un tercero cumple, exportados como tipos):
  - `UploadStorage`, el almacenamiento del receptor (S3, GCS, tu base de datos), con sus tipos de estado y resultado:
    `UploadState`, `UploadTombstone`, `UploadLease`, `UploadInit`, `UploadCreateResult` y `UploadAppendResult`. `create`
    tiene que ser atómico con la cuota, `append` condicional al desplazamiento, `lease` un candado con plazo entre
    procesos, y `remove(id, null)` tiene que poder borrar aunque el estado no se pueda leer (es la puerta del RGPD).
    Una espera de su propio candado que se agota se rechaza con `UploadBusyError(captureId, 'timeout')`, y lo que no
    puede contestar con seguridad, con `UploadStorageError`.
  - `NonceStore`, el almacén de nonces del webhook y del `tokenUrl`: `seen(nonce, now)` **tiene que ser atómico**
    (comprobar y apuntar en un solo paso; en Redis, `SET NX PX`; en SQL, una clave primaria e
    `INSERT … ON CONFLICT DO NOTHING`), y cada manejador necesita el suyo, separado también en su almacenamiento.
  - `TokenSource` (`get()` e `invalidate(refusedToken?)`), si no usas `createTokenSource`, y `TokenCache`, la caché
    compartida que acepta `createTokenSource`.
  - `HandlerErrorHook` y `HandlerErrorContext`, la forma de `onError`.
- **Los demás tipos exportados** son las opciones y los resultados de cada función, con el nombre de la función:
  `CreateTokenSourceOptions`, `CreateEngineProxyOptions`, `EngineRoute`, `ProxyCors`,
  `CorsOptions`, `EngineRouteName`, `EngineRouteSpec`, `CreateUploadReceiverOptions`, `UploadReceiver`,
  `UploadStateCode`, `CreateProcessorClientOptions`, `ProcessorClient`, `ProcessorSubmit`, `ProcessorCallOptions`,
  `ProcessorJob`, `ProcessorJobStatus`, `ProcessorWebhookDelivery`, `ProcessorWebhookStatus`, `ProcessorPurpose`,
  `SignatureVerdict`, `CreateWebhookHandlerOptions`, `ProcessorWebhookEvent`, `ProcessorInterpretation`,
  `CreateProcessorTokenHandlerOptions`, `ProcessorTokenRequest` y, en `./node`, `LocalDiskStorageOptions`.

## Informes de arranque

El navegador puede enviar un informe de cómo fue el arranque de la captura (`startup.report` del SDK, en la sección
«pantalla de preparación» de la guía de integración). `createStartupReportReceiver` es la pieza que lo recibe, lo
valida y lo guarda.

**Es anónimo por diseño.** El navegador lo envía con `navigator.sendBeacon`, que no puede llevar una cabecera
`Authorization` ni ninguna cabecera propia, y tiene que salir mientras la página se cierra. Así que el receptor no
puede pedir una credencial; lo que acota el daño es: una lista exacta de orígenes, un `authorize` opcional, un tope de
cuerpo, un ritmo global y otro por cliente, y una validación estricta. **No lo montes donde una escritura sin
autenticar no sea aceptable.**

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

Lo que responde (el cuerpo va vacío si sale bien; un error lleva `{ error: { code, message } }`):

| Estado | Cuándo |
|---|---|
| `204` | El informe se validó y se guardó |
| `400` | El cuerpo no es JSON, o no es un informe válido |
| `403` | Falta el `Origin` o no está en `allowedOrigins`, o `authorize` no devolvió `true` |
| `413` | El cuerpo pasa de `maxBodyBytes` (64 KiB por defecto) |
| `429` | Por encima del ritmo global (600 por minuto) o del ritmo por cliente (60 por minuto, solo con `clientKey`); con `Retry-After`. Un rechazo por el ritmo por cliente no gasta la cuota global |
| `405` | Cualquier método que no sea `POST` |
| `507` | `E_STORAGE_FULL`: el informe no cabe en `maxBytes` (100 MiB por defecto); con `Retry-After: 60`. El receptor lanza a la vez un barrido que quita lo más antiguo hasta dejar lo guardado en el 90 % de `maxBytes` (o menos, para que quepa el informe rechazado), y los informes vuelven a entrar al acabar |

**Validación.** Los esquemas 1 y 2 se validan con rigor: conjuntos cerrados de claves y de valores en cada enumeración,
cadenas y listas acotadas, y números de 0 a `Number.MAX_SAFE_INTEGER`. Todo informe lleva `mode`, `'live'` (una
captura en vivo o una línea base) o `'record'` (una grabación), así que se distinguen; uno sin él se rechaza con un 400.
Un informe con un `schema` mayor que 2 y un sobre
sano no se pierde: se guarda con `unvalidated: true`, acotado en profundidad (8 niveles) y en tamaño, así que un SDK
por delante de tu receptor no pierde nada en silencio. Lee esos registros sabiendo que nadie comprobó su contenido.

**Informes de preparación.** Además de los de una captura (`kind: 'capture'`) y una línea base (`'baseline'`), llegan
los de una preparación antes de empezar (`kind: 'prepare'`), cada uno con su propio `startupId`. Todo informe lleva
`level`, `cutBy` y `prepared`, y el receptor exige que cuadren con `kind` (si no, un 400): una preparación lleva
`prepared: null` y, en vivo, un `level` (`'memory'` o `'cache'`; en grabación, `null`); una captura o una línea base
llevan `level: null` y `cutBy: null`, y en el esquema 1 una línea base también `prepared: null`. `cutBy: 'capture'` dice que a la
preparación la cortó una captura o una línea base de este cliente: la que esperaba lo preparado, o una que empezó mientras una preparación que no pide ningún modelo aún esperaba su diagnóstico. Para juntar una captura con la
preparación que usó, su `prepared.prepareId` es el `startupId` de esa preparación: `read()` devuelve los dos. El bloque `prepared`
de una captura lleva `prepareId`, `level` (siempre `'memory'`: solo se puede prestar una preparación cargada en la
página) y, para `face` y `speech`, qué hizo la captura con cada parte: `'adopted'`, `'stale'`, `'unused'` o
`'not-prepared'`. El `startupId` de una preparación no es un id del Engine: solo sirve para juntar informes. La captura
de una página que no preparó antes lleva `prepared: null`, y una preparación que nadie adoptó simplemente no tiene
ninguna captura que la señale.

**El esquema 2.** `@neurologyca/capture` envía `schema: 2` cuando el informe lleva algo que el 1 no admite, sobre
todo con su opción `keepPrepared`: el bloque `prepared` en una línea base; `prepared.origin` (`{ face, speech }`, cada
uno `'prepare'`, `'previous-session'` o `null`), cuando lo prestado venía de una captura o una línea base anterior;
`prepared.prepareId: null`, cuando ninguna parte viene de una preparación; `prepared.faceReloaded` (booleano), cuando
kodec tuvo que volver a cargar la cara; y `kept` (booleano, sólo con `kind: 'prepare'`), en una preparación servida
de lo que el cliente conservaba. Cada uno se valida cuando está y se acepta cuando falta; un informe de esquema 2 que
rompe esas reglas recibe un 400. Con `prepareId: null` no hay preparación que juntar: `prepared.origin` dice de dónde
vino cada parte.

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

**Qué se guarda y qué no.** El registro es el cuerpo validado y `receivedAt`, nada más. No se guarda ninguna cabecera
(ni `User-Agent`, ni `Referer`, ni cookie: el informe trae su propio campo `userAgent`, `null` si la página pone
`startup.includeUserAgent: false`), ni la IP, y la `clientKey`
solo sirve para el ritmo y nunca se guarda. El cuerpo viaja como lo envió la página: lo que pongas en `context` está en
el informe, así que no metas ahí datos personales que no quieras en él.

**`localDiskStartupReports({ dir, maxFileBytes })`** (de `@neurologyca/capture-server/node`) guarda un fichero JSONL por
día UTC (`startup-YYYY-MM-DD.jsonl`) y pasa a otro al superar `maxFileBytes` (10 MiB por defecto).
- **Un proceso por directorio.** Las escrituras y los barridos comparten una cola dentro del proceso; no hay bloqueo
  entre procesos. Dos servidores escribiendo en el mismo directorio pueden entremezclar y corromper líneas.
- La retención es por día UTC entero, y `sweep()` devuelve cuántos **ficheros** quitó. El fichero de hoy en el que se
  está escribiendo nunca se barre por tamaño (uno de un día UTC anterior sí, como cualquier otro), y una última línea cortada (una caída al escribir) se salta al leer.
- Es para una escala pequeña: cada escritura lista el directorio y `read` lee los ficheros enteros.
- **Sin disco persistente** (la mayoría de las plataformas sin servidor) escribe tu propio adaptador contra
  `StartupReportStorage`: `append(record)`, `read({ since, until })`, `sweep(now, { retentionMs, maxBytes })` y
  `bytes()`, los bytes que guarda ahora. El receptor cuenta cada registro que añade como su línea JSON en UTF-8 más un
  byte, y lee `bytes()` al llegar el primer informe y tras cada barrido.
- **`maxBytes` se cumple al escribir.** El receptor lleva la cuenta de lo guardado y responde 507 al informe que no
  cabe. Como el fichero de hoy nunca se barre por tamaño, deja `maxFileBytes` muy por debajo de `maxBytes` (con los
  valores por defecto, 10 MiB frente a 100 MiB): si ese fichero solo ocupara casi todo `maxBytes`, los informes se
  rechazarían hasta el día UTC siguiente, cuando el primer informe rechazado lanza un barrido que puede quitarlo.

⚠️ **Una inundación puede expulsar informes reales.** Al llenarse `maxBytes`, el barrido quita primero los ficheros
más antiguos, contengan lo que contengan, y mientras corre los informes nuevos reciben 507: quien envíe informes válidos al ritmo permitido durante bastante tiempo puede
hacer que los reales envejezcan antes que su retención. La lista de orígenes, `authorize` y `clientKey` son lo que lo
encarece; vigila el volumen si te importa.

## Manejo de errores

Las funciones de **administración** —`createEngineAdmin` y sus métodos, y las funciones sueltas que envuelven
(`createUser`, `enrol`, `getResults`, `analyze`, `buildTenantKit`…)— devuelven una promesa que se rechaza con una
`EngineAdminError` (`code`, `status?`, `retryAfterMs?`, `cause?`), y `createTokenSource().get()` también cuando el
Engine rechaza el acuñado. `cause` lleva la
respuesta cruda del Engine para inspección — **nunca** la `apiKey` ni el token: revisa que ninguna ruta de tu backend
serialice estos objetos a un log o a un rastreador de errores sin filtrarlos antes.

Las piezas HTTP y el cliente del procesador tienen sus propios errores, y ninguna es una `EngineAdminError`:

- **Los manejadores HTTP** (`createEngineProxy`, `createUploadReceiver().handler` y
  `.mediaHandler`, `createWebhookHandler`, `createProcessorTokenHandler`) **nunca rechazan**: todo fallo es una
  respuesta con la forma `{ error: { code, message } }`, y un 5xx sin el mensaje de la excepción. Para verla, pasa
  `onError`.
- **Los métodos del receptor** (`notify`, `markNotified`, `remove`, `sweep`) se rechazan con `UploadBusyError`
  (`E_BUSY`: `reason` `'lease'`, `'reentrant'` o `'timeout'`), `UploadStateError` (`E_NOT_FOUND`, `E_UPLOAD_GONE`,
  `E_NOT_COMMITTED`; de `notify` y `markNotified`), `UploadStorageError` (`E_STORAGE`), un `TypeError` si el
  `captureId` no es un uuid en minúsculas, y `notify` con el error de tu propio `onComplete`, tal cual. `remove` puede
  rechazarse con el error de leer el estado **después de haber borrado la captura** (ver su JSDoc). `sweep` junta
  varios en un `AggregateError`. `signedUrl` lanza `TypeError` con opciones que no valen y un `Error` si la subida no
  está confirmada o se borró; `manifest` devuelve `null` en ese caso.
- **El cliente del procesador** se rechaza con `ProcessorError` (el `code` del procesador, `status`, `retryAfterMs`,
  `problems`) o, al agotar su plazo o abortar tu `signal`, con el error del propio aborto (una `DOMException` de nombre
  `TimeoutError`, o tu `reason`): no hay estado HTTP que darle. Un fallo de red se propaga tal cual.
- **Los constructores** (`createTokenSource`, `createEngineProxy`, `createUploadReceiver`, `createProcessorClient`,
  `createWebhookHandler`, `createProcessorTokenHandler`, `localDiskStorage`) **lanzan
  `TypeError`** al construirse con opciones que no valen: falla el arranque, nunca una petición.

Los veintiún códigos de `EngineAdminError`, para que puedas ramificar sin leer mensajes:

| `code` | Cuándo | Qué hacer |
|---|---|---|
| `E_ROLE_UNKNOWN` | El nombre de rol no existe en el Engine. El mensaje nombra los válidos y `cause.allowedRoles` los lleva como lista (los lee de `GET /users?role=`; `null` si el Engine no los dio) | Usa uno de la lista. Qué significa cada uno no está documentado: acuérdalo con Neurologyca |
| `E_NARRATIVE_INVALID` | `voice` o `depth` fuera de lo que acepta el análisis del Engine | Usa `validateNarrative()` **antes** de escribir: el Engine los acepta sin validar y el rechazo llega en `/analyze`, después de la captura |
| `E_PROTOCOL_DRAFT` | Lo lanza **sólo `buildTenantKit()`**, que lee el catálogo y ve el `status` real: el protocolo existe pero no está `published` | No generes un kit sobre él. `enrol()` ya no distingue este caso — el Engine separa «borrador» de «no existe» sólo en la prosa inglesa de su 404, y acertar por texto es un fallo mudo esperando a que lo renombren, así que allí ambos salen como `E_PROTOCOL_UNKNOWN` |
| `E_PROTOCOL_UNKNOWN` | El protocolo no existe | Se distingue del anterior **a propósito**: el Engine devuelve el mismo 404 con el mismo texto para los dos |
| `E_PROTOCOL_DEPRECATED` | El Engine rechazó la inscripción con un **409** cuyo `reason` es `PROTOCOL_DEPRECATED`. **Terminal**: un protocolo retirado no vuelve a ser inscribible | Inscribe en el protocolo `published` que lo sustituye. `cause.publishedProtocolPid` lo nombra, o llega `null` si el linaje no tiene ninguno publicado. Un protocolo `archived`, en cambio, **se acepta** — 201 con `protocolNotice` |
| `E_CATALOGUE_NO_PID` | Una fila del catálogo llegó sin el `pid` por el que hay que cruzarla. No es un fallo HTTP —la respuesta fue 200— sino una respuesta que no se puede cruzar | Comunícalo a Neurologyca: el catálogo respondió en una forma que no se puede cruzar. Cruzar por una clave ausente compara `undefined` con `undefined`, **y en JavaScript `undefined === undefined` es verdadero**: `.find()` devolvería la primera fila y `.filter()` todas, un árbol bien formado y falso. Por eso una clave ausente nunca se salta ni se acepta: se convierte en este error, nombrando el endpoint y el campo |
| `E_USER_EXISTS` | Ya hay un `app_user` con ese `externalId` | Reutilízalo, o usa otro identificador |
| `E_USER_UNKNOWN` | No hay usuario con ese `externalId` | Créalo antes |
| `E_USER_BLOCKED` | **En cualquier ruta**: el Engine respondió 403 con `reason: "USER_BLOCKED"` — el usuario se bloqueó con `POST /users/{x}/block`. Lo traduce `createHttp`, así que ningún método se lo salta | No reintentes: hasta que se desbloquee (con una credencial `admin`, o con la que creó al usuario), toda actividad suya se rechaza. Díselo a la persona, no lo trates como fallo del Engine |
| `E_CREDENTIAL_FORBIDDEN` | `enrol()` o `deleteUser()`: 403 **sin** `reason`. El usuario lo creó otra credencial, y una `read_all` sólo alcanza a los que creó ella. (Un usuario de otro tenant no llega aquí: el Engine sólo busca en el tuyo y responde 404, `E_USER_UNKNOWN`) | Llama con la credencial que creó al usuario, o con una `admin` del mismo tenant. El mensaje incluye la pista del Engine cuando la da |
| `E_PROTOCOL_BASELINE` | `enrol()` en el protocolo de línea base: lo crea la propia captura de línea base y no se puede asignar (400) | No lo inscribas: inscribe en el protocolo de la sesión que quieres |
| `E_CONTEXT_NOT_ASSIGNED` | `enrol()`, sólo en tenants superadmin: 409 `CONTEXT_NOT_ASSIGNED`, ningún contexto del tenant incluye ese protocolo (un tenant normal ve `E_PROTOCOL_UNKNOWN`) | Asigna el contexto al tenant en el Engine, o elige otro protocolo |
| `E_USER_AMBIGUOUS` | `enrol()`, sólo en tenants superadmin: 409 `AMBIGUOUS_EXTERNAL_ID`, ese `externalId` existe en más de un tenant | `cause.candidates` lista `{ tenantPid, tenantName }`: elige el tenant explícitamente |
| `E_PROTOCOL_STATE_CHANGED` | `enrol()`: 409 sin `reason` — el protocolo cambió de estado entre la comprobación del Engine y su inserción | Vuelve a leer el catálogo (`listProtocolLibrary()`) y reintenta |
| `E_RATE_LIMITED` | El Engine limitó la tasa | Reintenta tras `retryAfterMs`, que viene en el error |
| `E_ENGINE_HTTP` | Cualquier otro fallo HTTP del Engine | Mira `status` y `cause` |
| `E_MINT_TIMEOUT` | `POST /token` no contestó dentro del tope de la acuñación (`TOKEN_MINT_TIMEOUT_MS`, 20 s). Una caché compartida colgada nunca lo causa: tiene su propio tope y se salta | Reintenta: la acuñación colgada se descarta y la siguiente llamada acuña de nuevo |
| `E_KIT_NO_CONTEXT` | `buildTenantKit()`: el protocolo se interpreta (el catálogo no dice `interpreted: false`) pero su grupo no lleva un id de contexto en el catálogo — un kit sin `taxonomy.contextId` es un kit que el SDK del navegador rechaza al construir `createProtocolClient` o `createRecordingClient` | Corrígelo en el grupo del protocolo, en el Engine. No hay nada que hacer desde este paquete |
| `E_KIT_TAXONOMY_UNREADABLE` | `buildTenantKit()`: `GET /catalog/contexts` falló, o vino en una forma que este generador no reconoce | Reintenta. Si persiste, es un fallo del catálogo de contextos del Engine — un kit generado sobre un catálogo ilegible no puede nombrar sus huecos honestamente, así que se niega a generarlo |
| `E_AUDIENCE_INVALID` | `analyze()` / `analyzeForAudiences()` recibió una `audience` en blanco (`''` o sólo espacios) | El Engine trata un valor en blanco como **ausente** y usa el de la persona en silencio — pasa un valor real, u omite la opción entera |
| `E_AUDIENCE_KEPT_PREVIOUS` | `analyzeForAudiences` pidió una lectura fresca para una audiencia y el Engine, con 200, conservó una analizada antes — una lectura ANTERIOR de esta MISMA audiencia (el almacenamiento del Engine ya filtra por audiencia, así que no puede ser de otra). Ver la sección siguiente | La lectura no se añadió al resultado. Decide si reintentar toda la llamada o degradar sin esa audiencia; `cause` lleva `{ audience, raw, readingsSoFar }` |

## `audience`, `fromCache` y `correlationId`

Tres piezas de `analyze()` / `analyzeForAudiences()`.

### `audience` ya no toca a la persona

`AnalyzeOptions.audience` viaja como `audience` en el cuerpo de `/analyze`, **por petición** — el Engine cae al
`audience` del `app_user` sólo si lo omites. Elegir audiencia no necesita `PATCH /users/{externalId}`, así que dos
lecturas de una misma sesión para dos audiencias distintas no se pisan entre sí:
**`analyzeForAudiences()` no manda ningún `PATCH`** — cada lectura lleva su propia `audience` en su propia petición, y
**ya no fuerza el recálculo**: no manda `re_analyze` (ver más abajo), porque el Engine cachea por
`(session, audience)`, así que pedir la misma audiencia dos veces es una lectura barata, no una factura nueva.

⚠️ Un `audience` en blanco (`''`, o sólo espacios) se rechaza **antes** de llamar al Engine, con
`E_AUDIENCE_INVALID`: el Engine trata un valor en blanco como AUSENTE y usa el de la persona en
silencio, así que dejarlo pasar sería prometer una audiencia que nunca se aplicó.

`AnalyzeResult.audienceRequested` (lo que TÚ pediste, o `null` si no pediste nada) y
`AnalyzeResult.audienceEvidence` (`{ profileName, audienceApplied }` — lo que el Engine dice, sin que
este paquete lo juzgue) viajan siempre.

⚠️ **`audience_applied` es el nombre de DOS campos distintos, en dos sitios distintos de la misma respuesta.**
`metadata.audience_applied` es del servicio de interpretación y se queda siempre `null`. El que sirve va en la
**RAÍZ** de la respuesta, al lado de `from_cache` (por ejemplo, `audience_applied: "coach"`).
`audienceEvidence.audienceApplied` lee la raíz primero y `metadata` como respaldo. **Aun así no es una verificación
por igualdad**: el Engine dice que su campo de la raíz es "la audiencia efectiva" — cuando mandas un override es un
eco de lo pedido, no una prueba de que se aplicó — así que no se compara con `audienceRequested`, ni un `throw` ni un
silencio, un aviso. Cuando falta evidencia o discrepa, `onWarning` lo dice — **una vez por instancia de `http`, no una
vez por lectura**: un lote de audiencias sobre el mismo cliente sólo ve el aviso en la primera lectura que carezca de
evidencia, no en cada una.

### `fromCache` manda; `reAnalyzed` se deriva de él

`AnalyzeResult.fromCache` es **`boolean | null`**, leído directamente de `from_cache` en la raíz de
la respuesta (también es `true` cuando la respuesta trae `re_analyze_kept_previous: true`). `null` significa
que el Engine **no lo dijo** — no es lo mismo que `false` —, y pasa en dos casos: una versión del Engine
que no lo informa, o
`/analyze/lite` y `/analyze/stream` (ninguno de los dos lo informa).

`AnalyzeResult.reAnalyzed` no es un eco de `opts.reAnalyze`: pedir `reAnalyze: true` no significa que el Engine
se quedara con el análisis nuevo (puede servir el guardado, `keptPrevious: true`). Cuando el Engine manda
`from_cache`, `reAnalyzed` es sencillamente `fromCache === false` — la palabra del Engine, no una
inferencia sobre lo que se pidió. Sólo cuando `fromCache` es `null` cae a
(`opts.reAnalyze === true && !keptPrevious`), que sólo puede repetir lo
que se PIDIÓ, no lo que de verdad pasó.

Cada `AudienceReading` lleva **`AudienceReading.fromCache`** — mismo tipo, misma autoridad (en versiones anteriores
se llamaba `AudienceReading.reAnalyzed`; `analyzeForAudiences()` no pide `re_analyze`).

Hay dos caminos en los que el Engine descarta el análisis que acaba de generar y devuelve, con
**HTTP 200**, el que ya tenía guardado — incluso pidiendo `re_analyze: true`:

1. La generación del análisis falla y hay un análisis previo: se devuelve el previo en vez de
   propagar el error.
2. El análisis nuevo sale de **peor calidad** que el guardado (`complete` > `degraded` > `failed` >
   ausente/ilegible): se queda el viejo.

En los dos casos la respuesta lleva `re_analyze_kept_previous: true` en la raíz del JSON, expuesto
como `AnalyzeResult.keptPrevious`.

`analyzeForAudiences` es donde esto duele más: si conservó el anterior, la prosa que ibas a guardar
bajo la audiencia recién pedida puede ser una lectura **ANTERIOR de esa MISMA audiencia** — el
almacenamiento del Engine ya filtra por audiencia, así que no puede pertenecer a otra. Por eso lanza
`E_AUDIENCE_KEPT_PREVIOUS` en vez de devolverla como si fuera la lectura fresca que se acababa de pedir: una lectura
conservada no es la que se pidió.

### `correlationId`: para el análisis, nunca para la captura

`AnalyzeOptions.correlationId` viaja como `X-Correlation-Id` en esa llamada — el 4º argumento de
`Http.request` (ver el JSDoc de `Http` si compones tu propio `createHttp`).
Típicamente es el `correlationId` que ya trae el `SessionReport` de esa misma captura
(`onReport`, mitad navegador): así una llamada de `admin.analyze()` hecha después de que la
persona ya cerró la pestaña queda en la MISMA traza que su captura.

⚠️ **Tres límites, y los tres cuestan si se ignoran:**

1. **Es del análisis, no de la captura.** El Engine sólo lee la cabecera en `/analyze`,
   `/analyze/lite` y `/analyze/stream`. `/process-kpn-emo` usa su propio id
   de transacción y la ignora, así que ningún paquete de frames la lleva.
2. Si lo omites, **no se manda ninguna cabecera** y el Engine acuña la suya — deliberado: un id
   minteado aquí, en tu backend, no uniría ningún salto por encima de este paquete, que es lo único
   para lo que sirve el campo.
3. **Un id inválido no se rechaza — se sustituye en silencio** por un GUID nuevo, y la respuesta sigue en 200. Sólo se
   detecta un salto más arriba, comparando la cabecera `X-Correlation-Id` que vuelve con la que mandaste — la que
   `createEngineProxy` devuelve y expone al navegador.

## Lo que esta separación protege hoy, y lo que no

Este paquete existe para que la `apiKey` no llegue nunca al navegador, y para eso vale. Pero hay una
limitación que conviene decir en voz alta:

**Hoy, un token minteado con la `apiKey` autoriza también administración** — `POST /users`, `PATCH /users`, `DELETE /users`, `POST /user-protocols`, capturas y
`/analyze`, todo con el mismo Bearer. Con el proxy de `createEngineProxy` ese token se queda en tu backend: el
navegador no recibe ninguno. **Sin ese proxy** (el camino anterior, tu propio endpoint), el
token que tu backend entrega al navegador para capturar **puede también administrar tu tenant**, y lo que sigue en
esta sección es para ese camino.

Mientras eso siga así, **esta separación es una cortesía de nuestro SDK, no una frontera**: protege
del error, no del atacante — quien quiera saltársela no usará este paquete.

### Dos credenciales: `admin` aquí, `read_all` para el navegador

Lo que sí hay ya es un scope por credencial, `admin` o `read_all`, y el token hereda el
de la credencial que lo acuñó. Lo recomendado:

- una credencial **`admin`** para este paquete (alta, inscripción, borrado, resultados);
- otra **`read_all`**, sólo para acuñar los tokens que entregas al navegador.

Recorta lo administrativo (borrar, bloquear, inscribir) sobre los usuarios que creó OTRA credencial
—por eso la `read_all` del navegador no debe dar de alta a nadie: sobre los suyos lo puede todo—, pero
**no** es un token de captura: un
token `read_all` sigue pudiendo capturar y analizar sobre cualquier `userProtocolId` del tenant,
leer `GET /users` y usar `PATCH /users`, `POST /users` y la administración de credenciales. **No existe un
token de «sólo captura».** La lista completa, en la guía de integración, §8.

El diseño ya está preparado para el día que exista un token de «sólo captura»: **todo lo de este paquete pasa por
`createHttp`**, así que el día que el Engine emita un token de administración distinto del de captura, cambia un
fichero y ni tu código ni el nuestro se enteran.

Mientras tanto, dos cosas que sí puedes hacer y recomendamos:

1. **Que el token de captura tenga la vida más corta que te permita tu flujo**, y minteralo por
   sesión en vez de reutilizarlo.
2. **Que tu proxy al Engine sólo deje pasar las rutas de captura.** La lista completa —trece
   rutas, sacadas del transporte y no de memoria, marcando cuáles son de lectura— vive en un solo
   sitio: la guía de integración, §3.3, «Lo que pasa por el proxy, y por qué».
   No se repite aquí para que no diverja. **No abras `POST /users` ni `POST /user-protocols`**: de eso
   se encarga este paquete desde tu backend.

   **Y dentro de `/analyze`, filtra `re_analyze` y `reAnalyze` del cuerpo antes de reenviarlo — de todas formas.** Esa
   ruta sí tiene que pasar para que el navegador pueda leer su propia interpretación, pero `re_analyze: true` es lo
   que hace que el Engine vuelva a generar el análisis en vez de servir lo ya guardado — y con el token de captura en
   la mano, cualquier visitante puede mandarlo en el cuerpo de su petición y forzar un re-análisis en bucle, cada uno
   una generación nueva. El SDK de navegador nunca manda ese campo, y **`analyzeForAudiences()` tampoco lo
   manda ya nunca** (arriba) — sólo lo manda este paquete si TÚ pasas `reAnalyze: true` a `analyze()` directamente — y
   entonces manda **las dos claves**, `reAnalyze` y `re_analyze` (las versiones desplegadas del Engine no leen todas
   la misma: unas leen `reAnalyze` e ignoran la vieja, otras aún leen `re_analyze`). Eso no vuelve innecesario el
   filtro: es tu backend el que decide cuándo pagar un reanálisis, nunca un visitante con el token de captura. Tu
   proxy debe eliminar **`re_analyze` y `reAnalyze`** de cualquier cuerpo que reenvíe a `/analyze`, nunca confiar en
   el valor que traiga la petición. Mejor aún, reenvía solo `userProtocolId` y `protocolMechanicId`, como hace
   `createEngineProxy`: `audience` y `step` en el cuerpo también hacen que el Engine genere un análisis nuevo,
   facturado. El campo de la respuesta, `re_analyze_kept_previous`, no cambió.
