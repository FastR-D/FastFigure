<script setup lang="ts">
import {ref} from 'vue'
import {Box,Button,Text,TextField} from '@fastrd/ui-vue'
import {productAPI,mutation,roleLabel,type Invitation} from './api'
defineProps<{items:Invitation[]}>()
const statusLabel=(status:string)=>({pending:'待接受',accepted:'已接受',revoked:'已撤销',expired:'已过期'}[status]??status)
const emit=defineEmits<{changed:[]}>(),url=ref(''),error=ref(''),busy=ref(false)
async function act(id:string,resend:boolean){busy.value=true;try{const result=await productAPI<{url?:string}>(`/api/invitations/${id}${resend?'/resend':''}`,mutation(resend?'POST':'DELETE'));url.value=result.url??'';emit('changed')}catch(e){error.value=(e as Error).message}finally{busy.value=false}}
async function copy(){try{await navigator.clipboard.writeText(url.value)}catch{error.value='请选中链接手动复制'}}
</script>
<template><Box class="collab-form"><Text v-if="error" role="alert">{{ error }}</Text><Box v-if="url"><TextField :value="url" readonly aria-label="重新生成的邀请链接" /><Button @click="copy">复制新链接</Button></Box><Box v-for="item in items" :key="item.id" class="collab-card"><Text>{{ item.email||'链接邀请' }} · {{ roleLabel(item.role) }} · {{ statusLabel(item.status) }}</Text><Text>{{ item.message }}</Text><Box v-if="item.status==='pending'||item.status==='expired'"><Button :disabled="busy" @click="act(item.id,true)">重新发送</Button><Button :disabled="busy" @click="act(item.id,false)">撤销</Button></Box></Box><Text v-if="!items.length">暂无邀请记录</Text></Box></template>
