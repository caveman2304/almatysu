// Изометрические иллюстрации: дома, газоны и трубы. Всё рисуется в SVG из данных API.
import { html, raw, esc, fmt } from './ui.js'

export const sceneDefs = raw(`
<defs>
  <pattern id="winL" width="9" height="10" patternUnits="userSpaceOnUse"><rect width="9" height="10" fill="#f3f8fd"/><rect x="2" y="2.500" width="5" height="5" rx="1" fill="#9fd0f4"/></pattern>
  <pattern id="winR" width="9" height="10" patternUnits="userSpaceOnUse"><rect width="9" height="10" fill="#d5e4f1"/><rect x="2" y="2.500" width="5" height="5" rx="1" fill="#7db9e8"/></pattern>
  <linearGradient id="lawn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eaf8ea"/><stop offset="1" stop-color="#d6efd8"/></linearGradient>
  <filter id="soft" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="3" stdDeviation="3" flood-color="#1b64aa" flood-opacity=".18"/></filter>
</defs>`)

/** Изометрический дом. (x, y) — задний верхний угол основания. */
export function isoBuilding({ x, y, w, d, h, roof = '#ffffff' }) {
  const p1 = [x + w, y + w / 2]
  const p2 = [x + w - d, y + (w + d) / 2]
  const p3 = [x - d, y + d / 2]
  const up = (p) => [p[0], p[1] - h]
  const pt = (p) => p.map((n) => n.toFixed(1)).join(',')
  const [t0, t1, t2, t3] = [[x, y], p1, p2, p3].map(up)
  return raw(`
    <polygon points="${pt(p3)} ${pt(p2)} ${pt(t2)} ${pt(t3)}" fill="#f3f8fd"/>
    <polygon points="${pt(p2)} ${pt(p1)} ${pt(t1)} ${pt(t2)}" fill="#d5e4f1"/>
    <g transform="matrix(1 .5 0 1 ${(p3[0]).toFixed(1)} ${(p3[1] - h).toFixed(1)})"><rect x="2" y="3" width="${(w - 4).toFixed(1)}" height="${(h - 5).toFixed(1)}" fill="url(#winL)"/></g>
    <g transform="matrix(1 -.5 0 1 ${(p2[0]).toFixed(1)} ${(p2[1] - h).toFixed(1)})"><rect x="2" y="3" width="${(d - 4).toFixed(1)}" height="${(h - 5).toFixed(1)}" fill="url(#winR)"/></g>
    <polygon points="${pt(t0)} ${pt(t1)} ${pt(t2)} ${pt(t3)}" fill="${roof}" stroke="#c4d8e8" stroke-width=".8"/>`)
}

function tree(x, y, r = 5) {
  return `<ellipse cx="${x}" cy="${y + r * 0.9}" rx="${r * 0.9}" ry="${r * 0.35}" fill="#1b64aa" opacity=".12"/><circle cx="${x}" cy="${y}" r="${r}" fill="#7cc58a"/><circle cx="${x - r * 0.3}" cy="${y - r * 0.3}" r="${r * 0.55}" fill="#9ad8a3"/>`
}

/** Ромб-газон под группой домов. */
function lawn(cx, cy, hw, hh) {
  const pts = (dy) => `${cx},${cy - hh + dy} ${cx + hw},${cy + dy} ${cx},${cy + hh + dy} ${cx - hw},${cy + dy}`
  return `<polygon points="${pts(7)}" fill="#bfe3c4"/><polygon points="${pts(0)}" fill="url(#lawn)" stroke="#9fd3a8" stroke-width="1.500" stroke-linejoin="round"/>`
}

const CLUSTER_SLOTS = [[-40, -16], [-2, -26], [38, -16], [-22, 2], [18, 2]]

/** Группа домов на газоне (комплекс на главной карте). */
export function complexCluster({ cx, cy, seed }) {
  const slots = [...CLUSTER_SLOTS].sort((a, b) => a[1] - b[1])
  const houses = slots
    .map(([dx, dy], k) => isoBuilding({ x: cx + dx, y: cy + dy, w: 16, d: 14, h: 28 + ((seed * 7 + k * 13) % 5) * 5 }).s)
    .join('')
  const trees = [[-72, 6], [70, 6], [0, 28], [-48, 18], [50, 18]].map(([dx, dy]) => tree(cx + dx, cy + dy, 4.500)).join('')
  return raw(lawn(cx, cy, 92, 46) + houses + trees)
}

function pipeLine(points, { width = 9, dashed = true, moving = true } = {}) {
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join(' ')
  return `<path d="${d}" fill="none" stroke="#c7e4f9" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="${d}" fill="none" stroke="#2f9cec" stroke-width="${width - 5}" stroke-linecap="round" stroke-linejoin="round" ${dashed && moving ? 'class="pipe-flow"' : ''} opacity="${dashed ? 1 : 0.9}"/>`
}

function label(x, y, w, h, lines, { primary = '#12304a' } = {}) {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="#fff" stroke="#cfe3f3" filter="url(#soft)" class="focus-ring"/>` +
    lines.map((l) => `<text x="${x + 10}" y="${y + l.dy}" class="scene-text" font-size="${l.size}" font-weight="${l.weight}" fill="${l.fill ?? primary}">${esc(l.text)}</text>`).join('')
}

function dnPill(x, y, text) {
  const w = 14 + text.length * 6.200
  return `<rect x="${x - w / 2}" y="${y - 9}" width="${w}" height="18" rx="9" fill="#e3f1fc" stroke="#b7d9f3"/><text x="${x}" y="${y + 4}" text-anchor="middle" class="scene-text" font-size="10.500" font-weight="800" fill="#0f64ad">${esc(text)}</text>`
}

function meterBadge(x, y) {
  return `<circle cx="${x}" cy="${y}" r="9" fill="#fff" stroke="#1b84d6" stroke-width="2"/><circle cx="${x}" cy="${y}" r="3.500" fill="#1b84d6"/>`
}

/** Главная карта: 10 комплексов, магистраль и перемычка. */
const PRESSURE_FILL = { ok: '#1f7a55', watch: '#8f5700', low: '#c0342f', high: '#5a4bd0' }

export function cityMap(complexes) {
  const W = 760
  const H = 520
  const xs = [80, 230, 380, 530, 680]
  const rowY = [172, 392]
  const midY = 246
  const mainY = 474
  const pos = complexes.map((c, i) => ({ c, cx: xs[i % 5], cy: rowY[Math.floor(i / 5)] }))

  const pipes = [
    pipeLine([[16, mainY], [16, midY], [744, midY], [744, mainY]], { width: 8 }),
    pipeLine([[6, mainY], [754, mainY]], { width: 11 }),
    ...pos.filter((p) => p.cy === rowY[0]).map((p) => pipeLine([[p.cx, p.cy + 40], [p.cx, midY]], { width: 7 })),
    ...pos.filter((p) => p.cy === rowY[1]).map((p) => pipeLine([[p.cx, p.cy + 40], [p.cx, mainY]], { width: 7 })),
  ].join('')
  const nodes = pos.map((p) => meterBadge(p.cx, p.cy === rowY[0] ? midY : mainY)).join('')

  const items = pos
    .map(({ c, cx, cy }, i) => {
      const cardY = cy - 122
      const card = label(cx - 68, cardY, 136, 56, [
        { text: c.name, dy: 17, size: 12.500, weight: 800 },
        { text: `${fmt(c.use, 1)} м³`, dy: 34, size: 12, weight: 600, fill: '#5f768b' },
        { text: `${fmt(c.pressure.avg, 2)} МПа`, dy: 49, size: 11.500, weight: 700, fill: PRESSURE_FILL[c.pressure.status] },
      ])
      const dn = dnPill(cx + 42, cardY + 29, `DN${esc(c.dn)}`)
      const alert = c.alarms > 0 ? `<circle cx="${cx + 68}" cy="${cardY}" r="9" fill="#f2a122" stroke="#fff" stroke-width="2"/><text x="${cx + 68}" y="${cardY + 4}" text-anchor="middle" class="scene-text" font-size="10.500" font-weight="800" fill="#fff">${esc(c.alarms)}</text>` : ''
      const group = `<g transform="translate(${cx} ${cy}) scale(.8) translate(${-cx} ${-cy})">${complexCluster({ cx, cy, seed: i + 1 }).s}</g>`
      return `<a class="hot" href="#/complex/${esc(c.id)}" aria-label="${esc(c.name)}: ${esc(fmt(c.use, 1))} м³, давление ${esc(fmt(c.pressure.avg, 2))} МПа, DN${esc(c.dn)}, тревог: ${esc(c.alarms)}">${group}${card}${dn}${alert}</a>`
    })
    .join('')

  const mainLabel = `<rect x="260" y="${mainY - 16}" width="240" height="32" rx="16" fill="#fff" stroke="#b7d9f3" filter="url(#soft)"/><text x="380" y="${mainY + 5}" text-anchor="middle" class="scene-text" font-size="12.500" font-weight="800" fill="#0f64ad">Городская магистраль DN300</text>`

  return html`<svg viewBox="0 36 ${W} ${H - 36}" role="group" aria-label="Схема водоснабжения: десять комплексов">${sceneDefs}${raw(pipes + nodes + items + mainLabel)}</svg>`
}

/** Схема комплекса: дома, ответвления и магистраль. */
export function complexMap(complex) {
  const cols = 4
  const bw = 40
  const bd = 32
  const colX = [92, 282, 472, 662]
  const W = 800
  const floorsOf = (b) => Math.max(4, Math.min(9, Math.round(b.households / 3)))
  const heightOf = (b) => 34 + floorsOf(b) * 4
  const maxH = Math.max(...complex.buildings.map(heightOf))
  const rowGap = maxH + 126
  const row0 = maxH + 70
  const rows = Math.ceil(complex.buildings.length / cols)
  const trunkX = (colX[0] + colX[cols - 1]) / 2 + 14
  const lastRowY = row0 + (rows - 1) * rowGap
  const mainY = lastRowY + 54 + 74
  const H = mainY + 40

  const placed = complex.buildings.map((b, i) => ({ b, x: colX[i % cols], y: row0 + Math.floor(i / cols) * rowGap, row: Math.floor(i / cols), h: heightOf(b) }))

  const ground = `<rect x="30" y="22" width="${W - 60}" height="${lastRowY + 54 + 26 - 22}" rx="34" fill="#e8f6ea" stroke="#9fd3a8" stroke-width="2" stroke-dasharray="9 7"/>`

  let pipes = ''
  for (let r = 0; r < rows; r++) {
    const rowItems = placed.filter((p) => p.row === r)
    const py = row0 + r * rowGap + 54
    const xsRow = rowItems.map((p) => p.x + 8)
    pipes += pipeLine([[Math.min(...xsRow, trunkX), py], [Math.max(...xsRow, trunkX), py]], { width: 8 })
    for (const p of rowItems) pipes += pipeLine([[p.x + 8, p.y + 36], [p.x + 8, py]], { width: 7 })
  }
  pipes += pipeLine([[trunkX, row0 + 54], [trunkX, mainY]], { width: 10 })
  pipes += pipeLine([[8, mainY], [W - 8, mainY]], { width: 12 })

  const nodes = placed.map((p) => meterBadge(p.x + 8, p.row * 0 + p.y + 45)).join('') + meterBadge(trunkX, mainY - 28)
  const dns = placed.map((p) => dnPill(p.x + 42, p.y + 45, `DN${esc(p.b.dn)}`)).join('')

  const houses = placed
    .map(({ b, x, y, h }) => {
      const warn = b.meterStatus !== 'normal'
      const cardY = y - h - 52
      const card = label(x - 62, cardY, 142, 44, [
        { text: b.name, dy: 17, size: 13, weight: 800 },
        { text: `${esc(b.households)} кв. · ${fmt(b.todayUse, 1)} м³`, dy: 34, size: 11.500, weight: 600, fill: '#5f768b' },
      ])
      const flag = warn ? `<circle cx="${x + 80}" cy="${cardY}" r="9" fill="#f2a122" stroke="#fff" stroke-width="2"/><text x="${x + 80}" y="${cardY + 4}" text-anchor="middle" class="scene-text" font-size="11" font-weight="800" fill="#fff">!</text>` : ''
      return `<a class="hot" href="#/building/${esc(b.id)}" aria-label="${esc(b.name)}: ${esc(b.households)} квартир, DN${esc(b.dn)}"><ellipse cx="${x - 2}" cy="${y + 22}" rx="40" ry="16" fill="#bfe3c4" opacity=".7"/>${isoBuilding({ x, y, w: bw, d: bd, h }).s}${card}${flag}</a>`
    })
    .join('')

  const trunkLabel = `<rect x="${trunkX - 124}" y="${mainY - 66}" width="248" height="30" rx="15" fill="#fff" stroke="#b7d9f3" filter="url(#soft)"/><text x="${trunkX}" y="${mainY - 46}" text-anchor="middle" class="scene-text" font-size="12.500" font-weight="800" fill="#0f64ad">Магистраль комплекса DN${complex.info.mainDn}</text>`
  const mainLabel = `<text x="${W - 16}" y="${mainY + 28}" text-anchor="end" class="scene-text" font-size="12" font-weight="700" fill="#5f768b">Городская магистраль DN300</text>`

  return html`<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Схема трубопроводов ${complex.info.name}">${sceneDefs}${raw(ground + pipes + nodes + dns + houses + trunkLabel + mainLabel)}</svg>`
}

/** Миниатюра дома для карточки. */
export function buildingThumb(floors = 6) {
  const h = 34 + floors * 7
  return html`<svg viewBox="0 0 260 190" role="img" aria-label="Изображение дома">${sceneDefs}${raw(
    `<ellipse cx="124" cy="150" rx="112" ry="30" fill="#cfeacf"/>` +
      tree(30, 142, 10) + tree(224, 146, 11) +
      isoBuilding({ x: 120, y: 108, w: 64, d: 52, h }).s,
  )}</svg>`
}

/** Миниатюра комплекса для карточки. */
export function complexThumb() {
  return html`<svg viewBox="0 0 260 170" role="img" aria-label="Изображение комплекса">${sceneDefs}${complexCluster({ cx: 130, cy: 96, seed: 3 })}</svg>`
}
