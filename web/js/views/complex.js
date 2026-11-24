// Комплекс: схема труб по домам, показатели и таблица домов.
import { api } from '../api.js'
import { html, mount, fmt, delta, chip, select, monthYear, pressureBadge, STATUS_TEXT } from '../ui.js'
import { barLine, donut } from '../charts.js'
import { complexMap, complexThumb } from '../scene.js'

const RANGES = [
  { value: '7d', label: '7 дней' },
  { value: '30d', label: '30 дней' },
]
const LAST_KEY = 'almatysu:last-complex'

function analysisCard(a) {
  return html`
    <div class="card-head"><h2>${chip('chart', 'teal')} Анализ потребления</h2>${select('range', RANGES, a.range, 'Период')}</div>
    <div class="list-rows">
      <div class="row-item">${chip('drop')}<div class="grow"><div class="t">Всего воды</div><div class="v num">${fmt(a.total, 1)} <small>м³</small></div></div>${delta(a.totalChangePct)}</div>
      <div class="row-item">${chip('buildings', 'violet')}<div class="grow"><div class="t">В среднем за сутки</div><div class="v num">${fmt(a.dailyAvg, 1)} <small>м³/сут</small></div></div>${delta(a.dailyAvgChangePct)}</div>
      <div class="row-item">${chip('flow', 'teal')}<div class="grow"><div class="t">Средний расход</div><div class="v num">${fmt(a.avgFlow, 1)} <small>м³/ч</small></div></div>${delta(a.avgFlowChangePct)}</div>
    </div>`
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
  const list = await api('/complexes')
  if (!target || !list.some((c) => c.id === target)) target = list[0].id
  const c = await api(`/complexes/${target}`, { range: '7d' })
  if (!isCurrent()) return
  try {
    localStorage.setItem(LAST_KEY, target)
  } catch {
    /* хранилище недоступно, это не критично */
  }

  const ms = c.meterStatus
  const t = c.today

  mount(el, html`
    <h1 class="sr-only">${c.info.name}: схема труб и потребление</h1>
    <nav class="crumbs" aria-label="Путь">
      <a href="#/">Главная</a><span class="sep">›</span><span>Комплексы</span><span class="sep">›</span><b>${c.info.name}</b>
      <span class="spacer"></span>
      <label for="cx-select">Комплекс</label>
      ${select('cx-select', list.map((x) => ({ value: x.id, label: x.name })), target)}
    </nav>

    <div class="grid-three">
      <div class="stack">
        <section class="card">
          <div class="card-head"><h2>${chip('network', 'violet')} О комплексе</h2></div>
          <div class="thumb">${complexThumb()}</div>
          <dl class="info-list">
            <div><dt>Название</dt><dd>${c.info.name}</dd></div>
            <div><dt>Домов</dt><dd class="num">${c.info.buildings}</dd></div>
            <div><dt>Квартир</dt><dd class="num">${fmt(c.info.households)}</dd></div>
            <div><dt>Магистраль комплекса</dt><dd>DN${c.info.mainDn}</dd></div>
            <div><dt>Сдан</dt><dd>${monthYear(c.info.commissioned)}</dd></div>
          </dl>
        </section>
        <section class="card">
          <div class="card-head"><h2>${chip('drop')} Вода за сутки</h2></div>
          <div class="list-rows">
            <div class="row-item"><div class="grow"><div class="t">Потребление</div><div class="v num">${fmt(t.use, 1)} <small>м³</small></div></div>${delta(t.useChangePct)}</div>
            <div class="row-item"><div class="grow"><div class="t">Средний расход</div><div class="v num">${fmt(t.avgFlow, 1)} <small>м³/ч</small></div></div>${delta(t.avgFlowChangePct)}</div>
            <div class="row-item"><div class="grow"><div class="t">На человека</div><div class="v num">${fmt(t.perCapita * 1000, 0)} <small>л/сут</small></div></div>${delta(t.perCapitaChangePct)}</div>
          </div>
        </section>
      </div>

      <section class="card map-card" aria-label="Схема труб ${c.info.name}">
        ${complexMap(c)}
        <div class="map-note"><span>Кружки на ответвлениях — домовые счётчики</span><span><i class="dot" style="background:#f2a122"></i>Жёлтая метка: в доме есть счётчики, требующие проверки</span><span>Нажмите на дом, чтобы открыть его по квартирам</span></div>
      </section>

      <div class="stack">
        <section class="card" id="analysis">${analysisCard(c.analysis)}</section>
        <section class="card">
          <div class="card-head"><h2>${chip('chart')} Потребление за 7 дней</h2></div>
          ${barLine({ days: c.trend.days, bars: c.trend.use, barName: 'м³', barDigits: 1, height: 200, width: 340 })}
        </section>
        <section class="card">
          <div class="card-head"><h2>${chip('meter', 'sun')} Счётчики</h2></div>
          <div class="donut-row">
            ${donut({ segments: [{ label: 'Онлайн', value: ms.online, color: '#1b84d6' }, { label: 'Нет связи', value: ms.offline, color: '#9db4c8' }, { label: 'Авария', value: ms.abnormal, color: '#ee6b57' }], top: fmt(ms.total), bottom: 'всего', size: 130, thickness: 18 })}
            <div class="legend">
              <div class="li"><i class="sw" style="background:#1b84d6"></i><span class="n">Онлайн</span><span class="p num">${fmt(ms.online)}</span></div>
              <div class="li"><i class="sw" style="background:#9db4c8"></i><span class="n">Нет связи</span><span class="p num">${fmt(ms.offline)}</span></div>
              <div class="li"><i class="sw" style="background:#ee6b57"></i><span class="n">Авария</span><span class="p num">${fmt(ms.abnormal)}</span></div>
            </div>
          </div>
        </section>
      </div>
    </div>

    <section class="card" style="margin-top:16px">
      <div class="card-head"><h2>${chip('buildings', 'violet')} Потребление по домам</h2><span class="hint">Показания домовых счётчиков, без потерь на магистрали комплекса</span></div>
      <div class="table-wrap">
        <table class="tbl">
          <thead><tr><th>Дом</th><th>Ввод</th><th class="r">Давление, МПа</th><th class="r">Квартир</th><th class="r">Сегодня, м³</th><th class="r">К прошлому месяцу</th><th class="r">За 30 дней, м³</th><th class="r">Расход, м³/ч</th><th>Состояние</th></tr></thead>
          <tbody>
            ${c.buildings.map((b) => html`<tr class="link" data-href="#/building/${b.id}">
              <td><a href="#/building/${b.id}"><b>${b.name}</b></a></td><td><span class="dn">DN${b.dn}</span></td><td class="r">${pressureBadge(b.pressureStatus, b.pressureMpa)}</td><td class="r">${b.households}</td><td class="r">${fmt(b.todayUse, 1)}</td>
              <td class="r">${delta(b.monthOnMonthPct)}</td><td class="r">${fmt(b.last30Use, 1)}</td><td class="r">${fmt(b.avgFlow, 2)}</td>
              <td><span class="status ${b.meterStatus}">${STATUS_TEXT[b.meterStatus]}</span></td></tr>`)}
          </tbody>
        </table>
      </div>
    </section>`)

  el.querySelector('#cx-select').addEventListener('change', (e) => {
    location.hash = `#/complex/${e.target.value}`
  })
  const analysisEl = el.querySelector('#analysis')
  analysisEl.addEventListener('change', async (e) => {
    if (e.target.id !== 'range') return
    try {
      const next = await api(`/complexes/${target}`, { range: e.target.value })
      if (isCurrent()) mount(analysisEl, analysisCard(next.analysis))
    } catch {
      analysisEl.insertAdjacentHTML('beforeend', '<p class="state error" role="alert">Не удалось обновить период.</p>')
    }
  })
  el.querySelector('tbody').addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-href]')
    if (row && !e.target.closest('a')) location.hash = row.dataset.href
  })
  el.querySelector('tbody').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('tr[data-href]')) location.hash = e.target.dataset.href
  })
}
