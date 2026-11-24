// Центральный хаб: принимает данные от адаптеров и держит единое состояние.
import { GEOMETRY_PRIORITY, assertAsset } from './model.mjs'

const MAX_READINGS_PER_SERIES = 500

export class Hub {
  #assets = new Map() // id -> актив
  #xref = new Map() // `${source}:${externalId}` -> assetId
  #series = new Map() // `${assetId}|${metric}` -> показания по возрастанию времени
  #status = new Map() // source -> { records, rejected, lastIngest }
  #adapters = new Map()

  registerAdapter(source, adapter) {
    this.#adapters.set(source, adapter)
    return this
  }

  link(source, externalId, assetId) {
    this.#xref.set(`${source}:${externalId}`, assetId)
    return this
  }

  resolve(source, externalId) {
    return this.#xref.get(`${source}:${externalId}`) ?? null
  }

  upsertAsset(source, incoming) {
    assertAsset(incoming)
    const current = this.#assets.get(incoming.id)
    const sources = new Set(current?.sources ?? [])
    sources.add(source)

    // Геометрию принимаем только от источника с приоритетом не ниже текущего.
    const rank = (s) => GEOMETRY_PRIORITY.indexOf(s)
    const takeGeometry =
      incoming.geometry &&
      (!current?.geometry || rank(source) <= rank(current.geometrySource))

    const merged = {
      id: incoming.id,
      type: current?.type ?? incoming.type,
      name: incoming.name ?? current?.name ?? incoming.id,
      geometry: takeGeometry ? incoming.geometry : current?.geometry,
      geometrySource: takeGeometry ? source : current?.geometrySource,
      props: { ...(current?.props ?? {}), ...(incoming.props ?? {}) },
      sources: [...sources],
    }
    this.#assets.set(merged.id, merged)
    return merged
  }

  addReading(reading) {
    const key = `${reading.assetId}|${reading.metric}`
    const list = this.#series.get(key) ?? []
    const next = [...list, reading].sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0))
    this.#series.set(key, next.slice(-MAX_READINGS_PER_SERIES))
    return reading
  }

  ingest(source, raw) {
    const adapter = this.#adapters.get(source)
    if (!adapter) throw new Error(`Адаптер не зарегистрирован: ${source}`)
    const result = adapter.normalize(raw, { resolve: (id) => this.resolve(source, id), link: (ext, id) => this.link(source, ext, id) })
    const rejected = [...(result.rejected ?? [])]
    let accepted = 0

    for (const asset of result.assets ?? []) {
      try {
        this.upsertAsset(source, asset)
        accepted += 1
      } catch (err) {
        rejected.push({ item: asset, reason: err.message })
      }
    }
    for (const reading of result.readings ?? []) {
      if (!this.#assets.has(reading.assetId)) {
        rejected.push({ item: reading, reason: `Актив не найден: ${reading.assetId}` })
        continue
      }
      this.addReading(reading)
      accepted += 1
      const asset = this.#assets.get(reading.assetId)
      if (!asset.sources.includes(source)) {
        this.#assets.set(asset.id, { ...asset, sources: [...asset.sources, source] })
      }
    }

    const prev = this.#status.get(source) ?? { records: 0, rejected: 0 }
    this.#status.set(source, {
      records: prev.records + (result.assets?.length ?? 0) + (result.readings?.length ?? 0),
      rejected: prev.rejected + rejected.length,
      lastIngest: new Date().toISOString(),
    })
    return { accepted, rejected }
  }

  latest(assetId, metric) {
    const list = this.#series.get(`${assetId}|${metric}`)
    return list?.[list.length - 1] ?? null
  }

  history(assetId, metric, limit = 100) {
    return (this.#series.get(`${assetId}|${metric}`) ?? []).slice(-limit)
  }

  getAsset(id) {
    const asset = this.#assets.get(id)
    if (!asset) return null
    return { ...asset, latest: this.#latestFor(id) }
  }

  #latestFor(assetId) {
    const out = {}
    for (const key of this.#series.keys()) {
      const [id, metric] = key.split('|')
      if (id === assetId) out[metric] = this.latest(id, metric)
    }
    return out
  }

  snapshot() {
    const series = {}
    for (const [key, list] of this.#series) {
      series[key] = list.slice(-48).map(({ ts, value }) => ({ ts, value }))
    }
    return {
      generatedAt: new Date().toISOString(),
      assets: [...this.#assets.keys()].map((id) => this.getAsset(id)),
      sources: Object.fromEntries(this.#status),
      series,
    }
  }
}
