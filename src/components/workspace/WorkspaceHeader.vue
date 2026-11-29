<script setup lang="ts">
import { computed,nextTick,ref } from 'vue'
import { Header, Box, Text, Button, Link,TextField } from '@fastrd/ui-vue'
import { BrandMark, Icon } from '../ui'
import IconButton from '../ui/IconButton.vue'
import WorkspaceHelp from './WorkspaceHelp.vue'
import WorkspaceAccountMenu from './WorkspaceAccountMenu.vue'
import { useEditor } from '../../composables/useEditor'
import {activeProject,activeAccess} from '../../product/context'
import {roleLabel} from '../../product/api'
import {useCollaboration} from '../../composables/useCollaboration'
import {colorMode,resolvedColorMode} from '../../colorMode'
const collaboration=useCollaboration(),editor=useEditor()
defineEmits<{ export: []; project: [] }>()
const saveLabel = computed(() => !editor.writable.value?'只读模式':({synced:'已同步',saving:'同步中',dirty:'有更改',conflict:'冲突',error:'同步失败'})[editor.syncState.value])
const rename=ref(false),name=ref(''),helpOpen=ref(false),input=ref<HTMLInputElement|null>(null)
async function editName(){rename.value=true;name.value=editor.figure.value.title;await nextTick();input.value?.focus();input.value?.select()}
function saveName(){if(!rename.value)return;const value=name.value.trim();if(value)editor.update(doc=>{doc.title=value});rename.value=false}
function syncClick(){if(editor.syncState.value==='conflict'){const alert=document.querySelector<HTMLElement>('.sync-recovery');alert?.scrollIntoView({block:'nearest'});alert?.querySelector<HTMLButtonElement>('button')?.focus()}else if(editor.writable.value)void editor.save()}
</script>
<template>
  <Header class="workspace-header">
    <Link href="/panel" class="brand" aria-label="返回面板"><BrandMark /><Text as="strong">FastFigure</Text></Link><Text class="header-separator">/</Text>
    <Box class="header-location"><TextField v-if="rename" ref="input" v-model="name" class="header-name-input" aria-label="新名称" maxlength="100" @blur="saveName" @keydown.enter.prevent="saveName" @keydown.esc.prevent.stop="rename=false" /><Button v-else variant="quiet" class="header-figure-name" :disabled="!editor.writable.value" aria-label="编辑图件名称" :title="editor.figure.value.title" @click="editName">{{ editor.figure.value.title }}</Button><IconButton icon="chevron" label="项目设置" @click="$emit('project')" /><Text class="cloud-role">{{ activeProject?.teamName||'个人项目' }} · {{ roleLabel(activeAccess?.myRole||'') }}</Text></Box>
    <Box class="header-spacer" />
    <Button variant="quiet" class="save-indicator" :data-sync="editor.syncState.value" :aria-label="`云端状态：${saveLabel}`" @click="syncClick"><Box class="sync-dot" />{{ saveLabel }}</Button>
    <Box class="cloud-peers"><Text v-for="peer in collaboration.peers.value.slice(0,4)" :key="peer.clientId" class="cloud-peer" :title="peer.userName+' · '+peer.targetLabel">{{ peer.userName.slice(0,1) }}</Text></Box>
    <Button variant="quiet" @click="editor.leftPanelOpen.value=true;editor.activePanel.value=editor.activePanel.value==='collaboration'?'components':'collaboration'">协作</Button>
    <Button v-if="activeAccess?.canInvite" variant="quiet" @click="collaboration.shareOpen.value=true">分享</Button>
    <Button variant="primary" class="export-trigger" aria-label="导出图件" @click="$emit('export')"><Icon name="export" /><Text>导出</Text></Button>
    <IconButton :icon="resolvedColorMode==='dark'?'sun':'moon'" :label="resolvedColorMode==='dark'?'切换浅色模式':'切换深色模式'" @click="colorMode.setMode(resolvedColorMode==='dark'?'light':'dark')" />
    <WorkspaceAccountMenu @project="$emit('project')" @help="helpOpen = true" />
  </Header>
  <WorkspaceHelp :open="helpOpen" @close="helpOpen=false" />
</template>
<style scoped>
.cloud-role{font-size:10px;color:var(--color-muted);white-space:nowrap;padding:3px 6px;background:var(--color-panel-raised);border-radius:5px}.cloud-peers{display:flex}.cloud-peer{background:var(--color-selected);color:var(--color-text);border:2px solid var(--color-panel);border-radius:50%;width:26px;height:26px;display:grid;place-items:center;font-size:12px;margin-left:-5px}.header-location{min-width:100px}.header-figure-name{max-width:240px;overflow:hidden;text-overflow:ellipsis}.header-separator{color:var(--color-muted);opacity:.6}.header-name-input{width:200px;min-height:28px}.sync-dot{width:6px;height:6px;border-radius:50%;background:#168364}.save-indicator[data-sync=dirty] .sync-dot{background:#ad6b05}.save-indicator[data-sync=saving] .sync-dot{background:#2563eb}.save-indicator[data-sync=conflict] .sync-dot,.save-indicator[data-sync=error] .sync-dot{background:#e11d48}@media(max-width:1200px){.cloud-peers,.cloud-role{display:none}.header-figure-name{max-width:160px}}
</style>
