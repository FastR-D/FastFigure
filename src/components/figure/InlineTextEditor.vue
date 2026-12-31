<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount,onMounted,ref, useTemplateRef, watch } from 'vue'
import { Box, TextArea } from '@fastrd/ui-vue'
import { useEditor } from '../../composables/useEditor'
import { findObject,resolveStyle } from '../../core/geometry'
import { fontStack } from '../../data/materials'
import { nodeStructure, structureLabels } from '../../core/structures'
import { canvasNodeTextStyle,canvasContainerTextStyle,resolvedTextStyle } from '../../core/typography'
import { edgeLabelPosition } from '../../core/routing'
const editor = useEditor(), draft = ref(''), input = useTemplateRef<HTMLTextAreaElement>('input')
const surface=useTemplateRef<HTMLElement>('surface'),scale=ref(1)
const canvas=computed(()=>editor.figure.value.canvas)
const object = computed(() => editor.textEdit.value ? findObject(editor.figure.value, editor.textEdit.value.id) : undefined)
const edge=computed(()=>editor.figure.value.edges.find(e=>e.id===editor.textEdit.value?.id))
const description = computed(() => editor.textEdit.value?.field === 'description')
const structureIndex = computed(()=>editor.textEdit.value?.field.startsWith('structure:') ? Number(editor.textEdit.value.field.slice(10)) : null)
const style = computed(() => {const o=object.value;return o?'kind' in o?canvasNodeTextStyle(o,description.value,resolveStyle(editor.figure.value,o.parentId)):canvasContainerTextStyle(o,resolveStyle(editor.figure.value,o.id)):resolvedTextStyle({size:12,family:editor.figure.value.style.fontFamily})})
const rect=computed(()=>{if(object.value){const o=object.value;if('kind'in o)return o;const heading=editor.figure.value.nodes.find(n=>n.parentId===o.id&&n.titleBlock);return heading??{x:o.x+12,y:o.y+12,width:Math.max(24,o.width-24),height:style.value.size*1.5}}const route=edge.value&&editor.routes.value.get(edge.value.id),point=route&&edge.value?edgeLabelPosition(edge.value,route):{x:0,y:0};return{x:point.x-90/scale.value,y:point.y-18/scale.value,width:180/scale.value,height:36/scale.value}})
let observer:ResizeObserver|undefined
watch(editor.textEdit, async edit => {
  if (!edit) return
  const o=object.value,structure=o&&'kind' in o?nodeStructure(o):undefined
  draft.value = edge.value?.label??(structure&&structureIndex.value!==null ? structureLabels(structure)[structureIndex.value]??'' : o?'kind' in o ? description.value ? o.description ?? '' : o.label : o.title:'')
  await nextTick()
  observer?.disconnect()
  const paper=surface.value?.parentElement
  const measure=()=>{if(paper)scale.value=paper.getBoundingClientRect().width/canvas.value.width}
  measure();if(paper){observer=new ResizeObserver(measure);observer.observe(paper)}
  input.value?.focus();input.value?.select()
},{immediate:true})
function finish(cancel = false) { editor.finishTextEdit(draft.value, cancel) }
function outsidePointer(event:PointerEvent){if(editor.textEdit.value&&surface.value&&!event.composedPath().includes(surface.value))finish(false)}
function focusOut(event:FocusEvent){if(editor.textEdit.value&&!(event.relatedTarget instanceof Node&&surface.value?.contains(event.relatedTarget)))finish(false)}
onMounted(()=>document.addEventListener('pointerdown',outsidePointer,true))
onBeforeUnmount(()=>{document.removeEventListener('pointerdown',outsidePointer,true);observer?.disconnect()})
function keydown(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(true) }
  else if (event.key === 'Enter' && ((event.ctrlKey || event.metaKey)||!event.shiftKey&&!description.value&&!(object.value&&'kind' in object.value&&object.value.kind==='text'))) { event.preventDefault(); event.stopPropagation(); finish(false) }
  else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); event.stopPropagation(); finish(false); editor.save() }
}
</script>
<template>
  <Box v-if="editor.textEdit.value && (object||edge)" ref="surface" class="canvas-text-editor" :class="{'edge-text-editor':!!edge}" :style="{left:`${rect.x/canvas.width*100}%`,top:`${rect.y/canvas.height*100}%`,width:`${rect.width/canvas.width*100}%`,minHeight:`${Math.max(28,rect.height*scale)}px`,transform:object?.rotation?`rotate(${object.rotation}deg)`:undefined}" @pointerdown.stop @keydown="keydown" @focusout="focusOut">
    <TextArea ref="input" v-model="draft" aria-label="画布文字编辑" :maxlength="edge?120:structureIndex!==null?40:description||object&&'kind' in object&&object.kind==='text'?240:100" :rows="Math.max(1,draft.split('\n').length)" :style="{fontFamily:fontStack(style.family),fontSize:`${style.size*scale}px`,fontWeight:style.weight??(style.bold?700:400),fontStyle:style.italic?'italic':'normal',color:style.color,textAlign:style.align,letterSpacing:style.letterSpacing?`${style.letterSpacing*scale}px`:undefined}" />
  </Box>
</template>
