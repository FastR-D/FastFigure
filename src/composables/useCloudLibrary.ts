import {ref,type Ref} from 'vue'
import {activeUser} from '../product/context'
import {productAPI,mutation} from '../product/api'

// A collection is one optimistic-lock record: multi-item imports/deletions are atomic.
// Once initialized, the cloud snapshot is authoritative; stale caches never resurrect deletions.
export function cloudLibrary<T>(kind:'components'|'styles'|'reference-clips',assets:Ref<T[]>,error:Ref<string>,parse:(value:unknown)=>T[],cache:(assets:T[])=>void){
 const user=activeUser.value?.id,ready=ref(!user)
 const saving=ref(false)
 let revision=0,desired:T[]|undefined,conflicted=false
 let canMigrate=kind!=='reference-clips'
 const path=`/api/user/records/${kind}/collection`
 const identity=()=>activeUser.value?.id===user
 async function hydrate(){if(!user||!identity())return;ready.value=false;try{
  const rows=await productAPI<{id:string;revision:number;data:unknown}[]>(`/api/user/records/${kind}`)
  if(!identity())return
  const record=rows.find(r=>r.id==='collection')
  if(!record&&canMigrate&&assets.value.length){
   const next=await productAPI<{revision:number}>(path,mutation('PUT',{revision:0,data:{version:1,assets:assets.value}}))
   if(!identity())return
   revision=next.revision
  }else{
   assets.value=record?parse(record.data):[]
   revision=record?.revision??0
   try{cache(assets.value)}catch{/* Optional warm cache. */}
  }
  canMigrate=false;conflicted=false;ready.value=true;error.value=''
 }catch(e){error.value='云端素材库读取失败：'+(e as Error).message}}
 async function flush(){if(saving.value||!ready.value||conflicted||!identity())return;saving.value=true
  try{while(desired&&identity()){const snapshot=desired;desired=undefined;try{const next=await productAPI<{revision:number}>(path,mutation('PUT',{revision,data:{version:1,assets:snapshot}}));revision=next.revision;error.value=''}catch(e){desired??=snapshot;conflicted=true;error.value='素材同步失败，当前草稿已保留。请导出备份后重新加载云端素材库：'+(e as Error).message;break}}}finally{saving.value=false}}
 function assertReady(){if(user&&!ready.value)throw new Error('云端素材库尚未加载，请重试后编辑');if(conflicted)throw new Error('素材库同步冲突，请导出备份后重新加载')}
 function persist(next:T[]){if(!user)return;assertReady();desired=JSON.parse(JSON.stringify(next)) as T[];void flush()}
 async function reload(){if(saving.value)return;desired=undefined;await hydrate()}
 if(user)void hydrate()
 return{ready,saving,persist,assertReady,reload}
}
