import type {FigureDocument} from './model'
import {allObjects,bounds,descendants,isVisible,rotatedBounds,type Rect} from './geometry'
import {outputFrame} from './outputFrame'
import {measureTextEvidence} from './textGeometry'
import {edgeLabelPosition,routeFigure} from './routing'
export interface ExportOptions {scale?:1|2|3|4;transparent?:boolean;selectedIds?:string[]}
export function exportSelection(doc:FigureDocument,options:ExportOptions={}):{frame:Rect;ids?:Set<string>} {
  if(!options.selectedIds?.length)return{frame:outputFrame(doc)}
  const ids=new Set(options.selectedIds.flatMap(id=>[id,...descendants(doc,id).map(o=>o.id)]))
  for(const e of doc.edges)if(ids.has(e.id)){ids.add(e.source);ids.add(e.target)}
  const objects=allObjects(doc).filter(o=>ids.has(o.id)&&isVisible(doc,o.id)),points:Rect[]=objects.map(rotatedBounds)
  const routes=routeFigure(doc)
  for(const edge of doc.edges)if(ids.has(edge.source)&&ids.has(edge.target)&&isVisible(doc,edge.source)&&isVisible(doc,edge.target)){
    const route=routes.get(edge.id)!;for(const p of route.cubic??route.points)points.push({...p,width:0,height:0})
    if(edge.label){const p=edgeLabelPosition(edge,route),width=measureTextEvidence(edge.label,{size:12,family:doc.style.fontFamily}).width+16;points.push({x:p.x-width/2,y:p.y-12,width,height:24})}
  }
  const box=bounds(points)
  return{ids,frame:{x:box.x-16,y:box.y-16,width:Math.max(1,box.width)+32,height:Math.max(1,box.height)+32}}
}

/** Selections have their own crop, only a full figure has an author-defined physical width. */
export function vectorSize(doc:FigureDocument, frame:Rect, selection=false) {
  const mm=selection?undefined:doc.publication?.widthMm
  return mm
    ? {width:`${mm}mm`,height:`${Number((mm*frame.height/frame.width).toFixed(6))}mm`}
    : {width:frame.width,height:frame.height}
}
