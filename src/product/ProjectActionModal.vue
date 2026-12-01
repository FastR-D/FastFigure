<script setup lang="ts">
import ProductIcon from './ProductIcon.vue'
import {computed,ref,watch} from 'vue'
import {Alert,Modal,Header,Heading,ModalBody,Footer,Button,Field,Form,TextField,Select,Box} from '@fastrd/ui-vue'
import {productAPI,mutation,type ProductProject,type ProductTeam} from './api'
import ShareDialog from '../components/workspace/ShareDialog.vue'
import InviteDialog from '../components/workspace/InviteDialog.vue'
const props=defineProps<{project:ProductProject|null;teams:ProductTeam[]}>(),emit=defineEmits<{close:[];changed:[]}>()
const name=ref(''),team=ref(''),visibility=ref('private'),error=ref(''),busy=ref(false),deleting=ref(false),share=ref(false),invite=ref(false)
const options=computed(()=>[{value:'',label:'个人项目'},...props.teams.filter(t=>t.myRole!=='member').map(t=>({value:t.id,label:t.name}))])
watch(()=>props.project,p=>{if(p){name.value=p.name;team.value=p.teamId;visibility.value=p.visibility;error.value='';deleting.value=false}}, { immediate: true })
async function act(kind:'rename'|'archive'|'transfer'|'delete'){const p=props.project;if(!p||busy.value)return;busy.value=true;error.value='';try{const path=`/api/projects/${p.id}`;if(kind==='delete')await productAPI(path,mutation('DELETE'));else if(kind==='transfer')await productAPI(path+'/transfer',mutation('POST',{teamId:team.value,visibility:visibility.value}));else{const current=await productAPI<ProductProject>(path);if(kind==='rename'&&current.payload.figure&&typeof current.payload.figure==='object')current.payload={...current.payload,figure:{...current.payload.figure,title:name.value}};await productAPI(path,mutation('PUT',{name:kind==='rename'?name.value.trim():current.name,payload:current.payload,revision:current.revision,archived:kind==='archive'?!current.archived:current.archived}))}emit('changed');emit('close')}catch(e){error.value=(e as Error).message}finally{busy.value=false}}
</script>

<template>
  <Modal :open="Boolean(project) && !share && !invite" label="管理项目" size="md" @close="emit('close')">
    <Header>
      <Heading as="h2">{{ project?.name }}</Heading>
      <Button variant="icon" aria-label="关闭" @click="emit('close')"><ProductIcon name="close" /></Button>
    </Header>
    <ModalBody v-if="project" class="project-action-body">
      <Alert v-if="error" tone="danger">{{ error }}</Alert>
      <Form v-if="project.canWrite" class="project-action-section" @submit.prevent="act('rename')">
        <Field>项目名称<TextField v-model="name" maxlength="100" /></Field>
        <Button type="submit" variant="secondary" :disabled="busy || !name.trim() || name.trim() === project.name">保存名称</Button>
      </Form>
      <Form v-if="project.canManage" class="project-action-section" @submit.prevent="act('transfer')">
        <Heading as="h3">归属与可见性</Heading>
        <Field>归属<Select :value="team" :options="options" @change="team = $event" /></Field>
        <Field v-if="team">可见性<Select :value="visibility" :options="[{ value: 'private', label: '仅受邀成员及团队管理员' }, { value: 'team', label: '团队可见' }]" @change="visibility = $event " /></Field>
        <Button type="submit" variant="secondary" :disabled="busy">保存归属与可见性</Button>
      </Form>
      <Box v-if="project.canInvite" class="project-action-section">
        <Heading as="h3">协作</Heading>
        <Box class="project-action-buttons">
          <Button variant="secondary" @click="invite = true">邀请协作者</Button>
          <Button variant="quiet" @click="share = true">分享链接</Button>
        </Box>
      </Box>
      <Box v-if="project.canManage" class="project-action-section">
        <Heading as="h3">危险操作</Heading>
        <Box class="project-action-buttons">
          <Button variant="secondary" :disabled="busy" @click="act('archive')">{{ project.archived ? '恢复项目' : '归档项目' }}</Button>
          <Button variant="danger" :aria-expanded="deleting" :disabled="busy" @click="deleting = !deleting">删除项目…</Button>
        </Box>
        <Alert v-if="deleting" tone="warning">永久删除项目后，其文件、讨论与历史快照也将被删除。</Alert>
        <Button v-if="deleting" variant="danger" :disabled="busy" @click="act('delete')">确认永久删除</Button>
      </Box>
    </ModalBody>
    <Footer><Button variant="primary" @click="emit('close')">完成</Button></Footer>
  </Modal>
  <InviteDialog :open="invite" :resource-id="project?.id || ''" :can-manage="Boolean(project?.canManage)" @close="invite = false" />
  <ShareDialog :open="share" :project-id="project?.id || ''" @close="share = false" />
</template>

<style scoped>
.project-action-body, .project-action-section { display:grid; gap:10px; }
.project-action-section > h3 { margin:0; font-size:14px; }
.project-action-section + .project-action-section { border-top:1px solid var(--fastui-border); padding-top:12px; }
.project-action-section > button { justify-self:start; }
.project-action-buttons { display:flex; flex-wrap:wrap; gap:8px; }
</style>
