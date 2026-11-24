// Страница входа. Показывается вместо сайта, пока нет сессии.
import { send } from '../api.js'
import { html, mount, icon } from '../ui.js'

export function renderLogin(el, onLogin) {
  mount(el, html`
    <div class="login-wrap">
      <form class="card login-card" id="login" autocomplete="on">
        <div class="login-brand"><svg viewBox="0 0 32 40" width="34" height="42" aria-hidden="true"><path d="M16 2C9 11 3 17 3 25a13 13 0 0 0 26 0C29 17 23 11 16 2z" fill="#1b84d6"/></svg><h1>АлматыСу</h1></div>
        <p class="hint">Войдите, чтобы открыть систему управления водой.</p>
        <label class="field">Логин<input name="username" autocomplete="username" required autofocus></label>
        <label class="field">Пароль<input name="password" type="password" autocomplete="current-password" required></label>
        <p class="state error" id="login-error" role="alert" hidden></p>
        <button class="btn primary" type="submit">${icon('user', 16)} Войти</button>
      </form>
    </div>`)
  const form = el.querySelector('#login')
  const error = el.querySelector('#login-error')
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    error.hidden = true
    const button = form.querySelector('button')
    button.disabled = true
    try {
      onLogin(await send('POST', '/auth/login', { username: form.username.value, password: form.password.value }))
    } catch (err) {
      error.textContent = err.message
      error.hidden = false
      button.disabled = false
      form.password.select()
    }
  })
}
