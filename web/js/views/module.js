// Универсальный экран раздела Экосистемы: показатели, таблицы, сроки дорожной карты и формы по данным /api/eco/:key.
import { api, send } from '../api.js'
import { html, mount, chip, timeShort, raw, fmt, pressureBadge } from '../ui.js'
import { mountGeoMap, markerText } from '../geomap.js'

const TONE = { ok: 'ok', bad: 'critical', warn: 'general', info: 'info', muted: 'muted' }
const tag = (text, tone) => html`<span class="badge ${TONE[tone] ?? 'info'}">${text}</span>`

function cell(c, row) {
  const v = row[c.key]
  if (c.align === 'tag') return tag(v, row.tone)
  if (c.align === 'time') return v ? timeShort(v) : '—'
  return v ?? '—'
}

function actionCell(t, row) {
  const a = t.action
  if (!a) return ''
  const id = row[a.idKey]
  if (a.options) return html`<select data-act="${a.kind}" data-id="${id}" aria-label="Статус">${Object.entries(a.options).map(([k, l]) => html`<option value="${k}" ${row[a.value] === k ? raw('selected') : ''}>${l}</option>`)}</select>`
  return html`<input type="checkbox" data-act="${a.kind}" data-id="${id}" ${row[a.flag] ? raw('checked') : ''} aria-label="Выполнено">`
}

function table(t, writable) {
  const withAction = t.action && writable
  return html`<section class="card">
    <div class="card-head"><h2>${t.title}</h2></div>
    <div class="table-wrap"><table class="tbl"><thead><tr>${t.columns.map((c) => html`<th class="${c.align === 'right' ? 'r' : ''}">${c.label}</th>`)}${withAction ? html`<th>Действие</th>` : ''}</tr></thead><tbody>
      ${t.rows.length ? t.rows.map((r) => html`<tr>${t.columns.map((c) => html`<td class="${c.align === 'right' ? 'r num' : ''}">${cell(c, r)}</td>`)}${withAction ? html`<td>${actionCell(t, r)}</td>` : ''}</tr>`) : html`<tr><td colspan="${t.columns.length}">Нет записей</td></tr>`}
    </tbody></table></div></section>`
}

function form(f) {
  return html`<form class="admin-form" id="eco-form" data-kind="${f.kind}"><h3>Добавить</h3>
    ${f.fields.map((x) => x.options
      ? html`<label class="field">${x.label}<select name="${x.name}">${x.options.map((o) => html`<option value="${o.value}">${o.label}</option>`)}</select></label>`
      : html`<label class="field">${x.label}<input name="${x.name}" type="${x.type ?? 'text'}" ${x.type === 'date' ? '' : raw('required')}></label>`)}
    <button class="btn primary" type="submit">Создать</button></form>
  <p class="state" id="eco-msg" role="status" hidden></p>`
}

// Карта сетей ГИС: те же метки комплексов, что на главной, плюс линии магистралей и распределительных сетей.
function mapMarker(p) {
  if (p.source) return { tone: 'source', label: p.name, text: markerText('ВНС', '') }
  return { tone: p.pressure.status, label: `${p.name}: давление ${fmt(p.pressure.avg, 2)} МПа`, text: markerText(p.name.replace(/\D/g, ''), fmt(p.pressure.avg, 2)) }
}

function mapDetail(map) {
  return (p) => {
    if (p.source) return html`<h3>${p.name}</h3><p class="hint">Исток сети: магистрали идут отсюда к комплексам.</p>`.s
    const own = map.lines.filter((l) => l.complexId === p.id)
    return html`<h3>${p.name}</h3><p class="hint">${p.district}, около ${fmt(p.elevation)} м над морем</p>
      <dl class="gm-dl">
        <div><dt>Давление</dt><dd>${pressureBadge(p.pressure.status, p.pressure.avg)} МПа</dd></div>
        ${own.map((l) => html`<div><dt>${l.kind === 'main' ? 'Магистраль' : 'Распределительная'}</dt><dd class="num">DN${l.dn}, ${fmt(l.km, 1)} км</dd></div>`)}
        <div><dt>Неучтённая вода, 30 дней</dt><dd class="num">${fmt(p.nrwPct, 1)}%</dd></div>
      </dl><a class="btn primary" href="#/complex/${p.id}">Открыть комплекс</a>`.s
  }
}

const PATH = { order: 'orders', task: 'tasks', roadmap: 'roadmap' }

export async function render(el, { id, key, isCurrent }) {
  const k = key ?? id
  const d = await api(k === 'portal' ? '/portal' : `/eco/${k}`)
  if (!isCurrent()) return
  const writable = d.writable
  mount(el, html`
    <h1 class="page-title">${d.title} <span class="pill-demo" style="vertical-align:middle">демо-данные</span></h1>
    <p class="page-sub">${d.subtitle}</p>
    ${d.ref?.length ? html`<section class="card"><div class="card-head"><h2>${chip('flag', 'violet')} Мероприятия дорожной карты</h2></div>
      <div class="list-rows">${d.ref.map((r) => html`<div class="row-item"><div class="grow"><div class="t">№${r.n}. ${r.title}</div><div class="v"><small>срок: ${r.due}</small> <progress max="100" value="${r.progress}" aria-label="Готовность ${r.progress}%"></progress> ${r.progress}%</div></div>${tag(r.status, r.tone)}</div>`)}</div></section>` : ''}
    ${d.map ? html`<section class="card"><div class="card-head"><h2>${chip('network', 'violet')} Карта водопроводных сетей</h2></div><div id="geomap"></div>
      <p class="legend-lines"><span><i style="border-color:#0d5a9c"></i>Магистраль</span><span><i style="border-color:#12a594;border-top-width:3px"></i>Распределительная сеть</span><span>Метки: давление, МПа</span></p></section>` : ''}
    <div class="period-grid">${d.kpis.map((x) => html`<div class="kpi"><div><div class="label">${x.label}</div><div class="value num">${x.value}</div>${x.hint ? html`<p class="hint">${x.hint}</p>` : ''}</div></div>`)}</div>
    <div class="stack">${d.tables.map((t) => table(t, writable))}
      ${d.notes?.length ? html`<p class="hint">${d.notes.join(' ')}</p>` : ''}
      ${writable && d.form ? html`<section class="card">${form(d.form)}</section>` : ''}</div>`)

  let geo = null
  if (d.map) {
    const lines = d.map.lines.map((l) => ({ ...l, width: l.kind === 'main' ? 2 + l.dn / 200 : 2.5 }))
    geo = mountGeoMap(el.querySelector('#geomap'), { points: d.map.points, lines, marker: mapMarker, detail: mapDetail(d.map) })
  }
  const say = (text, bad) => {
    const m = el.querySelector('#eco-msg')
    if (!m) return
    m.textContent = text
    m.className = `state ${bad ? 'error' : ''}`
    m.hidden = false
  }
  const reload = () => window.dispatchEvent(new Event('hashchange'))
  el.addEventListener('change', async (e) => {
    const t = e.target.closest('[data-act]')
    if (!t) return
    const kind = t.dataset.act
    const body = t.type === 'checkbox' ? { done: t.checked } : { status: t.value }
    try {
      await send('PUT', `/eco/${PATH[kind]}/${encodeURIComponent(t.dataset.id)}`, body)
      reload()
    } catch (err) {
      say(err.message, true)
      t.checked = !t.checked
    }
  })
  el.querySelector('#eco-form')?.addEventListener('submit', async (e) => {
    e.preventDefault()
    const f = e.target
    const body = Object.fromEntries(new FormData(f))
    try {
      await send('POST', `/eco/${PATH[f.dataset.kind]}`, body)
      reload()
    } catch (err) {
      say(err.message, true)
    }
  })
  return { cleanup: () => geo?.destroy() }
}
