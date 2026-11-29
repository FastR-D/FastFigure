import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
import {createServer} from 'vite'
import {chromium} from 'playwright-core'
const server=await createServer({server:{host:'127.0.0.1',port:0}});await server.listen()
const base=`http://127.0.0.1:${server.httpServer.address().port}`
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||chromium.executablePath(),headless:true})
mkdirSync('test-results/redesign',{recursive:true})
const figure={version:'0.2',title:'检索增强 · 方法工作台',canvas:{width:1000,height:620},style:{preset:'precise',accent:'blue',roughness:0,seed:1},references:[],containers:[{id:'stage',parentId:null,title:'Canvas',role:'stage',x:0,y:0,width:1000,height:620,titleDetached:true,visual:{fill:'none',stroke:'none'}},{id:'left',parentId:'stage',title:'表征学习',role:'component',x:60,y:120,width:300,height:280,visual:{fill:'#f8fafc',stroke:'#cbd5e1',radius:12}},{id:'right',parentId:'stage',title:'知识检索',role:'component',x:560,y:120,width:360,height:280,visual:{fill:'#eff6ff',stroke:'#bfdbfe',radius:12}}],nodes:[{id:'heading',parentId:'stage',kind:'text',label:'Retrieval-augmented generation',x:80,y:50,width:700,height:40,textStyle:{size:26,bold:true,align:'left',color:'#1e293b'}},{id:'a',parentId:'left',kind:'rectangle',label:'Encoder',x:100,y:200,width:150,height:80,visual:{fill:'#dbeafe',stroke:'#2563eb',radius:8},textStyle:{size:18,color:'#1e3a8a'}},{id:'b',parentId:'right',kind:'cylinder',label:'Knowledge',x:730,y:200,width:150,height:80,visual:{fill:'#ccfbf1',stroke:'#0f766e'},textStyle:{size:18,color:'#115e59'}},{id:'note',parentId:'stage',kind:'text',label:'01  Encode  →  02  Retrieve  →  03  Synthesize',x:100,y:460,width:800,height:42,textStyle:{size:17,align:'left',color:'#475569'}}],edges:[{id:'ab',source:'a',target:'b',sourcePort:'right',targetPort:'left',label:'Query',routing:'straight'}]}
let latestPage
try{
 for(const scheme of ['light','dark']){
  const access={hasAccess:true,projectId:'studio',myRole:'owner',canRead:true,canWrite:true,canComment:true,canInvite:true,canManage:true,canUseHarness:true},project={...access,id:'studio',name:figure.title,revision:0,payload:{figure:structuredClone(figure)},ownerId:'u',teamName:'Research Lab',visibility:'private'},records=new Map(),errors=[]
  const context=await browser.newContext({viewport:{width:1600,height:1000},colorScheme:scheme}),page=await context.newPage()
  latestPage=page
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(['error','warning'].includes(m.type()))errors.push(m.text())})
  await context.route('**/api/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname,input=req.postDataJSON();let data={}
   if(path.endsWith('/collaboration/events'))return route.fulfill({contentType:'text/event-stream',body:'retry: 60000\n\nevent: connected\ndata: {}\n\n'})
   if(path==='/api/session')data={id:'u',name:'Lin',email:'lin@example.test',enabled:true,role:'user'}
   else if(path.endsWith('/access'))data=access
   else if(path==='/api/projects/studio'){if(req.method()==='PUT')Object.assign(project,input,{revision:project.revision+1});data=project}
   else if(path.includes('/user/records/')){if(req.method()==='GET')data=[...records.values()];else{data={id:path.split('/').at(-1),revision:(records.get(path)?.revision??0)+1,data:input.data};records.set(path,data)}}
   else if(req.method()==='GET')data=[]
   await route.fulfill({contentType:'application/json',body:JSON.stringify(data)})
  })
  const node=id=>page.locator(`[data-hit-layer="objects"] [data-object-id="${id}"]`)
  const save=async()=>{await page.getByTestId('figure-canvas').focus();await page.keyboard.press('Control+s');await page.getByText('已同步',{exact:true}).waitFor();return structuredClone(project.payload.figure)}
  const center=async id=>{const b=await node(id).boundingBox();return{x:b.x+b.width/2,y:b.y+b.height/2}}
  await page.goto(base+'/workspace?project=studio',{waitUntil:'domcontentloaded'});await page.getByTestId('figure-canvas').waitFor();await page.getByRole('toolbar',{name:'画布工具',exact:true}).waitFor()
  assert.equal(await page.locator('.workspace-header').evaluate(el=>el.getBoundingClientRect().height),46)
  await node('a').click();await page.keyboard.press('Enter');const inline=page.getByRole('textbox',{name:'画布文字编辑'});await inline.fill('Encoder v2');await page.locator('.workspace-header .brand').focus();assert.equal((await save()).nodes.find(n=>n.id==='a').label,'Encoder v2')
  await node('a').dblclick();await inline.fill('Discard');await inline.press('Escape');assert.equal((await save()).nodes.find(n=>n.id==='a').label,'Encoder v2')
  const x=page.locator('.inspector-panel').getByRole('spinbutton',{name:'X',exact:true});await x.fill('100+20');await x.press('Enter');assert.equal((await save()).nodes.find(n=>n.id==='a').x,120)
  await x.fill('120');await x.press('Enter');const prefix=page.locator('.inspector-panel').getByRole('button',{name:'拖动调整X',exact:true}),pb=await prefix.boundingBox();await page.mouse.move(pb.x+pb.width/2,pb.y+pb.height/2);await page.mouse.down();await page.mouse.move(pb.x+pb.width/2+20,pb.y+pb.height/2,{steps:5});await page.mouse.up();assert.equal((await save()).nodes.find(n=>n.id==='a').x,140)
  await page.keyboard.press('Control+z');await node('a').click();assert.equal((await save()).nodes.find(n=>n.id==='a').x,120)
  let from=await center('a'),paper=await page.locator('.figure-paper').boundingBox(),scale=paper.width/1000
  await page.mouse.move(from.x,from.y);await page.keyboard.down('Shift');await page.mouse.down();await page.mouse.move(from.x+60*scale,from.y+20*scale,{steps:8});await page.locator('.manipulation-hud').filter({hasText:'水平锁定'}).waitFor();assert.equal(await page.getByRole('toolbar',{name:'选区快捷操作'}).isVisible(),false);await page.mouse.up();await page.keyboard.up('Shift');let doc=await save();assert.equal(doc.nodes.find(n=>n.id==='a').y,200);assert(doc.nodes.find(n=>n.id==='a').x>120)
  from=await center('a');const destination={x:paper.x+650*scale,y:paper.y+240*scale};await page.mouse.move(from.x,from.y);await page.mouse.down();await page.mouse.move(destination.x,destination.y,{steps:12});await page.locator('[data-drop-target="right"]').waitFor();await page.mouse.up();doc=await save();assert.equal(doc.nodes.find(n=>n.id==='a').parentId,'right');assert(Math.abs(doc.nodes.find(n=>n.id==='a').x-575)<.01)
  await page.keyboard.press('Control+z');doc=await save();assert.equal(doc.nodes.find(n=>n.id==='a').parentId,'left')
  await node('a').click();from=await center('a');await page.keyboard.down('Alt');await page.mouse.move(from.x,from.y);await page.mouse.down();await page.mouse.move(from.x,from.y+80,{steps:8});await page.locator('.manipulation-hud').filter({hasText:'复制'}).waitFor();await page.keyboard.press('Escape');await page.mouse.up();await page.keyboard.up('Alt');assert.equal((await save()).nodes.length,4)
  await page.getByTestId('figure-canvas').focus();await page.keyboard.press('h');const before=await page.locator('.figure-paper').getAttribute('style');await page.mouse.move(paper.x+40,paper.y+40);await page.mouse.down();await page.mouse.move(paper.x+80,paper.y+70,{steps:6});await page.mouse.up();assert.notEqual(await page.locator('.figure-paper').getAttribute('style'),before);await page.keyboard.press('v')
  await page.keyboard.press('Control+Backslash');assert.equal(await page.locator('.inspector-panel').isVisible(),false);assert.equal(await page.locator('.workspace-sidebar').isVisible(),false);await page.keyboard.press('Control+Backslash')
  await page.keyboard.press('Control+k');await page.getByRole('combobox',{name:'搜索命令或图层'}).fill('Knowledge');await page.getByRole('option',{name:'定位 · Knowledge',exact:true}).click();await page.getByRole('toolbar',{name:'选区快捷操作'}).waitFor()
  await page.getByTestId('figure-canvas').focus();await page.keyboard.press('Shift+Digit1');await page.getByRole('button',{name:'添加形状',exact:true}).click();await page.getByRole('button',{name:'三角形',exact:true}).click();doc=await save();assert(doc.nodes.some(n=>n.kind==='triangle'));await page.keyboard.press('Control+z')
  await node('a').click();await page.getByRole('button',{name:'快捷填充调色板'}).click();await page.getByRole('button',{name:'快捷填充 #c4b5fd',exact:true}).click();assert.equal((await save()).nodes.find(n=>n.id==='a').visual.fill,'#c4b5fd');await page.keyboard.press('Control+z')
  await node('a').click();await page.locator('.activity-rail').getByRole('button',{name:/图层/}).click();await page.getByRole('toolbar',{name:'选区快捷操作'}).waitFor();await save();await page.evaluate(()=>document.fonts.ready);await page.locator('.workspace-toast').waitFor({state:'hidden'})
  await page.screenshot({path:`test-results/redesign/workbench-${scheme}.png`});assert.deepEqual(errors,[]);await context.close();console.log(`${scheme}: inline editing, math, scrub undo, axis lock, smart reparent, clone cancellation, hand tool, focus mode, command search, shapes and colors passed`)
 }
}catch(error){await latestPage?.screenshot({path:'test-results/redesign/failure.png'});throw error}finally{await browser.close();await server.close()}
