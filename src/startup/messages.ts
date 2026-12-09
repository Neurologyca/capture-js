/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type {
  StartupFailReason, StartupLocale, StartupMessageKey, StartupRunKind, StartupStage, StartupStageStatus,
} from './types'


export const STARTUP_MESSAGES: Readonly<Record<StartupLocale, Readonly<Record<StartupMessageKey, string>>>> = {
  es: {
    'startup.preparing': 'Preparando la captura…',
    'face-model.running': 'Preparando el análisis facial…',
    'face-model.cached': 'Preparando el análisis facial (ya estaba en este dispositivo)…',
    'speech.running': 'Descargando el reconocimiento de voz…[ ({loadedMb} de {totalMb} MB)]',
    'speech.stalled': 'Tu conexión va lenta y la descarga de voz no avanza. Puedes esperar o seguir sin reconocimiento de voz.',
    'speech.timeout': 'El reconocimiento de voz no llegó a tiempo. La captura sigue sin él.',
    'speech.unavailable': 'Este dispositivo no puede transcribir la voz. La captura sigue sin ella.',
    'face-model.stalled': 'Tu conexión va lenta y la preparación del análisis facial no avanza. Puedes esperar o recargar la página.',
    'face-model.timeout': 'No se pudo preparar el análisis facial a tiempo. Recarga la página para intentarlo de nuevo.',
    'face-model.error': 'No se pudo preparar el análisis facial. Recarga la página o prueba con otra red.',
    'face-model.integrity': 'El modelo de análisis facial no pasó la comprobación de integridad (una descarga dañada o una red que lo altera). Recarga la página para descargarlo de nuevo, o prueba con otra red.',
    'first-frame.timeout': 'No se te ve. Ponte frente a la cámara, con la cara iluminada, e inténtalo de nuevo.',
    'first-frame.timeout-media': 'No se ve ninguna cara en el vídeo. Comprueba que se vea una cara de frente y bien iluminada, e inténtalo de nuevo.',
    'first-frame.face-reload-failed': 'El análisis facial dejó de funcionar al empezar y no se pudo volver a preparar. Recarga la página para intentarlo de nuevo.',
    'first-frame.no-frames': 'La cámara no está entregando imagen. Comprueba que no esté tapada ni en uso por otra aplicación, e inténtalo de nuevo.',
    'camera.timeout': 'La cámara no respondió a tiempo. Recarga la página para intentarlo de nuevo.',
    'capture.aborted': 'Se canceló la captura.',
    'startup.ready': 'Todo listo.',
    'prepare.speech-timeout': 'El reconocimiento de voz no terminó de descargarse. Puedes empezar igualmente: se intentará de nuevo al empezar.',
    'prepare.speech-error': 'No se pudo descargar el reconocimiento de voz. Puedes empezar igualmente: se intentará de nuevo al empezar.',
    'prepare.aborted': 'Se canceló la preparación.',
    'prepare.record-unsupported': 'Este dispositivo no puede grabar la sesión. Prueba con otro navegador o dispositivo.',
  },
  en: {
    'startup.preparing': 'Getting the capture ready…',
    'face-model.running': 'Getting face analysis ready…',
    'face-model.cached': 'Getting face analysis ready (already on this device)…',
    'speech.running': 'Downloading speech recognition…[ ({loadedMb} of {totalMb} MB)]',
    'speech.stalled': 'Your connection is slow and the speech download is not moving. You can wait or continue without speech recognition.',
    'speech.timeout': 'Speech recognition did not arrive in time. The capture continues without it.',
    'speech.unavailable': 'This device cannot transcribe speech. The capture continues without it.',
    'face-model.stalled': 'Your connection is slow and getting face analysis ready is not moving. You can wait or reload the page.',
    'face-model.timeout': 'Face analysis could not be set up in time. Reload the page to try again.',
    'face-model.error': 'Face analysis could not be set up. Reload the page or try another network.',
    'face-model.integrity': 'The face analysis model failed its integrity check (a corrupted download, or a network that alters it). Reload the page to download it again, or try another network.',
    'first-frame.timeout': 'We cannot see you. Face the camera, with your face well lit, and try again.',
    'first-frame.timeout-media': 'No face can be seen in the video. Check that a face is visible, facing forward and well lit, and try again.',
    'first-frame.face-reload-failed': 'Face analysis stopped working as it started and could not be set up again. Reload the page to try again.',
    'first-frame.no-frames': 'The camera is not delivering any picture. Check that it is not covered or in use by another app, and try again.',
    'camera.timeout': 'The camera did not respond in time. Reload the page to try again.',
    'capture.aborted': 'The capture was cancelled.',
    'startup.ready': 'All set.',
    'prepare.speech-timeout': 'Speech recognition did not finish downloading. You can start anyway: it will be tried again when you start.',
    'prepare.speech-error': 'Speech recognition could not be downloaded. You can start anyway: it will be tried again when you start.',
    'prepare.aborted': 'The preparation was cancelled.',
    'prepare.record-unsupported': "This device can't record the session. Try another browser or device.",
  },
}

const primary = (tag: string | null | undefined): string => (tag ?? '').toLowerCase().split(/[-_]/)[0]

export function resolveStartupLocale(
  explicit: StartupLocale | undefined,
  transcribeLanguage: string | null | undefined,
  navigatorLanguage: string | null | undefined,
): StartupLocale {
  if (explicit === 'es' || explicit === 'en') return explicit
  for (const tag of [transcribeLanguage, navigatorLanguage]) {
    const p = primary(tag)
    if (p === 'es') return 'es'
    if (p === 'en') return 'en'
  }
  return 'en'
}

type Vars = Record<string, number | null | undefined>
const val = (vars: Vars, name: string): string | null => {
  const v = vars[name]
  return v === null || v === undefined ? null : String(v)
}




function replaceSpans(text: string, fill: (span: string) => string): string {
  let out = ''
  let from = 0
  for (;;) {
    const open = text.indexOf('[', from)
    if (open === -1) break
    const close = text.indexOf(']', open + 1)
    if (close === -1) break
    out += text.slice(from, open) + fill(text.slice(open + 1, close))
    from = close + 1
  }
  return out + text.slice(from)
}


function interpolate(text: string, vars: Vars): string {
  return replaceSpans(text, (span) => {
    let missing = false
    const filled = span.replace(/\{(\w+)\}/g, (_x, name: string) => {
      const v = val(vars, name)
      if (v === null) missing = true
      return v ?? ''
    })
    return missing ? '' : filled
  })
    .replace(/\{(\w+)\}/g, (_x, name: string) => val(vars, name) ?? '')
}


export function startupText(
  key: StartupMessageKey,
  locale: StartupLocale,
  overrides?: Partial<Record<StartupMessageKey, string>>,
  vars?: { loadedMb?: number | null; totalMb?: number | null },
): string {
  const raw = overrides?.[key] ?? STARTUP_MESSAGES[locale][key]
  return interpolate(raw, { loadedMb: vars?.loadedMb, totalMb: vars?.totalMb })
}

export function messageKeyFor(
  stage: StartupStage,
  status: StartupStageStatus,
  reason: StartupFailReason | null,
  blocker: string | null,
  
  source: 'cache' | 'network' | 'unknown' = 'unknown',
  
  
  
  kind: StartupRunKind = 'capture',
  
  
  sourceKind: 'webcam' | 'media' = 'webcam',
): StartupMessageKey | null {
  if (kind === 'prepare') {
    if (status === 'failed' && reason === 'aborted') return 'prepare.aborted'
    if (stage === 'speech' && status === 'failed' && reason === 'timeout') return 'prepare.speech-timeout'
    if (stage === 'speech' && status === 'failed' && reason !== 'unsupported') return 'prepare.speech-error'
    if (stage === 'speech' && status === 'skipped' && (blocker === 'not-prepared' || blocker === 'gate-timeout')) return null
  }
  if (status === 'failed' && reason === 'aborted') return 'capture.aborted'
  
  if (status === 'failed' && reason === 'unsupported') return null
  if (stage === 'speech') {
    if (status === 'running') return 'speech.running'
    if (status === 'stalled') return 'speech.stalled'
    if (status === 'failed' && reason === 'timeout') return 'speech.timeout'
    if (status === 'skipped' && blocker !== 'not-requested') return 'speech.unavailable'
  }
  if (stage === 'face-model') {
    if (status === 'running') return source === 'cache' ? 'face-model.cached' : 'face-model.running'
    if (status === 'stalled') return 'face-model.stalled'
    if (status === 'failed' && reason === 'timeout') return 'face-model.timeout'
    if (status === 'failed' && reason === 'integrity') return 'face-model.integrity'
    if (status === 'failed' && reason === 'error') return 'face-model.error'
  }
  if (stage === 'first-frame' && status === 'failed' && reason === 'timeout') {
    
    if (kind === 'quality-watch') return 'first-frame.no-frames'
    return sourceKind === 'media' ? 'first-frame.timeout-media' : 'first-frame.timeout'
  }
  if (stage === 'camera' && status === 'failed' && reason === 'timeout') return 'camera.timeout'
  if (stage === 'engine-session' && status === 'done') return 'startup.ready'
  return 'startup.preparing'
}
