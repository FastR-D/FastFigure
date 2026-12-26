import { clone, type FigureDocument } from './model'
import {exportSelection,vectorSize,type ExportOptions} from './exportOptions'
import {exportPublicationSvg} from './svg'
import { isPaperStyle } from './paperStyle'
import fontStyles from '../styles/fonts.css?raw'

export function pngSize(doc: FigureDocument,options:ExportOptions={}) {
  const {frame} = exportSelection(doc,options),scale=options.scale??2
  return { width: Math.round(frame.width * scale), height: Math.round(frame.height * scale) }
}

export async function exportPng(doc: FigureDocument,options:ExportOptions={}): Promise<Blob> {
  const snapshot = clone(doc), {frame} = exportSelection(snapshot,options), { width, height } = pngSize(snapshot,options)
  const { rasterizeFigure } = await import('./figureRaster')
  const { canvas } = await rasterizeFigure(snapshot, frame, width, height, options.selectedIds?.length?false:snapshot.publication?.showTitle ?? !isPaperStyle(snapshot.style),options)
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG 编码失败，请重试')), 'image/png'))
}

export function downloadFile(name: string, content: string | Blob, type: string) {
  const url = URL.createObjectURL(typeof content === 'string' ? new Blob([content], { type }) : content)
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = name; anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function copySvg(doc:FigureDocument,options:ExportOptions={}){await navigator.clipboard.writeText(exportPublicationSvg(doc,options))}
export async function copyPng(doc:FigureDocument,options:ExportOptions={}){
  if(typeof ClipboardItem==='undefined'||!navigator.clipboard?.write)throw new Error('此浏览器不支持复制 PNG，请下载文件')
  await navigator.clipboard.write([new ClipboardItem({'image/png':exportPng(doc,options)})])
}
export function printVectorPdf(doc:FigureDocument,options:ExportOptions={}) {
  const {frame}=exportSelection(doc,options),popup=window.open('','_blank')
  if(!popup)throw new Error('请允许弹出打印窗口后重试')
  const svg=exportPublicationSvg(doc,options)
  const size=vectorSize(doc,frame,!!options.selectedIds?.length)
  const width=typeof size.width==='number'?size.width+'px':size.width
  const height=typeof size.height==='number'?size.height+'px':size.height
  popup.document.open();popup.document.write(`<!doctype html><html><head><title>FastFigure PDF</title><style>${fontStyles}@page{size:${width} ${height};margin:0}html,body{margin:0;padding:0;width:${width};height:${height}}svg{display:block;width:100%;height:100%}*{print-color-adjust:exact;-webkit-print-color-adjust:exact}</style></head><body>${svg}</body></html>`);popup.document.close()
  return Promise.all([popup.document.fonts.ready,...Array.from(popup.document.images).map(image=>image.decode().catch(()=>undefined))]).then(()=>{popup.focus();popup.print()})
}
