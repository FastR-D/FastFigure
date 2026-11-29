import {onMounted,ref} from 'vue'
import {activeUser} from '../product/context'
import {productAPI,mutation} from '../product/api'
import {privateCache} from '../core/privateCache'
export function useCloudPreference(id:string,fallback:number,normalize:(value:number)=>number){
 const cache=privateCache('fastfigure.preference.'+id,'user'),value=ref(fallback),error=ref('')
 try{const stored=cache.read();if(stored!==null&&Number.isFinite(Number(stored)))value.value=normalize(Number(stored))}catch{/* Optional warm cache. */}
 let revision=0,ready=false,running=false,pending=false
 async function persist(){try{cache.write(String(value.value))}catch{/* Optional warm cache. */}pending=true;if(!ready||running)return;running=true;try{while(pending){pending=false;const result=await productAPI<{revision:number}>(`/api/user/records/preferences/${id}`,mutation('PUT',{revision,data:{value:value.value}}));revision=result.revision}error.value=''}catch(e){error.value=(e as Error).message;ready=false}finally{running=false}}
 onMounted(async()=>{if(!activeUser.value)return;try{const rows=await productAPI<{id:string;revision:number;data:{value:number}}[]>('/api/user/records/preferences');const item=rows.find(r=>r.id===id);if(item){revision=item.revision;if(!pending&&Number.isFinite(item.data.value))value.value=normalize(item.data.value)}ready=true;if(pending||!item)void persist()}catch(e){error.value=(e as Error).message}})
 return{value,persist,error}
}
