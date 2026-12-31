<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Box, Button, Select, Text, TextField } from '@fastrd/ui-vue'
import { materialIcons, searchIcons } from '../../data/materials'
import { useEditor } from '../../composables/useEditor'
import {researchMatches} from '../../data/researchIcons'
import {isLocked} from '../../core/geometry'
import ResearchModuleChoices from './ResearchModuleChoices.vue'
import MaterialGlyph from './MaterialGlyph'
const editor = useEditor(), query = ref(''), category = ref('all'), chosen = ref(materialIcons[0]!.id)
const icons = computed(() => searchIcons(query.value, category.value)), selected = computed(() => materialIcons.find(i => i.id === chosen.value)!)
const categories = ['all',...new Set(materialIcons.map(i=>i.category))].map(value=>({value,label:value==='all'?'全部分类':value}))
const modules=computed(()=>researchMatches(query.value).modules.filter(m=>icons.value.some(i=>i.id===m.iconId)))
const canAttach=computed(()=>!!editor.selectedNode.value&&!isLocked(editor.figure.value,editor.selectedId.value)&&!['image','path','port'].includes(editor.selectedNode.value.kind))
watch(icons,list=>{if(list.length&&!list.some(i=>i.id===chosen.value))chosen.value=list[0]!.id})
function attach() { if(!canAttach.value)return;editor.update(doc=>{ const node = doc.nodes.find(n=>n.id===editor.selectedId.value); if(node) node.iconId=chosen.value }) }
</script>
<template>
  <Box class="library-body icon-library">
    <TextField v-model="query" type="search" aria-label="搜索图标" placeholder="搜索图标或组件，如冻结编码器、RAG…" />
    <Select :value="category" :options="categories" aria-label="图标分类" @change="category=$event" />
    <ResearchModuleChoices :items="modules" />
    <Box v-if="icons.length" class="icon-selected"><MaterialGlyph :icon-id="chosen" /><Box><Text>{{ selected.name }}</Text><Text class="muted-caption">{{ selected.id }}</Text></Box></Box>
    <Box v-if="icons.length" class="material-actions"><Button size="xs" variant="primary" @click="editor.addIcon(chosen)">插入画布</Button><Button size="xs" :disabled="!canAttach" @click="attach">用于所选节点</Button><Button size="xs" @click="editor.useMaterialPrompt(`请使用图标 ${selected.id}（${selected.name}），结合当前图件绘制，并保留可编辑的标题与注释。`)">用于助手</Button></Box>
    <Box class="material-icon-grid"><Button v-for="icon in icons" :key="icon.id" variant="quiet" draggable="true" @dragstart="editor.libraryDrag.start($event,{kind:'node',nodeKind:'icon',label:icon.name,extras:{iconId:icon.id}})" :aria-label="`选择图标 ${icon.name}`" :aria-pressed="chosen===icon.id" :title="icon.id" @click="chosen=icon.id"><MaterialGlyph :icon-id="icon.id" /><Text>{{ icon.name }}</Text></Button></Box>
    <Text v-if="!icons.length" class="empty-state">没有匹配图标，可使用中文名称或英文关键词。</Text>
    <Text v-if="icons.length" class="muted-caption">{{ chosen.startsWith('paper:')?'FastFigure 原生论文图标':'Material Design Icons · Pictogrammers · Apache-2.0' }}。图标与助手使用相同 ID。</Text>
  </Box>
</template>
