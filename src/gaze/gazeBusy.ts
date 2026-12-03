/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { GazeTracker } from './gazeTracker'


const reserved = new WeakSet<GazeTracker>()

export function reserveGaze(g: GazeTracker): void { reserved.add(g) }
export function releaseGaze(g: GazeTracker): void { reserved.delete(g) }

export function gazeReserved(g: GazeTracker): boolean { return reserved.has(g) }

export function gazeInUse(g: GazeTracker): boolean { return gazeReserved(g) || g._busy === true }
