<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,onMounted,ref,watch} from 'vue'
import {Box,Button,Select} from '@fastrd/ui-vue'
import IconButton from '../ui/IconButton.vue'
import ScrubInput from '../ui/ScrubInput.vue'
import ColorSwatchInput from '../ui/ColorSwatchInput.vue'
import {validEditSelection} from '../../core/assistantScope'
import {useEditor} from '../../composables/useEditor'
import {bounds,findObject,isLocked,resolveStyle,rotatedBounds,type AlignMode} from '../../core/geometry'
import {canvasNodeTextStyle,canvasContainerTextStyle,resolvedTextStyle} from '../../core/typography'
import {figurePaint} from '../../core/paint'
import {routePoint} from '../../core/routing'
const props=defineProps<{hidden:boolean;pan:{x:number;y:number}}>()
const editor=useEditor(),bar=ref<HTMLElement|null>(null),position=ref({left:'0px',top:'0px'}),ready=ref(false)
const multiple=computed(()=>editor.selectedIds.value.length>1),edge=editor.selectedEdge
const object=computed(()=>findObject(editor.figure.value,editor.selectedId.value))
const locked=computed(()=>!!object.value&&isLocked(editor.figure.value,object.value.id))
const visible=computed(()=>editor.writable.value&&!props.hidden&&editor.selectedIds.value.length>0&&editor.selectedId.value!=='stage')
const style=computed(()=>{const o=object.value;return o?'kind' in o?canvasNodeTextStyle(o,false,resolveStyle(editor.figure.value,o.parentId)):canvasContainerTextStyle(o,editor.activeStyle.value):resolvedTextStyle()})
const paint=computed(()=>figurePaint(editor.activeStyle.value,object.value?.visual?.colorIndex))
const alignments:{mode:AlignMode;label:string}[]=[{mode:'left',label:'左对齐'},{mode:'center',label:'水平居中'},{mode:'right',label:'右对齐'},{mode:'top',label:'顶对齐'},{mode:'middle',label:'垂直居中'},{mode:'bottom',label:'底对齐'},{mode:'distribute-x',label:'水平等距'},{mode:'distribute-y',label:'垂直等距'}]
const canText=computed(()=>object.value&&(!('kind' in object.value)||!['path','port','image'].includes(object.value.kind)))
const box=computed(()=>{if(edge.value&&!multiple.value){const route=editor.routes.value.get(edge.value.id),p=route?routePoint(route,edge.value.labelPosition??.5):{x:0,y:0};return{...p,width:0,height:0}}return bounds(editor.selectedObjects.value.map(rotatedBounds))})
async function measure(){await nextTick();const el=bar.value,paper=el?.parentElement,viewport=paper?.closest('.canvas-viewport');if(!el||!paper||!viewport)return;const p=paper.getBoundingClientRect(),v=viewport.getBoundingClientRect(),scale=p.width/editor.figure.value.canvas.width,w=el.offsetWidth,h=el.offsetHeight,b=box.value;const x=Math.max(v.left+8,Math.min(v.right-w-8,p.left+(b.x+b.width/2)*scale-w/2));const above=p.top+b.y*scale-h-42,below=p.top+(b.y+b.height)*scale+18;const y=Math.max(v.top+8,Math.min(v.bottom-h-100,above<v.top+8?below:above));position.value={left:`${x-p.left}px`,top:`${y-p.top}px`};ready.value=true}
let observer:ResizeObserver|undefined,viewport:Element|null|undefined
onMounted(()=>{observer=new ResizeObserver(()=>void measure());if(bar.value){observer.observe(bar.value);if(bar.value.parentElement)observer.observe(bar.value.parentElement);viewport=bar.value.closest('.canvas-viewport');if(viewport){observer.observe(viewport);viewport.addEventListener('scroll',measure)}}void measure()})
onBeforeUnmount(()=>{observer?.disconnect();viewport?.removeEventListener('scroll',measure)})
watch(()=>[box.value,visible.value,props.pan,editor.zoom.value],measure,{deep:true,flush:'post'})
</script>
<template>
  <Box ref="bar" v-show="visible" class="selection-action-bar studio-glass" role="toolbar" aria-label="选区快捷操作" :style="{...position,visibility:ready?'visible':'hidden'}" @pointerdown.stop>
    <template v-if="multiple"><Select size="xs" aria-label="快速对齐" value="" :options="[{value:'',label:'对齐 / 分布'},...alignments.map(a=>({value:a.mode,label:a.label}))]" @change="editor.alignSelection($event as AlignMode)" /><IconButton icon="group" label="组合为容器 · Ctrl / ⌘ G" :disabled="!editor.canGroup.value" @click="editor.groupSelection" /><Button size="xs" @click="editor.materialEdit.value='match-size'">统一尺寸</Button></template>
    <template v-else-if="edge"><Box class="segmented" role="group" aria-label="快捷连线方式"><Button v-for="(label,mode) in {orthogonal:'正交',curved:'曲线',straight:'直线'}" :key="mode" size="xs" :aria-pressed="(edge.routing??'orthogonal')===mode" @click="editor.setEdgeRouting(edge.id,mode)">{{ label }}</Button></Box><IconButton icon="edit" label="编辑连线标签" @click="editor.editEdgeLabel(edge.id)" /><IconButton icon="sliders" label="连线样式" @click="editor.materialEdit.value='line-style'" /></template>
    <template v-else-if="object">
      <ColorSwatchInput compact allow-none label="快捷填充" :model-value="object.visual?.fill??paint.fill" :disabled="locked" @update:model-value="editor.paintSelection('fill',$event)" /><ColorSwatchInput compact allow-none label="快捷描边" :model-value="object.visual?.stroke??paint.ink" :disabled="locked" @update:model-value="editor.paintSelection('stroke',$event)" />
      <template v-if="canText"><ScrubInput prefix="T" label="快捷字号" :model-value="style.size" :min="1" :max="256" :disabled="locked" @update:model-value="editor.formatText({size:$event})" @start="editor.beginDrag" @end="editor.endDrag()" @cancel="editor.cancelDrag" /><Button size="xs" class="format-bold" aria-label="快捷加粗" :aria-pressed="style.bold" :disabled="locked" @click="editor.formatText({bold:!style.bold})">B</Button><Button size="xs" class="format-italic" aria-label="快捷斜体" :aria-pressed="style.italic" :disabled="locked" @click="editor.formatText({italic:!style.italic})">I</Button><Select size="xs" aria-label="快捷文字对齐" :disabled="locked" :value="style.align" :options="[{value:'left',label:'左'},{value:'center',label:'中'},{value:'right',label:'右'}]" @change="editor.formatText({align:$event as typeof style.align})" /><IconButton icon="edit" label="编辑文字" :disabled="locked" @click="editor.beginTextEdit(object.id)" /></template>
      <IconButton :icon="locked?'unlock':'lock'" :label="locked?'解锁选区':'锁定选区'" @click="editor.toggleLocked()" />
    </template>
    <Button size="xs" :disabled="!validEditSelection(editor.figure.value,editor.selectedIds.value)" title="固定本轮修改范围，未选对象保持不变" @click="editor.requestSelectionEdit">仅改选区</Button>
    <Box class="toolbar-divider" /><IconButton v-if="!edge||multiple" icon="duplicate" label="复刻选区" @click="editor.duplicateSelection()" /><IconButton icon="trash" label="删除选区" :disabled="locked" @click="editor.removeSelected" />
  </Box>
</template>
