import {Buffer} from 'buffer'
import {readFile} from './workspace'
import {generationClient,generationProfile} from './adapter'
import {projectId} from '../product/api'
import type {HarnessStatus} from '../core/harness'
export interface DraftImageResult{bytes:Buffer;revisedPrompt?:string;inputImages?:{path:string;sha256:string}[];imageModel?:string}
export interface DraftImageTurn{cwd:string;content:string;model?:string;paths:string[];signal:AbortSignal;emit:(message:string)=>void}
export interface DraftImageAdapter{status:()=>Promise<HarnessStatus>;send:(input:DraftImageTurn)=>Promise<DraftImageResult>;dispose:()=>Promise<void>}
export class ClientImageDraftAdapter implements DraftImageAdapter{
 private client?: ReturnType<typeof generationClient>;private active?:string
 async status():Promise<HarnessStatus>{try{const p=await generationProfile(generationClient(),'codex',true);return{kind:'codex',state:'ready',version:`FastHarness v1 / ${p.version}`,message:`${p.name} · ${p.model}`,images:true}}catch(e){return{kind:'codex',state:'unavailable',message:(e as Error).message,images:false}}}
 async send(input:DraftImageTurn):Promise<DraftImageResult>{const client=generationClient();this.client=client;const p=await generationProfile(client,'codex',true);if(input.model&&p.model!==input.model)throw new Error(`模型由 Harness 统一管理：${p.model}`);const session=await client.createSession({app:'fastfigure',projectId:projectId(),profileId:p.id,title:'FastFigure 图像草稿'});let content=input.content
 const images=await Promise.all(input.paths.map(async(path,index)=>{content=content.split(path).join(`附图 ${index+1}`);const bytes=await readFile(path);return{mediaType:(bytes[0]===137?'image/png':bytes[0]===255?'image/jpeg':'image/webp') as 'image/png',base64:bytes.toString('base64')}}));input.signal.throwIfAborted();const run=await client.start(session.id,{task:'image',content,images});this.active=run.id
 let artifact:string|undefined;let cancel:Promise<unknown>|undefined;const abort=()=>{cancel??=client.cancel(run.id);void cancel.catch(()=>{})};input.signal.addEventListener('abort',abort,{once:true});if(input.signal.aborted)abort()
 try{for await(const event of client.events(run.id)){if(event.type==='activity')input.emit(String(event.data.title??'生成中'));if(event.type==='artifact.created')artifact=String(event.data.artifactId)}await cancel;input.signal.throwIfAborted();const done=await client.run(run.id);if(done.status!=='completed'||!artifact)throw new Error(done.error??'Harness 未返回图片');const result=await client.artifact(run.id,artifact) as {base64:string;revisedPrompt?:string;imageModel?:string;inputImages?:{index:number;sha256:string}[]};return{bytes:Buffer.from(result.base64,'base64'),...(result.revisedPrompt?{revisedPrompt:result.revisedPrompt}:{}),...(result.imageModel?{imageModel:result.imageModel}:{}),...(result.inputImages?{inputImages:result.inputImages.map(row=>{const path=input.paths[row.index];if(!path)throw new Error('参考图指纹不属于本轮');return{path,sha256:row.sha256}})}:{})}}finally{input.signal.removeEventListener('abort',abort);this.active=undefined}}
 async dispose(){if(this.active)await this.client?.cancel(this.active)}
}
