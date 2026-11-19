/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { readFileSync } from 'node:fs'
import { defineConfig } from 'tsup'



const { name, version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { name: string; version: string }
const banner = { js: `/*! ${name} ${version} | (c) Neurologyca Technologies Ltd. | SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 | https://devlab.neurologyca.com/legal/sdk-license/1.0/ */` }

export default defineConfig([
  {
    
    
    
    
    
    
    entry: ['src/index.ts', 'src/record.ts', 'src/replay.ts', 'src/helpers.ts'],
    format: ['esm', 'cjs'],
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    dts: { entry: 'src/index.ts' },
    
    
    
    
    
    
    
    
    
    
    clean: false,
    banner,
    
    
    sourcemap: false,
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    esbuildOptions(options) { options.sourcesContent = false; options.minifyWhitespace = true },
    
    
    
  },
  {
    
    
    
    
    
    entry: { capture: 'src/global.ts' },
    format: ['iife'],
    globalName: 'NeuroCapture',
    
    
    
    
    
    
    
    
    clean: false,
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    minify: true,
    banner,
    sourcemap: false,
    
    
    esbuildOptions(options) { options.sourcesContent = false },
  },
  {
    
    
    entry: ['src/record.ts'],
    format: ['esm', 'cjs'],
    dts: { only: true },
    clean: false,
  },
  {
    
    
    entry: ['src/replay.ts'],
    format: ['esm', 'cjs'],
    dts: { only: true },
    clean: false,
  },
  {
    
    entry: ['src/helpers.ts'],
    format: ['esm', 'cjs'],
    dts: { only: true },
    clean: false,
  },
])
