// Счётчики: фильтры, поиск и постраничный список.
import { api } from '../api.js'
import { html, mount, fmt, chip, select, STATUS_TEXT, timeShort } from '../ui.js'

const PAGE = 50
const STATUS_OPTIONS = [
  { value: '', label: 'Любое состояние' },
  { value: 'normal', label: 'Норма' },
  { value: 'notice', label: 'Внимание' },
  { value: 'offline', label: 'Нет связи' },
  { value: 'abnormal', label: 'Авария' },
]

export async function render(el, { isCurrent }) {
  const complexes = await api('/complexes')
  if (!isCurrent()) return
  const state = { status: '', complex: '', q: '', offset: 0 }

  mount(el, html`
    <h1 class="page-title">Водосчётчики</h1>
    <p class="page-sub">Квартирные счётчики DN20 по всему городу.</p>
    <section class="card">
      <div class="card-head"><h2>${chip('meter', 'sun')} Список счётчиков</h2></div>
      <div class="toolbar">
        <input class="input" id="q" type="search" inputmode="numeric" placeholder="Номер квартиры" aria-label="Поиск по номеру квартиры">
        ${select('status', STATUS_OPTIONS, '', 'Состояние счётчика')}
        ${select('complex', [{ value: '', label: 'Все комплексы' }, ...complexes.map((c) => ({ value: c.id, label: c.name }))], '', 'Комплекс')}
        <span class="grow"></span><span class="hint" id="total" aria-live="polite"></span>
      </div>
      <div id="meters-body"></div>
    </section>`)

  const bodyEl = el.querySelector('#meters-body')
  let timer = null
  let seq = 0

  async function load() {
    const mine = ++seq
    try {
      const page = await api('/meters', { status: state.status, complex: state.complex, q: state.q, limit: PAGE, offset: state.offset })
      if (!isCurrent() || mine !== seq) return
      el.querySelector('#total').textContent = `Найдено: ${fmt(page.total)}`
      const to = Math.min(page.offset + PAGE, page.total)
      mount(bodyEl, html`
        <div class="table-wrap">
          <table class="tbl">
            <thead><tr><th>Квартира</th><th>Комплекс</th><th>Дом</th><th>DN</th><th class="r">Сегодня, м³</th><th>Состояние</th><th>Последние данные</th></tr></thead>
            <tbody>${page.items.length
              ? page.items.map((m) => html`<tr><td class="num"><b>${m.no}</b></td><td><a href="#/complex/${m.complex.id}">${m.complex.name}</a></td><td><a href="#/building/${m.building.id}">${m.building.name}</a></td><td><span class="dn">DN${m.dn}</span></td><td class="r">${fmt(m.todayUse, 2)}</td><td><span class="status ${m.status}">${STATUS_TEXT[m.status]}</span></td><td class="hint">${m.lastSeen ? timeShort(m.lastSeen) : 'по расписанию'}</td></tr>`)
              : html`<tr><td colspan="7" class="empty">Счётчики не найдены. Измените фильтры.</td></tr>`}</tbody>
          </table>
        </div>
        <div class="pager"><span class="hint num">${page.total ? `${page.offset + 1}–${to} из ${fmt(page.total)}` : ''}</span><span><button class="btn" id="prev" ${page.offset === 0 ? 'disabled' : ''}>Назад</button> <button class="btn" id="next" ${to >= page.total ? 'disabled' : ''}>Вперёд</button></span></div>`)
      bodyEl.querySelector('#prev')?.addEventListener('click', () => { state.offset = Math.max(0, state.offset - PAGE); load() })
      bodyEl.querySelector('#next')?.addEventListener('click', () => { state.offset += PAGE; load() })
    } catch (err) {
      mount(bodyEl, html`<p class="state error" role="alert">${err.message}</p>`)
    }
  }

  el.querySelector('#status').addEventListener('change', (e) => { state.status = e.target.value; state.offset = 0; load() })
  el.querySelector('#complex').addEventListener('change', (e) => { state.complex = e.target.value; state.offset = 0; load() })
  el.querySelector('#q').addEventListener('input', (e) => {
    clearTimeout(timer)
    timer = setTimeout(() => { state.q = e.target.value.trim(); state.offset = 0; load() }, 250)
  })
  await load()
  return { cleanup: () => clearTimeout(timer) }
}
