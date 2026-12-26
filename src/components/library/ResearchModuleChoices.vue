<script setup lang="ts">
import {Box,Button,Text} from '@fastrd/ui-vue'
import {useEditor} from '../../composables/useEditor'
import type {researchMatches} from '../../data/researchIcons'
import MaterialGlyph from './MaterialGlyph'
defineProps<{items:ReturnType<typeof researchMatches>['modules']}>()
const editor=useEditor()
</script>
<template>
  <Box v-if="items.length" class="research-module-choices">
    <Text class="muted-caption">相关组件 · 图标与结构可独立调整</Text>
    <Button v-for="item in items" :key="item.name" size="xs" :aria-label="`插入组件 ${item.name}`" @click="editor.addNode('module',item.label,{structure:{type:item.type},iconId:item.iconId})">
      <MaterialGlyph :icon-id="item.iconId" /><Text>{{ item.name }}</Text>
    </Button>
  </Box>
</template>
