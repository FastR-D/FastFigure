import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { activeUser } from './context'
import { reportActivity } from './telemetry'

const fetchMock = vi.fn<typeof fetch>()
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  activeUser.value = { id: 'local', subject: 'cas', name: 'User', email: '', role: 'user', enabled: true }
})
afterEach(() => {
  activeUser.value = null
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

describe('activity reporting', () => {
  it('posts the activity without sending a browser-supplied identity', async () => {
    fetchMock.mockResolvedValue(new Response('{"ok":true}'))
    await reportActivity('components', 'active_seconds', 60, 'project')
    expect(fetchMock).toHaveBeenCalledWith('/api/telemetry/activity', {
      method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ module: 'components', metric_type: 'active_seconds', value: 60, resource_id: 'project' }),
    })
  })
  it('does not report for an unauthenticated visitor', async () => {
    activeUser.value = null
    await reportActivity('export', 'exports_count', 1, 'project')
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('silently handles network and server errors', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    await expect(reportActivity('export', 'exports_count', 1, 'project')).resolves.toBeUndefined()
    fetchMock.mockResolvedValueOnce(new Response('{"error":"unavailable"}', { status: 503 }))
    await expect(reportActivity('export', 'exports_count', 1, 'project')).resolves.toBeUndefined()
    fetchMock.mockResolvedValueOnce(new Response('bad gateway', { status: 502 }))
    await expect(reportActivity('canvas', 'active_seconds', 60, 'project')).resolves.toBeUndefined()
  })
})
