import {describe,expect,it} from 'vitest'
import {clone,createExample,parseDocument} from './model'
import {defaultLayoutOptions,layoutContainer} from './layout'
import {layoutAlternatives} from './layoutAlternatives'

describe('editable layout comparison',()=>{
  it('offers distinct arrangements of the exact same graph and reproduces the selected layout',()=>{
    const doc=createExample(),before=clone(doc)
    const choices=layoutAlternatives(doc,'stage',defaultLayoutOptions)
    expect(choices).toHaveLength(2)
    const positions=choices.map(choice=>choice.result.document.nodes.map(n=>[n.x,n.y]))
    expect(positions[0]).not.toEqual(positions[1])
    for(const choice of choices){
      const next=choice.result.document
      expect(next.nodes.map(({x:_,y:__,...n})=>n)).toEqual(doc.nodes.map(({x:_,y:__,...n})=>n))
      expect(next.edges.map(e=>[e.id,e.source,e.target])).toEqual(doc.edges.map(e=>[e.id,e.source,e.target]))
      expect(layoutContainer(doc,'stage',choice.options).document).toEqual(next)
    }
    expect(doc).toEqual(before)
  })
  it('retains valid alternatives when a different layout would move a locked node',()=>{
    const doc=layoutContainer(createExample(),'stage',defaultLayoutOptions).document
    doc.nodes[0]!.locked=true
    const before=clone(doc)
    const choices=layoutAlternatives(doc,'stage',{...defaultLayoutOptions,mode:'grid'})
    expect(choices).toHaveLength(1)
    expect(choices[0]!.options.mode).toBe('flow')
    expect(choices[0]!.result.document).toEqual(before)
    expect(doc).toEqual(before)
  })
  it('does not duplicate an identical preview or modify a locked layer',()=>{
    const doc=createExample()
    doc.nodes=doc.nodes.slice(0,1);doc.edges=[]
    const choices=layoutAlternatives(parseDocument(doc),'stage',defaultLayoutOptions)
    expect(choices).toHaveLength(1)
    expect(choices[0]!.title).toBe('同层纵排')
    doc.nodes[0]!.locked=true
    expect(()=>layoutAlternatives(doc,'stage',defaultLayoutOptions)).toThrow('锁定')
  })
})
