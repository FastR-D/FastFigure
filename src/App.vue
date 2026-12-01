<script setup lang="ts">
import {Alert, Box, Button, Card, CardBody, CardFooter, Main, Text} from '@fastrd/ui-vue'
import {defineAsyncComponent,onMounted,onUnmounted,ref,shallowRef,watch,type Component} from 'vue'
import ActionLink from './components/ui/ActionLink.vue'
import WorkspaceLoading from './components/workspace/WorkspaceLoading.vue'
import type { FigureDocument } from './core/model'
import { loadWorkspaceFont } from './product/product-font'
const Portal = defineAsyncComponent(() => import('./product/Portal.vue'))
import {startActivityTracking} from './product/activity-tracker'
import {reportActivity} from './product/telemetry'
let stopActivity:(()=>void)|undefined
onMounted(()=>{
  stopActivity=startActivityTracking({context:()=>activeUser.value?{identity:activeUser.value.id,module:location.pathname==='/workspace'?'canvas':'portal',resourceId:activeProject.value?.id}:null,report:delta=>reportActivity(delta.module,'active_seconds',delta.value,delta.resource_id||'')})})
onUnmounted(()=>stopActivity?.())
const AccessRequestView = defineAsyncComponent(() => import('./product/AccessRequestView.vue'))
const SharedFigureView=defineAsyncComponent(()=>import('./product/SharedFigureView.vue'))
import {productAPI,projectURL,ProductAPIError,type ProductUser,type ProductProject,type ProjectAccess} from './product/api'
import {activatePrivateCache,clearPrivateCacheIdentity,privateCacheIdentityChanged} from './core/privateCache'
import {activeProject,activeUser,activeAccess} from './product/context'
import {useCloudTheme} from './composables/useCloudTheme'
const themePreference=useCloudTheme()
import {historyPersistenceError} from './product/generation-state'
const Workspace=shallowRef<Component|null>(null)
const initialFigure=shallowRef<FigureDocument>()
const sharedToken=location.pathname.startsWith('/shared/')?decodeURIComponent(location.pathname.slice(8)):''
const requestedProject=location.pathname.startsWith('/request-access/')?decodeURIComponent(location.pathname.slice(16)):''
const denied=ref(false)
const workspace=location.pathname==='/workspace',ready=ref(false),error=ref(''),loginNeeded=ref(false)
const workspaceLogin='/api/auth/fastcas/login?returnTo='+encodeURIComponent(location.pathname+location.search)
async function loadWorkspace(){
  ready.value=false;error.value='';loginNeeded.value=false
  try{
    const modules = Promise.all([import('./components/workspace/WorkspaceShell.vue'), import('./product/workspace-loader')])
    void modules.catch(() => {})
    const [user, project] = await Promise.all([
      productAPI<ProductUser>('/api/session'),
      productAPI<ProductProject>(projectURL()).catch(async cause => {
        // The lightweight access endpoint distinguishes an inaccessible project from a missing one.
        if (!(cause instanceof ProductAPIError) || cause.status !== 404) throw cause
        const access = await productAPI<ProjectAccess>(projectURL('/access'))
        if (access.hasAccess) throw cause
        return access
      }),
    ])
    activeUser.value=user
    activeAccess.value=project
    if(!project.hasAccess){denied.value=true;return}
    if(!('payload' in project))throw new Error('项目内容不可用')
    if(project.archived)throw new Error('项目已归档，请先在管理台恢复')
    const [view, loader] = await modules
    initialFigure.value=loader.initialWorkspaceFigure(project)
    activatePrivateCache(user.id,project.id)
    activeProject.value=project
    Workspace.value=view.default
    ready.value=true
  }catch(e){loginNeeded.value=e instanceof ProductAPIError&&e.status===401;error.value=e instanceof Error?e.message:'工作台加载失败，请重试'}
}
watch(ready, value => { if (value) loadWorkspaceFont() }, { flush: 'post' })
onMounted(()=>{if(workspace)void loadWorkspace()})
function identityChanged(event:StorageEvent){if(privateCacheIdentityChanged(event)){clearPrivateCacheIdentity(false);ready.value=false;activeProject.value=null;location.reload()}}
function retry(){location.reload()}
window.addEventListener('storage',identityChanged)
onUnmounted(()=>window.removeEventListener('storage',identityChanged))
</script>
<template><Box v-if="themePreference.error.value" class="cloud-conflict" role="status"><Text>{{ themePreference.error.value }}</Text><Button @click="themePreference.retry">重新加载主题偏好</Button></Box><SharedFigureView v-if="sharedToken" :token="sharedToken" /><AccessRequestView v-else-if="requestedProject||denied" :project-id="requestedProject||activeAccess?.projectId||''" /><template v-else-if="workspace"><template v-if="ready"><Box v-if="historyPersistenceError" class="product-error" role="alert">{{ historyPersistenceError }}</Box><component :is="Workspace" :initial-figure="initialFigure" /></template><WorkspaceLoading v-else-if="!error" /><Main v-else class="product-request-page"><Card class="product-request-card"><CardBody><Alert tone="danger">{{ error }}</Alert></CardBody><CardFooter><ActionLink v-if="loginNeeded" variant="primary" :href="workspaceLogin">通过 FastCAS 登录</ActionLink><Button v-else-if="error" variant="primary" @click="retry">重新加载</Button><ActionLink href="/panel" variant="quiet">返回管理台</ActionLink></CardFooter></Card></Main></template><Portal v-else name="FastFigure" kind="figure" description="为论文、研究汇报与科学交流创建图件。从想法到可编辑的图形，让结构、证据和表达清晰可见。" /></template>
