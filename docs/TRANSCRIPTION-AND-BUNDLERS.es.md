Español · [English](TRANSCRIPTION-AND-BUNDLERS.md)

# Transcripción y bundlers: cuándo la minificación la rompe en silencio

**En resumen.** Este paquete depende de `@neurologyca/kodec` 5, que se minifica sin problema: con
kodec 4.0.2 o posterior, ningún minificador rompe la transcripción y no tienes que configurar nada
(§6). Lo que sigue en la §3 y la §4 te aplica sólo si tu build acaba resolviendo un kodec de la 2.1.0
a la 4.0.1 (por ejemplo, porque lo fuerzas con `overrides`). Con **webpack**, además, hace falta kodec
4.2.2 o posterior aunque no minifiques (ver «webpack» en la §3).

Las §2, §7, §8 y §9 valen para cualquier versión: cómo leer el informe de sesión cuando falta texto, y
las otras pérdidas de habla que dejan una transcripción de aspecto completo. La §10 cuenta los plazos del arranque de la voz, y la §11, la voz preparada antes de Start.

**A quién le afecta el defecto de minificación:** a quien use `@neurologyca/capture` desde npm con un
kodec de la 2.1.0 a la 4.0.1, **encienda la transcripción** (`transcribe` en `createProtocolClient`) y
**construya para producción**.

**A quién NO le afecta:** al bundle de CDN (`dist/capture.global.js`, que expone la API como
`window.NeuroCapture` y no registra ninguna etiqueta), que lleva dentro su propio kodec 5 (ya corregido), así que
minificarlo no le afecta, y a los builds de desarrollo, que no minifican.

---

## 1. Qué te va a pasar

Enciendes la transcripción. La cámara arranca, el micrófono arranca, la captura termina bien, los
HCIs llegan, la interpretación llega. **Y no hay ni una sola palabra de texto.**

Concretamente:

- **Ni un solo evento `onTranscript`** durante toda la sesión.
- **`speech: null`** en el informe de sesión.
- **Ningún error en la consola.** Ninguna excepción, ningún `onError`, ningún fallo de red.
- En desarrollo (`vite dev`, `webpack serve`) **funciona perfectamente**. Sólo se rompe en el
  artefacto de producción.

Es el peor modo de fallo posible: se lee como «aquí no habló nadie».

---

## 2. Cómo confirmas que es esto

Hay dos señales, y conviene mirar las dos. Ambas viajan en `SessionReport`, que llega por
`onReport`, **una sola vez por sesión**.

### 2.1 · El VAD dice que hubo voz y el modelo dice que no emitió nada

Ésta es la firma exacta del defecto:

```ts runnable
import { createProtocolClient, type SessionReport } from '@neurologyca/capture'

function diagnose(report: SessionReport): void {
  const t = report.transcription
  if (!t) { console.log('No transcriber in this session'); return }

  const heardSpeech = (t.vad?.utterances ?? 0) > 0

  if (heardSpeech && t.emitted === 0) {
    // The VAD detected speech and NOT ONE utterance came out of the model.
    console.warn('Transcription broken', {
      vad: t.vad,                       // e.g. { utterances: 6, voicedFrames: 1096 }
      emitted: t.emitted,               // 0
      codecErrors: report.codecErrors,  // e.g. { 'transcribe-failed': 6 }
    })
  }
}

const client = createProtocolClient({
  baseUrl: '/engine',
  // no getToken: behind capture-server's proxy the browser carries no token
  taxonomy: { contextId: 'your_context_id' },      // required: without it the constructor throws
  transcribe: { language: 'es-ES' },
  onReport: diagnose,
})
```

**Lo que tienes que leer, en este orden:**

| Campo | Qué significa aquí |
|---|---|
| `transcription.vad.utterances` | **> 0** → hubo voz de verdad. El micrófono funcionaba. |
| `transcription.emitted` | **`0`** → ninguna utterance salió del reconocedor. |
| `transcription.discarded*` | **todos `0`** → ningún filtro descartó nada. No hay nada que descartar. |
| `transcription.confidenceMeasured` | **`0`** → la inferencia ni siquiera llegó a medir confianza. |
| `codecErrors` | **`{ 'transcribe-failed': N }`** → la prueba directa. |

⚠️ **`vad.utterances > 0` junto con todo lo demás a cero es la firma.** Si `vad.utterances` también
es `0`, tu problema es otro: el micrófono no estaba capturando sonido (silenciado en el sistema,
dispositivo de entrada muerto, o de verdad no habló nadie). Este documento no te sirve para eso.

⚠️ **Si `report.transcription` es `null`** (el `diagnose()` de arriba dice «No transcriber in this session») y ves
el aviso `stt` —su mensaje habla de un `resume()` colgado en iOS— junto a un `codec.error` con `audio-start-failed`,
la CSP de tu página bloqueó el AudioWorklet de kodec: añade `blob:` a `script-src`. `workerBlockedByCsp` no lo cubre.

⚠️ **El aviso `stt.silent` del SDK salta con esa misma condición** (`vad.utterances > 0` y `emitted: 0`). Con kodec 4.0.2
o posterior, la causa común ya no es la minificación: son los descartes por baja confianza
(`discardedLowConfidence`, §9), los bucles de repetición (`discardedRepetitionLoop`) o la puerta de Silero
(`discardedBySilero`). Si alguno de los `discarded*` no es `0`, es eso. Si todos son `0`, mira `lostOnClose`
(enunciados en cola o a medio transcribir al parar; puede contar uno cortado por un `abort()` o un `stop()` a mitad de un paso) e `inferenceErrors`. Sólo con un kodec de la 2.1.0 a la 4.0.1, y un `codec.error` que
diga `makeMeter is not defined`, es el defecto de minificación de este documento (§2.2).

⚠️ **`emitted: 0` no es `null`.** Un `null` diría «nunca hubo transcriptor». Un `0` afirmado dice
«el transcriptor existió, se midió, y emitió cero». Es la diferencia entre «no arrancó» y «arrancó
y se rompió», y aquí es lo segundo.

Con kodec 4.0.2 o posterior, **`report.transcription.inferenceErrors`** cuenta las inferencias que
revientan, por la causa que sea. **Léelo junto a `vad.utterances`**: es el par que distingue un
transcriptor roto de una sala en silencio.

### 2.2 · El aviso `codec.error`, que trae la causa escrita

El SDK reenvía los errores de kodec como avisos, deduplicados por código. Escúchalos:

```ts
const client = createProtocolClient({
  // …
  onWarning: (w) => console.warn(w.code, w.message),
})
```

Si es este defecto, verás:

```
codec.error  kodec raised "transcribe-failed": makeMeter is not defined. Repeats of this same code are not re-reported.
```

**`makeMeter is not defined` es la confirmación definitiva.** Si el mensaje dice otra cosa
(`SileroGate is not defined` es la otra variante posible, ver §5), sigue siendo el mismo defecto.
Si dice cualquier otra cosa, no lo es.

---

## 3. Cómo lo arreglas (kodec de la 2.1.0 a la 4.0.1)

**La regla, en una frase: minifica todo lo que quieras, pero NO renombres identificadores.**

El espacio en blanco y la sintaxis se pueden seguir minificando —de ahí viene la mayor parte del
ahorro—, y el *tree shaking* no se toca. Lo único que hay que apagar es el renombrado de nombres
(*mangling*). Cuesta algo de tamaño de bundle sin comprimir, y nada más.

> Todas las recetas de abajo están **verificadas ejecutándolas** contra una reproducción del patrón
> de kodec. El apéndice dice con qué versión exacta y cómo.

### Vite

Depende de qué minificador use tu versión de Vite.

**Vite 5, 6 y 7** — el minificador por defecto es esbuild:

```js
// vite.config.js
export default {
  // Keeps minifyWhitespace and minifySyntax; only turns renaming off.
  esbuild: { minifyIdentifiers: false },
}
```

**Vite 8** — el minificador por defecto es oxc (rolldown):

```js
// vite.config.js
export default {
  build: {
    rolldownOptions: {
      output: { minify: { compress: true, mangle: false } },
    },
  },
}
```

**Cualquier versión de Vite, si prefieres una sola receta** — pasa a terser (`npm i -D terser`):

```js
// vite.config.js
export default {
  build: {
    minify: 'terser',
    terserOptions: { mangle: false },
  },
}
```

### webpack

⚠️ **Con webpack hace falta kodec 4.2.2 o posterior, minifiques o no** (este paquete depende de kodec 5). En las anteriores, webpack
sustituye el `import()` con el que kodec carga MediaPipe por un módulo vacío: la compilación pasa con «Critical
dependency: the request of a dependency is an expression» y `init()` falla al ejecutarse con «Cannot find module
'https://…'», antes de abrir la cámara. No tiene que ver con la minificación de esta sección.

webpack 5 minifica con `terser-webpack-plugin`. Sustituye el minimizador por defecto por uno
configurado:

```js
// webpack.config.js
const TerserPlugin = require('terser-webpack-plugin')

module.exports = {
  mode: 'production',
  optimization: {
    minimizer: [
      new TerserPlugin({ terserOptions: { mangle: false } }),
    ],
  },
}
```

⚠️ **En webpack el fallo es todavía peor que en los demás**, y conviene saberlo porque cambia lo
que verás en consola: terser no sólo renombra la función, además la **inlinea** dentro de la
plantilla como función **anónima**. El worker recibe entonces `function(e){…}` como sentencia, que
no es JavaScript válido — un `SyntaxError`, no un `ReferenceError`.

### esbuild (directo)

Sustituye `--minify` por las dos banderas granulares:

```bash
# BEFORE (broken)
esbuild app.js --bundle --minify --outfile=out.js

# AFTER
esbuild app.js --bundle --minify-whitespace --minify-syntax --outfile=out.js
```

Y por la API de JavaScript:

```js
await esbuild.build({
  entryPoints: ['app.js'],
  bundle: true,
  minifyWhitespace: true,
  minifySyntax: true,
  minifyIdentifiers: false,
})
```

🚨 **Trampa verificada: `minify: true` junto con `minifyIdentifiers: false` NO funciona.** En la API
de esbuild, `minify: true` activa las tres y `minifyIdentifiers: false` **no la desactiva** — se
ignora, y el bundle sale con los identificadores renombrados igual. Hay que **quitar `minify`** y
usar sólo las granulares. Comprobado ejecutándolo (apéndice A.4).

### tsup / rollup

`tsup` pasa estas opciones a esbuild, así que es la misma receta granular:

```ts
minifyWhitespace: true,
minifySyntax: true,
minifyIdentifiers: false,
```

Con rollup + `@rollup/plugin-terser`, la opción es la misma que en webpack: `{ mangle: false }`.

---

## 4. ⚠️ `keepNames` NO sirve. Es lo primero que vas a probar

Quien entiende el problema piensa inmediatamente «entonces le digo al minificador que preserve los
nombres de las funciones». **En esbuild eso no arregla nada**, y perder una hora aquí es el error
por defecto.

`keepNames` de esbuild **no conserva el identificador del código fuente**: renombra la función igual
y después le devuelve la propiedad `.name` con un `Object.defineProperty`. Salida real de
`esbuild --minify --keep-names` sobre el patrón de kodec:

```js
var t=(e,r)=>a(e,"name",{value:r,configurable:!0});
function o(e){ … }            // ← the function is STILL called `o`
t(o,"makeMeter");             // ← only `o.name` is repaired, and it is a string
…
`${o.toString()}                        // injects: function o(e){…}
 const meter = makeMeter({…});`         // calls: makeMeter  → ReferenceError
```

`Function.prototype.toString()` devuelve el **texto fuente**, no `fn.name`. La reparación de
`.name` es invisible para él. El worker sigue roto exactamente igual.

**Matiz importante, y verificado:** en **terser** (`keep_fnames`) y en **oxc**
(`mangle.keepNames`) el mecanismo es distinto y sí conservan el identificador de una *declaración*
de función. Aun así **no los recomendamos como arreglo**, por dos razones concretas:

1. Sólo protegen declaraciones de función. Kodec inyecta también `new SileroGate({…})` por nombre
   dentro de la misma plantilla — una **clase**, que necesitaría además `keep_classnames`.
2. Cualquier símbolo que kodec inyecte como `const x = () => …` no queda cubierto por ninguna de las
   dos banderas.

`mangle: false` / `minifyIdentifiers: false` cubre los tres casos sin que tengas que auditar el
código de kodec. Cuesta unos KB más y no hay que volver a pensar en ello.

---

## 5. Por qué pasa

En tres frases:

1. Kodec construye su worker de transcripción **inyectando código como texto**: mete
   `${makeMeter.toString()}` dentro de una plantilla de cadena, y la llamada `makeMeter(…)` vive
   **dentro de esa misma cadena**.
2. Un minificador renombra la función (`makeMeter` → `bs`) pero **no toca el contenido de las
   cadenas**, así que el worker acaba definiendo `bs` y llamando a `makeMeter`: `ReferenceError` en
   cada inferencia.
3. Kodec captura ese throw en su propio `catch` —el que evita que una inferencia fallida deje la
   cadena rechazada para siempre— y el throw ocurre **antes de que ningún contador se incremente**,
   de modo que los diagnósticos devuelven ceros en todo: la forma exacta de una habitación en
   silencio.

Hay **dos** símbolos inyectados así dentro de la plantilla del worker, no uno: `makeMeter(…)` y
`new SileroGate({…})`. El segundo sólo estalla cuando el camino de Silero está activo.

`dist/index.js` de este SDK **no empaqueta kodec**: lo deja externo. Por eso lo minifica **tu**
bundler, y por eso la configuración va en tu build.

---

## 6. ✅ Resuelto en kodec 4.0.2 — quién sigue necesitando esto

kodec **4.0.2** asigna la función inyectada a un binding externo, así que el nombre interno puede
minificarse sin consecuencia:

```js
const makeMeter = ${makeMeter.toString()};   // the outer binding is what the template uses
const SileroGate = ${SileroGate.toString()};
```

kodec comprueba además en su publicación que el bundle minificado ejecuta una inferencia.

**Si usas `@neurologyca/kodec` 4.0.2 o superior, la §3 y la §4 no te aplican.** Este paquete lo exige
y minifica con normalidad.

### Quién sí lo necesita todavía

**Las versiones afectadas son de la 2.1.0 a la 4.0.1, ambas incluidas.** Si tu build resuelve una de
ésas, todo lo anterior te aplica tal cual.

⚠️ **Sólo afectaba al camino CON worker.** El camino sin worker llama a la función desde el ámbito
del módulo de verdad, donde el minificador renombra declaración y llamada a la vez. Así que una sesión
con `usesWorker: false` transcribía perfectamente y una con `usesWorker: true` no transcribía nada —
con el mismo código y el mismo bundle. El worker es el de por defecto desde la 2.1.0.

**Eso también sirve para releer diagnósticos antiguos**: si tienes informes de sesión guardados,
`usesWorker` es la columna que separa los que estaban rotos por esto de los que no.

**Dejar la configuración puesta no rompe nada.** El único coste de no renombrar identificadores es
tamaño de bundle. Para comprobar que ya puedes quitarla, el procedimiento es el de la §2: quítala,
construye, captura hablando, y mira `vad.utterances` contra `emitted`.

## 7. Otra pérdida silenciosa, sin bundler de por medio: hablar sin pausas

No tiene que ver con la minificación, pero se ve igual de poco y se confunde con ella: **una
transcripción que parece completa y a la que le falta el final.**

El VAD de kodec corta a la fuerza cada **15 s** de voz sin una pausa reconocida (`maxUtteranceMs`).
Al **tercer** corte forzado seguido concluye que aquello no es habla sino ruido continuo, y
**descarta** ese tramo antes de que llegue al modelo (la guarda «anti-stuck» de kodec). Si la persona
simplemente hablaba sin parar, lo descartado es habla real.

**Desde kodec 4.1.2** (este paquete depende de kodec 5) un corte forzado cuya ventana pasa la puerta de
sonoridad (`minVoicedRatio`, 0,30 por defecto) es voz y no cuenta para la guarda: ni suma, ni aprende
el suelo de ruido, ni se descarta. Con un kodec anterior, una respuesta continua de ~50 s se quedaba en
unos 30 000 ms transcritos, perdía la cola sin ningún evento, y `vad.discardedNoise` era el único rastro.
Para comprobarlo en tu informe: una respuesta de 45-60 s de corrido debería dar `spokenMs` ≈ la
duración de la respuesta y `vad.discardedNoise: 0`.

**El SDK lo hace visible**, sea cual sea la causa:

- el aviso **`stt.speechDiscarded`**, una vez por sesión, en el primer descarte de este tipo;
- **`report.transcription.discardedAntiStuck`** (cuántos tramos) y
  **`report.transcription.discardedAntiStuckMs`** (cuánto audio sumaban). Léelos junto a
  `vad.discardedNoise`, que es el recuento de kodec de la misma guarda.

⚠️ **El coste:** un zumbido periódico continuo (de red, 50-160 Hz) pasa la puerta igual que la voz, y
llega al modelo un enunciado cada 15 s. Gasta inferencia, no pierde voz.

Si `stt.speechDiscarded` salta, es **ruido continuo sin voz**, una sesión con
`vad.minVoicedRatio: 0` (el consejo para quien susurra, ver `transcribe.vad`), o un `vad.frameMs` tan
corto (menos de ~20 ms por frame) que kodec apaga esa puerta por su cuenta con un `console.warn`. Las
dos últimas devuelven el comportamiento anterior a 4.1.2. **No hay nada que reintentar.** El evento de
kodec trae `text: null`, porque el audio nunca llegó al modelo; aun así, el SDK no lee ese campo nunca,
ni lo pone en el aviso ni en el informe.

---

## 8. La cola de cada step que no es el último

Otra pérdida que parecería una transcripción completa. El SDK la evita: sin ello, lo que el VAD tenía abierto al terminar un step que no era el último (hasta 15 s
desde el último corte) se perdería sin ningún evento, y una respuesta larga acreditaría un `spokenMs`
clavado en un múltiplo de 15 000.

**Qué hace el SDK.** Al terminar **cada** step transcrito que no es el último, lanza el `flush()` de
kodec antes de `pause()` y **no lo espera**: kodec saca la cola del VAD de forma síncrona (ya cerrada,
con `closedBy: 'flush'`), y la inferencia termina durante el step siguiente (1-2 s en un portátil con
WebGPU, más en aparatos lentos). El step siguiente no se retrasa. En el último step, el `flush()` se
espera, acotado, y se mide en `flushMs`/`flushTimedOut`.

**Dónde cae esa cola.** En **su** step: `sttByStep` y `stepsTranscription[]` atribuyen cada enunciado
por sus marcas de tiempo, no por cuándo llegó — también cuando el step siguiente no transcribe. Lo que
**no** cambia, a propósito: `onTranscript.stepOrder` es el step cuyo `Final` entregó el trozo, así que
la cola de un step aparece en el `onTranscript` del siguiente. Sus `items[]` traen `startMs`/`endMs` y
`closedBy: 'flush'`.

**Cómo comprobarlo en tu informe:** `stepsTranscription[].spokenMs` de un step de respuesta largo
debería quedar cerca de su `steps[].durationMs` (algo por debajo es normal: el VAD descarta tramos de
menos de 150 ms y los que no tienen sonoridad de voz), con un enunciado `closedBy: 'flush'` al final.

---

## 9. El filtro de confianza y el reintento por mitades (kodec 4.1.3)

Un corte `max-length` de 15 s puede quedar por debajo de `minAvgLogprob` (−1,0 por defecto) no por ser
habla dudosa, sino porque Whisper **se para** en él y escribe una palabra suelta («Gracias.», «The»)
por 15 s de discurso. Sin más, se descartaría habla real, y el texto de la respuesta empezaría a media
frase. Bajar el umbral no lo arregla: según kodec, el habla limpia de su corpus público puntúa hasta
−1,198 y las alucinaciones documentadas caen entre −1,01 y −1,63, así que el umbral está **dentro** de
la franja del habla.

**Lo que hace kodec desde 4.1.3**, siempre activo y sin opción:

- un corte `max-length` por debajo de `minAvgLogprob` se **reintenta partido en dos mitades** antes de
  tirarse. Cada mitad pasa los mismos filtros (bucles y confianza);
- lo rescatado sale como **un** enunciado —mismo `utteranceSeq`— con `retried: true`, y su
  `startMs`/`endMs`/`spokenMs` son los de las mitades rescatadas, no los del corte entero;
- lo que siga fallando se tira **mitad a mitad**, cada una con su `transcript-discarded`, sus tiempos
  y `retried: true`. Una mitad que sale **vacía** se descarta como `low-confidence` con `text: ''`
  (normalmente `avgLogprob: null`): era media ventana de voz, no silencio;
- **no** hay reintento con la inferencia en el hilo principal (congelaría el vídeo otra vez), ni si la
  inferencia original ya costó más de la mitad del umbral de latencia. El coste del reintento sale en
  `transcription-cost` con `retry: true` y **no** cuenta para los vetos.

**Dónde lo ves en este SDK:**

| Campo | Qué dice |
|---|---|
| `onTranscript` → `items[].retried` | `true` en un enunciado rescatado. Viaja al Engine como cualquier otro |
| `SessionReport.transcription.retriedSplit` | Cortes **intentados** en la sesión (contador de kodec, que sube antes de inferir las mitades), rescaten algo o no |
| `SessionReport.transcription.recoveredMs` | Habla que esos reintentos recuperaron, en ms (contador de kodec) |
| `stepsTranscription[].retriedSplit` / `recoveredMs` | **No es lo mismo por step**: cuenta los enunciados que volvieron con `retried: true`, es decir, los reintentos que **rescataron** algo. Un reintento cuyas dos mitades fallan suma 1 en la sesión, 0 en el step y 2 en el `discarded` de ese step |
| `stepsTranscription[].discarded` / `discardedMs` | Lo que ni partido en dos se salvó, ya **en su step**: desde 4.1.3 cada descarte trae marcas de tiempo |
| aviso `stt.discarded` | Un step perdió habla — una vez por step, con su `stepOrder` |

En la sesión, `retriedSplit` frente a `recoveredMs` es la lectura que importa: un corte de 15 s
reintentado que recupera cerca de 15 000 ms ha funcionado; muchos reintentos con poco recuperado
dicen que el reintento cuesta y no rinde en ese aparato o esa sala. Por step esa lectura no vale,
porque el `retriedSplit` del step sólo cuenta los rescates: allí, lo que no se salvó está en
`discarded`/`discardedMs`. Ojo también: Σ `discarded` por step puede quedar por debajo de los
contadores `discarded*` de la sesión, porque kodec no emite evento para `discardedEmpty`.

**Las cifras de kodec**, en su corpus público (VoxPopuli, 20 respuestas de 45-60 s) con
`whisper-base/q4` en un portátil con GPU integrada AMD:

| | Antes | Con el reintento |
|---|---|---|
| WER, español | 20,8 % | 18,9 % |
| WER, inglés | 14,1 % | 11,1 % |
| Descartes por confianza | 2 | 0 |

Cada mitad reintentada costó **0,6-1,4 s**.

**Limitación conocida de kodec** (sigue así en 4.2.2): si la **segunda** mitad revienta (el worker
muere), la primera, ya rescatada, se pierde con el `transcribe-failed`. Lo verás como un `codec.error`
(`transcribe-failed`) y en `inferenceErrors`, no como un descarte; un `dispose()` a mitad de reintento
cuenta en `lostOnClose`.

---

## 10. Cuánto tarda en arrancar la voz, y qué sigue descargando tras un plazo

La voz es la parte más pesada del arranque (~145 MB la primera vez), así que es la que más se nota en una red lenta. Lo
que el SDK hace con ella:

- **`startup.timeouts.speech.totalMs` (600 s por defecto) cubre todo `stt.start()`**, no sólo la descarga: la espera a
  que la sesión demuestre su vídeo (hasta ~3 s, sólo si kodec guarda un veto provisional), la comprobación previa
  (`canTranscribe`), la puerta de kodec y la carga del modelo. Vale también para un proveedor propio de `makeStt`. Si
  vence, sale el aviso `stt` con `reason: 'timeout'`, la etapa `speech` del arranque termina `failed` y la captura
  sigue sin voz. Un solo reloj: con el proveedor de kodec, el SDK acota la espera y la comprobación y le pasa a kodec lo
  que queda como plazo de la carga, que corta kodec; con un proveedor propio, el SDK corre el plazo sobre todo su
  `start()`. Cómo acabó la carga de kodec queda en `SessionReport.transcriptionLoad` (`null` si no llegó a intentarse).
- **`startup.timeouts.gateMs` (5 s por defecto) acota la comprobación previa.** Si `canTranscribe` no contesta a
  tiempo, el SDK no lo toma como un no: sigue, y la puerta de kodec dentro de la carga decide. El informe de arranque lo
  deja dicho (`transcriptionGate.pending: true`).
- **Bytes y atasco de la voz: por defecto, sólo cuando kodec pre-descarga.** Entonces kodec informa de los bytes
  (sub-etapas `stt-weights` y `stt-runtime`) y, tras `startup.timeouts.speech.stallMs` (20 s) sin uno nuevo, marca la
  sub-etapa `stalled` y sale el aviso `startup.stalled`, que no corta. kodec pre-descarga la voz fuera de Safari e iOS,
  y sólo con el modelo que elige para el dispositivo, transformers.js 4.2.0 por URL en el worker y onnxruntime como
  pareja `{ wasm, mjs }` (WebGPU con JSPI; `selfHost.wasmPaths` como objeto con las dos claves; o como texto, salvo con
  WebGPU sin JSPI, porque kodec lo convierte en la pareja del dispositivo). WebGPU sin JSPI (también con un `wasmPaths`
  de texto), WASM sin `wasmPaths`, un módulo
  `transformers` inyectado o un `model` explícito significan que no hay bytes ni atasco de la voz por defecto: la etapa
  `speech` no sabe cuánto lleva (`bytes: null`) y no se atasca. Ahí sólo `transcribe.progress: true` los da, y entonces
  el plazo de atasco vale para `stt-weights`; un proveedor propio que no use kodec no recibe aviso de atasco. El coste es el
  de siempre de `progress`:
  con un origen sin `Content-Length`, transformers.js copia el búfer entero en cada trozo, y en un iPhone eso sube la
  memoria en la fase de la carga que ya cierra pestañas. Si sirves los pesos tú (`selfHost.modelHost`), mándalos con
  `Content-Length`.
- **Tras un plazo, kodec corta lo que puede y abandona lo demás.** Al vencer, kodec corta sus propias descargas y el
  worker de la voz; una carga de la voz en el hilo principal (sin worker) no se puede cortar y se abandona: sigue en
  segundo plano, gastando datos y compitiendo con el envío de fotogramas. Un reintento en la misma página espera a que
  termine (kodec carga la voz de una en una: la sub-etapa queda en `pending` con `pending: 'another-load'`) mientras
  corre su propio plazo. El SDK no adjunta un reconocedor que llega tarde: a un proveedor propio que termina después
  del plazo le llama a `stop()`, y nada de lo que transcriba se reenvía.
- **Con `allowWasmWorker`, sin Worker no hay voz.** Si la puerta de kodec abrió sólo por esa opción (no hay WebGPU) y
  el Worker de la inferencia no arranca (una CSP sin `worker-src blob:`, memoria), kodec ya no cae al hilo principal,
  que congelaba el vídeo en cada inferencia: la transcripción no se activa y la captura sigue sin voz. Lo ves en un
  `codec.error` con `wasm-needs-worker` (trae `workerFailedBecause` y `workerBlockedByCsp`), en el aviso `stt` y en
  `SessionReport.transcriptionLoad`, que registra la carga como `failed` con `stage: 'stt-session'` y
  `reason: 'needs-worker'`. Con WebGPU la caída al hilo principal sigue como antes (aviso `stt.mainThread`).
- **Un modelo de voz que no pasa la comprobación de integridad deja sin voz.** kodec comprueba los pesos de la voz que
  descarga por adelantado contra el SHA-384 que lleva para su host por defecto; un fichero que no coincide (una descarga
  corrupta, o una red que lo altera) no se carga por ninguna otra vía. La transcripción no se activa y la captura sigue
  sin voz:
  - el aviso `stt` llega con `stage: 'speech'`, `subStage: 'stt-weights'` y `reason: 'integrity'`, y sin
    `messageKey`;
  - la etapa `speech` termina `failed` con `'integrity'`, y también la sub-etapa `stt-weights` en el informe de arranque;
  - `SessionReport.transcriptionLoad` registra la carga como `failed` con `stage: 'stt-weights'` y
    `reason: 'integrity'`.

  Recargar la página vuelve a descargar el modelo; si sigue fallando, la red lo está alterando. Donde kodec no descarga
  por adelantado (Safari e iOS, un módulo `transformers` inyectado, sin Cache API o sin sitio para los pesos) los pesos
  se descargan sin esa comprobación, y con `selfHost.modelHost` no se comprueba nada: tú sirves los ficheros, así que tú
  los verificas.
- **Sin worker, la memoria de la voz.** Cuando la inferencia corre en el hilo principal (aviso `stt.mainThread`), parar
  una captura o soltar los modelos libera la memoria de GPU de la voz en cuanto acaba la inferencia en curso (con
  `keepPrepared`, lo conservado sigue cargado hasta `client.release()`). La memoria de la propia página en esa ruta no
  se devuelve hasta cerrar la pestaña, pero no crece de una captura a otra: en un portátil con GPU integrada AMD la
  página se queda en unos 0,9 GB tras soltar los modelos, frente a unos 0,2 GB con worker, cuya memoria se va con él.
- **`selfHost.wasmPaths` como texto es un prefijo, y tiene que acabar en `/`**: kodec lo pega tal cual delante del
  nombre del fichero. Bajo él pide la pareja de onnxruntime que usa en ese dispositivo:
  - con WebGPU y JSPI, `ort-wasm-simd-threaded.jspi.mjs` y `ort-wasm-simd-threaded.jspi.wasm`;
  - con WASM, y en WebKit (Safari, y cualquier navegador en iOS), `ort-wasm-simd-threaded.mjs` y
    `ort-wasm-simd-threaded.wasm`;
  - con WebGPU sin JSPI, el prefijo pasa tal cual a onnxruntime, que elige su fichero.

  Los cuatro salen de `onnxruntime-web/dist/`; sirve las dos parejas si tus usuarios llegan con los dos ejecutores. Si
  WebGPU no arranca y la carga cae a WASM, se queda con la pareja que ya comprobó. Antes de cargar, kodec pide con `HEAD`
  los dos ficheros de la pareja; no pregunta mientras el navegador dice que no hay conexión, ni por un
  fichero que ya está en la caché de la librería. Si uno contesta 404 o 410, la voz no arranca y la captura sigue sin ella:
  - el aviso `stt` llega con `stage: 'speech'`, `subStage: 'stt-runtime'`, `reason: 'network'` y, en `cut`, los datos de
    kodec: `{ code: 'stt-runtime-missing', url, status, variant, wasmPaths }` (`url` es el fichero que falta; `variant`,
    `'jspi'` o `'plain'`, la pareja);
  - la etapa `speech` termina `failed` con `'network'`, y en el informe de arranque la sub-etapa `stt-runtime` también;
  - `SessionReport.transcriptionLoad` registra esta carga como `failed` con `stage: 'stt-runtime'` y `reason: 'network'`,
    como la etapa.

  Qué hacer: sirve bajo el prefijo los dos ficheros de esa `variant`, o pasa `wasmPaths` como objeto. Un host que sólo
  sirve la pareja de Asyncify (`ort-wasm-simd-threaded.asyncify.*`) falla así, con ese aviso. Un `HEAD` que no contesta
  (la red, CORS) no decide nada: la carga sigue y dirá lo suyo. Como objeto, `{ wasm, mjs }` apunta a los ficheros
  exactos y llega a kodec tal cual; en WebKit, apunta a los dos de la compilación simple. Sólo afecta a la voz (la guía
  de privacidad, §5).

---

## 11. La voz preparada antes de Start: qué decide si se usa, y cuándo no se pre-descarga

`client.prepare({ models: { speech: true } })` carga la voz con la configuración `transcribe` del propio cliente, así que lo
preparado coincide con lo que pedirá la captura. Lo que sigue explica qué tiene que coincidir, y qué opciones dejan sin
pre-descarga `level: 'cache'` (y `prepareCapture()`).

- **Qué de `transcribe` decide si la captura adopta la voz preparada.** kodec compara las opciones de CARGA: `model`,
  `dtype`, `device`, `allowWasmWorker`, `sileroVad`, `transformers` (el mismo módulo, por identidad) y las tres de
  `selfHost` (`modelHost`, `transformersUrl`, `wasmPaths`). Si alguna difiere, sale el aviso `prepare.stale` con
  `fields`, lo preparado se suelta y la captura carga la voz ella misma. Las opciones de EJECUCIÓN (`language`, `vad`,
  `minAvgLogprob`, `repetitionLoop`, `diarization`) no hace falta que coincidan: kodec las vuelve a aplicar al adoptar.
  `progress` tampoco se compara. Para la cara cuentan `models` y las URLs y el `delegate` de `kodec`.
- **En la caché, lo que cuenta es la dirección de cada fichero.** `prepareCapture()` no deja nada que adoptar: la página
  de la captura aprovecha lo descargado sólo si pide los mismos ficheros (el mismo `model` y `dtype`, el mismo
  `selfHost.modelHost`, el mismo runtime). Con otra configuración nada falla ni avisa: la captura descarga de nuevo
  (sus etapas dicen `source: 'network'`). Comparte el mismo objeto de configuración entre las dos páginas.
- **Qué dice `'cached'` en el nivel de caché.** Que todo lo de la voz que se puede adelantar está en la caché del
  navegador: los pesos, el grueso de la descarga, y el runtime de onnxruntime. Lo único que no asegura es la librería:
  si está en caché no se puede saber nunca (vive en la caché HTTP del navegador, y `cacheStatus` da siempre
  `sttLibrary: 'unknown'`). La excepción es un ejecutor para el que no hay runtime que adelantar (ver abajo): ahí sólo
  están los pesos. Lo que falte lo descarga la captura al empezar, y pesa poco al lado de los pesos. Tampoco asegura
  que siga ahí: el navegador puede desalojar la caché.
- **Cuándo `level: 'cache'` no pre-descarga la voz.** Entonces el resultado dice `transcription: 'not-prepared'`
  (`partialReason: 'speech-not-prepared'`), y la captura la descargará al empezar:
  - con un módulo `transformers` inyectado, o un `model` cuya lista de ficheros kodec no conoce: no se descarga nada de
    la voz;
  - con `selfHost.transformersUrl` propio, kodec carga esa librería y sólo pre-descarga si es transformers.js 4.2.0 con
    su caché del navegador activa;
  - sin Cache API, sin `Worker`, o sin cuota para lo que espera bajar (sub-etapas `skipped` con `no-quota`).
- **Con WebGPU sin JSPI (con o sin `selfHost.wasmPaths` de texto), con WASM sin `selfHost.wasmPaths`, o con un objeto
  sin `wasm` y `mjs`,** no hay runtime que adelantar: se descargan los pesos y no el runtime, el resultado dice
  `'cached'` (los pesos están), la sub-etapa `stt-runtime` sale `skipped` con `'unsupported'`, y la captura descarga el
  runtime al empezar. Con un `wasmPaths` de texto en los demás casos, el runtime se adelanta: es la pareja de la sección
  anterior, bajo tu prefijo.
- **Con un `wasmPaths` de texto cuyo host no sirve la pareja,** el nivel de caché hace la misma comprobación que la
  captura: `stt-runtime` termina `failed` con `'network'`, los pesos se descargan igual, y el resultado dice
  `transcription: 'failed'` (`partialReason: 'speech-error'`, mensaje `prepare.speech-error`).
- **Y `cacheStatus` dice `unknown`** con un módulo `transformers` inyectado, con un `selfHost.transformersUrl` propio o
  sin Cache API (los dos campos de la voz), y en `sttRuntime` cuando no hay runtime que nombrar (los casos de arriba).
- **En WebKit (Safari, y cualquier navegador en iOS) no hay pre-descarga de la voz**, en ningún nivel: sólo se prepara
  la cara, y la voz se descarga al empezar la captura, con sus topes.
- **`sttRuntime` juzga el runtime del ejecutor en el que correría la carga de la voz.** Con `transcribe.device`, el
  tuyo. Si no lo pones, el que da la puerta de kodec con tus mismas opciones (`allowWasmWorker`, `wasmPaths`, `model`,
  `dtype`), el mismo con el que carga la captura: en un dispositivo sin WebGPU (con `allowWasmWorker`) o sin JSPI, el de
  WASM. Si la puerta está cerrada (salvo con un veto provisional, abajo) o falla, kodec juzga el de WebGPU. Si no
  contesta a tiempo, sólo
  `sttRuntime` sale `'unknown'`: los pesos se leen sin esperarla (a tiempo: dentro de `gateMs`; con `gateMs: null`, antes
  de terminar de leer la caché; en una preparación, antes de entregar el resultado). Preguntar a la puerta pide el
  adaptador de WebGPU; una preparación no vuelve a preguntar: la que pide la voz usa la respuesta de la puerta de su
  propia carga, y las demás la de su diagnóstico del dispositivo.
  Con un veto provisional por coste de vídeo la puerta está cerrada, pero se juzga el runtime del ejecutor que correría
  al caducar el veto (aquel para el que kodec descarga la voz), igual en `client.cacheStatus()`, `captureCacheStatus()`
  y en toda preparación; con la puerta cerrada por cualquier otra cosa (un veto definitivo, o uno provisional que
  seguiría negándose al caducar) es el de WebGPU. `speechWeights` no depende del ejecutor.

---

## Apéndice A · Cómo se verificó cada receta

Todo lo de la §3 y la §4 se comprobó **ejecutándolo** sobre una reproducción mínima del patrón de
kodec (una función inyectada con `toString()` en una plantilla que la llama por nombre), no leyendo
documentación. Resultados:

| # | Herramienta y versión | Qué se probó | Resultado |
|---|---|---|---|
| A.1 | Vite **5.4.21** (build de app, por defecto) | sin tocar nada | **Roto**: `${c.toString()}` frente a `makeMeter(…)` |
| A.2 | Vite **5.4.21** | `esbuild: { minifyIdentifiers: false }` | **Arreglado**: `makeMeter` intacto |
| A.3 | webpack **5.109.2** + terser-webpack-plugin **5.6.1** | por defecto / `terserOptions: { mangle: false }` | **Roto** (además inlineado como función anónima) / **arreglado** |
| A.4 | esbuild **0.27.7** | `--minify` / `--minify-whitespace --minify-syntax` / `minify:true`+`minifyIdentifiers:false` | **Roto** / **arreglado** / **roto** (`minify:true` gana) |
| A.5 | esbuild **0.27.7** | `--minify --keep-names` | **Roto**: la función sigue siendo `o`, sólo se repara `o.name` |
| A.6 | terser **5.50.0** | por defecto / `mangle: false` / `keep_fnames: true` | **Roto** / **arreglado** / conserva el nombre de la declaración |
| A.7 | oxc (rolldown **1.2.4**, `rolldown/utils`) | por defecto / `mangle: false` / `mangle.keepNames` | **Roto** / **arreglado** / conserva el nombre de la declaración |

Lo que **no** se verificó ejecutándolo, y por qué:

- **Vite 6 y 7**: no se construyó un proyecto con ellos. Sí se leyó el código de `vite@6.4.3` y
  `vite@7.3.6`, y su `resolveEsbuildTranspileOptions` es **idéntico** al de la 5.4.21 que sí se
  ejecutó, con el mismo `build.minify` por defecto (`'esbuild'`). La receta debería valer igual;
  está **inferido de la fuente, no ejecutado**.
- **Vite 8 con oxc**: la receta sale de leer `vite@8.2.2` (`build.minify` por defecto es `'oxc'`, y
  `build.rolldownOptions.output.minify` se pasa tal cual a rolldown) y de los tipos de
  `rolldown@1.2.4` (`minify?: false | 'dce-only' | MinifyOptions`, con `mangle?: boolean | MangleOptions`). El
  **minificador** sí se ejecutó por separado (A.7); lo que **no** se ejecutó es el build de Vite 8
  completo que lo conecta. **Inferido.**
- **rollup + `@rollup/plugin-terser`**: es terser con la misma opción (A.6), pero el plugin no se
  ejecutó. **Inferido.**
