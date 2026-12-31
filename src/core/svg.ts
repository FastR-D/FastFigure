import {exportSelection,vectorSize,type ExportOptions} from './exportOptions.ts'
import {isVisible} from './geometry.ts'
import {paperThemeDefaults} from './paperThemeTokens.ts'
import {richTextElements} from './richText.ts'
import {containsInlineMath,measureRichMathLine,renderRichMathLine} from './mathTypeset.ts'
import {measureTextEvidence} from './textGeometry.ts'
import {outputFrame} from './outputFrame.ts'
import {paperNode,paperContainer,isPaperStyle} from './paperStyle.ts'
import {sharedColorbarVisibility} from './sharedColorbar.ts'
import {sharedLegendVisibility} from './sharedLegend.ts'
import rough from 'roughjs'
import {gradientCoordinates} from './gradient.ts'
import type {Affine} from './affine.ts'
import { fontStack, iconById } from '../data/materials.ts'
import { figurePaint, foreground,pathFill } from './paint.ts'
import { nodeTextStyle, textAttributes,layoutWrappedText,wrappedTextAttributes } from './typography.ts'
import { ancestors, commonContainer, resolveStyle } from './geometry.ts'
import { rootContainer, type FigureDocument, type FigureNode, type FigureContainer } from './model.ts'
import { edgeLabelPosition, routeEdge, routeFigure, routePath, type FigureRoutes } from './routing.ts'
import { nodeStructure } from './structures.ts'
import { structureParts, structuredNodeLayout, type StructurePart } from './structureVisual.ts'
import { basisContainer, basisNode } from './scaling.ts'
import {resolvedEdgeAppearance} from './lineAppearance.ts'
import { mapPathPoints, pathPoints, pointsData, pathArrowFrames } from './paths.ts'
import { inverse, transform } from './affine.ts'
import {containerSurface} from './containerSurface.ts'
import {comicPath} from './comicStroke.ts'
import {sketchProfiles,sketchSeed} from './sketchStyle.ts'

export interface SvgElement { tag: string; attrs?: Record<string, string | number>; children?: (SvgElement | string)[] }
const el = (tag: string, attrs: SvgElement['attrs'] = {}, children: SvgElement['children'] = []): SvgElement => ({ tag, attrs, children })
const hash = (s: string) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) & 0x7fffffff, 17) || 1
const gen = rough.generator()
export const palettes = {
  blue: { ink: '#375b83', fill: '#eff5fc', hatch: '#c9d9ed' },
  slate: { ink: '#495667', fill: '#f2f4f7', hatch: '#d4d9e1' },
  teal: { ink: '#366c73', fill: '#eef7f6', hatch: '#c5dfdc' },
  sand: { ink: '#876b37', fill: '#fff8e5', hatch: '#eddfb9' },
  rose: { ink: '#8d546c', fill: '#fff0f4', hatch: '#edcbd9' },
}

function text(x: number, y: number, label: string, attrs: SvgElement['attrs'] = {}) {
  return el('text', { x, y, fill: '#243b53', 'font-size': 14, ...attrs }, [label])
}
function roughRect(x: number, y: number, width: number, height: number, doc: FigureDocument, id: string, fill?: string,options:{stroke?:string;strokeWidth?:number;hatch?:boolean;roughness?:number}={}):SvgElement {
  if(doc.style.sketchStyle==='comic'&&options.roughness!==0){
    const texture=options.hatch?[roughRect(0,0,width,height,doc,`${id}-hatch`,fill,{...options,roughness:0,stroke:'none'})]:[]
    return el('g',{transform:`translate(${x} ${y})`},[...texture,sketchedShape(el('rect',{x:0,y:0,width,height,fill:options.hatch?'none':fill??'none',stroke:options.stroke??figurePaint(doc.style).ink,'stroke-width':options.strokeWidth??1.5}),doc,id)])
  }
  const drawable = gen.rectangle(0, 0, width, height, {
    ...sketchOptions(doc,id),roughness:options.roughness??doc.style.roughness,
    stroke: options.stroke??figurePaint(doc.style).ink, strokeWidth: options.strokeWidth??1.5,
    ...(fill&&fill!=='none' ? { fill, fillStyle: options.hatch?'hachure':'solid', hachureGap: 11, fillWeight: 0.5 } : {}),
  })
  return el('g', { transform: `translate(${x} ${y})` }, gen.toPaths(drawable).map(p =>
    el('path', { d: p.d, stroke: p.stroke, fill: p.fill ?? 'none', 'stroke-width': p.strokeWidth, 'stroke-linecap': 'round' })))
}
function sketchOptions(doc:FigureDocument,id:string){return{seed:sketchSeed(`${doc.style.seed}-${id}`),bowing:doc.style.sketchStyle?sketchProfiles[doc.style.sketchStyle].bowing:.8,roughness:doc.style.roughness,disableMultiStroke:doc.style.sketchStyle?sketchProfiles[doc.style.sketchStyle].disableMultiStroke:false,preserveVertices:true}}
function sketchedPath(data:string,doc:FigureDocument,id:string){
  if(doc.style.sketchStyle==='comic')return comicPath(data,`${doc.style.seed}-${id}`,doc.style.roughness)
  return gen.toPaths(gen.path(data,{...sketchOptions(doc,id),stroke:'#000',fill:'none'})).map(path=>path.d).join(' ')
}
function sketchedShape(shape:SvgElement,doc:FigureDocument,id:string):SvgElement{
  if(!['rect','ellipse','path'].includes(shape.tag))return shape
  const attrs=shape.attrs??{},n=(key:string)=>Number(attrs[key]??0),stroke=String(attrs.stroke??'none'),fill=String(attrs.fill??'none')
  if(stroke==='none'&&fill==='none')return shape
  let data=String(attrs.d??'')
  if(shape.tag==='rect'){
    const x=n('x'),y=n('y'),w=n('width'),h=n('height'),r=Math.min(n('rx'),w/2,h/2)
    data=r?`M${x+r} ${y}H${x+w-r}Q${x+w} ${y} ${x+w} ${y+r}V${y+h-r}Q${x+w} ${y+h} ${x+w-r} ${y+h}H${x+r}Q${x} ${y+h} ${x} ${y+h-r}V${y+r}Q${x} ${y} ${x+r} ${y}Z`:`M${x} ${y}H${x+w}V${y+h}H${x}Z`
  }else if(shape.tag==='ellipse'){
    const x=n('cx'),y=n('cy'),rx=n('rx'),ry=n('ry'),k=.55228475
    data=`M${x+rx} ${y}C${x+rx} ${y+ry*k} ${x+rx*k} ${y+ry} ${x} ${y+ry}C${x-rx*k} ${y+ry} ${x-rx} ${y+ry*k} ${x-rx} ${y}C${x-rx} ${y-ry*k} ${x-rx*k} ${y-ry} ${x} ${y-ry}C${x+rx*k} ${y-ry} ${x+rx} ${y-ry*k} ${x+rx} ${y}Z`
  }
  const rest=Object.fromEntries(Object.entries(attrs).filter(([key])=>!['d','x','y','width','height','rx','ry','cx','cy','fill','stroke','stroke-width'].includes(key)))
  if(doc.style.sketchStyle==='comic')return el('path',{...rest,d:comicPath(data,`${doc.style.seed}-${id}`,doc.style.roughness),fill,stroke,'stroke-width':attrs['stroke-width']??1.3,'stroke-linecap':'round','stroke-linejoin':'round','data-sketch-style':'comic'})
  const paths=gen.toPaths(gen.path(data,{...sketchOptions(doc,id),stroke,strokeWidth:n('stroke-width')||1.3,...(fill!=='none'?{fill,fillStyle:doc.style.sketchStyle==='drawio'?'hachure' as const:'solid' as const,hachureGap:6,fillWeight:.5}:{})}))
  return el('g',{'data-sketch-style':doc.style.sketchStyle??'rough'},paths.map(path=>el('path',{...rest,d:path.d,fill:path.fill??'none',stroke:path.stroke,'stroke-width':path.strokeWidth,'stroke-linecap':'round','stroke-linejoin':'round'})))
}
export function edgePath(doc: FigureDocument, edgeId: string) {
  const edge=doc.edges.find(e=>e.id===edgeId)!
  return routePath(routeEdge(doc,edge),edge.routing==='manual'?0:6)
}
export function iconVisual(iconId: string, x: number, y: number, size: number, color: string): SvgElement | undefined {
  const icon = iconById.get(iconId)
  if (!icon) return
  return el('g', { transform: `translate(${x} ${y}) scale(${size / Math.max(icon.width, icon.height)})`, color, 'data-icon-id': iconId }, icon.elements)
}
export function structureElements(parts: StructurePart[], x=0, y=0,sketch?:{doc:FigureDocument;id:string}): SvgElement[] {
  return parts.flatMap(part => {
    const attrs:SvgElement['attrs']={fill:part.fill,stroke:part.stroke,'stroke-width':1,'data-structure-part':part.key,opacity:part.opacity??1}
    const result:SvgElement[]=[]
    if(part.kind==='box') result.push(el('rect',{...attrs,x:x+part.x,y:y+part.y,width:part.width,height:part.height,rx:part.radius??0}))
    else if(part.kind==='ellipse') result.push(el('ellipse',{...attrs,cx:x+part.x+part.width/2,cy:y+part.y+part.height/2,rx:part.width/2,ry:part.height/2}))
    else if(part.kind==='line' && part.points?.length) {
      const points=part.points.map(p=>({x:x+p.x,y:y+p.y}))
      result.push(el('path',{...attrs,d:points.map((p,i)=>`${i?'L':'M'}${p.x} ${p.y}`).join(' '),'stroke-linejoin':'round','stroke-linecap':'round'}))
      if(part.arrow && points.length>1) {
        const end=points.at(-1)!,prev=points.at(-2)!,angle=Math.atan2(end.y-prev.y,end.x-prev.x),s=3
        const a={x:end.x-s*Math.cos(angle)+s*.6*Math.sin(angle),y:end.y-s*Math.sin(angle)-s*.6*Math.cos(angle)}
        const b={x:end.x-s*Math.cos(angle)-s*.6*Math.sin(angle),y:end.y-s*Math.sin(angle)+s*.6*Math.cos(angle)}
        result.push(el('path',{d:`M${a.x} ${a.y} L${end.x} ${end.y} L${b.x} ${b.y}`,fill:'none',stroke:part.stroke,'stroke-width':1,opacity:part.opacity??1}))
      }
    }
    if(part.label) result.push(text(x+part.x+part.width/2,y+part.y+part.height/2+(part.fontSize??10)*.34,part.label,{'font-size':part.fontSize??10,fill:part.color??part.stroke,'text-anchor':'middle','data-edit-field':`structure:${part.labelIndex}`,...(part.textLayout?wrappedTextAttributes(part.textLayout,`structure:${part.labelIndex}`,Math.max(8,part.width-4),part.height,part.fontSize??10):{})}))
    return sketch?result.map((shape,i)=>sketchedShape(shape,sketch.doc,`${sketch.id}-${part.key}-${i}`)):result
  })
}
export function nodeVisual(node: FigureNode, doc: FigureDocument): SvgElement[] {
  const units=node.metricScale??1
  if(units!==1&&node.kind!=='path'&&node.kind!=='port'&&!node.textLayout){const basis=basisNode(node);basis.x=0;basis.y=0;return [el('g',{transform:`translate(${node.x} ${node.y}) scale(${units})`,'data-metric-scale':units},nodeVisual(basis,doc))]}
  node=paperNode(node,doc.style)
  const { x, y, width: w, height: h } = node, p = figurePaint(doc.style, node.visual?.colorIndex)
  const result: SvgElement[] = [], borderless = node.kind === 'text' || node.kind === 'icon'
  if(node.titleBlock&&isPaperStyle(doc.style)&&(doc.style.paperTheme??paperThemeDefaults.soft).titleStyle==='tab'){
    const tokens=doc.style.paperTheme??paperThemeDefaults.soft
    result.push(el('rect',{x,y,width:w,height:h,rx:5,fill:tokens.titleFill,stroke:tokens.ink,'stroke-width':tokens.strokeWidth,'data-title-tab':node.id}))
  }
  const definitions:SvgElement[]=[]
  const finish=(elements:SvgElement[])=>definitions.length?[el('defs',{},definitions),...elements]:elements
  function paint(channel:'fill'|'stroke',fallback:string,matrix?:Affine){
    const gradient=node.visual?.[channel==='fill'?'fillGradient':'strokeGradient'];if(!gradient)return fallback
    const coordinates=gradientCoordinates(gradient,node,matrix),fingerprint=JSON.stringify([coordinates,gradient.stops,gradient.spread,gradient.interpolation]),id=`ff-gradient-${node.id}-${hash(fingerprint)}-${hash([...fingerprint].reverse().join(''))}`
    if(!definitions.some(d=>d.attrs?.id===id))definitions.push(el('linearGradient',{id,gradientUnits:'userSpaceOnUse',...coordinates,spreadMethod:gradient.spread,'color-interpolation':gradient.interpolation},gradient.stops.map(stop=>el('stop',{offset:stop.offset,'stop-color':stop.color,'stop-opacity':stop.opacity}))))
    return `url(#${id})`
  }
  const fill=paint('fill',node.visual?.fill??(node.visual?.tone==='hatch'?p.hatch:p.fill)),stroke=paint('stroke',node.visual?.stroke??p.ink)
  if(node.kind==='port') return []
  if(node.kind==='path') {
    const points=pathPoints(doc,node),width=node.visual?.strokeWidth??1.3
    const matrix=node.visual?.strokeMatrix,inv=matrix&&inverse(matrix)
    const paintPoints=inv?mapPathPoints(points,p=>transform({x:p.x-node.x,y:p.y-node.y},inv)):points
    const paintMatrix:Affine|undefined=matrix?[...matrix,node.x,node.y]:undefined
    const result=[el('path',{d:pointsData(paintPoints),fill:paint('fill',pathFill(doc.style,node.visual),paintMatrix),stroke:paint('stroke',node.visual?.stroke??p.ink,paintMatrix),'stroke-width':width,'stroke-linecap':node.visual?.lineCap??'round','stroke-linejoin':node.visual?.lineJoin??'round','stroke-miterlimit':node.visual?.miterLimit??4,'stroke-dashoffset':node.visual?.dashOffset??0,'fill-rule':node.path?.fillRule??'nonzero',...(node.visual?.dash?.length?{'stroke-dasharray':node.visual.dash.join(' ')}:{}),...(matrix?{transform:`matrix(${matrix.join(' ')} ${node.x} ${node.y})`}:{}),'fill-opacity':node.visual?.fillOpacity??1,'stroke-opacity':node.visual?.strokeOpacity??1})]
    if((node.visual?.handDrawn??doc.style.preset==='sketch')&&!node.chart&&!node.reconstruction)result[0]=sketchedShape(result[0]!,doc,node.id)
    const frames=pathArrowFrames(points),size=node.path?.arrowSize??Math.max(3*(node.metricScale??1),width*3)
    for(const side of ['start','end'] as const){
      const frame=frames[side],kind=side==='start'?node.path?.startArrow??'none':node.path?.arrow??'none'
      if(!frame||kind==='none')continue
      const {tip,angle}=frame,a={x:tip.x-size*Math.cos(angle)+size*.6*Math.sin(angle),y:tip.y-size*Math.sin(angle)-size*.6*Math.cos(angle)},b={x:tip.x-size*Math.cos(angle)-size*.6*Math.sin(angle),y:tip.y-size*Math.sin(angle)+size*.6*Math.cos(angle)}
      result.push(el('path',{'data-path-arrow':side,d:`M${a.x} ${a.y} L${tip.x} ${tip.y} L${b.x} ${b.y}${kind==='filled'?'Z':''}`,stroke,'stroke-width':width,'stroke-opacity':node.visual?.strokeOpacity??1,fill:kind==='filled'?stroke:'none','fill-opacity':node.visual?.strokeOpacity??1}))
    }
    return finish(result)
  }
  if(node.kind==='image'&&node.image)return[el('title',{},[node.image.alt]),el('image',{x,y,width:w,height:h,href:node.image.dataUrl,preserveAspectRatio:node.image.fit==='cover'?'xMidYMid slice':'xMidYMid meet','data-image-sha256':node.image.sha256})]
  if(node.kind==='text'&&node.textRuns){const padding=node.visual?.padding??2;return[...result,...richTextElements(node,doc.style,{x:x+padding,y:y+padding,width:w-padding*2,height:h-padding*2})]}
  if(node.kind==='text'&&node.textLayout){
    const layout=node.textLayout,s=nodeTextStyle(node,false,doc.style),base={x:x+w*layout.x,y:y+h*layout.y}
    return [el('title',{},[node.label]),text(0,0,node.label,{...textAttributes(node.textStyle,false,doc.style.fontFamily),fill:node.textStyle?.color??node.visual?.fill??s.color,stroke:node.visual?.stroke??'none','stroke-width':node.visual?.strokeWidth??1,'fill-opacity':node.visual?.fillOpacity??1,'stroke-opacity':node.visual?.strokeOpacity??1,'stroke-linecap':node.visual?.lineCap??'butt','stroke-linejoin':node.visual?.lineJoin??'miter','stroke-miterlimit':node.visual?.miterLimit??4,'stroke-dashoffset':node.visual?.dashOffset??0,...(node.visual?.dash?.length?{'stroke-dasharray':node.visual.dash.join(' ')}:{}),'dominant-baseline':layout.baseline??'alphabetic','text-anchor':s.align==='center'?'middle':s.align==='right'?'end':'start',transform:`matrix(${layout.matrix.join(' ')} ${base.x} ${base.y})`,'data-edit-field':'label','xml:space':'preserve'})]
  }
  if (node.kind === 'tensor') for (const [offset, opacity] of [[6,0.35],[3,0.6]]) result.push(el('rect', { x: x + offset!, y: y - offset!, width: w, height: h, rx: 4, fill: '#fff', stroke, 'stroke-opacity': opacity! }))
  if (!borderless) {
    const shapeStart=result.length
    if (['neuron','operator','ellipse'].includes(node.kind)) result.push(el('ellipse', { cx:x+w/2, cy:y+h/2, rx:w/2, ry:h/2, fill, stroke, 'stroke-width':node.visual?.strokeWidth??1.3 }))
    else if (['cylinder','hexagon','parallelogram','triangle','callout','document'].includes(node.kind)) {
      const a=w*.18,b=h*.16
      const paths:Record<string,string>={
        cylinder:`M${x} ${y+b} C${x} ${y-b/3} ${x+w} ${y-b/3} ${x+w} ${y+b} V${y+h-b} C${x+w} ${y+h+b/3} ${x} ${y+h+b/3} ${x} ${y+h-b}Z`,
        hexagon:`M${x+a} ${y}H${x+w-a}L${x+w} ${y+h/2}L${x+w-a} ${y+h}H${x+a}L${x} ${y+h/2}Z`,
        parallelogram:`M${x+a} ${y}H${x+w}L${x+w-a} ${y+h}H${x}Z`,
        triangle:`M${x+w/2} ${y}L${x+w} ${y+h}H${x}Z`,
        callout:`M${x} ${y}H${x+w}V${y+h-b}H${x+w*.42}L${x+w*.22} ${y+h}V${y+h-b}H${x}Z`,
        document:`M${x} ${y}H${x+w}V${y+h-b}C${x+w*.65} ${y+h-b*3} ${x+w*.35} ${y+h+b} ${x} ${y+h-b}Z`,
      }
      result.push(el('path',{d:paths[node.kind]!,fill,stroke,'stroke-width':node.visual?.strokeWidth??1.3,'stroke-linejoin':node.visual?.radius?'round':node.visual?.lineJoin??'round','data-shape':node.kind}))
      if(node.kind==='cylinder')result.push(el('path',{d:`M${x} ${y+b} C${x} ${y+b*2.3} ${x+w} ${y+b*2.3} ${x+w} ${y+b}`,fill:'none',stroke,'stroke-width':node.visual?.strokeWidth??1.3}))
    }
    else if (node.kind === 'diamond') result.push(el('path', { d:`M${x+w/2} ${y} L${x+w} ${y+h/2} L${x+w/2} ${y+h} L${x} ${y+h/2}Z`, fill, stroke, 'stroke-width':node.visual?.strokeWidth??1.3 }))
    else if (node.kind === 'volume') {
      result.push(el('path', { d:`M${x} ${y+12} L${x+14} ${y} H${x+w} V${y+h-12} L${x+w-14} ${y+h} H${x}Z`, fill, stroke, 'stroke-width':node.visual?.strokeWidth??1.3 }))
      result.push(el('path', { d:`M${x} ${y+12} H${x+w-14} L${x+w} ${y} M${x+w-14} ${y+12} V${y+h}`, fill:'none', stroke, 'stroke-width':node.visual?.strokeWidth??1.3 }))
    } else if (node.kind === 'projection') result.push(el('path', { d:`M${x+18} ${y} H${x+w-18} L${x+w} ${y+h} H${x}Z`, fill, stroke, 'stroke-width':node.visual?.strokeWidth??1.3 }))
    else result.push(el('rect', { x,y,width:w,height:h,rx:node.visual?.radius??(node.kind==='rectangle'?0:7),fill,stroke,'stroke-width':node.visual?.strokeWidth??1.3 }))
    for(const shape of result.slice(shapeStart))shape.attrs={...shape.attrs,'fill-opacity':node.visual?.fillOpacity??1,'stroke-opacity':node.visual?.strokeOpacity??1,'stroke-linecap':node.visual?.lineCap??'butt','stroke-linejoin':node.visual?.lineJoin??'miter','stroke-miterlimit':node.visual?.miterLimit??4,'stroke-dashoffset':node.visual?.dashOffset??0,...(node.visual?.dash?.length?{'stroke-dasharray':node.visual.dash.join(' ')}:{})}
    if ((node.visual?.handDrawn??doc.style.preset === 'sketch')&&!node.chart&&!node.reconstruction)result.splice(0,result.length,...result.map((shape,i)=>sketchedShape(shape,doc,`${node.id}-${i}`)))
  }
  const detailInk=stroke==='none'?p.ink:stroke
  const structure=nodeStructure(node)
  if(structure) {
    const contentStart=result.length
    const layout=structuredNodeLayout(node), align=node.textStyle?.align??'center'
    const hasTitleIcon=!!node.iconId&&iconById.has(node.iconId),titleLabelWidth=Math.min(layout.textWidth,Math.max(...layout.lines.map(line=>measureTextEvidence(line,{...node.textStyle,size:layout.size}).width)))
    const titleIconX=align==='center'?x+(w-titleLabelWidth-22)/2:x+8
    const titleX=align==='left'?x+(hasTitleIcon?32:10):align==='right'?x+w-10:hasTitleIcon?titleIconX+22+titleLabelWidth/2:x+w/2
    result.push(el('title',{},[`${node.label}${node.description?' — '+node.description:''}`]))
    result.push(...layout.lines.map((line,i)=>text(titleX,y+8+layout.size+i*layout.size*1.25,line,{...textAttributes(node.textStyle,false,doc.style.fontFamily),'font-size':layout.size,'text-anchor':align==='left'?'start':align==='right'?'end':'middle','data-edit-field':'label',...(i===0?wrappedTextAttributes(layout.textLayout,'label',layout.textWidth,h-16,layout.size):{})})))
    if((structure.repeats??1)>1) result.push(text(x+w-8,y+15,`×${structure.repeats}`,{'font-size':10,fill:detailInk,'text-anchor':'end','data-structure-repeat':structure.repeats!}))
    if(hasTitleIcon) {const icon=iconVisual(node.iconId!,titleIconX,y+8+(layout.header-8-16)/2,16,detailInk);if(icon)result.push(icon)}
    const parts=structureParts(node,layout.area,{...p,ink:detailInk})
    result.push(el('g',{'data-structure':structure.type,'data-structure-detail':layout.area.height>=60?'full':'compact','font-family':fontStack(node.textStyle?.family??doc.style.fontFamily)},structureElements(parts,x,y,(node.visual?.handDrawn??doc.style.preset==='sketch')&&!node.chart&&!node.reconstruction?{doc,id:node.id}:undefined)))
    if(node.description) {
      const bodyAlign=node.descriptionStyle?.align??'center', bodyX=bodyAlign==='left'?x+10:bodyAlign==='right'?x+w-10:x+w/2
      const body=layoutWrappedText(node.description,w-20,layout.bodySize,1)
      result.push(...body.lines.map((line,i)=>text(bodyX,y+h-8+i*layout.bodySize*1.3,line,{...textAttributes(node.descriptionStyle,false,doc.style.fontFamily),'font-size':layout.bodySize,fill:node.descriptionStyle?.color??'#667085','text-anchor':bodyAlign==='left'?'start':bodyAlign==='right'?'end':'middle','data-edit-field':'description',...wrappedTextAttributes(body,'description',w-20,Math.min(layout.footer,h-8),layout.bodySize)})))
    }
    const content=result.splice(contentStart);result.push(el('g',{},content))
    return finish(result)
  }
  const hasIcon = !!node.iconId && iconById.has(node.iconId)
  const padding=node.visual?.padding??(node.kind==='text'&&!hasIcon?2:12)
  const centeredSymbol=/^[+×÷⊕⊙⊗−=∑∏]$/.test(node.label)&&!node.description&&!hasIcon&&(node.textStyle?.align??'center')==='center'
  const textRatio=['ellipse','operator','neuron'].includes(node.kind)&&!centeredSymbol?Math.SQRT1_2:node.kind==='diamond'||node.kind==='triangle'?.5:['hexagon','parallelogram','callout','document','cylinder'].includes(node.kind)?.7:1
  const insetX=Math.max(padding,w*(1-textRatio)/2),insetY=Math.max(Math.min(8,padding),h*(1-textRatio)/2)
  const bodyLeft=textRatio<1?x+insetX:x+12,bodyWidth=textRatio<1?w-insetX*2:w-24,bodyBottom=textRatio<1?y+h-insetY:y+h
  let top = y + insetY, left = x + insetX, textWidth = w - insetX*2, textHeight = h - insetY*2
  const centeredInline=hasIcon&&node.kind!=='icon'&&nodeTextStyle(node,false,doc.style).align==='center'
  const inlineIconSize=centeredInline?Math.min(24,Math.max(1,textHeight),(node.textStyle?.size??16)*1.3):24,inlineIconGap=centeredInline?6:8
  if (node.kind === 'icon' && hasIcon) {
    const size = node.label?Math.max(1,Math.min(64,w-12,h-28)):Math.min(w,h)
    result.push(iconVisual(node.iconId!,x+(w-size)/2,y+(node.label?4:(h-size)/2),size,detailInk)!)
    top = y + size + 7; textHeight = h - size - 8
  } else if (hasIcon) {
    left += inlineIconSize+inlineIconGap; textWidth -= inlineIconSize+inlineIconGap
  } else if(node.kind==='tensor') {
    left+=26;textWidth-=26
  }
  if (node.kind === 'tokens' || node.kind === 'queue') {
    for (let i=0;i<4;i++) {
      const cellWidth=Math.min(22,(w-38)/4), cellX=x+(w-(cellWidth*4+9))/2+i*(cellWidth+3)
      result.push(el('rect',{x:cellX,y:y+8,width:cellWidth,height:14,rx:node.kind==='tokens'?2:0,fill:p.hatch,stroke:detailInk,'stroke-width':.7}),text(cellX+cellWidth/2,y+18,`${node.kind==='tokens'?'t':'q'}${i+1}`,{'font-size':8,fill:stroke,'text-anchor':'middle'}))
    }
    if(node.kind==='queue') result.push(el('path',{d:`M${x+5} ${y+15}H${x+13} M${x+10} ${y+12}L${x+13} ${y+15}L${x+10} ${y+18} M${x+w-15} ${y+15}H${x+w-5} M${x+w-8} ${y+12}L${x+w-5} ${y+15}L${x+w-8} ${y+18}`,fill:'none',stroke,'stroke-width':1}))
    top += 18; textHeight -= 18
  }
  const style = nodeTextStyle(node,false,doc.style), described = !!node.description
  const size = node.textStyle?.size ?? (node.kind === 'operator' && node.label.length < 3 ? 25 : node.kind === 'icon' ? 12 : 16)
  const bodySize = node.descriptionStyle?.size ?? 11
  const bodySpace = described ? Math.min((textRatio<1?textHeight:h)/2, bodySize*1.3*2+4) : 0
  const allowMath=node.textRole!=='code'
  const maxLines = Math.max(1,Math.floor((textHeight-bodySpace+size*.25)/(size*1.25))), labelLayout=layoutWrappedText(node.label,textWidth,size,maxLines,isPaperStyle(doc.style)?node.textStyle:undefined,allowMath),lines=labelLayout.lines
  const align = style.align
  let textX = align === 'left' ? left : align === 'right' ? left + textWidth : left + textWidth/2
  const color = node.textStyle?.color ?? (node.visual?.textTone?style.color:node.visual?.fill && node.visual.fill !== 'none' ? foreground(node.visual.fill) : style.color)
  const metrics=lines.map(line=>allowMath&&containsInlineMath(line)?measureRichMathLine(line,{...style,size}):measureTextEvidence(line,{...style,size})),ascent=Math.max(...metrics.map(m=>m.ascent)),descent=Math.max(...metrics.map(m=>m.descent))
  const hasMathBlock=allowMath&&lines.some(containsInlineMath)&&(lines.length>1||metrics.some(m=>m.ascent+m.descent>size*1.35))
  const lineBaselines:number[]=[]
  if(hasMathBlock){
    const gap=Math.max(3,size*.2)
    const totalH=metrics.reduce((sum,m,i)=>sum+Math.max(size*.8,m.ascent)+Math.max(size*.2,m.descent)+(i?gap:0),0)
    let cursor=described?top:Math.max(top,top+(textHeight-bodySpace-totalH)/2)
    for(const m of metrics){const a=Math.max(size*.8,m.ascent),d=Math.max(size*.2,m.descent);lineBaselines.push(cursor+a);cursor+=a+d+gap}
  }else{
    const base=described?top+size:Math.max(top+size,top+(textHeight-bodySpace-lines.length*size*1.25)/2+size)
    for(let i=0;i<lines.length;i++)lineBaselines.push(base+i*size*1.25)
  }
  const baseline = lineBaselines[0] ?? top + size
  if(hasIcon&&node.kind!=='icon'||node.kind==='tensor'){
    const tensor=!hasIcon&&node.kind==='tensor',badgeSize=tensor?20:inlineIconSize,badgeGap=tensor?6:inlineIconGap
    const centered=align==='center',labelWidth=Math.min(textWidth,Math.max(...metrics.map(m=>m.width))),groupWidth=badgeSize+badgeGap+labelWidth
    const iconX=centered?x+(w-groupWidth)/2:textRatio<1?x+insetX:x+(tensor?10:12)
    if(centered)textX=iconX+badgeSize+badgeGap+labelWidth/2
    const iconY=centered?(described?baseline+(descent-ascent-badgeSize)/2:y+(h-badgeSize)/2):textRatio<1?y+insetY:y+12
    if(tensor)for(let row=0;row<3;row++)for(let col=0;col<3;col++)result.push(el('rect',{x:iconX+col*7,y:iconY+row*7,width:6,height:6,fill:(row+col)%3===0?p.hatch:p.fill,stroke,'stroke-width':.5,'data-tensor-cell':`${row}-${col}`}))
    else result.push(iconVisual(node.iconId!,iconX,iconY,badgeSize,detailInk)!)
  }
  result.push(el('title',{},[node.label+(described?' — '+node.description:'')]))
  const renderLine=(line:string,anchorX:number,lineY:number,lineStyle:typeof style,attrs:SvgElement['attrs'],enableMath:boolean)=>
    enableMath&&containsInlineMath(line)?renderRichMathLine(line,anchorX,lineY,lineStyle,attrs??{}):text(anchorX,lineY,line,attrs)
  const labels:SvgElement[] = lines.map((line,i)=>renderLine(line,textX,lineBaselines[i]!,{...style,size,align,color},{...textAttributes(node.textStyle,false,doc.style.fontFamily),'font-size':size,fill:color,'text-anchor':align==='left'?'start':align==='right'?'end':'middle','data-edit-field':'label',...(i===0?wrappedTextAttributes(labelLayout,'label',textWidth,textHeight-bodySpace,size):{})},allowMath))
  if (described) {
    const bodyLayout=layoutWrappedText(node.description!,bodyWidth,bodySize,Math.max(1,Math.floor(bodySpace/(bodySize*1.3))),undefined,allowMath),bodyLines=bodyLayout.lines
    const bodyAlign=node.descriptionStyle?.align??'left', bodyX=bodyAlign==='right'?bodyLeft+bodyWidth:bodyAlign==='center'?x+w/2:bodyLeft
    const bodyColor=node.descriptionStyle?.color??'#667085'
    labels.push(...bodyLines.map((line,i)=>renderLine(line,bodyX,bodyBottom-bodySpace+bodySize+i*bodySize*1.3,{...nodeTextStyle(node,true,doc.style),size:bodySize,align:bodyAlign,color:bodyColor},{...textAttributes(node.descriptionStyle,false,doc.style.fontFamily),'font-size':bodySize,fill:bodyColor,'text-anchor':bodyAlign==='right'?'end':bodyAlign==='center'?'middle':'start','data-edit-field':'description',...(i===0?wrappedTextAttributes(bodyLayout,'description',bodyWidth,bodySpace,bodySize,1.3):{})},allowMath)))
  }
  result.push(el('g',{},labels))
  return finish(result)
}
function containerVisual(c: FigureContainer, doc: FigureDocument): SvgElement {
  const units=c.metricScale??1
  if(units!==1){const basis=basisContainer(c);basis.x=0;basis.y=0;return el('g',{transform:`translate(${c.x} ${c.y}) scale(${units})`,'data-metric-scale':units},[containerVisual(basis,doc)])}
  doc = { ...doc, style: resolveStyle(doc, c.id) }
  if(isPaperStyle(doc.style)&&!c.dataChart&&!c.reconstruction){
    if(c.id==='stage'&&!c.visual&&c.title==='Method overview')return el('g',{'data-container-id':c.id})
    c=paperContainer(c,doc.style)
  }
  const p = figurePaint(doc.style,c.visual?.colorIndex), preset = doc.style.preset,surface=containerSurface(c),stroke=c.visual?.stroke??p.ink,strokeWidth=c.visual?.strokeWidth??(c.role==='component'?1.3:1.4),fill=c.visual?.fill??(surface==='hatch'?p.hatch:c.role==='component'||preset==='soft'?p.fill:'#ffffff'),handDrawn=c.visual?.handDrawn??preset==='sketch'
  const result: SvgElement[] = []
  if(c.role==='component') {
    const background=handDrawn&&isPaperStyle(doc.style)?sketchedShape(el('rect',{x:c.x,y:c.y,width:c.width,height:c.height,rx:c.visual?.radius??10,fill,stroke,'stroke-width':strokeWidth}),doc,c.id):handDrawn?roughRect(c.x,c.y,c.width,c.height,doc,c.id,fill,{stroke,strokeWidth,hatch:surface==='hatch'}):el('rect',{x:c.x,y:c.y,width:c.width,height:c.height,rx:c.visual?.radius??7,fill:surface==='hatch'?'none':fill,stroke,'stroke-width':strokeWidth,...(c.visual?.dash?.length?{'stroke-dasharray':c.visual.dash.join(' '),'stroke-dashoffset':c.visual.dashOffset??0}:{})})
    const layers=surface==='hatch'&&!handDrawn?[roughRect(c.x,c.y,c.width,c.height,doc,c.id,fill,{stroke:'none',hatch:true,roughness:0}),background]:[background]
    return el('g',{'data-container-id':c.id,'data-container-surface':surface,'data-expanded-structure':c.structureOrigin?.type??'custom',opacity:c.visual?.opacity??1},layers)
  }
  if(handDrawn&&isPaperStyle(doc.style))result.push(sketchedShape(el('rect',{x:c.x,y:c.y,width:c.width,height:c.height,rx:c.visual?.radius??10,fill,stroke,'stroke-width':strokeWidth}),doc,c.id))
  else if(handDrawn)result.push(roughRect(c.x,c.y,c.width,c.height,doc,c.id,fill,{stroke,strokeWidth,hatch:surface==='hatch'}))
  else if (preset === 'bracket') {
    if(surface==='plain')result.push(el('rect',{x:c.x,y:c.y,width:c.width,height:c.height,fill,stroke:'none'}))
    if(surface==='hatch')result.push(roughRect(c.x,c.y,c.width,c.height,doc,c.id,fill,{stroke:'none',hatch:true,roughness:0}))
    result.push(el('path', { d: `M${c.x + 20} ${c.y} H${c.x} V${c.y + c.height} H${c.x + 20} M${c.x + c.width - 20} ${c.y} H${c.x + c.width} V${c.y + c.height} H${c.x + c.width - 20}`, fill: 'none', stroke, 'stroke-width': strokeWidth }))
  } else {
    if(surface==='hatch')result.push(roughRect(c.x,c.y,c.width,c.height,doc,c.id,fill,{stroke:'none',hatch:true,roughness:0}))
    result.push(el('rect', { x: c.x, y: c.y, width: c.width, height: c.height,rx:c.visual?.radius??(preset === 'soft' || preset === 'header' ? 12 : 3), fill:surface==='hatch'?'none':fill,stroke, 'stroke-width':strokeWidth, ...(c.visual?.dash?.length?{'stroke-dasharray':c.visual.dash.join(' ')}:preset === 'dashed' ? { 'stroke-dasharray': '8 6' } : {}) }))
  }
  if(c.titleDetached)return el('g',{'data-container-id':c.id,'data-container-surface':surface,opacity:c.visual?.opacity??1},result)
  if (preset === 'header') {
    result.push(el('path', { d: `M${c.x + 13} ${c.y + 1} H${c.x + c.width - 13} Q${c.x + c.width - 1} ${c.y + 1} ${c.x + c.width - 1} ${c.y + 13} V${c.y + 46} H${c.x + 1} V${c.y + 13} Q${c.x + 1} ${c.y + 1} ${c.x + 13} ${c.y + 1}`, fill:surface==='transparent'?'none':c.visual?.fill??p.fill }))
    result.push(el('path', { d: `M${c.x} ${c.y + 46} H${c.x + c.width}`, stroke, 'stroke-width': 1 }))
  }
  if (surface==='hatch'&&handDrawn) result.push(el('rect', { x: c.x + 14, y: c.y + 10, width: Math.min(c.width - 28, [...c.title].length * 9 + 16), height: 25, fill: '#fff' }))
  const titleStyle={...c.textStyle,size:c.textStyle?.size??15},titleSize=titleStyle.size,titleAvailable=Math.max(1,c.width-44)
  const titleLayout=layoutWrappedText(c.title,titleAvailable,titleSize,1,titleStyle),titleLabel=titleLayout.lines[0]??''
  const titleAlign=c.textStyle?.align??'left',titleX=titleAlign==='center'?c.x+c.width/2:titleAlign==='right'?c.x+c.width-22:c.x+22
  const tokens=doc.style.paperTheme??paperThemeDefaults.soft
  if(isPaperStyle(doc.style)&&tokens.titleStyle==='tab'){
    const tw=Math.min(c.width-28,measureTextEvidence(titleLabel,titleStyle).width+20),tx=titleAlign==='center'?c.x+(c.width-tw)/2:titleAlign==='right'?c.x+c.width-14-tw:c.x+14
    result.push(el('rect',{x:tx,y:c.y+5,width:tw,height:titleSize*1.3+8,rx:5,fill:tokens.titleFill,stroke:p.ink,'stroke-width':tokens.strokeWidth,'data-title-tab':c.id}))
  }
  result.push(text(titleX,c.y+29,titleLabel,{...textAttributes(titleStyle,true,doc.style.fontFamily),'text-anchor':titleAlign==='center'?'middle':titleAlign==='right'?'end':'start','data-edit-field':'label',...wrappedTextAttributes(titleLayout,'label',titleAvailable,38,titleSize)}))
  return el('g', { 'data-container-id': c.id,'data-container-surface':surface,opacity:c.visual?.opacity??1 }, result)
}
export function showsCanvasTitle(doc: FigureDocument, enabled = doc.publication?.showTitle ?? !isPaperStyle(doc.style)): boolean {
  const root = rootContainer(doc)
  return enabled && !doc.canvas.titleHidden && root.y >= 90 && !root.dataChart && doc.title !== root.title
}

export function createScene(doc: FigureDocument, showDocumentTitle = true, routes: FigureRoutes = routeFigure(doc),includedIds?:Set<string>): SvgElement[] {
  const markerId = (id:string) => `ff-arrow-${id}-${hash(JSON.stringify(resolveStyle(doc,id)))}`
  const result: SvgElement[] = [
    el('defs', {}, [...doc.containers.map(c=>[markerId(c.id),figurePaint(resolveStyle(doc,c.id)).ink]),['ff-arrow-blocked','#c54747']].map(([id, ink]) => el('marker', { id:id!, viewBox: '0 0 8 8', refX: 7.5, refY: 4, markerWidth: 6, markerHeight: 6, orient: 'auto' }, [el('path', { d: 'M0 0 L8 4 L0 8Z', fill: ink! })]))),
    ...(showsCanvasTitle(doc, showDocumentTitle) ? [text(68, 68, doc.title, { 'font-size': 22, 'font-weight': 600 })] : []),
  ]
  result[0]!.children!.push(el('filter',{id:'ff-drop-shadow',x:'-30%',y:'-30%',width:'160%',height:'180%','color-interpolation-filters':'sRGB'},[el('feDropShadow',{dx:0,dy:2,stdDeviation:2,'flood-color':'#14243a','flood-opacity':.22})]))
  const effects=(o:FigureNode|FigureContainer):SvgElement['attrs']=>({...((o.rotation??0)!==0?{transform:`rotate(${o.rotation} ${o.x+o.width/2} ${o.y+o.height/2})`}:{}),...(o.visual?.shadow?{filter:'url(#ff-drop-shadow)'}:{})})
  const colorbarVisibility=sharedColorbarVisibility(doc),legendVisibility=sharedLegendVisibility(doc)
  const containers = [...doc.containers].sort((a, b) => ancestors(doc, a.id).length - ancestors(doc, b.id).length)
  for (const c of containers){if(!isVisible(doc,c.id)||includedIds&&!includedIds.has(c.id))continue;result.push(el('g',effects(c),[containerVisual(c, doc)]));const warning=legendVisibility.warnings.find(row=>row.containerId===c.id);if(warning)result.push(text(c.x+8,c.y+18,'共享图例已停用 · 已恢复各图图例',{'font-size':12,fill:'#b45309','data-shared-legend-warning':c.id}));if(colorbarVisibility.warnings.some(row=>row.containerId===c.id))result.push(text(c.x+8,c.y+18,'共享色标已停用 · 已恢复各图色标',{'font-size':12,fill:'#b45309','data-shared-colorbar-warning':c.id}))}
  for (const edge of doc.edges) {
    if(!isVisible(doc,edge.source)||!isVisible(doc,edge.target)||includedIds&&(!includedIds.has(edge.source)||!includedIds.has(edge.target)))continue
    const style = resolveStyle(doc, commonContainer(doc, edge.source, edge.target))
    const route = routes.get(edge.id)!, blocked = route.status === 'blocked'
    const data=routePath(route,edge.routing==='manual'?0:6*(edge.metricScale??1)),edgeData=!blocked&&edge.routing!=='manual'&&edge.routing!=='curved'&&style.preset==='sketch'?sketchedPath(data,{...doc,style},edge.id):data
    const appearance=resolvedEdgeAppearance(doc,edge),stroke=blocked?'#c54747':appearance.stroke
    function arrowMarker(kind:'none'|'open'|'filled',start=false){
      if(kind==='none')return undefined
      if(!start&&kind==='filled'&&!edge.appearance?.stroke&&edge.appearance?.arrowSize===undefined)return blocked?'ff-arrow-blocked':markerId(commonContainer(doc,edge.source,edge.target))
      const marker=`ff-edge-arrow-${edge.id}-${hash(`${stroke}-${kind}-${appearance.arrowSize}-${appearance.strokeWidth}`)}`,size=appearance.arrowSize
      if(!result[0]!.children!.some(item=>typeof item!=='string'&&item.attrs?.id===marker))result[0]!.children!.push(el('marker',{id:marker,viewBox:'0 -.6 1 1.2',refX:1,refY:0,markerUnits:'userSpaceOnUse',markerWidth:size,markerHeight:size*1.2,orient:'auto-start-reverse',overflow:'visible'},[el('path',{d:`M0 -.6 L1 0 L0 .6${kind==='filled'?'Z':''}`,fill:kind==='open'?'none':stroke,stroke,'stroke-width':appearance.strokeWidth/size})]))
      return marker
    }
    const marker=arrowMarker(appearance.arrow),startMarker=arrowMarker(appearance.startArrow,true)
    result.push(el('path', { 'data-edge-id': edge.id,'data-edge-routing':edge.routing??'orthogonal', 'data-routing-status': route.status, d: edgeData, fill: 'none', stroke,
      ...(blocked ? { 'stroke-dasharray': '5 4' } : appearance.dash.length?{'stroke-dasharray':appearance.dash.join(' ')}:{}), 'stroke-width': appearance.strokeWidth,...(marker?{'marker-end':`url(#${marker})`}:{}),...(startMarker?{'marker-start':`url(#${startMarker})`}:{}), 'stroke-linejoin': 'round' },
    blocked ? [el('title', {}, [route.reason!])] : []))
    if(!blocked&&route.junctions?.length){
      const radius=Math.max(2.2,appearance.strokeWidth*1.4)
      for(const j of route.junctions)result.push(el('circle',{cx:j.x,cy:j.y,r:radius,fill:stroke,'data-edge-junction':edge.id}))
    }
    if(edge.label){const p=edgeLabelPosition(edge,route),edgeHasMath=containsInlineMath(edge.label)
      const labelMetrics=edgeHasMath?measureRichMathLine(edge.label,{size:12,family:doc.style.fontFamily}):measureTextEvidence(edge.label,{size:12,family:doc.style.fontFamily})
      const width=labelMetrics.width+16,height=Math.max(24,Math.ceil(labelMetrics.ascent+labelMetrics.descent+10))
      const labelContent=edgeHasMath?renderRichMathLine(edge.label,p.x,p.y+4,{size:12,family:doc.style.fontFamily,align:'center',color:stroke},{'font-size':12,fill:stroke}):text(p.x,p.y+4,edge.label,{'text-anchor':'middle','font-size':12,fill:stroke})
      result.push(el('g',{'data-edge-label':edge.id},[el('rect',{x:p.x-width/2,y:p.y-height/2,width,height,rx:8,fill:'#ffffff',stroke:'#dce2ea','stroke-width':.8}),labelContent]))}

  }
  const renderedGroups=new Set<string>()
  function renderNodes(nodes:FigureNode[],active:string[]=[]):SvgElement[] {
    const output:SvgElement[]=[]
    for(const node of nodes) {
      const group=[...ancestors(doc,node.id)].reverse().find(id=>!active.includes(id)&&doc.containers.find(c=>c.id===id)?.opacity!==undefined)
      if(group){if(renderedGroups.has(group))continue;renderedGroups.add(group);const members=nodes.filter(n=>ancestors(doc,n.id).includes(group));output.push(el('g',{'data-composite-group':group,opacity:doc.containers.find(c=>c.id===group)!.opacity!},renderNodes(members,[...active,group])));continue}
      if(node.kind!=='port')output.push(el('g',{'data-object-id':node.id,...effects(node),opacity:node.visual?.opacity??1},nodeVisual(node,{...doc,style:resolveStyle(doc,node.parentId)})))
    }
    return output
  }
  result.push(...renderNodes(doc.nodes.filter(node=>(!includedIds||includedIds.has(node.id))&&isVisible(doc,node.id)&&!legendVisibility.hidden.has(node.id)&&!colorbarVisibility.hidden.has(node.id))))
  return result
}
export const escapeXml = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;')
function serialize(item: SvgElement | string): string {
  if (typeof item === 'string') return escapeXml(item)
  return `<${item.tag}${Object.entries(item.attrs ?? {}).map(([k, v]) => ` ${k}="${escapeXml(String(v))}"`).join('')}>${(item.children ?? []).map(serialize).join('')}</${item.tag}>`
}
/** Keep the editable variant for explicit source downloads and native round trips only. */
export function exportSvg(doc: FigureDocument,options:ExportOptions={}) {
  const selection=exportSelection(doc,options)
  if(selection.ids)return exportSceneSvg(doc,selection.frame,selection.frame.width,selection.frame.height,false,options)
  const frame=outputFrame(doc),publication=doc.publication,{width,height}=vectorSize(doc,frame)
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + serialize(el('svg', {
    xmlns: 'http://www.w3.org/2000/svg', width, height,
    viewBox: `${frame.x} ${frame.y} ${frame.width} ${frame.height}`, 'font-family': fontStack(doc.style.fontFamily),style:'font-synthesis:weight style',
  }, [el('title', {}, [doc.title]), el('metadata', {}, [JSON.stringify({ ...doc, references: [] })]), ...(!options.transparent?[el('rect', { width:doc.canvas.width, height:doc.canvas.height, fill: '#fff' })]:[]), ...createScene(doc,publication?.showTitle??!isPaperStyle(doc.style))]))
}

/** Serialize the drawing only. Never include source tables, editor fields or tooltip text.
 * Definition IDs may contain user-assigned names. Remap them and their references together. */
export function exportPublicationSvg(doc:FigureDocument,options:ExportOptions={}) {
  const {frame,ids}=exportSelection(doc,options)
  const {width,height}=vectorSize(doc,frame,!!ids)
  const names=new Map<string,string>()
  const localId=(key:string)=>{
    if(!names.has(key))names.set(key,`fig-${names.size+1}`)
    return names.get(key)!
  }
  function printable(item:SvgElement|string){
    if(typeof item==='string')return true
    if(item.tag==='title'||item.attrs?.opacity===0)return false
    // Imported text can hide its fill and stroke independently of group opacity.
    if(item.tag==='text'&&item.attrs){
      const paint=item.attrs
      const filled=paint.fill!=='none'&&paint['fill-opacity']!==0
      const outlined=!!paint.stroke&&paint.stroke!=='none'&&paint['stroke-opacity']!==0&&paint['stroke-width']!==0
      return filled||outlined
    }
    return true
  }
  function clean(item:SvgElement|string):SvgElement|string {
    if(typeof item==='string')return item
    const attrs:Record<string,string|number>={}
    for(const [key,value] of Object.entries(item.attrs??{})){
      if(key.startsWith('data-'))continue
      if(key==='id')attrs.id=localId(String(value))
      else if(typeof value==='string'&&value.startsWith('url(#')&&value.endsWith(')'))attrs[key]=`url(#${localId(value.slice(5,-1))})`
      else attrs[key]=value
    }
    const children=item.children?.filter(printable).map(clean)
    return el(item.tag,attrs,children)
  }
  const scene=createScene(doc,!ids&&(doc.publication?.showTitle??!isPaperStyle(doc.style)),undefined,ids)
  if(!options.transparent)scene.unshift(el('rect',{...frame,fill:'#fff'}))
  return serialize(el('svg',{
    xmlns:'http://www.w3.org/2000/svg',width,height,
    viewBox:`${frame.x} ${frame.y} ${frame.width} ${frame.height}`,
    'font-family':fontStack(doc.style.fontFamily),style:'font-synthesis:weight style',
  },scene.filter(printable).map(clean)))
}

/** Same scene as the editor, without metadata or interaction overlays; document title is opt-in. */
export function exportSceneSvg(doc:FigureDocument,viewport:{x:number;y:number;width:number;height:number},width:number,height:number,showTitle=false,options:ExportOptions={}){
  return serialize(el('svg',{xmlns:'http://www.w3.org/2000/svg',width,height,viewBox:`${viewport.x} ${viewport.y} ${viewport.width} ${viewport.height}`,'font-family':fontStack(doc.style.fontFamily),style:'font-synthesis:weight style'},[...(!options.transparent?[el('rect',{...viewport,fill:'#fff'})]:[]),...createScene(doc,showTitle,undefined,exportSelection(doc,options).ids)]))
}
