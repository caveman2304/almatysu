// Финансы: сколько воды продано, сколько начислено и сколько реально оплачено.
import { api } from '../api.js'
import { html, mount, fmt, money, delta, chip } from '../ui.js'
import { barLine } from '../charts.js'

const PERIODS = [
  { key: 'today', title: 'За сутки', prev: 'со вчерашним днём' },
  { key: '7d', title: 'За 7 дней', prev: 'с предыдущими 7 днями' },
  { key: '30d', title: 'За 30 дней', prev: 'с предыдущими 30 днями' },
]

export async function render(el, { isCurrent }) {
  const b = await api('/billing')
  if (!isCurrent()) return
  const month = b.byComplex['30d']

  mount(el, html`
    <h1 class="page-title">Финансы</h1>
    <p class="page-sub">Начислено считается по показаниям квартирных счётчиков: объём воды × тариф ${fmt(b.tariff.water)} ₸ за воду + ${fmt(b.tariff.sewage)} ₸ за водоотведение. Оплата приходит с задержкой, поэтому оплачено всегда немного меньше.</p>
    <div class="period-grid">
      ${PERIODS.map((p) => {
        const d = b.periods[p.key]
        return html`<section class="card">
          <div class="card-head"><h2>${chip('coin', 'sun')} ${p.title}</h2></div>
          <div class="big num">${money(d.billed)}</div>
          <p class="hint">начислено за ${fmt(d.volume, 1)} м³ ${delta(d.billedChangePct, true)} <span>в сравнении ${p.prev}</span></p>
          <div class="list-rows">
            <div class="row-item"><div class="grow"><div class="t">Оплачено</div><div class="v num">${money(d.paid)}</div></div>${delta(d.paidChangePct, true)}</div>
            ${p.key === 'today' ? '' : html`<div class="row-item"><div class="grow"><div class="t">Доля оплаты</div><div class="v num">${fmt(d.collectionPct, 1)} <small>%</small></div></div></div>`}
          </div>
        </section>`
      })}
    </div>
    <section class="card">
      <div class="card-head"><h2>${chip('chart', 'teal')} Динамика за 30 дней</h2><span class="hint"><b style="color:#1b84d6">■</b> начислено, ₸ &nbsp; <b style="color:#12a594">●</b> оплачено, ₸</span></div>
      ${barLine({ days: b.series.days, bars: b.series.billed, line: b.series.paid, lineOnLeft: true, barName: '₸ начислено', lineName: '₸ оплачено', width: 900, height: 260 })}
    </section>
    <section class="card">
      <div class="card-head"><h2>${chip('network', 'violet')} Комплексы за 30 дней</h2></div>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Комплекс</th><th class="r">Вода, м³</th><th class="r">Начислено</th><th class="r">Оплачено</th><th class="r">Доля оплаты</th><th class="r">Доля выручки</th></tr></thead><tbody>
        ${month.map((c) => html`<tr class="link"><td><a href="#/complex/${c.id}"><b>${c.name}</b></a></td><td class="r num">${fmt(c.volume)}</td><td class="r num">${money(c.billed)}</td><td class="r num">${money(c.paid)}</td><td class="r num">${fmt(c.collectionPct, 1)}%</td><td class="r num">${fmt(c.share, 1)}%</td></tr>`)}
      </tbody></table></div>
    </section>`)
}
