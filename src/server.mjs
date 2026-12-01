// HTTP-сервер: REST API платформы и раздача статического сайта из web/.
// Чтение открыто, приём данных (POST /api/ingest/*) только по Bearer-токену.
import http from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { createHash, timingSafeEqual } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { extname, join, normalize, sep } from 'node:path'
import { createDemoHub } from './sample.mjs'
import { generateCity } from './city/generate.mjs'
import { CityStore, DEFAULT_TARIFF, StoreError } from './city/store.mjs'
import { Auth, SESSION_TTL_MS } from './auth.mjs'
import { canRead, canWrite, sectionsFor } from './access.mjs'
import { Eco, ECO_KEYS } from './eco/index.mjs'

const MAX_BODY_BYTES = 1_000_000
const MAX_BATCH = 5000
const HUB_SOURCES = ['gis', 'scada', 'billing', 'lab']
const WEB_ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'web')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
}

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin', // тайлам карты нужен Referer
  'x-frame-options': 'SAMEORIGIN',
  'content-security-policy': "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: https://tile.openstreetmap.org; connect-src 'self'; frame-ancestors 'self'",
}

function decode(part) {
  try {
    return decodeURIComponent(part)
  } catch {
    throw new StoreError('Некорректный адрес', 400)
  }
}

function sendJson(res, status, body, extra = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SECURITY_HEADERS, ...extra })
  res.end(JSON.stringify(body))
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new StoreError('Слишком большое тело запроса', 413))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new StoreError('Некорректный JSON', 400))
      }
    })
    req.on('error', reject)
  })
}

// Хеши одной длины: сравнение не выдаёт длину токена. Префикс Bearer обязателен.
function tokenMatches(header, expected) {
  if (!header?.startsWith('Bearer ')) return false
  const digest = (v) => createHash('sha256').update(v).digest()
  return timingSafeEqual(digest(header.slice(7)), digest(expected))
}

// В ответе об отбраковке не возвращаем сами записи: ответ остаётся маленьким.
function summarize({ accepted, rejected }) {
  return { accepted, rejectedTotal: rejected.length, rejected: rejected.slice(0, 20).map((r, i) => ({ index: i, reason: r.reason })) }
}

function sidFrom(req) {
  return /(?:^|;\s*)sid=([0-9a-f]{64})/.exec(req.headers.cookie ?? '')?.[1]
}

function intParam(value, fallback, { min = 0, max = 500 } = {}) {
  if (value === null || value === undefined || value === '') return fallback
  const n = Number(value)
  if (!Number.isInteger(n) || n < min || n > max) throw new StoreError(`Параметр вне диапазона ${min}–${max}: ${value}`)
  return n
}

async function serveStatic(pathname, res) {
  const relative = pathname === '/' ? 'index.html' : decode(pathname).replace(/^\/+/, '')
  const target = normalize(join(WEB_ROOT, relative))
  if (target !== WEB_ROOT && !target.startsWith(WEB_ROOT + sep)) return sendJson(res, 403, { error: 'Нет доступа' })
  try {
    const info = await stat(target)
    if (!info.isFile()) return sendJson(res, 404, { error: 'Не найдено' })
    const body = await readFile(target)
    res.writeHead(200, {
      'content-type': MIME[extname(target)] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
      ...SECURITY_HEADERS,
    })
    res.end(body)
  } catch {
    sendJson(res, 404, { error: 'Не найдено' })
  }
}

export function createApp({ hub, store, ingestToken, corsOrigin, auth = new Auth(), eco = new Eco(store) } = {}) {
  const withSections = (s) => ({ ...s, sections: sectionsFor(s.role) })
  const cors = corsOrigin ? { 'access-control-allow-origin': corsOrigin } : {}

  const cookie = (req, value, maxAge) =>
    `sid=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`

  async function handleAuth(req, res, action) {
    if (req.method === 'POST' && action === 'login') {
      const body = await readJson(req)
      const token = auth.login(body?.username ?? '', body?.password ?? '', req.socket.remoteAddress)
      return sendJson(res, 200, withSections(auth.session(token)), { 'set-cookie': cookie(req, token, SESSION_TTL_MS / 1000) })
    }
    if (req.method === 'POST' && action === 'logout') {
      auth.logout(sidFrom(req))
      return sendJson(res, 200, { ok: true }, { 'set-cookie': cookie(req, '', 0) })
    }
    if (req.method === 'GET' && action === 'me') {
      const session = auth.session(sidFrom(req))
      return session ? sendJson(res, 200, withSections(session)) : sendJson(res, 401, { error: 'Требуется вход' })
    }
    return sendJson(res, 404, { error: 'Не найдено' })
  }

  async function handleAdmin(req, res, [what, name, sub], session) {
    if (what === 'users' && !name) {
      if (req.method === 'GET') return sendJson(res, 200, auth.listUsers())
      if (req.method === 'POST') {
        const body = await readJson(req)
        const hid = body?.householdId || null
        if (hid && !eco.hasHousehold(hid)) throw new StoreError('Неизвестная квартира', 400)
        auth.createUser(body?.username, body?.password, body?.position, hid)
        auth.record('user_create', { user: session.name, ip: req.socket.remoteAddress, ok: true, detail: body.username })
        return sendJson(res, 201, auth.listUsers())
      }
    }
    if (what === 'users' && name && sub === 'password' && req.method === 'PUT') {
      auth.setPassword(decode(name), (await readJson(req))?.password)
      auth.record('password_set', { user: session.name, ip: req.socket.remoteAddress, ok: true, detail: decode(name) })
      return sendJson(res, 200, { ok: true })
    }
    if (what === 'users' && name && !sub && req.method === 'DELETE') {
      auth.deleteUser(decode(name), session.name)
      auth.record('user_delete', { user: session.name, ip: req.socket.remoteAddress, ok: true, detail: decode(name) })
      return sendJson(res, 200, auth.listUsers())
    }
    if (what === 'tariff' && !name) {
      if (req.method === 'GET') return sendJson(res, 200, store.tariff)
      if (req.method === 'PUT') {
        const body = await readJson(req)
        store.setTariff({ water: body?.water, sewage: body?.sewage })
        auth.record('tariff_set', { user: session.name, ip: req.socket.remoteAddress, ok: true, detail: `${body.water}/${body.sewage}` })
        return sendJson(res, 200, store.tariff)
      }
    }
    return sendJson(res, 404, { error: 'Не найдено' })
  }

  async function handleEco(req, res, [key, id], session) {
    const ip = req.socket.remoteAddress
    if (req.method === 'GET' && !id) return sendJson(res, 200, { ...eco.view(key, { audit: key === 'security' ? auth.auditLog(100) : [], users: key === 'security' || key === 'dictionaries' ? auth.listUsers() : [] }), writable: canWrite(session.role, key) })
    if (!canWrite(session.role, key)) return sendJson(res, 403, { error: 'Нет прав на изменение' })
    const body = await readJson(req)
    if (key === 'orders' && req.method === 'POST' && !id) return sendJson(res, 201, eco.addOrder(body ?? {}))
    if (key === 'orders' && req.method === 'PUT' && id) return sendJson(res, 200, eco.setOrderStatus(decode(id), body?.status))
    if (key === 'tasks' && req.method === 'POST' && !id) return sendJson(res, 201, eco.addTask(body ?? {}))
    if (key === 'tasks' && req.method === 'PUT' && id) return sendJson(res, 200, eco.toggleTask(decode(id), body?.done))
    if (key === 'roadmap' && req.method === 'PUT' && id) {
      const r = eco.setRoadmapDone(Number(id), body?.done)
      auth.record('roadmap_done', { user: session.name, ip, ok: true, detail: `${id}=${r.done}` })
      return sendJson(res, 200, r)
    }
    return sendJson(res, 404, { error: 'Не найдено' })
  }

  async function handleApi(req, res, url) {
    const parts = url.pathname.split('/').filter(Boolean).slice(1) // без «api»
    const q = url.searchParams
    const get = req.method === 'GET'
    const [a, b] = parts

    if (a === 'auth') return handleAuth(req, res, b)
    if (get && a === 'health' && !b) return sendJson(res, 200, { ok: true, demo: true, today: store.today }, cors)
    if (req.method === 'POST' && a === 'ingest' && b) {
      if (!ingestToken) return sendJson(res, 503, { error: 'Приём данных отключён: токен не настроен' })
      if (!tokenMatches(req.headers.authorization, ingestToken)) return sendJson(res, 401, { error: 'Нет доступа' })
      const body = await readJson(req)
      if (!Array.isArray(body)) throw new StoreError('Ожидается JSON-массив записей', 400)
      if (body.length > MAX_BATCH) throw new StoreError(`Не больше ${MAX_BATCH} записей за запрос`, 413)
      if (!body.every((x) => x && typeof x === 'object')) throw new StoreError('Каждая запись должна быть объектом', 400)
      if (b === 'meters') return sendJson(res, 200, summarize(store.applyReadings(body)))
      if (!HUB_SOURCES.includes(b)) throw new StoreError(`Неизвестный источник: ${b}`, 404)
      return sendJson(res, 200, summarize(hub.ingest(b, body)))
    }

    const session = auth.session(sidFrom(req))
    if (!session) return sendJson(res, 401, { error: 'Требуется вход' })
    if (a === 'admin') {
      if (session.role !== 'admin') return sendJson(res, 403, { error: 'Нужны права администратора' })
      return handleAdmin(req, res, parts.slice(1), session)
    }

    if (a === 'portal') {
      if (!get || !session.householdId || !canRead(session.role, 'portal')) return sendJson(res, 403, { error: 'Нет доступа' })
      return sendJson(res, 200, eco.portal(session.householdId))
    }
    if (a === 'eco') {
      if (!ECO_KEYS.includes(b) || b === 'portal') return sendJson(res, 404, { error: 'Раздел не найден' })
      if (!canRead(session.role, b)) return sendJson(res, 403, { error: 'Нет доступа к разделу' })
      return handleEco(req, res, parts.slice(1), session)
    }
    // Каждый маршрут данных открыт ролям, у которых есть хотя бы один из связанных разделов.
    const NEED = { snapshot: ['hydromodel', 'settings'], overview: ['home'], complexes: ['complexes', 'meters', 'alarms', 'balance'], buildings: ['complexes', 'meters', 'alarms', 'balance'], balance: ['balance'], billing: ['billing'], alarms: ['alarms'], statistics: ['stats'], meters: ['meters'] }[a]
    if (!NEED) return sendJson(res, 404, { error: 'Не найдено' }, cors)
    if (!NEED.some((k) => canRead(session.role, k))) return sendJson(res, 403, { error: 'Нет доступа к разделу' })

    if (get && a === 'snapshot' && !b) return sendJson(res, 200, hub.snapshot(), cors)
    if (get && a === 'overview' && !b) return sendJson(res, 200, store.overview(q.get('range') ?? 'today'), cors)
    if (get && a === 'complexes' && !b) return sendJson(res, 200, store.complexList(), cors)
    if (get && a === 'complexes' && b) return sendJson(res, 200, store.complex(decode(b), q.get('range') ?? '7d'), cors)
    if (get && a === 'buildings' && !b) return sendJson(res, 200, store.buildingList(), cors)
    if (get && a === 'buildings' && b) return sendJson(res, 200, store.building(decode(b)), cors)
    if (get && a === 'balance' && !b) return sendJson(res, 200, store.balance(), cors)
    if (get && a === 'billing' && !b) return sendJson(res, 200, store.billing(), cors)
    if (get && a === 'alarms' && !b) return sendJson(res, 200, store.alarms(), cors)
    if (get && a === 'statistics' && !b) return sendJson(res, 200, store.statistics(q.get('range') ?? '30d'), cors)
    if (get && a === 'meters' && !b) {
      const status = q.get('status')
      if (status && !['normal', 'notice', 'offline', 'abnormal'].includes(status)) throw new StoreError(`Неизвестный статус: ${status}`)
      return sendJson(
        res,
        200,
        store.meters({
          status: status || undefined,
          complexId: q.get('complex') || undefined,
          query: q.get('q') || undefined,
          limit: intParam(q.get('limit'), 50, { min: 1, max: 200 }),
          offset: intParam(q.get('offset'), 0, { min: 0, max: 100000 }),
        }),
        cors,
      )
    }

    return sendJson(res, 404, { error: 'Не найдено' }, cors)
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost')
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return await handleApi(req, res, url)
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'Метод не поддерживается' })
      return await serveStatic(url.pathname, res)
    } catch (err) {
      if (err instanceof StoreError) return sendJson(res, err.status, { error: err.message })
      console.error('Необработанная ошибка:', err)
      return sendJson(res, 500, { error: 'Внутренняя ошибка' })
    }
  })
  // Анонимные медленные соединения не держат сокеты минутами.
  server.requestTimeout = 15_000
  server.headersTimeout = 10_000
  server.maxConnections = 500
  return server
}

export function createDemoApp({ tariff, ...options } = {}) {
  return createApp({ hub: createDemoHub(), store: new CityStore(generateCity(), { tariff }), ...options })
}

// Тариф из окружения: положительные числа, иначе сервер не стартует с неверной ценой.
function tariffFromEnv(env) {
  if (env.TARIFF_WATER === undefined && env.TARIFF_SEWAGE === undefined) return undefined
  const water = Number(env.TARIFF_WATER ?? DEFAULT_TARIFF.water)
  const sewage = Number(env.TARIFF_SEWAGE ?? DEFAULT_TARIFF.sewage)
  if (![water, sewage].every((n) => Number.isFinite(n) && n >= 0)) throw new Error('TARIFF_WATER и TARIFF_SEWAGE должны быть числами не меньше нуля')
  return { water, sewage }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT ?? 8080)
  const app = createDemoApp({ auth: new Auth({ adminPassword: process.env.ADMIN_PASSWORD || undefined, userPassword: process.env.USER_PASSWORD || undefined }), ingestToken: process.env.INGEST_TOKEN, corsOrigin: process.env.CORS_ORIGIN, tariff: tariffFromEnv(process.env) })
  app.listen(port, () => console.log(`АлматыСу: http://localhost:${port}`))
}
