// Вход в систему: пользователи, сессии в памяти, защита от подбора пароля.
// shortcut: пользователи и сессии живут в памяти и пропадают при перезапуске; для продакшена нужна база и внешний вход (SSO).
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { StoreError } from './city/store.mjs'
import { roleForPosition, POSITIONS } from './access.mjs'

export const SESSION_TTL_MS = 8 * 60 * 60 * 1000
const MAX_FAILS = 10
const FAIL_WINDOW_MS = 10 * 60 * 1000
const NAME_RE = /^[a-z0-9_.-]{3,32}$/
const AUDIT_MAX = 500
const DUMMY_SALT = randomBytes(16)

const hash = (password, salt) => scryptSync(password, salt, 32)

function checkPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new StoreError('Пароль должен быть от 8 до 128 символов', 400)
  }
}

export class Auth {
  #users = new Map() // имя -> { salt, hash, role, createdAt }
  #sessions = new Map() // токен -> { name, role, exp }
  #fails = new Map() // ip -> { count, since }
  #now
  #audit = [] // новые события в начале

  constructor({ now = () => Date.now(), adminPassword = 'admin', userPassword = 'almatysu' } = {}) {
    this.#now = now
    // Стартовые учётные записи. На публичном сервере задайте ADMIN_PASSWORD и USER_PASSWORD.
    this.#put('almatysu', userPassword, 'Сотрудник (полный просмотр)')
    this.#put('admin', adminPassword, 'Администратор системы')
  }

  #put(name, password, position, householdId = null) {
    const salt = randomBytes(16)
    this.#users.set(name, { salt, hash: hash(password, salt), position, role: roleForPosition(position), householdId, createdAt: new Date(this.#now()).toISOString() })
  }

  // Журнал событий безопасности: входы, выходы, изменения пользователей и настроек.
  record(event, { user = '', ip = '', ok = true, detail = '' } = {}) {
    this.#audit.unshift({ ts: new Date(this.#now()).toISOString(), event, user, ip, ok, detail })
    if (this.#audit.length > AUDIT_MAX) this.#audit.length = AUDIT_MAX
  }

  auditLog(limit = 100) {
    return this.#audit.slice(0, limit)
  }

  #dropSessions(name) {
    for (const [t, s] of this.#sessions) if (s.name === name) this.#sessions.delete(t)
  }

  login(username, password, ip = '') {
    const rec = this.#fails.get(ip)
    if (rec && this.#now() - rec.since > FAIL_WINDOW_MS) this.#fails.delete(ip)
    if ((this.#fails.get(ip)?.count ?? 0) >= MAX_FAILS) throw new StoreError('Слишком много попыток. Подождите несколько минут.', 429)

    const name = String(username).trim().toLowerCase()
    const user = this.#users.get(name)
    // Хеш считается и для неизвестного имени, чтобы время ответа не выдавало, есть ли такой пользователь.
    const actual = hash(String(password), user?.salt ?? DUMMY_SALT)
    if (!user || !timingSafeEqual(actual, user.hash)) {
      const f = this.#fails.get(ip) ?? { count: 0, since: this.#now() }
      f.count += 1
      this.#fails.set(ip, f)
      this.record('Вход', { user: name, ip, ok: false, detail: 'неверный пароль' })
      throw new StoreError('Неверный логин или пароль', 401)
    }
    this.#fails.delete(ip)
    const token = randomBytes(32).toString('hex')
    this.#sessions.set(token, { name, role: user.role, position: user.position, householdId: user.householdId, exp: this.#now() + SESSION_TTL_MS })
    this.record('Вход', { user: name, ip })
    return token
  }

  session(token) {
    const s = token && this.#sessions.get(token)
    if (!s) return null
    if (s.exp < this.#now()) {
      this.#sessions.delete(token)
      return null
    }
    return { name: s.name, role: s.role, position: s.position, householdId: s.householdId }
  }

  logout(token) {
    const s = this.#sessions.get(token)
    if (s) this.record('Выход', { user: s.name })
    this.#sessions.delete(token)
  }

  listUsers() {
    return [...this.#users].map(([name, u]) => ({ name, position: u.position, role: u.role, householdId: u.householdId, createdAt: u.createdAt }))
  }

  createUser(username, password, position, householdId = null) {
    const name = String(username ?? '').trim().toLowerCase()
    if (!NAME_RE.test(name)) throw new StoreError('Логин: 3–32 символа, латиница, цифры, точка, дефис, подчёркивание', 400)
    if (!roleForPosition(position)) throw new StoreError(`Должность: одна из ${POSITIONS.length} в списке`, 400)
    checkPassword(password)
    if (this.#users.has(name)) throw new StoreError('Такой пользователь уже есть', 409)
    this.#put(name, password, position, householdId)
  }

  setPassword(username, password) {
    const name = String(username).toLowerCase()
    if (!this.#users.has(name)) throw new StoreError('Пользователь не найден', 404)
    checkPassword(password)
    const u = this.#users.get(name)
    this.#put(name, password, u.position, u.householdId)
    this.#dropSessions(name)
  }

  deleteUser(username, actingName) {
    const name = String(username).toLowerCase()
    const user = this.#users.get(name)
    if (!user) throw new StoreError('Пользователь не найден', 404)
    if (name === actingName) throw new StoreError('Нельзя удалить самого себя', 400)
    if (user.role === 'admin' && this.listUsers().filter((u) => u.role === 'admin').length < 2) throw new StoreError('Нельзя удалить последнего администратора', 400)
    this.#users.delete(name)
    this.#dropSessions(name)
  }
}
