// Standalone localhost preview of the production build. No development dependencies.
import { createServer } from 'node:http'
import { createReadStream, existsSync } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { extname, join, relative, isAbsolute } from 'node:path'
import { spawn } from 'node:child_process'

const root = fileURLToPath(new URL('../dist/', import.meta.url))
// A disposable local port lets the archive check test the extracted copy
// without colliding with a running piano or its IndexedDB origin.
let port = process.argv.includes('--ephemeral') ? 0 : 5197
const origin = () => 'http://127.0.0.1:' + port
const mimes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ogg': 'audio/ogg',
  '.pno': 'application/octet-stream',
}
if (
  !existsSync(join(root, 'index.html')) ||
  !existsSync(join(root, 'library', 'catalog.json')) ||
  !existsSync(join(root, 'sounds', 'banks.json'))
) {
  console.error('缺少 dist 或曲库。请先执行 npm run build。')
  process.exit(1)
}
function launch() {
  console.log('小世炎钢琴   ' + origin() + '   按 Ctrl+C 停止')
  if (process.argv.includes('--open') && process.platform === 'win32') {
    spawn('powershell.exe', ['-NoProfile', '-Command', "Start-Process -FilePath '" + origin() + "'"], {
      windowsHide: true,
      stdio: 'ignore',
    }).unref()
  }
}
const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Piano-Preview', 'v2')
  try {
    if (!['GET', 'HEAD'].includes(req.method) || req.headers.host !== '127.0.0.1:' + port) {
      res.writeHead(403).end()
      return
    }
    const path = new URL(req.url, origin()).pathname.slice(1) || 'index.html'
    if (
      !/^(?:index\.html|icon\.svg|(?:Bravura|Fluid)-LICENSE\.txt|assets\/[A-Za-z0-9_.-]+|library\/(?:catalog\.json|[\w-]+\.pno)|sounds\/(?:banks\.json|\d+\/\d+\.ogg))$/.test(
        path,
      )
    )
      throw Error()
    const file = await realpath(join(root, path))
    const rel = relative(root, file)
    if (rel.startsWith('..') || isAbsolute(rel)) throw Error()
    const info = await stat(file)
    const type = mimes[extname(file)]
    if (!type || !info.isFile()) throw Error()
    const tag = '"' + info.size + '-' + Math.floor(info.mtimeMs) + '"'
    res.setHeader(
      'Cache-Control',
      path.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    )
    res.setHeader('ETag', tag)
    if (req.headers['if-none-match'] === tag) {
      res.writeHead(304).end()
      return
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': info.size })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    const stream = createReadStream(file)
    stream.on('error', () => res.destroy())
    res.on('close', () => stream.destroy())
    stream.pipe(res)
  } catch {
    res.writeHead(404).end('Not found')
  }
})
server.on('error', async (error) => {
  if (error.code === 'EADDRINUSE') {
    const res = await fetch(origin(), { signal: AbortSignal.timeout(1500) }).catch(() => null)
    if (res?.headers.get('X-Piano-Preview') === 'v2') {
      launch()
      return
    }
  }
  console.error('本地预览启动失败', error.message)
  process.exitCode = 1
})
server.listen(port, '127.0.0.1', () => {
  port = server.address().port
  launch()
})
