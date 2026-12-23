// Serves dist/ with the exact headers and rewrites from vercel.json, so the content security policy is tested too.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const v = JSON.parse(fs.readFileSync('vercel.json')), T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' }
http.createServer((q, s) => {
  const p = new URL(q.url, 'http://x').pathname; let f = path.join('dist', path.normalize(p)); if (p === '/' || !fs.existsSync(f)) { if (!new RegExp('^' + v.rewrites[0].source + '$').test(p) && p !== '/') { s.writeHead(404); return s.end() } f = 'dist/index.html' }
  for (const h of v.headers) if (new RegExp('^' + h.source + '$').test(p)) for (const x of h.headers) if (x.key !== 'Strict-Transport-Security') s.setHeader(x.key, x.value.replace('https://*.supabase.co', 'https://*.supabase.co http://localhost:54321'))
  s.setHeader('content-type', T[path.extname(f)] ?? 'application/octet-stream'); fs.createReadStream(f).pipe(s)
}).listen(4173)
