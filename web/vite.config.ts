import basicSsl from '@vitejs/plugin-basic-ssl'
import react from '@vitejs/plugin-react'
import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { defineConfig, type Plugin, type ViteDevServer } from 'vite'
import { createDeezerAuth } from './server/deezerAuth.ts'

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

type DeezerHandler = (
  req: { url: string; method?: string; headers?: Record<string, string | string[] | undefined> },
  opts?: { readLocalPreview?: (id: number) => Promise<Uint8Array | null> },
) => Promise<{ status: number; headers: Record<string, string>; body: Uint8Array | string } | null>

// GET /api/deezer/* → web/server/deezer.ts (lane B): public Deezer API proxy + CORS-safe preview bytes.
function deezerApi(server: ViteDevServer) {
  const file = '/server/deezer.ts'
  const publicDir = server.config.publicDir || join(server.config.root, 'public')
  const readLocalPreview = async (id: number) => {
    const p = join(publicDir, 'audio', 'tracks', `${id}.mp3`)
    return existsSync(p) ? new Uint8Array(await readFile(p)) : null
  }
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = req.url ?? ''
    if (!url.startsWith('/api/deezer')) return next()
    let handle: DeezerHandler | undefined
    try {
      handle = (await server.ssrLoadModule(file)).default as DeezerHandler | undefined
    } catch (e) {
      server.config.logger.warn(`[foulee] ${file} not available: ${String(e).split('\n')[0]}`)
    }
    if (typeof handle !== 'function') return send(res, 501, { error: `${file} not available` })
    try {
      const out = await handle({ url, method: req.method, headers: req.headers }, { readLocalPreview })
      if (!out) return next()
      res.statusCode = out.status
      for (const [k, v] of Object.entries(out.headers)) res.setHeader(k, v)
      res.end(req.method === 'HEAD' ? undefined : out.body)
    } catch (e) {
      send(res, 500, { error: String(e) })
    }
  }
}

// Repo-root .env (git-ignored): GRADIUM_API_KEY, ANTHROPIC_API_KEY… for the dev API handlers only.
function loadRootEnv(root: string) {
  for (const p of [join(root, '..', '.env'), join(root, '.env')]) {
    if (!existsSync(p)) continue
    for (const line of readFileSync(p, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
    }
  }
}

type TtsHandler = (body: unknown) => Promise<{ status: number; headers: Record<string, string>; body: Uint8Array | string }>

// POST /api/tts → web/server/tts.ts: Gradium audio for one session-script line (binary response).
function ttsApi(server: ViteDevServer) {
  const file = '/server/tts.ts'
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if ((req.url ?? '').split('?')[0] !== '/api/tts') return next()
    if (req.method !== 'POST') return send(res, 405, { error: 'POST only' })
    const body = await readBody(req)
    try {
      const handle = (await server.ssrLoadModule(file)).default as TtsHandler
      const out = await handle(body)
      res.statusCode = out.status
      for (const [k, v] of Object.entries(out.headers)) res.setHeader(k, v)
      res.end(out.body)
    } catch (e) {
      send(res, 500, { error: String(e) })
    }
  }
}

function devApi(): Plugin {
  return {
    name: 'foulee-dev-api',
    configureServer(server: ViteDevServer) {
      loadRootEnv(server.config.root)
      // Deezer account (OAuth PKCE) + SDK relays; works only at http://localhost:3000 (npm run dev:deezer)
      server.middlewares.use(
        createDeezerAuth({ root: server.config.root, clientId: process.env.DEEZER_CLIENT_ID, appId: process.env.DEEZER_APP_ID }),
      )
      server.middlewares.use(ttsApi(server))
      server.middlewares.use(deezerApi(server))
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

// HTTPS=1 serves over HTTPS with a self-signed certificate: phones only expose the
// accelerometer (DeviceMotion) to secure pages. Used by `npm run dev:phone`.
const https = process.env.HTTPS === '1'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), devApi(), ...(https ? [basicSsl({ name: 'foulee-dev' })] : [])],
  // reachable from a phone on the same Wi-Fi (also `npm run dev -- --host`)
  // also served through a Cloudflare quick tunnel (trusted HTTPS for phones): `cloudflared tunnel --url http://localhost:5173`
  server: { host: true, allowedHosts: ['.trycloudflare.com'] },
  preview: { host: true },
})
