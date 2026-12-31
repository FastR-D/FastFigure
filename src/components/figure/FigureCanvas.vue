<script setup lang="ts">
import { nextTick,onBeforeUnmount, ref,watch,computed } from 'vue'
import { Box, Image,Button } from '@fastrd/ui-vue'
import { useEditor } from '../../composables/useEditor'
import { constrainDrag,dropContainer,findObject,isLocked,isVisible,subtreeLocked, type Rect } from '../../core/geometry'
import {exportSelection} from '../../core/exportOptions'
import {anchor,type Port} from '../../core/model'
import FigureRenderer from './FigureRenderer'
import ReferenceGuide from '../references/ReferenceGuide.vue'
import SelectionActionBar from '../workspace/SelectionActionBar.vue'
import InlineTextEditor from './InlineTextEditor.vue'
import FigureTextCheckDialog from './FigureTextCheckDialog.vue'
import {edgeWaypointPoints} from '../../core/edgeWaypoints'
import { pathPoints } from '../../core/paths'
import {snapSelection,selectionBounds,type AlignmentGuide,type SpacingGuide} from '../../core/alignmentSnap'
import {useArrowDrawing} from '../../composables/useArrowDrawing'
const editor = useEditor()
const arrowDrawing=useArrowDrawing(editor)
function arrowDown(event:PointerEvent){if(!editor.writable.value)return;const svg=(event.currentTarget as HTMLElement).querySelector<SVGSVGElement>('[data-testid="figure-canvas"]');if(svg)arrowDrawing.down(event,svg)}
function arrowHover(event:PointerEvent){if(panning.value)return;const svg=(event.currentTarget as HTMLElement).querySelector<SVGSVGElement>('[data-testid="figure-canvas"]');if(svg)arrowDrawing.hover(event,svg)}
function arrowFinish(event:MouseEvent){if(editor.arrowDrawMode.value){event.preventDefault();event.stopPropagation();arrowDrawing.finish()}}
const { figure, selectedIds, zoom, showGrid, connectMode, connectionSource } = editor
const selectionRect = ref<Rect | null>(null)
const viewportElement=ref<HTMLElement|null>(null),hoveredId=ref(''),dragging=ref(false),connectorPreview=ref<{x:number;y:number}[]>([]),spacingGuides=ref<SpacingGuide[]>([])
const dropTargetId=ref(''),hud=ref(''),hudPoint=ref({x:0,y:0})
const guides=ref<AlignmentGuide[]>([]),pan=ref({x:0,y:0}),panning=ref(false)
const dropPoint=ref<{x:number;y:number}|null>(null)
watch(editor.libraryDrag.active,value=>{if(!value)dropPoint.value=null})
watch(editor.viewReset,async()=>{
  const viewport=viewportElement.value;if(!viewport)return
  const box=editor.fitTarget.value==='selection'&&selectedIds.value.length?exportSelection(figure.value,{selectedIds:selectedIds.value}).frame:{x:0,y:0,...figure.value.canvas}
  const scale=Math.min((viewport.clientWidth-64)/Math.max(1,box.width),(viewport.clientHeight-64)/Math.max(1,box.height))
  editor.setZoom(scale*figure.value.canvas.width/Math.max(1,viewport.clientWidth-32)*100)
  pan.value={x:0,y:0};viewport.scrollLeft=0;viewport.scrollTop=0;await nextTick()
  const paper=viewport.querySelector<HTMLElement>('.figure-paper'),rect=paper?.getBoundingClientRect(),outer=viewport.getBoundingClientRect();if(!rect)return
  const actual=rect.width/figure.value.canvas.width
  pan.value={x:outer.left+viewport.clientWidth/2-rect.left-(box.x+box.width/2)*actual,y:outer.top+viewport.clientHeight/2-rect.top-(box.y+box.height/2)*actual}
})
let wheelFrame=0,wheelDelta=0,wheelPosition={x:0,y:0}
let cancelActive: (() => void) | undefined
function zoomWheel(event:WheelEvent){
  event.preventDefault();if(cancelActive)return
  const viewport=event.currentTarget as HTMLElement
  wheelDelta+=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?viewport.clientHeight:1);wheelPosition={x:event.clientX,y:event.clientY}
  if(wheelFrame)return
  wheelFrame=requestAnimationFrame(async()=>{
    wheelFrame=0;const paper=viewport.querySelector<HTMLElement>('.figure-paper');if(!paper)return
    const before=paper.getBoundingClientRect(),at={x:(wheelPosition.x-before.left)/before.width,y:(wheelPosition.y-before.top)/before.height},cursor={...wheelPosition}
    editor.setZoom(zoom.value*Math.exp(-wheelDelta*.0015));wheelDelta=0;await nextTick()
    const after=paper.getBoundingClientRect();pan.value={x:pan.value.x+cursor.x-after.left-at.x*after.width,y:pan.value.y+cursor.y-after.top-at.y*after.height}
  })
}
function startPan(event:PointerEvent){
  contextMenu.value=null
  if(event.button!==1&&!(event.button===0&&(editor.spacePan.value||editor.handTool.value)))return
  event.preventDefault();event.stopImmediatePropagation();cancelActive?.();panning.value=true
  const target=event.currentTarget as HTMLElement,start={x:event.clientX,y:event.clientY},origin={...pan.value}
  target.setPointerCapture(event.pointerId)
  const nativeEvents=['mousedown','mousemove','mouseup','auxclick','contextmenu','dragstart','selectstart'] as const
  const suppress=(e:Event)=>{e.preventDefault();e.stopImmediatePropagation()}
  const move=(e:PointerEvent)=>{if(e.pointerId===event.pointerId){suppress(e);pan.value={x:origin.x+e.clientX-start.x,y:origin.y+e.clientY-start.y}}}
  const cleanup=()=>{window.removeEventListener('pointermove',move,true);window.removeEventListener('pointerup',up,true);window.removeEventListener('pointercancel',cancel,true);window.removeEventListener('keydown',key);window.removeEventListener('blur',cancel);target.removeEventListener('lostpointercapture',cancel);nativeEvents.forEach(type=>window.removeEventListener(type,suppress,true));if(target.hasPointerCapture(event.pointerId))target.releasePointerCapture(event.pointerId);panning.value=false;cancelActive=undefined}
  const up=(e:PointerEvent)=>{if(e.pointerId===event.pointerId)cleanup()},cancel=()=>{pan.value=origin;cleanup()},key=(e:KeyboardEvent)=>{if(e.key==='Escape')cancel()}
  nativeEvents.forEach(type=>window.addEventListener(type,suppress,{capture:true,passive:false}))
  window.addEventListener('pointermove',move,{capture:true,passive:false});window.addEventListener('pointerup',up,true);window.addEventListener('pointercancel',cancel,true);window.addEventListener('keydown',key);window.addEventListener('blur',cancel);target.addEventListener('lostpointercapture',cancel);cancelActive=cancel
}
function suppressRightMouse(event:MouseEvent){if(event.button===2||(event.buttons&2)||panning.value){event.preventDefault();event.stopImmediatePropagation()}}
function libraryPoint(event:DragEvent){
  const svg=(event.currentTarget as HTMLElement).querySelector<SVGSVGElement>('[data-testid="figure-canvas"]'),matrix=svg?.getScreenCTM()
  if(!matrix)return null
  const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse())
  return point.x>=0&&point.y>=0&&point.x<=figure.value.canvas.width&&point.y<=figure.value.canvas.height?{x:point.x,y:point.y}:null
}
function libraryOver(event:DragEvent){
  if(!editor.writable.value||!editor.libraryDrag.accepts(event)||panning.value||cancelActive)return
  event.preventDefault();event.stopPropagation();event.dataTransfer!.dropEffect='copy';dropPoint.value=libraryPoint(event)
}
function libraryLeave(event:DragEvent){if(!(event.relatedTarget instanceof Node)||(event.currentTarget as HTMLElement).contains(event.relatedTarget)===false)dropPoint.value=null}
function libraryDrop(event:DragEvent){
  event.preventDefault();event.stopPropagation();dropPoint.value=null
  if(panning.value||cancelActive)return
  const point=libraryPoint(event),item=editor.libraryDrag.take(event)
  if(point&&item)void editor.dropLibraryItem(item,point)
}
function track(event: PointerEvent, move: (point: DOMPoint, start: DOMPoint,event:PointerEvent) => void, done: () => void, cancel: () => void) {
  cancelActive?.()
  const target = event.currentTarget as SVGElement
  const svg = target instanceof SVGSVGElement ? target : target.ownerSVGElement
  if (!svg || event.button !== 0) return
  event.preventDefault()
  const point = (e: PointerEvent) => { const matrix = svg.getScreenCTM(); return matrix ? new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse()) : new DOMPoint() }
  const start = point(event)
  const cleanup = () => {
    window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onCancel);window.removeEventListener('blur',onCancel); window.removeEventListener('keydown', onKey)
    cancelActive = undefined
  }
  const onMove = (e: PointerEvent) => { if (e.pointerId === event.pointerId) move(point(e), start,e) }
  const onUp = (e: PointerEvent) => { if (e.pointerId === event.pointerId) { cleanup(); done() } }
  const onCancel = () => { cleanup(); cancel() }
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel() }
  window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onCancel);window.addEventListener('blur',onCancel); window.addEventListener('keydown', onKey)
  cancelActive = onCancel
}
function startDrag(id: string, event: PointerEvent, underlay?: string) {
  if (event.button !== 0 || cancelActive) return
  if(subtreeLocked(figure.value,id)){editor.select(underlay??id,event.shiftKey);return}
  const previousSelection=underlay&&event.shiftKey?[...selectedIds.value]:undefined
  const wasConnecting = connectMode.value,wasSelected=selectedIds.value.includes(id)
  if (wasConnecting || !selectedIds.value.includes(id)) editor.select(id, event.shiftKey)
  if (wasConnecting || !editor.writable.value) return
  const target=event.currentTarget as SVGElement;(target instanceof SVGSVGElement?target:target.ownerSVGElement)?.focus({preventScroll:true})
  editor.beginDrag()
  const duplicate=event.altKey
  hoveredId.value='';dragging.value=true
  const origin=selectionBounds(figure.value,selectedIds.value),svg=target instanceof SVGSVGElement?target:target.ownerSVGElement,scale=Math.abs(svg?.getScreenCTM()?.a??1)
  let moved=false
  track(event, (point,start,e) => {
    const delta=constrainDrag(point.x-start.x,point.y-start.y,e.shiftKey)
    // Wait for a drag before duplicating. Alt-click alone selects a covered line.
    if(duplicate&&!moved){
      if(Math.hypot(delta.dx,delta.dy)*scale<=3)return
      if(!editor.duplicateSelection(selectedIds.value,{x:0,y:0},true).length){cancelActive?.();return}
      moved=true
    }
    moved ||= Math.hypot(delta.dx,delta.dy)>1
    const wanted={...origin,x:origin.x+delta.dx,y:origin.y+delta.dy},snapped=snapSelection(figure.value,selectedIds.value,wanted,5/scale,editor.snapToGrid.value),current=selectionBounds(figure.value,selectedIds.value)
    if(delta.axis==='x')snapped.y=origin.y
    if(delta.axis==='y')snapped.x=origin.x
    editor.moveSelection(snapped.x-current.x,snapped.y-current.y);const actual=selectionBounds(figure.value,selectedIds.value)
    const target=dropContainer(figure.value,selectedIds.value,{x:actual.x+actual.width/2,y:actual.y+actual.height/2});dropTargetId.value=target
    hudPoint.value={x:actual.x+actual.width/2,y:actual.y+actual.height+18/scale}
    hud.value=`${Math.round(actual.x)}, ${Math.round(actual.y)}${delta.axis==='x'?' · 水平锁定':delta.axis==='y'?' · 垂直锁定':''}${duplicate?' · 复制':''}`
    spacingGuides.value=snapped.spacingGuides.filter(g=>!delta.axis||g.axis===delta.axis)
    guides.value=Math.abs(actual.x-snapped.x)<.01&&Math.abs(actual.y-snapped.y)<.01?snapped.guides.filter(g=>!delta.axis||g.axis===delta.axis):[]
  },()=>{
    guides.value=[];spacingGuides.value=[];dragging.value=false;hud.value=''
    editor.endDrag(moved?dropTargetId.value:undefined);dropTargetId.value=''
    if(!moved&&underlay){
      // Apply Shift once, against the selection before pointer-down on the covering mark.
      if(previousSelection)selectedIds.value=previousSelection
      editor.select(underlay,event.shiftKey)
    }else if(!moved&&event.shiftKey&&wasSelected)editor.select(id,true)
  },()=>{guides.value=[];spacingGuides.value=[];dragging.value=false;hud.value='';dropTargetId.value='';editor.cancelDrag()})
}
function startResize(event: PointerEvent,direction='se') {
  if(!editor.writable.value||event.button!==0||cancelActive)return
  const object=findObject(figure.value,editor.selectedId.value);if(!object||subtreeLocked(figure.value,object.id))return
  const origin={...object},width=object.width,height=object.height,r=(object.rotation??0)*Math.PI/180
  editor.beginDrag();dragging.value=true
  track(event,(point,start,e)=>{
    const dx=(point.x-start.x)*Math.cos(r)+(point.y-start.y)*Math.sin(r),dy=-(point.x-start.x)*Math.sin(r)+(point.y-start.y)*Math.cos(r)
    let w=width+(direction.includes('e')?dx:direction.includes('w')?-dx:0),h=height+(direction.includes('s')?dy:direction.includes('n')?-dy:0)
    if(e.shiftKey){if(direction==='n'||direction==='s')w=h*width/height;else if(direction==='w'||direction==='e')h=w*height/width}
    editor.resize(w,h,e.shiftKey?{width,height}:undefined)
    const current=findObject(figure.value,object.id)!,dw=current.width-width,dh=current.height-height
    const localX=direction.includes('w')?-dw/2:direction.includes('e')?dw/2:0,localY=direction.includes('n')?-dh/2:direction.includes('s')?dh/2:0
    const x=origin.x-dw/2+localX*Math.cos(r)-localY*Math.sin(r),y=origin.y-dh/2+localX*Math.sin(r)+localY*Math.cos(r)
    editor.move(object.id,x-current.x,y-current.y)
    hudPoint.value={x:current.x+current.width/2,y:current.y+current.height+24};hud.value=`${Math.round(current.width)} × ${Math.round(current.height)}`
  },()=>{dragging.value=false;hud.value='';editor.endDrag()},()=>{dragging.value=false;hud.value='';editor.cancelDrag()})
}
function startRotation(event:PointerEvent){
  const o=findObject(figure.value,editor.selectedId.value);if(!o||!editor.writable.value||subtreeLocked(figure.value,o.id)||event.button!==0)return
  const cx=o.x+o.width/2,cy=o.y+o.height/2,rotation=o.rotation??0
  editor.beginDrag();dragging.value=true
  track(event,(p,start,e)=>{let deg=rotation+(Math.atan2(p.y-cy,p.x-cx)-Math.atan2(start.y-cy,start.x-cx))*180/Math.PI;deg=((deg+540)%360)-180;if(e.shiftKey)deg=Math.round(deg/15)*15;editor.setRotation(o.id,deg,true);hudPoint.value={x:cx,y:cy};hud.value=`${Math.round(deg)}°`},()=>{dragging.value=false;hud.value='';editor.endDrag()},()=>{dragging.value=false;hud.value='';editor.cancelDrag()})
}
function editObject(id:string,field:string){if(figure.value.edges.some(e=>e.id===id))editor.editEdgeLabel(id);else editor.beginTextEdit(id,field as Parameters<typeof editor.beginTextEdit>[1])}
function hoverObject(event:PointerEvent){
  if(dragging.value||panning.value||cancelActive||!editor.writable.value)return
  const el=(event.target as Element).closest('[data-object-id],[data-container-handle],[data-port-owner]')
  hoveredId.value=el?.getAttribute('data-port-owner')??el?.getAttribute('data-object-id')??el?.getAttribute('data-container-handle')??''
}
function startPort(id:string,side:Port,event:PointerEvent){
  if(!editor.writable.value||event.button!==0||cancelActive)return
  const o=findObject(figure.value,id);if(!o||isLocked(figure.value,id))return
  if(!event.currentTarget){editor.quickAdd(id,side);return}
  const [x,y]=anchor(o,side);let moved=false,targetId='',targetSide:Port='left'
  connectorPreview.value=[{x,y},{x,y}];dragging.value=true
  track(event,(p,start,e)=>{
    moved ||= Math.hypot(p.x-start.x,p.y-start.y)>4
    targetId=''
    for(const element of document.elementsFromPoint(e.clientX,e.clientY)){
      const hit=element.closest('[data-port-owner],[data-object-id],[data-container-handle]'),key=hit?.getAttribute('data-port-owner')??hit?.getAttribute('data-object-id')??hit?.getAttribute('data-container-handle')
      if(!key||key===id||!isVisible(figure.value,key))continue
      const target=findObject(figure.value,key);if(!target||'kind'in target&&target.kind==='path')continue
      targetId=key;targetSide=(['top','right','bottom','left'] as Port[]).sort((a,b)=>{const pa=anchor(target,a),pb=anchor(target,b);return Math.hypot(p.x-pa[0],p.y-pa[1])-Math.hypot(p.x-pb[0],p.y-pb[1])})[0]!;break
    }
    const target=targetId&&findObject(figure.value,targetId),end=target?anchor(target,targetSide):[p.x,p.y]
    connectorPreview.value=[{x,y},{x:end[0]!,y:end[1]!}]
  },()=>{dragging.value=false;connectorPreview.value=[];if(moved){if(targetId)editor.connectObjects(id,targetId,side,targetSide)}else editor.quickAdd(id,side)},()=>{dragging.value=false;connectorPreview.value=[]})
}
const contextMenu=ref<{x:number;y:number}|null>(null)
const contextActions=computed(()=>[
  {label:'复制',run:editor.copySelection},{label:'粘贴',run:editor.pasteSelection,disabled:!editor.clipboard.value},{label:'复刻 (Ctrl+D)',run:()=>editor.duplicateSelection()},
  {label:'复制样式',run:editor.copyStyle},{label:'粘贴样式',run:editor.pasteStyle,disabled:!editor.styleClipboard.value},
  ...(['front','forward','backward','back'] as const).map((d,i)=>({label:['置顶','上移','下移','置底'][i]!,run:()=>editor.reorderSelection(d)})),
  {label:'编组',run:editor.groupSelection,disabled:!editor.canGroup.value},{label:'取消编组',run:editor.ungroupSelection,disabled:!editor.selectedContainer.value?.parentId},
  {label:editor.selectedObjects.value.every(o=>o.locked)?'解锁':'锁定',run:()=>editor.toggleLocked()},
  {label:editor.selectedObjects.value.some(o=>o.visible===false)?'显示':'隐藏',run:()=>editor.toggleVisible()}, {label:'删除',run:editor.removeSelected},
])
function openContext(event:MouseEvent){
  if(!editor.writable.value)return
  const hit=(event.target as Element).closest('[data-object-id],[data-container-handle],[data-edge-handle]'),id=hit?.getAttribute('data-object-id')??hit?.getAttribute('data-container-handle')??hit?.getAttribute('data-edge-handle')
  if(id&&!selectedIds.value.includes(id))editor.select(id)
  contextMenu.value={x:Math.max(8,Math.min(event.clientX,window.innerWidth-200)),y:Math.max(8,Math.min(event.clientY,window.innerHeight-520))}
}
function startRegion(event: PointerEvent) {
  if (event.button !== 0 || connectMode.value || cancelActive) return
  let region: Rect | null = null
  track(event, (point, start) => {
    region = { x: Math.min(point.x, start.x), y: Math.min(point.y, start.y), width: Math.abs(point.x - start.x), height: Math.abs(point.y - start.y) }
    selectionRect.value = region
  }, () => {
    if (region && region.width > 3 && region.height > 3) editor.selectRegion(region, event.shiftKey)
    else if (!event.shiftKey) editor.select('stage')
    selectionRect.value = null
  }, () => { selectionRect.value = null })
}
function startNamedPort(id:string,event:PointerEvent) {
  if(!editor.writable.value||event.button!==0||cancelActive)return
  if(connectMode.value){editor.select(id);return}
  const node=figure.value.nodes.find(n=>n.id===id);if(!node?.socket)return
  editor.select(id);editor.beginDrag()
  const {x,y,width,height}=node,{side}=node.socket
  track(event,point=>editor.dragNamedPort(id,side==='left'||side==='right'?(point.y-y)/height:(point.x-x)/width),editor.endDrag,editor.cancelDrag)
}
function namedPortKey(id:string,delta:number){const node=figure.value.nodes.find(n=>n.id===id);if(node?.socket){editor.select(id);editor.setNamedPort(id,{position:Math.max(0,Math.min(1,node.socket.position+delta))})}}
function startEdgePoint(id:string,index:number,event:PointerEvent){
  if(!editor.writable.value||event.button!==0||cancelActive)return
  const edge=figure.value.edges.find(e=>e.id===id),origin=edge&&edgeWaypointPoints(figure.value,edge)[index]
  if(!origin)return
  editor.select(id);editor.selectedEdgePoint.value=index;editor.beginDrag()
  track(event,(point,start)=>editor.dragEdgePoint(id,index,{x:origin.x+point.x-start.x,y:origin.y+point.y-start.y}),editor.endDrag,editor.cancelDrag)
}
function edgePointKey(id:string,index:number,dx:number,dy:number){
  const edge=figure.value.edges.find(e=>e.id===id),point=edge&&edgeWaypointPoints(figure.value,edge)[index]
  if(point){editor.select(id);editor.selectedEdgePoint.value=index;editor.setEdgePoint(id,index,{x:point.x+dx,y:point.y+dy})}
}
function startPathPoint(id:string,index:number,event:PointerEvent) {
  if(!editor.writable.value||event.button!==0||cancelActive)return
  const node=figure.value.nodes.find(n=>n.id===id),origin=node&&pathPoints(figure.value,node)[index]
  if(!origin)return
  editor.select(id);editor.selectedPathPoint.value=index;editor.beginDrag()
  track(event,(point,start)=>editor.dragPathPoint(id,index,{x:origin.x+point.x-start.x,y:origin.y+point.y-start.y}),editor.endDrag,editor.cancelDrag)
}
function startPathControl(id:string,index:number,key:'c1'|'c2',event:PointerEvent) {
  if(!editor.writable.value||event.button!==0||cancelActive)return
  const node=figure.value.nodes.find(n=>n.id===id),origin=node&&pathPoints(figure.value,node)[index]?.[key]
  if(!origin)return
  editor.select(id);editor.selectedPathPoint.value=index;editor.beginDrag()
  track(event,(point,start)=>editor.dragPathControl(id,index,key,{x:origin.x+point.x-start.x,y:origin.y+point.y-start.y}),editor.endDrag,editor.cancelDrag)
}
function pathControlKey(id:string,index:number,key:'c1'|'c2',dx:number,dy:number) {
  const node=figure.value.nodes.find(n=>n.id===id),point=node&&pathPoints(figure.value,node)[index]?.[key]
  if(point){editor.select(id);editor.selectedPathPoint.value=index;editor.setPathControl(index,key,{x:point.x+dx,y:point.y+dy})}
}
function pathPointKey(id:string,index:number,dx:number,dy:number) {
  const node=figure.value.nodes.find(n=>n.id===id),point=node&&pathPoints(figure.value,node)[index]
  if(point){editor.select(id);editor.selectedPathPoint.value=index;editor.setPathPoint(index,{x:point.x+dx,y:point.y+dy})}
}
function pathPointRemove(id:string,index:number){editor.select(id);editor.selectedPathPoint.value=index;editor.removePathBend()}
function resizeKey(dx: number, dy: number) {
  const object = findObject(figure.value, editor.selectedId.value)
  if (!object) return
  if (dx) editor.setSize('width', object.width + dx)
  if (dy) editor.setSize('height', object.height + dy)
}
onBeforeUnmount(() => { cancelActive?.();cancelAnimationFrame(wheelFrame); editor.cancelDrag();editor.libraryDrag.clear() })
</script>

<template>
  <Box class="canvas-stage" :class="{ 'with-grid': showGrid, 'is-connecting': connectMode }">
    <Box class="canvas-comparison" :class="{ 'has-reference': editor.activeReference.value && editor.referenceMode.value === 'side' }">
      <ReferenceGuide v-if="editor.referenceMode.value === 'side' && editor.activeReference.value" />
      <Box ref="viewportElement" class="canvas-viewport" :class="{'is-panning':panning,'is-hand':editor.handTool.value||editor.spacePan.value}" @wheel="zoomWheel" @pointerdown.capture="startPan" @mousedown.capture="suppressRightMouse" @mousemove.capture="suppressRightMouse" @mouseup.capture="suppressRightMouse" @auxclick.capture="suppressRightMouse" @contextmenu.capture.prevent.stop="openContext" @dragover="libraryOver" @dragleave="libraryLeave" @drop="libraryDrop">
      <Box class="figure-paper" :class="{'is-drawing':editor.arrowDrawMode.value&&!panning,'is-component-drop':!!dropPoint}" :style="{ width: `${zoom}%`,aspectRatio:`${figure.canvas.width} / ${figure.canvas.height}`,transform:`translate(${pan.x}px,${pan.y}px)` }" @pointerdown.capture="arrowDown" @pointermove.capture="arrowHover;hoverObject($event)" @pointerleave="hoveredId=''" @dblclick.capture="arrowFinish">
        <FigureRenderer :drop-target-id="dropTargetId" :hovered-id="hoveredId" :dragging="dragging" :connector-preview="connectorPreview" :spacing-guides="spacingGuides" @rotate-down="startRotation" @port-down="startPort" :read-only="!editor.writable.value" :figure="figure" :routes="editor.routes.value" :selected-ids="selectedIds" :alignment-guides="guides" :arrow-draft="arrowDrawing.points.value" :arrow-preview="arrowDrawing.preview.value" :selection-rect="selectionRect" :selected-path-point="editor.selectedPathPoint.value" :selected-edge-point="editor.selectedEdgePoint.value" @edge-point-down="startEdgePoint" @edge-point-key="edgePointKey" @edge-point-remove="editor.removeEdgePoint" :source-id="connectionSource ?? ''" :connect-mode="connectMode" interactive @object-down="startDrag" @select="editor.select" @background-down="startRegion" @resize-down="startResize" @resize-key="resizeKey" @edit="editObject" @path-point-down="startPathPoint" @path-point-key="pathPointKey" @path-point-remove="pathPointRemove" @path-control-down="startPathControl" @path-control-key="pathControlKey" @named-port-down="startNamedPort" @named-port-key="namedPortKey" />
        <Box v-if="dropPoint" class="component-drop-marker" data-component-drop aria-hidden="true" :style="{left:`${dropPoint.x/figure.canvas.width*100}%`,top:`${dropPoint.y/figure.canvas.height*100}%`}" />
        <InlineTextEditor />
        <Box v-if="hud" class="manipulation-hud" role="status" :style="{left:`${hudPoint.x/figure.canvas.width*100}%`,top:`${hudPoint.y/figure.canvas.height*100}%`}">{{ hud }}</Box>
        <SelectionActionBar :hidden="dragging||panning||!!editor.textEdit.value||editor.manipulating.value" :pan="pan" />
        <Box v-if="editor.referenceMode.value === 'overlay' && editor.activeReference.value" class="reference-overlay" data-testid="reference-overlay" aria-hidden="true">
          <Image :src="editor.activeReference.value.dataUrl" alt="" :style="{ left: `${editor.activeReference.value.placement.x / figure.canvas.width*100}%`, top: `${editor.activeReference.value.placement.y / figure.canvas.height*100}%`, width: `${editor.activeReference.value.placement.width / figure.canvas.width*100}%`, height: `${editor.activeReference.value.placement.height / figure.canvas.height*100}%`, opacity: editor.referenceOpacity.value }" />
        </Box>
      </Box>
      </Box>
    </Box>
    <Teleport to="body"><Box v-if="contextMenu" class="diagram-menu-backdrop" @pointerdown.self="contextMenu=null" @contextmenu.prevent="contextMenu=null"><Box role="menu" aria-label="画布菜单" class="diagram-context-menu" :style="{left:`${contextMenu.x}px`,top:`${contextMenu.y}px`}" @keydown.esc="contextMenu=null"><Button v-for="action in contextActions" :key="action.label" role="menuitem" variant="quiet" size="sm" :disabled="action.disabled" @click="action.run();contextMenu=null">{{ action.label }}</Button></Box></Box></Teleport>
    <FigureTextCheckDialog :open="editor.textCheckOpen.value" @close="editor.textCheckOpen.value=false" />
  </Box>
</template>

<style scoped>
.diagram-menu-backdrop{position:fixed;inset:0;z-index:1000}.diagram-context-menu{position:absolute;display:grid;width:190px;max-height:calc(100vh - 16px);overflow:auto;padding:6px;background:var(--fastui-surface,#fff);border:1px solid var(--fastui-border,#dce2ea);box-shadow:0 8px 32px #14243a26;border-radius:10px}.diagram-context-menu :deep(button){justify-content:flex-start;text-align:left}
</style>
