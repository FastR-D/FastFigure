<script setup lang="ts">
import {computed,nextTick,ref,watch} from 'vue'
import {Box,Button,Text,TextField,Modal,ModalBody} from '@fastrd/ui-vue'
import {Icon} from '../ui'
import {useEditor} from '../../composables/useEditor'
import {studioShapes,addStudioShape,studioTools} from './studioActions'
const editor=useEditor(),query=ref(''),selected=ref(0),input=ref<HTMLInputElement|null>(null)
const emit=defineEmits<{export:[];project:[]}>()
interface Command {id:string;label:string;keywords?:string;icon:string;run:()=>unknown;disabled?:boolean}
const commands=computed<Command[]>(()=>[
  ...(editor.writable.value?[
    ...studioShapes.map(shape=>({id:shape.kind,label:`添加${shape.label}`,keywords:shape.keywords,icon:'plus',run:()=>addStudioShape(editor,shape)})),
    ...studioTools(editor).map(tool=>({...tool,id:tool.label})),
    {id:'checkpoint',label:'创建云端快照',keywords:'checkpoint cloud',icon:'save',run:()=>editor.checkpointDraft()},
  ]:[]),
  {id:'grid',label:'切换网格',keywords:'grid',icon:'grid',run:()=>{editor.showGrid.value=!editor.showGrid.value}},
  {id:'snap',label:'切换网格吸附',keywords:'snap grid',icon:'magnet',run:()=>{editor.snapToGrid.value=!editor.snapToGrid.value}},
  {id:'fit',label:'适应画布',keywords:'fit canvas',icon:'fit',run:editor.fitCanvas},
  {id:'selection',label:'适应选区',keywords:'fit selection',icon:'selection',run:editor.fitSelection},
  {id:'export',label:'导出图件',keywords:'export',icon:'export',run:()=>emit('export')},
  {id:'project',label:'工程管理',keywords:'project settings',icon:'files',run:()=>emit('project')},
  {id:'left',label:'切换左侧面板',keywords:'toggle left panel',icon:'panel',run:()=>{editor.leftPanelOpen.value=!editor.leftPanelOpen.value}},
  {id:'right',label:'切换右侧面板',keywords:'toggle right panel',icon:'sliders',run:()=>{editor.rightPanelOpen.value=!editor.rightPanelOpen.value}},
  ...[...editor.figure.value.containers,...editor.figure.value.nodes,...editor.figure.value.edges].map(o=>({id:`jump-${o.id}`,label:`定位 · ${'title' in o?o.title:o.label||o.id}`,keywords:`layer object ${o.id}`,icon:'layers',run:()=>{editor.select(o.id);editor.fitSelection()}})),
])
function score(command:Command){const text=(command.label+' '+(command.keywords??'')).toLowerCase(),q=query.value.trim().toLowerCase();if(!q)return 0;if(text.includes(q))return 100-q.length/text.length;let at=0;for(const char of text)if(char===q[at])at++;return at===q.length?1:-1}
const matches=computed(()=>commands.value.map(c=>({c,score:score(c)})).filter(r=>r.score>=0).sort((a,b)=>b.score-a.score).map(r=>r.c))
watch(query,()=>selected.value=0)
watch(editor.commandOpen,async open=>{if(open){query.value='';selected.value=0;await nextTick();input.value?.focus()}})
async function execute(command?:Command){if(!command||command.disabled)return;editor.commandOpen.value=false;try{await command.run()}catch(error){editor.notice.value=(error as Error).message}}
function key(event:KeyboardEvent){if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();selected.value=(selected.value+(event.key==='ArrowDown'?1:-1)+matches.value.length)%Math.max(1,matches.value.length);document.getElementById(`command-${selected.value}`)?.scrollIntoView({block:'nearest'})}else if(event.key==='Enter'){event.preventDefault();void execute(matches.value[selected.value])}}
</script>
<template>
  <Modal :open="editor.commandOpen.value" label="快捷命令" class="command-palette studio-glass" @close="editor.commandOpen.value=false">
    <ModalBody>
<Box class="command-search"><Icon name="search" /><TextField ref="input" v-model="query" aria-label="搜索命令或图层" placeholder="搜索操作、图形或图层…" role="combobox" aria-controls="command-results" :aria-activedescendant="matches.length?`command-${selected}`:undefined" aria-expanded="true" autocomplete="off" @keydown="key" /><Text class="key-cap">esc</Text></Box>
      <Box id="command-results" class="command-results" role="listbox" aria-label="搜索结果"><Button v-for="(command,index) in matches" :id="`command-${index}`" :key="command.id" variant="quiet" role="option" :aria-label="command.label" :aria-selected="selected===index" :disabled="command.disabled" @pointermove="selected=index" @click="execute(command)"><Icon :name="command.icon" /><Text>{{ command.label }}</Text><Text v-if="selected===index" class="command-return">↵</Text></Button><Text v-if="!matches.length" class="command-empty">没有匹配的命令或图层</Text></Box><Box class="command-footer"><Text>↑ ↓ 选择</Text><Text>↵ 执行</Text><Text>FastFigure Studio</Text></Box>
    </ModalBody>
  </Modal>
</template>
