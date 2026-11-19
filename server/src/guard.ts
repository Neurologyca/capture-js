/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */













export function assertServerEnvironment(): void {
  if (typeof (globalThis as { window?: unknown }).window !== 'undefined') {
    throw new Error(
      '@neurologyca/capture-server must never run in a browser: it holds the Engine apiKey, which ' +
      'is the one thing the integration model exists to keep server-side. If you are seeing this, ' +
      'the credential may already be in a bundle you served — rotate it. Use @neurologyca/capture ' +
      'in the browser and call this package from your backend.',
    )
  }
}
