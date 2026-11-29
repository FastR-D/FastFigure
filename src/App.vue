<script setup lang="ts">
import {Box, Link, Main, Text} from '@fastrd/ui-vue'
import {defineAsyncComponent,onMounted,onUnmounted,ref} from 'vue'
import Portal from './product/Portal.vue'
import {productAPI,projectURL,type ProductUser,type ProductProject} from './product/api'
import {activatePrivateCache,clearPrivateCacheIdentity,privateCacheIdentityChanged} from './core/privateCache'
import {activeProject} from './product/context'
import {historyPersistenceError} from './product/generation-state'
const Workspace=defineAsyncComponent(()=>import('./components/workspace/WorkspaceShell.vue'))
const workspace=location.pathname==='/workspace',ready=ref(false),error=ref('')
onMounted(async()=>{if(!workspace)return;try{const user=await productAPI<ProductUser>('/api/session');const project=await productAPI<ProductProject>(projectURL());if(project.archived)throw new Error('项目已归档，请先在管理台恢复');if(project.payload.figure)(await import('./core/editableFigure')).editableFigure(project.payload.figure);activatePrivateCache(user.id,project.id);activeProject.value=project;ready.value=true}catch(e){error.value=(e as Error).message}})
function identityChanged(event:StorageEvent){if(privateCacheIdentityChanged(event)){clearPrivateCacheIdentity(false);ready.value=false;activeProject.value=null;location.reload()}}
window.addEventListener('storage',identityChanged)
onUnmounted(()=>window.removeEventListener('storage',identityChanged))
</script>
<template><template v-if="workspace"><template v-if="ready"><Box v-if="historyPersistenceError" class="product-error" role="alert">{{ historyPersistenceError }}</Box><Workspace /></template><Main v-else class="product-loading"><Text as="p" role="status">{{ error||'正在加载项目…' }}</Text><Link href="/panel">返回管理台</Link></Main></template><Portal v-else name="FastFigure" kind="figure" description="为论文、研究汇报与科学交流创建图件。从想法到可编辑的图形，让结构、证据和表达清晰可见。" /></template>
<style>.product-loading{padding:60px;font-family:system-ui}</style>
