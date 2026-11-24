import test from 'node:test'
import assert from 'node:assert/strict'
import { toCanonical, makeReading, ValidationError } from '../src/model.mjs'
import { createDemoHub } from '../src/sample.mjs'
import { Hub } from '../src/hub.mjs'

test('переводит единицы в канонические', () => {
  assert.equal(toCanonical('pressure', 412, 'kPa'), 4.12)
  assert.equal(toCanonical('flow', 50, 'l/s'), 180)
  assert.equal(toCanonical('pressure', 0.5, 'MPa'), 5)
})

test('отклоняет неизвестную единицу и некорректное время', () => {
  assert.throws(() => toCanonical('pressure', 1, 'psi'), ValidationError)
  assert.throws(
    () => makeReading({ assetId: 'a', metric: 'pressure', value: 1, unit: 'bar', ts: 'не дата', source: 'scada' }),
    ValidationError,
  )
})

test('значение вне диапазона помечается suspect', () => {
  const r = makeReading({ assetId: 'a', metric: 'pressure', value: 30, unit: 'bar', ts: '2026-11-19T00:00:00Z', source: 'scada' })
  assert.equal(r.quality, 'suspect')
})

test('демо-хаб объединяет четыре источника в одном снапшоте', () => {
  const snap = createDemoHub().snapshot()
  const ids = snap.assets.map((a) => a.id)
  for (const id of ['bldg-001', 'pipe-main-01', 'soil-top', 'sensor-p-01']) assert.ok(ids.includes(id), id)

  const sensor = snap.assets.find((a) => a.id === 'sensor-p-01')
  assert.equal(sensor.latest.pressure.unit, 'bar')
  assert.ok(sensor.latest.pressure.value > 4 && sensor.latest.pressure.value < 4.3)
  assert.deepEqual(sensor.sources.sort(), ['gis', 'scada'])

  const building = snap.assets.find((a) => a.id === 'bldg-001')
  assert.equal(building.latest.consumption.value, 431)
  assert.equal(snap.assets.find((a) => a.id === 'sensor-cl-01').latest.chlorine.source, 'lab')
})

test('непривязанные записи уходят в отбраковку и считаются в статусе', () => {
  const snap = createDemoHub().snapshot()
  assert.equal(snap.sources.scada.rejected, 1)
})

test('глубина трубы превращается в отрицательную координату Y', () => {
  const pipe = createDemoHub().getAsset('pipe-main-01')
  assert.equal(pipe.geometry.path[0][1], -2.2)
  assert.equal(pipe.geometry.radius, 0.2)
})

test('геометрию от менее приоритетного источника не принимаем', () => {
  const hub = createDemoHub()
  hub.upsertAsset('scada', { id: 'pipe-main-01', type: 'pipe', geometry: { kind: 'path', path: [[0, 0, 0], [1, 0, 0]], radius: 1 } })
  assert.equal(hub.getAsset('pipe-main-01').geometry.path[0][1], -2.2)
})

test('показания хранятся по возрастанию времени даже при позднем приходе', () => {
  const hub = createDemoHub()
  const late = makeReading({ assetId: 'sensor-p-01', metric: 'pressure', value: 1, unit: 'bar', ts: '2020-01-01T00:00:00Z', source: 'scada' })
  hub.addReading(late)
  const h = hub.history('sensor-p-01', 'pressure')
  assert.equal(h[0].ts, '2020-01-01T00:00:00.000Z')
  assert.notEqual(hub.latest('sensor-p-01', 'pressure').ts, h[0].ts)
})

test('незарегистрированный источник вызывает ошибку', () => {
  assert.throws(() => new Hub().ingest('unknown', []), /Адаптер не зарегистрирован/)
})
