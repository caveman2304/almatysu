// Настройки: источники данных и справка по API.
import { api } from '../api.js'
import { html, mount, fmt, chip, timeShort } from '../ui.js'

const SOURCES = [
  { key: 'gis', name: 'ГИС', what: 'Геометрия труб, домов и слоёв грунта' },
  { key: 'scada', name: 'SCADA', what: 'Давление и расход с датчиков на сети' },
  { key: 'billing', name: 'Биллинг', what: 'Потребление по лицевым счетам' },
  { key: 'lab', name: 'Лаборатория', what: 'Остаточный хлор и мутность воды' },
]

const ENDPOINTS = [
  ['GET', '/api/overview?range=today|7d|30d', 'Сводка для главной страницы'],
  ['GET', '/api/complexes', 'Список комплексов'],
  ['GET', '/api/complexes/:id?range=7d|30d', 'Комплекс: показатели, дома, динамика'],
  ['GET', '/api/buildings/:id', 'Дом: квартиры, давление, динамика'],
  ['GET', '/api/meters?status=&complex=&q=&limit=&offset=', 'Список счётчиков с фильтрами'],
  ['GET', '/api/billing', 'Начислено и оплачено за день, 7 и 30 дней, по комплексам'],
  ['GET', '/api/alarms', 'Тревоги'],
  ['GET', '/api/statistics?range=7d|30d', 'Сравнение комплексов'],
  ['GET', '/api/snapshot', 'Единый снимок хаба (ГИС, SCADA, биллинг, лаборатория)'],
  ['POST', '/api/ingest/meters', 'Показания квартирных счётчиков, формат АСДСП 2.0 (нужен токен)'],
  ['GET', '/api/balance', 'Водный баланс по комплексам (подача / учёт / потери)'],
  ['GET', '/api/eco/:раздел', 'Данные раздела Экосистемы: center, roadmap, tasks, gis, scada, orders, inspector, accounting, hr, edms, security, dictionaries, hydromodel, forecast'],
  ['POST', '/api/eco/orders · /api/eco/tasks', 'Создать заявку или задачу; PUT …/:id — сменить статус'],
  ['GET', '/api/portal', 'Личный кабинет абонента (только своя квартира)'],
  ['POST', '/api/ingest/:source', 'Данные источника хаба: gis, scada, billing, lab (нужен токен)'],
]

export async function render(el, { isCurrent }) {
  const [snap, health] = await Promise.all([api('/snapshot'), api('/health')])
  if (!isCurrent()) return

  mount(el, html`
    <h1 class="page-title">Настройки и подключение систем</h1>
    <p class="page-sub">Сейчас платформа работает на демонстрационных данных на ${health.today}. Реальные системы подключаются через API ниже.</p>
    <div class="stack">
      <section class="card">
        <div class="card-head"><h2>${chip('network', 'violet')} Источники данных</h2></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>Система</th><th>Что передаёт</th><th class="r">Записей</th><th class="r">Отбраковано</th><th>Последний приём</th></tr></thead><tbody>
          ${SOURCES.map((s) => {
            const st = snap.sources[s.key]
            return html`<tr><td><b>${s.name}</b></td><td>${s.what}</td><td class="r">${st ? fmt(st.records) : '—'}</td><td class="r">${st ? fmt(st.rejected) : '—'}</td><td>${st ? timeShort(st.lastIngest) : 'нет данных'}</td></tr>`
          })}
        </tbody></table></div>
      </section>
      <section class="card">
        <div class="card-head"><h2>${chip('gear', 'teal')} API платформы</h2></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>Метод</th><th>Адрес</th><th>Назначение</th></tr></thead><tbody>
          ${ENDPOINTS.map(([m, p, d]) => html`<tr><td><span class="dn">${m}</span></td><td><code>${p}</code></td><td>${d}</td></tr>`)}
        </tbody></table></div>
        <h3 style="margin-top:16px;font-size:14px">Отправить показания счётчика</h3>
        <p class="hint">Сервер принимает запись только с токеном, заданным в переменной INGEST_TOKEN. Принимаются показания за текущие сутки.</p>
        <pre>curl -X POST http://localhost:8080/api/ingest/meters \\
  -H "Authorization: Bearer $INGEST_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '[{"meterId":"cx-01-b01-h101","m3":0.52}]'</pre>
      </section>
    </div>`)
}
