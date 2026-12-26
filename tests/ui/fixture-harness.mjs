import {execFile} from 'node:child_process'
import {createHash} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'

// Forward only the fixture protocol to the bundled process, never to a configured user CLI.
function fixtureText({content,images=[]},id){
  return new Promise((resolve,reject)=>{
    const child=execFile(process.execPath,['server/harness/fixtures/cli.mjs','--session-id',id],
      {windowsHide:true,timeout:15000,maxBuffer:32*1024*1024,env:{...process.env,FASTFIGURE_TEST_SCENARIO:'proposal'}},
      (error,stdout)=>{
        if(error)return reject(error)
        try{resolve(JSON.parse(stdout.trim().split('\n').at(-1)).result)}catch(e){reject(e)}
      })
    child.stdin.end(JSON.stringify({message:{content:[{type:'text',text:content},...images.map(image=>({type:'image',source:{data:image.base64}}))]}}))
  })
}
export function fixtureHarness(){
  const runs=new Map()
  return async(route,path)=>{
    const reply=json=>route.fulfill({json})
    if(path==='profiles')return reply(['codex','claude'].map(provider=>({id:provider,name:'Fixture',provider,model:'fixture',version:1,apps:['fastfigure'],policy:'review',capabilities:{images:true,imageGeneration:provider==='codex'}})))
    if(path==='sessions')return reply({id:'session'})
    if(path==='sessions/session/runs'){
      const id='fixture-'+runs.size,input=route.request().postDataJSON()
      runs.set(id,{input,status:'completed'})
      return reply({id})
    }
    const [,id,action]=path.split('/'),run=runs.get(id)
    if(!run)return route.fulfill({status:404})
    const {input}=run,images=input.images??[]
    if(action==='cancel'){run.status='cancelled';return reply({status:run.status})}
    if(action==='events'){
      if(input.task==='image')return reply({events:[{runId:id,sequence:1,type:'artifact.created',data:{artifactId:'image'}}],terminal:true})
      try{run.output=await fixtureText(input,id)}
      catch(error){console.error(error.message);run.status='failed';run.error=error.message;return reply({events:[],terminal:true})}
      return reply({events:[{runId:id,sequence:1,type:'assistant.delta',data:{text:run.output}}],terminal:true})
    }
    if(action==='artifacts')return reply({
      base64:images[0]?.base64??'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAD0lEQVR4nGP4jwMwDC0JALoev0Ewkwr8AAAAAElFTkSuQmCC',
      inputImages:images.map(({base64},index)=>({index,sha256:createHash('sha256').update(Buffer.from(base64,'base64')).digest('hex')})),
      revisedPrompt:'Authored protocol fixture; not real image generation.',
    })
    await delay(input.content.includes('按计划核对分区')?2000:800)
    return reply({status:run.status,output:run.output,error:run.error})
  }
}

// Commands run inside the browser since the product moved compilation out of the server.
// Observe actual service calls without replacing validation, compilation or persistence.
export async function observeCommands(page){
  await page.evaluate(async()=>{
    const {generation,drafts}=await import('/src/generation/api.ts')
    if(window.testCommands)return
    window.testCommands=[]
    for(const [service,path] of [[generation,'/api/harness/runs'],[drafts,'/api/image-drafts/runs']]){
      const start=service.start.bind(service)
      service.start=input=>{
        const result=start(input)
        window.testCommands.push({path,id:result.id??result.info.id,input:structuredClone(input)})
        return result
      }
    }
  })
}

export function browserCommands(page){
  const commandRequest=async(path,action)=>{
    await observeCommands(page)
    const index=await page.evaluate(()=>window.testCommands.length)
    await action()
    const result=await page.waitForFunction(({index,path})=>window.testCommands.slice(index).find(c=>c.path===path),{index,path})
    return result.jsonValue()
  }
  const getCommand=path=>page.evaluate(async path=>{
    const {figureFetch}=await import('/src/generation/api.ts')
    const response=await figureFetch(path)
    if(!response.ok)throw new Error(await response.text())
    return response.json()
  },path)
  return {commandRequest,getCommand,run:id=>getCommand('/api/harness/runs/'+id)}
}
