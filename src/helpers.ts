/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */



export { keepScreenOn } from './helpers/wakeLock'
export { guardUnload } from './helpers/unloadGuard'
export { classifyMediaError, type MediaProblem } from './helpers/mediaErrors'
export { waitForPortraitOrientation } from './helpers/orientationWait'
export { startOrAsk } from './helpers/positionReserved'


export type { PositionHolder } from './engine2/errors'
export { describeDevice } from './device'
export type { CaptureDevice, CaptureTrackInfo, SessionDevice, NavigatorLike } from './device'

export { readScoreIndex, type ScoreIndex, type ScoreIndexKey, type ScoreIndexStatus, type ReadScoreIndexOptions } from './helpers/scoreIndex'
