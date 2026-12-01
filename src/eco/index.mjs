// «Экосистема АлматыСу»: разделы по Дорожной карте 2026–2028. Данные разделов — демонстрационные,
// детерминированные (выводятся из демо-города); боевые системы подключаются по срокам дорожной карты.
import { hashString } from '../city/prng.mjs'
import { LEAK_EXPONENT, StoreError, PRESSURE_HIGH_MPA } from '../city/store.mjs'
import { ROLE_TITLES, ROLE_SECTIONS, SECTIONS } from '../access.mjs'
import { buildNetwork, SOURCE } from './network.mjs'
import { ROADMAP, TARGETS, SECTION_REFS, itemStatus, itemProgress } from './roadmap.mjs'

const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d
const sum = (a) => a.reduce((x, y) => x + y, 0)
const fmt = (n) => Number(n).toLocaleString('ru-RU')
const col = (key, label, align) => ({ key, label, ...(align ? { align } : {}) })
const num = (key, label) => col(key, label, 'right')

export const ECO_KEYS = ['center', 'roadmap', 'tasks', 'gis', 'scada', 'orders', 'inspector', 'accounting', 'hr', 'edms', 'security', 'dictionaries', 'hydromodel', 'forecast', 'portal']
const ORDER_TYPES = { leak: 'Утечка', pressure: 'Низкое давление', meter: 'Неисправность счётчика', inspection: 'Обход контролёра', other: 'Прочее' }
const ORDER_STATUS = { new: 'Новая', work: 'В работе', done: 'Закрыта' }
const PRIORITY = { high: 'Высокий', normal: 'Обычный' }
const SLA_HOURS = { high: 4, normal: 24 } // допущение: срок устранения; в боевой системе задаётся регламентом

export class Eco {
  #store
  #now
  #done = new Set()
  #orders = []
  #tasks = []
  #seq = 0

  constructor(store, { now = () => new Date() } = {}) {
    this.#store = store
    this.#now = now
    // Заявки заводятся из текущих тревог по счётчикам: критичные → высокий приоритет.
    for (const a of store.alarms().slice(0, 6)) {
      this.#orders.push({
        id: `З-${String(++this.#seq).padStart(4, '0')}`,
        type: a.type === 'comm_lost' ? 'meter' : 'leak',
        complexId: a.complex.id,
        address: `${a.complex.name}, ${a.building.name}, кв. ${a.household.no}`,
        priority: a.level === 'critical' ? 'high' : 'normal',
        status: 'new',
        createdAt: a.ts,
        text: a.type === 'comm_lost' ? 'Нет связи со счётчиком' : 'Аномальный расход воды',
      })
    }
    const soon = ROADMAP.filter((r) => r.end >= now().toISOString().slice(0, 10)).slice(0, 3)
    for (const [i, r] of soon.entries()) this.#tasks.push({ id: `Т-${i + 1}`, title: r.title, owner: r.owner.split(',')[0], due: r.end, done: false })
  }

  #today() {
    return this.#now().toISOString().slice(0, 10)
  }

  hasHousehold(id) {
    return this.#store.city.complexes.some((c) => c.buildings.some((b) => b.households.some((h) => h.id === id)))
  }

  #ref(key) {
    const today = this.#today()
    return (SECTION_REFS[key] ?? []).map((n) => {
      const r = ROADMAP[n - 1]
      const st = itemStatus(r, this.#now(), this.#done.has(n))
      return { n, title: r.title, due: r.due, status: st.text, tone: st.tone, progress: itemProgress(r, this.#now(), this.#done.has(n)), today }
    })
  }

  #roadmapRows() {
    return ROADMAP.map((r) => {
      const st = itemStatus(r, this.#now(), this.#done.has(r.n))
      return { n: r.n, title: r.title, owner: r.owner, due: r.due, status: st.text, tone: st.tone, progress: itemProgress(r, this.#now(), this.#done.has(r.n)), result: r.result, done: this.#done.has(r.n) }
    })
  }

  // ---------- Изменения ----------
  addOrder({ complexId, type, text, priority = 'normal' }) {
    const cx = this.#store.city.complexes.find((c) => c.id === complexId)
    if (!cx) throw new StoreError('Неизвестный комплекс', 400)
    if (!ORDER_TYPES[type]) throw new StoreError('Неизвестный тип заявки', 400)
    if (!PRIORITY[priority]) throw new StoreError('Неизвестный приоритет', 400)
    if (typeof text !== 'string' || !text.trim() || text.length > 300) throw new StoreError('Описание: от 1 до 300 символов', 400)
    const order = { id: `З-${String(++this.#seq).padStart(4, '0')}`, type, complexId, address: cx.name, priority, status: 'new', createdAt: this.#now().toISOString(), text: text.trim() }
    this.#orders.unshift(order)
    return order
  }

  setOrderStatus(id, status) {
    const o = this.#orders.find((x) => x.id === id)
    if (!o) throw new StoreError('Заявка не найдена', 404)
    if (!ORDER_STATUS[status]) throw new StoreError('Неизвестный статус', 400)
    o.status = status
    if (status === 'done') o.closedAt = this.#now().toISOString()
    return o
  }

  addTask({ title, owner, due }) {
    if (typeof title !== 'string' || !title.trim() || title.length > 200) throw new StoreError('Название: от 1 до 200 символов', 400)
    if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new StoreError('Срок в формате ГГГГ-ММ-ДД', 400)
    const t = { id: `Т-${this.#tasks.length + 1}`, title: title.trim(), owner: String(owner ?? '').slice(0, 80), due: due || null, done: false }
    this.#tasks.push(t)
    return t
  }

  toggleTask(id, done) {
    const t = this.#tasks.find((x) => x.id === id)
    if (!t) throw new StoreError('Задача не найдена', 404)
    t.done = Boolean(done)
    return t
  }

  setRoadmapDone(n, done) {
    if (!Number.isInteger(n) || n < 1 || n > ROADMAP.length) throw new StoreError('Нет такого мероприятия', 404)
    if (done) this.#done.add(n)
    else this.#done.delete(n)
    return { n, done: Boolean(done) }
  }

  // ---------- Представления ----------
  view(key, { audit = [], users = [] } = {}) {
    if (!ECO_KEYS.includes(key) || key === 'portal') throw new StoreError('Раздел не найден', 404)
    const v = this[`_${key}`]({ audit, users })
    return { key, kpis: [], tables: [], notes: [], ...v, ref: this.#ref(key), demo: true }
  }

  _center() {
    const st = this.#store
    const o = st.overview('7d')
    const b = st.balance()
    const bill = st.billing().periods['30d']
    const rows = this.#roadmapRows()
    const by = (k) => rows.filter((r) => r.status === k).length
    return {
      title: 'Ситуационный центр',
      subtitle: 'Ключевые показатели предприятия в одном окне (мероприятие 26, срок — 30.11.2027)',
      kpis: [
        { label: 'Водопотребление, 7 дн.', value: `${fmt(o.usage.total)} м³` },
        { label: 'Потери воды (НДВ), 30 дн.', value: `${b.total.nrwPct}%`, hint: `${fmt(b.total.lostRevenue)} ₸ недополучено` },
        { label: 'Активные тревоги', value: st.alarms().length },
        { label: 'Открытые заявки', value: this.#orders.filter((x) => x.status !== 'done').length },
        { label: 'Собираемость платежей', value: `${bill.collectionPct}%` },
        { label: 'Дорожная карта: просрочено', value: by('Просрочено'), hint: `в работе ${by('В работе')}, по плану ${by('По плану')}` },
      ],
      tables: [
        { title: 'Комплексы с наибольшими потерями воды', columns: [col('name', 'Комплекс'), num('nrwPct', 'НДВ, %'), num('supply', 'Подано, м³'), num('lost', 'Потери, ₸')], rows: b.complexes.slice(0, 5).map((c) => ({ name: c.name, nrwPct: c.nrwPct, supply: fmt(c.supply), lost: fmt(c.lostRevenue) })) },
        { title: 'Ближайшие мероприятия дорожной карты', columns: [col('n', '№'), col('title', 'Мероприятие'), col('due', 'Срок'), col('status', 'Статус', 'tag')], rows: rows.filter((r) => r.status !== 'Выполнено' && r.status !== 'По плану').slice(0, 6) },
      ],
    }
  }

  _roadmap() {
    const rows = this.#roadmapRows()
    const by = (k) => rows.filter((r) => r.status === k).length
    return {
      title: 'Дорожная карта',
      subtitle: 'Цифровая трансформация ГКП «Алматы Су», 2026–2028: 31 мероприятие',
      kpis: [
        { label: 'Всего мероприятий', value: rows.length },
        { label: 'Выполнено', value: by('Выполнено') },
        { label: 'В работе', value: by('В работе') },
        { label: 'Просрочено', value: by('Просрочено') },
        { label: 'По плану', value: by('По плану') },
      ],
      tables: [
        { title: 'Мероприятия', columns: [num('n', '№'), col('title', 'Мероприятие'), col('owner', 'Ответственные'), col('due', 'Срок'), col('status', 'Статус', 'tag'), num('progress', 'Готовность, %'), col('result', 'Ожидаемый результат')], rows, action: { kind: 'roadmap', idKey: 'n', flag: 'done' } },
        { title: 'Целевые показатели', columns: [col('title', 'Показатель'), col('plan', 'Цель'), col('fact', 'Факт сейчас')], rows: TARGETS.map((t) => ({ title: t.title, plan: t.plan, fact: itemStatus(ROADMAP[t.n - 1], this.#now(), this.#done.has(t.n)).text })) },
      ],
      notes: ['Статус считается по датам; отметка «выполнено» ставится вручную (руководство, администратор).'],
    }
  }

  _tasks() {
    return {
      title: 'Задачи',
      subtitle: 'Поручения по реализации дорожной карты и отчётность (мероприятие 29: ежеквартально до 10-го числа)',
      kpis: [{ label: 'Открыто', value: this.#tasks.filter((t) => !t.done).length }, { label: 'Закрыто', value: this.#tasks.filter((t) => t.done).length }],
      tables: [{ title: 'Список задач', columns: [col('id', '№'), col('title', 'Задача'), col('owner', 'Исполнитель'), col('due', 'Срок'), col('doneText', 'Статус', 'tag')], rows: this.#tasks.map((t) => ({ ...t, doneText: t.done ? 'Выполнено' : 'Открыта', tone: t.done ? 'ok' : 'info' })), action: { kind: 'task', idKey: 'id', flag: 'done' } }],
      form: { kind: 'task', fields: [{ name: 'title', label: 'Задача' }, { name: 'owner', label: 'Исполнитель' }, { name: 'due', label: 'Срок', type: 'date' }] },
    }
  }

  #complexRows(fn) {
    return this.#store.city.complexes.map((cx, i) => fn(cx, hashString(cx.id), i))
  }

  _gis() {
    const bal = this.#store.balance().complexes
    const cxs = this.#store.city.complexes
    const lines = buildNetwork(cxs.map((c) => ({ id: c.id, name: c.name, lat: c.geo.lat, lon: c.geo.lon, dn: c.dn })))
    const rows = this.#complexRows((cx, h) => {
      const own = lines.filter((l) => l.complexId === cx.id)
      return { name: cx.name, district: cx.geo.district, km: round(sum(own.map((l) => l.km)), 1), pct: 10 + (h % 30), objects: cx.buildings.length * 14 + (h % 40) }
    })
    const km = sum(lines.map((l) => l.km))
    const pct = round(sum(rows.map((r) => r.km * r.pct)) / sum(rows.map((r) => r.km)), 0)
    return {
      title: 'ГИС',
      subtitle: 'Карта Алматы с водопроводными сетями; оцифровка сетей с атрибутами (мероприятие 23, 01.03.2027 – 31.12.2028)',
      kpis: [{ label: 'Длина сетей на карте', value: `${round(km, 1)} км`, hint: 'магистрали и распределительные сети (условная схема)' }, { label: 'Оцифровано (демо)', value: `${pct}%`, hint: 'цель: 60% к концу 2027, 100% к концу 2028' }, { label: 'Объектов в базе', value: fmt(sum(rows.map((r) => r.objects))) }],
      map: {
        points: [
          { id: SOURCE.id, name: SOURCE.name, lat: SOURCE.lat, lon: SOURCE.lon, source: true },
          ...cxs.map((c) => ({ id: c.id, name: c.name, lat: c.geo.lat, lon: c.geo.lon, district: c.geo.district, elevation: c.geo.elevation, pressure: bal.find((b) => b.id === c.id).pressure, nrwPct: bal.find((b) => b.id === c.id).nrwPct, buildings: c.buildings.length })),
        ],
        lines,
      },
      tables: [{ title: 'Покрытие по комплексам', columns: [col('name', 'Комплекс'), col('district', 'Район'), num('km', 'Сети, км'), num('pct', 'Оцифровано, %'), num('objects', 'Объектов')], rows }],
      notes: ['Трассы условные: магистрали идут от водозабора к комплексам по кратчайшим связям. Точные данные придут из ГИС по POST /api/ingest/gis.'],
    }
  }

  _scada() {
    const bal = this.#store.balance().complexes
    const rows = this.#complexRows((cx, h, i) => {
      const b = bal.find((x) => x.id === cx.id)
      const wave = 1 + (i % 4)
      return { name: `НС «${cx.name}»`, complex: cx.name, wave: `${wave}-й этап`, outPressure: round(b.pressure.avg + 0.2, 2), status: 'Не подключена', tone: 'muted' }
    })
    return {
      title: 'SCADA и телеметрия',
      subtitle: 'Подключение насосных станций (мероприятие 22, 01.04.2027 – 31.12.2028)',
      kpis: [{ label: 'Станций в демо-модели', value: rows.length }, { label: 'Подключено', value: 0, hint: 'цель: 40% к концу 2027, 80% к концу 2028' }],
      tables: [{ title: 'Насосные станции', columns: [col('name', 'Станция'), col('complex', 'Комплекс'), col('wave', 'Очередь подключения'), num('outPressure', 'Расчётное давление на выходе, МПа'), col('status', 'Статус', 'tag')], rows }],
      notes: ['Телеметрия поступает через POST /api/ingest/scada. До старта работ станции показаны как «не подключена».'],
    }
  }

  _orders() {
    const open = this.#orders.filter((o) => o.status !== 'done')
    const now = this.#now().getTime()
    const overdue = open.filter((o) => now - Date.parse(o.createdAt) > SLA_HOURS[o.priority] * 3600000)
    return {
      title: 'Заявки и наряды',
      subtitle: 'Электронные наряды и контроль сроков устранения (мероприятие 20, срок — 15.03.2027)',
      kpis: [{ label: 'Открыто', value: open.length }, { label: 'Просрочено по сроку', value: overdue.length, hint: `срок: высокий ${SLA_HOURS.high} ч, обычный ${SLA_HOURS.normal} ч` }, { label: 'Закрыто', value: this.#orders.length - open.length }],
      tables: [{ title: 'Заявки', columns: [col('id', '№'), col('typeText', 'Тип'), col('address', 'Адрес'), col('text', 'Описание'), col('priorityText', 'Приоритет'), col('statusText', 'Статус', 'tag'), col('createdAt', 'Создана', 'time')], rows: this.#orders.map((o) => ({ ...o, typeText: ORDER_TYPES[o.type], priorityText: PRIORITY[o.priority], statusText: ORDER_STATUS[o.status], tone: o.status === 'done' ? 'ok' : o.status === 'work' ? 'info' : 'warn' })), action: { kind: 'order', idKey: 'id', options: ORDER_STATUS, value: 'status' } }],
      form: { kind: 'order', fields: [{ name: 'complexId', label: 'Комплекс', options: this.#store.city.complexes.map((c) => ({ value: c.id, label: c.name })) }, { name: 'type', label: 'Тип', options: Object.entries(ORDER_TYPES).map(([value, label]) => ({ value, label })) }, { name: 'priority', label: 'Приоритет', options: Object.entries(PRIORITY).map(([value, label]) => ({ value, label })) }, { name: 'text', label: 'Описание' }] },
    }
  }

  _inspector() {
    const rows = Array.from({ length: 12 }, (_, i) => {
      const h = hashString(`insp-${i}`)
      const visits = 18 + (h % 14)
      return { name: `Контролёр ${String(i + 1).padStart(2, '0')}`, route: `Маршрут ${(h % 9) + 1}`, visits, photoPct: 82 + (h % 17), gps: 'Включён' }
    })
    return {
      title: 'Мобильный инспектор',
      subtitle: 'GPS-трекинг, электронные акты, фотофиксация показаний (мероприятия 17–19, до 28.02.2027)',
      kpis: [{ label: 'Контролёров по плану', value: 350 }, { label: 'В пилоте (демо)', value: rows.length }, { label: 'Обходов с фото и геометкой', value: `${round(sum(rows.map((r) => r.photoPct)) / rows.length, 0)}%`, hint: 'цель — не менее 90%' }],
      tables: [{ title: 'Пилотная группа (демо)', columns: [col('name', 'Контролёр'), col('route', 'Маршрут'), num('visits', 'Обходов за неделю'), num('photoPct', 'С фото и геометкой, %'), col('gps', 'GPS')], rows }],
      notes: ['Приложение работает как PWA на планшете контролёра (устанавливается на экран «Домой»).'],
    }
  }

  _accounting() {
    const b = this.#store.billing()
    const rows = b.byComplex['30d'].map((c) => ({ name: c.name, billed: fmt(c.billed), paid: fmt(c.paid), debt: fmt(c.billed - c.paid), pct: c.collectionPct }))
    const t = b.periods['30d']
    return {
      title: 'Бухгалтерия и финансы',
      subtitle: 'Расчёты с абонентами, сверка сальдо, дебиторская задолженность (мероприятия 14–16, до 30.03.2027)',
      kpis: [{ label: 'Начислено, 30 дн.', value: `${fmt(t.billed)} ₸` }, { label: 'Оплачено', value: `${fmt(t.paid)} ₸` }, { label: 'Дебиторская задолженность', value: `${fmt(t.billed - t.paid)} ₸` }, { label: 'Собираемость', value: `${t.collectionPct}%` }],
      tables: [{ title: 'Расчёты по комплексам, 30 дней', columns: [col('name', 'Комплекс'), num('billed', 'Начислено, ₸'), num('paid', 'Оплачено, ₸'), num('debt', 'Дебиторка, ₸'), num('pct', 'Собираемость, %')], rows }],
    }
  }

  _hr() {
    const depts = [['Центральная диспетчерская служба', 64], ['Департамент водопроводных сетей', 410], ['Департамент водоотведения', 280], ['Департамент продаж и сервиса', 520], ['Управление автоматизации', 38], ['Бухгалтерия и финансы', 72], ['Прочие подразделения', 190]]
    return {
      title: 'Кадры',
      subtitle: 'Личные дела, штатное расписание, табель, отпуска, обучение (мероприятия 6–8, ввод — 01.06.2027)',
      kpis: [{ label: 'Работников (демо)', value: fmt(sum(depts.map((d) => d[1]))) }, { label: 'Приказов с ЭЦП', value: '0%', hint: 'цель: 100% с 01.06.2027' }],
      tables: [{ title: 'Штат по подразделениям (демо)', columns: [col('name', 'Подразделение'), num('staff', 'Работников')], rows: depts.map(([name, staff]) => ({ name, staff })) }],
      notes: ['Данные демонстрационные; кадровая система передаст данные в Экосистему автоматически.'],
    }
  }

  _edms() {
    const types = [['Входящие', 0], ['Исходящие', 0], ['Внутренние приказы и распоряжения', 0], ['Договоры', 0]]
    return {
      title: 'Электронный документооборот',
      subtitle: 'СЭД с ЭЦП РК (мероприятия 9–11): ТЗ до 31.12.2026, опытная эксплуатация 01–31.01.2027, промышленная — с 01.02.2027',
      kpis: [{ label: 'Внутренних документов с ЭЦП', value: '0%', hint: 'цель: ≥ 80% с 01.02.2027, 100% к концу 2027' }],
      tables: [{ title: 'Реестр по видам документов', columns: [col('name', 'Вид'), num('count', 'В СЭД')], rows: types.map(([name, count]) => ({ name, count })) }],
      notes: ['Раздел показывает будущую структуру; документы появятся после ввода СЭД в опытную эксплуатацию.'],
    }
  }

  _security({ audit, users }) {
    return {
      title: 'Информационная безопасность',
      subtitle: 'Стандарт интеграции и ИБ (мероприятие 2), аудит ИБ — IV квартал 2027 (мероприятие 28)',
      kpis: [{ label: 'Целевая доступность', value: '99,5% / 99,9%', hint: '2027 / 2028' }, { label: 'Учётных записей', value: users.length }, { label: 'Событий входа в журнале', value: audit.length }],
      tables: [
        { title: 'Журнал событий', columns: [col('ts', 'Время', 'time'), col('event', 'Событие'), col('user', 'Пользователь'), col('ip', 'IP'), col('detail', 'Подробности'), col('ok', 'Результат', 'tag')], rows: audit.slice(0, 50).map((e) => ({ ...e, ok: e.ok ? 'Успешно' : 'Отказ', tone: e.ok ? 'ok' : 'bad' })) },
        { title: 'Роли и доступ к разделам', columns: [col('role', 'Роль'), num('count', 'Разделов'), col('sections', 'Разделы')], rows: Object.entries(ROLE_TITLES).map(([role, title]) => ({ role: title, count: ROLE_SECTIONS[role].length, sections: ROLE_SECTIONS[role].map((k) => SECTIONS.find((s) => s.key === k)?.title).join(', ') })) },
      ],
    }
  }

  _dictionaries({ users }) {
    const c = this.#store.city
    const buildings = sum(c.complexes.map((x) => x.buildings.length))
    const households = sum(c.complexes.map((x) => sum(x.buildings.map((b) => b.households.length))))
    return {
      title: 'Единые справочники',
      subtitle: 'Абонент, объект сети, прибор учёта, сотрудник, договор — один код во всех системах (мероприятие 3)',
      kpis: [{ label: 'Абонентов', value: fmt(households) }, { label: 'Объектов сети', value: fmt(c.complexes.length + buildings) }, { label: 'Приборов учёта', value: fmt(households + buildings) }, { label: 'Договоров', value: fmt(households) }],
      tables: [{ title: 'Справочники', columns: [col('name', 'Справочник'), num('count', 'Записей'), col('key', 'Ключ'), col('source', 'Источник')], rows: [
        { name: 'Абонент', count: fmt(households), key: 'ID квартиры, напр. cx-01-b01-h101', source: 'Биллинг' },
        { name: 'Объект сети', count: fmt(c.complexes.length + buildings), key: 'ID комплекса / дома', source: 'ГИС' },
        { name: 'Прибор учёта', count: fmt(households + buildings), key: 'ID счётчика (АСДСП 2.0)', source: 'АСДСП 2.0' },
        { name: 'Сотрудник', count: users.length, key: 'Логин', source: 'Кадровая система' },
        { name: 'Договор', count: fmt(households), key: 'ID квартиры', source: 'Биллинг' },
      ] }],
    }
  }

  _hydromodel() {
    const bal = this.#store.balance().complexes
    const rows = bal.map((c) => {
      const cut = c.nrw * (1 - 0.9 ** LEAK_EXPONENT)
      return { name: c.name, avg: c.pressure.avg, low: c.pressure.lowBuildings, high: c.pressure.highBuildings, nrwPct: c.nrwPct, save: round(cut, 1), money: fmt(Math.round(cut * this.#store.tariff.water)) }
    })
    return {
      title: 'Гидромодель',
      subtitle: 'Режимы давления, поиск утечек, планирование реконструкции (мероприятие 24, 01.06.2027 – 31.12.2027)',
      kpis: [{ label: 'Домов с недостаточным давлением', value: sum(rows.map((r) => r.low)) }, { label: `Домов выше ${PRESSURE_HIGH_MPA} МПа`, value: sum(rows.map((r) => r.high)) }, { label: 'Экономия при −10% давления', value: `${fmt(round(sum(rows.map((r) => r.save)), 0))} м³ / 30 дн.`, hint: `утечки ~ давление^${LEAK_EXPONENT}` }],
      tables: [{ title: 'Сценарий: снижение давления на 10% там, где оно избыточно', columns: [col('name', 'Комплекс'), num('avg', 'Давление, МПа'), num('low', 'Мало напора, домов'), num('high', 'Избыток, домов'), num('nrwPct', 'НДВ, %'), num('save', 'Меньше потерь, м³'), num('money', '≈ ₸')], rows }],
      notes: ['Расчёт упрощённый (степенная зависимость утечек от давления); полноценная гидромодель строится на данных ГИС и SCADA.'],
    }
  }

  _forecast() {
    const c = this.#store.city
    const last = c.days.length
    const rows = c.complexes.map((cx) => {
      const series = c.days.map((_, i) => sum(cx.buildings.map((b) => sum(b.households.map((h) => h.daily[i])))))
      // Прогноз на завтра: среднее по тому же дню недели за 4 недели, скорректированное на недавний уровень.
      const same = [7, 14, 21, 28].map((k) => series[last - k]).filter((v) => v !== undefined)
      const base = sum(same) / same.length
      const recent = sum(series.slice(-7)) / 7
      const prevWeek = sum(series.slice(-14, -7)) / 7
      const tomorrow = base * (recent / prevWeek)
      const bal = this.#store.balance().complexes.find((x) => x.id === cx.id)
      const age = this.#now().getUTCFullYear() - Number(cx.commissioned.slice(0, 4))
      const risk = round(bal.pressure.highBuildings * 12 + bal.nrwPct * 4 + age * 3 + (hashString(cx.id) % 10), 0)
      return { name: cx.name, tomorrow: round(tomorrow, 1), recent: round(recent, 1), risk, level: risk > 60 ? 'Высокий' : risk > 40 ? 'Средний' : 'Низкий', tone: risk > 60 ? 'bad' : risk > 40 ? 'warn' : 'ok' }
    })
    return {
      title: 'Прогнозы',
      subtitle: 'Прогноз потребления и риска аварийности (мероприятие 27, 01.07.2027 – 31.12.2027)',
      kpis: [{ label: 'Прогноз на завтра', value: `${fmt(round(sum(rows.map((r) => r.tomorrow)), 0))} м³` }, { label: 'Комплексов с высоким риском', value: rows.filter((r) => r.level === 'Высокий').length }],
      tables: [{ title: 'По комплексам', columns: [col('name', 'Комплекс'), num('recent', 'Среднее за 7 дн., м³/сут'), num('tomorrow', 'Прогноз на завтра, м³'), num('risk', 'Балл риска'), col('level', 'Риск аварий', 'tag')], rows: rows.sort((a, b) => b.risk - a.risk) }],
      notes: ['Статистическая модель (тот же день недели × недавний тренд); балл риска = перепады давления, потери воды, возраст сети. Не заменяет ИИ-модель из мероприятия 27.'],
    }
  }

  // Личный кабинет абонента: только своя квартира.
  portal(householdId) {
    const entry = this.#store.city.complexes.flatMap((cx) => cx.buildings.flatMap((b) => b.households.map((h) => ({ cx, b, h })))).find((e) => e.h.id === householdId)
    if (!entry) throw new StoreError('Квартира не найдена', 404)
    const { cx, b, h } = entry
    const t = this.#store.tariff
    const rate = t.water + t.sewage
    const days = this.#store.days.slice(-30)
    const vol = h.daily.slice(-30)
    const month = sum(vol)
    return {
      title: 'Личный кабинет',
      subtitle: `${cx.name}, ${b.name}, кв. ${h.no}`,
      kpis: [{ label: 'Расход за 30 дней', value: `${round(month, 1)} м³` }, { label: 'К оплате (30 дн.)', value: `${fmt(Math.round(month * rate))} ₸` }, { label: 'Тариф', value: `${rate} ₸/м³`, hint: `вода ${t.water} + водоотведение ${t.sewage}` }, { label: 'Счётчик', value: { normal: 'Исправен', notice: 'Повышенный расход', abnormal: 'Аномальный расход', offline: 'Нет связи' }[h.status] }],
      tables: [{ title: 'Последние 14 дней', columns: [col('day', 'Дата'), num('vol', 'Расход, м³'), num('sum', 'Начислено, ₸')], rows: days.slice(-14).reverse().map((d, i) => ({ day: d, vol: vol.slice(-14).reverse()[i], sum: fmt(Math.round(vol.slice(-14).reverse()[i] * rate)) })) }],
      notes: ['Оплата, передача показаний и заявки появятся в личном кабинете по мероприятию 25 (до 31.07.2027).'],
      demo: true,
      key: 'portal',
      ref: this.#ref('portal'),
    }
  }
}
