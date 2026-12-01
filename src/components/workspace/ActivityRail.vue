<script setup lang="ts">
import { Nav, Button, Text, Box } from '@fastrd/ui-vue'
import { Icon } from '../ui'
import { useEditor } from '../../composables/useEditor'
import {useCollaboration} from '../../composables/useCollaboration'
const collaboration=useCollaboration()
const editor = useEditor()
const items = [{ id: 'components', icon: 'grid', label: '组件' }, { id: 'icons', icon: 'creation', label: '图标' }, { id: 'palettes', icon: 'palette', label: '配色' }, { id: 'gallery', icon: 'book', label: '图库' }, { id: 'references', icon: 'image', label: '参考图' }, { id: 'layers', icon: 'layers', label: '图层' }, { id: 'styles', icon: 'theme', label: '样式' }, { id: 'assistant', icon: 'chat', label: '助手' },{id:'collaboration',icon:'users',label:'协作'}] as const
function select(id: typeof items[number]['id']) {
  editor.leftPanelOpen.value=editor.activePanel.value!==id||!editor.leftPanelOpen.value
  if (id === 'assistant') { editor.openAssistant(); return }
  editor.activePanel.value = id
}
</script>

<template>
  <Nav class="activity-rail" aria-label="工作区导航">
    <Button v-for="item in items" :key="item.id" :disabled="!editor.writable.value&&!['layers','collaboration'].includes(item.id)" variant="navigation" :aria-selected="editor.activePanel.value === item.id" aria-controls="workspace-sidebar" :title="item.id === 'assistant' ? 'Harness 绘图助手' : item.label" @click="select(item.id)">
      <Icon :name="item.icon" /><Text>{{ item.label }}<Text v-if="item.id==='collaboration'"> {{ collaboration.unread.value||collaboration.peers.value.length||'' }}</Text></Text>
    </Button>
    <Box class="rail-spacer" />
    <Button variant="navigation" title="保存到云端 · Ctrl / ⌘ S" :disabled="!editor.writable.value" @click="editor.save"><Icon name="save" /><Text>保存</Text></Button>
  </Nav>
</template>
