import type { ExternalStoreAdapter, ThreadMessageLike } from '@assistant-ui/core'
import { AssistantRuntimeImpl, ExternalStoreRuntimeCore } from '@assistant-ui/core/internal'
import { RuntimeAdapter } from '@assistant-ui/core/store'
import { AuiConfig } from '@assistant-ui/vue'
import { computed, onScopeDispose, watch } from 'vue'
import type { Harness } from '../composables/useHarness'

export function useFigureAssistant(harness: Harness) {
  const messages = computed<ThreadMessageLike[]>(() => {
    const history = harness.turns.value.flatMap<ThreadMessageLike>(turn => [
      { id: `user-${turn.id}`, role: 'user', content: turn.content, createdAt: new Date(turn.createdAt) },
      {
        id: turn.id,
        role: 'assistant',
        content: [
          ...(turn.message && turn.status !== 'cancelled' ? [{ type: 'text' as const, text: turn.message }] : []),
          { type: 'data', name: 'figure-result', data: { turnId: turn.id } },
        ],
        createdAt: new Date(turn.createdAt),
        status: turn.status === 'running' ? { type: 'running' }
          : turn.status === 'cancelled' ? { type: 'incomplete', reason: 'cancelled' }
            : turn.status === 'failed' ? { type: 'incomplete', reason: 'error' }
              : { type: 'complete', reason: 'stop' },
      },
    ])
    if (harness.userContent.value && !harness.runId.value) {
      history.push({ id: 'pending-user', role: 'user', content: harness.userContent.value })
    }
    return history
  })
  const adapter = (): ExternalStoreAdapter<ThreadMessageLike> => ({
    messages: messages.value,
    convertMessage: message => message,
    isRunning: harness.busy.value,
    isDisabled: harness.locked.value || harness.loading.value || harness.status.value?.state !== 'ready',
    onNew: async message => {
      harness.draft.value = message.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('\n')
      await harness.send()
      // The backend clears the draft only after it accepts a run.
      composer.setText(harness.draft.value)
    },
    onCancel: harness.cancel,
  })
  const core = new ExternalStoreRuntimeCore(adapter())
  const runtime = new AssistantRuntimeImpl(core)
  const composer = runtime.thread.composer
  onScopeDispose(composer.unstable_on('textChange', ({ text, origin }) => {
    if (origin === 'user') harness.draft.value = text
  }))
  watch(harness.draft, text => composer.setText(text), { immediate: true })
  watch(adapter, value => core.setAdapter(value), { flush: 'sync' })
  return AuiConfig({ threads: RuntimeAdapter(runtime) })
}
