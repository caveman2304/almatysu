// Водный баланс: подано в комплексы против учтённого счётчиками, потери и оценка снижения давления.
import { api } from '../api.js'
import { html, mount, fmt, money, chip, pressureBadge } from '../ui.js'

export async function render(el, { isCurrent }) {
  const bal = await api('/balance')
  if (!isCurrent()) return
  mount(el, html`
    <h1 class="page-title">Водный баланс</h1>
    <p class="page-sub">Ежемесячный баланс по зонам учёта: подача в сеть против начисления в биллинге (мероприятие 21 дорожной карты).</p>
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
