import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
import {createServer} from 'vite'
import {chromium} from 'playwright-core'
const server=await createServer({server:{host:'127.0.0.1',port:0}});await server.listen()
const base=`http://127.0.0.1:${server.httpServer.address().port}`
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||chromium.executablePath(),headless:true})
mkdirSync('test-results/pro-diagram',{recursive:true})
const figure={version:'0.2',title:'Diagram test',canvas:{width:1000,height:620},style:{preset:'precise',accent:'blue',roughness:0,seed:1},references:[],containers:[{id:'stage',parentId:null,title:'Canvas',role:'stage',x:0,y:0,width:1000,height:620,titleDetached:true,visual:{fill:'none',stroke:'none'}}],nodes:[{id:'a',parentId:'stage',kind:'rectangle',label:'Alpha',x:120,y:160,width:140,height:80},{id:'b',parentId:'stage',kind:'hexagon',label:'Beta',x:500,y:160,width:140,height:80},{id:'c',parentId:'stage',kind:'cylinder',label:'Storage',x:120,y:420,width:140,height:80}],edges:[]}
const access={hasAccess:true,projectId:'pro',projectName:'Diagram test',myRole:'owner',canRead:true,canWrite:true,canComment:true,canInvite:true,canManage:true,canUseHarness:true}
const project={...access,id:'pro',name:'Diagram test',revision:0,payload:{figure},updatedAt:new Date().toISOString(),ownerId:'u',visibility:'private'}
const page=await browser.newPage({viewport:{width:1600,height:1000}}),errors=[]
page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='warning'||m.type()==='error')errors.push(m.text())})
await page.route('**/api/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname;let data={}
 if(path.endsWith('/collaboration/events'))return route.fulfill({contentType:'text/event-stream',body:'retry: 60000\n\nevent: connected\ndata: {}\n\n'})
 if(path==='/api/session')data={id:'u',name:'Test',email:'test@example.test',enabled:true,role:'user'}
 else if(path.endsWith('/access'))data=access
 else if(path==='/api/projects/pro'){if(req.method()==='PUT')Object.assign(project,req.postDataJSON(),{revision:project.revision+1});data=project}
 else if(req.method()==='GET')data=[]
 return route.fulfill({contentType:'application/json',body:JSON.stringify(data)})
})
const save=async()=>{await page.keyboard.press('Escape');await page.locator('[data-testid="figure-canvas"]').focus();await page.keyboard.press('Control+s');await page.getByText('已同步',{exact:true}).waitFor();return structuredClone(project.payload.figure)}
const node=id=>page.locator(`[data-hit-layer="objects"] [data-object-id="${id}"]`)
const drag=async(locator,dx,dy,shift=false)=>{const box=await locator.boundingBox();assert(box);await page.mouse.move(box.x+box.width/2,box.y+box.height/2);if(shift)await page.keyboard.down('Shift');await page.mouse.down();await page.mouse.move(box.x+box.width/2+dx,box.y+box.height/2+dy,{steps:8});await page.mouse.up();if(shift)await page.keyboard.up('Shift')}
try{
 await page.goto(base+'/workspace?project=pro',{waitUntil:'domcontentloaded'});await page.getByTestId('figure-canvas').waitFor();await node('a').click()
 assert.equal(await page.locator('[data-resize-handle="a"]').count(),8)
 await drag(page.locator('[data-resize-direction="nw"]'),-18,-9,true);let shifted=await save();assert(Math.abs(shifted.nodes[0].width/shifted.nodes[0].height-1.75)<.001)
 await page.keyboard.press('Control+z');await node('a').click({position:{x:10,y:10}})
 const rot=await page.locator('[data-rotation-handle="a"]').boundingBox(),obj=await node('a').boundingBox(),center={x:obj.x+obj.width/2,y:obj.y+obj.height/2},radius=center.y-(rot.y+rot.height/2)
 await page.mouse.move(rot.x+rot.width/2,rot.y+rot.height/2);await page.keyboard.down('Shift');await page.mouse.down();await page.mouse.move(center.x+radius,center.y,{steps:8});await page.mouse.up();await page.keyboard.up('Shift');shifted=await save();assert.equal(Math.abs(shifted.nodes[0].rotation)%15,0);assert(Math.abs(shifted.nodes[0].rotation)>45)
 await page.keyboard.press('Control+z');await node('a').click({position:{x:10,y:10}})
 await drag(page.locator('[data-resize-direction="se"]'),32,8);let doc=await save(),a=doc.nodes.find(n=>n.id==='a');assert(a.width>140&&a.height>80);assert(Math.abs(a.width/a.height-140/80)>.02)
 await page.getByRole('spinbutton',{name:'旋转 (°)',exact:true}).fill('30');await page.getByRole('spinbutton',{name:'旋转 (°)',exact:true}).press('Tab');doc=await save();assert.equal(doc.nodes.find(n=>n.id==='a').rotation,30)
 await page.getByRole('spinbutton',{name:'旋转 (°)',exact:true}).fill('0');await page.getByRole('spinbutton',{name:'旋转 (°)',exact:true}).press('Tab')
 await node('a').hover();const port=page.locator('[data-port-owner="a"][data-quick-port="right"]');await port.waitFor();const pb=await port.boundingBox(),bb=await node('b').boundingBox();await page.mouse.move(pb.x+pb.width/2,pb.y+pb.height/2);await page.mouse.down();await page.mouse.move(bb.x+4,bb.y+bb.height/2,{steps:10});assert.equal(await page.locator('[data-connector-preview]').count(),1);await page.mouse.up();doc=await save();assert.equal(doc.edges.length,1)
 const edgeId=doc.edges[0].id;await page.locator(`[data-edge-handle="${edgeId}"]`).dblclick();await page.getByRole('textbox',{name:'画布文字编辑',exact:true}).fill('Success');await page.getByRole('textbox',{name:'画布文字编辑',exact:true}).press('Tab');await page.locator('.inspector-panel').getByRole('group',{name:'连线方式',exact:true}).getByRole('button',{name:'曲线',exact:true}).click();doc=await save();assert.equal(doc.edges[0].label,'Success');assert.equal(doc.edges[0].routing,'curved')
 await node('a').click({position:{x:5,y:5}});await page.keyboard.press('Control+d');doc=await save();assert.equal(doc.nodes.length,4)
 await node('a').click({button:'right',position:{x:5,y:5}});await page.getByRole('menuitem',{name:'锁定',exact:true}).click();await page.keyboard.press('Delete');doc=await save();assert(doc.nodes.find(n=>n.id==='a').locked)
 await page.getByRole('button',{name:'解锁',exact:true}).click();await node('a').click({position:{x:5,y:5}});await page.getByRole('button',{name:'隐藏',exact:true}).click();assert.equal(await node('a').count(),0)
 await page.locator('.activity-rail').getByRole('button',{name:/图层/}).click();await page.getByRole('button',{name:'显示 Alpha',exact:true}).click();assert.equal(await node('a').count(),1)
 await page.getByTestId('figure-canvas').focus();await page.keyboard.press('Shift+Digit1');await page.waitForTimeout(100);const paper=await page.locator('.figure-paper').boundingBox(),viewport=await page.locator('.canvas-viewport').boundingBox();assert(paper.width<viewport.width&&paper.height<viewport.height)
 const before=await page.locator('.figure-paper').getAttribute('style');await page.keyboard.down('Space');await drag(page.getByTestId('figure-canvas'),40,20);await page.keyboard.up('Space');assert.notEqual(await page.locator('.figure-paper').getAttribute('style'),before)
 const raster=await page.evaluate(async doc=>{const {exportPng}=await import('/src/core/export.ts');const blob=await exportPng(doc,{scale:2,transparent:true,selectedIds:['a']}),bitmap=await createImageBitmap(blob),canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0);return{width:bitmap.width,alpha:ctx.getImageData(0,0,1,1).data[3]}},await save());assert.equal(raster.alpha,0);assert(raster.width>300)
 await page.locator('.workspace-header').getByRole('button',{name:'导出图件',exact:true}).click();const dialog=page.getByRole('dialog',{name:'导出图件',exact:true});await dialog.getByRole('combobox',{name:'PNG 倍率',exact:true}).selectOption('4');await dialog.getByRole('button',{name:'透明背景',exact:true}).click();await dialog.getByRole('button',{name:'仅导出选区',exact:true}).click();await page.context().grantPermissions(['clipboard-read','clipboard-write']);await dialog.getByRole('button',{name:'复制 SVG',exact:true}).click();await dialog.getByText('已复制到剪贴板',{exact:true}).waitFor();assert((await page.evaluate(()=>navigator.clipboard.readText())).includes('<svg'));await page.screenshot({path:'test-results/pro-diagram/export.png'});await dialog.getByRole('button',{name:'取消',exact:true}).click()
 await page.screenshot({path:'test-results/pro-diagram/workbench.png'});assert.deepEqual(errors,[]);console.log('Pro diagram UI: resize, ports, labels, clipboard, lock/hide, fit and pan passed')
} catch(e){await page.screenshot({path:'test-results/pro-diagram/failure.png'});console.error(errors);throw e}finally{await browser.close();await server.close()}
