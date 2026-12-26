import {computed, ref} from 'vue'
import {sha256} from '@noble/hashes/sha2.js'
import {bytesToHex} from '@noble/hashes/utils.js'

const prefix='用户导入文件：'

/** Keep the generated file line separate from the author's citation, including older saved charts. */
export function useChartImport(source:string, onChange:(text:string,fileName?:string)=>void) {
  const fileLine=ref(''), citation=ref(''), pending=ref(false), fileError=ref('')
  let revision=0
  function reset(value:string) {
    revision++
    pending.value=false
    fileError.value=''
    const lines=value.split('\n')
    fileLine.value=lines[0]?.startsWith(prefix)?lines.shift()!:''
    citation.value=lines.join('\n')
  }
  reset(source)
  const dataSource=computed(()=>[fileLine.value,citation.value.trim()].filter(Boolean).join('\n'))
  function changeTable(value:unknown) {
    reset(citation.value)
    onChange(String(value))
  }
  async function file(event:Event) {
    const input=event.target as HTMLInputElement, selected=input.files?.[0]
    if(!selected)return
    const request=++revision
    input.value=''
    pending.value=true
    fileError.value=''
    try{
      if(selected.size>60_000)throw new Error('数据文件最多 60 KB')
      const bytes=new Uint8Array(await selected.arrayBuffer())
      if(revision!==request)return
      const name=selected.name.replace(/[\r\n\t]+/g,' ')
      const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
      fileLine.value=`${prefix}${name} · SHA-256 ${bytesToHex(sha256(bytes))}`
      onChange(text,name)
    }catch(e){
      if(revision===request)fileError.value=e instanceof Error?e.message:'读取数据文件失败'
    }finally{
      if(revision===request)pending.value=false
    }
  }
  return {fileLine,citation,dataSource,file,changeTable,reset,pending,fileError}
}
