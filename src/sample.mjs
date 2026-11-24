// Демо-данные: условное здание, три слоя грунта и водопровод под землёй.
// Все названия и адреса вымышленные, для демонстрации объединения источников.
import { Hub } from './hub.mjs'
import { gisAdapter } from './adapters/gis.mjs'
import { scadaAdapter } from './adapters/scada.mjs'
import { billingAdapter } from './adapters/billing.mjs'
import { labAdapter } from './adapters/lab.mjs'

const EXTENT = { x: [-50, 50], z: [-30, 30] }

export const gisFeatures = [
  { id: 'soil-top', kind: 'soil', name: 'Растительный слой', soil: 'почва', top_m: 0, bottom_m: 0.8, extent: EXTENT, color: '#6b4a2f' },
  { id: 'soil-loam', kind: 'soil', name: 'Суглинок', soil: 'суглинок', top_m: 0.8, bottom_m: 3, extent: EXTENT, color: '#a07a4f' },
  { id: 'soil-gravel', kind: 'soil', name: 'Галечник', soil: 'галечник', top_m: 3, bottom_m: 6, extent: EXTENT, color: '#8c8c86' },
  { id: 'bldg-001', kind: 'building', name: 'Здание №1 (демо)', center: [0, 6, 0], size: [20, 12, 12], floors: 4, address: 'условный адрес' },
  { id: 'pipe-main-01', kind: 'pipe', name: 'Магистраль В-1', coords: [[-50, -12], [50, -12]], depth_m: 2.2, diameter_mm: 400, material: 'сталь', year: 1987 },
  { id: 'pipe-svc-01', kind: 'pipe', name: 'Ввод в здание №1', coords: [[0, -12], [0, -6]], depth_m: 1.8, diameter_mm: 100, material: 'ПЭ100', year: 2015 },
  { id: 'sensor-p-01', kind: 'sensor', name: 'Датчик давления PT-01', position: [-30, -12], depth_m: 2.2, measures: ['pressure'] },
  { id: 'sensor-q-01', kind: 'sensor', name: 'Расходомер FT-01', position: [30, -12], depth_m: 2.2, measures: ['flow'] },
  { id: 'sensor-cl-01', kind: 'sensor', name: 'Точка контроля качества QP-01', position: [0, -12], depth_m: 2.2, measures: ['chlorine', 'turbidity'] },
]

const BASE = Date.parse('2026-11-19T04:00:00Z')
const hour = (h) => new Date(BASE - h * 3_600_000).toISOString()

export const scadaRecords = [
  ...Array.from({ length: 12 }, (_, i) => ({
    tag: 'PT-01.PRESS', value: 405 + ((i * 7) % 18), unit: 'kPa', time: hour(11 - i),
  })),
  ...Array.from({ length: 12 }, (_, i) => ({
    tag: 'FT-01.FLOW', value: 48 + ((i * 5) % 9), unit: 'l/s', time: hour(11 - i),
  })),
  { tag: 'XX-99.PRESS', value: 300, unit: 'kPa', time: hour(0) }, // не привязан — уйдёт в отбраковку
]

export const billingRows = [
  { account: 'LS-100200', month: '2026-08', m3: 412 },
  { account: 'LS-100200', month: '2026-09', m3: 398 },
  { account: 'LS-100200', month: '2026-10', m3: 431 },
]

export const labSamples = [
  { point: 'LAB-01', param: 'chlorine', value: 0.35, unit: 'mg/l', sampled_at: hour(3) },
  { point: 'LAB-01', param: 'turbidity', value: 0.4, unit: 'NTU', sampled_at: hour(3) },
]

export function createDemoHub() {
  const hub = new Hub()
    .registerAdapter('gis', gisAdapter)
    .registerAdapter('scada', scadaAdapter)
    .registerAdapter('billing', billingAdapter)
    .registerAdapter('lab', labAdapter)

  // Справочник соответствий внешних идентификаторов единым ID активов.
  hub.link('scada', 'PT-01', 'sensor-p-01')
  hub.link('scada', 'FT-01', 'sensor-q-01')
  hub.link('lab', 'LAB-01', 'sensor-cl-01')
  hub.link('billing', 'LS-100200', 'bldg-001')

  hub.ingest('gis', gisFeatures)
  hub.ingest('scada', scadaRecords)
  hub.ingest('billing', billingRows)
  hub.ingest('lab', labSamples)
  return hub
}
