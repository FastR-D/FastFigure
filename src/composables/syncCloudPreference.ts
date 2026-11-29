import {getCurrentScope,onScopeDispose,watch,type Ref} from 'vue'
import {activeUser} from '../product/context'
import {productAPI,mutation} from '../product/api'
// Used by form/settings models which already have optional scoped warm caches.
export function syncCloudPreference<T>(id:string,read:()=>T,apply:(data:T)=>void,error:Ref<string>){
 const user=activeUser.value?.id;if(!user)return
 let ready=false,hydrating=false,disposed=false,revision=0,pending=false,running=false,timer:ReturnType<typeof setTimeout>|undefined
 const valid=()=>!disposed&&activeUser.value?.id===user
 async function save(){if(!ready||running||!valid())return;running=true;try{while(pending&&valid()){pending=false;const result=await productAPI<{revision:number}>(`/api/user/records/preferences/${encodeURIComponent(id)}`,mutation('PUT',{revision,data:read()}));revision=result.revision}}catch(e){ready=false;error.value='偏好同步失败，请重新打开项目：'+(e as Error).message}finally{running=false}}
 watch(read,()=>{if(hydrating)return;pending=true;clearTimeout(timer);timer=setTimeout(()=>{void save()},500)},{deep:true})
 void productAPI<{id:string;revision:number;data:T}[]>('/api/user/records/preferences').then(rows=>{if(!valid())return;const row=rows.find(r=>r.id===id);if(row){revision=row.revision;if(!pending){hydrating=true;apply(row.data);hydrating=false}}ready=true;if(!row||pending){pending=true;void save()}}).catch(e=>{if(valid())error.value='偏好读取失败：'+(e as Error).message})
 if(getCurrentScope())onScopeDispose(()=>{disposed=true;clearTimeout(timer)})
}
