<script setup lang="ts">
import { computed } from 'vue'
import { Box,Select } from '@fastrd/ui-vue'
import IconButton from '../ui/IconButton.vue'
import { useEditor } from '../../composables/useEditor'
const editor=useEditor()
const options=computed(()=>[...new Set([25,50,75,100,125,150,200,300,editor.zoom.value])].sort((a,b)=>a-b).map(v=>({value:String(v),label:`${v}%`})))
</script>
<template>
  <Box class="viewport-pill studio-glass" role="toolbar" aria-label="视图与网格">
    <IconButton icon="minus" label="缩小画布" @click="editor.setZoom(editor.zoom.value-10)" /><Select size="xs" aria-label="画布缩放" :value="String(editor.zoom.value)" :options="options" @change="editor.setZoom(Number($event))" /><IconButton icon="plus" label="放大画布" @click="editor.setZoom(editor.zoom.value+10)" />
    <Box class="toolbar-divider" /><IconButton icon="fit" label="适应画布 (Shift+1)" @click="editor.fitCanvas" /><IconButton icon="selection" label="适应选区 (Shift+2)" :disabled="!editor.selectedIds.value.length" @click="editor.fitSelection" />
    <IconButton icon="grid" label="显示网格" :active="editor.showGrid.value" @click="editor.showGrid.value=!editor.showGrid.value" /><IconButton icon="magnet" label="网格吸附" :active="editor.snapToGrid.value" @click="editor.snapToGrid.value=!editor.snapToGrid.value" />
  </Box>
</template>
