<script setup lang="ts">
import {computed,ref} from 'vue'
import {Box,Button,Disclosure,DisclosureTrigger,Field,Heading,Image,Select,Text,TextField} from '@fastrd/ui-vue'
import {ErrorMessage} from '../ui'
import {useEditor} from '../../composables/useEditor'
import {downloadFile} from '../../core/export'
import {captureReferenceClip,placeReferenceClip,type ReferenceClip} from '../../core/referenceClips'
import {referencePurposeLabels,type ReferenceGuide,type ReferencePurpose} from '../../core/referenceInputs'
import ReferenceGuideFields from './ReferenceGuideFields.vue'
import ReferencePreview from './ReferencePreview'

const props=defineProps<{capture:boolean}>()
const emit=defineEmits<{back:[]}>()
const editor=useEditor(),library=editor.referenceClips(),image=editor.activeReference
const naming=ref(props.capture),name=ref(image.value?.title??''),query=ref(''),purpose=ref<ReferencePurpose>('layout')
const guide=ref<ReferenceGuide>({borrow:'',avoid:'',target:''})
const error=ref(''),message=ref(''),busy=ref(false)
const disabled=computed(()=>!library.ready.value||library.saving.value||busy.value)
const purposes=Object.entries(referencePurposeLabels).map(([value,label])=>({value,label}))
const filtered=computed(()=>library.assets.value.filter(a=>
  [a.title,a.citation,a.clip.origin.fileName,referencePurposeLabels[a.clip.purpose],...Object.values(a.clip.guide)]
    .join(' ').toLowerCase().includes(query.value.trim().toLowerCase())))
async function run(action:()=>void|Promise<void>){
  if(busy.value)return
  busy.value=true;error.value='';message.value=''
  try{await action()}catch(e){error.value=e instanceof Error&&!('issues'in e)&&!(e instanceof SyntaxError)?e.message:'片段内容无效，请核对图片和备份文件'}
  finally{busy.value=false}
}
async function saveSelection(){
  const doc=editor.figure.value,id=image.value!.id,region={...editor.evidenceRegion.value}
  const clip=await captureReferenceClip(doc,id,region,name.value,purpose.value,{...guide.value})
  if(doc!==editor.figure.value||image.value?.id!==id)throw new Error('原图或工程已变化，请重新选择区域')
  library.save(clip)
  query.value='';naming.value=false;message.value='已加入片段库，原图保留在当前工程中'
}
function useClip(clip:ReferenceClip,assistant:boolean){
  const existing=editor.figure.value.references.find(i=>i.sha256===clip.sha256)
  const ref=existing??placeReferenceClip(clip,editor.currentContainer.value)
  if(existing&&!existing.clip)throw new Error('该图片已作为普通参考图加入工程，请直接使用现有图片')
  if(!existing&&!editor.addReference(ref))throw new Error(editor.notice.value)
  editor.referenceId.value=ref.id
  if(assistant){editor.assistantReferenceId.value=ref.id;editor.openAssistant()}
  else emit('back')
}
function backup(){
  downloadFile('fastfigure-clips.json',JSON.stringify({version:1,assets:library.assets.value}),'application/json')
}
function restoreFile(event:Event){
  const input=event.target as HTMLInputElement,file=input.files?.[0]
  input.value=''
  if(file)void run(async()=>{
    if(file.size>3_600_000)throw new Error('备份文件超过 3.6 MB')
    const count=library.importBackup(await file.text())
    message.value=`导入 ${count} 张片段，已跳过重复图片`
  })
}
</script>
<template>
  <Box class="reference-clips">
    <Text class="panel-description">参考片段只存入个人云端素材库，加入工程后才随图件同步。请使用有权保存的图片。</Text>
    <ErrorMessage v-if="error||library.error.value" :message="error||library.error.value" />
    <Button v-if="library.error.value" size="xs" :disabled="busy||library.saving.value" @click="run(library.reload)">重新加载云端片段</Button>
    <Text v-if="library.saving.value||(!library.ready.value&&!library.error.value)" role="status" class="muted-caption">正在同步参考片段…</Text>
    <Text v-else-if="message&&!library.error.value" role="status" class="muted-caption">{{ message }}</Text>
    <template v-if="naming&&image&&!image.clip&&!image.generated">
      <Heading>保存选定区域</Heading>
      <ReferencePreview :image="image" :region="editor.evidenceRegion.value" />
      <Text class="muted-caption">仅保存框内像素和出处。原文件缓存缺失时从预览图裁取。</Text>
      <Field><Text>片段名称</Text><TextField v-model="name" aria-label="片段名称" maxlength="100" :disabled="busy" /></Field>
      <Field><Text>默认用途</Text><Select :options="purposes" :value="purpose" aria-label="片段用途" :disabled="busy" @change="purpose=$event as ReferencePurpose" /></Field>
      <ReferenceGuideFields :guide="guide" :disabled="busy" @change="guide=$event" />
      <Button variant="primary" :disabled="disabled||!name.trim()||!guide.borrow.trim()" @click="run(saveSelection)">保存到个人片段库</Button>
      <Button size="xs" variant="quiet" :disabled="busy" @click="emit('back')">返回调整区域</Button>
    </template>
    <template v-else>
      <Heading>个人参考片段 · {{ library.assets.value.length }} / 12</Heading>
      <TextField v-if="library.assets.value.length" v-model="query" aria-label="搜索参考片段" placeholder="搜索名称、出处或借鉴要求" />
      <Text v-if="!filtered.length&&library.ready.value" class="muted-caption">{{ query?'没有匹配的参考片段':'导入论文插图后，在原图区域框选并保存片段。' }}</Text>
      <Button v-if="library.removed.value" size="xs" :disabled="disabled" @click="run(library.restore)">撤销移除</Button>
      <Box v-for="clip in filtered" :key="clip.sha256" class="reference-clip-item">
        <Image :src="clip.dataUrl" :alt="clip.title" />
        <Text>{{ clip.title }} · {{ referencePurposeLabels[clip.clip.purpose] }}</Text>
        <Text class="muted-caption">{{ clip.citation }} · {{ clip.clip.origin.quality==='original'?'原图':'预览图' }}裁片</Text>
        <Text>借鉴 {{ clip.clip.guide.borrow }}</Text>
        <Text v-if="clip.clip.guide.avoid">避开 {{ clip.clip.guide.avoid }}</Text>
        <Text v-if="clip.clip.guide.target">用于 {{ clip.clip.guide.target }}</Text>
        <Box class="reference-clip-actions">
          <Button size="xs" :disabled="busy" @click="run(()=>useClip(clip,false))">加入本图</Button>
          <Button size="xs" variant="primary" :disabled="busy" title="加入本图并勾选为助手附件，发送前可调整要求" @click="run(()=>useClip(clip,true))">附给助手</Button>
          <Button size="xs" variant="quiet" :disabled="disabled" @click="run(()=>library.remove(clip))">移除</Button>
        </Box>
      </Box>
    </template>
    <Disclosure>
      <DisclosureTrigger size="xs">片段库备份与导入</DisclosureTrigger>
      <Text class="muted-caption">备份含裁片和出处，最多 3.6 MB。导入时保留库内同图的原有要求。</Text>
      <Button size="xs" :disabled="!library.assets.value.length" @click="backup">导出片段库</Button>
      <TextField type="file" accept=".json,application/json" aria-label="导入参考片段库" :disabled="disabled" @change="restoreFile" />
    </Disclosure>
  </Box>
</template>
