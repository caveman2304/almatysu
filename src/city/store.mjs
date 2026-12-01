// Хранилище города и все расчёты для экранов: агрегаты, динамика, рейтинги, тревоги.
import { CITY_LOSS_FACTOR, HOUSEHOLD_DN, MAIN_DN, PEOPLE_PER_HOUSEHOLD, isoDate, meterStatus, sumDay } from './generate.mjs'
import { hashString } from './prng.mjs'

// Условный тариф для демо (₸ за м³). Настоящий тариф задаётся через TARIFF_WATER и TARIFF_SEWAGE.
export const DEFAULT_TARIFF = Object.freeze({ water: 100, sewage: 50 })
const PAY_LAG_DAYS = 3 // оплата приходит через несколько суток после начисления

// Давление: ориентир по нормам для жилых домов — 10 м напора для одноэтажного дома и по 4 м на каждый следующий этаж.
const MPA_PER_METER = 0.00981
export const PRESSURE_HIGH_MPA = 0.55 // выше этого растут утечки и износ труб
export const LEAK_EXPONENT = 1.15 // утечки ~ давление^N1; допущение: диапазон 0,5 (жёсткие трубы) – 1,5 (гибкие), 1,15 как среднее для смешанной сети

export const requiredMpa = (floors) => Math.round((10 + 4 * (floors - 1)) * MPA_PER_METER * 1000) / 1000

function buildingPressure(b) {
  const required = requiredMpa(b.floors)
  const status = b.pressureMpa < required ? 'low' : b.pressureMpa > PRESSURE_HIGH_MPA ? 'high' : 'ok'
  return { pressureMpa: b.pressureMpa, requiredMpa: required, pressureStatus: status }
}

export const RANGE_DAYS = Object.freeze({ today: 1, '7d': 7, '30d': 30 })

// Типовая суточная кривая водопотребления (24 значения, среднее около 1).
const HOURLY_SHAPE = [
  0.35, 0.3, 0.28, 0.3, 0.4, 0.7, 1.2, 1.6, 1.4, 1.1, 0.95, 0.9,
  0.95, 0.9, 0.85, 0.9, 1.0, 1.3, 1.6, 1.5, 1.2, 0.9, 0.65, 0.45,
]
// Нормируем на среднее, чтобы сумма за сутки давала ровно суточный объём.
export const HOURLY = Object.freeze(HOURLY_SHAPE.map((v) => v / (HOURLY_SHAPE.reduce((a, b) => a + b, 0) / 24)))

const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d
const sum = (arr) => arr.reduce((a, b) => a + b, 0)
const sumSeries = (list) => list[0].map((_, i) => sum(list.map((s) => s[i])))

export class StoreError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.name = 'StoreError'
    this.status = status
  }
}

function windowTotal(series, days, back = 0) {
  const end = series.length - back * days
  return sum(series.slice(Math.max(0, end - days), end))
}

function changePct(current, previous) {
  if (!previous) return null
  return round(((current - previous) / previous) * 100, 1)
}

export function almatyHour(date) {
  const hour = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Almaty' }).format(date)
  return Number(hour) % 24
}

export class CityStore {
  #city
  #now
  #byHousehold = new Map()
  #tariff

  constructor(city, { now = () => new Date(), tariff = DEFAULT_TARIFF } = {}) {
    this.#city = city
    this.#now = now
    this.#tariff = tariff
    for (const cx of city.complexes) {
      for (const b of cx.buildings) {
        for (const h of b.households) this.#byHousehold.set(h.id, { household: h, building: b, complex: cx })
      }
    }
  }

  get city() {
    return this.#city
  }

  get days() {
    return this.#city.days
  }

  get today() {
    return this.#city.days[this.#city.days.length - 1]
  }

  // ---------- Ряды ----------
  #complexSeries(cx) {
    return sumSeries(cx.buildings.map((b) => b.series)).map((v) => v * cx.loss)
  }

  #citySeries() {
    return sumSeries(this.#city.complexes.map((cx) => this.#complexSeries(cx))).map((v) => v * CITY_LOSS_FACTOR)
  }

  #householdSeries() {
    const all = this.#city.complexes.flatMap((cx) => cx.buildings.flatMap((b) => b.households.map((h) => h.daily)))
    return sumSeries(all)
  }

  #meterCounts(households) {
    const counts = { online: 0, offline: 0, abnormal: 0, total: households.length }
    for (const h of households) {
      if (h.status === 'offline') counts.offline += 1
      else if (h.status === 'abnormal') counts.abnormal += 1
      else counts.online += 1
    }
    return counts
  }

  #lastDays(series, n = 7) {
    return { days: this.days.slice(-n), use: series.slice(-n).map((v) => round(v, 1)) }
  }

  #flowNow(todayUse) {
    return round((todayUse / 24) * HOURLY[almatyHour(this.#now())], 1)
  }

  // Давление по комплексу: среднее и число домов, где напора не хватает верхним этажам.
  #pressure(cx) {
    const rows = cx.buildings.map(buildingPressure)
    const ps = rows.map((r) => r.pressureMpa)
    const low = rows.filter((r) => r.pressureStatus === 'low').length
    const high = rows.filter((r) => r.pressureStatus === 'high').length
    const status = low === 0 ? (high > 0 ? 'high' : 'ok') : low / rows.length >= 0.3 ? 'low' : 'watch'
    return { avg: round(sum(ps) / ps.length, 3), min: Math.min(...ps), max: Math.max(...ps), lowBuildings: low, highBuildings: high, status }
  }

  // Баланс воды за период: подано в комплекс минус учтено квартирными счётчиками.
  #balanceRow(cx, n = 30) {
    const supply = windowTotal(this.#complexSeries(cx), n)
    const billed = windowTotal(sumSeries(cx.buildings.flatMap((b) => b.households.map((h) => h.daily))), n)
    const nrw = supply - billed
    return { supply, billed, nrw, nrwPct: (nrw / supply) * 100 }
  }

  #allHouseholds() {
    return [...this.#byHousehold.values()]
  }

  // ---------- Главная ----------
  overview(range = 'today') {
    const n = RANGE_DAYS[range]
    if (!n) throw new StoreError(`Неизвестный период: ${range}`)

    const city = this.#citySeries()
    const households = this.#householdSeries()
    const todayUse = city[city.length - 1]
    const yesterdayUse = city[city.length - 2]
    const complexes = this.#city.complexes
    const buildingCount = sum(complexes.map((c) => c.buildings.length))
    const householdCount = this.#byHousehold.size
    const meters = this.#meterCounts(this.#allHouseholds().map((e) => e.household))

    const rangeTotal = windowTotal(city, n)
    const rangePrev = windowTotal(city, n, 1)
    const perCapita = rangeTotal / (householdCount * PEOPLE_PER_HOUSEHOLD * n)
    const perCapitaPrev = rangePrev / (householdCount * PEOPLE_PER_HOUSEHOLD * n)
    const unit = rangeTotal / buildingCount
    const unitPrev = rangePrev / buildingCount
    const lossRate = (1 - windowTotal(households, n) / rangeTotal) * 100

    const perComplex = complexes.map((cx) => {
      const series = this.#complexSeries(cx)
      return {
        id: cx.id,
        name: cx.name,
        dn: cx.dn,
        use: series[series.length - 1],
        buildings: cx.buildings.length,
        households: sum(cx.buildings.map((b) => b.households.length)),
        geo: cx.geo,
        pressure: this.#pressure(cx),
        nrwPct: round(this.#balanceRow(cx).nrwPct, 1),
      }
    })
    const ranked = [...perComplex].sort((a, b) => b.use - a.use)
    const complexUseTotal = sum(perComplex.map((c) => c.use))
    const top = ranked.slice(0, 5)
    const othersUse = complexUseTotal - sum(top.map((c) => c.use))

    const alarms = this.alarms()
    const alarmCounts = { critical: 0, general: 0, info: 0 }
    for (const a of alarms) alarmCounts[a.level] += 1
    const alarmsByComplex = new Map()
    for (const a of alarms) alarmsByComplex.set(a.complex.id, (alarmsByComplex.get(a.complex.id) ?? 0) + 1)

    const buildingDns = complexes.flatMap((c) => c.buildings.map((b) => b.dn))

    return {
      generatedAt: this.#now().toISOString(),
      today: this.today,
      range,
      kpis: {
        todayUse: round(todayUse, 1),
        todayUseChangePct: changePct(todayUse, yesterdayUse),
        flowNow: this.#flowNow(todayUse),
        complexes: complexes.length,
        buildings: buildingCount,
        households: householdCount,
        metersOnline: meters.online,
        metersTotal: meters.total,
        onlinePct: round((meters.online / meters.total) * 100, 1),
      },
      supply: {
        main: { dn: MAIN_DN, todaySupply: round(todayUse, 1) },
        complexMains: { dnMin: Math.min(...complexes.map((c) => c.dn)), dnMax: Math.max(...complexes.map((c) => c.dn)), count: complexes.length },
        buildingPipes: { dnMin: Math.min(...buildingDns), dnMax: Math.max(...buildingDns), count: buildingCount },
        householdMeters: { dn: HOUSEHOLD_DN, count: householdCount },
      },
      usage: {
        range,
        total: round(rangeTotal, 1),
        totalChangePct: changePct(rangeTotal, rangePrev),
        perCapita: round(perCapita, 3),
        perCapitaChangePct: changePct(perCapita, perCapitaPrev),
        unitUse: round(unit, 1),
        unitUseChangePct: changePct(unit, unitPrev),
        lossRate: round(lossRate, 1),
      },
      ranking: top.map((c) => ({ id: c.id, name: c.name, use: round(c.use, 1) })),
      meterStatus: meters,
      trend: {
        days: this.days.slice(-7),
        use: city.slice(-7).map((v) => round(v, 1)),
        avgFlow: city.slice(-7).map((v) => round(v / 24, 1)),
      },
      share: [
        ...top.map((c) => ({ id: c.id, name: c.name, use: round(c.use, 1), pct: round((c.use / complexUseTotal) * 100, 1) })),
        { id: null, name: 'Остальные', use: round(othersUse, 1), pct: round((othersUse / complexUseTotal) * 100, 1) },
      ],
      alarms: { ...alarmCounts, latest: alarms.slice(0, 3) },
      complexes: perComplex.map((c) => ({ ...c, use: round(c.use, 1), alarms: alarmsByComplex.get(c.id) ?? 0 })),
    }
  }

  // ---------- Комплекс ----------
  #findComplex(id) {
    const cx = this.#city.complexes.find((c) => c.id === id)
    if (!cx) throw new StoreError('Комплекс не найден', 404)
    return cx
  }

  complexList() {
    return this.#city.complexes.map((cx) => ({ id: cx.id, name: cx.name }))
  }

  complex(id, range = '7d') {
    const cx = this.#findComplex(id)
    const n = RANGE_DAYS[range]
    if (!n || n === 1) throw new StoreError(`Период должен быть 7d или 30d, получено: ${range}`)

    const series = this.#complexSeries(cx)
    const households = cx.buildings.flatMap((b) => b.households)
    const todayUse = series[series.length - 1]
    const yesterday = series[series.length - 2]
    const people = households.length * PEOPLE_PER_HOUSEHOLD
    const total = windowTotal(series, n)
    const prev = windowTotal(series, n, 1)

    return {
      info: {
        id: cx.id,
        name: cx.name,
        buildings: cx.buildings.length,
        households: households.length,
        mainDn: cx.dn,
        commissioned: cx.commissioned,
        district: cx.geo.district,
        pressure: this.#pressure(cx),
      },
      today: {
        use: round(todayUse, 1),
        useChangePct: changePct(todayUse, yesterday),
        avgFlow: round(todayUse / 24, 1),
        avgFlowChangePct: changePct(todayUse / 24, yesterday / 24),
        perCapita: round(todayUse / people, 2),
        perCapitaChangePct: changePct(todayUse / people, yesterday / people),
      },
      meterStatus: this.#meterCounts(households),
      analysis: {
        range,
        total: round(total, 1),
        totalChangePct: changePct(total, prev),
        dailyAvg: round(total / n, 1),
        dailyAvgChangePct: changePct(total / n, prev / n),
        avgFlow: round(total / n / 24, 1),
        avgFlowChangePct: changePct(total / n / 24, prev / n / 24),
      },
      trend: this.#lastDays(series),
      buildings: cx.buildings.map((b) => {
        const today = b.series[b.series.length - 1]
        const month = windowTotal(b.series, 30)
        const monthPrev = windowTotal(b.series, 30, 1)
        return {
          id: b.id,
          name: b.name,
          index: b.index,
          dn: b.dn,
          households: b.households.length,
          todayUse: round(today, 1),
          monthOnMonthPct: changePct(month, monthPrev),
          last30Use: round(month, 1),
          avgFlow: round(today / 24, 2),
          ...buildingPressure(b),
          meterStatus: b.households.some((h) => h.status !== 'normal') ? 'attention' : 'normal',
        }
      }),
      siblings: this.complexList(),
    }
  }

  // ---------- Дом ----------
  #findBuilding(id) {
    for (const cx of this.#city.complexes) {
      const b = cx.buildings.find((x) => x.id === id)
      if (b) return { cx, b }
    }
    throw new StoreError('Дом не найден', 404)
  }

  buildingList() {
    return this.#city.complexes.flatMap((cx) => cx.buildings.map((b) => ({ id: b.id, name: b.name, complexId: cx.id, complexName: cx.name })))
  }

  building(id) {
    const { cx, b } = this.#findBuilding(id)
    const todayUse = b.series[b.series.length - 1]
    const yesterday = b.series[b.series.length - 2]
    const avg = todayUse / 24
    const rate = this.#tariff.water + this.#tariff.sewage
    const billedSum = (days) => b.households.reduce((s, h) => s + h.daily.slice(-days).reduce((a, v) => a + v, 0), 0) * rate

    return {
      info: {
        id: b.id,
        name: b.name,
        complex: { id: cx.id, name: cx.name },
        households: b.households.length,
        floors: b.floors,
        unitsPerFloor: b.unitsPerFloor,
        mainDn: b.dn,
        commissioned: cx.commissioned,
      },
      today: {
        total: round(todayUse, 1),
        totalChangePct: changePct(todayUse, yesterday),
        avgPerHousehold: round(todayUse / b.households.length, 2),
        avgPerHouseholdChangePct: changePct(todayUse / b.households.length, yesterday / b.households.length),
        peakFlow: round(avg * Math.max(...HOURLY), 2),
        minFlow: round(avg * Math.min(...HOURLY), 2),
        ...buildingPressure(b),
      },
      billing: { rate, today: Math.round(billedSum(1)), d30: Math.round(billedSum(30)) },
      trend: this.#lastDays(b.series),
      meterStatus: this.#meterCounts(b.households),
      households: b.households.map((h) => ({
        id: h.id,
        no: h.no,
        floor: h.floor,
        unit: h.unit,
        dn: h.dn,
        todayUse: round(h.daily[h.daily.length - 1], 2),
        billedToday: Math.round(h.daily[h.daily.length - 1] * rate),
        status: h.status,
      })),
      siblings: cx.buildings.map((x) => ({ id: x.id, name: x.name })),
    }
  }

  // ---------- Счётчики ----------
  meters({ status, complexId, query, limit = 50, offset = 0 } = {}) {
    let rows = this.#allHouseholds()
    if (status) rows = rows.filter((e) => e.household.status === status)
    if (complexId) rows = rows.filter((e) => e.complex.id === complexId)
    if (query) rows = rows.filter((e) => String(e.household.no).includes(query) || e.household.id.includes(query))
    const total = rows.length
    const page = rows.slice(offset, offset + limit).map(({ household: h, building: b, complex: cx }) => ({
      id: h.id,
      no: h.no,
      complex: { id: cx.id, name: cx.name },
      building: { id: b.id, name: b.name },
      dn: h.dn,
      todayUse: round(h.daily[h.daily.length - 1], 2),
      status: h.status,
      lastSeen: h.lastSeen,
    }))
    return { total, limit, offset, items: page }
  }

  // ---------- Статистика ----------
  statistics(range = '30d') {
    const n = RANGE_DAYS[range]
    if (!n || n === 1) throw new StoreError(`Период должен быть 7d или 30d, получено: ${range}`)
    return {
      range,
      days: this.days.slice(-n),
      complexes: this.#city.complexes.map((cx) => {
        const series = this.#complexSeries(cx)
        const total = windowTotal(series, n)
        const prev = windowTotal(series, n, 1)
        const households = sum(cx.buildings.map((b) => b.households.length))
        return {
          id: cx.id,
          name: cx.name,
          total: round(total, 1),
          changePct: changePct(total, prev),
          perHousehold: round(total / households / n, 3),
          pressure: this.#pressure(cx),
          series: series.slice(-n).map((v) => round(v, 1)),
        }
      }),
    }
  }

  get tariff() {
    return { water: this.#tariff.water, sewage: this.#tariff.sewage }
  }

  setTariff({ water, sewage }) {
    const ok = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100000
    if (!ok(water) || !ok(sewage) || water + sewage <= 0) throw new StoreError('Тариф: числа от 0 до 100000, сумма больше нуля', 400)
    this.#tariff = { water, sewage }
  }

  // ---------- Баланс воды ----------
  // Неучтённая вода (NRW) = подано − учтено счётчиками. Деньги считаем по тарифу на воду без водоотведения: стоки с потерянной воды не начисляются.
  balance() {
    const water = this.#tariff.water
    const rows = this.#city.complexes.map((cx) => {
      const b = this.#balanceRow(cx)
      return {
        id: cx.id,
        name: cx.name,
        pressure: this.#pressure(cx),
        supply: round(b.supply, 1),
        billed: round(b.billed, 1),
        nrw: round(b.nrw, 1),
        nrwPct: round(b.nrwPct, 1),
        lostRevenue: Math.round(b.nrw * water),
      }
    })
    const supply = sum(rows.map((r) => r.supply))
    const nrw = sum(rows.map((r) => r.nrw))
    return {
      range: '30d',
      tariffWater: water,
      leakExponent: LEAK_EXPONENT,
      total: { supply: round(supply, 1), billed: round(sum(rows.map((r) => r.billed)), 1), nrw: round(nrw, 1), nrwPct: round((nrw / supply) * 100, 1), lostRevenue: sum(rows.map((r) => r.lostRevenue)) },
      complexes: rows.sort((a, b) => b.nrwPct - a.nrwPct),
    }
  }

  // ---------- Биллинг ----------
  // Начислено = объём по квартирным счётчикам × тариф. Оплата идёт с задержкой и в доле, характерной для комплекса.
  billing() {
    const rate = this.#tariff.water + this.#tariff.sewage
    const per = this.#city.complexes.map((cx) => {
      const volume = sumSeries(cx.buildings.flatMap((b) => b.households.map((h) => h.daily)))
      const billed = volume.map((v) => v * rate)
      const collection = 0.93 + (hashString(cx.id) % 600) / 10000
      const paid = billed.map((_, i) => billed[Math.max(0, i - PAY_LAG_DAYS)] * collection)
      return { id: cx.id, name: cx.name, volume, billed, paid }
    })
    const all = { volume: sumSeries(per.map((p) => p.volume)), billed: sumSeries(per.map((p) => p.billed)), paid: sumSeries(per.map((p) => p.paid)) }

    const window = (s, n) => ({
      volume: windowTotal(s.volume, n),
      billed: windowTotal(s.billed, n),
      paid: windowTotal(s.paid, n),
      billedPrev: windowTotal(s.billed, n, 1),
      paidPrev: windowTotal(s.paid, n, 1),
    })
    const row = (w) => ({
      volume: round(w.volume, 1),
      billed: Math.round(w.billed),
      paid: Math.round(w.paid),
      billedChangePct: changePct(w.billed, w.billedPrev),
      paidChangePct: changePct(w.paid, w.paidPrev),
      collectionPct: round((w.paid / w.billed) * 100, 1),
    })

    const periods = {}
    const byComplex = {}
    for (const [key, n] of Object.entries(RANGE_DAYS)) {
      periods[key] = row(window(all, n))
      const total = windowTotal(all.billed, n)
      byComplex[key] = per.map((p) => {
        const w = window(p, n)
        return { id: p.id, name: p.name, ...row(w), share: round((w.billed / total) * 100, 1) }
      })
    }
    return {
      tariff: { water: this.#tariff.water, sewage: this.#tariff.sewage, total: rate, currency: 'KZT' },
      periods,
      series: { days: this.days.slice(-30), billed: all.billed.slice(-30).map(Math.round), paid: all.paid.slice(-30).map(Math.round) },
      byComplex,
    }
  }

  // ---------- Тревоги ----------
  alarms() {
    const now = this.#now()
    const minutesNow = now.getUTCHours() * 60 + now.getUTCMinutes()
    const items = []
    for (const { household: h, building: b, complex: cx } of this.#byHousehold.values()) {
      if (h.status === 'normal') continue
      const level = h.status === 'abnormal' ? 'critical' : h.status === 'notice' ? 'general' : 'info'
      const type = h.status === 'offline' ? 'comm_lost' : 'abnormal_use'
      // Время тревоги выводится из ID счётчика и всегда не позже текущего момента суток (UTC).
      const minute = hashString(h.id) % Math.max(1, minutesNow)
      const ts = new Date(`${this.today}T00:00:00Z`)
      ts.setUTCMinutes(minute)
      items.push({
        id: `${type}:${h.id}`,
        level,
        type,
        ts: ts.toISOString(),
        complex: { id: cx.id, name: cx.name },
        building: { id: b.id, name: b.name },
        household: { id: h.id, no: h.no },
      })
    }
    const order = { critical: 0, general: 1, info: 2 }
    return items.sort((a, b) => order[a.level] - order[b.level] || (a.ts < b.ts ? 1 : -1))
  }

  // ---------- Приём показаний ----------
  applyReadings(list) {
    const rejected = []
    let accepted = 0
    const touched = new Set()
    for (const item of list) {
      const reason = this.#applyOne(item, touched)
      if (reason) rejected.push({ item, reason })
      else accepted += 1
    }
    for (const b of touched) b.series[b.series.length - 1] = sumDay(b, b.series.length - 1)
    return { accepted, rejected }
  }

  #applyOne(item, touched) {
    if (!item || typeof item !== 'object') return 'Запись не объект'
    const entry = this.#byHousehold.get(item.meterId)
    if (!entry) return `Счётчик не найден: ${item.meterId}`
    const value = item.m3
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1000) return 'Показание должно быть числом от 0 до 1000 м³'
    if (item.ts !== undefined) {
      const stamp = Date.parse(item.ts)
      if (Number.isNaN(stamp)) return `Некорректное время: ${item.ts}`
      if (isoDate(new Date(stamp)) !== this.today) return 'Принимаются показания только за текущие сутки'
    }
    const { household: h, building: b } = entry
    h.daily[h.daily.length - 1] = Math.round(value * 1000) / 1000
    h.offline = false
    h.lastSeen = new Date(item.ts ?? this.#now()).toISOString()
    h.status = meterStatus(h)
    touched.add(b)
    return null
  }
}
