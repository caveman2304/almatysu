// SCADA: телеметрия датчиков. Теги вида "PIPE-MAIN-01.PRESS" → актив + метрика.
import { makeReading, ValidationError } from '../model.mjs'

const SUFFIX_TO_METRIC = { PRESS: 'pressure', FLOW: 'flow', CL2: 'chlorine', TURB: 'turbidity' }

export const scadaAdapter = {
  normalize(records, ctx) {
    const readings = []
    const rejected = []
    for (const r of records) {
      try {
        const [tag, suffix] = String(r.tag).split('.')
        const metric = SUFFIX_TO_METRIC[suffix]
        if (!metric) throw new ValidationError(`Неизвестный суффикс тега: ${suffix}`)
        const assetId = ctx.resolve(tag)
        if (!assetId) throw new ValidationError(`Тег не привязан к активу: ${tag}`)
        readings.push(makeReading({ assetId, metric, value: r.value, unit: r.unit, ts: r.time, source: 'scada' }))
      } catch (err) {
        rejected.push({ item: r, reason: err.message })
      }
    }
    return { assets: [], readings, rejected }
  },
}
