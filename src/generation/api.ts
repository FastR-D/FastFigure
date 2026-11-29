import {activeAccess} from '../product/context'
import {historyPersistenceError} from '../product/generation-state'
import {records,putRecord} from '../product/api'
import {HarnessService} from './service'
import {ImageDraftService} from './image-service'
import {ComponentLibraryStore} from './library'
import type {HarnessEvent,HarnessKind} from '../core/harness'
const library=new ComponentLibraryStore()
export const generation=new HarnessService(undefined,library),drafts=new ImageDraftService()
const json=(value:unknown)=>Response.json(value)
const binary=(image:{bytes:Uint8Array;contentType?:string;mime?:string})=>new Response(new Uint8Array(image.bytes),{headers:{'Content-Type':image.contentType??image.mime??'application/octet-stream'}})
let historyRevision=0,loaded:Promise<void>|undefined,writing=Promise.resolve()
async function loadHistory(){await(loaded??=records<ReturnType<HarnessService['checkpoint']>>('history').then(rows=>{const row=rows.find(row=>row.id==='generation');if(row){generation.restoreCheckpoint(row.data);historyRevision=row.revision}}).catch(error=>{loaded=undefined;throw error}))}
function persistHistory(){const state=generation.checkpoint();writing=writing.catch(()=>{}).then(async()=>{const saved=await putRecord('history','generation',historyRevision,state);historyRevision=saved.revision;historyPersistenceError.value=''});void writing.catch(error=>{historyPersistenceError.value=`生成历史尚未保存：${(error as Error).message}`});return writing}
const imageURLs=new Map<string,string>()
export function draftImageURL(id:string){if(!imageURLs.has(id)){const image=drafts.image(id);imageURLs.set(id,URL.createObjectURL(new Blob([new Uint8Array(image.bytes)],{type:image.mime})))}return imageURLs.get(id)!}
// Local application commands: all graph compilation and validation execute in the browser.
// Only project storage and Harness execution use HTTP, through the authenticated Go service.
export async function figureFetch(input:RequestInfo|URL,init?:RequestInit):Promise<Response>{
 const url=new URL(String(input),location.origin),path=url.pathname,method=init?.method??'GET';if(!/^\/api\/(harness|image-drafts|component-library)\//.test(path)&&!['/api/harness/status','/api/harness/sessions'].includes(path))return fetch(input,init)
 if(activeAccess.value&&(!activeAccess.value.canRead||(method!=='GET'&&!activeAccess.value.canWrite)||(!path.startsWith('/api/component-library/')&&!activeAccess.value.canUseHarness)))return Response.json({error:'当前角色不允许此操作'},{status:403})
 try{await loadHistory();init?.signal?.throwIfAborted();const body=typeof init?.body==='string'?JSON.parse(init.body):undefined
 if(path.startsWith('/api/component-library/')){
  await library.refresh();const rest=path.slice('/api/component-library/'.length),query=Object.fromEntries(url.searchParams)
  if(rest==='status')return json(library.status())
  if(rest==='content-matches')return json(library.contentMatches(body))
  if(rest==='snapshots')return json(method==='GET'?library.list(query):await library.publish(body))
  const parts=rest.split('/');if(parts[0]==='snapshots')return json(parts[2]==='state'?await library.setState(parts[1]!,body):library.read(parts[1]!))
  if(rest==='feedback')return json(library.listFeedback(query))
  if(rest==='feedback/export'){const data=library.feedbackExport(query),lines=[{format:'fastfigure.feedback-export-start',version:1,cases:data.ids.length,sequence:data.sequence},...data.ids.map(id=>library.readFeedbackCase(id)),{format:'fastfigure.feedback-export-end',version:1,cases:data.ids.length,sequence:data.sequence}];return new Response(lines.map(x=>JSON.stringify(x)).join('\n')+'\n',{headers:{'Content-Type':'application/x-ndjson'}})}
  if(parts[0]==='feedback')return json(library.readFeedbackCase(parts[1]!))
 }
 if(path.startsWith('/api/image-drafts/')){const parts=path.slice('/api/image-drafts/'.length).split('/');if(parts[0]==='status')return json(await drafts.status());if(parts[0]==='runs'){const id=parts[1];if(!id)return json(method==='GET'?drafts.list():drafts.start(body).info);if(parts[2]==='image')return binary(drafts.image(id));if(parts[2]==='cancel')return json(drafts.cancel(id));if(parts[2]==='review')return json(drafts.review(id,body.decision));return json(drafts.get(id).info)}}
 const parts=path.slice('/api/harness/'.length).split('/'),id=parts[1]
 if(parts[0]==='status')return json(await generation.status())
 if(parts[0]==='sessions'){if(!id)return json(method==='GET'?generation.listSessions():await (async()=>{const session=generation.createSession(body.kind as HarnessKind,body.title);await persistHistory();return session})());if(parts[2]==='history')return json(generation.history(id));if(method==='DELETE'){await generation.removeSession(id);await persistHistory();return json({removed:true})}}
 if(parts[0]==='visual-audits'||parts[0]==='runs'&&!id){await library.refresh();const run=parts[0]==='visual-audits'?generation.startAudit(body):generation.start(body);await persistHistory();void run.done?.then(()=>persistHistory()).catch(()=>{});return json({id:run.id,sessionId:run.sessionId,summary:generation.summary(run.id)})}
 if(parts[0]==='repair-plans'){if(!id){await library.refresh();const plan=generation.startPlan(body);return json(generation.planSnapshot(plan.state.id))};if(parts[2]==='cancel')generation.cancelPlan(id,body.reason);return json(generation.planSnapshot(id))}
 if(parts[0]==='runs'&&id){const action=parts[2]
  if(action==='references')return binary(generation.referenceImage(id,Number(parts[3])))
  if(action==='selection-previews'){if(parts[3])return binary(generation.getSelectionPreviewImage(id,Number(parts[3])));return json(method==='GET'?generation.getSelectionPreviewRequest(id):await generation.submitSelectionPreviews(id,body))}
  if(action==='input-image')return binary(generation.getInputImage(id))
  if(action==='candidate-image')return binary(generation.getCandidateImage(id))
  if(action==='catalogue-image')return binary(generation.getCatalogueImage(id))
  if(action==='selection-evidence')return json(generation.getSelectionEvidence(id))
  if(action==='image-query-evidence')return json(generation.getImageQueryEvidence(id))
  if(action==='component-search')return json(generation.getComponentSearch(id))
  if(action==='retrieval-context'){await library.refresh();return json(await generation.feedbackContext(id,url.searchParams.get('key')??''))}
  if(action==='retrieval-feedback')return json(await generation.recordFeedback(id,body))
  if(action==='review'){const result=generation.review(id,body.decision);await persistHistory();return json(result)}
  if(action==='cancel'){generation.cancel(id);return json({cancelled:true})}
  const run=generation.getRun(id);return json({id,sessionId:run.sessionId,status:run.status,events:run.events,baseFigure:run.baseFigure,canvasBaseline:run.canvasBaseline,content:run.content,summary:generation.summary(id)})
 }
 return Response.json({error:'应用命令不存在'},{status:404})
 }catch(error){return Response.json({error:error instanceof Error?error.message:'操作失败'},{status:typeof(error as {status?:unknown}).status==='number'?(error as {status:number}).status:400})}
}
export class FigureEvents{
 onopen:(()=>void)|null=null;onmessage:((event:{data:string})=>void)|null=null;onerror:(()=>void)|null=null
 private detach=()=>{};private closed=false
 constructor(url:string){queueMicrotask(()=>{try{if(this.closed)return;const parsed=new URL(url,location.origin),id=parsed.pathname.split('/')[4]!,after=Number(parsed.searchParams.get('after')??0),run=generation.getRun(id);const listener=(event:HarnessEvent)=>{if(!this.closed&&event.sequence>after)this.onmessage?.({data:JSON.stringify(event)})};this.detach=()=>run.listeners.delete(listener);run.listeners.add(listener);this.onopen?.();for(const event of run.events)listener(event)}catch{this.onerror?.()}})}
 close(){this.closed=true;this.detach()}
}
