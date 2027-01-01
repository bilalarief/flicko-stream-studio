export function requireThat(ok: unknown, status = 403, message = 'Access denied'): asserts ok {
  if (!ok) throw Object.assign(new Error(message), { status })
}
