/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { CaptureSource } from './frameSource'
export interface NavigatorLike {
  userAgent: string
  maxTouchPoints?: number
  
  userAgentData?: { mobile?: boolean }
}















export function isHandheld(nav: NavigatorLike | undefined): boolean | null {
  if (!nav || typeof nav.userAgent !== 'string') return null
  if (nav.userAgentData?.mobile === true) return true
  const ua = nav.userAgent
  if (/Android|iPhone|iPod|iPad/i.test(ua)) return true
  if (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1) return true
  return false
}

/** What the browser says about the device the capture runs on. Inferred from the user agent, never measured. */
export interface CaptureDevice {
  /** Whether the device is a handheld (phone or tablet). null when it cannot be told. */
  handheld: boolean | null
  /** The operating system. null when the user agent is absent or unknown. */
  os: 'ios' | 'ipados' | 'android' | 'windows' | 'macos' | 'chromeos' | 'linux' | null
  /** The browser brand, not its engine: every browser on iOS uses WebKit. null when the user agent is absent. */
  browser: 'chrome' | 'edge' | 'safari' | 'firefox' | 'samsung' | 'other' | null
}

/** The video track as the camera delivered it. Every field is null when it was not measured. */
export interface CaptureTrackInfo {
  width: number | null
  height: number | null
  frameRate: number | null
  facingMode: 'user' | 'environment' | null
  /** Derived from width and height; null when either is null. */
  orientation: 'portrait' | 'landscape' | null
}

/** The device of a session, with the source it was captured from and its video track. */
export interface SessionDevice extends CaptureDevice {
  input: 'camera' | 'stream' | 'video' | null
  track: CaptureTrackInfo | null
}



export function classifyOs(ua: string, maxTouchPoints?: number): CaptureDevice['os'] {
  if (!ua) return null
  if (/Android/.test(ua)) return 'android'
  if (/iPhone|iPod/.test(ua)) return 'ios'
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && (maxTouchPoints ?? 0) > 1)) return 'ipados'
  if (/Macintosh/.test(ua)) return 'macos'
  if (/CrOS/.test(ua)) return 'chromeos'
  if (/Windows/.test(ua)) return 'windows'
  if (/Linux/.test(ua)) return 'linux'
  return null
}

export function classifyBrowser(ua: string): CaptureDevice['browser'] {
  if (!ua) return null
  if (/SamsungBrowser\//.test(ua)) return 'samsung'
  if (/Edg\/|EdgA\/|EdgiOS\//.test(ua)) return 'edge'
  if (/OPR\/|OPiOS\/|OPT\/|YaBrowser\/|Vivaldi\/|UCBrowser\/|MiuiBrowser\/|HuaweiBrowser\/|DuckDuckGo\/|; wv\)/.test(ua)) return 'other'
  if (/CriOS\/|Chrome\//.test(ua)) return 'chrome'
  if (/FxiOS\/|Firefox\//.test(ua)) return 'firefox'
  if (/Version\//.test(ua) && /Safari\//.test(ua) && !/Chrome\/|Chromium\//.test(ua)) return 'safari'
  return 'other'
}

/** Describes the device from the browser's navigator (or the one given). Every field is null without a navigator. */
export function describeDevice(nav?: NavigatorLike): CaptureDevice {
  const n = nav ?? (typeof navigator !== 'undefined' ? (navigator as NavigatorLike) : undefined)
  const ua = typeof n?.userAgent === 'string' ? n.userAgent : ''
  return {
    handheld: isHandheld(n),
    os: classifyOs(ua, n?.maxTouchPoints),
    browser: classifyBrowser(ua),
  }
}

const positive = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)

 
export function normalizeTrack(
  raw: { width?: unknown; height?: unknown; frameRate?: unknown; facingMode?: unknown },
  input: 'camera' | 'stream' | 'video' | null,
): CaptureTrackInfo {
  const width = positive(raw.width)
  const height = positive(raw.height)
  const isVideo = input === 'video'
  return {
    width,
    height,
    frameRate: isVideo ? null : positive(raw.frameRate),
    facingMode: !isVideo && (raw.facingMode === 'user' || raw.facingMode === 'environment') ? raw.facingMode : null,
    orientation: width === null || height === null ? null : height > width ? 'portrait' : 'landscape',
  }
}



export function deviceForSource(source: CaptureSource | null): SessionDevice | null {
  if (!source || source.type === 'frames') return null
  const input = source.type === 'webcam' ? 'camera' : source.type
  return { ...describeDevice(), input, track: null }
}
