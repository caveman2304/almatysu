// Точка входа: меню, маршрутизация по hash, загрузка экранов и часы.
import { html, mount, icon } from './ui.js'
import { send } from './api.js'

// Меню строится из session.sections (их выдаёт сервер по должности), экраны — модули в views/.
const ROUTES = [
  { re: /^#\/?$/, view: 'home' },
  { re: /^#\/complex(?:\/([\w-]+))?$/, view: 'complex' },
  { re: /^#\/building(?:\/([\w-]+))?$/, view: 'building' },
  { re: /^#\/billing$/, view: 'billing' },
  { re: /^#\/balance$/, view: 'balance' },
  { re: /^#\/stats$/, view: 'stats' },
  { re: /^#\/meters$/, view: 'meters' },
  { re: /^#\/alarms$/, view: 'alarms' },
  { re: /^#\/underground$/, view: 'underground' },
  { re: /^#\/settings$/, view: 'settings' },
  { re: /^#\/admin$/, view: 'admin' },
  { re: /^#\/m\/(\w+)$/, view: 'module' },
  { re: /^#\/(hydromodel|forecast|dictionaries|portal)$/, view: 'module' },
]

const viewEl = document.getElementById('view')
const navEl = document.getElementById('nav')
let renderToken = 0
let cleanup = null
let session = null // { name, role } или null, пока не вошли

function paintNav(hash) {
  document.body.classList.toggle('no-nav', !session)
  const items = session?.sections ?? []
  const groups = [...new Set(items.map((i) => i.group))]
  const here = (i) => (i.href === '#/' ? /^#\/?$/.test(hash) : hash === i.href || hash.startsWith(`${i.href}/`))
  mount(navEl, html`${groups.map((g) => html`<span class="nav-group">${g}</span>${items.filter((i) => i.group === g).map((i) => html`<a href="${i.href}" ${here(i) ? html`aria-current="page"` : ''}>${i.title}</a>`)}`)}`)
  navEl.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
}

function showState(kind, message) {
  mount(viewEl, html`<div class="card state ${kind}" role="${kind === 'error' ? 'alert' : 'status'}">${message}${kind === 'error' ? html`<p style="margin-top:12px"><button class="btn primary" id="retry">${icon('refresh', 16)} Повторить</button></p>` : ''}</div>`)
  document.getElementById('retry')?.addEventListener('click', () => location.reload())
}

function paintWho() {
  document.getElementById('who').hidden = !session
  document.getElementById('who-name').textContent = session?.name ?? ''
}

async function route() {
  const hash = location.hash || '#/'
  const token = ++renderToken
  if (cleanup) {
    cleanup()
    cleanup = null
  }
  paintNav(hash)
  paintWho()
  if (!session) {
    const { renderLogin } = await import('./views/login.js')
    const host = document.createElement('div')
    renderLogin(host, (s) => {
      session = s
      route()
    })
    if (token === renderToken) viewEl.replaceChildren(host)
    return
  }

  const match = ROUTES.map((r) => ({ r, m: hash.match(r.re) })).find((x) => x.m)
  if (!match) {
    showState('error', 'Такой страницы нет.')
    return
  }
  // Не даём открыть раздел, которого нет в меню роли (сервер всё равно ответит 403).
  const section = session.sections.find((i) => i.href === hash.replace(/^(#\/(?:complex|building))\/.*/, '$1'))
  if (!section && !/^#\/(building|complex)/.test(hash)) {
    location.hash = session.sections[0]?.href ?? '#/'
    return
  }

  mount(viewEl, html`<div class="skeleton" style="height:320px" aria-label="Загрузка"></div>`)
  try {
    const mod = await import(`./views/${match.r.view}.js`)
    const host = document.createElement('div') // слушатели экрана умирают вместе с host
    const result = await mod.render(host, { id: match.m[1] ?? null, key: match.m[1] ?? null, isCurrent: () => token === renderToken, session })
    if (token !== renderToken) {
      result?.cleanup?.()
      return
    }
    viewEl.replaceChildren(host)
    cleanup = result?.cleanup ?? null
    viewEl.focus({ preventScroll: true })
    window.scrollTo({ top: 0 })
  } catch (err) {
    if (token !== renderToken) return
    console.error(err)
    showState('error', err?.message ?? 'Не удалось загрузить страницу.')
  }
}

function tickClock() {
  const now = new Date()
  document.getElementById('clock-time').textContent = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Almaty' })
  document.getElementById('clock-date').textContent = now.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'Asia/Almaty' })
}

window.addEventListener('hashchange', route)
window.addEventListener('auth:expired', () => {
  session = null
  route()
})
document.getElementById('logout').addEventListener('click', async () => {
  await send('POST', '/auth/logout').catch(() => {})
  session = null
  location.hash = '#/'
  route()
})
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {}) // без HTTPS не работает, сайт при этом остаётся рабочим
tickClock()
setInterval(tickClock, 15_000)
// Узнаём, есть ли живая сессия, и только потом рисуем экран.
fetch('/api/auth/me').then(
  (r) => Promise.resolve(r.ok ? r.json() : null).then((s) => {
    session = s
    route()
  }),
  () => showState('error', 'Нет связи с сервером. Проверьте подключение.'), // не путаем отсутствие сети с выходом из системы
)

// Боковое меню: скрывается и раскрывается, выбор запоминается; на узком экране по умолчанию скрыто и закрывается после перехода.
const narrow = matchMedia('(max-width: 900px)')
const sideBtn = document.getElementById('side-toggle')
const setSide = (open, save = true) => {
  document.body.classList.toggle('side-hidden', !open)
  sideBtn.setAttribute('aria-expanded', String(open))
  if (save) try { localStorage.setItem('side', open ? '1' : '0') } catch {}
}
let saved = null
try { saved = localStorage.getItem('side') } catch {}
setSide(narrow.matches ? false : saved !== '0', false)
sideBtn.addEventListener('click', () => setSide(document.body.classList.contains('side-hidden')))
window.addEventListener('hashchange', () => narrow.matches && setSide(false, false))
