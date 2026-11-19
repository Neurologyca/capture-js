/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { readFileSync } from 'node:fs'
import { defineConfig } from 'tsup'



const { name, version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { name: string; version: string }
const banner = { js: `/*! ${name} ${version} | (c) Neurologyca Technologies Ltd. | SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 | https://devlab.neurologyca.com/legal/sdk-license/1.0/ */` }

export default defineConfig({
  entry: ['src/index.ts', 'src/node.ts', 'src/browser-guard.ts'],
  format: ['esm', 'cjs'],
  target: 'node20',
  dts: true,
  clean: true,
  
  
  
  
  
  splitting: true,
  sourcemap: false,
  banner,
  
  
  
  
  
  removeNodeProtocol: false,
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  esbuildOptions(options, context) {
    options.sourcesContent = false
    options.minifyWhitespace = true
    if (context.format === 'cjs') {
      options.supported = { ...options.supported, 'nullish-coalescing': false, 'optional-chain': false, 'class-field': false, 'class-static-field': false, 'optional-catch-binding': false }
    }
  },
})
