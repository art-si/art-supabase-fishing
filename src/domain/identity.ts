export function loginIdentifier(value: string) {
  const id = value.trim()
  if (/^DY[0-9a-f]{12}$/i.test(id)) return { handle: id.toUpperCase() }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(id)) return { email: id.toLowerCase() }
  const mobile = id.replace(/[\s-]/g, '').replace(/^(?:\+?86)(?=1\d{10}$)/, '')
  if (/^1[3-9]\d{9}$/.test(mobile)) return { phone: '+86' + mobile }
  return null
}
