import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
import {createServer} from 'vite'
import {chromium} from 'playwright-core'
const server=await createServer({server:{host:'127.0.0.1',port:0}});await server.listen()
const base=`http://127.0.0.1:${server.httpServer.address().port}`
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||chromium.executablePath(),headless:true})
mkdirSync('test-results/cloud-collaboration',{recursive:true})
function fixture(role='owner'){
 const write=['owner','editor'].includes(role),manage=role==='owner',hasAccess=role!==''
 const access={hasAccess,projectId:'cloud',projectName:'云端协作验证',myRole:role,canRequestAccess:!hasAccess,canRead:hasAccess,canWrite:write,canComment:write||role==='commenter',canInvite:manage,canManage:manage,canUseHarness:write}
 const project={...access,id:'cloud',name:'云端协作验证',revision:0,payload:{},updatedAt:new Date().toISOString(),archived:false,teamId:'team',teamName:'研究团队',ownerId:'user',ownerName:'测试账户',visibility:'team',memberCount:1}
 const comments=[],checkpoints=[],shares=[],invitations=[],requests=[],records=new Map(),calls=[]
 async function mock(context){await context.route('**/api/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname,method=req.method(),input=req.postDataJSON()??{};calls.push({path,method,input})
  if(path.endsWith('/collaboration/events'))return route.fulfill({status:200,contentType:'text/event-stream',body:'retry: 60000\n\nevent: connected\ndata: {}\n\n'})
  let data={},status=200
  if(path==='/api/session')data={id:'user',name:'测试账户',email:'user@example.test',role:'user',enabled:true}
  else if(path==='/api/projects')data=[project]
  else if(path.endsWith('/access'))data=access
  else if(path==='/api/teams')data=[{id:'team',name:'研究团队',slug:'team',memberCount:1,projectCount:1,myRole:'owner'}]
  else if(path.endsWith('/members'))data=[{userId:'user',name:'测试账户',role:'owner',source:'owner'}]
  else if(path.includes('/api/user/records/')){const parts=path.split('/'),kind=parts[4],id=parts[5];if(method==='GET')data=[...records.entries()].filter(([key])=>key.startsWith(kind+'/')).map(([,row])=>row);else{data={id,revision:(records.get(kind+'/'+id)?.revision??0)+1,data:input.data};records.set(kind+'/'+id,data)}}
  else if(path==='/api/projects/cloud'){
   if(method==='PUT'){if(input.revision!==project.revision){status=409;data={error:'同步冲突'}}else{Object.assign(project,input,{revision:project.revision+1});data=project}}else data=project
  }else if(path.endsWith('/comments')){
   if(method==='POST'){const thread={id:'thread-'+comments.length,shareId:null,authorName:'测试账户',targetType:input.targetType??'project',targetRef:input.targetRef??{},status:'open',messages:[{id:'m',authorName:input.guestName||'测试账户',body:input.body,createdAt:new Date().toISOString()}]};comments.push(thread);data=thread;status=201}else data=comments
  }else if(path.endsWith('/checkpoints')){
   if(method==='POST'){data={id:'checkpoint-'+checkpoints.length,label:input.label,source:'manual',createdAt:new Date().toISOString()};checkpoints.unshift(data);status=201}else data=checkpoints
  }else if(path.endsWith('/invitations')){
   if(method==='POST'){data={id:'invitation',url:base+'/panel?invite=one-time'};invitations.push({id:'invitation',email:input.email,role:input.role,status:'pending'});status=201}else data=invitations
  }else if(path.endsWith('/shares')){
   if(method==='POST'){data={id:'share',url:base+'/shared/token'};shares.push({id:'share',permission:input.permission,label:input.label});status=201}else data=shares
  }else if(path.endsWith('/access-requests')){if(method==='POST'){requests.push(input);data={ok:true}}else data=[]}
  else if(path==='/api/shared/token')data={share:{id:'share',permission:'comment'},project,comments}
  else if(path.includes('/comments/thread-')&&method==='PATCH'){Object.assign(comments.find(t=>path.endsWith(t.id)),input);data={ok:true}}
  else if(path.includes('/collaboration/presence'))data=method==='GET'?[]:{ok:true}
  else if(path.includes('/records/'))data=[]
  return route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)})
 })}
 return{mock,project,comments,checkpoints,calls,requests}
}
async function checkCloudAssistant() {
  const state = fixture()
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await state.mock(context)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const reply = (route, data) => route.fulfill({ json: data })
  try {
    await page.goto(base + '/panel')
    const scenario = await page.evaluate(async () => {
      const { createExample } = await import('/src/core/model.ts')
      const { editableFigure } = await import('/src/core/editableFigure.ts')
      const figure = createExample()
      const candidate = structuredClone(figure)
      candidate.nodes.find(node => node.id === 'encoder').label = 'Reviewed encoder'
      return { figure, response: JSON.stringify({ message: '已生成待审候选图。', figure: editableFigure(candidate) }) }
    })
    state.project.payload = { figure: scenario.figure }
    const saved = new Map()
    await context.route('**/api/projects/cloud/records/**', async route => {
      const [kind, id] = new URL(route.request().url()).pathname.split('/records/').at(-1).split('/')
      if (route.request().method() === 'GET') return reply(route, [...saved.values()].filter(row => row.kind === kind))
      const key = kind + '/' + id
      const row = { id, kind, revision: (saved.get(key)?.revision ?? 0) + 1, data: route.request().postDataJSON().data }
      saved.set(key, row)
      return reply(route, row)
    })
    let started = 0
    let cancelled = false
    let releaseEvents
    const cancelGate = new Promise(resolve => { releaseEvents = resolve })
    await context.route('**/api/projects/cloud/harness/**', async route => {
      const path = new URL(route.request().url()).pathname.split('/harness/').at(-1)
      if (path === 'profiles') return reply(route, [{ id: 'codex', name: 'Fixture', provider: 'codex', model: 'fixture', version: 1, apps: ['fastfigure'], policy: 'review', capabilities: { images: true } }])
      if (path === 'sessions') return reply(route, { id: 'remote-session' })
      if (path === 'sessions/remote-session/runs') {
        started++
        return reply(route, { id: 'remote-run-' + started })
      }
      if (path === 'runs/remote-run-2/cancel') {
        cancelled = true
        releaseEvents()
        return reply(route, { status: 'cancelled' })
      }
      if (path === 'runs/remote-run-2/events') await cancelGate
      if (path.endsWith('/events')) return reply(route, { events: [], terminal: true })
      return reply(route, { status: cancelled ? 'cancelled' : 'completed', output: scenario.response })
    })
    await page.goto(base + '/workspace?project=cloud')
    await page.getByTestId('figure-canvas').waitFor()
    await page.getByRole('button', { name: '助手', exact: true }).click()
    const panel = page.getByRole('complementary', { name: 'Harness 绘图助手' })
    const log = panel.getByRole('log', { name: 'Harness 运行结果' })
    const input = panel.getByRole('textbox', { name: '绘图要求' })
    await panel.getByRole('button', { name: '结合组件绘图' }).click()
    await page.waitForFunction(() => document.querySelector('textarea[aria-label="绘图要求"]')?.value.includes('模块化结构图'))
    await input.fill('更新编码器标签')
    await input.press('Control+Enter')
    await log.getByText('已生成待审候选图。', { exact: true }).waitFor()
    const canvas = page.getByTestId('figure-canvas')
    assert.equal(await canvas.getByText('Reviewed encoder', { exact: true }).count(), 0)
    await page.screenshot({ path: 'test-results/cloud-collaboration/assistant.png' })
    const savedCandidate = page.waitForResponse(response => {
      if (!response.url().endsWith('/api/projects/cloud') || response.request().method() !== 'PUT') return false
      const figure = response.request().postDataJSON().payload.figure
      return figure?.nodes.some(node => node.id === 'encoder' && node.label === 'Reviewed encoder')
    })
    await log.getByRole('button', { name: '应用候选图' }).click()
    await log.getByText('已应用', { exact: true }).waitFor()
    assert.equal((await savedCandidate).ok(), true)
    await input.fill('取消这次运行')
    await panel.getByRole('button', { name: '发送要求' }).click()
    await panel.getByRole('button', { name: '停止运行' }).click()
    await log.getByText('运行已停止', { exact: true }).waitFor()
    assert.equal(cancelled, true)
    assert.equal(started, 2)
    await page.reload()
    await page.getByTestId('figure-canvas').waitFor()
    await page.getByRole('button', { name: '助手', exact: true }).click()
    await log.getByText('已生成待审候选图。', { exact: true }).waitFor()
    assert.deepEqual(errors, [])
    console.log('assistant: drafts, candidate review, cancel and history passed')
  } finally {
    await context.close()
  }
}
try{
 for(const scheme of ['light','dark']){
  const state=fixture(),context=await browser.newContext({colorScheme:scheme,viewport:{width:1440,height:1000}});await state.mock(context);const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message))
  await page.goto(base+'/workspace?project=cloud',{waitUntil:'domcontentloaded'});await page.getByTestId('figure-canvas').waitFor();await page.getByRole('link',{name:'返回面板',exact:true}).waitFor()
  await page.getByRole('button',{name:'编辑图件名称',exact:true}).click();await page.getByRole('textbox',{name:'新名称'}).fill('自动保存验证');await page.getByRole('textbox',{name:'新名称'}).press('Enter');await page.getByText('已同步',{exact:true}).waitFor();await page.waitForFunction(()=>document.querySelector('.header-figure-name')?.textContent==='自动保存验证');assert.equal(state.project.name,'自动保存验证')
  await page.locator('.activity-rail').getByRole('button',{name:/协作/}).click();const panel=page.locator('.collaboration-panel');await panel.getByRole('textbox',{name:'新讨论',exact:true}).fill('请核对这张图');await panel.getByRole('button',{name:'发布讨论'}).click();await panel.getByText('：请核对这张图',{exact:false}).waitFor();assert.equal(state.comments.length,1)
  await panel.getByRole('button',{name:'历史',exact:true}).click();await panel.getByRole('textbox',{name:'快照名称'}).fill('审阅版本');await panel.getByRole('button',{name:'创建云端快照'}).click();await panel.getByText('审阅版本',{exact:true}).waitFor();assert.equal(state.checkpoints.length,1)
  await page.screenshot({path:`test-results/cloud-collaboration/${scheme}-history.png`})
  await panel.getByRole('button',{name:'成员',exact:true}).click();await panel.getByRole('button',{name:'邀请',exact:true}).click();const invite=page.getByRole('dialog',{name:'邀请协作者'});await invite.getByRole('button',{name:'生成邀请链接'}).click();await invite.getByRole('textbox',{name:'邀请链接'}).waitFor();assert.match(await invite.getByRole('textbox',{name:'邀请链接'}).inputValue(),/panel\?invite=/);await invite.getByRole('button',{name:'完成',exact:true}).click()
  await page.locator('.workspace-header').getByRole('button',{name:'分享',exact:true}).click();const share=page.getByRole('dialog',{name:'分享图件'});await share.getByRole('button',{name:'创建分享链接'}).click();await share.getByRole('textbox',{name:'分享链接'}).waitFor();assert.match(await share.getByRole('textbox',{name:'分享链接'}).inputValue(),/shared/);await share.getByRole('button',{name:'关闭',exact:true}).click()
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'workbench overflows viewport');
  await page.getByRole('link',{name:'返回面板',exact:true}).click();await page.getByRole('button',{name:'团队与协作',exact:true}).click();await page.getByRole('cell',{name:'研究团队',exact:true}).waitFor();await page.getByRole('button',{name:'管理',exact:true}).click();const team=page.getByRole('dialog',{name:'管理团队',exact:true});await team.getByText('测试账户',{exact:true}).waitFor();await team.getByRole('button',{name:'邀请记录',exact:true}).click();await team.getByRole('button',{name:'关闭',exact:true}).click();await page.screenshot({path:`test-results/cloud-collaboration/${scheme}-teams.png`});
  assert.deepEqual(errors,[]);await context.close();console.log(`${scheme}: autosave, discussion, checkpoint, invite, share passed`)
 }
 const viewer=fixture('viewer'),vc=await browser.newContext();await viewer.mock(vc);const vp=await vc.newPage();await vp.goto(base+'/workspace?project=cloud',{waitUntil:'domcontentloaded'});await vp.getByTestId('figure-canvas').waitFor();await vp.getByText('只读模式',{exact:true}).waitFor();assert(await vp.locator('.activity-rail').getByRole('button',{name:'保存',exact:true}).isDisabled());assert.equal(await vp.locator('.inspector-panel').count(),0);await vp.getByRole('toolbar',{name:'视图与网格'}).waitFor();await vp.keyboard.press('Control+k');assert.equal(await vp.getByRole('option',{name:'添加矩形',exact:true}).count(),0);await vp.keyboard.press('Escape');await vp.keyboard.press('Delete');assert.equal(viewer.calls.filter(c=>c.method==='PUT'&&c.path==='/api/projects/cloud').length,0);await vc.close()
 const denied=fixture(''),dc=await browser.newContext();await denied.mock(dc);const dp=await dc.newPage();await dp.goto(base+'/workspace?project=cloud',{waitUntil:'domcontentloaded'});await dp.getByRole('heading',{name:'申请项目访问权限'}).waitFor();await dp.getByRole('button',{name:'提交申请'}).click();await dp.getByText('申请已提交，请等待项目管理员审批。').waitFor();assert.equal(denied.requests.length,1);await dc.close()
 const guest=fixture(),gc=await browser.newContext();await guest.mock(gc);const gp=await gc.newPage();await gp.goto(base+'/shared/token',{waitUntil:'domcontentloaded'});await gp.getByRole('heading',{name:'外部反馈'}).waitFor();await gp.getByRole('button',{name:'放大'}).click();await gp.getByText('125%',{exact:true}).waitFor();assert.equal(guest.calls.filter(c=>c.path==='/api/session').length,0);await gc.close();console.log('viewer controls, access requests, unauthenticated share passed')
 await checkCloudAssistant()
}finally{await browser.close();await server.close()}
