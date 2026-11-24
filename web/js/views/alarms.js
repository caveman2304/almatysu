// Тревоги: выведены из состояния счётчиков.
import { api } from '../api.js'
import { html, mount, chip, alarmTitle, alarmPlace, timeShort, LEVEL_TEXT } from '../ui.js'

export async function render(el, { isCurrent }) {
  const alarms = await api('/alarms')
  if (!isCurrent()) return
  const count = (level) => alarms.filter((a) => a.level === level).length

  mount(el, html`
    <h1 class="page-title">Тревоги</h1>
    <p class="page-sub">Тревога появляется, когда счётчик пропал со связи или расход выше обычного для квартиры.</p>
    <div class="kpis" style="grid-template-columns:repeat(3,minmax(0,1fr));max-width:720px">
      <div class="kpi">${chip('alert', 'coral')}<div><div class="label">Критичные</div><div class="value num">${count('critical')}</div></div></div>
      <div class="kpi">${chip('bell', 'sun')}<div><div class="label">Важные</div><div class="value num">${count('general')}</div></div></div>
      <div class="kpi">${chip('info')}<div><div class="label">Сведения</div><div class="value num">${count('info')}</div></div></div>
    </div>
    <section class="card">
      <div class="card-head"><h2>${chip('bell', 'coral')} Список тревог</h2></div>
      ${alarms.length
        ? html`<div class="table-wrap"><table class="tbl"><thead><tr><th>Уровень</th><th>Что случилось</th><th>Где</th><th>Время</th></tr></thead><tbody>
            ${alarms.map((a) => html`<tr class="link" data-href="#/building/${a.building.id}"><td><span class="badge ${a.level}">${LEVEL_TEXT[a.level]}</span></td><td><a href="#/building/${a.building.id}"><b>${alarmTitle(a)}</b></a></td><td>${alarmPlace(a)}</td><td class="num">${timeShort(a.ts)}</td></tr>`)}
          </tbody></table></div>`
        : html`<p class="empty">Тревог нет. Все счётчики работают штатно.</p>`}
    </section>`)

  el.addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-href]')
    if (row) location.hash = row.dataset.href
  })
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('tr[data-href]')) location.hash = e.target.dataset.href
  })
}
