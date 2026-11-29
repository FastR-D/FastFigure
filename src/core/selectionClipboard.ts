import {clone,type FigureDocument,type FigureNode,type FigureContainer,type FigureEdge} from './model'
import {topLevelSelection,descendants,translateGeometry,childrenOf} from './geometry'
import {edgeWaypointPoints,setEdgeWaypointFrame} from './edgeWaypoints'
export interface SelectionClipboard {nodes:FigureNode[];containers:FigureContainer[];edges:FigureEdge[];roots:string[];pins:Record<string,{x:number;y:number}[]>}
export function copyObjects(doc:FigureDocument,ids:string[]):SelectionClipboard {
  const roots=topLevelSelection(doc,ids.flatMap(id=>id==='stage'?childrenOf(doc,id).map(o=>o.id):[id])).filter(o=>o.parentId!==null),selected=new Set(roots.flatMap(o=>[o.id,...descendants(doc,o.id).map(n=>n.id)])),edges=doc.edges.filter(e=>selected.has(e.source)&&selected.has(e.target))
  return clone({nodes:doc.nodes.filter(n=>selected.has(n.id)),containers:doc.containers.filter(c=>selected.has(c.id)),edges,roots:roots.map(o=>o.id),pins:Object.fromEntries(edges.filter(e=>e.manualRoute).map(e=>[e.id,edgeWaypointPoints(doc,e)]))})
}
export function pasteObjects(doc:FigureDocument,clipboard:SelectionClipboard,offset={x:20,y:20}):string[] {
  const data=clone(clipboard),mapping=new Map([...data.nodes,...data.containers,...data.edges].map(o=>[o.id,`copy-${crypto.randomUUID()}`]))
  const refKeys=new Set(['id','parentId','source','target','nodeId','interfaceFor','containerId'])
  function remap(value:unknown,key=''):unknown {
    if(typeof value==='string')return refKeys.has(key)?mapping.get(value)??value:value
    if(Array.isArray(value))return value.map(v=>remap(v,key))
    if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,remap(v,k)]))
    return value
  }
  const nodes=remap(data.nodes) as FigureNode[],containers=remap(data.containers) as FigureContainer[],edges=remap(data.edges) as FigureEdge[]
  for(const o of [...nodes,...containers]){
    translateGeometry(o,offset.x,offset.y)
    if(!doc.containers.some(c=>c.id===o.parentId)&&!containers.some(c=>c.id===o.parentId))o.parentId='stage'
    if('parametric'in o&&o.parametric)o.parametric.objects=Object.fromEntries(Object.entries(o.parametric.objects).map(([k,id])=>[k,mapping.get(id)??id]))
    if('path'in o&&o.path)for(const key of ['start','end'] as const){const binding=o.path[key];if(binding&&!nodes.some(n=>n.id===binding.nodeId))delete o.path[key]}
  }
  doc.containers.push(...containers);doc.nodes.push(...nodes);doc.edges.push(...edges)
  data.edges.forEach((old,i)=>{if(old.manualRoute)setEdgeWaypointFrame(doc,edges[i]!,data.pins[old.id]!.map(p=>({x:p.x+offset.x,y:p.y+offset.y})),old.manualRoute.direction)})
  return data.roots.map(id=>mapping.get(id)!)
}
