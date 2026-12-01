import {HarnessClient,type Profile} from '@fastrd/harness-client'
import {projectURL,projectId} from '../product/api'
import type {HarnessKind,HarnessStatus} from '../core/harness'
export interface HarnessTurn{cwd:string;content:string;model?:string;images?:{path:string;dataUrl:string}[];signal:AbortSignal;emit:(type:'assistant.delta'|'activity',text:string)=>void}
export interface HarnessAdapter{status:()=>Promise<HarnessStatus>;send:(input:HarnessTurn)=>Promise<string>;dispose:()=>Promise<void>}
export const generationClient=()=>new HarnessClient({url:location.origin+projectURL('/harness')})
export async function generationProfile(client:HarnessClient,kind:HarnessKind,image=false):Promise<Profile>{const profiles=await client.profiles();const profile=profiles.find(p=>p.provider===kind&&p.apps.includes('fastfigure')&&p.policy==='review'&&(!image||p.capabilities.imageGeneration));if(!profile)throw new Error(image?'未配置可用的图像生成 Harness':'未配置可用的审阅 Harness');return profile}
export class ClientAdapter implements HarnessAdapter{
 private sessionId?:string;private active?:string
 constructor(readonly kind:HarnessKind,private client=generationClient()){}
 async status():Promise<HarnessStatus>{try{const p=await generationProfile(this.client,this.kind);const mcp='mcp' in p.capabilities&&p.capabilities.mcp===true;return{kind:this.kind,state:'ready',version:`FastHarness v1 / ${p.version}`,message:`${p.name} · ${p.model}${mcp?' · MCP':''}`,images:p.capabilities.images}}catch(e){return{kind:this.kind,state:'unavailable',message:(e as Error).message,images:false}}}
 async send(input:HarnessTurn){input.signal.throwIfAborted();const p=await generationProfile(this.client,this.kind);if(input.model&&input.model!==p.model)throw new Error(`模型由 Harness 统一管理：${p.model}`);this.sessionId??=(await this.client.createSession({app:'fastfigure',projectId:projectId(),profileId:p.id,title:'FastFigure 绘图'})).id
 let content=input.content;const images=(input.images??[]).map((image,i)=>{content=content.split(image.path).join(`附图 ${i+1}`);const match=/^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/s.exec(image.dataUrl);if(!match)throw new Error('图片格式无效');return{mediaType:match[1] as 'image/png',base64:match[2]!}})
 const run=await this.client.start(this.sessionId,{content,images});this.active=run.id
 let cancellation:Promise<unknown>|undefined;const abort=()=>{cancellation??=this.client.cancel(run.id);void cancellation.catch(()=>{})};input.signal.addEventListener('abort',abort,{once:true});if(input.signal.aborted)abort()
 try{for await(const event of this.client.events(run.id)){if(event.type==='assistant.delta')input.emit('assistant.delta',String(event.data.text??''));if(event.type==='activity')input.emit('activity',String(event.data.title??'处理中'));if(event.type==='approval.requested'){await this.client.cancel(run.id);throw new Error('审阅配置不能执行工具')}}await cancellation;input.signal.throwIfAborted();const done=await this.client.run(run.id);if(done.status!=='completed')throw new Error(done.error??done.status);return done.output}finally{input.signal.removeEventListener('abort',abort);this.active=undefined}
 }
 exportSession(){return this.sessionId}
 restoreSession(id:string){this.sessionId=id}
 async dispose(){if(this.active)await this.client.cancel(this.active)}
}
