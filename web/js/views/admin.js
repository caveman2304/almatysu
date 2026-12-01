// Админка: пользователи и тариф. Доступна только роли admin (сервер проверяет тоже).
import { api, send } from '../api.js'
import { html, mount, fmt, chip, select, icon } from '../ui.js'

const POSITIONS = ['Администратор системы', 'Заместитель генерального директора по цифровому развитию', 'Руководитель управления автоматизации', 'Генеральный директор', 'Директор департамента', 'Диспетчер ЦДС', 'Инженер департамента водопроводных сетей', 'Контролёр', 'Бригадир аварийной бригады', 'Специалист абонентской службы', 'Бухгалтер, экономист', 'Специалист по кадрам', 'Сотрудник (полный просмотр)', 'Абонент'].map((p) => ({ value: p, label: p }))

const usersCard = (users, me) => html`
  <div class="card-head"><h2>${chip('user', 'violet')} Пользователи</h2></div>
  <div class="table-wrap"><table class="tbl"><thead><tr><th>Логин</th><th>Должность</th><th>Доступ</th><th class="r">Действия</th></tr></thead><tbody>
    ${users.map((u) => html`<tr><td><b>${u.name}</b>${u.name === me ? html` <small class="hint">(вы)</small>` : ''}</td><td>${u.position}${u.householdId ? html` <small class="hint">${u.householdId}</small>` : ''}</td><td>${u.role}</td>
      <td class="r"><button class="btn" data-pass="${u.name}">Сменить пароль</button> ${u.name === me ? '' : html`<button class="btn" data-del="${u.name}">Удалить</button>`}</td></tr>`)}
  </tbody></table></div>
  <form class="admin-form" id="new-user" autocomplete="off">
    <h3>Новый пользователь</h3>
    <label class="field">Логин<input name="username" required pattern="[A-Za-z0-9_.\\-]{3,32}" title="3–32 символа: латиница, цифры, . - _"></label>
    <label class="field">Пароль (от 8 символов)<input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
    <label class="field">Должность (роль назначается по ней)${select('position', POSITIONS, 'Сотрудник (полный просмотр)', 'Должность')}</label>
    <label class="field">ID квартиры (только для абонента)<input name="householdId" placeholder="cx-01-b01-h101"></label>
    <button class="btn primary" type="submit">${icon('user', 16)} Создать</button>
  </form>
  <form class="admin-form" id="pass-form" hidden>
    <h3>Новый пароль для <b id="pass-name"></b></h3>
    <label class="field">Пароль (от 8 символов)<input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
    <button class="btn primary" type="submit">Сохранить</button> <button class="btn" type="button" id="pass-cancel">Отмена</button>
  </form>
  <p class="state" id="users-msg" role="status" hidden></p>`

export async function render(el, { isCurrent, session }) {
  const [users, tariff] = await Promise.all([api('/admin/users'), api('/admin/tariff')])
  if (!isCurrent()) return

  mount(el, html`
    <h1 class="page-title">Админка</h1>
    <p class="page-sub">Управление доступом и тарифом. Изменения действуют сразу. Пользователи и тариф хранятся в памяти сервера: после перезапуска вернутся значения по умолчанию.</p>
    <div class="stack">
      <section class="card" id="users">${usersCard(users, session.name)}</section>
      <section class="card">
        <div class="card-head"><h2>${chip('coin', 'sun')} Тариф</h2></div>
        <form class="admin-form" id="tariff">
          <label class="field">Вода, ₸ за м³<input name="water" type="number" min="0" step="any" required value="${tariff.water}"></label>
          <label class="field">Водоотведение, ₸ за м³<input name="sewage" type="number" min="0" step="any" required value="${tariff.sewage}"></label>
          <button class="btn primary" type="submit">Сохранить тариф</button>
        </form>
        <p class="state" id="tariff-msg" role="status" hidden></p>
        <p class="hint">Новый тариф пересчитывает начисления за всю историю, а не только за будущие дни.</p>
      </section>
    </div>`)

  const say = (node, text, isError) => {
    node.textContent = text
    node.className = `state ${isError ? 'error' : ''}`
    node.hidden = false
  }
  const usersEl = el.querySelector('#users')
  const repaint = (list) => mount(usersEl, usersCard(list, session.name))
  const msg = () => usersEl.querySelector('#users-msg')
  let passFor = null

  usersEl.addEventListener('click', async (e) => {
    const del = e.target.closest('[data-del]')?.dataset.del
    const pass = e.target.closest('[data-pass]')?.dataset.pass
    if (e.target.id === 'pass-cancel') usersEl.querySelector('#pass-form').hidden = true
    if (pass) {
      passFor = pass
      usersEl.querySelector('#pass-name').textContent = pass
      usersEl.querySelector('#pass-form').hidden = false
      usersEl.querySelector('#pass-form input').focus()
    }
    if (del && e.target.dataset.confirm !== del) {
      // Подтверждение без диалога: первый клик меняет подпись кнопки.
      e.target.dataset.confirm = del
      e.target.textContent = 'Точно удалить?'
    } else if (del) {
      try {
        repaint(await send('DELETE', `/admin/users/${encodeURIComponent(del)}`))
        say(msg(), `Пользователь ${del} удалён.`)
      } catch (err) {
        say(msg(), err.message, true)
      }
    }
  })

  usersEl.addEventListener('submit', async (e) => {
    e.preventDefault()
    const f = e.target
    try {
      if (f.id === 'new-user') {
        const list = await send('POST', '/admin/users', { username: f.username.value, password: f.password.value, position: f.position.value, householdId: f.householdId.value.trim() || undefined })
        repaint(list)
        say(msg(), `Пользователь ${f.username.value} создан.`)
      } else if (f.id === 'pass-form') {
        await send('PUT', `/admin/users/${encodeURIComponent(passFor)}/password`, { password: f.password.value })
        f.reset()
        f.hidden = true
        say(msg(), `Пароль пользователя ${passFor} изменён, его сессии закрыты.`)
      }
    } catch (err) {
      say(msg(), err.message, true)
    }
  })

  el.querySelector('#tariff').addEventListener('submit', async (e) => {
    e.preventDefault()
    const f = e.target
    const out = el.querySelector('#tariff-msg')
    try {
      const t = await send('PUT', '/admin/tariff', { water: Number(f.water.value), sewage: Number(f.sewage.value) })
      say(out, `Тариф сохранён: ${fmt(t.water + t.sewage)} ₸ за м³.`)
    } catch (err) {
      say(out, err.message, true)
    }
  })
}
