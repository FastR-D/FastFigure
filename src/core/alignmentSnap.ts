import type {FigureDocument} from './model.ts'
import {allObjects,bounds,descendants,topLevelSelection,isVisible,type Rect} from './geometry.ts'
export interface AlignmentGuide{axis:'x'|'y';position:number;start:number;end:number}
export interface SpacingGuide{axis:'x'|'y';start:number;end:number;position:number;distance:number}
/** Sibling edge/center and equal-gap snapping in drawing units. Grid is opt-in. */
export function snapSelection(doc:FigureDocument,ids:string[],wanted:Rect,tolerance=5,snapToGrid=false){
  const moving=topLevelSelection(doc,ids),parents=new Set(moving.map(o=>o.parentId)),excluded=new Set(moving.flatMap(o=>[o.id,...descendants(doc,o.id).map(c=>c.id)]))
  const guides:AlignmentGuide[]=[],spacingGuides:SpacingGuide[]=[],result={x:wanted.x,y:wanted.y,guides,spacingGuides}
  if(moving.some(o=>'kind'in o&&(o.chart||o.reconstruction||o.textLayout||['path','port'].includes(o.kind))))return result
  const targets=allObjects(doc).filter(o=>!excluded.has(o.id)&&isVisible(doc,o.id)&&parents.has(o.parentId)&&!('kind'in o&&['path','port'].includes(o.kind)))
  for(const axis of ['x','y'] as const){
    const length=axis==='x'?'width':'height',cross=axis==='x'?'y':'x',extent=axis==='x'?'height':'width'
    let nearest:{delta:number;target:Rect;position:number}|undefined
    for(const target of targets)for(const source of [0,.5,1])for(const destination of [0,.5,1]){
      const position=target[axis]+target[length]*destination,delta=position-(wanted[axis]+wanted[length]*source)
      if(Math.abs(delta)<=tolerance&&(!nearest||Math.abs(delta)<Math.abs(nearest.delta)))nearest={delta,target,position}
    }
    let spacing:{delta:number;markers:SpacingGuide[]}|undefined
    const siblings=targets.filter(o=>o[cross]<wanted[cross]+wanted[extent]&&o[cross]+o[extent]>wanted[cross]).sort((a,b)=>a[axis]-b[axis])
    for(let i=0;i<siblings.length-1;i++){
      const a=siblings[i]!,b=siblings[i+1]!,aEnd=a[axis]+a[length],bEnd=b[axis]+b[length],gap=b[axis]-aEnd,position=Math.max(a[cross]+a[extent],b[cross]+b[extent],wanted[cross]+wanted[extent])+12
      if(gap<0)continue
      const middleGap=(gap-wanted[length])/2
      const candidates=[{at:aEnd+middleGap,pairs:[[aEnd,aEnd+middleGap],[aEnd+middleGap+wanted[length],b[axis]]]},
        {at:bEnd+gap,pairs:[[aEnd,b[axis]],[bEnd,bEnd+gap]]},
        {at:a[axis]-gap-wanted[length],pairs:[[a[axis]-gap,a[axis]],[aEnd,b[axis]]]}]
      for(const candidate of candidates){if(candidate.pairs.some(([start,end])=>end!<start!))continue;const delta=candidate.at-wanted[axis];if(Math.abs(delta)<=tolerance&&(!spacing||Math.abs(delta)<Math.abs(spacing.delta)))spacing={delta,markers:candidate.pairs.map(([start,end])=>({axis,start:start!,end:end!,position,distance:end!-start!}))}}
    }
    if(spacing&&(!nearest||Math.abs(spacing.delta)<=Math.abs(nearest.delta))){result[axis]+=spacing.delta;spacingGuides.push(...spacing.markers)}
    else if(nearest){result[axis]+=nearest.delta;guides.push({axis,position:nearest.position,start:Math.min(wanted[cross],nearest.target[cross])-10,end:Math.max(wanted[cross]+wanted[extent],nearest.target[cross]+nearest.target[extent])+10})}
    else if(snapToGrid)result[axis]=Math.round(wanted[axis]/10)*10
  }
  return result
}
export const selectionBounds=(doc:FigureDocument,ids:string[])=>bounds(topLevelSelection(doc,ids))
