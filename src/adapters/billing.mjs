// Биллинг: потребление воды по лицевым счетам, привязка счёта к зданию.
import { makeReading, ValidationError } from '../model.mjs'

export const billingAdapter = {
  normalize(rows, ctx) {
    const readings = []
    const rejected = []
    for (const row of rows) {
      try {
        const assetId = ctx.resolve(row.account)
        if (!assetId) throw new ValidationError(`Лицевой счёт не привязан: ${row.account}`)
        readings.push(
          makeReading({
            assetId,
            metric: 'consumption',
            value: row.m3,
            unit: 'm3',
            ts: `${row.month}-01T00:00:00Z`,
            source: 'billing',
          }),
        )
      } catch (err) {
        rejected.push({ item: row, reason: err.message })
      }
    }
    return { assets: [], readings, rejected }
  },
}
