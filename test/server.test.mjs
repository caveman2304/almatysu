import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemoApp } from '../src/server.mjs'

async function withServer(options, fn) {
  const app = createDemoApp(options)
  await new Promise((r) => app.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${app.address().port}`
  try {
    await fn(base)
  } finally {
    await new Promise((r) => app.close(r))
  }
}

test('GET /api/snapshot отдаёт объединённые данные хаба', async () => {
  await withServer({}, async (base) => {
    const body = await (await fetch(`${base}/api/snapshot`)).json()
    assert.ok(body.assets.length >= 9)
  })
})

test('GET /api/overview, /complexes/:id, /buildings/:id', async () => {
  await withServer({}, async (base) => {
    const overview = await (await fetch(`${base}/api/overview`)).json()
    assert.equal(overview.kpis.complexes, 10)
    const cx = await (await fetch(`${base}/api/complexes/cx-03`)).json()
    assert.equal(cx.info.name, 'Комплекс 03')
    const b = await (await fetch(`${base}/api/buildings/cx-03-b03`)).json()
    assert.equal(b.households.length, b.info.floors * b.info.unitsPerFloor)
  })
})

test('неизвестные объекты и параметры дают 404 и 400', async () => {
  await withServer({}, async (base) => {
    assert.equal((await fetch(`${base}/api/complexes/nope`)).status, 404)
    assert.equal((await fetch(`${base}/api/buildings/nope`)).status, 404)
    assert.equal((await fetch(`${base}/api/overview?range=year`)).status, 400)
    assert.equal((await fetch(`${base}/api/meters?status=boom`)).status, 400)
    assert.equal((await fetch(`${base}/api/meters?limit=9999`)).status, 400)
    assert.equal((await fetch(`${base}/api/nothing`)).status, 404)
  })
})

test('GET /api/meters фильтрует и делит на страницы', async () => {
  await withServer({}, async (base) => {
    const page = await (await fetch(`${base}/api/meters?limit=5&complex=cx-01`)).json()
    assert.equal(page.items.length, 5)
    assert.ok(page.items.every((m) => m.complex.id === 'cx-01'))
    assert.ok(page.total > 5)
  })
})

test('сайт отдаётся статикой, выход за каталог запрещён', async () => {
  await withServer({}, async (base) => {
    const res = await fetch(`${base}/`)
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type'), /text\/html/)
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
    const raw = await new Promise((resolve, reject) => {
      import('node:http').then(({ default: http }) => {
        const url = new URL(base)
        http.get({ host: url.hostname, port: url.port, path: '/../package.json' }, (r) => resolve(r.statusCode)).on('error', reject)
      })
    })
    assert.ok([403, 404].includes(raw))
    assert.equal((await fetch(`${base}/%2e%2e/package.json`)).status === 200, false)
  })
})

test('ingest без настроенного токена отключён', async () => {
  await withServer({}, async (base) => {
    assert.equal((await fetch(`${base}/api/ingest/meters`, { method: 'POST', body: '[]' })).status, 503)
  })
})

test('ingest требует верный токен', async () => {
  await withServer({ ingestToken: 'secret-token' }, async (base) => {
    const bad = await fetch(`${base}/api/ingest/meters`, { method: 'POST', headers: { authorization: 'Bearer wrong' }, body: '[]' })
    assert.equal(bad.status, 401)
  })
})

test('ingest счётчиков меняет показание дома и отбраковывает мусор', async () => {
  await withServer({ ingestToken: 'secret-token' }, async (base) => {
    const before = await (await fetch(`${base}/api/buildings/cx-01-b01`)).json()
    const target = before.households[0]
    const res = await fetch(`${base}/api/ingest/meters`, {
      method: 'POST',
      headers: { authorization: 'Bearer secret-token' },
      body: JSON.stringify([
        { meterId: target.id, m3: 0.5 },
        { meterId: 'нет-такого', m3: 1 },
        { meterId: target.id, m3: 'abc' },
      ]),
    })
    const out = await res.json()
    assert.equal(out.accepted, 1)
    assert.equal(out.rejected.length, 2)
    const after = await (await fetch(`${base}/api/buildings/cx-01-b01`)).json()
    assert.equal(after.households[0].todayUse, 0.5)
  })
})

test('ingest SCADA по-прежнему идёт в хаб', async () => {
  await withServer({ ingestToken: 't' }, async (base) => {
    const res = await fetch(`${base}/api/ingest/scada`, {
      method: 'POST',
      headers: { authorization: 'Bearer t' },
      body: JSON.stringify([{ tag: 'PT-01.PRESS', value: 4.5, unit: 'bar', time: '2026-11-19T05:00:00Z' }]),
    })
    assert.equal((await res.json()).accepted, 1)
  })
})

test('ingest отклоняет не-массив, битый JSON и неизвестный источник', async () => {
  await withServer({ ingestToken: 't' }, async (base) => {
    const h = { authorization: 'Bearer t' }
    assert.equal((await fetch(`${base}/api/ingest/meters`, { method: 'POST', headers: h, body: '{}' })).status, 400)
    assert.equal((await fetch(`${base}/api/ingest/meters`, { method: 'POST', headers: h, body: '{' })).status, 400)
    assert.equal((await fetch(`${base}/api/ingest/unknown`, { method: 'POST', headers: h, body: '[]' })).status, 404)
  })
})

test('ingest: null вместо показания и лишние записи отклоняются, токен нужен с префиксом Bearer', async () => {
  await withServer({ ingestToken: 'tok' }, async (base) => {
    const post = (path, body, auth = 'Bearer tok') =>
      fetch(`${base}/api/ingest/${path}`, { method: 'POST', headers: { authorization: auth }, body: JSON.stringify(body) })
    const id = (await (await fetch(`${base}/api/buildings/cx-01-b01`)).json()).households[0].id
    const out = await (await post('meters', [{ meterId: id, m3: null }])).json()
    assert.equal(out.accepted, 0)
    assert.equal(out.rejectedTotal, 1)
    assert.equal((await post('meters', Array.from({ length: 5001 }, () => ({})))).status, 413)
    assert.equal((await post('scada', [null])).status, 400)
    assert.equal((await post('meters', [], 'tok')).status, 401)
  })
})

test('битый URL-адрес даёт 400, а не 500', async () => {
  await withServer({}, async (base) => {
    assert.equal((await fetch(`${base}/api/complexes/%`)).status, 400)
  })
})

test('GET /api/billing отдаёт периоды, график и комплексы; тариф берётся из настроек', async () => {
  await withServer({ tariff: { water: 80, sewage: 20 } }, async (base) => {
    const b = await (await fetch(`${base}/api/billing`)).json()
    assert.equal(b.tariff.total, 100)
    assert.equal(b.byComplex['7d'].length, 10)
    assert.ok(b.periods.today.billed > 0)
  })
})
