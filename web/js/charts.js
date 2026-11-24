// Лёгкие SVG-графики без библиотек. Все подписи берут значения из данных.
import { html, raw, esc, fmt, dayLabel } from './ui.js'

export const PALETTE = ['#1b84d6', '#12a594', '#6f63e8', '#f2a122', '#ee6b57', '#9db4c8']

// «Красивые» деления оси: шаг 1, 2, 2.5, 5 × 10^n.
export function niceScale(min, max, count = 4) {
  if (max <= min) max = min + 1
  const span = max - min
  const raw = span / count
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow
  const lo = Math.floor(min / step) * step
  const hi = Math.ceil(max / step) * step
  const ticks = []
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6)
  return { lo, hi, ticks }
}

/**
 * Столбцы (левая ось, от нуля) и линия (правая ось) по датам.
 * bars и line — массивы чисел одной длины с days.
 */
export function barLine({ days, bars, line, barName, lineName, barDigits = 0, lineDigits = 1, height = 220, width = 640, lineOnLeft = false }) {
  const W = width
  const H = height
  const pad = { l: 52, r: line && !lineOnLeft ? 48 : 12, t: 14, b: 26 }
  const iw = W - pad.l - pad.r
  const ih = H - pad.t - pad.b
  const left = niceScale(0, Math.max(...bars, ...(lineOnLeft ? line : [])) * 1.05)
  const right = line && !lineOnLeft ? niceScale(Math.min(...line) * 0.97, Math.max(...line) * 1.03) : null
  const yL = (v) => pad.t + ih - ((v - left.lo) / (left.hi - left.lo)) * ih
  const yR = lineOnLeft ? yL : (v) => pad.t + ih - ((v - right.lo) / (right.hi - right.lo)) * ih
  const slot = iw / days.length
  const bw = Math.min(46, slot * 0.58)

  const grid = left.ticks
    .map((t) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${yL(t)}" y2="${yL(t)}" stroke="#dde9f3" stroke-dasharray="3 4"/><text x="${pad.l - 8}" y="${yL(t) + 4}" text-anchor="end">${esc(fmt(t, 0))}</text>`)
    .join('')
  const rightTicks = right
    ? right.ticks.map((t) => `<text x="${W - pad.r + 8}" y="${yR(t) + 4}">${esc(fmt(t, lineDigits > 0 && right.hi < 20 ? 1 : 0))}</text>`).join('')
    : ''
  const barsSvg = bars
    .map((v, i) => {
      const x = pad.l + slot * i + (slot - bw) / 2
      const y = yL(v)
      return `<rect x="${x}" y="${y}" width="${bw}" height="${yL(left.lo) - y}" rx="7" fill="url(#barg)"><title>${esc(dayLabel(days[i]))}: ${esc(fmt(v, barDigits))} ${esc(barName ?? '')}</title></rect>`
    })
    .join('')
  const pts = line ? line.map((v, i) => [pad.l + slot * i + slot / 2, yR(v)]) : []
  const lineSvg = line
    ? `<polyline points="${pts.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#12a594" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>` +
      pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="#fff" stroke="#12a594" stroke-width="2.2"><title>${esc(dayLabel(days[i]))}: ${esc(fmt(line[i], lineDigits))} ${esc(lineName ?? '')}</title></circle>`).join('')
    : ''
  const step = Math.ceil(days.length / 12) // на длинных рядах подписываем не каждый день
  const labels = days.map((d, i) => (i % step ? '' : `<text x="${pad.l + slot * i + slot / 2}" y="${H - 6}" text-anchor="middle">${esc(dayLabel(d))}</text>`)).join('')

  return html`<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${barName ?? 'График'}"><defs><linearGradient id="barg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5cc8ff"/><stop offset="1" stop-color="#1b84d6"/></linearGradient></defs>${raw(grid + rightTicks + barsSvg + lineSvg + labels)}</svg></div>`
}

/** Кольцевая диаграмма. segments: [{label, value, color}] */
export function donut({ segments, top, bottom, size = 150, thickness = 20 }) {
  const total = segments.reduce((s, x) => s + x.value, 0) || 1
  const r = (size - thickness) / 2
  const c = 2 * Math.PI * r
  let offset = 0
  const gap = segments.filter((s) => s.value > 0).length > 1 ? 2 : 0
  const arcs = segments
    .filter((s) => s.value > 0)
    .map((s) => {
      const len = (s.value / total) * c
      const dash = `${Math.max(0, len - gap)} ${c - Math.max(0, len - gap)}`
      const arc = `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${s.color}" stroke-width="${thickness}" stroke-dasharray="${dash}" stroke-dashoffset="${-offset}" transform="rotate(-90 ${size / 2} ${size / 2})"><title>${esc(s.label)}: ${esc(fmt(s.value, 0))}</title></circle>`
      offset += len
      return arc
    })
    .join('')
  return html`<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="${top ?? ''} ${bottom ?? ''}" style="flex:none;max-width:100%"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="#e8f1f8" stroke-width="${thickness}"/>${raw(arcs)}<text x="50%" y="${bottom ? '47%' : '53%'}" text-anchor="middle" font-family="inherit" font-weight="800" font-size="${size > 140 ? 19 : 16}" fill="#12304a">${top}</text>${bottom ? raw(`<text x="50%" y="62%" text-anchor="middle" font-family="inherit" font-weight="600" font-size="11" fill="#5f768b">${esc(bottom)}</text>`) : ''}</svg>`
}

/** Мини-график для таблиц. */
export function sparkline(values, { width = 120, height = 32, color = '#1b84d6' } = {}) {
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const pts = values.map((v, i) => [3 + (i / (values.length - 1)) * (width - 6), height - 4 - ((v - min) / span) * (height - 8)])
  const last = pts[pts.length - 1]
  return html`<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true"><polyline points="${pts.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${last[0]}" cy="${last[1]}" r="3" fill="${color}"/></svg>`
}
