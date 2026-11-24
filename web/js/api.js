// Клиент API платформы. Все экраны получают данные только через него.
export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function request(method, path, { params = {}, body } = {}) {
  const query = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') query.set(k, v)
  }
  const qs = query.toString()
  let res
  try {
    res = await fetch(`/api${path}${qs ? `?${qs}` : ''}`, {
      method,
      headers: { accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('Нет связи с сервером. Проверьте подключение и обновите страницу.', 0)
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    // Сессия истекла: главный модуль покажет вход. Для самого входа 401 — это неверный пароль.
    if (res.status === 401 && !path.startsWith('/auth/login')) window.dispatchEvent(new Event('auth:expired'))
    throw new ApiError(data.error ?? `Ошибка сервера (${res.status})`, res.status)
  }
  return res.json()
}

export const api = (path, params) => request('GET', path, { params })
export const send = (method, path, body) => request(method, path, { body: body ?? {} })
