import {onBeforeUnmount,ref,watch} from 'vue'
import {colorMode} from '../colorMode'
import {activeUser} from '../product/context'
import {productAPI,mutation} from '../product/api'
import type {ColorMode} from '@fastrd/ui-foundation'
export function useCloudTheme(){
 const error=ref('');let revision=0,ready=false,hydrating=false,running=false,desired:ColorMode|undefined,generation=0
 async function flush(){if(!ready||running)return;running=true;const epoch=generation;try{while(desired&&epoch===generation){const mode=desired;desired=undefined;const row=await productAPI<{revision:number}>('/api/user/records/preferences/color-mode',mutation('PUT',{revision,data:{mode}}));if(epoch===generation)revision=row.revision}error.value=''}catch(e){ready=false;error.value='主题偏好同步失败：'+(e as Error).message}finally{running=false}}
 async function load(){const epoch=++generation;ready=false;desired=undefined;if(!activeUser.value)return;try{const rows=await productAPI<{id:string;revision:number;data:{mode:ColorMode}}[]>('/api/user/records/preferences');if(epoch!==generation)return;const row=rows.find(r=>r.id==='color-mode');revision=row?.revision??0;if(row&&['light','dark','system'].includes(row.data.mode)){hydrating=true;colorMode.setMode(row.data.mode);hydrating=false}ready=true;if(!row&&!desired)desired=colorMode.mode;if(desired)void flush();error.value=''}catch(e){error.value='主题偏好读取失败：'+(e as Error).message}}
 const unsubscribe=colorMode.subscribe(state=>{if(hydrating||!activeUser.value)return;desired=state.mode;void flush()})
 watch(()=>activeUser.value?.id,()=>{void load()},{immediate:true});onBeforeUnmount(()=>{generation++;unsubscribe()})
 return{error,retry:load}
}
