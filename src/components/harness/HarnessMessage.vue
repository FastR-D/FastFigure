<script setup lang="ts">
import { computed } from 'vue'
import { MessagePrimitiveParts, MessagePrimitiveRoot, useAuiState } from '@assistant-ui/vue'
import { Header, Text } from '@fastrd/ui-vue'
import { BrandMark } from '../ui'
import type { Harness } from '../../composables/useHarness'
import type { ReconstructionTask } from '../../core/reconstructionContract'
import HarnessResult from './HarnessResult.vue'

const props = defineProps<{ harness: Harness; provider: string }>()
const emit = defineEmits<{ retry: [content: string, task?: ReconstructionTask]; inspect: [id: string] }>()
const id = useAuiState(state => state.message.id)
const turn = computed(() => props.harness.turns.value.find(item => item.id === id.value))
const assistant = useAuiState(state => state.message.role === 'assistant')
</script>

<template>
  <MessagePrimitiveRoot class="assistant-message" :class="assistant ? 'assistant-message-agent' : 'assistant-message-user'" :data-turn-id="assistant ? id : undefined">
    <Header v-if="assistant"><BrandMark /><Text>{{ provider }}</Text></Header>
    <MessagePrimitiveParts>
      <template #data>
        <HarnessResult v-if="turn" :turn="turn" :harness="harness" @retry="(content, task) => emit('retry', content, task)" @inspect="emit('inspect', $event)" />
      </template>
    </MessagePrimitiveParts>
  </MessagePrimitiveRoot>
</template>
