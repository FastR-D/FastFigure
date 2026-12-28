import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import {effectScope,ref,type EffectScope} from 'vue'
import {activeAccess,activeProject,activeUser} from '../product/context'
import {createEditor} from './useEditor'
import {cloudLibrary} from './useCloudLibrary'
import type {ProductProject} from '../product/api'
import {createBlank} from '../core/model'
const access={hasAccess:true,projectId:'cloud',projectName:'Cloud',myRole:'owner' as const,canRequestAccess:false,canRead:true,canWrite:true,canComment:true,canInvite:true,canManage:true,canUseHarness:true}
const project:ProductProject={...access,id:'cloud',name:'Cloud',payload:{},revision:1,archived:false,updatedAt:'2026-11-29',ownerId:'u',ownerName:'User',teamId:'',teamName:'',visibility:'private',memberCount:1}
let scope:EffectScope
beforeEach(()=>{scope=effectScope();vi.useFakeTimers();vi.stubGlobal('location',{href:'http://localhost/workspace?project=cloud'});activeProject.value=structuredClone(project);activeAccess.value={...access};activeUser.value=null})
afterEach(()=>{scope.stop();activeProject.value=null;activeAccess.value=null;activeUser.value=null;vi.useRealTimers();vi.unstubAllGlobals()})
describe('cloud editor persistence',()=>{
 it('waits for a newer explicit save and reports its own failure while autosave is in flight',async()=>{
  let finish!:(result:Response)=>void
  const pending=new Promise<Response>(resolve=>{finish=resolve})
  const fetch=vi.fn<typeof globalThis.fetch>().mockReturnValueOnce(pending)
    .mockResolvedValueOnce(Response.json({error:'Revision changed'},{status:409}))
  vi.stubGlobal('fetch',fetch)
  const editor=scope.run(()=>createEditor())!
  editor.update(doc=>{doc.title='Earlier'})
  await vi.advanceTimersByTimeAsync(1500)
  editor.update(doc=>{doc.title='Latest'})
  const manual=editor.save()
  finish(Response.json({...project,revision:2}))
  expect(await manual).toBe(false)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(JSON.parse(fetch.mock.calls[1]![1]!.body as string)).toMatchObject({revision:2,payload:{figure:{title:'Latest'}}})
  expect(editor.syncState.value).toBe('conflict')
  expect(editor.figure.value.title).toBe('Latest')
 })
 it.each(['checkpoint','reload','force'] as const)('keeps edits made while awaiting %s recovery',async mode=>{
  const editor=scope.run(()=>createEditor())!
  editor.update(doc=>{doc.title='Original draft'})
  editor.syncState.value='conflict'
  const fetch=vi.fn(async(_url:string,init?:RequestInit)=>init?.method==='POST'
   ?Response.json({id:'protected'}):Response.json({...project,name:'Remote',revision:2}))
  vi.stubGlobal('fetch',fetch)
  const recovery=editor.resolveConflict(mode)
  editor.update(doc=>{doc.title='Typed after confirmation'})
  await recovery
  expect(editor.figure.value.title).toBe('Typed after confirmation')
  expect(editor.saved.value).toBe(false)
  expect(editor.syncState.value).toBe('conflict')
  expect(editor.storageError.value).toContain('草稿')
  expect(fetch.mock.calls.some(([,init])=>init?.method==='PUT')).toBe(false)
  expect(activeProject.value?.revision).toBe(1)
 })
 it('ignores an older discarded reload arriving after a newer version',async()=>{
  let finish!:(result:Response)=>void
  const pending=new Promise<Response>(resolve=>{finish=resolve})
  vi.stubGlobal('fetch',vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(Response.json({...project,revision:3,name:'Latest'})))
  const editor=scope.run(()=>createEditor())!
  const recovery=editor.reloadCloud(true)
  await editor.reloadCloud()
  finish(Response.json({...project,revision:2,name:'Older',canWrite:false}))
  await recovery
  expect(activeProject.value?.revision).toBe(3)
  expect(editor.figure.value.title).toBe('Latest')
  expect(editor.writable.value).toBe(true)
 })
 it('debounces edits and saves the latest revision without depending on browser storage',async()=>{
  const fetch=vi.fn(async(_url:string,init:RequestInit)=>Response.json({...project,...JSON.parse(init.body as string),revision:2}));vi.stubGlobal('fetch',fetch)
  const editor=scope.run(()=>createEditor())!;editor.update(doc=>{doc.title='First'});await vi.advanceTimersByTimeAsync(1000);editor.update(doc=>{doc.title='Second'});await vi.advanceTimersByTimeAsync(1499);expect(fetch).not.toHaveBeenCalled();await vi.advanceTimersByTimeAsync(1)
  expect(fetch).toHaveBeenCalledTimes(1);expect(JSON.parse(fetch.mock.calls[0]![1].body as string)).toMatchObject({name:'Second',revision:1});expect(editor.syncState.value).toBe('synced');expect(activeProject.value?.revision).toBe(2)
 })
 it('keeps the cloud project name when only the canvas title visibility changes',async()=>{
  const figure=createBlank()
  figure.title='Canvas title'
  activeProject.value={...project,payload:{figure}}
  const fetch=vi.fn(async(_url:string,init:RequestInit)=>Response.json({...project,...JSON.parse(init.body as string),revision:2}))
  vi.stubGlobal('fetch',fetch)
  const editor=scope.run(()=>createEditor())!
  editor.update(doc=>{doc.canvas.titleHidden=true})
  await editor.save()
  expect(JSON.parse(fetch.mock.calls[0]![1].body as string)).toMatchObject({name:'Cloud',payload:{figure:{title:'Canvas title',canvas:{titleHidden:true}}}})
 })
 it('preserves a conflicted draft and protects it before reloading the cloud version',async()=>{
  const fetch=vi.fn(async(url:string,init?:RequestInit)=>{if(init?.method==='PUT')return Response.json({error:'Conflict'},{status:409});if(url.endsWith('/checkpoints'))return Response.json({id:'saved-draft'});return Response.json({...project,revision:2})});vi.stubGlobal('fetch',fetch)
  const editor=scope.run(()=>createEditor())!;editor.update(doc=>{doc.title='Unsaved'});await vi.advanceTimersByTimeAsync(1500);expect(editor.syncState.value).toBe('conflict');expect(editor.figure.value.title).toBe('Unsaved');await vi.advanceTimersByTimeAsync(10000);expect(fetch).toHaveBeenCalledTimes(1)
  await editor.resolveConflict('checkpoint');const checkpoint=fetch.mock.calls.find(([url])=>url.endsWith('/checkpoints'))!;expect(JSON.parse(checkpoint[1]!.body as string).snapshot.figure.title).toBe('Unsaved');expect(editor.syncState.value).toBe('synced');expect(activeProject.value?.revision).toBe(2)
 })
 it('blocks editor, drag, history and save mutations for viewers',()=>{
  activeAccess.value={...access,myRole:'viewer',canWrite:false,canComment:false,canInvite:false,canManage:false,canUseHarness:false}
  const fetch=vi.fn();vi.stubGlobal('fetch',fetch);const editor=scope.run(()=>createEditor())!,before=JSON.stringify(editor.figure.value)
  expect(editor.update(doc=>{doc.title='Blocked'})).toBe(false);editor.beginDrag();editor.moveSelection(25,25);editor.resize(300,300);editor.newProject('blank');editor.undo();expect(editor.save()).toBe(false);expect(JSON.stringify(editor.figure.value)).toBe(before);expect(fetch).not.toHaveBeenCalled()
 })
 it('reloads clean remote changes but never replaces dirty work',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({...project,revision:3})));const editor=scope.run(()=>createEditor())!;await editor.reloadCloud();expect(activeProject.value?.revision).toBe(3);editor.update(doc=>{doc.title='Draft'});vi.stubGlobal('fetch',vi.fn(async()=>Response.json({...project,revision:4})));await editor.reloadCloud();expect(editor.syncState.value).toBe('conflict');expect(editor.figure.value.title).toBe('Draft')
 })
})
describe('cloud library migration',()=>{
 it('reloads a deleted clip collection after a conflict without uploading the rejected draft',async()=>{
  activeUser.value={id:'u',name:'U',email:'',subject:'u',role:'user',enabled:true}
  const assets=ref<string[]>([]),error=ref('')
  const fetch=vi.fn<typeof globalThis.fetch>()
   .mockResolvedValueOnce(Response.json([{id:'collection',revision:4,data:{assets:['old']}}]))
   .mockResolvedValueOnce(Response.json({error:'Conflict'},{status:409}))
   .mockResolvedValueOnce(Response.json([]))
   .mockResolvedValueOnce(Response.json({revision:1}))
  vi.stubGlobal('fetch',fetch)
  const cloud=cloudLibrary('reference-clips',assets,error,value=>(value as {assets:string[]}).assets,()=>{})
  await vi.waitFor(()=>expect(cloud.ready.value).toBe(true))
  assets.value=['draft']
  cloud.persist(assets.value)
  await vi.waitFor(()=>expect(error.value).toContain('素材同步失败'))
  await cloud.reload()
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(assets.value).toEqual([])
  cloud.persist(['fresh'])
  await vi.waitFor(()=>expect(cloud.saving.value).toBe(false))
  expect(JSON.parse(fetch.mock.calls[3]![1]!.body as string)).toMatchObject({revision:0,data:{assets:['fresh']}})
 })
 it('migrates a warm cache only when the collection is absent and survives cache write failure',async()=>{
  activeUser.value={id:'u',name:'U',email:'',subject:'u',role:'user',enabled:true};const assets=ref([{id:'legacy'}]),error=ref('')
  const fetch=vi.fn(async(_url:string,init?:RequestInit)=>Response.json(init?.method==='PUT'?{revision:1}:[]));vi.stubGlobal('fetch',fetch)
  const cloud=cloudLibrary('components',assets,error,value=>(value as {assets:{id:string}[]}).assets,()=>{throw new Error('quota')});await vi.waitFor(()=>expect(cloud.ready.value).toBe(true));expect(fetch).toHaveBeenCalledTimes(2);expect(JSON.parse(fetch.mock.calls[1]![1]!.body as string).data.assets).toEqual([{id:'legacy'}])
  cloud.persist([{id:'new'}]);await vi.waitFor(()=>expect(fetch).toHaveBeenCalledTimes(3));expect(error.value).toBe('')
 })
 it('treats an existing cloud collection as authoritative rather than resurrecting deleted cached assets',async()=>{
  activeUser.value={id:'u',name:'U',email:'',subject:'u',role:'user',enabled:true};const assets=ref([{id:'deleted'}]),error=ref('');const fetch=vi.fn(async()=>Response.json([{id:'collection',revision:4,data:{assets:[]}}]));vi.stubGlobal('fetch',fetch)
  const cloud=cloudLibrary('styles',assets,error,value=>(value as {assets:{id:string}[]}).assets,()=>{});await vi.waitFor(()=>expect(cloud.ready.value).toBe(true));expect(assets.value).toEqual([]);expect(fetch).toHaveBeenCalledTimes(1)
 })
})
