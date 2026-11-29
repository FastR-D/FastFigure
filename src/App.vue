<script setup lang="ts">
import {Box, Button, Link, Main, Text} from '@fastrd/ui-vue'
import {defineAsyncComponent,onMounted,onUnmounted,ref,shallowRef,type Component} from 'vue'
import Portal from './product/Portal.vue'
import {startActivityTracking} from './product/activity-tracker'
import {reportActivity} from './product/telemetry'
let stopActivity:(()=>void)|undefined
onMounted(()=>{
  if(!workspace) void productAPI<ProductUser>('/api/session').then(user=>{activeUser.value=user}).catch(()=>{})
  stopActivity=startActivityTracking({context:()=>activeUser.value?{identity:activeUser.value.id,module:location.pathname==='/workspace'?'canvas':'portal',resourceId:activeProject.value?.id}:null,report:delta=>reportActivity(delta.module,'active_seconds',delta.value,delta.resource_id||'')})})
onUnmounted(()=>stopActivity?.())
import AccessRequestView from './product/AccessRequestView.vue'
const SharedFigureView=defineAsyncComponent(()=>import('./product/SharedFigureView.vue'))
import {productAPI,projectURL,ProductAPIError,type ProductUser,type ProductProject,type ProjectAccess} from './product/api'
import {activatePrivateCache,clearPrivateCacheIdentity,privateCacheIdentityChanged} from './core/privateCache'
import {activeProject,activeUser,activeAccess} from './product/context'
import {useCloudTheme} from './composables/useCloudTheme'
const themePreference=useCloudTheme()
import {historyPersistenceError} from './product/generation-state'
const Workspace=shallowRef<Component|null>(null)
const sharedToken=location.pathname.startsWith('/shared/')?decodeURIComponent(location.pathname.slice(8)):''
const requestedProject=location.pathname.startsWith('/request-access/')?decodeURIComponent(location.pathname.slice(16)):''
const denied=ref(false)
const workspace=location.pathname==='/workspace',ready=ref(false),error=ref(''),loginNeeded=ref(false)
const workspaceLogin='/api/auth/fastcas/login?returnTo='+encodeURIComponent(location.pathname+location.search)
async function loadWorkspace(){
  ready.value=false;error.value=''
  try{
    const user=await productAPI<ProductUser>('/api/session')
    activeUser.value=user
    const access=await productAPI<ProjectAccess>(projectURL('/access'))
    activeAccess.value=access
    if(!access.hasAccess){denied.value=true;return}
    const project=await productAPI<ProductProject>(projectURL())
    if(project.archived)throw new Error('项目已归档，请先在管理台恢复')
    activatePrivateCache(user.id,project.id)
    activeProject.value=project
    // Keep the loading view mounted until all workbench chunks have loaded.
    Workspace.value=await (await import('./product/workspace-loader')).workspaceComponent(project)
    ready.value=true
  }catch(e){loginNeeded.value=e instanceof ProductAPIError&&e.status===401;error.value=e instanceof Error?e.message:'工作台加载失败，请重试'}
}
onMounted(()=>{if(workspace)void loadWorkspace()})
function identityChanged(event:StorageEvent){if(privateCacheIdentityChanged(event)){clearPrivateCacheIdentity(false);ready.value=false;activeProject.value=null;location.reload()}}
function retry(){location.reload()}
window.addEventListener('storage',identityChanged)
onUnmounted(()=>window.removeEventListener('storage',identityChanged))
</script>
<template><Box v-if="themePreference.error.value" class="cloud-conflict" role="status"><Text>{{ themePreference.error.value }}</Text><Button @click="themePreference.retry">重新加载主题偏好</Button></Box><SharedFigureView v-if="sharedToken" :token="sharedToken" /><AccessRequestView v-else-if="requestedProject||denied" :project-id="requestedProject||activeAccess?.projectId||''" /><template v-else-if="workspace"><template v-if="ready"><Box v-if="historyPersistenceError" class="product-error" role="alert">{{ historyPersistenceError }}</Box><component :is="Workspace" /></template><Main v-else class="product-loading" :aria-busy="!error"><Text as="p" :role="error?'alert':'status'">{{ error||'正在加载项目与绘图工作台…' }}</Text><Link v-if="loginNeeded" :href="workspaceLogin">通过 FastCAS 登录</Link><Button v-if="error" @click="retry">重新加载</Button><Link href="/panel">返回管理台</Link></Main></template><Portal v-else name="FastFigure" kind="figure" description="为论文、研究汇报与科学交流创建图件。从想法到可编辑的图形，让结构、证据和表达清晰可见。" /></template>
<style>.product-loading{padding:60px;font-family:var(--fastui-font);color:var(--fastui-text);background:var(--fastui-page);min-height:100dvh}.product-loading button{margin-right:16px}</style>
