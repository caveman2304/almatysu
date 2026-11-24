// Генератор демо-города: комплексы → дома → квартиры со счётчиками и суточной историей.
// Названия вымышленные. Когда появятся реальные системы, данные придут через /api/ingest.
import { mulberry32 } from './prng.mjs'

export const HISTORY_DAYS = 60
export const PEOPLE_PER_HOUSEHOLD = 2.9
export const HOUSEHOLD_DN = 20

const BUILDINGS_PER_COMPLEX = [10, 10, 10, 10, 10, 10, 10, 11, 11, 11]
const COMPLEX_DN = [150, 150, 200, 150, 160, 150, 125, 150, 125, 100]
const COMMISSIONED = ['2021-09', '2022-03', '2022-06', '2022-10', '2023-02', '2023-05', '2023-09', '2024-01', '2024-06', '2025-02']
// Условное размещение комплексов по районам Алматы (координаты и высота над морем приблизительные).
// Высота задаёт напор: чем выше комплекс, тем ниже давление при той же насосной станции.
export const COMPLEX_GEO = [
  { district: 'Алмалинский', lat: 43.2567, lon: 76.9286, elevation: 800 },
  { district: 'Бостандыкский', lat: 43.2150, lon: 76.9300, elevation: 850 },
  { district: 'Медеуский', lat: 43.2380, lon: 76.9850, elevation: 930 },
  { district: 'Ауэзовский', lat: 43.2320, lon: 76.8580, elevation: 740 },
  { district: 'Алатауский', lat: 43.3000, lon: 76.8500, elevation: 690 },
  { district: 'Турксибский', lat: 43.3150, lon: 76.9650, elevation: 640 },
  { district: 'Жетысуский', lat: 43.2850, lon: 76.9250, elevation: 700 },
  { district: 'Наурызбайский', lat: 43.2050, lon: 76.8000, elevation: 860 },
  { district: 'Бостандыкский, юг', lat: 43.1950, lon: 76.9150, elevation: 920 },
  { district: 'Медеуский, предгорья', lat: 43.1780, lon: 76.9450, elevation: 1000 },
]
// Давление на вводе в дом (МПа) падает с высотой участка.
const pressureAt = (elevation) => 0.54 - (elevation - 600) * 0.00045

// Коэффициент по дню недели (0 = воскресенье).
const WEEK_FACTOR = [1.05, 0.97, 0.96, 0.98, 1.0, 1.03, 1.06]

export const CITY_LOSS_FACTOR = 1.02
export const MAIN_DN = 300

const pad2 = (n) => String(n).padStart(2, '0')
const round3 = (n) => Math.round(n * 1000) / 1000

export function isoDate(date) {
  return date.toISOString().slice(0, 10)
}

function addDays(date, delta) {
  const copy = new Date(date.getTime())
  copy.setUTCDate(copy.getUTCDate() + delta)
  return copy
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export function meterStatus(household) {
  const today = household.daily[household.daily.length - 1]
  if (household.offline) return 'offline'
  if (today > 8) return 'abnormal'
  const baseline = median(household.daily.slice(-15, -1))
  if (today > baseline * 1.35) return 'notice'
  return 'normal'
}

export function buildingMainDn(householdCount) {
  if (householdCount <= 15) return 40
  if (householdCount <= 20) return 50
  if (householdCount <= 30) return 60
  return 80
}

export function generateCity({ today = new Date(), seed = 20260101 } = {}) {
  const rnd = mulberry32(seed)
  const between = (a, b) => a + rnd() * (b - a)
  const integer = (a, b) => Math.floor(between(a, b + 1))

  const days = Array.from({ length: HISTORY_DAYS }, (_, i) => isoDate(addDays(today, i - (HISTORY_DAYS - 1))))
  const weekFactors = days.map((d) => WEEK_FACTOR[new Date(`${d}T00:00:00Z`).getUTCDay()])

  const complexes = BUILDINGS_PER_COMPLEX.map((count, ci) => {
    const complexId = `cx-${pad2(ci + 1)}`
    const buildings = Array.from({ length: count }, (_, bi) => {
      const buildingId = `${complexId}-b${pad2(bi + 1)}`
      const floors = integer(5, 9)
      const unitsPerFloor = integer(2, 4)
      const households = []
      const pressureMpa = round3(pressureAt(COMPLEX_GEO[ci].elevation) + between(-0.03, 0.03))

      for (let floor = 1; floor <= floors; floor++) {
        for (let unit = 1; unit <= unitsPerFloor; unit++) {
          const no = floor * 100 + unit
          const base = between(0.34, 0.62)
          const daily = days.map((_, i) => round3(base * weekFactors[i] * (0.92 + rnd() * 0.16)))
          const household = { id: `${buildingId}-h${no}`, no, floor, unit, dn: HOUSEHOLD_DN, daily, offline: false, lastSeen: null, status: 'normal' }

          if (rnd() < 0.0035) {
            household.offline = true
            household.daily[household.daily.length - 1] = 0
          } else if (rnd() < 0.004) {
            household.daily[household.daily.length - 1] = round3(daily[daily.length - 1] * between(1.5, 1.9))
          }
          household.status = meterStatus(household)
          households.push(household)
        }
      }

      const building = {
        id: buildingId,
        name: `Дом ${bi + 1}`,
        index: bi + 1,
        floors,
        unitsPerFloor,
        dn: buildingMainDn(households.length),
        pressureMpa,
        loss: 1 + 0.025 * (pressureMpa / 0.45) ** 1.15 + between(-0.004, 0.004), // утечки растут с давлением
        households,
        series: [],
      }
      building.series = days.map((_, i) => sumDay(building, i))
      return building
    })

    return {
      id: complexId,
      name: `Комплекс ${pad2(ci + 1)}`,
      index: ci + 1,
      dn: COMPLEX_DN[ci],
      commissioned: COMMISSIONED[ci],
      geo: COMPLEX_GEO[ci],
      loss: between(1.01, 1.02),
      buildings,
    }
  })

  return { days, complexes }
}

// Суточное потребление дома по показанию главного счётчика: сумма квартир плюс потери во внутридомовых сетях.
export function sumDay(building, dayIndex) {
  let total = 0
  for (const h of building.households) total += h.daily[dayIndex]
  return round3(total * building.loss)
}
