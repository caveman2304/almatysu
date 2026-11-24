// Лаборатория: пробы качества воды в контрольных точках.
import { makeReading, ValidationError } from '../model.mjs'

const PARAM_TO_METRIC = { chlorine: 'chlorine', turbidity: 'turbidity' }

export const labAdapter = {
  normalize(samples, ctx) {
    const readings = []
    const rejected = []
    for (const s of samples) {
      try {
        const metric = PARAM_TO_METRIC[s.param]
        if (!metric) throw new ValidationError(`Неизвестный параметр пробы: ${s.param}`)
        const assetId = ctx.resolve(s.point)
        if (!assetId) throw new ValidationError(`Точка отбора не привязана: ${s.point}`)
        readings.push(makeReading({ assetId, metric, value: s.value, unit: s.unit, ts: s.sampled_at, source: 'lab' }))
      } catch (err) {
        rejected.push({ item: s, reason: err.message })
      }
    }
    return { assets: [], readings, rejected }
  },
}
