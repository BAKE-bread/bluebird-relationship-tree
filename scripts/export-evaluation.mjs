import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'

await build({ configFile: false, publicDir: false, build: {
  ssr: 'evaluation/fixture.ts', outDir: '.eval', emptyOutDir: false,
} })
const { default: fixture } = await import(pathToFileURL(resolve('.eval/fixture.js')).href)
await writeFile('.eval/evaluation-input.json', JSON.stringify(fixture, null, 2), 'utf8')
