import { describe, expect, it, vi } from 'vitest'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { createExample, parseDocument } from './model.ts'
import { captureReferenceClip, parseClipLibrary, placeReferenceClip, type ReferenceClip } from './referenceClips.ts'
import { defaultReferenceSelection, referenceInputPrompt, referenceUseSource, resolveReferenceNotes, selectedReferenceInputs } from './referenceInputs.ts'
import { referenceSource, wholeImage } from './references.ts'
import { prepareReconstructionImage } from './reconstructionImage.ts'
import { exportPublicationSvg } from './svg.ts'

vi.mock('./reconstructionImage.ts',()=>({prepareReconstructionImage:vi.fn()}))
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aA2QAAAAASUVORK5CYII='
const dataUrl='data:image/png;base64,'+png
const digest=bytesToHex(sha256(Uint8Array.from(atob(png),c=>c.charCodeAt(0))))
const guide={borrow:'Stage spacing',avoid:'Original labels',target:'Decoder'}
const region={x:.25,y:.25,width:.5,height:.5}
const origin={sha256:'a'.repeat(64),fileName:'study.png',region,quality:'preview' as const}
const clip:ReferenceClip={title:'Decoder reference',citation:'Study Fig 2',pixelWidth:1,pixelHeight:1,dataUrl,sha256:digest,clip:{purpose:'layout',guide,origin}}

describe('personal reference clips',()=>{
  it('centers clips on a large stage and in containers beyond the preview pixel limit',()=>{
    const stage={x:0,y:0,width:4096,height:3072}
    expect(placeReferenceClip(clip,stage).placement).toEqual({x:1048,y:536,width:2000,height:2000})
    const inset={x:3024,y:2400,width:760,height:600}
    expect(placeReferenceClip(clip,inset).placement).toEqual({x:3104,y:2400,width:600,height:600})
  })
  it('keeps thin vertical crops inside their target even below one display pixel',()=>{
    const image=placeReferenceClip({...clip,pixelWidth:3,pixelHeight:2000},{x:0,y:0,width:1000,height:620})
    expect(image.placement.width).toBeCloseTo(.93)
    expect(image.placement.height).toBe(620)
  })
  it('saves a bounded crop, without the original bytes, and preserves the exact region and file identity',async()=>{
    const doc=createExample()
    doc.references=[{id:'ref',title:'Paper',citation:'Study Fig 2',fileName:'study.png',sha256:origin.sha256,pixelWidth:200,pixelHeight:100,dataUrl:'data:image/png;base64,SEVMTE8=',placement:{x:10,y:10,width:200,height:100}}]
    vi.mocked(prepareReconstructionImage).mockResolvedValueOnce({referenceSha256:origin.sha256,width:1,height:1,originalWidth:200,originalHeight:100,sourceRect:{x:50,y:25,w:100,h:50},quality:'preview',dataUrl})
    const actual=await captureReferenceClip(doc,'ref',region,clip.title,'layout',guide)
    expect(actual).toEqual(clip)
    expect(prepareReconstructionImage).toHaveBeenCalledWith(doc,expect.objectContaining({region,referenceId:'ref'}))
    expect(JSON.stringify(actual)).not.toContain('SEVMTE8=')
    expect(doc.references).toHaveLength(1)
    await expect(captureReferenceClip(doc,'ref',region,'untitled','style',{...guide,borrow:''})).rejects.toThrow('借鉴')
  })
  it('imports backups atomically and rejects forged dimensions, hash, payload, duplicate and excess records',()=>{
    const parse=(assets:unknown[])=>parseClipLibrary({version:1,assets})
    expect(parse([clip])).toEqual([clip])
    for(const invalid of [[{...clip,sha256:'b'.repeat(64)}],[{...clip,pixelWidth:2}],[{...clip,dataUrl:'https://example.org/img'}],[{...clip,dataUrl:'data:image/png;base64,SEVMTE8='}],[clip,clip],Array(13).fill(clip)])expect(()=>parse(invalid)).toThrow()
  })
  it('reuses a clip with fresh placement, editable instructions, a recorded source and a clean publication export',()=>{
    const doc=createExample(),image=placeReferenceClip(clip,doc.containers[0]!)
    expect(image.id).not.toBe(placeReferenceClip(clip,doc.containers[0]!).id)
    doc.references=[image]
    const selection=defaultReferenceSelection(image)
    expect(selection).toEqual({id:image.id,purpose:'layout',guide})
    expect(selectedReferenceInputs({figure:doc,referenceId:image.id})).toMatchObject([{purpose:'layout',guide}])
    selection.guide!.target='Decoder inset'
    expect(image.clip?.guide.target).toBe('Decoder')
    const inputs=selectedReferenceInputs({figure:doc,referenceInputs:[selection]})
    expect(inputs[0]).toMatchObject({origin,guide:{target:'Decoder inset',avoid:guide.avoid}})
    expect(referenceInputPrompt(inputs)).toContain('Decoder inset')
    expect(referenceInputPrompt(inputs)).not.toContain(png)
    doc.referenceUses=resolveReferenceNotes([{image:1,decision:'use',observation:'Spacing',application:'Decoder inset',uncertainty:''}],inputs)
    expect(referenceUseSource(doc.referenceUses[0]!).image.origin).toEqual(origin)
    expect(referenceSource(image,wholeImage).image?.origin).toEqual(origin)
    expect(parseDocument(JSON.parse(JSON.stringify(doc))).referenceUses).toEqual(doc.referenceUses)
    const svg=exportPublicationSvg(doc)
    for(const secret of [origin.sha256,origin.fileName,guide.avoid,png])expect(svg).not.toContain(secret)
    expect(()=>selectedReferenceInputs({figure:doc,chartData:{},referenceInputs:[{...selection,purpose:'content'}]})).toThrow('数据选图')
  })
})
