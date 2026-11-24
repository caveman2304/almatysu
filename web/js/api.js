// Клиент API платформы. Все экраны получают данные только через него.
export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export async function api(path, params = {}) {
  const query = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') query.set(k, v)
  }
  const qs = query.toString()
  let res
  try {
    res = await fetch(`/api${path}${qs ? `?${qs}` : ''}`, { headers: { accept: 'application/json' } })
  } catch {
    throw new ApiError('Нет связи с сервером. Проверьте подключение и обновите страницу.', 0)
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new ApiError(body.error ?? `Ошибка сервера (${res.status})`, res.status)
  }
  return res.json()
}
