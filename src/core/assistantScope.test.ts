import { describe, expect, it } from 'vitest'
import { assertAssistantEdit, validEditSelection } from './assistantScope.ts'
import { applyFigurePatch, figurePatchKey } from './figurePatch.ts'
import { FigurePatchStream } from './figurePatchStream.ts'
import { harnessPrompt, harnessRunInputSchema, parseHarnessResponse } from './harness.ts'
import { clone, createBlank, createExample, type FigureDocument } from './model.ts'

const change=(id:string)=>({op:'update-node',id,changes:{label:'Revised'}})
function patch(doc:FigureDocument,operations:unknown[],ids?:string[]){
  return applyFigurePatch(doc,{base:figurePatchKey(doc),operations},undefined,ids)
}
function nested(){
  return patch(createBlank(),[
    {op:'add-container',container:{id:'panel',title:'Encoder branch',width:680,height:370}},
    {op:'add-node',node:{id:'a',label:'Input',parentId:'panel'}},
    {op:'add-node',node:{id:'b',label:'Output',parentId:'panel'}},
    {op:'connect',edge:{id:'link',source:'a',target:'b'}},
  ])
}

describe('assistant edit boundaries',()=>{
  it('validates explicit ids, distinguishes a hint and sends the same scope to the model',()=>{
    const figure=createExample()
    const request={sessionId:'868201df-df6f-44b4-9be4-80a6a39de380',content:'edit',figure,catalogue:[],selectedIds:['input'],selectionOnly:true}
    expect(harnessPrompt(harnessRunInputSchema.parse(request))).toContain('仅改选区 ["input"]')
    expect(harnessPrompt({...request,selectionOnly:false})).not.toContain('仅改选区')
    for(const selectedIds of [[],['stage'],['lost'],['input','input']])expect(harnessRunInputSchema.safeParse({...request,selectedIds}).success).toBe(false)
    expect(harnessRunInputSchema.safeParse({...request,intent:'plan'}).success).toBe(false)
    figure.nodes[0]!.locked=true
    expect(harnessRunInputSchema.safeParse(request).success).toBe(false)
    expect(harnessPrompt({...request,selectionOnly:false})).toContain('锁定对象 ["input"]')
  })
  it('admits a local edit and rejects changed neighbors, global settings and reordered layers',()=>{
    const doc=createExample(),before=clone(doc),ids=['encoder']
    expect(patch(doc,[change('encoder')],ids).nodes[1]!.label).toBe('Revised')
    expect(()=>patch(doc,[change('encoder'),change('input')],ids)).toThrow('选区外')
    expect(()=>patch(doc,[{op:'reset',title:'Replaced'}],ids)).toThrow('全局')
    const next=clone(doc)
    next.nodes.reverse()
    expect(()=>assertAssistantEdit(doc,next,ids)).toThrow('图层顺序')
    next.nodes.reverse()
    next.nodes[1]!.label='Revised'
    expect(parseHarnessResponse(JSON.stringify({message:'Done',figure:next}),doc,[],[],undefined,false,undefined,ids).figure?.nodes[1]!.label).toBe('Revised')
    next.nodes[0]!.visible=false
    expect(()=>parseHarnessResponse(JSON.stringify({message:'Done',figure:next}),doc,[],[],undefined,false,undefined,ids)).toThrow('选区外')
    expect(doc).toEqual(before)
  })
  it('keeps a legacy project folder when absent from a full response and rejects a scoped rename',()=>{
    const original=createExample(),candidate=clone(original)
    original.folder='Methods'
    candidate.nodes[1]!.label='Revised'
    const propose=()=>parseHarnessResponse(JSON.stringify({message:'Done',figure:candidate}),original,[],[],undefined,false,undefined,['encoder'])
    expect(propose().figure?.folder).toBe('Methods')
    candidate.folder='Other'
    expect(propose).toThrow('全局')
  })
  it('permits child additions and internal links, prevents escaping a parent or rewiring a boundary',()=>{
    const doc=nested()
    const updated=patch(doc,[{op:'add-node',node:{id:'c',parentId:'panel',label:'Projection'}},{op:'connect',edge:{id:'bc',source:'b',target:'c'}}],['panel'])
    expect(updated.edges).toHaveLength(2)
    const label={op:'update-edge',id:'link',changes:{label:'Input state'}}
    expect(patch(doc,[label],['link']).edges[0]!.label).toBe('Input state')
    expect(()=>patch(doc,[label],['a'])).toThrow('选区外')
    expect(()=>patch(doc,[{op:'add-node',node:{id:'c',label:'Elsewhere'}}],['panel'])).toThrow('选区外')
    const moved=clone(doc);moved.nodes[0]!.parentId='stage'
    expect(()=>assertAssistantEdit(doc,moved,['panel'])).toThrow('选区外')
  })
  it('protects both previous and new endpoints of bound paths just like semantic connections',()=>{
    const path={arrow:'none',points:[{x:0,y:0},{x:1,y:1}]}
    const free=patch(createExample(),[{op:'add-node',node:{id:'leader',kind:'path',x:250,y:430,width:30,height:30,path}}])
    const attach={op:'update-node',id:'leader',changes:{path:{...path,end:{nodeId:'input',x:.5,y:.5}}}}
    const remove={op:'remove',ids:['leader']}
    expect(()=>patch(free,[attach],['leader'])).toThrow('选区外')
    const attached=patch(free,[attach],['input','leader'])
    expect(()=>patch(attached,[remove],['leader'])).toThrow('选区外')
    expect(patch(attached,[remove],['input','leader']).nodes).toEqual(createExample().nodes)
    attached.nodes[0]!.locked=true
    expect(validEditSelection(attached,['e1'])).toBe(false)
    expect(validEditSelection(attached,['leader'])).toBe(false)
    expect(()=>patch(attached,[remove])).toThrow('锁定')
    free.nodes[0]!.locked=true
    expect(()=>patch(free,[attach])).toThrow('锁定')
  })
  it('guards locked descendants, ancestors, connections and implicit effects even without a selection',()=>{
    const doc=nested()
    doc.nodes[0]!.locked=true
    expect(patch(doc,[change('b')]).nodes[1]!.label).toBe('Revised')
    for(const op of [change('a'),{op:'update-container',id:'panel',changes:{title:'Changed'}},{op:'update-edge',id:'link',changes:{label:'Changed'}}])expect(()=>patch(doc,[op])).toThrow('锁定')
    const unlock=clone(doc);delete unlock.nodes[0]!.locked
    expect(()=>assertAssistantEdit(doc,unlock)).toThrow('锁定')
    doc.containers[1]!.locked=true
    expect(()=>patch(doc,[change('b')])).toThrow('锁定')
    expect(()=>patch(doc,[{op:'add-node',node:{id:'c',parentId:'panel',label:'Hidden edit'}}])).toThrow('锁定')
  })
  it('leaves all non-target objects untouched across three successive revisions',()=>{
    let doc=createExample()
    doc.nodes.find(n=>n.id==='retriever')!.locked=true
    const outside=(d:FigureDocument)=>({...d,nodes:d.nodes.filter(n=>n.id!=='encoder')})
    const baseline=clone(outside(doc))
    for(const label of ['Encoder A','Encoder B','Revised encoder']){
      doc=patch(doc,[{op:'update-node',id:'encoder',changes:{label}}],['encoder'])
      expect(doc.nodes.find(n=>n.id==='encoder')!.label).toBe(label)
      expect(outside(doc)).toEqual(baseline)
    }
  })
  it('never exposes an out-of-scope batch as a streaming preview',()=>{
    const doc=createExample(),stream=new FigurePatchStream(doc,undefined,['input'])
    const push=(value:unknown)=>stream.push(JSON.stringify(value)+'\n')
    push({type:'start',protocol:'fastfigure.patch.v1',base:figurePatchKey(doc)})
    push({type:'patch',seq:1,operations:[change('input')]})
    const accepted=clone(stream.preview)
    expect(()=>push({type:'patch',seq:2,operations:[change('encoder')]})).toThrow('选区外')
    expect(stream.preview).toEqual(accepted)
    expect(stream.revision).toBe(1)
    expect(doc).toEqual(createExample())
  })
})
