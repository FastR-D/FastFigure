import {computed,inject,onBeforeUnmount,onMounted,provide,ref,watch,type InjectionKey} from 'vue'
import {activeAccess,activeProject} from '../product/context'
import {productAPI,projectURL,mutation,ProductAPIError,type CommentThread,type Checkpoint,type Member,type Invitation,type Share,type AccessRequest,type ProjectAccess} from '../product/api'
import type {Editor} from './useEditor'
export interface Peer{clientId:string;userId:string;userName:string;color:string;targetId:string;targetLabel:string;updatedAt:string}
export function createCollaboration(editor:Editor){
 const peers=ref<Peer[]>([]),comments=ref<CommentThread[]>([]),checkpoints=ref<Checkpoint[]>([]),members=ref<Member[]>([]),invitations=ref<Invitation[]>([]),shares=ref<Share[]>([]),requests=ref<AccessRequest[]>([]),error=ref(''),connected=ref(false),unread=ref(0),shareOpen=ref(false),inviteOpen=ref(false)
 const clientId=crypto.randomUUID();let stream:EventSource|undefined,heartbeat:ReturnType<typeof setInterval>|undefined,refreshing=false,again=false,stopped=false
 const target=computed(()=>({id:editor.selectedId.value,label:editor.selectedNode.value?.label||editor.selectedContainer.value?.title||editor.selectedEdge.value?.id||'项目',type:editor.selectedNode.value?'node':editor.selectedEdge.value?'edge':editor.selectedContainer.value?.parentId?'container':'project'}))
 async function refresh(initialAccess?:ProjectAccess){if(refreshing){again=true;return}refreshing=true;try{
  const access=initialAccess??await productAPI<ProjectAccess>(projectURL('/access'));activeAccess.value=access
  if(!access.hasAccess){stream?.close();connected.value=false;error.value='项目权限已变化，请返回面板';return}
  const [c,h,m]=await Promise.all([productAPI<CommentThread[]>(projectURL('/comments')),productAPI<Checkpoint[]>(projectURL('/checkpoints')),productAPI<Member[]>(projectURL('/members'))]);comments.value=c;checkpoints.value=h;members.value=m
  if(access.canInvite){const [i,s,q]=await Promise.all([productAPI<Invitation[]>(projectURL('/invitations')),productAPI<Share[]>(projectURL('/shares')),productAPI<AccessRequest[]>(projectURL('/access-requests'))]);invitations.value=i;shares.value=s;requests.value=q}else{invitations.value=[];shares.value=[];requests.value=[]}
  error.value=''
 }catch(e){error.value=(e as Error).message;if(e instanceof ProductAPIError&&[401,403,404].includes(e.status)&&activeAccess.value){activeAccess.value={...activeAccess.value,hasAccess:false,canRead:false,canWrite:false,canComment:false,canInvite:false,canManage:false,canUseHarness:false};stream?.close();connected.value=false;clearInterval(heartbeat)}}finally{refreshing=false;if(again&&!stopped){again=false;void refresh()}}}
 async function presence(){try{await productAPI(projectURL('/collaboration/presence'),mutation('POST',{clientId,targetId:target.value.id,targetLabel:target.value.label}))}catch(e){error.value=(e as Error).message}}
 async function perform(path:string,method:string,data:unknown={}){try{await productAPI(projectURL(path),mutation(method,data));await refresh();return true}catch(e){error.value=(e as Error).message;return false}}
 function start(){if(!activeProject.value)return;void refresh(activeAccess.value??undefined);void presence();heartbeat=setInterval(()=>{void presence();void refresh()},15000);stream=new EventSource(projectURL('/collaboration/events'))
  stream.addEventListener('connected',()=>{connected.value=true;void refresh();void editor.reloadCloud()})
  stream.addEventListener('presence',event=>{try{peers.value=JSON.parse((event as MessageEvent).data) as Peer[]}catch{error.value='在线状态读取失败'}})
  stream.addEventListener('project.updated',()=>{void editor.reloadCloud();void refresh()})
  for(const name of ['comment.updated','checkpoint.updated'])stream.addEventListener(name,()=>{if(editor.activePanel.value!=='collaboration')unread.value++;void refresh()})
  stream.onerror=()=>{connected.value=false}
 }
 watch(editor.activePanel,p=>{if(p==='collaboration')unread.value=0})
 watch(()=>target.value.id,()=>{if(stream)void presence()})
 onMounted(start);onBeforeUnmount(()=>{stopped=true;stream?.close();clearInterval(heartbeat);if(activeProject.value)void productAPI(projectURL(`/collaboration/presence/${clientId}`),{...mutation('DELETE'),keepalive:true}).catch(()=>{})})
 return{peers,comments,checkpoints,members,invitations,shares,requests,error,connected,unread,shareOpen,inviteOpen,target,refresh:()=>refresh(),perform}
}
export type Collaboration=ReturnType<typeof createCollaboration>
const key:InjectionKey<Collaboration>=Symbol('collaboration')
export function provideCollaboration(editor:Editor){const collab=createCollaboration(editor);provide(key,collab);return collab}
export function useCollaboration(){const collab=inject(key);if(!collab)throw new Error('Collaboration provider missing');return collab}
