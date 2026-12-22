import { defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

// PDF.js loads character maps, fallback fonts, colour profiles and image
// decoders by URL. Serve them from explorer itself, under the package version
// so that an upgrade cannot meet a cached old file.
function pdfjsAssets(): Plugin {
  const pkg = resolve(import.meta.dirname, 'node_modules/pdfjs-dist')
  const { version } = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')) as { version: string }
  const base = `pdfjs/${version}/`
  const files = ['cmaps', 'standard_fonts', 'iccs', 'wasm'].flatMap((dir) =>
    readdirSync(join(pkg, dir))
      // quickjs runs the scripts inside a PDF, which explorer never does.
      .filter((name) => !name.toLowerCase().includes('quickjs'))
      .map((name) => `${dir}/${name}`),
  )
  return {
    name: 'pdfjs-assets',
    generateBundle() {
      for (const file of files) {
        this.emitFile({ type: 'asset', fileName: base + file, source: readFileSync(join(pkg, file)) })
      }
    },
    configureServer(server) {
      server.middlewares.use('/' + base, (req, res, next) => {
        const file = (req.url ?? '').split('?')[0].slice(1)
        const path = join(pkg, file)
        if (!files.includes(file) || !existsSync(path) || !statSync(path).isFile()) return next()
        if (file.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm')
        if (file.endsWith('.js')) res.setHeader('Content-Type', 'text/javascript')
        res.end(readFileSync(path))
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), pdfjsAssets()],
  build: {
    outDir: '../internal/server/ui/dist',
    emptyOutDir: true,
  },
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:8080',
      '/raw': 'http://127.0.0.1:8080',
      '/assets': 'http://127.0.0.1:8080',
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    globals: true,
    // Cap parallel jsdom workers: on many-core hosts the default (one per CPU)
    // oversubscribes and starves tests into 5s timeouts.
    maxWorkers: 4,
  },
})
