// Финансы: сколько воды продано, сколько начислено и сколько реально оплачено.
import { api } from '../api.js'
import { html, mount, fmt, money, delta, chip, pressureBadge } from '../ui.js'
import { barLine } from '../charts.js'

const PERIODS = [
  { key: 'today', title: 'За сутки', prev: 'со вчерашним днём' },
  { key: '7d', title: 'За 7 дней', prev: 'с предыдущими 7 днями' },
  { key: '30d', title: 'За 30 дней', prev: 'с предыдущими 30 днями' },
]

export async function render(el, { isCurrent }) {
  const [b, bal] = await Promise.all([api('/billing'), api('/balance')])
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
    </section>
    <section class="card" id="balance">
      <div class="card-head"><h2>${chip('drop', 'coral')} Баланс воды и потери за 30 дней</h2></div>
      <p class="hint">Неучтённая вода (NRW) — разница между водой, поданной в комплекс, и показаниями квартирных счётчиков. В неё входят утечки, неточность счётчиков и самовольный отбор. Деньги считаются по тарифу на воду (${fmt(bal.tariffWater)} ₸ за м³), без водоотведения.</p>
      <div class="period-grid">
        <div class="kpi"><div><div class="label">Подано в комплексы</div><div class="value num">${fmt(bal.total.supply)}<small>м³</small></div></div></div>
        <div class="kpi"><div><div class="label">Учтено счётчиками</div><div class="value num">${fmt(bal.total.billed)}<small>м³</small></div></div></div>
        <div class="kpi"><div><div class="label">Неучтённая вода</div><div class="value num">${fmt(bal.total.nrw)}<small>м³ · ${fmt(bal.total.nrwPct, 1)}%</small></div></div></div>
      </div>
      <p class="hint">Потеряно выручки: <b>${money(bal.total.lostRevenue)}</b> за 30 дней.</p>
      <div class="whatif">
        <label class="field" for="cut"><span>Если снизить давление на <b id="cut-val">10</b>% (регулятор давления на вводе)</span>
          <input id="cut" type="range" min="0" max="30" step="1" value="10"></label>
        <div id="whatif-out" class="whatif-out" role="status"></div>
      </div>
      <p class="hint">Оценка исходит из того, что утечки растут как давление в степени ${fmt(bal.leakExponent, 2)} (для жёстких труб показатель 0,5, для гибких до 1,5) и что вся неучтённая вода — утечки. Поэтому это верхняя граница, а не прогноз.</p>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Комплекс</th><th class="r">Давление, МПа</th><th class="r">Подано, м³</th><th class="r">Учтено, м³</th><th class="r">Неучтённая, м³</th><th class="r">Доля</th><th class="r">Потеряно, ₸</th><th class="r">Экономия при снижении, ₸</th></tr></thead><tbody id="bal-rows"></tbody></table></div>
    </section>`)

  // Ползунок пересчитывает экономию на клиенте по данным сервера: утечки ~ давление^N1.
  const rows = el.querySelector('#bal-rows')
  const out = el.querySelector('#whatif-out')
  const slider = el.querySelector('#cut')
  const paint = () => {
    const cut = Number(slider.value) / 100
    el.querySelector('#cut-val').textContent = slider.value
    const share = 1 - (1 - cut) ** bal.leakExponent
    const saved = bal.complexes.map((c) => ({ c, m3: c.nrw * share, money: Math.round(c.nrw * share * bal.tariffWater) }))
    const total = saved.reduce((s, x) => s + x.money, 0)
    out.textContent = cut === 0 ? 'Сдвиньте ползунок, чтобы увидеть оценку.' : `Утечки могут сократиться примерно на ${fmt(share * 100, 1)}%: до ${fmt(saved.reduce((s, x) => s + x.m3, 0))} м³ и ${money(total)} за 30 дней.`
    mount(rows, html`${saved.map(({ c, money: m }) => html`<tr class="link" data-href="#/complex/${c.id}"><td><a href="#/complex/${c.id}"><b>${c.name}</b></a></td><td class="r">${pressureBadge(c.pressure.status, c.pressure.avg)}</td><td class="r num">${fmt(c.supply)}</td><td class="r num">${fmt(c.billed)}</td><td class="r num">${fmt(c.nrw)}</td><td class="r num">${fmt(c.nrwPct, 1)}%</td><td class="r num">${money(c.lostRevenue)}</td><td class="r num">${money(m)}</td></tr>`)}`)
  }
  slider.addEventListener('input', paint)
  paint()
}
