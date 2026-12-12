// Test icin minimal Nostr rolesi (NIP-01 + NIP-42). Kullanim:
//   node role.mjs 7777          -> serbest
//   node role.mjs 7778 kimlik   -> 1059 okumak icin AUTH ister
import { WebSocketServer } from 'ws'
import { verifyEvent } from 'nostr-tools/pure'
import { randomBytes } from 'node:crypto'

const port = Number(process.argv[2] || 7777)
const kimlikIste = process.argv[3] === 'kimlik'
const olaylar = new Map()
const abonelikler = new Set()       // {ws, id, filtreler}

function uyuyor(e, f) {
  if (f.ids && !f.ids.includes(e.id)) return false
  if (f.authors && !f.authors.includes(e.pubkey)) return false
  if (f.kinds && !f.kinds.includes(e.kind)) return false
  if (f.since != null && e.created_at < f.since) return false
  if (f.until != null && e.created_at > f.until) return false
  for (const k of Object.keys(f)) {
    if (k[0] === '#') {
      const ad = k.slice(1)
      const degerler = e.tags.filter(t => t[0] === ad).map(t => t[1])
      if (!f[k].some(v => degerler.includes(v))) return false
    }
  }
  return true
}

const wss = new WebSocketServer({ port })
wss.on('connection', ws => {
  ws.meydan = randomBytes(8).toString('hex')
  ws.kimlikler = new Set()
  if (kimlikIste) ws.send(JSON.stringify(['AUTH', ws.meydan]))
  ws.on('message', ham => {
    let m
    try { m = JSON.parse(ham) } catch { return }
    const tur = m[0]
    if (tur === 'EVENT') {
      const e = m[1]
      if (!verifyEvent(e)) return ws.send(JSON.stringify(['OK', e.id, false, 'invalid: bad signature']))
      if (!olaylar.has(e.id)) {
        olaylar.set(e.id, e)
        for (const a of abonelikler)
          if (a.filtreler.some(f => uyuyor(e, f)) && a.ws.readyState === 1)
            a.ws.send(JSON.stringify(['EVENT', a.id, e]))
      }
      ws.send(JSON.stringify(['OK', e.id, true, '']))
    } else if (tur === 'REQ') {
      const id = m[1], filtreler = m.slice(2)
      if (kimlikIste) {
        const korumali = filtreler.some(f => (f.kinds || []).includes(1059))
        const istenen = filtreler.flatMap(f => f['#p'] || [])
        if (korumali && !istenen.every(p => ws.kimlikler.has(p))) {
          return ws.send(JSON.stringify(['CLOSED', id, 'auth-required: 1059 sadece alicisina']))
        }
      }
      for (const a of abonelikler) if (a.ws === ws && a.id === id) abonelikler.delete(a)
      abonelikler.add({ ws, id, filtreler })
      let uyan = [...olaylar.values()].filter(e => filtreler.some(f => uyuyor(e, f)))
      uyan.sort((a, b) => b.created_at - a.created_at)
      const sinir = Math.min(...filtreler.map(f => f.limit ?? 1e9))
      uyan = uyan.slice(0, sinir)
      for (const e of uyan) ws.send(JSON.stringify(['EVENT', id, e]))
      ws.send(JSON.stringify(['EOSE', id]))
    } else if (tur === 'CLOSE') {
      for (const a of abonelikler) if (a.ws === ws && a.id === m[1]) abonelikler.delete(a)
    } else if (tur === 'AUTH') {
      const e = m[1]
      const ch = (e.tags.find(t => t[0] === 'challenge') || [])[1]
      if (e.kind === 22242 && verifyEvent(e) && ch === ws.meydan) {
        ws.kimlikler.add(e.pubkey)
        ws.send(JSON.stringify(['OK', e.id, true, '']))
      } else ws.send(JSON.stringify(['OK', e.id, false, 'auth-required: gecersiz']))
    }
  })
  ws.on('close', () => { for (const a of abonelikler) if (a.ws === ws) abonelikler.delete(a) })
})
console.log(`role hazir: ws://localhost:${port}${kimlikIste ? ' (kimlik istiyor)' : ''}`)
