import { mutation, productAPI } from './api'
import { activeUser } from './context'

export async function reportActivity(module: string, metric: 'active_seconds' | 'exports_count', value: number, resourceId: string) {
  if (!activeUser.value) return
  try {
    await productAPI('/api/telemetry/activity', {
      ...mutation('POST', { module, metric_type: metric, value, resource_id: resourceId }),
      keepalive: true,
    })
  } catch {
    // Activity reporting must never interrupt editing or exporting.
  }
}
