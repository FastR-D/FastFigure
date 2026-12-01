<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {Alert,Modal,Header,Heading,ModalBody,Footer,Button,Field,TextField,Select,Text} from '@fastrd/ui-vue'
import IconButton from '../ui/IconButton.vue'
import {productAPI,mutation,roleLabel} from '../../product/api'
const props=defineProps<{open:boolean;resourceType?:'team'|'project';resourceId:string;canManage?:boolean}>()
const emit=defineEmits<{close:[];changed:[]}>()
const email=ref(''),role=ref('editor'),message=ref(''),url=ref(''),error=ref(''),busy=ref(false),copied=ref(false)
const roles=computed(()=>((props.resourceType??'project')==='team'?(props.canManage?['member','admin']:['member']):(props.canManage?['maintainer','editor','commenter','viewer']:['editor','commenter','viewer'])).map(value=>({value,label:roleLabel(value)})))
watch(()=>props.open,open=>{if(open){role.value=props.resourceType==='team'?'member':'editor';url.value='';error.value='';copied.value=false;email.value='';message.value=''}})
async function create(){busy.value=true;error.value='';try{const result=await productAPI<{url:string}>(`/api/${props.resourceType==='team'?'teams':'projects'}/${encodeURIComponent(props.resourceId)}/invitations`,mutation('POST',{email:email.value,role:role.value,message:message.value}));url.value=result.url;emit('changed')}catch(e){error.value=(e as Error).message}finally{busy.value=false}}
async function copy(){try{await navigator.clipboard.writeText(url.value);copied.value=true}catch{error.value='请选中链接手动复制'}}
</script>
<template><Modal :open="open" label="邀请协作者" @close="emit('close')"><Header><Heading>邀请{{ resourceType==='team'?'团队成员':'协作者' }}</Heading><IconButton icon="close" label="关闭邀请" @click="emit('close')" /></Header><ModalBody class="collab-form"><Field><Text>邮箱（可选，填写后限定受邀账户）</Text><TextField v-model="email" type="email" maxlength="320" /></Field><Field><Text>角色</Text><Select :value="role" :options="roles" @change="role=$event" /></Field><Field><Text>邀请附言</Text><TextField v-model="message" maxlength="2000" /></Field><Alert v-if="error" tone="danger">{{ error }}</Alert><template v-if="url"><Alert tone="success">邀请已创建，链接仅可使用一次，7 天后到期。</Alert><TextField :value="url" readonly aria-label="邀请链接" /><Button @click="copy">{{ copied?'已复制':'复制邀请链接' }}</Button></template></ModalBody><Footer><Button @click="emit('close')">完成</Button><Button variant="primary" :disabled="busy||!!url" @click="create">生成邀请链接</Button></Footer></Modal></template>
