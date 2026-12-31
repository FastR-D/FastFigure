<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { AuiProvider, ComposerPrimitiveCancel, ComposerPrimitiveInput, ComposerPrimitiveSend, ThreadPrimitiveMessages, ThreadPrimitiveRoot, ThreadPrimitiveScrollToBottom, ThreadPrimitiveViewport } from '@assistant-ui/vue'
import { Aside, Box, Button, Disclosure, DisclosureTrigger, EmptyState, Field, Footer, Header, Heading, Loading, Modal,ModalBody,Select, Text, TextField } from '@fastrd/ui-vue'
import { ErrorMessage, Icon } from '../ui'
import IconButton from '../ui/IconButton.vue'
import { useEditor } from '../../composables/useEditor'
import { createHarness } from '../../composables/useHarness'
import HarnessSettings from '../../product/HarnessSettings.vue'
import { harnessPreference } from '../../product/harness-preference'
import HarnessAttachments from './HarnessAttachments.vue'
import HarnessMessage from './HarnessMessage.vue'
import { useFigureAssistant } from '../../assistant/runtime'
import HarnessReconstruction from './HarnessReconstruction.vue'
import HarnessRecipeTargets from './HarnessRecipeTargets.vue'
import RepairPlanProgress from './RepairPlanProgress.vue'
import StyleAssetSummary from '../library/StyleAssetSummary.vue'
import type { ReconstructionTask } from '../../core/reconstructionContract'
const editor = useEditor(), harness = createHarness(editor), settingsOpen = ref(false)
const config = useFigureAssistant(harness)
watch(harnessPreference, preference => {
  if (preference.provider && preference.provider !== harness.kind.value) harness.setKind(preference.provider)
  else void harness.refresh()
}, { immediate: !!harnessPreference.value.provider })
const surface = useTemplateRef<HTMLElement>('surface')
const provider = computed(() => harness.kind.value === 'codex' ? 'Codex' : 'Claude')
const open = computed(() => editor.activePanel.value === 'assistant')
const editTargets=computed(()=>editor.assistantEditIds.value.map(id=>{
  const doc=editor.figure.value
  return doc.nodes.find(o=>o.id===id)?.label||doc.containers.find(o=>o.id===id)?.title||doc.edges.find(o=>o.id===id)?.label||id
}))
watch(editor.assistantEditIds,ids=>{if(ids.length){harness.intent.value='draw';void focusDraft()}},{immediate:true})
watch(editor.assistantSeed, value => { if (value) { harness.intent.value='draw';harness.clearReconstruction();harness.draft.value = value; editor.assistantSeed.value = '' } }, { immediate: true })
watch(editor.assistantReferenceId,id=>{if(id){harness.clearComposition();editor.referenceId.value=id;harness.attachReference.value=true;editor.assistantReferenceId.value=''}}, { immediate: true })
watch(editor.assistantDataset,(value,previous)=>{if(value){harness.clearComposition();harness.intent.value='draw';harness.clearReconstruction();editor.assistantStyle.value=null;harness.attachReference.value=!!editor.activeReference.value;if(!previous||value.visualizationGoal!==previous.visualizationGoal||!harness.draft.value.trim())harness.draft.value=[value.visualizationGoal,'请结合研究问题与这份数据，分析适合的可视化形式、字段映射和样式，说明选择理由、备选与待确认事项。'].filter(Boolean).join('\n')}}, { immediate: true })
watch(editor.assistantStyle,value=>{if(value){harness.intent.value='draw';harness.clearComposition();harness.clearReconstruction();const wasData=!!editor.assistantDataset.value;editor.assistantDataset.value=null;if(wasData||!harness.draft.value.trim())harness.draft.value=`请结合当前图件与风格素材${value.name}，改进模块图示、配色和简短注释。`}}, { immediate: true })
watch(editor.assistantTask,value=>{if(value){harness.prepareReconstruction(value.task,value.content);editor.assistantTask.value=null}}, { immediate: true })
async function focusDraft() {
  await nextTick()
  surface.value?.querySelector<HTMLTextAreaElement>('textarea[aria-label="绘图要求"]')?.focus({ preventScroll: true })
}
watch(harness.refinementFrom, value => { if (value) void focusDraft() })
watch(open, async value => {
  if (!value) { settingsOpen.value = false; return }
  if (!harness.statuses.value.length) await harness.refresh()
  void focusDraft()
}, { immediate: true })
function retry(content: string, task?: ReconstructionTask) {
  if (task) { harness.prepareReconstruction(task, content); return }
  harness.reconstructionTask.value = null
  harness.draft.value = content
  void harness.send()
}
async function inspect(id: string) {
  await harness.inspectTurn(id)
  await nextTick()
  surface.value?.querySelector<HTMLElement>(`[data-turn-id="${id}"]`)?.scrollIntoView({ block: 'start' })
}
onBeforeUnmount(harness.dispose)
</script>

<template>
  <Aside v-show="open" ref="surface" class="assistant-panel" data-assistant-panel aria-label="Harness 绘图助手">
    <Box class="assistant-session-bar"><Button size="xs" variant="quiet" @click="settingsOpen = true">Harness</Button><Select :value="harness.selectedSessionId.value" :disabled="harness.locked.value || harness.loading.value" :options="harness.sessions.value.map((s,i) => ({value:s.id,label:`${s.kind} · ${s.title} (${harness.sessions.value.length-i})`}))" placeholder="新的绘图会话" size="sm" aria-label="Harness 会话" @change="harness.loadSession($event)" /><IconButton icon="plus" label="新建会话" :disabled="harness.locked.value || harness.loading.value || harness.status.value?.state !== 'ready'" @click="harness.newSession" /></Box>
    <RepairPlanProgress :harness="harness" />
    <AuiProvider :config="config">
      <ThreadPrimitiveRoot class="assistant-thread" :key="harness.selectedSessionId.value">
        <ThreadPrimitiveViewport class="assistant-stream" role="log" aria-label="Harness 运行结果">
          <EmptyState v-if="!harness.turns.value.length && !harness.userContent.value && !harness.error.value" class="assistant-empty" title="从一张结构图开始">
            <Button size="xs" @click="harness.intent.value='design-review';harness.draft.value = '分析当前方法图，提出布局与可读性改进建议。';focusDraft()">分析当前图件</Button>
            <Button size="xs" @click="harness.draft.value = '结合参考组件，为当前方法设计清晰的模块化结构图。';focusDraft()">结合组件绘图</Button>
          </EmptyState>
          <Text v-if="harness.omittedTurns.value" class="muted-caption">另有 {{ harness.omittedTurns.value }} 轮已清理</Text>
          <ThreadPrimitiveMessages>
            <HarnessMessage :harness="harness" :provider="provider" @retry="retry" @inspect="inspect" />
          </ThreadPrimitiveMessages>
          <ErrorMessage v-if="harness.error.value && !settingsOpen" class="error-text" :message="harness.error.value" />
          <Text v-if="harness.reviewSync.value" role="status" class="muted-caption">正在保存候选图处理状态…</Text>
          <Box v-if="harness.reviewError.value" class="assistant-sync-error"><ErrorMessage class="error-text" :message="harness.reviewError.value" /><Button size="xs" :disabled="harness.reviewSync.value" @click="harness.syncReview">重试同步处理状态</Button></Box>
          <ThreadPrimitiveScrollToBottom class="fastui-button fastui-button--quiet fastui-button--xs assistant-jump">回到最新消息 <Icon name="chevron" /></ThreadPrimitiveScrollToBottom>
        </ThreadPrimitiveViewport>
      </ThreadPrimitiveRoot>
    <Footer class="assistant-composer">
      <Box v-if="editTargets.length" class="assistant-adopted-plan" data-testid="edit-scope">
        <Text :title="editTargets.join('、')">仅改选区 · {{ editTargets.length }} 项 · {{ editTargets.slice(0,2).join('、').slice(0,48) }}{{ editTargets.length>2?'…':'' }}</Text>
        <Text class="muted-caption">本轮范围已固定，只使用当前图和勾选的参考图。越界修改将被拒绝。</Text>
        <Button size="xs" variant="quiet" :disabled="harness.locked.value" @click="editor.assistantEditIds.value=[]">解除选区限制</Button>
      </Box>
      <Field v-else-if="!harness.reconstructionTask.value&&!editor.assistantDataset.value" class="assistant-task-row"><Text>本轮任务</Text><Select :value="harness.intent.value" :disabled="harness.locked.value||harness.loading.value||!!harness.adoptedComposition.value" :options="[{value:'draw',label:'生成候选图'},{value:'plan',label:'先规划绘图方案'},{value:'edit-recipes',label:'调整已有组合参数'},{value:'design-review',label:'审阅当前主图'}]" size="xs" aria-label="助手本轮任务" @change="harness.intent.value=$event as 'draw'|'plan'|'edit-recipes'|'design-review'" /></Field>
      <Box v-if="harness.adoptedComposition.value" class="assistant-adopted-plan"><Text>已采用方案：{{ harness.adoptedComposition.value.record.plan.title }}</Text><Text class="muted-caption">来源和方案已固定，发送要求后生成候选。</Text><Text v-if="harness.compositionStale.value" role="alert" class="error-text">画布或参考图已变化，请清除方案重新规划，或还原后发送。</Text><Button size="xs" variant="quiet" :disabled="harness.locked.value" @click="harness.clearComposition">清除已采用方案</Button></Box>
      <Text v-if="harness.intent.value==='design-review'" class="muted-caption">审阅整张画布的视觉重点、结构搭配与留白。请说明研究论点和使用场景；返回定位建议，画布保持原样。</Text>
      <HarnessRecipeTargets v-if="harness.intent.value==='edit-recipes'" :disabled="harness.locked.value||harness.loading.value" />
      <HarnessReconstruction v-if="!editTargets.length&&!['edit-recipes','design-review'].includes(harness.intent.value)" :harness="harness" />
      <Box v-if="editor.assistantStyle.value&&!harness.adoptedComposition.value" class="assistant-style-attachment"><StyleAssetSummary :asset="editor.assistantStyle.value" /><IconButton icon="close" label="移除风格附件" :disabled="harness.locked.value" @click="editor.assistantStyle.value=null" /></Box>
      <Box v-if="!editTargets.length&&harness.intent.value!=='design-review'&&!harness.reconstructionTask.value" class="assistant-data-attachment"><Box><Button size="xs" variant="quiet" :disabled="harness.locked.value" @click="editor.chartDataImportOpen.value=true"><Icon name="grid" />{{ editor.assistantDataset.value?'编辑数据附件':'导入数据，让助手选图' }}</Button><IconButton v-if="editor.assistantDataset.value" icon="close" label="移除数据附件" :disabled="harness.locked.value" @click="editor.assistantDataset.value=null" /></Box><Text v-if="editor.assistantDataset.value" class="muted-caption">{{ editor.assistantDataset.value.name }}{{ editor.assistantDataset.value.preparation?' · 已确认展开（原表保留）':'' }} · {{ editor.assistantDataset.value.rows.length }} 行 × {{ editor.assistantDataset.value.columns.length }} 列 · {{ editor.assistantDataset.value.origin==='example'?'示例数据':'用户填写' }}{{ editor.assistantDataset.value.sampleMeaning==='raw-observations'?' · 声明为原始观测':editor.assistantDataset.value.sampleMeaning==='summaries'?' · 已汇总统计量':' · 数值含义待确认' }}；先说明要表达的问题，可附参考图。</Text></Box>
      <HarnessAttachments v-if="!['edit-recipes','design-review'].includes(harness.intent.value)&&!harness.adoptedComposition.value" :harness="harness" :components="!editTargets.length&&!harness.adoptedComponentSearch.value&&(!harness.reconstructionTask.value||harness.reconstructionTask.value.kind==='reconstruct'&&harness.reuseReconstructionComponents.value)&&!editor.assistantDataset.value" :references="!harness.reconstructionTask.value" />
      <Box class="assistant-input-box">
        <ComposerPrimitiveInput class="assistant-input" maxlength="12000" rows="2" aria-label="绘图要求" placeholder="描述图件要求…" title="Enter 发送，Shift + Enter 换行" />
        <Box class="assistant-composer-toolbar">
          <Button size="xs" variant="quiet" aria-label="切换模型设置" @click="settingsOpen = !settingsOpen"><Text>{{ provider }}</Text><Text class="assistant-model">{{ harness.model.value || '默认模型' }}</Text><Icon name="chevron" /></Button>
          <ComposerPrimitiveCancel v-if="harness.busy.value" class="fastui-button fastui-button--secondary fastui-button--xs" :disabled="harness.cancelling.value"><Icon name="close" />{{ harness.cancelling.value ? '正在停止…' : '停止运行' }}</ComposerPrimitiveCancel>
          <ComposerPrimitiveSend v-else class="fastui-button fastui-button--primary fastui-button--xs"><Icon name="chat" />发送要求</ComposerPrimitiveSend>
        </Box>
      </Box>
      <Loading v-if="harness.preparingImage.value || harness.loading.value" :label="harness.preparingImage.value ? '正在准备图片与组件图谱…' : '正在连接…'" />
    </Footer>
    </AuiProvider>
  </Aside>
  <Modal :open="settingsOpen&&open" label="助手设置" size="md" class="assistant-settings-dialog" @close="settingsOpen=false">
    <Header><Heading>助手设置</Heading><IconButton icon="close" label="关闭助手设置" @click="settingsOpen=false" /></Header>
    <ModalBody>
      <ErrorMessage :message="harness.error.value" />
      <Box class="assistant-settings">
      <HarnessSettings v-if="settingsOpen" @saved="settingsOpen = false" />
      <Box class="harness-status"><Icon :name="harness.status.value?.state === 'ready' ? 'check' : 'info'" /><Text>{{ harness.loading.value ? '正在连接…' : harness.status.value?.state === 'ready' ? 'CLI 可用' : 'CLI 不可用' }}</Text><IconButton icon="refresh" label="重新检测 Harness" :disabled="harness.loading.value || harness.locked.value" @click="harness.refresh" /></Box>
      <Text class="muted-caption">{{ harness.status.value?.version }} · {{ harness.status.value?.message || '使用云端 CLI 登录与模型配置' }}</Text>
      <Disclosure>
        <DisclosureTrigger size="xs">素材检索</DisclosureTrigger><Box class="assistant-retrieval-settings">
        <Field class="checkbox-field"><TextField type="checkbox" :checked="harness.catalogueMode.value==='auto'" :disabled="harness.locked.value" aria-label="按要求自动推荐组件" @change="harness.catalogueMode.value=($event.target as HTMLInputElement).checked?'auto':'none'" /><Text>按要求自动推荐组件</Text></Field>
      </Box>
      </Disclosure>
      </Box>
    </ModalBody>
    <Footer><Button size="xs" variant="quiet" :disabled="harness.locked.value || harness.loading.value || !harness.selectedSessionId.value" @click="harness.removeSession">移除当前会话</Button><Button variant="primary" @click="settingsOpen=false">完成</Button></Footer>
  </Modal>
</template>
