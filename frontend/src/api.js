let csrfToken = ''

export function setCsrfToken(value) {
  csrfToken = value || ''
}

export async function apiFetch(url, options = {}) {
  const headers = new Headers(options.headers || {})
  const method = (options.method || 'GET').toUpperCase()
  if (csrfToken && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) headers.set('X-CSRF-Token', csrfToken)
  const response = await fetch(url, { ...options, headers, credentials: 'same-origin' })
  if (response.status === 401 && !url.includes('/api/auth/')) {
    window.dispatchEvent(new Event('opengrc-auth-expired'))
  }
  return response
}
