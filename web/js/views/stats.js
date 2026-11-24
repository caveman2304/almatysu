// Статистика: сравнение комплексов за 7 или 30 дней.
import { api } from '../api.js'
import { html, mount, fmt, delta, chip, select, pressureBadge } from '../ui.js'
import { sparkline } from '../charts.js'

const RANGES = [
  { value: '7d', label: '7 дней' },
  { value: '30d', label: '30 дней' },
]

function body(s) {
  const max = Math.max(...s.complexes.map((c) => c.total))
  const sorted = [...s.complexes].sort((a, b) => b.total - a.total)
  return html`
    <div class="table-wrap">
      <table class="tbl">
        <thead><tr><th>Комплекс</th><th>Объём за период</th><th class="r">м³</th><th class="r">К прошлому периоду</th><th class="r">Давление, МПа</th><th class="r">На квартиру, м³/сут</th><th>Динамика</th></tr></thead>
        <tbody>
          ${sorted.map((c) => html`<tr class="link" data-href="#/complex/${c.id}">
            <td><a href="#/complex/${c.id}"><b>${c.name}</b></a></td>
            <td style="min-width:180px"><span class="minibar"><i style="width:${(c.total / max) * 100}%"></i></span></td>
            <td class="r">${fmt(c.total, 1)}</td><td class="r">${delta(c.changePct)}</td><td class="r">${pressureBadge(c.pressure.status, c.pressure.avg)}</td><td class="r">${fmt(c.perHousehold, 3)}</td><td>${sparkline(c.series)}</td></tr>`)}
        </tbody>
      </table>
    </div>`
}

export async function render(el, { isCurrent }) {
  const s = await api('/statistics', { range: '30d' })
  if (!isCurrent()) return
  mount(el, html`
    <h1 class="page-title">Статистика и анализ</h1>
    <p class="page-sub">Сравнение комплексов по потреблению воды. Потери во внутренних сетях включены в объём.</p>
    <section class="card">
      <div class="card-head"><h2>${chip('chart', 'teal')} Потребление по комплексам</h2>${select('range', RANGES, '30d', 'Период')}</div>
      <div id="stats-body">${body(s)}</div>
    </section>`)
  const bodyEl = el.querySelector('#stats-body')
  el.querySelector('#range').addEventListener('change', async (e) => {
    try {
      const next = await api('/statistics', { range: e.target.value })
      if (isCurrent()) mount(bodyEl, body(next))
    } catch {
      bodyEl.insertAdjacentHTML('beforeend', '<p class="state error" role="alert">Не удалось обновить период.</p>')
    }
  })
  el.addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-href]')
    if (row && !e.target.closest('a')) location.hash = row.dataset.href
  })
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('tr[data-href]')) location.hash = e.target.dataset.href
  })
}
