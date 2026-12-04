// Lanceur Linoroots : sert l'application compilée (dist/) et relaie les recherches
// vers matchID et WikiTree (seulement eux). Aucune dépendance : `node server.mjs`.
//
// Les données sont stockées par le navigateur pour une adresse précise : on garde
// http://localhost:5173 (la même que `npm run dev`) pour retrouver le même arbre.
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { exec } from 'node:child_process'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), 'dist')
const PORT = Number(process.env.PORT ?? 5173)
const OPEN = !process.argv.includes('--no-open')

const RELAYS = {
  '/ext/matchid': 'https://deces.matchid.io/deces/api/v1',
  '/ext/wikitree': 'https://api.wikitree.com/api.php',
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.tflite': 'application/octet-stream',
}

if (!existsSync(join(ROOT, 'index.html'))) {
  console.error('dist/ est vide : lancez d’abord « npm run build » (ou utilisez Linoroots.cmd).')
  process.exit(1)
}

async function relay(req, res, prefix, target) {
  const rest = req.url.slice(prefix.length) // « /search?… » ou « ?… »
  try {
    const r = await fetch(target + rest, { headers: { Accept: 'application/json', 'User-Agent': 'Linoroots (application locale)' } })
    res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') ?? 'application/json' })
    res.end(Buffer.from(await r.arrayBuffer()))
  } catch (e) {
    res.writeHead(502, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: String(e) }))
  }
}

const server = createServer((req, res) => {
  const url = req.url ?? '/'
  for (const [prefix, target] of Object.entries(RELAYS)) {
    if (url === prefix || url.startsWith(prefix + '/') || url.startsWith(prefix + '?')) {
      if (req.method !== 'GET') { res.writeHead(405); res.end(); return }
      relay(req, res, prefix, target)
      return
    }
  }
  // fichiers statiques, sans sortir de dist/
  const path = normalize(decodeURIComponent(url.split('?')[0])).replace(/^([/\\])+/, '')
  let file = join(ROOT, path)
  if (!file.startsWith(ROOT) || !existsSync(file) || statSync(file).isDirectory()) file = join(ROOT, 'index.html')
  const ext = extname(file)
  res.writeHead(200, {
    'Content-Type': TYPES[ext] ?? 'application/octet-stream',
    // les fichiers « assets » ont un nom unique par version : cache long ; le reste est revalidé
    'Cache-Control': file.includes(`${join('dist', 'assets')}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  createReadStream(file).pipe(res)
})

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`Le port ${PORT} est déjà utilisé (Linoroots tourne peut-être déjà, ou « npm run dev »). Ouvrez http://localhost:${PORT}`)
  } else console.error(e)
  process.exit(1)
})

server.listen(PORT, 'localhost', () => {
  const url = `http://localhost:${PORT}/`
  console.log(`Linoroots est prêt : ${url}  (Ctrl+C pour arrêter)`)
  if (OPEN) {
    const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`
    exec(cmd)
  }
})
