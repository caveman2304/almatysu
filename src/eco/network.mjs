// Схема водопроводных сетей для карты ГИС: магистрали от водозабора к комплексам (дерево кратчайших связей)
// и распределительные кольца вокруг каждого комплекса. Геометрия условная: настоящие трассы придут из ГИС.
export const SOURCE = { id: 'source', name: 'Водозабор и ВНС', lat: 43.145, lon: 76.945 }

const R = 6371
const rad = (d) => (d * Math.PI) / 180
export function km(a, b) {
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}
const length = (pts) => pts.slice(1).reduce((s, p, i) => s + km(pts[i], p), 0)
const round1 = (n) => Math.round(n * 10) / 10

// complexes: [{ id, name, lat, lon, dn }]
export function buildNetwork(complexes) {
  const lines = []
  const inTree = [SOURCE]
  const rest = [...complexes]
  const children = new Map() // id → число комплексов ниже по течению (для диаметра магистрали)
  const edges = []
  while (rest.length) {
    let best = null
    for (const c of rest) for (const p of inTree) {
      const d = km(p, c)
      if (!best || d < best.d) best = { c, p, d }
    }
    rest.splice(rest.indexOf(best.c), 1)
    inTree.push(best.c)
    edges.push(best)
  }
  for (const e of [...edges].reverse()) {
    children.set(e.c.id, (children.get(e.c.id) ?? 0) + 1)
    if (e.p.id !== SOURCE.id) children.set(e.p.id, (children.get(e.p.id) ?? 0) + children.get(e.c.id))
  }
  for (const { c, p } of edges) {
    // Изгиб посередине, чтобы трасса не была прямой линией.
    const mid = { lat: (p.lat + c.lat) / 2 + (c.lon - p.lon) * 0.12, lon: (p.lon + c.lon) / 2 - (c.lat - p.lat) * 0.12 }
    const coords = [p, mid, c].map((x) => [x.lat, x.lon])
    const dn = [300, 400, 500, 600][Math.min(3, Math.floor((children.get(c.id) ?? 0) / 2))]
    lines.push({ id: `main-${c.id}`, kind: 'main', complexId: c.id, name: `Магистраль ${p.name} → ${c.name}`, dn, km: round1(length([p, mid, c])), coords })
  }
  for (const c of complexes) {
    const lat = 0.0045
    const lon = lat / Math.cos(rad(c.lat))
    const coords = Array.from({ length: 9 }, (_, i) => [c.lat + lat * Math.sin((i / 8) * 2 * Math.PI), c.lon + lon * Math.cos((i / 8) * 2 * Math.PI)])
    lines.push({ id: `ring-${c.id}`, kind: 'distribution', complexId: c.id, name: `Распределительная сеть ${c.name}`, dn: c.dn, km: round1(length(coords.map(([a, b]) => ({ lat: a, lon: b })))), coords })
  }
  return lines
}
