// Карта на тайлах OpenStreetMap без библиотек: перетаскивание, колесо мыши, кнопки +/−, клавиши и метки поверх карты.
// shortcut: нет щипка двумя пальцами и инерции; для полигонов и кластеров меток перейти на Leaflet или MapLibre.
import { esc } from './ui.js'

const TILE = 256
const MIN_Z = 10
const MAX_Z = 16
const tileUrl = (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`

// Проекция Web Mercator: широта/долгота → пиксели мира на заданном масштабе.
export function project(lat, lon, z) {
  const scale = TILE * 2 ** z
  const s = Math.sin((lat * Math.PI) / 180)
  return { x: ((lon + 180) / 360) * scale, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * scale }
}

/**
 * @param host      элемент, который станет картой (нужна высота в CSS)
 * @param points    [{ id, lat, lon, ... }]
 * @param marker    (point) => { tone, label, text } — вид метки; text уже экранирован вызывающим
 * @param detail    (point) => html-строка карточки выбранной точки
 * @param onSelect  (point|null) => void
 */
export function mountGeoMap(host, { points, lines = [], marker, detail, onSelect = () => {} }) {
  host.classList.add('geomap')
  host.setAttribute('role', 'group')
  host.setAttribute('aria-label', 'Карта Алматы с комплексами')
  host.tabIndex = 0
  host.innerHTML = `<div class="gm-tiles"></div><svg class="gm-lines" aria-hidden="true"></svg><div class="gm-markers"></div>
    <div class="gm-ctl"><button type="button" data-z="1" aria-label="Приблизить">+</button><button type="button" data-z="-1" aria-label="Отдалить">−</button><button type="button" data-fit aria-label="Показать все комплексы" title="Показать все">⌖</button></div>
    <div class="gm-offline" hidden>Подложка карты не загрузилась: метки показаны без неё.</div>
    <div class="gm-detail" hidden></div>
    <div class="gm-attr">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a></div>`
  const tilePane = host.querySelector('.gm-tiles')
  const markerPane = host.querySelector('.gm-markers')
  const linePane = host.querySelector('.gm-lines')
  const detailEl = host.querySelector('.gm-detail')

  const tiles = new Map()
  const els = new Map()
  let selected = null
  let z = 12
  let cx = 0
  let cy = 0
  let frame = 0
  let loaded = 0
  let fitted = false // карта строится в отсоединённом блоке: размеры известны только после вставки на страницу

  const size = () => ({ w: host.clientWidth, h: host.clientHeight })

  function fit() {
    const { w, h } = size()
    if (!w || !h || !points.length) return
    fitted = true
    const pad = 70
    for (let zoom = MAX_Z; zoom >= MIN_Z; zoom--) {
      const ps = points.map((p) => project(p.lat, p.lon, zoom))
      const xs = ps.map((p) => p.x)
      const ys = ps.map((p) => p.y)
      const bw = Math.max(...xs) - Math.min(...xs)
      const bh = Math.max(...ys) - Math.min(...ys)
      if (bw <= w - pad * 2 && bh <= h - pad * 2) {
        z = zoom
        cx = (Math.max(...xs) + Math.min(...xs)) / 2
        cy = (Math.max(...ys) + Math.min(...ys)) / 2
        return
      }
    }
    z = MIN_Z
    const c = project(points[0].lat, points[0].lon, z)
    cx = c.x
    cy = c.y
  }

  function render() {
    frame = 0
    const { w, h } = size()
    if (!w || !h) return
    const x0 = cx - w / 2
    const y0 = cy - h / 2
    const n = 2 ** z
    const needed = new Set()
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + w) / TILE); tx++) {
      for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + h) / TILE); ty++) {
        if (ty < 0 || ty >= n) continue
        const key = `${z}/${tx}/${ty}`
        needed.add(key)
        let img = tiles.get(key)
        if (!img) {
          img = new Image(TILE, TILE)
          img.alt = ''
          img.draggable = false
          img.className = 'gm-tile'
          img.onload = () => loaded++
          img.onerror = () => img.remove() // без тайлов остаётся фон-подложка, метки работают
          img.src = tileUrl(z, ((tx % n) + n) % n, ty)
          tilePane.append(img)
          tiles.set(key, img)
        }
        img.style.transform = `translate(${tx * TILE - x0}px, ${ty * TILE - y0}px)`
      }
    }
    for (const [key, img] of tiles) {
      if (!needed.has(key)) {
        img.remove()
        tiles.delete(key)
      }
    }
    // Линии сетей: <path> на каждую линию, пересчитываются при каждом сдвиге и масштабе.
    if (lines.length) {
      linePane.innerHTML = lines.map((l) => `<path class="gm-line ${l.kind}" stroke-width="${l.width ?? 3}" d="${l.coords.map(([la, lo], i) => { const q = project(la, lo, z); return `${i ? 'L' : 'M'}${(q.x - x0).toFixed(1)} ${(q.y - y0).toFixed(1)}` }).join('')}"/>`).join('')
    }
    for (const p of points) {
      const el = els.get(p.id)
      if (!el) continue
      const { x, y } = project(p.lat, p.lon, z)
      el.style.transform = `translate(${x - x0}px, ${y - y0}px) translate(-50%, -50%)`
    }
  }
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(render)
  }

  function zoomTo(nz, ax, ay) {
    nz = Math.max(MIN_Z, Math.min(MAX_Z, nz))
    if (nz === z) return
    const { w, h } = size()
    const f = 2 ** (nz - z)
    const wx = (cx - w / 2 + ax) * f
    const wy = (cy - h / 2 + ay) * f
    cx = wx - ax + w / 2
    cy = wy - ay + h / 2
    z = nz
    schedule()
  }

  function buildMarkers() {
    markerPane.replaceChildren()
    els.clear()
    for (const p of points) {
      const m = marker(p)
      const b = document.createElement('button')
      b.type = 'button'
      b.className = `gm-marker ${m.tone}`
      b.dataset.id = p.id
      b.setAttribute('aria-label', m.label)
      b.setAttribute('aria-pressed', String(selected === p.id))
      b.innerHTML = m.text
      markerPane.append(b)
      els.set(p.id, b)
    }
    schedule()
  }

  function showDetail() {
    const p = points.find((x) => x.id === selected)
    if (!p) {
      detailEl.hidden = true
      return
    }
    detailEl.innerHTML = `<button type="button" class="gm-close" aria-label="Закрыть">×</button>${detail(p)}`
    detailEl.hidden = false
  }

  function select(id) {
    selected = id === selected ? null : id
    for (const [key, el] of els) el.setAttribute('aria-pressed', String(key === selected))
    showDetail()
    onSelect(points.find((p) => p.id === selected) ?? null)
  }

  // Перетаскивание: маркеры и кнопки не начинают drag, поэтому клики по ним работают.
  let drag = null
  host.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.gm-marker, .gm-ctl, .gm-detail, .gm-attr')) return
    drag = { x: e.clientX, y: e.clientY }
    host.setPointerCapture(e.pointerId)
    host.classList.add('dragging')
  })
  host.addEventListener('pointermove', (e) => {
    if (!drag) return
    cx -= e.clientX - drag.x
    cy -= e.clientY - drag.y
    drag = { x: e.clientX, y: e.clientY }
    schedule()
  })
  const endDrag = () => {
    drag = null
    host.classList.remove('dragging')
  }
  host.addEventListener('pointerup', endDrag)
  host.addEventListener('pointercancel', endDrag)

  let lastWheel = 0
  host.addEventListener('wheel', (e) => {
    e.preventDefault()
    if (Date.now() - lastWheel < 200) return
    lastWheel = Date.now()
    const r = host.getBoundingClientRect()
    zoomTo(z + (e.deltaY < 0 ? 1 : -1), e.clientX - r.left, e.clientY - r.top)
  }, { passive: false })

  host.addEventListener('click', (e) => {
    const marker = e.target.closest('.gm-marker')
    if (marker) return select(marker.dataset.id)
    if (e.target.closest('.gm-close')) return select(selected)
    const ctl = e.target.closest('[data-z]')
    if (ctl) {
      const { w, h } = size()
      return zoomTo(z + Number(ctl.dataset.z), w / 2, h / 2)
    }
    if (e.target.closest('[data-fit]')) {
      fit()
      schedule()
    }
  })
  host.addEventListener('keydown', (e) => {
    if (e.target !== host) return
    const step = 80
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (moves[e.key]) {
      e.preventDefault()
      cx += moves[e.key][0]
      cy += moves[e.key][1]
      schedule()
    } else if (e.key === '+' || e.key === '=' || e.key === '-') {
      const { w, h } = size()
      zoomTo(z + (e.key === '-' ? -1 : 1), w / 2, h / 2)
    }
  })

  const ro = new ResizeObserver(() => {
    if (!fitted) fit()
    schedule()
  })
  ro.observe(host)

  buildMarkers()
  fit()
  schedule()
  const offlineTimer = setTimeout(() => {
    if (!loaded) host.querySelector('.gm-offline').hidden = false
  }, 4000)

  return {
    select: (id) => {
      if (id !== selected) select(id)
    },
    // Перерисовать метки и карточку после смены слоя данных.
    refresh() {
      buildMarkers()
      showDetail()
    },
    destroy() {
      ro.disconnect()
      clearTimeout(offlineTimer)
      cancelAnimationFrame(frame)
    },
  }
}

export const markerText = (strong, small) => `<b>${esc(strong)}</b><small>${esc(small)}</small>`
