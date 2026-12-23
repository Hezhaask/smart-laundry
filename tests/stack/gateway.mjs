// Tiny stand-in for the Supabase API gateway: routes auth, rest and functions to the local processes.
import http from 'node:http'
const routes = [['/auth/v1', 9999], ['/rest/v1', 3001], ['/functions/v1/admin-users', 8101], ['/functions/v1/whatsapp-send', 8102], ['/functions/v1/dispatch', 8103], ['/functions/v1/whatsapp-webhook', 8104]]
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization, apikey, content-type, x-client-info, prefer, range, accept-profile, content-profile, x-supabase-api-version, x-retry-count', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*, content-range' }
http.createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end() }
  const r = routes.find(([p]) => req.url.startsWith(p))
  if (!r) { res.writeHead(404, cors); return res.end() }
  const headers = { ...req.headers, host: 'localhost' }
  if (headers.authorization === 'Bearer ' + headers.apikey && !headers.apikey.includes('.')) delete headers.authorization
  const up = http.request({ port: r[1], host: '127.0.0.1', method: req.method, path: req.url.slice(r[0].length).replace(/^(?!\/)/, '/'), headers }, u => {
    const h = { ...u.headers, ...cors }; res.writeHead(u.statusCode, h); u.pipe(res)
  })
  up.on('error', () => { res.writeHead(503, { ...cors, 'content-type': 'application/json' }); res.end('{"message":"function unavailable"}') })
  req.pipe(up)
}).listen(54321, () => console.log('gateway 54321'))
