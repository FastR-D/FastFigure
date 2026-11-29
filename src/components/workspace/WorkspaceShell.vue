<script setup lang="ts">
import { defineAsyncComponent, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { Box, Main, Text, Button } from '@fastrd/ui-vue'
import { Icon } from '../ui'
import { createEditor, editorKey } from '../../composables/useEditor'
import {provideCollaboration} from '../../composables/useCollaboration'
import {downloadFile} from '../../core/export'
import {activeProject,activeAccess,activeUser} from '../../product/context'
import { reportActivity } from '../../product/telemetry'
import ShareDialog from './ShareDialog.vue'
import InviteDialog from './InviteDialog.vue'
import WorkspaceHeader from './WorkspaceHeader.vue'
import ActivityRail from './ActivityRail.vue'
import CanvasToolbar from './CanvasToolbar.vue'
import WorkspaceSidebar from './WorkspaceSidebar.vue'
import InspectorPanel from '../inspector/InspectorPanel.vue'
import FigureCanvas from '../figure/FigureCanvas.vue'
import ExportDialog from './ExportDialog.vue'
import ProjectDialog from './ProjectDialog.vue'
import ComponentDialog from '../library/ComponentDialog.vue'
import LayoutDialog from './LayoutDialog.vue'
import CommandPalette from './CommandPalette.vue'
import StructureExpandDialog from './StructureExpandDialog.vue'
import ScaleDialog from './ScaleDialog.vue'
import WorkspaceNotifications from './WorkspaceNotifications.vue'
import { createNotifications, isNetworkError, notificationsKey } from '../../composables/useNotifications'
const MaterialEditDialog=defineAsyncComponent(()=>import('./MaterialEditDialog.vue'))
const CalloutDialog=defineAsyncComponent(()=>import('./CalloutDialog.vue'))
const ComponentCaptureDialog=defineAsyncComponent(()=>import('../library/ComponentCaptureDialog.vue'))
const RecipeParametersDialog=defineAsyncComponent(()=>import('./RecipeParametersDialog.vue'))
const VectorImportDialog=defineAsyncComponent(()=>import('../library/VectorImportDialog.vue'))
const DataChartDialog=defineAsyncComponent(()=>import('../charts/DataChartDialog.vue'))
const ChartDataImportDialog=defineAsyncComponent(()=>import('../charts/ChartDataImportDialog.vue'))
const StyleAssetDialog=defineAsyncComponent(()=>import('../library/StyleAssetDialog.vue'))
const PanelLayoutDialog=defineAsyncComponent(()=>import('./PanelLayoutDialog.vue'))
const PublicationDialog=defineAsyncComponent(()=>import('./PublicationDialog.vue'))
const DetailInsetDialog=defineAsyncComponent(()=>import('./DetailInsetDialog.vue'))
const editor = createEditor()
provide(editorKey, editor)
const collaboration=provideCollaboration(editor)
const notifications = createNotifications()
provide(notificationsKey, notifications)
const exportOpen = ref(false), projectOpen = ref(false)
let activityTimer: ReturnType<typeof setInterval> | undefined
function reportHeartbeat() {
  if (activeUser.value && document.visibilityState === 'visible') {
    void reportActivity(editor.activePanel.value || 'canvas', 'active_seconds', 60, activeProject.value?.id || '')
  }
}
let toastTimer: ReturnType<typeof setTimeout> | undefined
watch(editor.notice, message => {
  clearTimeout(toastTimer)
  if (message && isNetworkError(message)) { notifications.networkError(message); editor.notice.value = ''; return }
  if (message) toastTimer = setTimeout(() => { editor.notice.value = '' }, 4000)
})
function keyboard(e: KeyboardEvent) {
  if ((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!(e.target as HTMLElement).closest('dialog[open]')){e.preventDefault();editor.commandOpen.value=!editor.commandOpen.value;return}
  if (editor.commandOpen.value)return
  if (e.defaultPrevented || exportOpen.value || projectOpen.value || editor.publicationOpen.value || editor.detailInsetOpen.value || editor.assetDialog.value || editor.recipeDialogId.value || editor.componentCapture.value || editor.styleDialog.value || editor.chartDialog.value||editor.chartDataImportOpen.value||editor.vectorImportOpen.value||editor.layoutDialogOpen.value||editor.panelLayoutOpen.value||editor.structureExpandId.value||editor.scaleDialogId.value) return
  const target = e.target as HTMLElement
  if(target.closest('dialog[open]'))return
  const mod = e.ctrlKey || e.metaKey
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); editor.save() }
  else if (target.closest('[data-assistant-panel]')) return
  else if (target.closest('input,textarea,select,[contenteditable="true"],[role="listbox"]')) return
  else if(mod&&e.code==='Backslash'){e.preventDefault();const open=!(editor.leftPanelOpen.value||editor.rightPanelOpen.value);editor.leftPanelOpen.value=open;editor.rightPanelOpen.value=open}
  else if(!mod&&e.key==='Enter'&&editor.selectedIds.value.length===1){e.preventDefault();editor.beginTextEdit(editor.selectedId.value)}
  else if(!mod&&!e.altKey&&['v','h','c','p'].includes(e.key.toLowerCase())){e.preventDefault();editor.selectTool(({v:'select',h:'hand',c:'connect',p:'arrow'} as const)[e.key.toLowerCase() as 'v'|'h'|'c'|'p'])}
  else if (mod && e.key.toLowerCase()==='c'){e.preventDefault();if(e.altKey)editor.copyStyle();else editor.copySelection()}
  else if (mod && e.key.toLowerCase()==='v'){e.preventDefault();if(e.altKey)editor.pasteStyle();else editor.pasteSelection()}
  else if (mod && e.key.toLowerCase()==='d'){e.preventDefault();editor.duplicateSelection()}
  else if(e.key===']'||e.key==='['){e.preventDefault();editor.reorderSelection(e.key===']'?(mod?'front':'forward'):(mod?'back':'backward'))}
  else if(e.shiftKey&&e.code==='Digit1'){e.preventDefault();editor.fitCanvas()}
  else if(e.shiftKey&&e.code==='Digit2'){e.preventDefault();editor.fitSelection()}
  else if(e.code==='Space'&&!target.closest('button,a,summary,[role="button"]')){e.preventDefault();editor.spacePan.value=true}
  else if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) editor.redo(); else editor.undo() }
  else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); editor.redo() }
  else if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); editor.selectAll() }
  else if (mod && e.key.toLowerCase() === 'g') { e.preventDefault(); if (e.shiftKey) editor.ungroupSelection(); else editor.groupSelection() }
  else if (e.key === 'Escape') { editor.selectTool('select') }
  else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); editor.removeSelected() }
  else if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) {
    e.preventDefault(); const step = e.shiftKey ? 10 : 1
    editor.nudgeSelection(e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0)
  }
}
function holdSpace(e:KeyboardEvent){if(e.code==='Space'&&!e.repeat&&!(e.target as HTMLElement).closest('input,textarea,select,button,a,summary,[role="button"],[contenteditable="true"],dialog[open]')){e.preventDefault();editor.spacePan.value=true}}
function releaseSpace(e:KeyboardEvent){if(e.code==='Space')editor.spacePan.value=false}
function clearSpace(){editor.spacePan.value=false}
function beforeUnload(e: BeforeUnloadEvent) { if (!editor.saved.value) e.preventDefault() }
onMounted(() => { activityTimer = setInterval(reportHeartbeat, 60_000); window.addEventListener('keydown', keyboard);window.addEventListener('keyup',releaseSpace);window.addEventListener('keydown',holdSpace,true);window.addEventListener('blur',clearSpace); window.addEventListener('beforeunload', beforeUnload) })
onBeforeUnmount(() => { clearInterval(activityTimer); window.removeEventListener('keydown', keyboard);window.removeEventListener('keyup',releaseSpace);window.removeEventListener('keydown',holdSpace,true);window.removeEventListener('blur',clearSpace); window.removeEventListener('beforeunload', beforeUnload); clearTimeout(toastTimer) })
</script>

<template>
  <Box class="workspace-shell">
    <WorkspaceNotifications />
    <Box v-if="editor.library.error.value||editor.styleLibrary.error.value" class="cloud-conflict" role="alert"><Text>{{ editor.library.error.value||editor.styleLibrary.error.value }}</Text><Button @click="downloadFile('library-drafts.json',JSON.stringify({components:editor.library.assets.value,styles:editor.styleLibrary.assets.value}),'application/json')">导出素材草稿</Button><Button @click="editor.library.reloadCloud();editor.styleLibrary.reloadCloud()">重新加载云端素材</Button></Box>
    <RecipeParametersDialog v-if="editor.recipeDialogId.value" :key="editor.recipeDialogId.value" />
    <Box v-if="editor.syncState.value==='conflict'" class="cloud-conflict sync-recovery" role="alert"><Text>{{ editor.storageError.value||'云端版本已变化，你的草稿已保留。' }}</Text><Button @click="editor.resolveConflict('reload')">放弃草稿并加载云端</Button><Button @click="editor.resolveConflict('checkpoint')">草稿另存快照并加载云端</Button><Button @click="editor.resolveConflict('force')">保护双方版本并强制同步</Button></Box>
    <Box v-else-if="editor.syncState.value==='error'" class="cloud-conflict" role="alert"><Text>{{ editor.storageError.value }}</Text><Button @click="editor.save">重试云端保存</Button></Box>
    <WorkspaceHeader @export="exportOpen = true" @project="projectOpen = true" />
    <Box class="workspace-body" :class="{'left-collapsed':!editor.leftPanelOpen.value,'right-collapsed':!editor.rightPanelOpen.value||!editor.writable.value}">
      <ActivityRail />
      <WorkspaceSidebar v-show="editor.leftPanelOpen.value" />
      <Main class="workbench">
        <Box class="canvas-workspace"><FigureCanvas /><CanvasToolbar /></Box>
      </Main>
      <InspectorPanel v-if="editor.writable.value" v-show="editor.rightPanelOpen.value" />
    </Box>
    <Box v-if="editor.notice.value && !exportOpen && !projectOpen && !editor.publicationOpen.value && !editor.assetDialog.value&&!editor.componentCapture.value && !editor.layoutDialogOpen.value&&!editor.structureExpandId.value&&!editor.vectorImportOpen.value&&!editor.chartDataImportOpen.value&&!editor.chartDialog.value" class="workspace-toast" role="status" aria-live="polite"><Icon name="info" /><Text>{{ editor.notice.value }}</Text></Box>
    <ShareDialog :open="collaboration.shareOpen.value" :project-id="activeProject?.id||''" @close="collaboration.shareOpen.value=false" @changed="collaboration.refresh" />
    <InviteDialog :open="collaboration.inviteOpen.value" :resource-id="activeProject?.id||''" :can-manage="activeAccess?.canManage" @close="collaboration.inviteOpen.value=false" @changed="collaboration.refresh" />
    <CommandPalette @export="exportOpen=true" @project="projectOpen=true" />
    <ExportDialog :open="exportOpen" @close="exportOpen = false" />
    <ProjectDialog :open="projectOpen" @close="projectOpen = false" />
    <ComponentDialog />
    <ComponentCaptureDialog v-if="editor.componentCapture.value" :key="editor.componentCapture.value.id" />
    <MaterialEditDialog v-if="editor.materialEdit.value" />
    <CalloutDialog v-if="editor.calloutOpen.value" />
    <DetailInsetDialog v-if="editor.detailInsetOpen.value" />
    <LayoutDialog />
    <PanelLayoutDialog v-if="editor.panelLayoutOpen.value" />
    <PublicationDialog v-if="editor.publicationOpen.value" />
    <StructureExpandDialog />
    <ScaleDialog v-if="editor.scaleDialogId.value" />
    <VectorImportDialog v-if="editor.vectorImportOpen.value" />
    <DataChartDialog v-if="editor.chartDialog.value" />
    <ChartDataImportDialog v-if="editor.chartDataImportOpen.value" />
    <StyleAssetDialog v-if="editor.styleDialog.value" />
  </Box>
</template>

<style>.cloud-conflict{padding:12px;display:flex;gap:12px;align-items:center;flex-wrap:wrap;background:var(--fastui-surface);color:var(--fastui-text);border-bottom:2px solid var(--fastui-border)}</style>
