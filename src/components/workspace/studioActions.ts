import type { Editor } from '../../composables/useEditor'
import type { NodeKind } from '../../core/model'
import { showsCanvasTitle } from '../../core/svg'
export const studioShapes: {kind:NodeKind|'container';label:string;glyph:string;keywords:string}[] = [
  {kind:'rectangle',label:'矩形',glyph:'▭',keywords:'rectangle'}, {kind:'ellipse',label:'椭圆',glyph:'○',keywords:'ellipse circle'},
  {kind:'diamond',label:'菱形',glyph:'◇',keywords:'diamond'}, {kind:'cylinder',label:'圆柱',glyph:'▱',keywords:'cylinder database'},
  {kind:'hexagon',label:'六边形',glyph:'⬡',keywords:'hexagon'}, {kind:'parallelogram',label:'平行四边形',glyph:'▱',keywords:'parallelogram'},
  {kind:'triangle',label:'三角形',glyph:'△',keywords:'triangle'}, {kind:'callout',label:'注释',glyph:'▤',keywords:'callout'},
  {kind:'document',label:'文档',glyph:'▧',keywords:'document'}, {kind:'text',label:'文字',glyph:'T',keywords:'text'},
  {kind:'container',label:'容器',glyph:'⊞',keywords:'container frame'},
]
export function addStudioShape(editor:Editor,shape:typeof studioShapes[number]){editor.selectTool('select');if(shape.kind==='container')editor.addContainer();else editor.addNode(shape.kind,shape.kind==='text'?'文字':shape.label)}
export function studioTools(editor:Editor){
 const figure=editor.figure.value, titleHidden=figure.canvas.titleHidden===true
 return [
  {label:'自动布局',icon:'layers',run:()=>{editor.layoutDialogOpen.value=true}},
  {label:'多子图编排',icon:'grid',run:()=>{editor.panelLayoutOpen.value=true}},
  {label:'添加引线注释',icon:'chat',run:()=>{editor.calloutOpen.value=true}},
  {label:'放大选中局部',icon:'search',disabled:!editor.selectedObjects.value.length||editor.selectedIds.value.length>24||editor.selectedObjects.value.some(o=>!o.parentId||'interfaceFor'in o&&o.interfaceFor),run:()=>{editor.detailInsetOpen.value=true}},
  {label:'检查文字',icon:'notes',run:()=>{editor.textCheckOpen.value=true}},
  ...(titleHidden||showsCanvasTitle(figure)?[{
    label:titleHidden?'恢复画板标题':'移除画板标题',
    icon:titleHidden?'eye':'eye-off',
    run:()=>editor.update(doc=>{if(titleHidden)delete doc.canvas.titleHidden;else doc.canvas.titleHidden=true}),
  }]:[]),
  {label:'论文尺寸与可读性',icon:'ruler',run:()=>{editor.publicationOpen.value=true}},
  ...(['center','format','fit-text','match-size','line-style'] as const).map((kind,i)=>({label:['素材快速居中','统一素材格式','适配文字框','统一素材尺寸','统一连线样式'][i]!,icon:'diagram',disabled:!editor.selectedIds.value.length,run:()=>{editor.materialEdit.value=kind}})),
]}
