// Общие помощники интерфейса: безопасные шаблоны, форматирование, иконки, тексты тревог.
const RAW = Symbol('raw')

export const raw = (s) => ({ [RAW]: true, s: String(s) })

export function esc(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}

function render(v) {
  if (v === null || v === undefined || v === false) return ''
  if (Array.isArray(v)) return v.map(render).join('')
  if (typeof v === 'object' && v[RAW]) return v.s
  return esc(v)
}

// Шаблонная строка, которая экранирует всё, кроме результатов другого html``.
export function html(strings, ...values) {
  let out = strings[0]
  values.forEach((v, i) => {
    out += render(v) + strings[i + 1]
  })
  return raw(out)
}

export function mount(el, template) {
  el.innerHTML = template.s
}

// ---------- Форматирование ----------
export function fmt(n, digits = 0) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—'
  return Number(n).toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

// Деньги: крупные суммы в миллионах, чтобы не плодить длинные числа.
export function money(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—'
  return Math.abs(n) >= 1e6 ? `${fmt(n / 1e6, 2)} млн ₸` : `${fmt(n)} ₸`
}

export function dayLabel(iso) {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}`
}

export function monthYear(ym) {
  const [y, m] = ym.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

export function timeShort(iso) {
  return new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Almaty' })
}

// Расход воды: снижение — хорошо (зелёный), рост — повод присмотреться (янтарный).
// Для денег рост — хорошо: higherIsGood красит рост зелёным.
export function delta(pct, higherIsGood = false) {
  if (pct === null || pct === undefined) return raw('')
  if (Math.abs(pct) < 0.05) return html`<span class="delta flat">0,0%</span>`
  const down = pct < 0
  return html`<span class="delta ${down === higherIsGood ? 'up' : 'down'}">${down ? '▼' : '▲'} ${fmt(Math.abs(pct), 1)}%</span>`
}

export const STATUS_TEXT = { normal: 'Норма', notice: 'Внимание', offline: 'Нет связи', abnormal: 'Авария', attention: 'Требует проверки' }
// Давление: подпись всегда рядом с цветом, чтобы статус читался и без различения цветов.
export const PRESSURE_TEXT = { ok: 'норма', watch: 'местами мало', low: 'мало', high: 'высокое' }
export const PRESSURE_HINT = {
  ok: 'Напора хватает до верхнего этажа',
  watch: 'В части домов напора не хватает верхним этажам',
  low: 'Напора не хватает верхним этажам (норма: 10 м и по 4 м на каждый следующий этаж)',
  high: 'Выше 0,55 МПа: растут утечки и износ труб',
}
export function pressureBadge(status, mpa) {
  return html`<span class="pm ${status}" title="${PRESSURE_HINT[status]}"><b class="num">${fmt(mpa, 2)}</b>${status === 'ok' ? '' : html` <small>${PRESSURE_TEXT[status]}</small>`}</span>`
}

export const LEVEL_TEXT = { critical: 'Критичная', general: 'Важная', info: 'Сведения' }

export function alarmTitle(a) {
  if (a.type === 'comm_lost') return 'Нет связи со счётчиком'
  return a.level === 'critical' ? 'Аварийный расход воды' : 'Повышенный расход воды'
}

export function alarmPlace(a) {
  return `${a.complex.name} · ${a.building.name} · кв. ${a.household.no}`
}

// ---------- Иконки ----------
const ICONS = {
  drop: 'M12 3c3.5 4.2 6 7.2 6 10.5A6 6 0 0 1 6 13.5C6 10.2 8.5 7.2 12 3z',
  flow: 'M3 9c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 15c2-2 4-2 6 0s4 2 6 0 4-2 6 0',
  buildings: 'M4 21V7l7-3v17M11 21V11l9 3v7M7 10h1M7 13h1M7 16h1M15 16h1M15 19h1',
  building: 'M6 21V4h12v17M9 8h2M13 8h2M9 12h2M13 12h2M10 21v-4h4v4',
  home: 'M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6',
  gauge: 'M4 17a8 8 0 1 1 16 0M12 17l4-5',
  bell: 'M6 17v-6a6 6 0 0 1 12 0v6l2 2H4l2-2zM10 21h4',
  pipe: 'M3 9h5v6H3zM16 9h5v6h-5zM8 12h8',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  meter: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 12l3-3M8 15h8',
  alert: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01',
  network: 'M12 5v4M12 9H5v4M12 9h7v4M5 13v3M19 13v3M3 19h4M17 19h4M10 19h4',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-1-3-2 .5-1.5-1.5.5-2-3-1-1 2h-2l-1-2-3 1 .5 2L6 8.500 4 8l-1 3 2 1v2l-2 1 1 3 2-.5L7.500 19l-.5 2 3 1 1-2h2l1 2 3-1-.5-2 1.500-1.500 2 .5 1-3-2-1z',
  cube: 'M12 3l8 4.500v9L12 21l-8-4.500v-9zM12 12l8-4.500M12 12v9M12 12L4 7.500',
  coin: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM14.500 9.500c-.5-1-1.500-1.500-2.500-1.500-1.400 0-2.500.8-2.500 2s1 1.700 2.500 2 2.500.8 2.500 2-1.100 2-2.500 2c-1 0-2-.5-2.500-1.500M12 6.500V8M12 16v1.500',
  chart: 'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3',
}

export function icon(name, size = 20) {
  return raw(`<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name] ?? ICONS.info}"/></svg>`)
}

export function chip(name, tone = '') {
  return html`<span class="chip-ico ${tone}">${icon(name)}</span>`
}

export function select(id, options, value, label) {
  return html`<select class="select" id="${id}" ${label ? html`aria-label="${label}"` : ''}>${options.map((o) => html`<option value="${o.value}" ${o.value === value ? raw('selected') : ''}>${o.label}</option>`)}</select>`
}
