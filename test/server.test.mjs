import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemoApp } from '../src/server.mjs'

const realFetch = globalThis.fetch

// Обычные тесты работают под администратором: cookie подставляется во все fetch на время теста.
async function withServer(options, fn, { login = true } = {}) {
  const app = createDemoApp(options)
  await new Promise((r) => app.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${app.address().port}`
  try {
    if (login) {
      const res = await realFetch(`${base}/api/auth/login`, { method: 'POST', body: JSON.stringify({ username: 'admin', password: 'admin' }) })
      const sid = res.headers.get('set-cookie').split(';')[0]
      globalThis.fetch = (url, init = {}) => realFetch(url, { ...init, headers: { cookie: sid, ...init.headers } })
    }
    await fn(base)
  } finally {
    globalThis.fetch = realFetch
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

const post = (base, path, body, cookie) =>
  fetch(`${base}${path}`, { method: 'POST', headers: cookie ? { cookie } : {}, body: JSON.stringify(body) })
const sidOf = (res) => res.headers.get('set-cookie').split(';')[0]

test('без входа API закрыт, /api/health и сайт открыты', async () => {
  await withServer({}, async (base) => {
    assert.equal((await fetch(`${base}/api/overview`)).status, 401)
    assert.equal((await fetch(`${base}/api/billing`)).status, 401)
    assert.equal((await fetch(`${base}/api/admin/users`)).status, 401)
    assert.equal((await fetch(`${base}/api/health`)).status, 200)
    assert.equal((await fetch(`${base}/`)).status, 200)
  }, { login: false })
})

test('вход: верный пароль выдаёт cookie HttpOnly, неверный — 401, выход закрывает сессию', async () => {
  await withServer({}, async (base) => {
    assert.equal((await post(base, '/api/auth/login', { username: 'almatysu', password: 'wrong' })).status, 401)
    const ok = await post(base, '/api/auth/login', { username: 'almatysu', password: 'almatysu' })
    assert.equal(ok.status, 200)
    assert.match(ok.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/)
    const cookie = sidOf(ok)
    assert.equal((await fetch(`${base}/api/overview`, { headers: { cookie } })).status, 200)
    assert.equal((await fetch(`${base}/api/auth/me`, { headers: { cookie } })).status, 200)
    await post(base, '/api/auth/logout', {}, cookie)
    assert.equal((await fetch(`${base}/api/overview`, { headers: { cookie } })).status, 401)
  }, { login: false })
})

test('обычный пользователь не попадает в админку, админ попадает', async () => {
  await withServer({}, async (base) => {
    const user = sidOf(await post(base, '/api/auth/login', { username: 'almatysu', password: 'almatysu' }))
    assert.equal((await fetch(`${base}/api/admin/users`, { headers: { cookie: user } })).status, 403)
    assert.equal((await fetch(`${base}/api/admin/tariff`, { method: 'PUT', headers: { cookie: user }, body: '{}' })).status, 403)
    const admin = sidOf(await post(base, '/api/auth/login', { username: 'admin', password: 'admin' }))
    const users = await (await fetch(`${base}/api/admin/users`, { headers: { cookie: admin } })).json()
    assert.deepEqual(users.map((u) => u.name).sort(), ['admin', 'almatysu'])
    assert.ok(users.every((u) => !('hash' in u) && !('password' in u)))
  }, { login: false })
})

test('подбор пароля: после 10 неудач вход блокируется даже с верным паролем', async () => {
  await withServer({}, async (base) => {
    for (let i = 0; i < 10; i++) await post(base, '/api/auth/login', { username: 'admin', password: 'x' + i })
    assert.equal((await post(base, '/api/auth/login', { username: 'admin', password: 'admin' })).status, 429)
  }, { login: false })
})

test('админка: создать пользователя, сменить пароль, удалить; защита от удаления себя', async () => {
  await withServer({}, async (base) => {
    const put = (path, body) => fetch(`${base}${path}`, { method: 'PUT', body: JSON.stringify(body) })
    assert.equal((await post(base, '/api/admin/users', { username: 'ivan', password: 'short', position: 'Сотрудник (полный просмотр)' })).status, 400)
    assert.equal((await post(base, '/api/admin/users', { username: 'ivan', password: 'long-enough-1', position: 'Король' })).status, 400)
    assert.equal((await post(base, '/api/admin/users', { username: 'ivan', password: 'long-enough-1', position: 'Сотрудник (полный просмотр)' })).status, 201)
    assert.equal((await post(base, '/api/admin/users', { username: 'IVAN', password: 'long-enough-1', position: 'Сотрудник (полный просмотр)' })).status, 409)
    const old = sidOf(await realFetch(`${base}/api/auth/login`, { method: 'POST', body: JSON.stringify({ username: 'ivan', password: 'long-enough-1' }) }))
    assert.equal((await put('/api/admin/users/ivan/password', { password: 'another-pass-2' })).status, 200)
    assert.equal((await realFetch(`${base}/api/overview`, { headers: { cookie: old } })).status, 401) // старая сессия закрыта
    assert.equal((await post(base, '/api/auth/login', { username: 'ivan', password: 'another-pass-2' })).status, 200)
    assert.equal((await fetch(`${base}/api/admin/users/admin`, { method: 'DELETE' })).status, 400)
    assert.equal((await fetch(`${base}/api/admin/users/ivan`, { method: 'DELETE' })).status, 200)
  })
})

test('админка: тариф меняет начисления, неверный тариф отклоняется', async () => {
  await withServer({}, async (base) => {
    const put = (body) => fetch(`${base}/api/admin/tariff`, { method: 'PUT', body: JSON.stringify(body) })
    assert.equal((await put({ water: -1, sewage: 5 })).status, 400)
    assert.equal((await put({ water: '10', sewage: 5 })).status, 400)
    assert.equal((await put({ water: 0, sewage: 0 })).status, 400)
    const before = (await (await fetch(`${base}/api/billing`)).json()).periods.today.billed
    assert.equal((await put({ water: 200, sewage: 100 })).status, 200)
    const after = await (await fetch(`${base}/api/billing`)).json()
    assert.equal(after.tariff.total, 300)
    assert.ok(Math.abs(after.periods.today.billed - before * 2) < 5)
  })
})

test('дом: у каждой квартиры есть начисление, сумма сходится с итогом дома', async () => {
  await withServer({}, async (base) => {
    const b = await (await fetch(`${base}/api/buildings/cx-01-b01`)).json()
    assert.ok(b.households.every((h) => Number.isInteger(h.billedToday) && h.billedToday >= 0))
    const sum = b.households.reduce((s, h) => s + h.billedToday, 0)
    assert.ok(Math.abs(sum - b.billing.today) <= b.households.length, `${sum} против ${b.billing.today}`)
    assert.ok(b.billing.d30 > b.billing.today * 20)
  })
})

test('стартовые пароли задаются через настройки: старый admin/admin не входит', async () => {
  const { Auth } = await import('../src/auth.mjs')
  await withServer({ auth: new Auth({ adminPassword: 'Str0ng-start-pass' }) }, async (base) => {
    assert.equal((await post(base, '/api/auth/login', { username: 'admin', password: 'admin' })).status, 401)
    assert.equal((await post(base, '/api/auth/login', { username: 'admin', password: 'Str0ng-start-pass' })).status, 200)
  }, { login: false })
})

test('PWA: манифест и service worker отдаются без входа, иконки на месте', async () => {
  await withServer({}, async (base) => {
    const m = await fetch(`${base}/manifest.webmanifest`)
    assert.match(m.headers.get('content-type'), /manifest\+json/)
    const manifest = await m.json()
    for (const icon of manifest.icons) assert.equal((await fetch(`${base}${icon.src}`)).status, 200)
    assert.match((await fetch(`${base}/sw.js`)).headers.get('content-type'), /javascript/)
  }, { login: false })
})

test('GET /api/balance закрыт входом и отдаёт баланс по комплексам', async () => {
  await withServer({}, async (base) => {
    const b = await (await fetch(`${base}/api/balance`)).json()
    assert.equal(b.complexes.length, 10)
    assert.ok(b.total.nrw > 0)
    assert.match((await realFetch(`${base}/`)).headers.get('content-security-policy'), /tile\.openstreetmap\.org/)
  })
  await withServer({}, async (base) => {
    assert.equal((await fetch(`${base}/api/balance`)).status, 401)
  }, { login: false })
})

// ---------- Экосистема: роли, разделы дорожной карты ----------
async function as(base, position, extra = {}) {
  const admin = (await realFetch(`${base}/api/auth/login`, { method: 'POST', body: JSON.stringify({ username: 'admin', password: 'admin' }) })).headers.get('set-cookie').split(';')[0]
  const username = 'u' + [...position].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 100003, 7) + (extra.householdId ? 'h' : '')
  const made = await realFetch(`${base}/api/admin/users`, { method: 'POST', headers: { cookie: admin }, body: JSON.stringify({ username, password: 'long-enough-1', position, ...extra }) })
  assert.equal(made.status, 201)
  const res = await realFetch(`${base}/api/auth/login`, { method: 'POST', body: JSON.stringify({ username, password: 'long-enough-1' }) })
  return { cookie: res.headers.get('set-cookie').split(';')[0], me: await res.json() }
}

test('должность задаёт роль и список разделов; чужие разделы закрыты на сервере', async () => {
  await withServer({}, async (base) => {
    const hr = await as(base, 'Специалист по кадрам')
    assert.equal(hr.me.role, 'hr')
    assert.deepEqual(hr.me.sections.map((s) => s.key), ['hr', 'edms'])
    const get = (path) => realFetch(`${base}${path}`, { headers: { cookie: hr.cookie } })
    assert.equal((await get('/api/eco/hr')).status, 200)
    assert.equal((await get('/api/eco/accounting')).status, 403)
    assert.equal((await get('/api/billing')).status, 403)
    assert.equal((await get('/api/eco/nope')).status, 404)
  })
})

test('разделы дорожной карты отдают данные; в роадмапе 31 мероприятие', async () => {
  await withServer({}, async (base) => {
    for (const key of ['center', 'roadmap', 'tasks', 'gis', 'scada', 'orders', 'inspector', 'accounting', 'hr', 'edms', 'security', 'dictionaries', 'hydromodel', 'forecast']) {
      const body = await (await fetch(`${base}/api/eco/${key}`)).json()
      assert.ok(body.title && Array.isArray(body.kpis) && Array.isArray(body.tables), key)
    }
    const road = await (await fetch(`${base}/api/eco/roadmap`)).json()
    assert.equal(road.tables[0].rows.length, 31)
    const sec = await (await fetch(`${base}/api/eco/security`)).json()
    assert.ok(sec.tables[0].rows.some((r) => r.event === 'Вход'))
  })
})

test('заявки и задачи: создание, смена статуса, проверка входа; право записи по роли', async () => {
  await withServer({}, async (base) => {
    const send = (method, path, body) => fetch(`${base}${path}`, { method, body: JSON.stringify(body) })
    assert.equal((await send('POST', '/api/eco/orders', { complexId: 'cx-01', type: 'leak', text: '' })).status, 400)
    const o = await (await send('POST', '/api/eco/orders', { complexId: 'cx-01', type: 'leak', text: 'Течь на вводе' })).json()
    assert.equal((await send('PUT', `/api/eco/orders/${o.id}`, { status: 'done' })).status, 200)
    assert.equal((await send('PUT', `/api/eco/orders/${o.id}`, { status: 'bogus' })).status, 400)
    assert.equal((await send('POST', '/api/eco/tasks', { title: 'Подготовить отчёт', due: '2027-01-10' })).status, 201)
    assert.equal((await send('PUT', '/api/eco/roadmap/99', { done: true })).status, 404)
    const fin = await as(base, 'Бухгалтер, экономист')
    assert.equal((await realFetch(`${base}/api/eco/orders`, { headers: { cookie: fin.cookie } })).status, 403)
    const mgr = await as(base, 'Генеральный директор')
    assert.equal((await realFetch(`${base}/api/eco/roadmap/1`, { method: 'PUT', headers: { cookie: mgr.cookie }, body: JSON.stringify({ done: true }) })).status, 200)
    assert.equal((await realFetch(`${base}/api/eco/orders`, { method: 'POST', headers: { cookie: mgr.cookie }, body: '{}' })).status, 403)
  })
})

test('абонент видит только свой кабинет, квартира проверяется при создании', async () => {
  await withServer({}, async (base) => {
    const admin = await fetch(`${base}/api/admin/users`, { method: 'POST', body: JSON.stringify({ username: 'sub0', password: 'long-enough-1', position: 'Абонент', householdId: 'нет' }) })
    assert.equal(admin.status, 400)
    const hid = (await (await fetch(`${base}/api/buildings/cx-01-b01`)).json()).households[0].id
    const sub = await as(base, 'Абонент', { householdId: hid })
    assert.deepEqual(sub.me.sections.map((s) => s.key), ['portal'])
    const portal = await (await realFetch(`${base}/api/portal`, { headers: { cookie: sub.cookie } })).json()
    assert.equal(portal.kpis.length, 4)
    for (const p of ['/api/overview', '/api/billing', '/api/eco/center', '/api/complexes']) assert.equal((await realFetch(`${base}${p}`, { headers: { cookie: sub.cookie } })).status, 403, p)
    assert.equal((await fetch(`${base}/api/portal`)).status, 403)
  })
})
