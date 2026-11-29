<script setup lang="ts">
import {computed} from 'vue'
import { Box, Button, Select, Text,Svg,SvgPath } from '@fastrd/ui-vue'
import { Icon } from '../ui'
import { useEditor } from '../../composables/useEditor'
import type { AlignMode } from '../../core/geometry'
const editor = useEditor()
const edgeCount=computed(()=>editor.selectedIds.value.filter(id=>editor.figure.value.edges.some(e=>e.id===id)).length)
const alignmentIcons=['M4 3v18M7 6h13v4H7zM7 14h8v4H7z','M12 2v20M4 6h16v4H4zM8 14h8v4H8z','M20 3v18M4 6h13v4H4zM9 14h8v4H9z','M3 4h18M6 7h4v13H6zM14 7h4v8h-4z','M2 12h20M6 4h4v16H6zM14 8h4v8h-4z','M3 20h18M6 4h4v13H6zM14 9h4v8h-4z','M3 3v18M21 3v18M6 7h3v10H6zM15 7h3v10h-3z','M3 3h18M3 21h18M7 6h10v3H7zM7 15h10v3H7z']
const alignments = [
  { value: 'left', label: '左对齐' }, { value: 'center', label: '水平居中' }, { value: 'right', label: '右对齐' },
  { value: 'top', label: '顶部对齐' }, { value: 'middle', label: '垂直居中' }, { value: 'bottom', label: '底部对齐' },
  { value: 'distribute-x', label: '水平等距分布' }, { value: 'distribute-y', label: '垂直等距分布' },
]
</script>

<template>
  <Box class="selection-tools" role="group" aria-label="选区操作">
    <Text class="selection-count">{{ editor.selectedObjects.value.length }} 个图元{{ edgeCount?` · ${edgeCount} 条连接`:'' }}</Text>

    <Box class="selection-tool-row">
      <Box class="alignment-bar" role="toolbar" aria-label="对齐与分布">
        <Button v-for="(item,index) in alignments" :key="item.value" size="xs" variant="quiet" :title="item.label" :aria-label="item.label" :disabled="editor.selectedObjects.value.length < (item.value.startsWith('distribute')?3:2)" @click="editor.alignSelection(item.value as AlignMode)"><Svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><SvgPath :d="alignmentIcons[index]" fill="none" stroke="currentColor" stroke-width="1.7" /></Svg></Button>
        <Button size="xs" variant="quiet" title="等宽" aria-label="等宽" :disabled="editor.selectedObjects.value.length<2" @click="editor.matchSize('width')">↔</Button><Button size="xs" variant="quiet" title="等高" aria-label="等高" :disabled="editor.selectedObjects.value.length<2" @click="editor.matchSize('height')">↕</Button>
      </Box>
      <Select :value="undefined" :options="[{value:'row',label:'水平排列'}, {value:'column',label:'垂直排列'}]" placeholder="排列" aria-label="排列选区" :disabled="editor.selectedObjects.value.length < 2" size="sm" @change="editor.arrangeSelection($event as 'row' | 'column')" />
    </Box>
    <Box class="selection-tool-row">
      <Button size="sm" :disabled="!editor.canGroup.value" @click="editor.groupSelection"><Icon name="group" />组合为容器</Button>
      <Button size="sm" :disabled="!editor.selectedContainer.value?.parentId || editor.selectedIds.value.length > 1" @click="editor.ungroupSelection"><Icon name="ungroup" />解组</Button>
    </Box>
    <Button size="sm" @click="editor.layoutDialogOpen.value = true"><Icon name="layers" />自动排列当前容器</Button>
    <Button size="sm" @click="editor.panelLayoutOpen.value = true"><Icon name="grid" />多子图编排</Button>
    <Button size="sm" :disabled="!editor.selectedContainer.value || editor.selectedIds.value.length !== 1" @click="editor.scaleDialogId.value = editor.selectedContainer.value?.id ?? null"><Icon name="fit" />整体等比缩放</Button>
  </Box>
</template>

<style scoped>.alignment-bar{display:flex;flex-wrap:wrap;gap:2px}.alignment-bar :deep(button){min-width:26px;padding:4px}</style>
