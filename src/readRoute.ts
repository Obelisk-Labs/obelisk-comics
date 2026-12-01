export function readRoute(hash = window.location.hash) {
  const match = /^#\/read\/([^/]+)$/.exec(hash)
  if (!match) return null
  try {
    return decodeURIComponent(match[1])
  } catch {
    return null
  }
}
