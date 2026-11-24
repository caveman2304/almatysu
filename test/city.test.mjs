import test from 'node:test'
import assert from 'node:assert/strict'
import { generateCity, HISTORY_DAYS } from '../src/city/generate.mjs'
import { CityStore, StoreError, requiredMpa, LEAK_EXPONENT } from '../src/city/store.mjs'

const FIXED_NOW = new Date('2026-11-19T09:00:00Z')
const makeStore = () => new CityStore(generateCity({ today: FIXED_NOW }), { now: () => FIXED_NOW })

test('город: 10 комплексов, 103 дома, история за 60 суток', () => {
  const city = generateCity({ today: FIXED_NOW })
  assert.equal(city.complexes.length, 10)
  assert.equal(city.complexes.reduce((s, c) => s + c.buildings.length, 0), 103)
  assert.equal(city.days.length, HISTORY_DAYS)
  assert.equal(city.days.at(-1), '2026-11-19')
})

test('одинаковый seed даёт одинаковый город', () => {
  const a = generateCity({ today: FIXED_NOW, seed: 7 })
  const b = generateCity({ today: FIXED_NOW, seed: 7 })
  assert.deepEqual(a.complexes[0].buildings[0].series, b.complexes[0].buildings[0].series)
})

test('сводка: потери положительные, доли в сумме 100%, рейтинг по убыванию', () => {
  const o = makeStore().overview('today')
  assert.ok(o.usage.lossRate > 2 && o.usage.lossRate < 12, `потери ${o.usage.lossRate}`)
  const pct = o.share.reduce((s, x) => s + x.pct, 0)
  assert.ok(Math.abs(pct - 100) < 0.5, `доли ${pct}`)
  const uses = o.ranking.map((r) => r.use)
  assert.deepEqual(uses, [...uses].sort((a, b) => b - a))
  assert.equal(o.ranking.length, 5)
  assert.equal(o.trend.use.length, 7)
})

test('счётчики: online + offline + abnormal = total', () => {
  const o = makeStore().overview()
  const m = o.meterStatus
  assert.equal(m.online + m.offline + m.abnormal, m.total)
  assert.equal(o.kpis.metersTotal, o.kpis.households)
})

test('период 7d суммирует семь суток, 30d больше 7d', () => {
  const store = makeStore()
  const week = store.overview('7d').usage.total
  const month = store.overview('30d').usage.total
  const day = store.overview('today').usage.total
  assert.ok(week > day * 5 && week < day * 9)
  assert.ok(month > week * 3)
})

test('неизвестный период вызывает StoreError', () => {
  assert.throws(() => makeStore().overview('year'), StoreError)
  assert.throws(() => makeStore().complex('cx-01', 'today'), StoreError)
})

test('комплекс и дом: дом = сумма квартир с потерями', () => {
  const store = makeStore()
  const b = store.building('cx-02-b04')
  const householdsSum = b.households.reduce((s, h) => s + h.todayUse, 0)
  assert.ok(b.today.total >= householdsSum - 0.5 && b.today.total <= householdsSum * 1.05 + 0.5)
  const cx = store.complex('cx-02')
  assert.equal(cx.buildings.length, 10)
  assert.equal(cx.siblings.length, 10)
})

test('тревоги выводятся из статусов счётчиков и отсортированы по важности', () => {
  const store = makeStore()
  const alarms = store.alarms()
  const o = store.overview()
  const total = o.alarms.critical + o.alarms.general + o.alarms.info
  assert.equal(total, alarms.length)
  const rank = { critical: 0, general: 1, info: 2 }
  for (let i = 1; i < alarms.length; i++) assert.ok(rank[alarms[i - 1].level] <= rank[alarms[i].level])
  assert.ok(alarms.every((a) => a.ts <= FIXED_NOW.toISOString()))
})

test('приём показаний: пересчитывает дом и статус счётчика', () => {
  const store = makeStore()
  const before = store.building('cx-01-b01')
  const target = before.households[0]
  const out = store.applyReadings([{ meterId: target.id, m3: 12 }])
  assert.equal(out.accepted, 1)
  const after = store.building('cx-01-b01')
  assert.equal(after.households[0].status, 'abnormal')
  assert.ok(after.today.total > before.today.total + 10)
  assert.ok(store.alarms().some((a) => a.level === 'critical' && a.household.id === target.id))
})

test('приём показаний отклоняет чужие сутки, отрицательные и нечисловые значения', () => {
  const store = makeStore()
  const id = store.building('cx-01-b01').households[0].id
  const { accepted, rejected } = store.applyReadings([
    { meterId: id, m3: -1 },
    { meterId: id, m3: 'x' },
    { meterId: id, m3: 1, ts: '2026-11-01T00:00:00Z' },
    { meterId: id, m3: 1, ts: 'не дата' },
    null,
  ])
  assert.equal(accepted, 0)
  assert.equal(rejected.length, 5)
})

test('список счётчиков: фильтр по статусу и поиск по номеру', () => {
  const store = makeStore()
  const all = store.meters({ limit: 10 })
  assert.equal(all.items.length, 10)
  assert.ok(all.total > 1000)
  const offline = store.meters({ status: 'offline', limit: 200 })
  assert.ok(offline.items.every((m) => m.status === 'offline'))
  const found = store.meters({ query: '102', limit: 200 })
  assert.ok(found.items.every((m) => String(m.no).includes('102') || m.id.includes('102')))
})

test('почасовая кривая нормирована: сумма 24 часов равна суточному объёму', async () => {
  const { HOURLY } = await import('../src/city/store.mjs')
  const sum = HOURLY.reduce((a, b) => a + b, 0)
  assert.ok(Math.abs(sum - 24) < 1e-9, `сумма ${sum}`)
})

test('дом с повышенным расходом в квартире помечен как требующий проверки', () => {
  const store = makeStore()
  const id = store.building('cx-01-b01').households[0].id
  store.applyReadings([{ meterId: id, m3: 9 }])
  const row = store.complex('cx-01').buildings.find((b) => b.id === 'cx-01-b01')
  assert.equal(row.meterStatus, 'attention')
})

test('биллинг: начислено = объём × тариф, периоды сходятся с таблицей комплексов и графиком', () => {
  const store = new CityStore(generateCity({ today: FIXED_NOW }), { now: () => FIXED_NOW, tariff: { water: 100, sewage: 50 } })
  const b = store.billing()
  assert.equal(b.tariff.total, 150)
  for (const key of ['today', '7d', '30d']) {
    const p = b.periods[key]
    assert.ok(Math.abs(p.billed - p.volume * 150) < 150, `${key}: ${p.billed} vs ${p.volume * 150}`)
    const sum = b.byComplex[key].reduce((s, c) => s + c.billed, 0)
    assert.ok(Math.abs(sum - p.billed) <= 10, `${key}: сумма комплексов ${sum} против ${p.billed}`)
    assert.ok(p.collectionPct > 80 && p.collectionPct < 105)
  }
  assert.equal(b.periods.today.billed, b.series.billed.at(-1))
  assert.equal(b.series.days.length, 30)
  assert.ok(b.periods['30d'].billed > b.periods['7d'].billed * 3)
})

test('биллинг: приём показания сразу меняет выручку за сегодня', () => {
  const store = makeStore()
  const before = store.billing().periods.today.billed
  const id = store.building('cx-01-b01').households[0].id
  store.applyReadings([{ meterId: id, m3: 5 }])
  assert.ok(store.billing().periods.today.billed > before)
})

test('давление: норма напора растёт с этажностью, у комплексов есть координаты и статус', () => {
  assert.equal(requiredMpa(1), 0.098)
  assert.ok(requiredMpa(9) > requiredMpa(5))
  const o = makeStore().overview()
  assert.equal(o.complexes.length, 10)
  for (const c of o.complexes) {
    assert.ok(c.geo.lat > 43 && c.geo.lat < 43.4 && c.geo.lon > 76.7 && c.geo.lon < 77.1, c.name)
    assert.ok(c.pressure.avg > 0.3 && c.pressure.avg < 0.6, `${c.name}: ${c.pressure.avg}`)
    assert.ok(['ok', 'watch', 'low', 'high'].includes(c.pressure.status))
  }
  // Высокие участки получают меньше напора, чем низкие.
  const byElev = [...o.complexes].sort((a, b) => a.geo.elevation - b.geo.elevation)
  assert.ok(byElev[0].pressure.avg > byElev.at(-1).pressure.avg)
})

test('дом и комплекс отдают давление по этажности', () => {
  const store = makeStore()
  const b = store.building('cx-01-b01')
  assert.equal(b.today.requiredMpa, requiredMpa(b.info.floors))
  assert.equal(b.today.pressureStatus, b.today.pressureMpa < b.today.requiredMpa ? 'low' : b.today.pressureMpa > 0.55 ? 'high' : 'ok')
  const rows = store.complex('cx-01').buildings
  assert.ok(rows.every((r) => r.pressureMpa > 0 && r.requiredMpa > 0 && r.pressureStatus))
})

test('баланс воды: подано = учтено + неучтённая, деньги по тарифу на воду', () => {
  const store = new CityStore(generateCity({ today: FIXED_NOW }), { now: () => FIXED_NOW, tariff: { water: 100, sewage: 50 } })
  const b = store.balance()
  assert.equal(b.leakExponent, LEAK_EXPONENT)
  assert.equal(b.complexes.length, 10)
  for (const c of b.complexes) {
    assert.ok(Math.abs(c.supply - c.billed - c.nrw) < 0.2, c.name)
    assert.ok(c.nrwPct > 0 && c.nrwPct < 20, `${c.name}: ${c.nrwPct}`)
    assert.ok(Math.abs(c.lostRevenue - c.nrw * 100) < 60)
  }
  const pcts = b.complexes.map((c) => c.nrwPct)
  assert.deepEqual(pcts, [...pcts].sort((a, c) => c - a))
  assert.ok(Math.abs(b.total.nrw - b.complexes.reduce((s, c) => s + c.nrw, 0)) < 0.5)
})
