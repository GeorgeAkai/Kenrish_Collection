import path from 'path'
import fs from 'fs'
import crypto from 'crypto'
import { defineConfig, type Plugin } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Chunks only staff ever load. They stay out of the service worker precache
// so customers' phones do not download the admin panel.
const ADMIN_MODULE = /[\\/](pages[\\/]admin|components[\\/]admin|layouts[\\/]AdminLayout)/

// Files from public/ that the offline shell needs.
const PUBLIC_PRECACHE = ['/', '/manifest.webmanifest', '/icon-192.png', '/favicon-32x32.png']

/**
 * Builds dist/sw.js from pwa/sw.js, filling in the precache list (everything a
 * customer page needs: entry chunk, its imports, every non-admin lazy page and
 * the CSS) and a version hash that changes whenever the build output does.
 */
function swPlugin(): Plugin {
  const template = path.resolve(__dirname, 'pwa/sw.js')
  return {
    name: 'kenrish-sw',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter(f => f.type === 'chunk')
      const byName = new Map(chunks.map(c => [c.fileName, c]))
      const keep = new Set<string>()
      const visit = (fileName: string) => {
        const chunk = byName.get(fileName)
        if (!chunk || keep.has(fileName)) return
        if (chunk.facadeModuleId && ADMIN_MODULE.test(chunk.facadeModuleId) && !chunk.isEntry) return
        keep.add(fileName)
        chunk.imports.forEach(visit)
        chunk.dynamicImports.forEach(visit)
      }
      chunks.filter(c => c.isEntry).forEach(c => visit(c.fileName))

      const assets = Object.values(bundle).filter(f => f.type === 'asset')
      const css = assets.filter(a => a.fileName.endsWith('.css')).map(a => a.fileName)
      // Latin font only; the other scripts' subsets cache on first use.
      const fonts = assets.filter(a => /latin-wght.*\.woff2$/.test(a.fileName)).map(a => a.fileName)

      const precache = [
        ...PUBLIC_PRECACHE,
        ...[...keep, ...css, ...fonts].sort().map(f => `/${f}`),
      ]
      const source = fs.readFileSync(template, 'utf8')
      const html = bundle['index.html']
      const version = crypto.createHash('sha256')
        .update(source)
        .update(JSON.stringify(precache))
        .update(html && html.type === 'asset' ? String(html.source) : String(Date.now()))
        .digest('hex').slice(0, 12)

      const out = source
        .replace("const VERSION = '__VERSION__';", `const VERSION = ${JSON.stringify(version)};`)
        .replace('const PRECACHE = __PRECACHE__;', `const PRECACHE = ${JSON.stringify(precache, null, 2)};`)
      if (/^const (VERSION|PRECACHE) = .*__/m.test(out)) {
        this.error('pwa/sw.js: VERSION/PRECACHE placeholder lines not found or not filled in')
      }
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: out })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), swPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:10000',
        changeOrigin: true,
      },
      '/media': {
        target: 'http://localhost:10000',
        changeOrigin: true,
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    pool: 'vmThreads',
  },
})
