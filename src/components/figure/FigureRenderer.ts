import {isPaperStyle} from '../../core/paperStyle'
import {outputFrame} from '../../core/outputFrame'
import {edgeWaypointPoints} from '../../core/edgeWaypoints'
import { fontStack } from '../../data/materials'
import { computed, defineComponent, h,ref,onMounted,onBeforeUnmount, type PropType, type VNode } from 'vue'
import { createScene, type SvgElement } from '../../core/svg'
import { findObject,isLocked,isVisible,subtreeLocked, type Rect } from '../../core/geometry'
import { anchor, type Port, type FigureDocument } from '../../core/model'
import type { TextEditField } from '../../composables/useEditor'
import { routeFigure, routePath, type FigureRoutes } from '../../core/routing'
import { measureText } from '../../core/textGeometry'
import { directionLabels } from '../../core/componentPorts'
import {figureHitLayers} from './FigureHitLayer'
import { pathPoints } from '../../core/paths'
import type {AlignmentGuide,SpacingGuide} from '../../core/alignmentSnap'
import type {ArrowPoint} from '../../core/orthogonalGeometry'

export default defineComponent({
  name: 'FigureRenderer',
  props: {
    figure: { type: Object as PropType<FigureDocument>, required: true },
    viewport: { type: Object as PropType<Rect>, default: undefined },
    showDocumentTitle: { type: Boolean, default: undefined },
    routes: { type: Object as PropType<FigureRoutes>, default: undefined },
    selectedIds: { type: Array as PropType<string[]>, default: () => [] },
    selectionRect: { type: Object as PropType<Rect | null>, default: null },
    interactive: { type: Boolean, default: false }, readOnly:{type:Boolean,default:false}, selectionOnly:{type:Boolean,default:false}, sourceId: { type: String, default: '' },
    dropTargetId:{type:String,default:''},
    highlightedId: { type: String, default: '' },
    grayscale: { type: Boolean, default: false },
    connectMode:{type:Boolean,default:false},
    hoveredId:{type:String,default:''},dragging:{type:Boolean,default:false},connectorPreview:{type:Array as PropType<ArrowPoint[]>,default:()=>[]},
    spacingGuides:{type:Array as PropType<SpacingGuide[]>,default:()=>[]},
    alignmentGuides:{type:Array as PropType<AlignmentGuide[]>,default:()=>[]},
    arrowDraft:{type:Array as PropType<ArrowPoint[]>,default:()=>[]},arrowPreview:{type:Array as PropType<ArrowPoint[]>,default:()=>[]},
    selectedEdgePoint:{type:Number as PropType<number|null>,default:null},
    selectedPathPoint:{type:Number as PropType<number|null>,default:null},
  },
  emits: {
    objectDown: (_id: string, _event: PointerEvent, _underlay?: string) => true,
    backgroundDown: (_event: PointerEvent) => true,
    resizeDown: (_event: PointerEvent,_direction:string) => true,
    rotateDown:(_event:PointerEvent)=>true,portDown:(_id:string,_side:Port,_event:PointerEvent)=>true,
    resizeKey: (_dx: number, _dy: number) => true,
    select: (_id: string, _additive: boolean) => true,
    edit: (_id: string, _field: TextEditField) => true,
    edgePointDown:(_id:string,_index:number,_event:PointerEvent)=>true,
    edgePointKey:(_id:string,_index:number,_dx:number,_dy:number)=>true,
    edgePointRemove:(_id:string,_index:number)=>true,
    pathPointDown:(_id:string,_index:number,_event:PointerEvent)=>true,
    pathPointKey:(_id:string,_index:number,_dx:number,_dy:number)=>true,
    namedPortDown:(_id:string,_event:PointerEvent)=>true,
    namedPortKey:(_id:string,_delta:number)=>true,
    pathControlDown:(_id:string,_index:number,_key:'c1'|'c2',_event:PointerEvent)=>true,
    pathControlKey:(_id:string,_index:number,_key:'c1'|'c2',_dx:number,_dy:number)=>true,
    pathPointRemove:(_id:string,_index:number)=>true,
  },
  setup(props, { emit }) {
    const fontEpoch=ref(0),fontsLoaded=()=>fontEpoch.value++
    onMounted(()=>document.fonts?.addEventListener('loadingdone',fontsLoaded));onBeforeUnmount(()=>document.fonts?.removeEventListener('loadingdone',fontsLoaded))
    const routes = computed(() => props.routes ?? routeFigure(props.figure))
    function render(item: SvgElement | string): VNode | string {
      if(typeof item==='string')return item
      const attrs={...item.attrs}
      if(props.interactive&&attrs['data-object-id']!==undefined){attrs['data-object-paint-id']=attrs['data-object-id'];delete attrs['data-object-id']}
      return h(item.tag,attrs,(item.children??[]).map(render))
    }
    return () => {
      void fontEpoch.value
      const doc = props.figure, overlay: VNode[] = []
      const drop=doc.containers.find(c=>c.id===props.dropTargetId&&c.id!=='stage')
      if(drop)overlay.push(h('rect',{x:drop.x-3,y:drop.y-3,width:drop.width+6,height:drop.height+6,rx:6,fill:'#3b82f6','fill-opacity':.06,stroke:'#3b82f6','stroke-width':2,'stroke-dasharray':'6 4','vector-effect':'non-scaling-stroke','pointer-events':'none','data-drop-target':drop.id}))
      if (props.highlightedId) {
        const object = findObject(doc, props.highlightedId)
        if (object) overlay.push(h('rect', { x: object.x - 5, y: object.y - 5, width: object.width + 10, height: object.height + 10,
          rx: 5, fill: '#2f8af5', 'fill-opacity': 0.06, stroke: '#1769d3', 'stroke-width': 3, 'stroke-dasharray': '6 3', 'pointer-events': 'none', 'data-review-highlight': props.highlightedId }))
        else {
          const route = routes.value.get(props.highlightedId)
          if (route) overlay.push(h('path', { d: routePath(route), fill: 'none', stroke: '#1769d3', 'stroke-width': 5, 'stroke-opacity': 0.5, 'pointer-events': 'none', 'data-review-highlight': props.highlightedId }))
        }
      }
      if (props.interactive) {
        if(props.arrowPreview.length>1)overlay.push(h('path',{d:props.arrowPreview.map((p,i)=>`${i?'L':'M'}${p.x} ${p.y}`).join(' '),fill:'none',stroke:'#1769d3','stroke-width':1.6,'vector-effect':'non-scaling-stroke','pointer-events':'none','data-arrow-draft':''}))
        for(const [index,p]of props.arrowDraft.entries())overlay.push(h('circle',{cx:p.x,cy:p.y,r:4.5,fill:'#fff',stroke:'#1769d3','stroke-width':1.5,'vector-effect':'non-scaling-stroke','pointer-events':'none','data-arrow-draft-point':index}))
        for(const guide of props.alignmentGuides)overlay.push(h('line',{
          x1:guide.axis==='x'?guide.position:guide.start,y1:guide.axis==='y'?guide.position:guide.start,
          x2:guide.axis==='x'?guide.position:guide.end,y2:guide.axis==='y'?guide.position:guide.end,
          stroke:'#f43f5e','stroke-width':1,'stroke-dasharray':'4 3','vector-effect':'non-scaling-stroke','pointer-events':'none','data-alignment-guide':guide.axis,
        }))
        for (const c of doc.containers.filter(c=>isVisible(doc,c.id))) overlay.push(h('rect', { x: c.x, y: c.y, width: c.width, height:c.role==='component'||c.titleDetached?c.height:46*(c.metricScale??1),
          fill: c.role==='component'||c.titleDetached?'none':'transparent',...(c.role==='component'||c.titleDetached?{stroke:'transparent','stroke-width':10,'pointer-events':'stroke'}:{}), style: (props.selectionOnly||props.readOnly)?'cursor:pointer':'cursor:move', transform:c.rotation?`rotate(${c.rotation} ${c.x+c.width/2} ${c.y+c.height/2})`:undefined,'data-container-handle': c.id, role: 'button', tabindex: 0, 'aria-label': `选择容器 ${c.title}`,
          onPointerdown: (e: PointerEvent) => { e.stopPropagation(); if((props.selectionOnly||props.readOnly))emit('select',c.id,e.shiftKey||e.ctrlKey||e.metaKey);else emit('objectDown', c.id, e) },
          onDblclick: (e: MouseEvent) => { e.stopPropagation();if((props.selectionOnly||props.readOnly))return; emit('edit', c.id, 'label') },
          onKeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if(e.key==='Enter'&&props.selectedIds.length===1&&props.selectedIds[0]===c.id&&!props.selectionOnly&&!props.readOnly)emit('edit',c.id,'label');else emit('select', c.id, e.shiftKey||(props.selectionOnly||props.readOnly)&&(e.ctrlKey||e.metaKey)) } },
        }))
        for (const id of props.selectedIds) {
          const selection = findObject(doc, id)
          if(!selection&&routes.value.has(id)){
            const edge=doc.edges.find(e=>e.id===id)!
            if(!isVisible(doc,edge.source)||!isVisible(doc,edge.target))continue
            overlay.push(h('path',{d:routePath(routes.value.get(id)!,edge.routing==='manual'?0:6),fill:'none',stroke:'#2f8af5','stroke-width':4,'stroke-opacity':.55,'pointer-events':'none','data-selected-edge':id}))
            if(!(props.selectionOnly||props.readOnly))edgeWaypointPoints(doc,edge).forEach((point,index)=>overlay.push(h('circle',{cx:point.x,cy:point.y,r:5,fill:props.selectedEdgePoint===index?'#2f8af5':'#ffffff',stroke:'#1769d3','stroke-width':1.5,'data-edge-point':`${id}:${index}`,role:'button',tabindex:0,'aria-label':`连线折点 ${index+1}`,style:'cursor:crosshair',onPointerdown:(event:PointerEvent)=>{event.stopPropagation();emit('edgePointDown',id,index,event)},onKeydown:(event:KeyboardEvent)=>{
              if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();event.stopPropagation();const step=event.shiftKey?10:1;emit('edgePointKey',id,index,event.key==='ArrowLeft'?-step:event.key==='ArrowRight'?step:0,event.key==='ArrowUp'?-step:event.key==='ArrowDown'?step:0)}
              else if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();event.stopPropagation();emit('edgePointRemove',id,index)}
            }})))
            continue
          }
          if (!selection||!isVisible(doc,id)||'socket' in selection&&selection.socket) continue
          const overlayStart=overlay.length
          overlay.push(h('rect', { transform:selection.rotation?`rotate(${selection.rotation} ${selection.x+selection.width/2} ${selection.y+selection.height/2})`:undefined,x: selection.x - 6, y: selection.y - 6, width: selection.width + 12, height: selection.height + 12,
            rx: 5, fill: 'none', stroke: '#2f8af5', 'stroke-width': 1.5, 'stroke-dasharray': 'kind' in selection ? undefined : '5 4', 'pointer-events': 'none' }))
          if((props.selectionOnly||props.readOnly)||subtreeLocked(doc,id))continue
          if('path' in selection&&selection.path) {
            const points=pathPoints(doc,selection)
            points.forEach((point,index)=>{
              for(const key of ['c1','c2'] as const){
                const control=point[key];if(!control)continue
                const anchor=key==='c1'?points[index-1]!:point
                overlay.push(h('path',{d:`M${anchor.x} ${anchor.y}L${control.x} ${control.y}`,stroke:'#9aa9bd','stroke-width':1,'stroke-dasharray':'3 3','pointer-events':'none'}))
                overlay.push(h('rect',{x:control.x-4,y:control.y-4,width:8,height:8,fill:'#fff6da',stroke:'#c78b26','stroke-width':1.5,tabindex:0,role:'button','aria-label':`曲线 ${index+1} 控制点 ${key}`,'data-path-control':`${index}-${key}`,style:'cursor:crosshair',
                  onPointerdown:(event:PointerEvent)=>{event.stopPropagation();emit('pathControlDown',selection.id,index,key,event)},
                  onKeydown:(event:KeyboardEvent)=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;event.preventDefault();event.stopPropagation();const step=event.shiftKey?10:1;emit('pathControlKey',selection.id,index,key,event.key==='ArrowLeft'?-step:event.key==='ArrowRight'?step:0,event.key==='ArrowUp'?-step:event.key==='ArrowDown'?step:0)}}))
              }
            })
            points.forEach((point,index)=>overlay.push(h('circle',{cx:point.x,cy:point.y,r:5,fill:props.selectedPathPoint===index?'#2f8af5':'#fff',stroke:'#1769d3','stroke-width':1.5,'data-path-point':index,tabindex:0,role:'button','aria-label':`路径点 ${index+1}`,
              style:'cursor:crosshair',onPointerdown:(event:PointerEvent)=>{event.stopPropagation();emit('pathPointDown',selection.id,index,event)},
              onKeydown:(event:KeyboardEvent)=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();event.stopPropagation();const step=event.shiftKey?10:1;emit('pathPointKey',selection.id,index,event.key==='ArrowLeft'?-step:event.key==='ArrowRight'?step:0,event.key==='ArrowUp'?-step:event.key==='ArrowDown'?step:0)}else if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();event.stopPropagation();emit('pathPointRemove',selection.id,index)}}})))
            continue
          }
          if(props.selectedIds.length===1){
            const handles=[['nw',0,0,'nwse'],['n',.5,0,'ns'],['ne',1,0,'nesw'],['e',1,.5,'ew'],['se',1,1,'nwse'],['s',.5,1,'ns'],['sw',0,1,'nesw'],['w',0,.5,'ew']] as const
            for(const [direction,px,py,cursor]of handles)overlay.push(h('rect',{x:selection.x-6+(selection.width+12)*px-4,y:selection.y-6+(selection.height+12)*py-4,width:8,height:8,fill:'#fff',stroke:'#2f8af5','stroke-width':1.5,style:`cursor:${cursor}-resize`,tabindex:0,role:'button','aria-label':`调整对象大小 ${direction}`,'data-resize-handle':id,'data-resize-direction':direction,
              onPointerdown:(event:PointerEvent)=>{event.stopPropagation();emit('resizeDown',event,direction)},
              onKeydown:(event:KeyboardEvent)=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;event.preventDefault();event.stopPropagation();const step=event.shiftKey?10:1;emit('resizeKey',event.key==='ArrowLeft'?-step:event.key==='ArrowRight'?step:0,event.key==='ArrowUp'?-step:event.key==='ArrowDown'?step:0)},
            },[h('title',{},'拖动自由缩放 · Shift 锁定比例')]))
            const cx=selection.x+selection.width/2,top=selection.y
            overlay.push(h('line',{x1:cx,y1:top,x2:cx,y2:top-28,stroke:'#2f8af5','pointer-events':'none'}),h('circle',{cx,cy:top-28,r:5,fill:'#fff',stroke:'#2f8af5',style:'cursor:grab',role:'button',tabindex:0,'aria-label':'旋转对象','data-rotation-handle':id,onPointerdown:(event:PointerEvent)=>{event.stopPropagation();emit('rotateDown',event)},onKeydown:(event:KeyboardEvent)=>{if(event.key==='Enter'){event.preventDefault();document.querySelector<HTMLInputElement>('[aria-label="旋转 (°)"]')?.focus()}}}))
            const parts=overlay.splice(overlayStart+1)
            overlay.push(h('g',{transform:selection.rotation?`rotate(${selection.rotation} ${cx} ${selection.y+selection.height/2})`:undefined},parts))
          }
        }
        if(props.connectorPreview.length===2)overlay.push(h('path',{d:`M${props.connectorPreview[0]!.x} ${props.connectorPreview[0]!.y} L${props.connectorPreview[1]!.x} ${props.connectorPreview[1]!.y}`,stroke:'#1769d3','stroke-width':2,'stroke-dasharray':'5 4',fill:'none','pointer-events':'none','data-connector-preview':''}))
        for(const guide of props.spacingGuides){const horizontal=guide.axis==='x',mid=(guide.start+guide.end)/2
          overlay.push(h('g',{'pointer-events':'none','data-spacing-guide':guide.axis},[
            h('path',{d:horizontal?`M${guide.start} ${guide.position-4}v8m0 -4H${guide.end}m0 -4v8`:`M${guide.position-4} ${guide.start}h8m-4 0V${guide.end}m-4 0h8`,fill:'none',stroke:'#f43f5e','stroke-width':1}),
            h('rect',{x:(horizontal?mid:guide.position+20)-20,y:(horizontal?guide.position-10:mid)-10,width:40,height:18,rx:5,fill:'#be123c'}),
            h('text',{x:horizontal?mid:guide.position+20,y:(horizontal?guide.position-10:mid)+3,'text-anchor':'middle',fill:'#fff','font-size':10,style:'font-variant-numeric:tabular-nums'},`${Math.round(guide.distance*10)/10}px`)]))
        }
        const hovered=findObject(doc,props.hoveredId)
        // The 5-unit port handles must leave the centre free for dragging small marks.
        if(hovered&&hovered.width>12&&hovered.height>12&&isVisible(doc,hovered.id)&&!isLocked(doc,hovered.id)&&!props.readOnly&&!props.selectionOnly&&!props.dragging&&!('kind'in hovered&&['path','port'].includes(hovered.kind))){
          for(const side of ['top','right','bottom','left'] as const){const [cx,cy]=anchor(hovered,side);overlay.push(h('circle',{cx,cy,r:5,fill:'#fff',stroke:'#4093ef','stroke-width':1.5,'data-quick-port':side,'data-port-owner':hovered.id,role:'button',tabindex:0,'aria-label':`${side} 连接或添加`,style:'cursor:crosshair',onPointerdown:(event:PointerEvent)=>{event.stopPropagation();emit('portDown',hovered.id,side,event)},onKeydown:(event:KeyboardEvent)=>{if(event.key==='Enter'){event.preventDefault();emit('portDown',hovered.id,side,new PointerEvent('pointerdown'))}}}))}
        }
        if (props.sourceId) {
          const n = findObject(doc, props.sourceId)
          if (n) overlay.push(h('rect', { x: n.x - 9, y: n.y - 9, width: n.width + 18, height: n.height + 18, rx: 8, fill: 'none', stroke: '#1769d3', 'stroke-width': 3, 'pointer-events': 'none' }))
        }
        const selectedOwners=new Set(props.selectedIds.flatMap(id=>{const socket=doc.nodes.find(n=>n.id===id)?.socket;return socket?[doc.nodes.find(n=>n.id===id)!.interfaceFor!]:[id]}))
        for(const node of doc.nodes.filter(n=>!(props.selectionOnly||props.readOnly)&&isVisible(doc,n.id)&&!isLocked(doc,n.id)&&n.socket&&(props.connectMode||selectedOwners.has(n.interfaceFor!)))){
          const socket=node.socket!,[x,y]=anchor(node,socket.side),selected=props.selectedIds.includes(node.id),color=socket.direction==='input'?'#1769d3':socket.direction==='output'?'#28775d':'#7557a5'
          const label=`${node.label}（${directionLabels[socket.direction]}）`,left=socket.side==='left'&&x>100||socket.side==='right'&&x>900
          const tx=socket.side==='top'||socket.side==='bottom'?x:left?x-11:x+11,ty=socket.side==='top'?y+18:socket.side==='bottom'?y-12:y+4
          const caption=node.label.length>18?`${node.label.slice(0,17)}…`:node.label,captionWidth=measureText(caption,{family:'MiSans',size:11}).width,centered=socket.side==='top'||socket.side==='bottom',labelX=centered?tx-captionWidth/2:left?tx-captionWidth:tx
          const hitX=Math.min(x-10,labelX),hitY=Math.min(y-10,ty-11),hitRight=Math.max(x+10,labelX+captionWidth),hitBottom=Math.max(y+10,ty+3)
          overlay.push(h('g',{'data-named-port':node.id,tabindex:0,role:'button','aria-label':`接口 ${label}`,'aria-pressed':selected,style:'cursor:crosshair',
            onPointerdown:(event:PointerEvent)=>{event.stopPropagation();emit('namedPortDown',node.id,event)},
            onKeydown:(event:KeyboardEvent)=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();emit('select',node.id,false)}else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();event.stopPropagation();emit('namedPortKey',node.id,(event.key==='ArrowLeft'||event.key==='ArrowUp'?-1:1)*(event.shiftKey?.1:.01))}}},[
            h('title',{},[`${label} · ${socket.key} · ${Math.round(socket.position*100)}%`]),
            h('rect',{x:hitX,y:hitY,width:hitRight-hitX,height:hitBottom-hitY,fill:'transparent'}),h('circle',{cx:x,cy:y,r:10,fill:'transparent'}),h('circle',{cx:x,cy:y,r:selected?7:5.5,fill:selected?color:'#fff',stroke:color,'stroke-width':2}),
            h('text',{x:tx,y:ty,'text-anchor':socket.side==='top'||socket.side==='bottom'?'middle':left?'end':'start','font-size':11,fill:color,stroke:'#fff','stroke-width':3,'paint-order':'stroke','pointer-events':'none'},[caption]),
          ]))
        }
        if (props.selectionRect) overlay.push(h('rect', { ...props.selectionRect, fill: '#2f8af5', 'fill-opacity': 0.08,
          stroke: '#2f8af5', 'stroke-width': 1, 'stroke-dasharray': '4 3', 'pointer-events': 'none', 'data-selection-region': '' }))
      }
      if(props.interactive&&doc.canvas.frame)overlay.push(h('rect',{...doc.canvas.frame,fill:'none',stroke:'#8895a3','stroke-width':1,'stroke-dasharray':'5 5','pointer-events':'none','data-output-frame':''}))
      const scene=createScene(doc,props.showDocumentTitle??doc.publication?.showTitle??!isPaperStyle(doc.style),routes.value)
      const hits=props.interactive?figureHitLayers(scene,doc,{
        down:(id,event,underlay)=>{if((props.selectionOnly||props.readOnly))emit('select',underlay??id,event.shiftKey||event.ctrlKey||event.metaKey);else emit('objectDown',id,event,underlay)},
        select:(id,additive)=>emit('select',id,additive),
        edit:(id,field)=>emit('edit',id,field as TextEditField),
      },{selectionOnly:(props.selectionOnly||props.readOnly),connectMode:props.connectMode,selectedIds:props.selectedIds}):[]
      const viewport = props.viewport ?? (props.interactive?{x:0,y:0,width:doc.canvas.width,height:doc.canvas.height}:outputFrame(doc))
      const grayDefs = props.grayscale ? [h('defs', {}, [h('filter', { id: 'ff-luminance-gray', 'color-interpolation-filters': 'linearRGB' }, [h('feColorMatrix', { type: 'matrix', values: '0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0' })])])] : []
      const paintedScene = props.interactive
        ? [h('g', { 'data-paint-layer': '', 'pointer-events': 'none', 'aria-hidden': 'true', ...(props.grayscale ? { filter: 'url(#ff-luminance-gray)' } : {}) }, scene.map(render))]
        : props.grayscale
          ? [h('g', { filter: 'url(#ff-luminance-gray)' }, scene.map(render))]
          : scene.map(render)
      return h('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: `${viewport.x} ${viewport.y} ${viewport.width} ${viewport.height}`,
        ...(props.interactive?{tabindex:0}:{}),
        width: '100%', height: '100%', role: 'img', 'aria-label': doc.title, 'data-testid': props.interactive ? props.selectionOnly?'capture-canvas':'figure-canvas' : undefined,
        style: `display:block;touch-action:none;font-synthesis:weight style;font-family:${fontStack(props.figure.style.fontFamily)}`,
        onPointerdown: props.interactive ? (e: PointerEvent) => emit('backgroundDown', e) : undefined,
      }, [...grayDefs, ...paintedScene, ...hits, ...overlay])
    }
  },
})
