/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */





















export interface VideoVetoTarget {
  /**
   * What this device learned in earlier sessions — the same snapshot kodec's own `learnedState()`
   * returns. Read-only: no instance, no camera, no permissions. `.veto` inside is the very
   * `StoredVideoVeto` that `forgetVideoVeto()` also returns, so the two cannot drift apart.
   */
  learnedState?(): unknown
  
  /**
   * Lift the video-cost veto and nothing else. Returns the veto that was there, or `null`.
   * Destructive: call it through {@link forgetTranscriptionVeto}.
   */
  forgetVideoVeto(): unknown | null
  
  
  /**
   * Wipes kodec's whole learned-state registry, the memory-ladder marks included.
   * {@link forgetTranscriptionVeto} never calls it.
   */
  forgetMemoryLimit?(): void
}



type LearnedStateShape = { veto?: unknown } | null | undefined

/**
 * What this device has learned about itself. Read-only.
 *
 * Reads kodec's `learnedState()` and hands back both the full snapshot and, pulled out for
 * convenience, the stored veto alone — the same shape `forgetVideoVeto()` returns, so a caller
 * can show "this is what would be lost" before ever calling it. Never calls `forgetVideoVeto()`
 * or `forgetMemoryLimit()`: a diagnostic that erases what it reports is not a diagnostic.
 *
 * ⚠️ **This is the raw stored snapshot, NOT the same check `videoVeto(executor, { fps })` makes.**
 * `videoVeto` applies PROVISIONAL EXPIRY: a latency veto recorded while the device's fps was below
 * the pulse floor is dropped the moment a later session's fps proves the device does deliver
 * video. `learnedState().veto` — what this function returns — skips that check entirely, because
 * a generic settings read has neither an `executor` nor a session `fps` to check it with. So a
 * veto reported here CAN be one that would already have expired for a concrete session with the
 * right executor and fps. Do not treat "present here" as "in force for the next session" — call
 * `videoVeto(executor, { fps })` at session-start time for that answer instead.
 *
 * The returned `Promise` resolves synchronously today — kodec's `learnedState()` is a plain sync
 * call — but the signature is async on purpose: this is public surface of an already-published
 * package, and going from sync to async later would be a breaking type change. Async now keeps
 * that door open for free.
 */
export async function readTranscriptionVeto(
  kodec: VideoVetoTarget,
): Promise<{ veto: unknown | null; learned: unknown }> {
  const learned = kodec.learnedState ? kodec.learnedState() : null
  const veto = (learned as LearnedStateShape)?.veto ?? null
  return { veto, learned }
}




/**
 * DESTRUCTIVE: it erases something kodec learned on this device. It belongs behind an explicit
 * action by a person — a button in advanced settings — and NEVER in a start-up path or an
 * automatic retry. Read the veto first (`readTranscriptionVeto`): it says what would be lost.
 *
 * Retires ONLY the video-cost veto, via kodec's `forgetVideoVeto()`. Deliberately never calls
 * `forgetMemoryLimit()`: that wipes the whole learned-state registry, including the memory-ladder
 * death marks that protect devices known to run out of memory. The two are not interchangeable,
 * and reaching for the wrong one destroys learned state that cannot be recovered. A device can be
 * vetoed permanently by a few hallucinated repetition loops even when its real inferences are
 * fast, which is why this exit exists.
 *
 * The returned `Promise` resolves synchronously today — kodec's `forgetVideoVeto()` is a plain
 * sync call — but the signature is async on purpose, for the same reason as `readTranscriptionVeto`
 * above: public surface of an already-published package, so async now keeps room for kodec to
 * become async later without a breaking type change here.
 */
export async function forgetTranscriptionVeto(kodec: VideoVetoTarget): Promise<unknown | null> {
  return kodec.forgetVideoVeto() ?? null
}
