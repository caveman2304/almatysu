// Единая модель данных АлматыСу: активы, показания, единицы измерения.
// Все внешние системы приводятся к этим типам и единицам (СИ + практические).

export const ASSET_TYPES = Object.freeze([
  'building',
  'pipe',
  'valve',
  'pump',
  'sensor',
  'soil_layer',
])

export const SOURCES = Object.freeze(['gis', 'scada', 'billing', 'lab'])

// Приоритет источников для геометрии: GIS — эталон, остальные только дополняют.
export const GEOMETRY_PRIORITY = Object.freeze(['gis', 'scada', 'billing', 'lab'])

export const METRICS = Object.freeze({
  pressure: { unit: 'bar', min: 0, max: 16, label: 'Давление' },
  flow: { unit: 'm3/h', min: 0, max: 5000, label: 'Расход' },
  chlorine: { unit: 'mg/l', min: 0, max: 5, label: 'Остаточный хлор' },
  turbidity: { unit: 'NTU', min: 0, max: 50, label: 'Мутность' },
  consumption: { unit: 'm3', min: 0, max: 1_000_000, label: 'Потребление' },
})

// Множитель перевода в каноническую единицу метрики.
const CONVERSIONS = Object.freeze({
  pressure: { bar: 1, kPa: 0.01, MPa: 10, atm: 1.01325 },
  flow: { 'm3/h': 1, 'l/s': 3.6, 'm3/s': 3600 },
  chlorine: { 'mg/l': 1, 'ug/l': 0.001 },
  turbidity: { NTU: 1 },
  consumption: { m3: 1, l: 0.001 },
})

export class ValidationError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ValidationError'
  }
}

export function toCanonical(metric, value, unit) {
  const table = CONVERSIONS[metric]
  if (!table) throw new ValidationError(`Неизвестная метрика: ${metric}`)
  const factor = table[unit]
  if (factor === undefined) {
    throw new ValidationError(`Единица «${unit}» не поддерживается для метрики ${metric}`)
  }
  const num = Number(value)
  if (!Number.isFinite(num)) throw new ValidationError(`Значение не число: ${value}`)
  return num * factor
}

export function qualityFor(metric, value) {
  const { min, max } = METRICS[metric]
  return value < min || value > max ? 'suspect' : 'good'
}

export function makeReading({ assetId, metric, value, unit, ts, source }) {
  if (!assetId) throw new ValidationError('Нет assetId')
  if (!SOURCES.includes(source)) throw new ValidationError(`Неизвестный источник: ${source}`)
  const time = Date.parse(ts)
  if (Number.isNaN(time)) throw new ValidationError(`Некорректное время: ${ts}`)
  const canonical = toCanonical(metric, value, unit)
  return Object.freeze({
    assetId,
    metric,
    value: canonical,
    unit: METRICS[metric].unit,
    ts: new Date(time).toISOString(),
    source,
    quality: qualityFor(metric, canonical),
  })
}

export function assertAsset(asset) {
  if (!asset || typeof asset !== 'object') throw new ValidationError('Актив не объект')
  if (!asset.id || typeof asset.id !== 'string') throw new ValidationError('У актива нет id')
  if (!ASSET_TYPES.includes(asset.type)) {
    throw new ValidationError(`Неизвестный тип актива: ${asset.type}`)
  }
  return asset
}
