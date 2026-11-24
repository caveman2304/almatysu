// 3D-разрез: здание, слои грунта и трубы с водой под землёй (отдельная страница во встроенном окне).
import { html, mount, chip } from '../ui.js'

export async function render(el) {
  mount(el, html`
    <h1 class="page-title">3D-разрез участка</h1>
    <p class="page-sub">Здание, слои грунта и подземные трубы. Данные приходят из единого хаба (ГИС, SCADA, биллинг, лаборатория).</p>
    <section class="card iframe-card"><iframe src="/underground.html?embed=1" title="3D-разрез участка" loading="lazy"></iframe></section>`)
}
