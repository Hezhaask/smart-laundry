import http from 'node:http'
let n = 0; const calls = []
http.createServer((q, s) => { const c = []; q.on('data', d => c.push(d)); q.on('end', () => {
  const b = Buffer.concat(c), end = (st, o) => { s.writeHead(st, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)) }
  if (q.url === '/_calls') return end(200, calls)
  if (q.headers.authorization !== 'Bearer test-token') return end(401, { error: { code: 190, message: 'bad token' } })
  if (q.url.endsWith('/media')) { calls.push({ media: true, pdf: b.includes('%PDF') }); return end(200, { id: 'media-1' }) }
  const j = JSON.parse(b); calls.push(j)
  if (j.type === 'text' && j.text.body.includes('FAIL')) return end(400, { error: { code: 131047, message: 'Re-engagement message' } })
  end(200, { messages: [{ id: 'wamid.' + Date.now() + ++n }] }) }) }).listen(8200)
