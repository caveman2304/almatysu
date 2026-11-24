// GIS: геометрия труб, зданий и слоёв грунта.
// Координаты — локальные метры (x, z — план, depth_m — заглубление под поверхностью).
// В реальной системе сюда добавляется перепроекция из UTM 43N (EPSG:32643) в локальную систему.
import { ValidationError } from '../model.mjs'

export const gisAdapter = {
  normalize(features, ctx) {
    const assets = []
    const rejected = []
    for (const f of features) {
      try {
        assets.push(toAsset(f))
        ctx.link(f.id, f.id)
      } catch (err) {
        rejected.push({ item: f, reason: err.message })
      }
    }
    return { assets, readings: [], rejected }
  },
}

function toAsset(f) {
  switch (f.kind) {
    case 'pipe': {
      if (!Array.isArray(f.coords) || f.coords.length < 2) throw new ValidationError('Труба без трассы')
      const y = -Number(f.depth_m)
      if (!Number.isFinite(y)) throw new ValidationError('Нет заглубления трубы')
      return {
        id: f.id,
        type: 'pipe',
        name: f.name,
        geometry: { kind: 'path', path: f.coords.map(([x, z]) => [x, y, z]), radius: f.diameter_mm / 2000 },
        props: { diameter_mm: f.diameter_mm, material: f.material, depth_m: f.depth_m, year: f.year },
      }
    }
    case 'building':
      return {
        id: f.id,
        type: 'building',
        name: f.name,
        geometry: { kind: 'box', center: f.center, size: f.size },
        props: { floors: f.floors, address: f.address },
      }
    case 'sensor':
      return {
        id: f.id,
        type: 'sensor',
        name: f.name,
        geometry: { kind: 'point', position: [f.position[0], -Number(f.depth_m), f.position[1]] },
        props: { measures: f.measures },
      }
    case 'soil':
      return {
        id: f.id,
        type: 'soil_layer',
        name: f.name,
        geometry: { kind: 'layer', top: f.top_m, bottom: f.bottom_m, extent: f.extent },
        props: { soil: f.soil, color: f.color },
      }
    default:
      throw new ValidationError(`Неизвестный тип объекта GIS: ${f.kind}`)
  }
}
