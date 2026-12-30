/**
 * Production server: the Vite build in dist/, plus the same /api routes the dev server mounts.
 * Binds PORT (default 4173) on 0.0.0.0. Live AI stays off unless THREADLINE_AI_PROVIDER is set.
 */
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, type ServerResponse } from 'node:http'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { handle } from './api.ts'

process.env.THREADLINE_AI_PROVIDER ||= 'none'

const dist = resolve(fileURLToPath(new URL('../dist', import.meta.url)))
const port = Number(process.env.PORT) || 4173
const host = '0.0.0.0'

const TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

function fileFor(urlPath: string) {
  let decoded = urlPath
  try {
    decoded = decodeURIComponent(urlPath)
  } catch {
    return
  }
  const safe = normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, '')
  const full = resolve(dist, '.' + (safe.startsWith('/') ? safe : '/' + safe))
  if (full !== dist && !full.startsWith(dist + sep)) return
  return full
}

function sendFile(res: ServerResponse, file: string) {
  const type = TYPES[extname(file).toLowerCase()] || 'application/octet-stream'
  res.statusCode = 200
  res.setHeader('Content-Type', type)
  createReadStream(file).pipe(res)
}

if (!existsSync(join(dist, 'index.html'))) {
  console.error('Build the app first with npm run build.')
  process.exit(1)
}

createServer((req, res) => {
  const url = req.url || '/'
  if (url === '/api' || url.startsWith('/api/') || url.startsWith('/api?')) {
    req.url = url.slice(4) || '/'
    void handle(req, res)
    return
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405
    res.end()
    return
  }
  const pathOnly = url.split('?')[0] || '/'
  const candidate = fileFor(pathOnly === '/' ? '/index.html' : pathOnly)
  const chosen =
    candidate && existsSync(candidate) && statSync(candidate).isFile()
      ? candidate
      : pathOnly.includes('.')
        ? undefined
        : join(dist, 'index.html')
  if (!chosen) {
    res.statusCode = 404
    res.end()
    return
  }
  if (req.method === 'HEAD') {
    res.statusCode = 200
    res.setHeader('Content-Type', TYPES[extname(chosen).toLowerCase()] || 'application/octet-stream')
    res.end()
    return
  }
  sendFile(res, chosen)
}).listen(port, host, () => {
  console.log(`Threadline listening on http://${host}:${port}`)
})
