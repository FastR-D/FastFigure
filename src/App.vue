<script setup lang="ts">
import {Box, Button, Link, Main, Text} from '@fastrd/ui-vue'
import {onMounted,onUnmounted,ref,shallowRef,type Component} from 'vue'
import Portal from './product/Portal.vue'
import {productAPI,projectURL,type ProductUser,type ProductProject} from './product/api'
import {activatePrivateCache,clearPrivateCacheIdentity,privateCacheIdentityChanged} from './core/privateCache'
import {activeProject} from './product/context'
import {historyPersistenceError} from './product/generation-state'
const Workspace=shallowRef<Component|null>(null)
const workspace=location.pathname==='/workspace',ready=ref(false),error=ref('')
async function loadWorkspace(){
  ready.value=false;error.value=''
  try{
    const user=await productAPI<ProductUser>('/api/session')
    const project=await productAPI<ProductProject>(projectURL())
    if(project.archived)throw new Error('项目已归档，请先在管理台恢复')
    if(project.payload.figure)(await import('./core/editableFigure')).editableFigure(project.payload.figure)
    activatePrivateCache(user.id,project.id)
    activeProject.value=project
    // Keep the loading view mounted until all workbench chunks have loaded.
    Workspace.value=(await import('./components/workspace/WorkspaceShell.vue')).default
    ready.value=true
  }catch(e){error.value=e instanceof Error?e.message:'工作台加载失败，请重试'}
}
onMounted(()=>{if(workspace)void loadWorkspace()})
function identityChanged(event:StorageEvent){if(privateCacheIdentityChanged(event)){clearPrivateCacheIdentity(false);ready.value=false;activeProject.value=null;location.reload()}}
function retry(){location.reload()}
window.addEventListener('storage',identityChanged)
onUnmounted(()=>window.removeEventListener('storage',identityChanged))
</script>
<template><template v-if="workspace"><template v-if="ready"><Box v-if="historyPersistenceError" class="product-error" role="alert">{{ historyPersistenceError }}</Box><component :is="Workspace" /></template><Main v-else class="product-loading" :aria-busy="!error"><Text as="p" :role="error?'alert':'status'">{{ error||'正在加载项目与绘图工作台…' }}</Text><Button v-if="error" @click="retry">重新加载</Button><Link href="/panel">返回管理台</Link></Main></template><Portal v-else name="FastFigure" kind="figure" description="为论文、研究汇报与科学交流创建图件。从想法到可编辑的图形，让结构、证据和表达清晰可见。" /></template>
<style>.product-loading{padding:60px;font-family:var(--fastui-font);color:var(--fastui-text);background:var(--fastui-page);min-height:100dvh}.product-loading button{margin-right:16px}</style>
