import {identity,multiply,parseTransform,transform,type Affine} from './affine.ts'
import {checkFigureText} from './figureTextCheck.ts'
import {ancestors,bounds,contains,rotatedBounds,type Rect} from './geometry.ts'
import type {FigureDocument,FigureNode,TextStyle} from './model.ts'
import {outputFrame} from './outputFrame.ts'
import {isPaperStyle} from './paperStyle.ts'
import {pathSegments} from './paths.ts'
import {checkPublication} from './publication.ts'
import type {PublicationSettings} from './publicationContract.ts'
import {routeFigure,segmentHitsRect,segmentsCross,type EdgeRoute,type Point,type StrokeBarrier} from './routing.ts'
import {createScene,type SvgElement} from './svg.ts'
import {auditSeverity,type SvgAuditCode,type SvgAuditIssue,type SvgAuditReport} from './svgAuditContract.ts'
import {parseSvgPath} from './svgPath.ts'
import {measureTextEvidence,textBox} from './textGeometry.ts'

type Color=string|{r:number;g:number;b:number}
function linearRgb(color:Color){
  if(typeof color==='string'){
    const hex=color.replace(/^#/,'')
    const full=hex.length===3?[...hex].map(c=>c+c).join(''):hex
    if(!/^[0-9a-f]{6}$/i.test(full))throw new Error('需要十六进制 RGB 颜色')
    const value=parseInt(full,16)
    color={r:value>>16,g:(value>>8)&255,b:value&255}
  }
  const linear=(n:number)=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4
  const r=linear(color.r/255),g=linear(color.g/255),b=linear(color.b/255)
  return {r,g,b,y:.2126729*r+.7151522*g+.072175*b}
}

/** sRGB (0–255), D65 white. */
export function rgbToLab(color:Color){
  const {r,g,b,y}=linearRgb(color)
  const f=(v:number)=>v>(6/29)**3?Math.cbrt(v):v*841/108+4/29
  const fx=f((.4124564*r+.3575761*g+.1804375*b)/.95047),fy=f(y),fz=f((.0193339*r+.119192*g+.9503041*b)/1.08883)
  return {L:116*fy-16,a:500*(fx-fy),b:200*(fy-fz)}
}

export function luminanceGrayHex(color:Color){
  if(typeof color==='string'&&!/^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color))return color
  const {y}=linearRgb(color)
  const gray=Math.round(255*(y<=.0031308?12.92*y:1.055*y**(1/2.4)-.055))
  return '#'+gray.toString(16).padStart(2,'0').repeat(3)
}

interface Swatch {id:string;fill:string;stroke:string}
function contrast(swatches:Swatch[]){
  const groups=new Map<string,Swatch>()
  for(const s of swatches){
    const key=s.fill+'|'+s.stroke
    if(!groups.has(key))groups.set(key,s)
  }
  const lab=(color:string)=>color==='none'?undefined:rgbToLab(color)
  const colors=[...groups.values()].map(s=>({...s,outline:lab(s.stroke),surface:lab(s.fill)}))
  const ambiguousPairs:{elementId:string;relatedId:string;strokeDeltaL:number;fillDeltaL:number}[]=[]
  type Lab=ReturnType<typeof lab>
  function distinct(a:Lab,b:Lab){
    return a&&b&&Math.hypot(a.a,a.b)>18&&Math.hypot(b.a,b.b)>18&&Math.hypot(a.a-b.a,a.b-b.b)>10
  }
  const gap=(a:Lab,b:Lab)=>a&&b?Math.abs(a.L-b.L):0
  for(const [i,a] of colors.entries())for(const b of colors.slice(i+1)){
    if(!distinct(a.outline,b.outline)&&!distinct(a.surface,b.surface))continue
    const strokeDeltaL=gap(a.outline,b.outline),fillDeltaL=gap(a.surface,b.surface)
    if(strokeDeltaL<7.5&&fillDeltaL<4)ambiguousPairs.push({elementId:a.id,relatedId:b.id,strokeDeltaL,fillDeltaL})
  }
  return {colors,ambiguousPairs}
}
export function grayscaleContrastSummary(doc:FigureDocument){
  return contrast(readScene(doc,createScene(doc)).swatches)
}

const right=(r:Rect)=>r.x+r.width
const bottom=(r:Rect)=>r.y+r.height
function overlaps(a:Rect,b:Rect,tolerance=0){
  return Math.min(right(a),right(b))-Math.max(a.x,b.x)>tolerance&&Math.min(bottom(a),bottom(b))-Math.max(a.y,b.y)>tolerance
}
const pointBounds=(points:Point[])=>bounds(points.map(({x,y})=>({x,y,width:0,height:0})))
const hits=(segments:StrokeBarrier[],r:Rect)=>segments.some(({a,b})=>segmentHitsRect(a,b,r))
type Attrs=NonNullable<SvgElement['attrs']>
interface InkText {id:string;box:Rect;baseline:number;content:string;field:string}
function measureLine(content:string,attrs:Attrs,m:Affine){
  const baseline=transform({x:Number(attrs.x??0),y:Number(attrs.y??0)},m)
  const style:TextStyle={
    size:Number(attrs['font-size']??16),align:attrs['text-anchor']==='middle'?'center':attrs['text-anchor']==='end'?'right':'left',
    italic:attrs['font-style']==='italic',weight:attrs['font-weight']==='bold'?700:Number(attrs['font-weight'])||400,
    letterSpacing:Number(attrs['letter-spacing']??0),
  }
  const {x,y,width,height}=textBox(content,style,baseline,[m[0],m[1],m[2],m[3]],
    (label,s)=>measureTextEvidence(label,s,attrs['font-family']?.toString()),
    attrs['dominant-baseline'] as NonNullable<FigureNode['textLayout']>['baseline'])
  return {box:{x,y,width,height},baseline:baseline.y}
}

function rectangleOutline(r:Rect,m:Affine=identity){
  const x=r.x,y=r.y,w=right(r),h=bottom(r)
  return pathSegments([{x,y},{x:w,y},{x:w,y:h},{x,y:h},{x,y}].map(p=>transform(p,m)))
}

function shapeGeometry(tag:string,a:Attrs,m:Affine,fallback:Rect){
  const n=(key:string)=>Number(a[key]??0)
  if(tag==='path'){
    // Imported paths have an anchor limit. Rough paths can exceed it.
    try{
      const segments=pathSegments(parseSvgPath(String(a.d),m))
      if(segments.length)return {box:pointBounds(segments.flatMap(s=>[s.a,s.b])),outline:segments}
    }catch{return {box:fallback,outline:rectangleOutline(fallback)}}
  }
  if(tag==='ellipse'||tag==='circle'){
    const {x,y}=transform({x:n('cx'),y:n('cy')},m),rx=n('rx')||n('r'),ry=n('ry')||n('r')
    const w=Math.hypot(rx*m[0],ry*m[2]),h=Math.hypot(rx*m[1],ry*m[3])
    const outline=pathSegments(Array.from({length:49},(_,i)=>{
      const angle=i*Math.PI/24
      return transform({x:n('cx')+rx*Math.cos(angle),y:n('cy')+ry*Math.sin(angle)},m)
    }))
    return {box:{x:x-w,y:y-h,width:2*w,height:2*h},outline}
  }
  if(tag==='rect'||tag==='image'){
    const outline=rectangleOutline({x:n('x'),y:n('y'),width:n('width'),height:n('height')},m)
    return {box:pointBounds(outline.map(s=>s.a)),outline}
  }
  if(tag==='line'){
    const points=[transform({x:n('x1'),y:n('y1')},m),transform({x:n('x2'),y:n('y2')},m)]
    return {box:pointBounds(points),outline:pathSegments(points)}
  }
  return {box:fallback,outline:rectangleOutline(fallback)}
}

/** Collect only painted primitives. The renderer already resolves hidden layers and paper roles. */
function readScene(doc:FigureDocument,scene:SvgElement[]){
  const objects=new Map([...doc.nodes,...doc.containers].map(o=>[o.id,o]))
  const boxes=new Map<string,Rect>(),labels=new Map<string,Rect>(),edgeIds=new Set<string>(),borders=new Map<string,StrokeBarrier[]>()
  const outlines=new Map<string,StrokeBarrier[]>()
  const texts:InkText[]=[],paints=new Map<string,Swatch>()
  function include(id:string,r:Rect){
    const prev=boxes.get(id)
    boxes.set(id,prev?bounds([prev,r]):r)
  }
  function visit(el:SvgElement|string,parent:Affine,id:string,paint:Attrs,label=false){
    if(typeof el==='string'||['defs','marker','metadata','title','desc','clipPath'].includes(el.tag))return
    const a=el.attrs??{}
    if(Number(a.opacity??1)<=0||a.display==='none'||a.visibility==='hidden')return
    const m=a.transform?multiply(parent,parseTransform(String(a.transform))):parent
    const attrs={...paint,...a}
    id=String(a['data-object-id']??a['data-container-id']??a['data-edge-id']??a['data-edge-label']??a['data-edge-junction']??id)
    label||=a['data-edge-label']!==undefined
    const fill=Number(attrs['fill-opacity']??1)>0?String(attrs.fill??'#000000'):'none'
    const stroke=Number(attrs['stroke-opacity']??1)>0&&Number(attrs['stroke-width']??1)>0?String(attrs.stroke??'none'):'none'
    const object=objects.get(id)
    if(fill!=='none'||stroke!=='none'||el.tag==='image'){
      if(a['data-edge-id']!==undefined)edgeIds.add(id)
      else if(el.tag==='text'){
        const content=el.children?.filter(child=>typeof child==='string').join('')??''
        if(content.trim()){
          const line=measureLine(content,attrs,m)
          texts.push({id,content,...line,field:String(a['data-edit-field']??'')})
          if(object&&!label)include(id,line.box)
        }
      }else if(label&&el.tag==='rect')labels.set(id,shapeGeometry(el.tag,a,m,outputFrame(doc)).box)
      else if(object&&['rect','ellipse','circle','image','path','line','polygon','polyline'].includes(el.tag)){
        const {box,outline}=shapeGeometry(el.tag,a,m,rotatedBounds(object))
        include(id,box)
        if(!('kind' in object)&&stroke!=='none'&&!a['data-title-tab']){
          if(!borders.has(id))borders.set(id,[])
          borders.get(id)!.push(...outline)
        }
        if('kind' in object&&object.kind!=='path'){
          if(!outlines.has(id))outlines.set(id,[])
          outlines.get(id)!.push(...outline)
        }
        if(box.width>=object.width*.6&&box.height>=object.height*.6&&!a['data-title-tab']){
          const solid=(s:string)=>/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(s)?s.toLowerCase():'none'
          const old=paints.get(id)
          paints.set(id,{id,fill:old?.fill&&old.fill!=='none'?old.fill:solid(fill),stroke:old?.stroke&&old.stroke!=='none'?old.stroke:solid(stroke)})
        }
      }
    }
    for(const child of el.children??[])visit(child,m,id,attrs,label)
  }
  for(const el of scene)visit(el,identity,'stage',{})
  return {boxes,labels,edgeIds,borders,outlines,texts,swatches:[...paints.values()]}
}

type AddIssue=(code:SvgAuditCode,id:string,message:string,hint:string,region?:Rect,related?:string)=>void
type Scene=ReturnType<typeof readScene>
interface Peer {id:string;parentId:string;box:Rect;kind:string}
const near=(d:number,max=12)=>d>1&&d<max

function checkPeers(peers:Peer[],add:AddIssue){
  for(const [i,a] of peers.entries())for(const b of peers.slice(i+1)){
    if(a.parentId!==b.parentId)continue
    const p=a.box,q=b.box
    if(overlaps(p,q,1)){
      const nested=(contains(p,q)||contains(q,p))&&Math.max(p.width*p.height,q.width*q.height)>1.1*Math.min(p.width*p.height,q.width*q.height)
      if(!nested)add('shape_overlap',a.id,'同层节点相互遮挡。','移开节点，或将嵌套内容放入容器。',bounds([p,q]),b.id)
      continue
    }
    const gapX=Math.max(p.x,q.x)-Math.min(right(p),right(q)),gapY=Math.max(p.y,q.y)-Math.min(bottom(p),bottom(q))
    const row=gapX>=0&&gapY<0,column=gapY>=0&&gapX<0
    if(!row&&!column)continue
    const first=row?p.y-q.y:p.x-q.x,last=row?bottom(p)-bottom(q):right(p)-right(q)
    const center=Math.abs(first+last)/2
    const along=(r:Rect)=>row?r.x+r.width/2:r.y+r.height/2
    const across=(r:Rect)=>row?r.y+r.height/2:r.x+r.width/2
    if(Math.min(Math.abs(first),Math.abs(last),center)>=12)continue
    if(peers.some(c=>c.parentId===a.parentId&&(along(c.box)-along(p))*(along(c.box)-along(q))<0&&Math.abs(across(c.box)-across(p))<12))continue
    if(near(center)&&Math.abs(first)>1&&Math.abs(last)>1)
      add('alignment_error',a.id,'相邻节点的中心线偏差 '+center.toFixed(1)+' px。',row?'按水平中线对齐。':'按垂直中线对齐。',bounds([p,q]),b.id)
    else if(a.kind===b.kind&&(near(Math.abs(first))||near(Math.abs(last))))
      add('edge_misaligned',a.id,'相邻同类节点的边沿略有错位。',row?'统一高度并对齐上下边沿。':'统一宽度并对齐左右边沿。',bounds([p,q]),b.id)
  }
}

function checkTitles(doc:FigureDocument,scene:Scene,add:AddIssue){
  const titles=[...doc.containers,...doc.nodes.filter(n=>n.titleBlock||n.textRole==='heading')].flatMap(o=>{
    const line=scene.texts.find(t=>t.id===o.id&&t.field==='label')
    return line?[{...line,parent:o.parentId}]:[]
  })
  for(const [i,a] of titles.entries())for(const b of titles.slice(i+1)){
    if(a.parent!==b.parent||Math.min(right(a.box),right(b.box))>Math.max(a.box.x,b.box.x))continue
    if(near(Math.abs(a.baseline-b.baseline),24))
      add('title_baseline_misaligned',a.id,'同行标题的首行基线不齐。','统一标题的字号和顶部留白。',bounds([a.box,b.box]),b.id)
  }
}

function routeSegments(route:EdgeRoute){
  if(!route.cubic)return pathSegments(route.points)
  const [start,c1,c2,end]=route.cubic
  return pathSegments([start,{...end,c1,c2}])
}

function longOverlap({a,b}:StrokeBarrier,{a:c,b:d}:StrokeBarrier,shared:Point[]){
  const length=Math.hypot(b.x-a.x,b.y-a.y)
  if(length<=18)return false
  const dx=(b.x-a.x)/length,dy=(b.y-a.y)/length
  const offset=(p:Point)=>Math.abs((p.x-a.x)*dy-(p.y-a.y)*dx)
  if(offset(c)>1e-5||offset(d)>1e-5)return false
  const project=(p:Point)=>(p.x-a.x)*dx+(p.y-a.y)*dy
  let start=Math.max(0,Math.min(project(c),project(d))),end=Math.min(length,Math.max(project(c),project(d)))
  // Ignore a short common lead at a shared port, never a whole long coincident route.
  for(const p of shared){
    if(offset(p)>1e-5)continue
    if(Math.abs(project(p)-start)<1e-5)start+=18
    else if(Math.abs(project(p)-end)<1e-5)end-=18
  }
  return end-start>18
}

function crosses(s:StrokeBarrier,t:StrokeBarrier){
  const det=(s.b.x-s.a.x)*(t.b.y-t.a.y)-(s.b.y-s.a.y)*(t.b.x-t.a.x)
  return Math.abs(det)>1e-8&&segmentsCross(s.a,s.b,t.a,t.b)
}

// A line may enter the bounding box of a rotated or curved shape without entering its body.
function throughShape(segments:StrokeBarrier[],node:Peer,scene:Scene){
  if(!hits(segments,node.box))return false
  const outline=scene.outlines.get(node.id)
  if(!outline?.length)return true
  const inside=(p:Point)=>{
    let odd=false
    for(const {a,b} of outline){
      if((a.y>p.y)!==(b.y>p.y)&&p.x<a.x+(p.y-a.y)*(b.x-a.x)/(b.y-a.y))odd=!odd
    }
    return odd
  }
  return segments.some(({a,b})=>inside(a)||inside(b)||inside({x:(a.x+b.x)/2,y:(a.y+b.y)/2})||
    outline.some(s=>segmentsCross(a,b,s.a,s.b)))
}

function checkEdges(doc:FigureDocument,scene:Scene,routes:Map<string,EdgeRoute>,peers:Peer[],frame:Rect,add:AddIssue){
  const lines=doc.edges.filter(e=>scene.edgeIds.has(e.id)).map(e=>{
    const route=routes.get(e.id)!,segments=routeSegments(route)
    const box=pointBounds(segments.length?segments.flatMap(s=>[s.a,s.b]):route.points)
    const label=scene.labels.get(e.id)
    scene.boxes.set(e.id,label?bounds([box,label]):box)
    return {...e,route,segments,box,label}
  })
  const standalone=new Set([...doc.nodes.filter(n=>n.kind==='text'),...doc.containers].map(o=>o.id))
  const texts=scene.texts.filter(t=>standalone.has(t.id))
  for(const [i,e] of lines.entries()){
    const {id,route,segments,box,label}=e
    if(route.status==='blocked')add('blocked_route',id,route.reason||'连线无法避开障碍。','移动障碍物或调整端口和折点。',box)
    if(!contains(frame,scene.boxes.get(id)!))add('canvas_overflow',id,'连线或标签越出出图区域。','调整折点、标签位置或扩大出图区域。',scene.boxes.get(id))
    const skip=new Set([e.source,e.target,...ancestors(doc,e.source),...ancestors(doc,e.target)])
    for(const node of peers){
      if(node.kind!=='text'&&!skip.has(node.id)&&throughShape(segments,node,scene))
        add('connector_through_shape',id,'连线穿过其他节点。','调整折点，让连线绕过节点。',node.box,node.id)
      if(label&&overlaps(label,node.box))add('label_collision',id,'连线标签遮挡节点。','将标签移到连线的空白段。',label,node.id)
    }
    const hit=new Set<string>()
    for(const t of texts){
      if(t.id===e.source||t.id===e.target||hit.has(t.id)||!hits(segments,t.box))continue
      hit.add(t.id)
      add('connector_through_text',id,'连线穿过文字或容器标题。','移动文字或改变连线路径。',t.box,t.id)
    }
    if(label){
      for(const other of lines)if(id!==other.id&&hits(other.segments,label))
        add('label_on_connector',id,'标签遮挡另一条连线。','沿当前连线移动标签，避开交叉处。',label,other.id)
      for(const [key,outline] of scene.borders){
        if(hits(outline,label))add('label_on_border',id,'标签压在容器边框上。','将标签移离边框。',label,key)
      }
    }
    for(const other of lines.slice(i+1)){
      if(label&&other.label&&overlaps(label,other.label))add('label_collision',id,'两条连线的标签重叠。','错开两个标签的位置。',label,other.id)
      const shared:Point[]=[]
      if(e.source===other.source||e.source===other.target)shared.push(route.points[0]!)
      if(e.target===other.source||e.target===other.target)shared.push(route.points.at(-1)!)
      if(segments.some(s=>other.segments.some(t=>longOverlap(s,t,shared))))
        add('connector_overlap',id,'两条连线共线重叠超过 18 px。','分开走线或改用不同端口。',bounds([box,other.box]),other.id)
      if(segments.some(s=>other.segments.some(t=>crosses(s,t))))
        add('connector_crossing',id,'两条连线十字交叉。','交换节点顺序或调整折点。',bounds([box,other.box]),other.id)
    }
  }
}

const command=/\\(?:[dt]?frac|sqrt|math(?:bb|cal|rm|bf|it|sf|scr|frak)|text(?:bf|it)?|begin|end|sum|prod|int|lim|infty|nabla|partial|left|right|cdot|times|pm|leq|geq|neq|approx|to|rightarrow|leftarrow|vec|hat|bar|tilde|overline|alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|omicron|pi|rho|sigma|tau|upsilon|phi|chi|psi|omega|var(?:epsilon|theta|pi|rho|sigma|phi))(?![a-z])/i
function markup(content:string){
  const s=content.replace(/[a-z]:\\[^\s]+/gi,' ')
  return command.test(s)||/[_^]\{[^{}]+\}/.test(s)||/(?<!\\)\$(?!\s)(?:[^$\n]*[^\s$\n])\$(?!\d)/.test(s)
}
function checkText(doc:FigureDocument,scene:Scene,add:AddIssue){
  const code=new Set(doc.nodes.filter(n=>n.textRole==='code').map(n=>n.id))
  const fields=new Map<string,InkText[]>()
  for(const line of scene.texts){
    if(code.has(line.id))continue
    const key=line.id+':'+line.field
    if(!fields.has(key))fields.set(key,[])
    fields.get(key)!.push(line)
  }
  for(const lines of fields.values()){
    if(markup(lines.map(line=>line.content).join('')))
      add('unrendered_markup',lines[0]!.id,'文字中仍有未渲染的数学标记。','换用数学符号和上下标，或将代码设为代码角色。',bounds(lines.map(l=>l.box)))
  }
  // Filter using renderer visibility first: checkFigureText does not know about shared legends.
  const report=checkFigureText({...doc,nodes:doc.nodes.filter(n=>scene.boxes.has(n.id))})
  for(const issue of report.issues)add('text_overflow',issue.nodeId,'文字超出可用空间或被截断。','加宽或增高节点，或精简文字。',scene.boxes.get(issue.nodeId))
  return report.omitted
}

/** Counts describe all findings, even when the caller asks for a shorter list. */
export function auditFigureSvg(doc:FigureDocument,options:{publication?:PublicationSettings;limit?:number}={}):SvgAuditReport{
  const pub=options.publication??doc.publication,frame=outputFrame(doc),{width,height}=frame
  const routes=routeFigure(doc),scene=readScene(doc,createScene(doc,pub?.showTitle??!isPaperStyle(doc.style),routes))
  const hard:SvgAuditIssue[]=[],soft:SvgAuditIssue[]=[]
  const counts=new Map<SvgAuditCode,number>()
  const count=(code:SvgAuditCode)=>counts.get(code)??0
  const limit=Number.isFinite(options.limit)?Math.max(0,Math.floor(options.limit!)):80
  let hardCount=0,softCount=0
  const add:AddIssue=(code,elementId,message,patchHint,region,related)=>{
    const severity=auditSeverity(code),list=severity==='hard'?hard:soft
    counts.set(code,count(code)+1)
    if(severity==='hard')hardCount++
    else softCount++
    if(list.length<limit)list.push({id:code+'-'+count(code),code,severity,elementId,message,patchHint,
      ...(region?{region}:{}),...(related?{relatedIds:[related]}:{})})
  }
  const peers:Peer[]=[]
  for(const o of [...doc.containers,...doc.nodes]){
    const box=scene.boxes.get(o.id)
    if(!box)continue
    if(!contains(frame,box))add('canvas_overflow',o.id,'对象越出出图区域。','移动对象或扩大出图区域。',box)
    if(!('kind' in o)||o.kind==='port'||o.kind==='path'||o.visual?.role==='band')continue
    const decorative=!o.label&&!o.description&&!o.structure&&!doc.edges.some(e=>e.source===o.id||e.target===o.id)
    if(decorative&&((o.visual?.opacity??1)<.85||(o.visual?.fillOpacity??1)<.85||o.visual?.fill==='none'))continue
    peers.push({id:o.id,parentId:o.parentId,kind:o.kind,box})
  }
  checkPeers(peers,add)
  checkTitles(doc,scene,add)
  checkEdges(doc,scene,routes,peers,frame,add)
  const omittedText=checkText(doc,scene,add)
  hardCount+=omittedText
  if(pub){
    const result=checkPublication(doc,pub)
    hardCount+=result.omitted
    for(const row of result.issues){
      const font=row.reason==='text',value=row.minPt.toFixed(2)
      add(font?'small_font':'thin_stroke',row.objectId,
        font?'印刷字号仅 '+value+' pt。':'印刷线宽仅 '+value+' pt。',
        font?'将字号增至至少 '+pub.minFontPt+' pt。':'将线宽增至至少 '+pub.minStrokePt+' pt。',
        scene.boxes.get(row.objectId)??frame)
    }
    if(pub.widthMm>=140&&(width/height<.85||width/height>4.5))
      add('awkward_aspect_ratio','stage','双栏图过高或过长。','调整分栏或裁去多余留白。',frame)
  }
  for(const pair of contrast(scene.swatches).ambiguousPairs)
    add('grayscale_ambiguous',pair.elementId,'这两组颜色在黑白印刷时难以区分。','拉开填充色或描边色的明度差。',scene.boxes.get(pair.elementId),pair.relatedId)
  return {
    version:1,engine:'fastfigure-svg-audit-v1',passedHard:hardCount===0,hardCount,softCount,canvas:{width,height},
    ...(pub?{publication:{widthMm:pub.widthMm,minFontPt:pub.minFontPt,minStrokePt:pub.minStrokePt}}:{}),
    metrics:{
      shapeOverlaps:count('shape_overlap'),blockedRoutes:count('blocked_route'),connectorsThroughShapes:count('connector_through_shape'),
      connectorsThroughText:count('connector_through_text'),connectorOverlaps:count('connector_overlap'),connectorCrossings:count('connector_crossing'),
      labelCollisions:count('label_collision')+count('label_on_connector')+count('label_on_border'),
      textOverflows:count('text_overflow')+omittedText,unrenderedMarkups:count('unrendered_markup'),
      alignmentErrors:count('alignment_error')+count('edge_misaligned')+count('title_baseline_misaligned'),
      grayscaleAmbiguities:count('grayscale_ambiguous'),aspectRatio:width/height,
    },
    issues:[...hard,...soft].slice(0,limit),
  }
}
