// Главная: сводка по городу, карта сети, динамика, тревоги.
import { api } from '../api.js'
import { html, mount, fmt, money, delta, chip, icon, select, alarmTitle, alarmPlace, timeShort, pressureBadge, PRESSURE_HINT } from '../ui.js'
import { barLine, donut, PALETTE } from '../charts.js'
import { cityMap } from '../scene.js'
import { mountGeoMap, markerText } from '../geomap.js'

const RANGE_OPTIONS = [
  { value: 'today', label: 'Сегодня' },
  { value: '7d', label: '7 дней' },
  { value: '30d', label: '30 дней' },
]

function usageCard(u) {
  const per = u.range === 'today' ? 'за сутки' : u.range === '7d' ? 'за 7 дней' : 'за 30 дней'
  return html`
    <div class="card-head"><h2>${chip('drop')} Потребление</h2>${select('range', RANGE_OPTIONS, u.range, 'Период')}</div>
    <div class="list-rows">
      <div class="row-item"><div class="grow"><div class="t">Всего воды ${per}</div><div class="v num">${fmt(u.total, 1)} <small>м³</small></div></div>${delta(u.totalChangePct)}</div>
      <div class="row-item"><div class="grow"><div class="t">На человека в сутки</div><div class="v num">${fmt(u.perCapita * 1000, 0)} <small>л/чел</small></div></div>${delta(u.perCapitaChangePct)}</div>
      <div class="row-item"><div class="grow"><div class="t">На дом ${per}</div><div class="v num">${fmt(u.unitUse, 1)} <small>м³/дом</small></div></div>${delta(u.unitUseChangePct)}</div>
      <div class="row-item"><div class="grow"><div class="t">Потери в сети</div><div class="v num">${fmt(u.lossRate, 1)} <small>%</small></div></div></div>
    </div>
    <p class="hint" style="margin-top:6px">Сравнение с предыдущим таким же периодом.</p>`
}

const LAYERS = [
  { value: 'pressure', label: 'Давление' },
  { value: 'use', label: 'Расход за сутки' },
  { value: 'alarms', label: 'Тревоги' },
]
const LEGENDS = {
  pressure: html`<span><i class="dot" style="background:#1f9d6b"></i>Норма: напора хватает до верхнего этажа</span><span><i class="dot" style="background:#c98a00"></i>Местами мало</span><span><i class="dot" style="background:#d9413f"></i>Мало: до верхних этажей не доходит</span><span><i class="dot" style="background:#6f63e8"></i>Выше 0,55 МПа: утечки</span>`,
  use: html`<span><i class="dot" style="background:#1b84d6"></i>Число на метке — м³ воды за сутки</span>`,
  alarms: html`<span><i class="dot" style="background:#1f9d6b"></i>Тревог нет</span><span><i class="dot" style="background:#c98a00"></i>Есть тревоги, число на метке</span>`,
}

// Вид метки на карте зависит от выбранного слоя данных.
function markerFor(layer, c) {
  const num = c.name.replace(/\D/g, '')
  if (layer === 'pressure') return { tone: c.pressure.status, label: `${c.name}: давление ${fmt(c.pressure.avg, 2)} МПа, ${PRESSURE_HINT[c.pressure.status]}`, text: markerText(num, fmt(c.pressure.avg, 2)) }
  if (layer === 'use') return { tone: 'use', label: `${c.name}: ${fmt(c.use, 1)} м³ за сутки`, text: markerText(num, fmt(c.use, 0)) }
  return { tone: c.alarms ? 'watch' : 'ok', label: `${c.name}: тревог ${c.alarms}`, text: markerText(num, String(c.alarms)) }
}

function detailFor(c) {
  return html`<h3>${c.name}</h3><p class="hint">${c.geo.district}, около ${fmt(c.geo.elevation)} м над морем</p>
    <dl class="gm-dl">
      <div><dt>Давление</dt><dd>${pressureBadge(c.pressure.status, c.pressure.avg)} МПа</dd></div>
      <div><dt>Домов с нехваткой напора</dt><dd class="num">${c.pressure.lowBuildings} из ${c.buildings}</dd></div>
      <div><dt>Расход за сутки</dt><dd class="num">${fmt(c.use, 1)} м³</dd></div>
      <div><dt>Неучтённая вода, 30 дней</dt><dd class="num">${fmt(c.nrwPct, 1)}%</dd></div>
      <div><dt>Тревоги</dt><dd class="num">${c.alarms}</dd></div>
    </dl>
    <a class="btn primary" href="#/complex/${c.id}">Открыть схему комплекса</a>`.s
}

export async function render(el, { isCurrent }) {
  const [o, bill] = await Promise.all([api('/overview'), api('/billing').catch(() => null)])
  if (!isCurrent()) return
  const k = o.kpis
  const s = o.supply
  const maxRank = Math.max(...o.ranking.map((r) => r.use))
  const ms = o.meterStatus

  const kpi = (tone, ico, label, value, unit, extra) => html`
    <div class="kpi">${chip(ico, tone)}<div><div class="label">${label}</div><div class="value num">${value}${unit ? html`<small>${unit}</small>` : ''}</div>${extra ?? ''}</div></div>`

  mount(el, html`
    <h1 class="sr-only">Главная: сводка по городу</h1>
    <div class="grid-home">
      <div class="col-kpis kpis">
        ${kpi('', 'drop', 'Потребление за сутки', fmt(k.todayUse, 1), 'м³', delta(k.todayUseChangePct))}
        ${kpi('teal', 'flow', 'Расход сейчас', fmt(k.flowNow, 1), 'м³/ч')}
        ${kpi('violet', 'network', 'Комплексов', fmt(k.complexes))}
        ${kpi('sun', 'buildings', 'Домов', fmt(k.buildings))}
        ${kpi('coral', 'home', 'Квартир', fmt(k.households))}
        ${kpi('teal', 'meter', 'Счётчики онлайн', fmt(k.metersOnline), '', html`<span class="delta down">${fmt(k.onlinePct, 1)}%</span>`)}
      </div>

      <section class="card map-card row-map" id="map-card" aria-label="Карта комплексов">
        <div class="card-head">
          <h2>${chip('network')} Комплексы на карте Алматы</h2>
          <div class="head-tools">
            <div class="seg" role="group" aria-label="Вид карты">
              <button type="button" class="seg-btn" data-view="geo" aria-pressed="true">Карта</button>
              <button type="button" class="seg-btn" data-view="scheme" aria-pressed="false">Схема сети</button>
            </div>
            <span id="layer-wrap">${select('layer', LAYERS, 'pressure', 'Что показывать на карте')}</span>
          </div>
        </div>
        <div id="view-geo">
          <div id="geomap"></div>
          <div class="map-note" id="legend">${LEGENDS.pressure}</div>
          <p class="hint map-hint">Положение комплексов условное, напор рассчитан от высоты участка: чем выше, тем ниже давление.</p>
        </div>
        <div id="view-scheme" hidden>
          ${cityMap(o.complexes)}
          <div class="map-note"><span><i class="dot" style="background:#2f9cec"></i>Вода в трубах движется по схеме</span><span><i class="dot" style="background:#f2a122"></i>Число на карточке — тревоги по комплексу</span><span>Нажмите на комплекс, чтобы открыть схему</span></div>
        </div>
        <div class="table-wrap map-table"><table class="tbl" id="cx-table"><thead><tr><th>Комплекс</th><th>Район</th><th class="r">Расход, м³/сут</th><th class="r">Давление, МПа</th><th class="r">Неучтённая вода</th><th class="r">Тревоги</th></tr></thead><tbody>
          ${o.complexes.map((c) => html`<tr class="link" data-id="${c.id}" tabindex="0"><td><a href="#/complex/${c.id}"><b>${c.name}</b></a></td><td>${c.geo.district}</td><td class="r num">${fmt(c.use, 1)}</td><td class="r">${pressureBadge(c.pressure.status, c.pressure.avg)}</td><td class="r num">${fmt(c.nrwPct, 1)}%</td><td class="r num">${c.alarms}</td></tr>`)}
        </tbody></table></div>
      </section>

      <div class="col-left stack">
        <section class="card">
          <div class="card-head"><h2>${chip('network')} Обзор водоснабжения</h2></div>
          <div class="list-rows">
            <div class="row-item">${chip('pipe')}<div class="grow"><div class="t">Городская магистраль DN${s.main.dn}</div><div class="v num">${fmt(s.main.todaySupply, 1)} <small>м³ за сутки</small></div></div></div>
            <div class="row-item">${chip('network', 'teal')}<div class="grow"><div class="t">Магистрали комплексов DN${s.complexMains.dnMin}–${s.complexMains.dnMax}</div><div class="v num">${s.complexMains.count} <small>комплексов</small></div></div></div>
            <div class="row-item">${chip('buildings', 'violet')}<div class="grow"><div class="t">Вводы в дома DN${s.buildingPipes.dnMin}–${s.buildingPipes.dnMax}</div><div class="v num">${s.buildingPipes.count} <small>домов</small></div></div></div>
            <div class="row-item">${chip('meter', 'sun')}<div class="grow"><div class="t">Квартирные счётчики DN${s.householdMeters.dn}</div><div class="v num">${fmt(s.householdMeters.count)} <small>счётчиков</small></div></div></div>
          </div>
        </section>
        <section class="card">
          <div class="card-head"><h2>${chip('chart', 'teal')} Рейтинг комплексов</h2><a class="link-more" href="#/stats">Вся статистика</a></div>
          <div class="rank">
            ${o.ranking.map((r, i) => html`<a class="rank-row" href="#/complex/${r.id}"><span class="idx">${i + 1}</span><span class="name">${r.name}</span><span class="val num">${fmt(r.use, 1)} м³</span><span class="bar"><i style="width:${(r.use / maxRank) * 100}%"></i></span></a>`)}
          </div>
        </section>
      </div>

      <div class="col-center stack">
        <section class="card">
          <div class="card-head"><h2>${chip('chart', 'teal')} Динамика за 7 дней</h2><span class="hint"><b style="color:#1b84d6">■</b> м³ за сутки &nbsp; <b style="color:#12a594">●</b> средний расход, м³/ч</span></div>
          ${barLine({ days: o.trend.days, bars: o.trend.use, line: o.trend.avgFlow, barName: 'м³', lineName: 'м³/ч', barDigits: 1, lineDigits: 1 })}
        </section>
        <section class="card">
          <div class="card-head"><h2>${chip('meter')} Состояние счётчиков</h2></div>
          <div class="donut-row">
            ${donut({ segments: [{ label: 'Онлайн', value: ms.online, color: '#1b84d6' }, { label: 'Нет связи', value: ms.offline, color: '#9db4c8' }, { label: 'Авария', value: ms.abnormal, color: '#ee6b57' }], top: fmt(ms.total), bottom: 'счётчиков' })}
            <div class="legend">
              <div class="li"><i class="sw" style="background:#1b84d6"></i><span class="n">Онлайн</span><span class="p num">${fmt(ms.online)} (${fmt((ms.online / ms.total) * 100, 1)}%)</span></div>
              <div class="li"><i class="sw" style="background:#9db4c8"></i><span class="n">Нет связи</span><span class="p num">${fmt(ms.offline)} (${fmt((ms.offline / ms.total) * 100, 1)}%)</span></div>
              <div class="li"><i class="sw" style="background:#ee6b57"></i><span class="n">Авария</span><span class="p num">${fmt(ms.abnormal)} (${fmt((ms.abnormal / ms.total) * 100, 1)}%)</span></div>
              <a class="link-more" href="#/meters">Открыть список</a>
            </div>
          </div>
        </section>
        <section class="card">
          <div class="card-head"><h2>${chip('network', 'violet')} Доли комплексов</h2></div>
          <div class="donut-row">
            ${donut({ segments: o.share.map((x, i) => ({ label: x.name, value: x.use, color: PALETTE[i] })), top: fmt(o.share.reduce((s, x) => s + x.use, 0), 0), bottom: 'м³ по комплексам' })}
            <div class="legend">${o.share.map((x, i) => html`<div class="li"><i class="sw" style="background:${PALETTE[i]}"></i><span class="n">${x.name}</span><span class="p num">${fmt(x.pct, 1)}%</span></div>`)}</div>
          </div>
        </section>
      </div>

      <div class="col-right stack">
        <section class="card" id="usage">${usageCard(o.usage)}</section>
        ${bill ? html`<section class="card">
          <div class="card-head"><h2>${chip('coin', 'sun')} Выручка</h2><a class="link-more" href="#/billing">Подробнее</a></div>
          <div class="list-rows">
            ${[['today', 'За сутки'], ['7d', 'За 7 дней'], ['30d', 'За 30 дней']].map(([key, label]) => html`<div class="row-item"><div class="grow"><div class="t">${label}</div><div class="v num">${money(bill.periods[key].billed)}</div></div>${delta(bill.periods[key].billedChangePct, true)}</div>`)}
          </div>
          <p class="hint" style="margin-top:6px">Начислено по счётчикам, тариф ${fmt(bill.tariff.total)} ₸/м³.</p>
        </section>` : ''}
        <section class="card">
          <div class="card-head"><h2>${chip('bell', 'coral')} Тревоги</h2><a class="link-more" href="#/alarms">Все</a></div>
          <div class="alarm-tiles">
            <div class="alarm-tile critical"><b>${o.alarms.critical}</b><span>Критичные</span></div>
            <div class="alarm-tile general"><b>${o.alarms.general}</b><span>Важные</span></div>
            <div class="alarm-tile info"><b>${o.alarms.info}</b><span>Сведения</span></div>
          </div>
          ${o.alarms.latest.length
            ? o.alarms.latest.map((a) => html`<a class="alarm-line" href="#/building/${a.building.id}"><i class="d ${a.level}"></i><span class="txt">${alarmTitle(a)}<small>${alarmPlace(a)}</small></span><span class="tm num">${timeShort(a.ts)}</span></a>`)
            : html`<p class="hint">Сейчас всё спокойно.</p>`}
        </section>
      </div>
    </div>`)

  // Карта: метки перекрашиваются при смене слоя, выбор метки и строки таблицы связаны.
  let layer = 'pressure'
  const mapPoints = o.complexes.map((c) => ({ ...c, lat: c.geo.lat, lon: c.geo.lon }))
  const geo = mountGeoMap(el.querySelector('#geomap'), {
    points: mapPoints,
    marker: (p) => markerFor(layer, p),
    detail: (p) => detailFor(p),
    onSelect: (p) => el.querySelectorAll('#cx-table tr[data-id]').forEach((tr) => tr.classList.toggle('active', tr.dataset.id === p?.id)),
  })
  const card = el.querySelector('#map-card')
  card.addEventListener('change', (e) => {
    if (e.target.id !== 'layer') return
    layer = e.target.value
    mount(card.querySelector('#legend'), LEGENDS[layer])
    geo.refresh()
  })
  card.addEventListener('click', (e) => {
    const view = e.target.closest('[data-view]')?.dataset.view
    if (view) {
      card.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === view)))
      card.querySelector('#view-geo').hidden = view !== 'geo'
      card.querySelector('#view-scheme').hidden = view !== 'scheme'
      card.querySelector('#layer-wrap').hidden = view !== 'geo'
      if (view === 'geo') geo.refresh() // карта была скрыта и не знала своих размеров
    }
    const row = e.target.closest('#cx-table tr[data-id]')
    if (row && !e.target.closest('a')) geo.select(row.dataset.id)
  })
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('#cx-table tr[data-id]')) geo.select(e.target.dataset.id)
  })

  // Селектор периода перерисовывается вместе с карточкой, поэтому слушаем контейнер.
  const usageEl = el.querySelector('#usage')
  usageEl.addEventListener('change', async (e) => {
    if (e.target.id !== 'range') return
    try {
      const next = await api('/overview', { range: e.target.value })
      if (isCurrent()) mount(usageEl, usageCard(next.usage))
    } catch (err) {
      usageEl.insertAdjacentHTML('beforeend', '<p class="state error" role="alert">Не удалось обновить период.</p>')
    }
  })

  return { cleanup: () => geo.destroy() }
}
