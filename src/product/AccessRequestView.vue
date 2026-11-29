<script setup lang="ts">
import {onMounted,ref} from 'vue'
import {Main,Heading,Text,Button,Link,Field,Select,TextField,Box} from '@fastrd/ui-vue'
import {productAPI,mutation,ProductAPIError,type ProjectAccess,type ProductUser} from './api'
import {activeUser} from './context'
const props=defineProps<{projectId:string}>()
const access=ref<ProjectAccess|null>(null),role=ref('viewer'),message=ref(''),error=ref(''),sent=ref(false),busy=ref(false),login=ref(false)
const returnTo=location.pathname+location.search
async function load(){try{activeUser.value=await productAPI<ProductUser>('/api/session');access.value=await productAPI<ProjectAccess>(`/api/projects/${encodeURIComponent(props.projectId)}/access`)}catch(e){login.value=e instanceof ProductAPIError&&e.status===401;error.value=(e as Error).message}}
async function request(){busy.value=true;try{await productAPI(`/api/projects/${encodeURIComponent(props.projectId)}/access-requests`,mutation('POST',{requestedRole:role.value,message:message.value}));sent.value=true;error.value=''}catch(e){error.value=(e as Error).message}finally{busy.value=false}}
onMounted(load)
</script>
<template><Main class="product-loading"><Box class="access-card"><Heading>申请项目访问权限</Heading><Text>{{ access?.projectName }}</Text><Text v-if="error" role="alert">{{ error }}</Text><Link v-if="login" :href="'/api/auth/fastcas/login?returnTo='+encodeURIComponent(returnTo)">通过 FastCAS 登录</Link><Link v-else-if="access?.hasAccess" :href="`/workspace?project=${encodeURIComponent(projectId)}`">进入项目</Link><template v-else-if="access?.canRequestAccess"><Text v-if="sent" role="status">申请已提交，请等待项目管理员审批。</Text><template v-else><Field><Text>申请角色</Text><Select :value="role" :options="[{value:'viewer',label:'查看者'},{value:'commenter',label:'评论者'},{value:'editor',label:'编辑者'},{value:'maintainer',label:'维护者'}]" @change="role=$event" /></Field><Field><Text>附言</Text><TextField v-model="message" maxlength="2000" /></Field><Button variant="primary" :disabled="busy" @click="request">提交申请</Button></template></template><Link href="/panel">返回面板</Link></Box></Main></template>
<style scoped>.access-card{max-width:520px;margin:5vh auto;display:grid;gap:20px;padding:32px;border:1px solid var(--fastui-border);border-radius:var(--fastui-radius-panel);background:var(--fastui-surface)}</style>
