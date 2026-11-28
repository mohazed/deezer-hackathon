import react from '@vitejs/plugin-react'
import { existsSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { defineConfig, type Plugin, type ViteDevServer } from 'vite'

type Handler = (body: never) => Promise<{ status: number; json: unknown }>

// Dev-only API (Revision 3). Handlers are loaded through Vite's SSR loader at request time, so a
// handler file that does not exist yet (or fails to load) answers 501 instead of breaking the server.
const ROUTES: Record<string, string> = {
  '/api/music': '/server/musicPrompt.ts', // lane 4
  '/api/coach-lines': '/server/coachLines.ts', // lane 2
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve) => {
    let data = ''
    req.on('data', (c) => {
      data += c
      if (data.length > 1e6) req.destroy()
    })
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {})
      } catch {
        resolve({})
      }
    })
    req.on('error', () => resolve({}))
  })
}

function send(res: ServerResponse, status: number, json: unknown) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify(json))
}

function devApi(): Plugin {
  return {
    name: 'foulee-dev-api',
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (req, res, next) => {
        const path = (req.url ?? '').split('?')[0]
        const file = ROUTES[path]
        if (!file) return next()
        if (req.method !== 'POST') return send(res, 405, { error: 'POST only' })
        const body = await readBody(req)
        let handle: Handler | undefined
        if (!existsSync(join(server.config.root, file))) return send(res, 501, { error: `${file} not available` })
        try {
          handle = (await server.ssrLoadModule(file)).default as Handler | undefined
        } catch (e) {
          server.config.logger.warn(`[foulee] ${file} not available: ${String(e).split('\n')[0]}`)
        }
        if (typeof handle !== 'function') return send(res, 501, { error: `${file} not available` })
        try {
          const out = await handle(body as never)
          send(res, out?.status ?? 500, out?.json ?? null)
        } catch (e) {
          send(res, 500, { error: String(e) })
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), devApi()],
  // reachable from a phone on the same Wi-Fi (also `npm run dev -- --host`)
  server: { host: true },
  preview: { host: true },
})
