<script setup lang="ts">
import { computed,ref,watch } from 'vue'
import { Modal, Header, Heading, Text, ModalBody, Footer, Button, Box,Select,Field,TextField } from '@fastrd/ui-vue'
import { Icon } from '../ui'
import IconButton from '../ui/IconButton.vue'
import { useEditor } from '../../composables/useEditor'
import { exportPublicationSvg,exportSvg } from '../../core/svg'
import { downloadFile, exportPng, pngSize,copySvg,copyPng,printVectorPdf } from '../../core/export'
import TextCheckReport from '../figure/TextCheckReport.vue'
import {checkFigureText} from '../../core/figureTextCheck'
import PublicationReport from '../figure/PublicationReport.vue'
import {checkPublication} from '../../core/publication'
import { activeProject } from '../../product/context'
import { reportActivity } from '../../product/telemetry'
const props=defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()
const editor = useEditor()
const textCheck=computed(()=>props.open?checkFigureText(editor.figure.value):null)
const publication=computed(()=>editor.figure.value.publication)
const publicationCheck=computed(()=>props.open&&publication.value?checkPublication(editor.figure.value,publication.value):null)
let requestId=0
function close(){requestId++;emit('close')}
function configurePublication(){close();editor.publicationOpen.value=true}
function locateText(id:string){editor.select(id);close()}
const error=ref(''),confirmation=ref('')
const exporting=ref(false)
const scale=ref<1|2|3|4>(2),transparent=ref(false),selectionOnly=ref(false)
const hasSelection=computed(()=>editor.selectedIds.value.some(id=>id!=='stage'))
const options=computed(()=>({scale:scale.value,transparent:transparent.value,...(selectionOnly.value&&editor.selectedIds.value.length?{selectedIds:editor.selectedIds.value}:{})}))
const pngDimensions=computed(()=>pngSize(editor.figure.value,options.value))
async function extra(action:'svg'|'png'|'pdf'){if(unavailable.value)return;exporting.value=true;error.value='';confirmation.value='';try{const resourceId=activeProject.value?.id||'';if(action==='svg')await copySvg(editor.figure.value,options.value);else if(action==='png')await copyPng(editor.figure.value,options.value);else await printVectorPdf(editor.figure.value,options.value);void reportActivity('export','exports_count',1,resourceId);confirmation.value=action==='pdf'?'已打开矢量打印窗口':'已复制到剪贴板';editor.notice.value=confirmation.value}catch(e){error.value=(e as Error).message}finally{exporting.value=false}}
const format = ref<'svg' | 'png' | 'json'>('svg')
const unavailable=computed(()=>exporting.value||(selectionOnly.value&&(!hasSelection.value||format.value==='json')))
const includeSource = ref(false)
watch([()=>props.open,format,selectionOnly],()=>{includeSource.value=false})
const editableSvg=computed(()=>format.value==='svg'&&includeSource.value&&!selectionOnly.value)
const formats = [
  { id: 'svg', title: 'SVG 矢量图', note: '投稿用矢量文字和图形，默认不含工程数据', ext: '.svg' },
  { id: 'png', title: 'PNG 图片', note: '高清图片，可选择倍率、透明背景与选区', ext: '.png' },
  { id: 'json', title: 'FastFigure 工程', note: '完整保存结构、参数与样式，便于继续编辑', ext: '.json' },
] as const
async function run() {
  if(unavailable.value)return
  const resourceId=activeProject.value?.id||''
  const request=++requestId
  error.value=''
  exporting.value=true
  try {
  const doc = editor.figure.value, filename = doc.title.replace(/[\\/:*?"<>|]/g, '_')
  if (format.value === 'svg') {
    const svg=editableSvg.value?exportSvg(doc,options.value):exportPublicationSvg(doc,options.value)
    downloadFile(filename+(editableSvg.value?'.editable.svg':'.svg'),svg,'image/svg+xml')
  }
  else if (format.value === 'png') {
    const png=await exportPng(doc,options.value)
    if(request!==requestId)return
    downloadFile(`${filename}.png`, png, 'image/png')
  }
  else downloadFile(`${filename}.fastfigure.json`, JSON.stringify(doc, null, 2), 'application/json')
  void reportActivity('export','exports_count',1,resourceId)
  editor.notice.value = '图件已导出'; close()
  }catch(e){if(request===requestId)error.value=e instanceof Error?e.message:'导出失败'}finally{exporting.value=false}
}
</script>

<template>
  <Modal :open="open" label="导出图件" class="export-dialog" @close="close">
    <Header><Box><Heading>导出图件</Heading><Text class="muted-caption">选择适合下一步工作的格式</Text></Box><IconButton icon="close" label="关闭导出" @click="close" /></Header>
    <ModalBody>
      <Box class="pro-export-options"><Field><Text>PNG 倍率</Text><Select :value="String(scale)" :options="[1,2,3,4].map(n=>({value:String(n),label:`${n}x`}))" aria-label="PNG 倍率" @change="scale=Number($event) as 1|2|3|4" /></Field><Button size="sm" :aria-pressed="transparent" @click="transparent=!transparent">透明背景</Button><Button size="sm" :aria-pressed="selectionOnly" :disabled="exporting||format==='json'||(!selectionOnly&&!hasSelection)" @click="selectionOnly=!selectionOnly">仅导出选区</Button></Box>
      <Text v-if="selectionOnly" class="muted-caption">{{ hasSelection?'仅导出选区时不能下载完整工程。':'选区已失效，请重新选择对象或关闭仅导出选区。' }}</Text>
      <Box class="pro-export-options"><Button size="sm" :disabled="unavailable" @click="extra('svg')">复制 SVG</Button><Button size="sm" :disabled="unavailable" @click="extra('png')">复制 PNG</Button><Button size="sm" :disabled="unavailable" @click="extra('pdf')">导出矢量 PDF</Button></Box>
      <Button v-for="item in formats" :key="item.id" variant="quiet" class="export-format" :disabled="exporting||(selectionOnly&&item.id==='json')" :aria-pressed="format === item.id" @click="format = item.id">
        <Box class="format-extension">{{ item.ext }}</Box><Box><Text class="selection-title">{{ item.title }}</Text><Text class="muted-caption">{{ item.note }}</Text></Box><Icon v-if="format === item.id" name="check" />
      </Button>
      <Field v-if="format==='svg'&&!selectionOnly" class="checkbox-field">
        <TextField v-model="includeSource" type="checkbox" aria-label="下载可回编 SVG" />
        <Text>下载可回编 SVG（包含工程元数据）</Text>
      </Field>
      <Box class="export-note"><Icon name="info" /><Text v-if="editableSvg">可回编文件可能包含隐藏对象、未绘制的原始数据列与来源记录。仅在需要继续编辑时使用。</Text><Text v-else-if="format==='json'">工程文件始终保存整图、参考图和原始数据，分享前请核对内容。</Text><Text v-else>复制 SVG 和打印 PDF 始终使用投稿版。裁切画框不会删除框外内容或嵌入图片中的像素，分享前请移除敏感素材。</Text></Box>
      <Text v-if="format==='png'" class="muted-caption">PNG 尺寸 {{ pngDimensions.width }} × {{ pngDimensions.height }} 像素，沿用当前出图区域和工程标题设置。</Text>
      <Box v-if="confirmation" role="status" class="export-copy-toast"><Icon name="check" /><Text>{{ confirmation }}</Text></Box>
      <Text v-if="error" class="error-text" role="alert">{{ error }}</Text>
      <Text v-if="editor.blockedRoutes.value.length" class="error-text" role="status">当前有 {{ editor.blockedRoutes.value.length }} 条受阻连线，导出中保留红色虚线标记；可返回画布调整布局或端口。</Text>
      <TextCheckReport v-if="textCheck" :report="textCheck" @locate="locateText" />
      <Button size="sm" :disabled="exporting" @click="configurePublication"><Icon name="ruler" />{{ publication?'调整论文尺寸':'设置论文尺寸' }}</Button>
      <Text v-if="publication" class="muted-caption">SVG 整图宽 {{ publication.widthMm }} mm；{{ publication.showTitle&&!editor.figure.value.canvas.titleHidden?'显示':'隐藏' }}工程标题。工程 JSON 保留论文尺寸设置。</Text>
      <PublicationReport v-if="publicationCheck&&publication" :report="publicationCheck" :settings="publication" @locate="locateText" />
    </ModalBody>
    <Footer><Button @click="close">取消</Button><Button variant="primary" :disabled="unavailable" @click="run"><Icon name="export" />{{ exporting?'正在导出…':'下载文件' }}</Button></Footer>
  </Modal>
</template>

<style scoped>.export-copy-toast{display:flex;align-items:center;gap:8px;padding:10px;background:var(--fastui-surface,#f2f7ff);border-radius:8px}.pro-export-options{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:8px 0}.pro-export-options label{display:flex;align-items:center;gap:6px}</style>
