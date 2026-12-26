import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { z } from 'zod'
import { rasterDimensions } from '../generation/raster.ts'
import type { Rect } from './geometry.ts'
import { evidenceRegionSchema, referenceImageSchema, type EvidenceRegion, type FigureDocument } from './model.ts'
import { clipInfoSchema, type ReferenceGuide, type ReferencePurpose } from './referenceInputs.ts'
import { fitReference } from './references.ts'
import { prepareReconstructionImage } from './reconstructionImage.ts'

const {title,citation,pixelWidth,pixelHeight,dataUrl,sha256:digest}=referenceImageSchema.shape
const clipSchema=z.object({title,citation,pixelWidth,pixelHeight,dataUrl,sha256:digest,clip:clipInfoSchema}).strict()
export type ReferenceClip=z.infer<typeof clipSchema>
const librarySchema=z.object({version:z.literal(1),assets:z.array(clipSchema).max(12)}).strict()

function fingerprint(dataUrl:string){
  return bytesToHex(sha256(Uint8Array.from(atob(dataUrl.split(',')[1]!),c=>c.charCodeAt(0))))
}

export function parseClipLibrary(value:unknown) {
  const parsed=librarySchema.safeParse(value)
  if(!parsed.success)throw new Error('参考片段库格式无效或超过 12 张')
  if(new TextEncoder().encode(JSON.stringify(parsed.data)).length>3_600_000)throw new Error('参考片段库超过 3.6 MB，请先移除部分片段')
  const {assets}=parsed.data
  if(new Set(assets.map(a=>a.sha256)).size!==assets.length)throw new Error('参考片段重复')
  for(const asset of assets){
    const size=rasterDimensions(asset.dataUrl)
    if(asset.pixelWidth!==size.width||asset.pixelHeight!==size.height||asset.sha256!==fingerprint(asset.dataUrl)){
      throw new Error('参考片段的实际尺寸或指纹与记录不一致')
    }
  }
  return assets
}

/** A personal clip carries only cropped pixels. Keep source attribution separate from the crop digest. */
export async function captureReferenceClip(doc:FigureDocument,id:string,region:EvidenceRegion,name:string,purpose:ReferencePurpose,guide:ReferenceGuide):Promise<ReferenceClip>{
  const ref=doc.references.find(r=>r.id===id)
  if(!ref)throw new Error('参考图已移除')
  if(ref.generated)throw new Error('请用 AI 草稿包保留生成记录')
  if(ref.clip)throw new Error('该图片已经是参考片段，请从原图重新框选')
  if(!name.trim())throw new Error('请填写片段名称')
  if(!guide.borrow.trim())throw new Error('请填写希望借鉴的特征')
  const area=evidenceRegionSchema.parse(region)
  const crop=await prepareReconstructionImage(doc,{kind:'reconstruct',referenceId:id,region:area,destination:'new',parentId:'stage'})
  const origin={sha256:ref.sha256,fileName:ref.fileName,region:area,quality:crop.quality}
  return clipSchema.parse({title:name,citation:ref.citation||ref.fileName,pixelWidth:crop.width,pixelHeight:crop.height,
    dataUrl:crop.dataUrl,sha256:fingerprint(crop.dataUrl),clip:{origin,guide,purpose}})
}

export function placeReferenceClip(asset:ReferenceClip,area:Rect){
  const extension=asset.dataUrl.split(';')[0]!.slice('data:image/'.length)
  const size=Math.min(1,2000/Math.max(area.width,area.height))
  const placement=fitReference(asset,{...area,width:area.width*size,height:area.height*size})
  return referenceImageSchema.parse({...asset,id:`ref-${crypto.randomUUID()}`,fileName:`clip-${asset.sha256.slice(0,12)}.${extension}`,placement})
}
