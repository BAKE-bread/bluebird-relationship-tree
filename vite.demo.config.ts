import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

function localDevSnapshotPlugin(): Plugin {
  const localDir = resolve('local-data')
  const latestFile = resolve(localDir, 'latest.json')

  return {
    name: 'local-dev-snapshot-endpoint',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const remote = req.socket.remoteAddress || ''
        const isLoopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1'
        if (!isLoopback) return next()

        if (req.url === '/__dev/storage-status' && req.method === 'GET') {
          const exists = existsSync(latestFile)
          const stats = exists ? statSync(latestFile) : undefined
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({
            available: true,
            path: 'work/x-relationship-tree/local-data/latest.json',
            exists,
            bytes: stats?.size || 0,
            updatedAt: stats?.mtime.toISOString(),
          }))
          return
        }

        if (req.url === '/__dev/save-snapshot' && req.method === 'POST') {
          const chunks: Buffer[] = []
          let total = 0
          req.on('data', (chunk: Buffer) => {
            total += chunk.length
            if (total <= 64 * 1024 * 1024) chunks.push(chunk)
          })
          req.on('end', () => {
            if (total > 64 * 1024 * 1024) {
              res.statusCode = 413
              res.end(JSON.stringify({ ok: false, error: 'too_large' }))
              return
            }
            try {
              const raw = Buffer.concat(chunks).toString('utf8')
              JSON.parse(raw)
              mkdirSync(localDir, { recursive: true })
              writeFileSync(latestFile, raw, 'utf8')
              res.setHeader('Content-Type', 'application/json; charset=utf-8')
              res.end(JSON.stringify({
                ok: true,
                path: 'work/x-relationship-tree/local-data/latest.json',
                bytes: Buffer.byteLength(raw, 'utf8'),
                updatedAt: new Date().toISOString(),
              }))
            } catch {
              res.statusCode = 400
              res.end(JSON.stringify({ ok: false, error: 'invalid_json' }))
            }
          })
          return
        }

        next()
      })
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [svelte(), localDevSnapshotPlugin(), {
    name: 'bundled-license-notices',
    transformIndexHtml() {
      return [{ tag: 'template', attrs: { id: 'third-party-notices' }, children: [
        { tag: 'pre', children: readFileSync(new URL('./public/THIRD_PARTY_NOTICES.txt', import.meta.url), 'utf8')
          .replace(/&/g, '&amp;').replace(/</g, '&lt;') },
      ], injectTo: 'body' }]
    },
  }, viteSingleFile()],
  publicDir: false,
  build: { outDir: process.env.X_TREE_DEMO_OUT || 'dist', emptyOutDir: false },
  server: { host: '127.0.0.1' },
})
