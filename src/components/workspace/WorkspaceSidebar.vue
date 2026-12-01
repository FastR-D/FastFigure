<script setup lang="ts">
import { defineAsyncComponent, onBeforeUnmount, ref, watch } from 'vue'
import { Box, Text } from '@fastrd/ui-vue'
import { useEditor } from '../../composables/useEditor'
import LibraryPanel from '../library/LibraryPanel.vue'
import CollaborationPanel from './CollaborationPanel.vue'
const HarnessPanel = defineAsyncComponent(() => import('../harness/HarnessPanel.vue'))

import {useCloudPreference} from '../../composables/useCloudPreference'
const editor = useEditor()
const assistantOpened = ref(false)
watch(editor.activePanel, panel => { if (panel === 'assistant') assistantOpened.value = true }, { immediate: true })
const minWidth=268,maxWidth=560,defaultWidth=268
const clamp=(value:number)=>Math.max(minWidth,Math.min(maxWidth,Math.round(value)))
const preference=useCloudPreference('sidebar-width',defaultWidth,clamp)
const width=preference.value
let drag:{pointerId:number;startX:number;startWidth:number;target:HTMLElement}|undefined
function persist(){void preference.persist()}
function startResize(event:PointerEvent){
  if(event.button!==0||!event.isPrimary||drag)return
  event.preventDefault()
  const target=event.currentTarget as HTMLElement
  target.focus({preventScroll:true})
  drag={pointerId:event.pointerId,startX:event.clientX,startWidth:width.value,target}
  target.setPointerCapture(event.pointerId)
  document.body.classList.add('resizing-workspace')
}
function moveResize(event:PointerEvent){if(drag&&event.pointerId===drag.pointerId)width.value=clamp(drag.startWidth+event.clientX-drag.startX)}
function finishResize(cancel=false){
  if(!drag)return
  const active=drag;drag=undefined
  if(cancel)width.value=active.startWidth
  document.body.classList.remove('resizing-workspace')
  if(active.target.hasPointerCapture(active.pointerId))active.target.releasePointerCapture(active.pointerId)
  persist()
}
function resizeKey(event:KeyboardEvent){
  if(event.key==='Escape'&&drag){event.preventDefault();event.stopPropagation();finishResize(true);return}
  if(drag||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return
  event.preventDefault();event.stopPropagation()
  width.value=event.key==='Home'?minWidth:event.key==='End'?maxWidth:clamp(width.value+(event.key==='ArrowRight'?1:-1)*(event.shiftKey?32:16))
  persist()
}
function resetWidth(){width.value=defaultWidth;persist()}
onBeforeUnmount(()=>finishResize())
</script>

<template>
  <Box id="workspace-sidebar" class="workspace-sidebar" :style="{width:`${width}px`}" :data-active-panel="editor.activePanel.value">
    <Text v-if="preference.error.value" role="status">布局偏好同步失败：{{ preference.error.value }}</Text><LibraryPanel v-if="editor.writable.value||editor.activePanel.value==='layers'" v-show="editor.activePanel.value !== 'assistant'&&editor.activePanel.value !== 'collaboration'" />
    <HarnessPanel v-if="editor.writable.value && assistantOpened" /><CollaborationPanel v-if="editor.activePanel.value==='collaboration'" />
    <Box class="sidebar-resize-handle" role="separator" tabindex="0" aria-label="调整左侧栏宽度" aria-orientation="vertical" aria-controls="workspace-sidebar" :aria-valuemin="minWidth" :aria-valuemax="maxWidth" :aria-valuenow="width" :aria-valuetext="`${width} 像素`" title="拖动调整宽度 · 双击恢复默认 · 方向键微调" @pointerdown="startResize" @pointermove="moveResize" @pointerup="finishResize()" @pointercancel="finishResize(true)" @lostpointercapture="finishResize()" @keydown="resizeKey" @dblclick="resetWidth" />
  </Box>
</template>
