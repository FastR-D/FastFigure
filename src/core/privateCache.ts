// Browser caches are optional. Only a verified product session may select a namespace.
// Never read legacy unscoped keys: their owner cannot be established safely.
const identityKey = 'fastfigure.cache.identity.v1'
interface Scope { user: string; project: string }
let current: Scope | undefined

export function activatePrivateCache(user: string, project: string) {
  if (!user || !project) throw new Error('私有缓存需要已验证的用户与项目')
  current = { user, project }
  announcePrivateCacheIdentity(user)
}
export function announcePrivateCacheIdentity(user: string) {
  try { localStorage.setItem(identityKey, user) } catch { /* Optional storage. */ }
}
export function clearPrivateCacheIdentity(broadcast = true) {
  current = undefined
  try { if (broadcast) localStorage.removeItem(identityKey) } catch { /* Optional storage. */ }
}
export function privateCacheIdentityChanged(event: StorageEvent) {
  return !!current && (event.key === null || event.key === identityKey && event.newValue !== current.user)
}
export function privateCache(base: string, level: 'user' | 'project' = 'project') {
  const scope = current
  const key = scope ? `${base}:scoped:${JSON.stringify(level === 'user' ? [scope.user] : [scope.user, scope.project])}` : undefined
  const valid = () => {
    if (!scope || current !== scope) return false
    try { return localStorage.getItem(identityKey) === scope.user } catch { return false }
  }
  return {
    key,
    valid,
    read(): string | null { return key && valid() ? localStorage.getItem(key) : null },
    write(value: string) {
      if (!key || !valid()) throw new Error('登录身份已变化，请重新打开项目')
      localStorage.setItem(key, value)
    },
  }
}
