import {cloudLibrary} from './useCloudLibrary'
import {activeUser} from '../product/context'
import {privateCache} from '../core/privateCache'
import {ref} from 'vue'
import {z} from 'zod'
import {styleAssetSchema,type StyleAsset} from '../core/styleAssetContract'
export const STYLE_LIBRARY_KEY='fastfigure.styles.v1'
const schema=z.object({version:z.literal(1),assets:z.array(styleAssetSchema).max(50)}).strict().superRefine((v,ctx)=>{if(new Set(v.assets.map(a=>a.id)).size!==v.assets.length)ctx.addIssue({code:'custom',message:'风格素材 ID 重复'})})
export function createStyleLibrary(){
  const cache = privateCache(STYLE_LIBRARY_KEY, 'user')
  const assets=ref<StyleAsset[]>([]),error=ref(''),deleted=ref<StyleAsset|null>(null)
  try{const text=cache.read();if(text){if(text.length>600_000)throw new Error('风格库过大');assets.value=schema.parse(JSON.parse(text)).assets}}catch{error.value='风格缓存读取失败，正在尝试云端恢复。'}
  const cloud=cloudLibrary('styles',assets,error,value=>schema.parse(value).assets,next=>cache.write(JSON.stringify({version:1,assets:next})))
  function persist(next:StyleAsset[]){cloud.assertReady();const parsed=schema.parse({version:1,assets:next}),text=JSON.stringify(parsed);if(text.length>600_000)throw new Error('风格库已满，请备份并移除部分素材');try{cache.write(text)}catch{if(!activeUser.value)throw new Error('风格存储不可用，请重新登录')}assets.value=parsed.assets;error.value='';cloud.persist(parsed.assets)}
  function save(input:StyleAsset){const asset=styleAssetSchema.parse(input);persist([...assets.value.filter(a=>a.id!==asset.id),asset]);return asset}
  function importFile(text:string){if(text.length>60_000)throw new Error('风格文件最多 60 KB');const asset=styleAssetSchema.parse(JSON.parse(text));if(assets.value.some(a=>a.id===asset.id)){asset.id=`style-${crypto.randomUUID()}`;const base=asset.name.slice(0,86);let i=2;while(assets.value.some(a=>a.name===`${base}（副本 ${i}）`))i++;asset.name=`${base}（副本 ${i}）`;asset.createdAt=asset.updatedAt=new Date().toISOString()}return save(asset)}
  function remove(id:string){const asset=assets.value.find(a=>a.id===id);if(!asset)return;persist(assets.value.filter(a=>a.id!==id));deleted.value=structuredClone(JSON.parse(JSON.stringify(asset))) as StyleAsset}
  function restore(){if(deleted.value){save(deleted.value);deleted.value=null}}
  return{cloudReady:cloud.ready,reloadCloud:cloud.reload,assets,error,deleted,save,importFile,remove,restore}
}
