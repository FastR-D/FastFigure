import {createExample} from '../../src/core/model.ts'
import {editableFigure} from '../../src/core/editableFigure.ts'
import {fixtureHarness} from './fixture-harness.mjs'

// The product starts on a signed-in project. Keep test data in this browser context only.
// Exercise actual cloud PUT payloads, not the legacy localStorage snapshot.
export async function openWorkspace(page,base,name){
  const projects=new Map(),collections=new Map()
  const create=id=>{
    const figure=name==='research-workflow'?{version:'0.2',title:'Study',canvas:{width:1000,height:620},style:{preset:'precise',accent:'blue',roughness:0,seed:1},references:[],
      publication:{version:1,widthMm:90,minFontPt:8,minStrokePt:.25,showTitle:false},
      containers:[{id:'stage',parentId:null,title:'Canvas',role:'stage',x:0,y:0,width:1000,height:620,titleDetached:true,visual:{fill:'none',stroke:'none'}}],
      nodes:[{id:'a',parentId:'stage',kind:'rectangle',label:'Encoder',x:120,y:200,width:140,height:80},
        {id:'b',parentId:'stage',kind:'rectangle',label:'Decoder',x:600,y:200,width:140,height:80},
        {id:'hidden',parentId:'stage',kind:'text',label:'PRIVATE_STUDY_247',x:80,y:420,width:200,height:60,visible:false}],edges:[{id:'link',source:'a',target:'b',sourcePort:'right',targetPort:'left'}]}:editableFigure(createExample())
    return {id,projectId:id,projectName:figure.title,name:figure.title,hasAccess:true,myRole:'owner',canRead:true,canWrite:true,canComment:true,canInvite:true,canManage:true,canUseHarness:true,revision:1,payload:{figure},updatedAt:new Date().toISOString(),ownerId:'author',visibility:'private'}
  }
  const harness=fixtureHarness()
  const api=async route=>{
    const request=route.request(),path=new URL(request.url()).pathname
    if(path.endsWith('/collaboration/events'))return route.fulfill({contentType:'text/event-stream',body:'retry: 60000\n\nevent: connected\ndata: {}\n\n'})
    if(path==='/api/session')return route.fulfill({json:{id:'author',name:'Test',email:'test@example.test',enabled:true,role:'user'}})
    const project=projects.get(path.split('/')[3])
    if(project&&(path==='/api/projects/'+project.id||path.endsWith('/access'))){
      if(request.method()==='PUT'){
        const body=request.postDataJSON()
        if(body.revision!==project.revision)return route.fulfill({status:409,json:{error:'stale'}})
        Object.assign(project,body,{revision:project.revision+1})
      }
      return route.fulfill({json:project})
    }
    if(project&&path.includes('/harness/'))return harness(route,path.split('/harness/')[1])
    if(path.startsWith('/api/user/records/')||project&&path.startsWith('/api/projects/'+project.id+'/records/')){
      const [kind,id]=path.split('/records/')[1].split('/')
      const prefix=(project?project.id+'/':'')+kind+'/'
      const key=prefix+id,current=collections.get(key)
      if(request.method()==='DELETE'){
        collections.delete(key)
        return route.fulfill({status:204})
      }
      if(request.method()==='PUT'){
        const {revision,data}=request.postDataJSON()
        if(revision!==(current?.revision??0))return route.fulfill({status:409,json:{error:'stale'}})
        const row={id,revision:revision+1,data}
        collections.set(key,row)
        return route.fulfill({json:row})
      }
      return route.fulfill({json:[...collections.entries()].filter(([key])=>key.startsWith(prefix)).map(([,row])=>row)})
    }
    return route.fulfill({json:request.method()==='GET'?[]:{}})
  }
  const resume=()=>page.route('**/api/**',api),pause=()=>page.unroute('**/api/**',api)
  await resume()
  async function visit(id){
    if(!projects.has(id))projects.set(id,create(id))
    await page.goto(base+'/workspace?project='+id,{waitUntil:'domcontentloaded'})
    await page.getByTestId('figure-canvas').waitFor()
  }
  await visit('one')
  return {visit,projects,collections,pause,resume}
}


export async function openProject(page){
  await page.getByRole('button',{name:'工作空间菜单',exact:true}).click()
  await page.getByRole('menuitem',{name:'工程管理',exact:true}).click()
}

export async function command(page,label){
  await page.keyboard.press('Control+k')
  await page.getByLabel('搜索命令或图层',{exact:true}).fill(label)
  await page.getByRole('option',{name:label,exact:true}).click()
}

export async function advanced(page){
  const summary=page.locator('.inspector-advanced:not([open]) > summary')
  if(await summary.isVisible())await summary.click()
}
