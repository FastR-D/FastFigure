import { AssistantScopeError } from './assistantScope'
import { layoutContainer, LayoutSpaceError, type LayoutOptions, type LayoutResult } from './layout'
import { routeFigure } from './routing'
import type { FigureDocument } from './model'

function geometry(result: LayoutResult) {
  const {nodes,containers}=result.document
  return JSON.stringify([...nodes,...containers].map(o=>[o.id,o.x,o.y,o.width,o.height]))
}

function alternative(options:LayoutOptions,result:LayoutResult){
  const routes=routeFigure(result.document)
  const blocked=[...routes.values()].filter(r=>r.status==='blocked').length
  const grid=options.mode==='grid',singleRank=result.levels.at(-1)?.groupCount===1
  return {options,result,routes,blocked,
    title:grid?`网格对照 · ${options.columns} 列`:singleRank?(options.direction==='right'?'同层纵排':'同层横排'):options.direction==='right'?'横向流程':'纵向流程',
    detail:grid?'按原图阅读顺序排列，方便比较不同分支。':singleRank?'同一层按原有位置排列，保留已有连接。':'按已有连接分层，方便跟随处理顺序。'}
}

/** Compare native layouts from one immutable graph. No inferred relationships or model calls. */
export function layoutAlternatives(doc:FigureDocument,containerId:string,options:LayoutOptions){
  const flow={...options,mode:'flow' as const}
  const grid={...options,mode:'grid' as const}
  const choices=[{...options},options.mode==='flow'?grid:flow,
    {...flow,direction:options.direction==='right'?'down' as const:'right' as const},
    {...grid,columns:options.columns===2?1:2}]
  const seen=new Set<string>(),alternatives:ReturnType<typeof alternative>[]=[]
  let problem=''
  for(const choice of choices){
    try{
      const result=layoutContainer(doc,containerId,choice),key=geometry(result)
      if(!seen.has(key)){
        seen.add(key)
        alternatives.push(alternative(choice,result))
        if(alternatives.length===2)break
      }
    }catch(error){
      if(!(error instanceof LayoutSpaceError || error instanceof AssistantScopeError))throw error
      if(!problem || error instanceof AssistantScopeError)problem=error.message
    }
  }
  if(!alternatives.length)throw new Error(problem||'当前容器没有可用布局')
  return alternatives
}
