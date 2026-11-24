// Мониторинг дома: разрез по этажам со счётчиками квартир и список квартир.
import { api } from '../api.js'
import { PRESSURE_HINT, money, html, mount, raw, esc, fmt, delta, chip, select, monthYear, STATUS_TEXT } from '../ui.js'
import { barLine } from '../charts.js'
import { sceneDefs, buildingThumb } from '../scene.js'

const LAST_KEY = 'almatysu:last-building'
const STATUS_STYLE = {
  normal: { stroke: '#8cc8f2', fill: '#f4faff' },
  notice: { stroke: '#f2a122', fill: '#fff6e3' },
  offline: { stroke: '#d9413f', fill: '#fdeeea' },
  abnormal: { stroke: '#d9413f', fill: '#fdeeea' },
}

function pipe(d, width = 8) {
  return `<path d="${d}" fill="none" stroke="#c7e4f9" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="#2f9cec" stroke-width="${width - 4}" stroke-linecap="round" stroke-linejoin="round" class="pipe-flow"/>`
}

/** Разрез дома: этажи сверху вниз, стояки по бокам, ввод и главный счётчик снизу. */
function crossSection(b) {
  const { floors, unitsPerFloor: units } = b.info
  const W = 680
  const left = 72
  const right = W - 72
  const core = 58
  const floorH = 74
  const top = 44
  const base = top + floors * floorH
  const H = base + 120
  const mid = W / 2
  const leftCount = Math.ceil(units / 2)
  const rightCount = units - leftCount
  const sideW = (right - left - core) / 2 - 16
  const cellW = Math.min(112, sideW / Math.max(leftCount, rightCount) - 6)

  const byFloor = new Map()
  for (const h of b.households) {
    if (!byFloor.has(h.floor)) byFloor.set(h.floor, [])
    byFloor.get(h.floor).push(h)
  }

  const cells = []
  let feeders = ''
  let labels = ''
  for (let f = floors; f >= 1; f--) {
    const fy = top + (floors - f) * floorH
    const row = (byFloor.get(f) ?? []).sort((x, y) => x.unit - y.unit)
    labels += `<text x="${left - 36}" y="${fy + 38}" text-anchor="middle" class="scene-text" font-size="12" font-weight="800" fill="#5f768b">${f} эт.</text>`
    feeders += `<line x1="${left}" x2="${right}" y1="${fy + floorH}" y2="${fy + floorH}" stroke="#d3e3f0" stroke-width="2"/>`
    const feedY = fy + 66
    feeders += pipe(`M${left - 14} ${feedY} H${mid - core / 2 - 6}`, 6) + pipe(`M${mid + core / 2 + 6} ${feedY} H${right + 14}`, 6)

    row.forEach((h, i) => {
      const onLeft = i < leftCount
      const idx = onLeft ? i : i - leftCount
      const count = onLeft ? leftCount : rightCount
      const sideStart = onLeft ? left + 14 : mid + core / 2 + 14
      const span = sideW + 4
      const x = sideStart + (span - count * (cellW + 6) + 6) / 2 + idx * (cellW + 6)
      const st = STATUS_STYLE[h.status]
      cells.push(`<g class="hot cell" data-hid="${esc(h.id)}" tabindex="0" role="button" aria-label="Квартира ${h.no}: ${esc(fmt(h.todayUse, 2))} м³, ${esc(STATUS_TEXT[h.status])}">
        <rect class="cell-bg" x="${x}" y="${fy + 8}" width="${cellW}" height="52" rx="10" fill="${st.fill}" stroke="${st.stroke}" stroke-width="2"${h.status === 'offline' ? ' stroke-dasharray="5 4"' : ''}/>
        <circle cx="${x + 15}" cy="${fy + 25}" r="8" fill="#fff" stroke="#1b84d6" stroke-width="2"/><circle cx="${x + 15}" cy="${fy + 25}" r="2.800" fill="#1b84d6"/>
        <text x="${x + 29}" y="${fy + 29}" class="scene-text" font-size="13" font-weight="800">${h.no}</text>
        ${h.status === 'normal' ? '' : `<text x="${x + cellW - 8}" y="${fy + 29}" text-anchor="end" class="scene-text" font-size="13" font-weight="800" fill="${st.stroke}">${h.status === 'notice' ? '▲' : '✕'}</text>`}
        <text x="${x + 8}" y="${fy + 50}" class="scene-text" font-size="10.500" font-weight="700" fill="#5f768b">DN${h.dn} · ${esc(fmt(h.todayUse, 2))} м³</text>
      </g>`)
      feeders += `<line x1="${x + 15}" x2="${x + 15}" y1="${fy + 60}" y2="${feedY}" stroke="#2f9cec" stroke-width="2"/>`
    })
  }

  const wall = `<rect x="${left}" y="${top}" width="${right - left}" height="${base - top}" rx="12" fill="#f7fbff" stroke="#b9d5ea" stroke-width="2"/>`
  const roof = `<rect x="${left - 8}" y="${top - 14}" width="${right - left + 16}" height="14" rx="6" fill="#dbe9f5" stroke="#b9d5ea"/>`
  const stairLines = Array.from({ length: floors * 3 }, (_, i) => {
    const y = top + 10 + i * ((base - top - 20) / (floors * 3))
    return `<line x1="${mid - core / 2 + 8}" x2="${mid + core / 2 - 8}" y1="${y}" y2="${y - 6}" stroke="#c4d8e8" stroke-width="2"/>`
  }).join('')
  const stair = `<rect x="${mid - core / 2}" y="${top}" width="${core}" height="${base - top}" fill="#ecf4fa" stroke="#c4d8e8"/>${stairLines}<text x="${mid}" y="${top + 18}" text-anchor="middle" class="scene-text" font-size="10" font-weight="700" fill="#7e94a8">лестница</text>`
  const door = `<rect x="${mid - 20}" y="${base - 34}" width="40" height="34" rx="6" fill="#ffe7b3" stroke="#e8c27a"/>`

  const meterY = base + 70
  const risers =
    pipe(`M${left - 14} ${meterY} V${top + 60}`, 8) + pipe(`M${right + 14} ${meterY} V${top + 60}`, 8) +
    pipe(`M${left - 14} ${meterY} H${mid - 70}`, 10) + pipe(`M${mid + 70} ${meterY} H${right + 14}`, 10) +
    pipe(`M${8} ${meterY} H${left - 14}`, 10)
  const mainMeter = `<rect x="${mid - 80}" y="${meterY - 22}" width="160" height="44" rx="22" fill="#fff" stroke="#8cc8f2" stroke-width="2"/><circle cx="${mid - 54}" cy="${meterY}" r="12" fill="#fff" stroke="#1b84d6" stroke-width="2.500"/><circle cx="${mid - 54}" cy="${meterY}" r="4" fill="#1b84d6"/><text x="${mid - 34}" y="${meterY + 5}" class="scene-text" font-size="13" font-weight="800">Ввод DN${b.info.mainDn}</text>`

  return html`<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Разрез дома ${b.info.name}">${sceneDefs}${raw(wall + roof + stair + door + feeders + risers + cells.join('') + labels + mainMeter)}</svg>`
}

function householdRows(list) {
  if (!list.length) return html`<tr><td colspan="4" class="empty">Ничего не найдено. Проверьте номер квартиры или этаж.</td></tr>`
  return list.map((h) => html`<tr class="link" data-hid="${h.id}" tabindex="0"><td class="num">${h.no}</td><td class="r num">${fmt(h.todayUse, 2)}</td><td class="r num">${fmt(h.billedToday)}</td><td><span class="status ${h.status}">${STATUS_TEXT[h.status]}</span></td></tr>`)
}

function floorView(list, floors) {
  const rows = []
  for (let f = floors; f >= 1; f--) {
    const cells = list.filter((h) => h.floor === f)
    rows.push(html`<div class="floor-row"><span class="fl">${f} эт.</span><div class="floor-cells">${cells.map((h) => html`<button type="button" class="floor-cell ${h.status}" data-hid="${h.id}">${h.no}<small>${fmt(h.todayUse, 2)} м³</small></button>`)}</div></div>`)
  }
  return html`<div class="floor-grid">${rows}</div>`
}

export async function render(el, { id, isCurrent }) {
  let target = id
  if (!target) {
    try {
      target = localStorage.getItem(LAST_KEY)
    } catch {
      target = null
    }
  }
  const all = await api('/buildings')
  if (!target || !all.some((x) => x.id === target)) target = all[0].id
  const b = await api(`/buildings/${target}`)
  if (!isCurrent()) return
  try {
    localStorage.setItem(LAST_KEY, target)
  } catch {
    /* не критично */
  }

  const complexes = [...new Map(all.map((x) => [x.complexId, x.complexName]))].map(([value, label]) => ({ value, label }))
  const t = b.today
  const ms = b.meterStatus
  let tab = 'list'
  let query = ''
  let floorFilter = ''
  let selected = null

  const visible = () => b.households.filter((h) => (!query || String(h.no).includes(query)) && (!floorFilter || String(h.floor) === floorFilter))

  mount(el, html`
    <h1 class="sr-only">${b.info.complex.name}, ${b.info.name}: квартиры и потребление</h1>
    <nav class="crumbs" aria-label="Путь">
      <a href="#/">Главная</a><span class="sep">›</span><span>Мониторинг воды</span><span class="sep">›</span><a href="#/complex/${b.info.complex.id}">${b.info.complex.name}</a><span class="sep">›</span><b>${b.info.name}</b>
      <span class="spacer"></span>
      <label for="bx-complex">Комплекс</label>${select('bx-complex', complexes, b.info.complex.id)}
      <label for="bx-building">Дом</label>${select('bx-building', b.siblings.map((x) => ({ value: x.id, label: x.name })), target)}
    </nav>

    <div class="grid-building">
      <div class="stack">
        <section class="card">
          <div class="card-head"><h2>${chip('building', 'violet')} О доме</h2></div>
          <div class="thumb">${buildingThumb(b.info.floors)}</div>
          <dl class="info-list">
            <div><dt>Комплекс</dt><dd>${b.info.complex.name}</dd></div>
            <div><dt>Дом</dt><dd>${b.info.name}</dd></div>
            <div><dt>Этажей</dt><dd class="num">${b.info.floors}</dd></div>
            <div><dt>Квартир</dt><dd class="num">${b.info.households}</dd></div>
            <div><dt>Ввод</dt><dd>DN${b.info.mainDn}</dd></div>
            <div><dt>Сдан</dt><dd>${monthYear(b.info.commissioned)}</dd></div>
          </dl>
        </section>
        <section class="card">
          <div class="card-head"><h2>${chip('drop')} Вода за сутки</h2></div>
          <div class="list-rows">
            <div class="row-item"><div class="grow"><div class="t">Всего</div><div class="v num">${fmt(t.total, 1)} <small>м³</small></div></div>${delta(t.totalChangePct)}</div>
            <div class="row-item"><div class="grow"><div class="t">На квартиру</div><div class="v num">${fmt(t.avgPerHousehold, 2)} <small>м³</small></div></div>${delta(t.avgPerHouseholdChangePct)}</div>
            <div class="row-item"><div class="grow"><div class="t">Пиковый расход</div><div class="v num">${fmt(t.peakFlow, 2)} <small>м³/ч</small></div></div></div>
            <div class="row-item"><div class="grow"><div class="t">Минимальный расход</div><div class="v num">${fmt(t.minFlow, 2)} <small>м³/ч</small></div></div></div>
          </div>
        </section>
        <section class="card">
          <div class="card-head"><h2>${chip('chart', 'teal')} За 7 дней</h2></div>
          ${barLine({ days: b.trend.days, bars: b.trend.use, barName: 'м³', barDigits: 1, height: 190, width: 310 })}
        </section>
      </div>

      <section class="card map-card" aria-label="Разрез дома">
        <div class="kpis kpis-4">
          <div class="kpi">${chip('home', 'coral')}<div><div class="label">Квартир</div><div class="value num">${b.info.households}</div></div></div>
          <div class="kpi">${chip('drop')}<div><div class="label">За сутки</div><div class="value num">${fmt(t.total, 1)}<small>м³</small></div></div></div>
          <div class="kpi">${chip('flow', 'teal')}<div><div class="label">Пик</div><div class="value num">${fmt(t.peakFlow, 2)}<small>м³/ч</small></div></div></div>
          <div class="kpi">${chip('gauge', 'violet')}<div><div class="label">Давление</div><div class="value num">${fmt(t.pressureMpa, 2)}<small>МПа</small></div><div class="kpi-sub" title="${PRESSURE_HINT[t.pressureStatus]}">${t.pressureStatus === 'ok' ? 'норма' : t.pressureStatus === 'low' ? 'мало' : 'высокое'}, нужно ${fmt(t.requiredMpa, 2)}</div></div></div>
        </div>
        ${crossSection(b)}
        <div class="map-note"><span><i class="dot" style="background:#8cc8f2"></i>Норма</span><span><i class="dot" style="background:#f2a122"></i>Повышенный расход</span><span><i class="dot" style="background:#d9413f"></i>Нет связи или авария</span><span>Нажмите на квартиру, чтобы найти её в списке</span></div>
      </section>

      <section class="card" aria-label="Квартиры">
        <div class="tabs" role="tablist" aria-label="Вид списка квартир"><button role="tab" id="tab-list" aria-selected="true" aria-controls="list-box">Список</button><button role="tab" id="tab-floors" aria-selected="false" aria-controls="list-box" tabindex="-1">По этажам</button></div>
        <div class="toolbar">
          <input class="input grow" id="q" type="search" inputmode="numeric" placeholder="Номер квартиры" aria-label="Поиск по номеру квартиры" style="min-width:0">
          ${select('floor', [{ value: '', label: 'Все этажи' }, ...Array.from({ length: b.info.floors }, (_, i) => ({ value: String(i + 1), label: `${i + 1} этаж` }))], '')}
        </div>
        <div id="list-box" role="tabpanel" aria-live="polite"></div>
        <p class="hint" style="margin-top:10px">Счётчики: онлайн ${ms.online} · нет связи ${ms.offline} · авария ${ms.abnormal}</p>
      </section>
    </div>`)

  const box = el.querySelector('#list-box')
  const paint = () => {
    const list = visible()
    mount(box, tab === 'list'
      ? html`<div class="table-wrap tbl-scroll"><table class="tbl"><thead><tr><th>Квартира</th><th class="r">Сегодня, м³</th><th class="r">Начислено, ₸</th><th>Состояние</th></tr></thead><tbody>${householdRows(list)}</tbody>${list.length ? html`<tfoot><tr><td>Итого</td><td class="r num">${fmt(list.reduce((s, h) => s + h.todayUse, 0), 2)}</td><td class="r num">${fmt(list.reduce((s, h) => s + h.billedToday, 0))}</td><td></td></tr></tfoot>` : ''}</table></div><p class="hint">Начисление: расход × тариф ${fmt(b.billing.rate)} ₸ за м³. По дому: ${money(b.billing.today)} за сутки, ${money(b.billing.d30)} за 30 дней.</p>`
      : floorView(list, b.info.floors))
    highlight()
  }
  function highlight(scroll = false) {
    el.querySelectorAll('[data-hid]').forEach((n) => {
      const on = n.dataset.hid === selected
      n.classList.toggle('sel', on)
      if (n.classList.contains('cell')) {
        const bg = n.querySelector('.cell-bg')
        bg.setAttribute('stroke-width', on ? '4' : '2')
      }
      if (on && scroll && n.tagName === 'TR') n.scrollIntoView({ block: 'nearest' })
    })
  }
  const pick = (hid) => {
    selected = hid
    const h = b.households.find((x) => x.id === hid)
    if (h && (query || floorFilter) && !visible().includes(h)) {
      query = ''
      floorFilter = ''
      el.querySelector('#q').value = ''
      el.querySelector('#floor').value = ''
      paint()
    }
    highlight(true)
  }

  paint()

  el.querySelector('#q').addEventListener('input', (e) => {
    query = e.target.value.trim()
    paint()
  })
  el.querySelector('#floor').addEventListener('change', (e) => {
    floorFilter = e.target.value
    paint()
  })
  const setTab = (next) => {
    tab = next
    el.querySelector('#tab-list').setAttribute('aria-selected', String(next === 'list'))
    el.querySelector('#tab-floors').setAttribute('aria-selected', String(next === 'floors'))
    el.querySelector('#tab-list').tabIndex = next === 'list' ? 0 : -1
    el.querySelector('#tab-floors').tabIndex = next === 'floors' ? 0 : -1
    paint()
  }
  el.querySelector('#tab-list').addEventListener('click', () => setTab('list'))
  el.querySelector('#tab-floors').addEventListener('click', () => setTab('floors'))
  el.querySelector('[role=tablist]').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const next = e.key === 'ArrowLeft' || e.key === 'Home' ? 'list' : 'floors'
    setTab(next)
    el.querySelector(next === 'list' ? '#tab-list' : '#tab-floors').focus()
  })
  el.addEventListener('click', (e) => {
    const n = e.target.closest('[data-hid]')
    if (n) pick(n.dataset.hid)
  })
  el.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-hid]')) {
      e.preventDefault()
      pick(e.target.dataset.hid)
    }
  })
  el.querySelector('#bx-complex').addEventListener('change', async (e) => {
    const first = all.find((x) => x.complexId === e.target.value)
    if (first) location.hash = `#/building/${first.id}`
  })
  el.querySelector('#bx-building').addEventListener('change', (e) => {
    location.hash = `#/building/${e.target.value}`
  })
}
