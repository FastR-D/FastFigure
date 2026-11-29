import { randomUUID } from 'node:crypto'
import { applicationClient, profileFor } from '@fastrd/harness-client/node'
import type { HarnessClient } from '@fastrd/harness-client'
import type { HarnessAdapter, HarnessTurn } from './adapters.ts'
import type { HarnessKind, HarnessStatus } from '../../src/core/harness.ts'

/** Figure owns its IR validator and review state; FastHarness owns all execution. */
export class ClientAdapter implements HarnessAdapter {
  private sessionId?: string
  private active?: string
  constructor(readonly kind: HarnessKind, private client: HarnessClient = applicationClient(), private profileId = profileFor(kind)) {}
  private async profile() {
    const profile = (await this.client.profiles()).find(p => p.id === this.profileId && p.provider === this.kind && p.apps.includes('fastfigure'))
    if (!profile || profile.policy !== 'review') throw new Error('FastFigure 需要已授权的 FastHarness 审阅配置（禁止工具执行）')
    return profile
  }
  async status(): Promise<HarnessStatus> {
    try { const profile = await this.profile(); return { kind: this.kind, state: 'ready', version: `FastHarness v1 / profile ${profile.version}`, message: `${profile.name} · ${profile.model}`, images: profile.capabilities.images } }
    catch (error) { return { kind: this.kind, state: 'unavailable', message: error instanceof Error ? error.message : 'FastHarness 不可用', images: false } }
  }
  async send(input: HarnessTurn): Promise<string> {
    input.signal.throwIfAborted()
    const profile = await this.profile()
    if (input.model && input.model !== profile.model) throw new Error(`模型由 FastHarness 配置管理：${profile.model}；请清空应用内模型覆盖`)
    if (!this.sessionId) this.sessionId = (await this.client.createSession({ app: 'fastfigure', projectId: randomUUID(), profileId: profile.id, title: 'FastFigure 绘图' })).id
    input.signal.throwIfAborted()
    const images = (input.images ?? []).map(image => {
      const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/s.exec(image.dataUrl)
      if (!match) throw new Error('不支持的图片格式')
      return { mediaType: match[1] as 'image/png', base64: match[2] }
    })
    const run = await this.client.start(this.sessionId, { content: input.content, images })
    this.active = run.id
    let cancel: Promise<unknown> | undefined
    const abort = () => { cancel ??= this.client.cancel(run.id); void cancel.catch(() => {}) }
    input.signal.addEventListener('abort', abort, { once: true }); if (input.signal.aborted) abort()
    try {
      for await (const event of this.client.events(run.id)) {
        if (event.type === 'assistant.delta') input.emit('assistant.delta', String(event.data.text ?? ''))
        if (event.type === 'activity') input.emit('activity', String(event.data.title ?? '处理中'))
        if (event.type === 'approval.requested') { await this.client.approve(run.id, String(event.data.approvalId), 'decline'); throw new Error('绘图审阅配置意外请求了工具权限') }
      }
      await cancel; input.signal.throwIfAborted()
      const completed = await this.client.run(run.id)
      if (completed.status !== 'completed') throw new Error(completed.error ?? `Harness ${completed.status}`)
      return completed.output
    } finally { input.signal.removeEventListener('abort', abort); this.active = undefined }
  }
  async dispose() { if (this.active) await this.client.cancel(this.active) }
}
