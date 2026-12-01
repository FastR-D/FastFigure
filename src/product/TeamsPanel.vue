<script setup lang="ts">
import ProductIcon from './ProductIcon.vue'
import {onMounted,ref} from 'vue'
import {Alert,Avatar,Badge,Box,Button,EmptyState,Field,Footer,Form,Header,Heading,Modal,ModalBody,SegmentedControl,Select,Table,TableBody,TableCell,TableHead,TableHeader,TableRow,Text,TextField} from '@fastrd/ui-vue'
import {productAPI,mutation,roleLabel,type ProductTeam,type Member,type Invitation} from './api'
import InviteDialog from '../components/workspace/InviteDialog.vue'
import InvitationList from './InvitationList.vue'
const emit=defineEmits<{changed:[]}>()
const teams=ref<ProductTeam[]>([]),selected=ref<ProductTeam|null>(null),inviting=ref<ProductTeam|null>(null),members=ref<Member[]>([]),invitations=ref<Invitation[]>([]),tab=ref('members'),creating=ref(false),name=ref(''),error=ref(''),busy=ref(false),deleteConfirm=ref(false)
async function load(){try{teams.value=await productAPI<ProductTeam[]>('/api/teams');if(selected.value){selected.value=teams.value.find(t=>t.id===selected.value?.id)??null;if(selected.value?.myRole==='member')selected.value=null}emit('changed')}catch(e){error.value=(e as Error).message}}
async function details(){if(!selected.value)return;try{const path=`/api/teams/${selected.value.id}`;[members.value,invitations.value]=await Promise.all([productAPI<Member[]>(path+'/members'),productAPI<Invitation[]>(path+'/invitations')])}catch(e){error.value=(e as Error).message}}
async function manage(team:ProductTeam){selected.value=team;name.value=team.name;tab.value='members';deleteConfirm.value=false;members.value=[];invitations.value=[];await details()}
async function action(work:()=>Promise<unknown>){busy.value=true;error.value='';try{await work();await load();if(selected.value)await details()}catch(e){error.value=(e as Error).message}finally{busy.value=false}}
function create(){void action(async()=>{await productAPI('/api/teams',mutation('POST',{name:name.value}));creating.value=false})}
function updateMember(member:Member,role?:string){void action(()=>productAPI(`/api/teams/${selected.value!.id}/members/${member.userId}`,mutation(role?'PATCH':'DELETE',role?{role}:{})))}
function rename(){void action(async()=>{await productAPI(`/api/teams/${selected.value!.id}`,mutation('PATCH',{name:name.value}));selected.value={...selected.value!,name:name.value}})}
function removeTeam(){void action(async()=>{await productAPI(`/api/teams/${selected.value!.id}`,mutation('DELETE'));selected.value=null})}
onMounted(load)
const tabs = [{ value: 'members', label: '成员' }, { value: 'invitations', label: '邀请记录' }]
</script>

<template>
  <Box>
    <Header class="product-toolbar">
      <Button variant="primary" @click="creating = true; name = ''; error = ''"><ProductIcon name="plus" :size="16" />创建团队</Button>
    </Header>
    <Alert v-if="error && !creating && !selected" tone="danger" class="product-error">{{ error }}</Alert>
    <Box v-if="teams.length" class="fastui-table-scroll product-table-wrap">
      <Table>
        <TableHead><TableRow><TableHeader>团队名称</TableHeader><TableHeader>人数</TableHeader><TableHeader>关联项目</TableHeader><TableHeader>我的角色</TableHeader><TableHeader>操作</TableHeader></TableRow></TableHead>
        <TableBody>
          <TableRow v-for="team in teams" :key="team.id">
            <TableCell>{{ team.name }}</TableCell>
            <TableCell>{{ team.memberCount }}</TableCell>
            <TableCell>{{ team.projectCount }}</TableCell>
            <TableCell><Badge>{{ roleLabel(team.myRole) }}</Badge></TableCell>
            <TableCell class="product-row-actions">
              <template v-if="team.myRole !== 'member'">
                <Button variant="quiet" size="sm" @click="inviting = team">邀请</Button>
                <Button variant="secondary" size="sm" @click="manage(team)">管理</Button>
              </template>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Box>
    <EmptyState v-else title="暂无团队" />
  </Box>
  <Modal :open="creating" label="创建团队" @close="creating = false">
    <Form @submit.prevent="create">
      <Header><Heading as="h2">创建团队</Heading><Button variant="icon" aria-label="关闭" @click="creating = false"><ProductIcon name="close" /></Button></Header>
      <ModalBody class="collab-form">
        <Field>团队名称<TextField v-model="name" maxlength="100" /></Field>
        <Alert v-if="error" tone="danger">{{ error }}</Alert>
      </ModalBody>
      <Footer><Button variant="quiet" @click="creating = false">取消</Button><Button type="submit" variant="primary" :disabled="busy || !name.trim()">创建团队</Button></Footer>
    </Form>
  </Modal>
  <Modal :open="Boolean(selected)" label="管理团队" size="lg" @close="selected = null">
    <Header><Heading as="h2">{{ selected?.name }}</Heading><Button variant="icon" aria-label="关闭" @click="selected = null"><ProductIcon name="close" /></Button></Header>
    <ModalBody v-if="selected" class="collab-form">
      <Alert v-if="error" tone="danger">{{ error }}</Alert>
      <Form class="team-rename" @submit.prevent="rename">
        <Field>团队名称<TextField v-model="name" maxlength="100" /></Field>
        <Button type="submit" variant="secondary" :disabled="busy || !name.trim()">重命名</Button>
      </Form>
      <SegmentedControl label="团队管理" :options="tabs" :value="tab" @change="tab = $event" />
      <template v-if="tab === 'members'">
        <EmptyState v-if="!members.length" title="暂无成员" />
        <Box v-for="item in members" :key="item.userId" class="team-member">
          <Avatar :name="item.name || item.email || '成员'" size="sm" />
          <Box class="team-member-identity"><Text as="strong">{{ item.name }}</Text><Text>{{ item.email }}</Text></Box>
          <Box v-if="selected.myRole === 'owner' || item.role === 'member'" class="team-actions">
            <Select :value="item.role" :options="selected.myRole === 'owner' ? [{ value: 'owner', label: '所有者' }, { value: 'admin', label: '管理员' }, { value: 'member', label: '成员' }] : [{ value: 'member', label: '成员' }]" :disabled="busy" :aria-label="'团队角色 ' + item.name" @change="updateMember(item, $event)" />
            <Button variant="quiet" :disabled="busy" @click="updateMember(item)">移除成员</Button>
          </Box>
          <Badge v-else>{{ roleLabel(item.role) }}</Badge>
        </Box>
      </template>
      <InvitationList v-else :items="invitations" @changed="details" />
      <Box v-if="selected.myRole === 'owner'" class="team-danger">
        <Heading as="h3">危险操作</Heading>
        <Button variant="danger" @click="deleteConfirm = !deleteConfirm">删除团队…</Button>
        <Alert v-if="deleteConfirm" tone="warning">删除后，团队项目归入原所有者的个人空间，并设为私有。</Alert>
        <Button v-if="deleteConfirm" variant="danger" :disabled="busy" @click="removeTeam">确认删除团队</Button>
      </Box>
    </ModalBody>
    <Footer><Button variant="primary" @click="selected = null">完成</Button></Footer>
  </Modal>

  <InviteDialog :open="Boolean(inviting)" resource-type="team" :resource-id="inviting?.id || ''" :can-manage="inviting?.myRole === 'owner'" @close="inviting = null" @changed="load" />
</template>

<style scoped>
.team-rename { display:flex; align-items:end; flex-wrap:wrap; gap:10px; }
.team-rename > :first-child { flex:1 1 220px; }
.team-member { display:flex; align-items:center; gap:10px; padding-block:6px; min-width:0; border-bottom:1px solid var(--fastui-border); }
.team-member-identity { flex:1; min-width:0; display:grid; overflow-wrap:anywhere; }
.team-member-identity > :last-child { color:var(--fastui-muted); font-size:12px; }
.team-actions { display:flex; align-items:center; flex-wrap:wrap; gap:6px; }
.team-danger { display:grid; justify-items:start; gap:8px; border-top:1px solid var(--fastui-border); padding-top:12px; }
.team-danger h3 { margin:0; }
</style>
