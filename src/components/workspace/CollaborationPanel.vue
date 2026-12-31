<script setup lang="ts">
import {computed,ref} from 'vue'
import {Alert,Badge,EmptyState,SegmentedControl,Box,Header,Heading,Text,Button,Field,TextField,TextArea,Select,Modal,ModalBody,Footer} from '@fastrd/ui-vue'
import {useEditor} from '../../composables/useEditor'
import {useCollaboration} from '../../composables/useCollaboration'
import {activeAccess,activeProject,activeUser} from '../../product/context'
import {roleLabel,type CommentThread,type Checkpoint,type Member} from '../../product/api'
import InvitationList from '../../product/InvitationList.vue'
const editor=useEditor(),collab=useCollaboration()
const tab=ref('discussion'),filter=ref('open'),body=ref(''),reply=ref(''),anchor=ref('project'),label=ref(''),restoring=ref<Checkpoint|null>(null),busy=ref(false),replies=ref<Record<string,string>>({})
const tabs=[{value:'discussion',label:'讨论'},{value:'external',label:'外部反馈'},{value:'members',label:'成员'},{value:'history',label:'历史'}]
const threads=computed(()=>collab.comments.value.filter(t=>(tab.value==='external'?!!t.shareId:!t.shareId)&&(filter.value==='all'||t.status===filter.value)))
async function send(thread?:CommentThread){busy.value=true;const text=thread?replies.value[thread.id]:body.value;try{if(!text?.trim())return;const success=await collab.perform(thread?`/comments/${thread.id}/messages`:'/comments','POST',{body:text,...(!thread&&anchor.value==='selected'?{targetType:collab.target.value.type,targetRef:{id:collab.target.value.id,label:collab.target.value.label}}:{targetType:'project',targetRef:{}})});if(success){if(thread)replies.value[thread.id]='';else body.value='';reply.value=''}}finally{busy.value=false}}
function toggle(thread:CommentThread){void collab.perform(`/comments/${thread.id}`,'PATCH',{status:thread.status==='open'?'resolved':'open'})}
function memberRoles(){return (activeAccess.value?.canManage?['owner','maintainer','editor','commenter','viewer']:['editor','commenter','viewer']).map(value=>({value,label:roleLabel(value)}))}
function editable(member:Member){return activeAccess.value?.canInvite&&member.userId!==activeProject.value?.ownerId&&member.userId!==activeUser.value?.id&&(activeAccess.value.canManage||!['owner','maintainer'].includes(member.role))}
async function checkpoint(){busy.value=true;try{await editor.checkpointDraft(label.value.trim()||'手动快照');label.value='';await collab.refresh()}catch(e){collab.error.value=(e as Error).message}finally{busy.value=false}}
async function restore(){
  const checkpoint=restoring.value
  if(!checkpoint||busy.value)return
  const draft=editor.draftVersion(),revision=activeProject.value?.revision
  busy.value=true
  try{
    if(!editor.saved.value)await editor.checkpointDraft('恢复前未保存草稿')
    if(restoring.value!==checkpoint)return
    if(editor.draftVersion()!==draft||activeProject.value?.revision!==revision){
      collab.error.value='画布或云端版本已变化，请重新确认要恢复的快照'
      return
    }
    if(await collab.perform(`/checkpoints/${checkpoint.id}/restore`,'POST',{revision})){
      restoring.value=null
      await editor.reloadCloud(true,draft)
    }
  }catch(e){collab.error.value=(e as Error).message}finally{busy.value=false}
}
</script>
<template>
<Box class="collaboration-panel">
<Header><Heading as="h2">协作</Heading><Badge :tone="collab.connected.value ? 'success' : 'warning'">{{ collab.connected.value ? collab.peers.value.length + ' 在线' : '正在重连' }}</Badge><Button variant="quiet" @click="collab.refresh">刷新</Button></Header><SegmentedControl label="协作面板" :options="tabs" :value="tab" @change="tab=$event" />
<Alert v-if="collab.error.value" tone="danger">{{ collab.error.value }}</Alert>
<template v-if="tab==='discussion'||tab==='external'"><Select :value="filter" :options="[{value:'open',label:'未解决'},{value:'resolved',label:'已解决'},{value:'all',label:'全部讨论'}]" aria-label="讨论筛选" @change="filter=$event" /><Box v-for="thread in threads" :key="thread.id" class="collab-card"><Button variant="quiet" @click="thread.targetRef.id&&editor.select(thread.targetRef.id)">{{ thread.targetRef.label||'项目讨论' }} · {{ thread.status==='open'?'未解决':'已解决' }}</Button><Text v-for="m in thread.messages" :key="m.id" as="p"><Text as="strong">{{ m.authorName }}</Text>：{{ m.body }}</Text><template v-if="activeAccess?.canComment"><Box><Button variant="quiet" @click="reply=reply===thread.id?'':thread.id">回复</Button><Button variant="quiet" @click="toggle(thread)">{{ thread.status==='open'?'解决':'重新打开' }}</Button></Box><template v-if="reply===thread.id"><TextArea v-model="replies[thread.id]" rows="3" maxlength="10000" aria-label="回复内容" /><Button :disabled="busy||!replies[thread.id]?.trim()" @click="send(thread)">发送回复</Button></template></template></Box><EmptyState v-if="!threads.length" :title="tab === 'external' ? '暂无外部反馈' : '暂无讨论'" /><Box v-if="tab==='discussion'&&activeAccess?.canComment" class="collab-form"><Field><Text>评论位置</Text><Select :value="anchor" :options="[{value:'project',label:'整个项目'},{value:'selected',label:'当前选择：'+collab.target.value.label}]" @change="anchor=$event" /></Field><TextArea v-model="body" rows="3" maxlength="10000" aria-label="新讨论" placeholder="发起讨论…" /><Button variant="primary" :disabled="busy||!body.trim()" @click="send()">发布讨论</Button></Box></template>
<template v-else-if="tab==='members'"><Box v-for="peer in collab.peers.value" :key="peer.clientId" class="collab-card"><Text>{{ peer.userName }} · {{ peer.targetLabel||'浏览项目' }}</Text></Box><Box v-if="activeAccess?.canInvite"><Button @click="collab.inviteOpen.value=true">邀请</Button><Button @click="collab.shareOpen.value=true">分享</Button></Box><Heading as="h3">项目成员</Heading><Box v-for="member in collab.members.value" :key="member.userId" class="collab-card"><Text>{{ member.name }} · {{ roleLabel(member.role) }}{{ member.source==='team'?'（团队继承）':'' }}</Text><template v-if="editable(member)"><Select :value="member.role" :options="memberRoles()" aria-label="项目成员角色" @change="collab.perform(`/members/${member.userId}`,'PATCH',{role:$event})" /><Button v-if="member.source==='project'" @click="collab.perform(`/members/${member.userId}`,'DELETE')">移除显式权限</Button></template></Box><template v-if="activeAccess?.canInvite"><Heading as="h3">待审批申请</Heading><Box v-for="request in collab.requests.value.filter(r=>r.status==='pending')" :key="request.id" class="collab-card"><Text>{{ request.name }} · {{ roleLabel(request.requestedRole) }}</Text><Text>{{ request.message }}</Text><Box><Button :disabled="request.requestedRole==='maintainer'&&!activeAccess.canManage" @click="collab.perform(`/access-requests/${request.id}/decision`,'POST',{decision:'approved'})">批准</Button><Button :disabled="request.requestedRole==='maintainer'&&!activeAccess.canManage" @click="collab.perform(`/access-requests/${request.id}/decision`,'POST',{decision:'rejected'})">拒绝</Button></Box></Box><Heading as="h3">邀请记录</Heading><InvitationList :items="collab.invitations.value" @changed="collab.refresh" /></template></template>
<template v-else><Box v-if="editor.writable.value" class="collab-form"><TextField v-model="label" maxlength="100" aria-label="快照名称" placeholder="快照名称" /><Button :disabled="busy" @click="checkpoint">创建云端快照</Button></Box><Box v-for="item in collab.checkpoints.value" :key="item.id" class="collab-card"><Text as="strong">{{ item.label }}</Text><Text>{{ new Date(item.createdAt).toLocaleString() }} · {{ item.source==='pre_restore'?'恢复保护':'快照' }}</Text><Text v-if="item.note">{{ item.note }}</Text><Button v-if="editor.writable.value" @click="restoring=item">恢复此版本</Button></Box><EmptyState v-if="!collab.checkpoints.value.length" title="暂无云端快照" /></template>
<Modal :open="!!restoring" label="恢复云端快照" @close="restoring=null"><Header><Heading>恢复「{{ restoring?.label }}」？</Heading></Header><ModalBody><Text>恢复会更新所有协作者的画布。当前云端版本与未保存草稿会先存为保护快照。</Text><Alert v-if="collab.error.value" tone="danger">{{ collab.error.value }}</Alert></ModalBody><Footer><Button @click="restoring=null">取消</Button><Button variant="primary" :disabled="busy" @click="restore">确认恢复</Button></Footer></Modal>
</Box>
</template>
<style scoped>.collaboration-panel{padding:16px;display:flex;flex-direction:column;gap:14px;height:100%;overflow:auto;color:var(--fastui-text);background:var(--fastui-surface)}.collaboration-panel>header{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.collaboration-panel h2{font-size:16px}.collaboration-panel h3{font-size:14px;margin:8px 0}.collaboration-panel :deep(.fastui-segmented){flex-wrap:wrap}</style>
