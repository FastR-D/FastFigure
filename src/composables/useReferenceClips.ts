import { ref, shallowRef } from 'vue'
import { parseClipLibrary, type ReferenceClip } from '../core/referenceClips'
import { activeUser } from '../product/context'
import { cloudLibrary } from './useCloudLibrary'

/** Load on demand. Do not duplicate paper imagery into localStorage. */
export function createReferenceClips(){
  const assets=shallowRef<ReferenceClip[]>([]),error=ref(''),removed=shallowRef<ReferenceClip>()
  const owner=activeUser.value?.id
  const cloud=cloudLibrary('reference-clips',assets,error,parseClipLibrary,()=>{})
  function persist(next:ReferenceClip[]){
    if(!owner||activeUser.value?.id!==owner)throw new Error('请登录后使用个人参考片段库')
    cloud.assertReady()
    const parsed=parseClipLibrary({version:1,assets:next})
    cloud.persist(parsed)
    assets.value=parsed
  }
  function save(clip:ReferenceClip){
    if(assets.value.some(item=>item.sha256===clip.sha256))throw new Error('此片段已在库中，可在发送时单独调整借鉴要求')
    persist([clip,...assets.value])
  }
  function remove(clip:ReferenceClip){
    persist(assets.value.filter(item=>item.sha256!==clip.sha256))
    removed.value=clip
  }
  function restore(){if(removed.value){save(removed.value);removed.value=undefined}}
  function importBackup(text:string){
    if(text.length>3_600_000)throw new Error('参考片段库备份超过 3.6 MB')
    const entries=parseClipLibrary(JSON.parse(text))
    const fresh=entries.filter(a=>!assets.value.some(b=>b.sha256===a.sha256))
    if(fresh.length)persist([...fresh,...assets.value])
    return fresh.length
  }
  async function reload(){await cloud.reload();removed.value=undefined}
  return {assets,error,removed,save,remove,restore,importBackup,reload,ready:cloud.ready,saving:cloud.saving}
}
