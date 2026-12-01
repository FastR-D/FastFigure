<script setup lang="ts">
import {ref,watch} from 'vue'
import {Alert,Modal,Header,Heading,ModalBody,Footer,Button,Field,TextField,Select,Text,Box} from '@fastrd/ui-vue'
import IconButton from '../ui/IconButton.vue'
import {productAPI,mutation,type Share} from '../../product/api'
const props=defineProps<{open:boolean;projectId:string}>(),emit=defineEmits<{close:[];changed:[]}>()
const permission=ref('read'),label=ref(''),days=ref('7'),url=ref(''),shares=ref<Share[]>([]),error=ref(''),busy=ref(false),copied=ref(false)
const path=()=>`/api/projects/${encodeURIComponent(props.projectId)}/shares`
async function load(){try{shares.value=await productAPI<Share[]>(path())}catch(e){error.value=(e as Error).message}}
watch(()=>props.open,open=>{if(open){url.value='';error.value='';copied.value=false;void load()}})
async function create(){busy.value=true;try{const result=await productAPI<{url:string}>(path(),mutation('POST',{permission:permission.value,label:label.value,expiresAt:days.value==='0'?null:new Date(Date.now()+Number(days.value)*86400000).toISOString()}));url.value=result.url;await load();emit('changed')}catch(e){error.value=(e as Error).message}finally{busy.value=false}}
async function revoke(id:string){try{await productAPI(path()+'/'+id,mutation('DELETE'));await load();emit('changed')}catch(e){error.value=(e as Error).message}}
async function copy(){try{await navigator.clipboard.writeText(url.value);copied.value=true}catch{error.value='请选中链接手动复制'}}
</script>
<template><Modal :open="open" label="分享图件" @close="emit('close')"><Header><Heading>分享图件</Heading><IconButton icon="close" label="关闭" @click="emit('close')" /></Header><ModalBody class="collab-form"><Field><Text>权限</Text><Select :value="permission" :options="[{value:'read',label:'只读审阅'},{value:'comment',label:'允许访客反馈'}]" @change="permission=$event" /></Field><Field><Text>名称</Text><TextField v-model="label" maxlength="200" /></Field><Field><Text>有效期</Text><Select :value="days" :options="[{value:'7',label:'7 天'},{value:'30',label:'30 天'},{value:'0',label:'直到撤销'}]" @change="days=$event" /></Field><Alert v-if="error" tone="danger">{{ error }}</Alert><template v-if="url"><TextField :value="url" readonly aria-label="分享链接" /><Button @click="copy">{{ copied?'已复制':'复制分享链接' }}</Button></template><Box v-for="share in shares" :key="share.id" class="collab-card"><Text>{{ share.label||'分享链接' }} · {{ share.permission==='comment'?'可评论':'只读' }} · {{ share.revokedAt?'已撤销':share.expiresAt&&Date.parse(share.expiresAt)<Date.now()?'已过期':'有效' }}</Text><Button v-if="!share.revokedAt" variant="quiet" @click="revoke(share.id)">撤销</Button></Box></ModalBody><Footer><Button variant="primary" :disabled="busy" @click="create">创建分享链接</Button></Footer></Modal></template>
