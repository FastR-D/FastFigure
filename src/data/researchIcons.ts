import type {StructureType} from '../core/structures.ts'

interface ModuleChoice {name:string;label:string;type:StructureType}
interface Concept {terms:string[];icons:string[];module?:ModuleChoice}

// The same vocabulary is used for native modules, the icon palette and the compact assistant catalogue.
// Icon suggestions are visual cues. They do not change layer locks or infer scientific relationships.
const concepts:Concept[]=[
  {terms:['冻结编码器','冻结的编码器','冻结主干','frozen encoder','frozen backbone'],icons:['paper:lock','mdi:lock-outline'],module:{name:'冻结编码器',label:'Frozen encoder',type:'encoder'}},
  {terms:['可训练编码器','微调编码器','trainable encoder','fine-tuned encoder'],icons:['paper:fire'],module:{name:'可训练编码器',label:'Trainable encoder',type:'encoder'}},
  {terms:['可训练','微调','火焰','fine tuning','fine-tuning','finetune','trainable'],icons:['paper:fire']},
  {terms:['冻结','固定权重','frozen','freeze'],icons:['paper:lock','mdi:lock-outline']},
  {terms:['向量检索','检索增强','检索器','rag','vector search','retrieval','retriever','top-k'],icons:['paper:search','mdi:magnify','mdi:database-outline'],module:{name:'向量检索器',label:'Retriever',type:'retriever'}},
  {terms:['向量库','向量数据库','记忆库','向量索引','vector store','vector database','kv cache','key-value memory'],icons:['mdi:database-outline','mdi:memory'],module:{name:'键值记忆库',label:'Memory',type:'memory'}},
  {terms:['嵌入','向量嵌入','词向量','embedding','embeddings','feature map'],icons:['mdi:layers-triple','mdi:cube-outline']},
  {terms:['多模态融合','特征融合','feature fusion','multimodal fusion'],icons:['mdi:vector-combine','mdi:merge'],module:{name:'特征融合',label:'Fusion',type:'fusion'}},
  {terms:['智能体','agent','agents','agentic'],icons:['mdi:robot-outline','paper:thought','paper:tool']},
  {terms:['工具调用','函数调用','tool use','function calling','tool calling'],icons:['paper:tool','mdi:api']},
  {terms:['大语言模型','大模型','语言模型','llm','llms','language model'],icons:['paper:chat','mdi:brain']},
  {terms:['思维链','推理','chain of thought','reasoning','cot'],icons:['paper:thought']},
  {terms:['多模态','multimodal','vision-language','vlm'],icons:['mdi:image-outline','paper:chat','mdi:microphone-outline']},
  {terms:['消融实验','消融对比','ablation','ablations'],icons:['mdi:chart-bar','mdi:flask-outline']},
]

export function mentionsIconTerm(query:string,term:string){
  const needle=term.toLowerCase()
  if(!needle)return false
  if(!/^[a-z0-9]/.test(needle))return query.includes(needle)
  // "storage" and "capital" must not activate RAG and API.
  let start=query.indexOf(needle)
  while(start!==-1){
    if(!/[a-z0-9]/.test(query[start-1]??'')&&!/[a-z0-9]/.test(query[start+needle.length]??''))return true
    start=query.indexOf(needle,start+1)
  }
  return false
}

export function researchMatches(input:string){
  const query=input.toLowerCase().trim().replace(/\s+/g,' ')
  const matches=concepts.filter(c=>c.terms.some(term=>mentionsIconTerm(query,term)))
  const iconIds=[...new Set(matches.flatMap(c=>c.icons))]
  const modules=matches.flatMap(c=>c.module?[{...c.module,iconId:c.icons[0]!}]:[])
  return {iconIds,modules}
}
