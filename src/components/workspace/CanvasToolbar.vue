<script setup lang="ts">
import {Box,Button} from '@fastrd/ui-vue'
import {useEditor} from '../../composables/useEditor'
import FloatingToolDock from './FloatingToolDock.vue'
import ViewportPill from './ViewportPill.vue'
const editor=useEditor()
</script>
<template>
  <Box class="canvas-chrome">
    <FloatingToolDock v-if="editor.writable.value" /><ViewportPill />
    <Button v-if="editor.blockedRoutes.value.length" size="xs" class="routing-warning studio-glass" @click="editor.select(editor.blockedRoutes.value[0]![0]);editor.activePanel.value='layers';editor.leftPanelOpen.value=true">{{ editor.blockedRoutes.value.length }} 条连线受阻</Button>
  </Box>
</template>
