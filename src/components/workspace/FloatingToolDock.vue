<script setup lang="ts">
import {computed,ref} from 'vue'
import {Box,Button,Text} from '@fastrd/ui-vue'
import IconButton from '../ui/IconButton.vue'
import {Icon} from '../ui'
import {useEditor} from '../../composables/useEditor'
import {addStudioShape,studioShapes,studioTools} from './studioActions'
const editor=useEditor(),open=ref<'shapes'|'tools'|null>(null)
const tools=computed(()=>studioTools(editor))
</script>
<template>
  <Box class="floating-tool-dock studio-glass" role="toolbar" aria-label="画布工具" @keydown.esc.stop="open=null" @focusout="!($event.currentTarget as HTMLElement).contains($event.relatedTarget as Node)&&(open=null)">
    <IconButton icon="cursor" label="选择工具 (V)" :active="!editor.handTool.value&&!editor.connectMode.value&&!editor.arrowDrawMode.value" @click="editor.selectTool('select')" />
    <IconButton icon="hand" label="抓手平移 (H)" :active="editor.handTool.value" @click="editor.selectTool('hand')" />
    <Box class="dock-popover-anchor"><IconButton icon="plus" label="添加形状" :aria-expanded="open==='shapes'" @click="open=open==='shapes'?null:'shapes'" /><Box v-if="open==='shapes'" class="dock-popover shape-picker studio-glass" role="group" aria-label="添加形状"><Text class="section-eyebrow">添加到画布</Text><Box class="shape-picker-grid"><Button v-for="shape in studioShapes" :key="shape.kind" :aria-label="shape.label" variant="quiet" @click="addStudioShape(editor,shape);open=null"><Text class="shape-glyph">{{ shape.glyph }}</Text><Text>{{ shape.label }}</Text></Button></Box></Box></Box>
    <IconButton icon="connect" label="连接两个节点 (C)" :active="editor.connectMode.value" @click="editor.selectTool(editor.connectMode.value?'select':'connect')" />
    <IconButton icon="arrow" label="按点绘制直角箭头 (P)" :active="editor.arrowDrawMode.value" @click="editor.selectTool(editor.arrowDrawMode.value?'select':'arrow')" />
    <Box class="toolbar-divider" />
    <IconButton icon="undo" label="撤销 · Ctrl / ⌘ Z" :disabled="!editor.past.value.length" @click="editor.undo" /><IconButton icon="redo" label="重做 · Ctrl / ⌘ Shift Z" :disabled="!editor.future.value.length" @click="editor.redo" />
    <Box class="toolbar-divider" />
    <Box class="dock-popover-anchor"><IconButton icon="sliders" label="布局与工具" :aria-expanded="open==='tools'" @click="open=open==='tools'?null:'tools'" /><Box v-if="open==='tools'" class="dock-popover studio-glass dock-tool-list" role="group" aria-label="布局与工具"><Button v-for="tool in tools" :key="tool.label" variant="quiet" :disabled="tool.disabled" @click="tool.run();open=null"><Icon :name="tool.icon" />{{ tool.label }}</Button></Box></Box>
    <Button variant="quiet" aria-label="快捷命令 (Ctrl / ⌘ K)" title="快捷命令 · Ctrl / ⌘ K" @click="editor.commandOpen.value=true"><Text class="dock-command">⌘ K</Text></Button>
    <Box v-if="editor.arrowDrawMode.value" class="arrow-dock-status studio-glass"><Text>点击放置折点</Text><Button size="xs" :disabled="editor.arrowPointCount.value<2" @click="editor.arrowFinishRequest.value++">完成箭头</Button><Button size="xs" @click="editor.selectTool('select')">取消绘制</Button></Box>
  </Box>
</template>
