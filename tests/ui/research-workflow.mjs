import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

// The product starts on a signed-in project. Keep test data in this browser context only.
// Exercise actual cloud PUT payloads, not the legacy localStorage snapshot.
export async function openResearchWorkspace(page,base){
  const projects=new Map(),collections=new Map()
  const create=id=>{
    const figure={version:'0.2',title:'Study',canvas:{width:1000,height:620},style:{preset:'precise',accent:'blue',roughness:0,seed:1},references:[],
      publication:{version:1,widthMm:90,minFontPt:8,minStrokePt:.25,showTitle:false},
      containers:[{id:'stage',parentId:null,title:'Canvas',role:'stage',x:0,y:0,width:1000,height:620,titleDetached:true,visual:{fill:'none',stroke:'none'}}],
      nodes:[{id:'a',parentId:'stage',kind:'rectangle',label:'Encoder',x:120,y:200,width:140,height:80},
        {id:'b',parentId:'stage',kind:'rectangle',label:'Decoder',x:600,y:200,width:140,height:80},
        {id:'hidden',parentId:'stage',kind:'text',label:'PRIVATE_STUDY_247',x:80,y:420,width:200,height:60,visible:false}],edges:[{id:'link',source:'a',target:'b',sourcePort:'right',targetPort:'left'}]}
    return {id,projectId:id,projectName:'Study',name:'Study',hasAccess:true,myRole:'owner',canRead:true,canWrite:true,canComment:true,canInvite:true,canManage:true,canUseHarness:true,revision:1,payload:{figure},updatedAt:new Date().toISOString(),ownerId:'author',visibility:'private'}
  }
  await page.route('**/api/**',async route=>{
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
    if(path.startsWith('/api/user/records/')){
      const [kind,id]=path.split('/').slice(4)
      const key=kind+'/'+id,current=collections.get(key)
      if(request.method()==='PUT'){
        const {revision,data}=request.postDataJSON()
        if(revision!==(current?.revision??0))return route.fulfill({status:409,json:{error:'stale'}})
        const row={id,revision:revision+1,data}
        collections.set(key,row)
        return route.fulfill({json:row})
      }
      return route.fulfill({json:[...collections.entries()].filter(([key])=>key.startsWith(kind+'/')).map(([,row])=>row)})
    }
    return route.fulfill({json:request.method()==='GET'?[]:{}})
  })
  async function visit(id){
    if(!projects.has(id))projects.set(id,create(id))
    await page.goto(base+'/workspace?project='+id,{waitUntil:'domcontentloaded'})
    await page.getByTestId('figure-canvas').waitFor()
  }
  await visit('one')
  return {visit,projects,collections}
}

export async function checkResearchWorkflow({page,workspace,results}){
  page.setDefaultTimeout(10_000)
  const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true})
  const rail=name=>button(name,page.locator('.activity-rail')).click()
  const node=id=>page.locator(`[data-hit-layer="objects"] [data-object-id="${id}"]`)
  const save=async id=>{
    await page.getByTestId('figure-canvas').focus()
    await page.keyboard.press('Control+s')
    await page.getByText('已同步',{exact:true}).waitFor()
    return structuredClone(workspace.projects.get(id).payload.figure)
  }
  await node('a').click()
  await button('仅改选区').click()
  const scope=page.getByTestId('edit-scope')
  await scope.waitFor()
  await node('b').click()
  assert.match(await scope.textContent(),/Encoder/)
  await button('解除选区限制').click()
  await rail('图标')
  await page.getByLabel('搜索图标',{exact:true}).fill('冻结编码器')
  await button('插入组件 冻结编码器').click()
  const first=await save('one'),encoder=first.nodes.find(n=>n.label==='Frozen encoder')
  assert.equal(encoder.iconId,'paper:lock')
  assert.equal(encoder.structure.type,'encoder')
  assert(!encoder.locked)

  await page.keyboard.press('Control+k')
  await page.getByLabel('搜索命令或图层',{exact:true}).fill('自动布局')
  await page.getByRole('option',{name:'自动布局',exact:true}).click()
  await button('对比两版构图').click()
  const choices=page.locator('.layout-alternatives .layout-preview')
  await choices.nth(1).waitFor()
  await choices.nth(1).getByRole('button').click()
  await button('应用布局').click()
  const arranged=await save('one')
  assert.deepEqual(arranged.nodes.map(n=>n.id),first.nodes.map(n=>n.id))
  assert.notDeepEqual(arranged.nodes.map(n=>n.x),first.nodes.map(n=>n.x))
  const endpoints=doc=>doc.edges.map(({id,source,target})=>[id,source,target])
  assert.deepEqual(endpoints(arranged),endpoints(first))
  await page.keyboard.press('Control+z')
  assert.deepEqual((await save('one')).nodes,first.nodes)

  await rail('参考图')
  const png=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=400;canvas.height=160
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#285487';ctx.fillRect(0,0,200,160);ctx.fillStyle='#c7342d';ctx.fillRect(200,0,200,160)
    ctx.fillStyle='#ffffff';ctx.font='24px Arial';ctx.fillText('Layout A',42,86);ctx.fillText('Omit B',260,86)
    return canvas.toDataURL().split(',')[1]
  })
  await page.getByLabel('导入参考图',{exact:true}).setInputFiles({name:'example.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
  const citation=page.getByLabel('参考图引用',{exact:true})
  await citation.fill('Author example · Fig 2A')
  await citation.press('Tab')
  await page.getByText('精确设置区域（%）',{exact:true}).click()
  const width=page.locator('.reference-evidence input[type=number]').nth(2)
  await width.fill('50');await width.press('Tab')
  await button('保存选区为参考片段').click()
  await page.getByLabel('片段名称',{exact:true}).fill('Left panel')
  await page.getByLabel('借鉴什么',{exact:true}).fill('Blue grouping')
  await page.getByLabel('不要沿用',{exact:true}).fill('Labels and values')
  await page.getByLabel('用在哪里',{exact:true}).fill('Encoder branch')
  await button('保存到个人片段库').click()
  await button('加入本图').waitFor()
  await page.getByText(/已加入片段库/).waitFor()
  const stored=workspace.collections.get('reference-clips/collection').data.assets
  assert.equal(stored.length,1)
  assert.equal(stored[0].pixelWidth,200)
  assert.equal(stored[0].pixelHeight,160)
  assert.equal(stored[0].clip.origin.region.width,.5)
  assert.equal(stored[0].citation,'Author example · Fig 2A')
  assert.deepEqual(stored[0].clip.guide,{borrow:'Blue grouping',avoid:'Labels and values',target:'Encoder branch'})
  const pixel=await page.evaluate(async url=>{
    const bitmap=await createImageBitmap(await (await fetch(url)).blob())
    const ctx=document.createElement('canvas').getContext('2d')
    ctx.drawImage(bitmap,0,0);bitmap.close()
    return [...ctx.getImageData(185,30,1,1).data]
  },stored[0].dataUrl)
  assert(pixel[2]>pixel[0],'the omitted red half must not enter the crop')
  assert.equal((await save('one')).references.length,1)

  await workspace.visit('two')
  await rail('参考图')
  await button('参考片段').click()
  await button('附给助手').click()
  await page.locator('.assistant-attachment-chip').getByText('Left panel',{exact:true}).waitFor()
  const second=await save('two')
  assert.equal(second.references.length,1)
  assert.equal(second.references[0].sha256,stored[0].sha256)
  assert.equal(second.references[0].clip.guide.target,'Encoder branch')
  assert.notEqual(second.references[0].sha256,workspace.projects.get('one').payload.figure.references[0].sha256)
  await button('选参考图').click()
  assert.equal(await page.getByLabel('不要沿用',{exact:true}).inputValue(),'Labels and values')
  await page.keyboard.press('Escape')
  const exportDialog=page.getByRole('dialog',{name:'导出图件',exact:true})
  const download=async editable=>{
    await button('导出图件',page.locator('.workspace-header')).click()
    const include=exportDialog.getByRole('checkbox',{name:'下载可回编 SVG'})
    assert.equal(await include.isChecked(),false)
    if(editable)await include.check()
    const [file]=await Promise.all([page.waitForEvent('download'),button('下载文件',exportDialog).click()])
    assert.equal(file.suggestedFilename(),editable?'Study.editable.svg':'Study.svg')
    return readFile(await file.path(),'utf8')
  }
  const source=await download(true),publication=await download(false)
  assert.match(source,/<metadata>/)
  assert.match(source,/PRIVATE_STUDY_247/)
  assert.doesNotMatch(publication,/metadata|PRIVATE_STUDY_247|Author example|data:image|data-object-id/)
  assert.match(publication,/Encoder/)
  assert.match(publication,/width="90mm" height="55.8mm"/)
  await button('导出图件',page.locator('.workspace-header')).click()
  // Use Chromium's PDF printer on the actual popup instead of opening the interactive print dialog.
  await page.evaluate(()=>{
    const open=window.open.bind(window)
    window.open=(...args)=>{
      const popup=open(...args)
      popup.print=()=>{popup.document.body.dataset.printRequested='true'}
      window.open=open
      return popup
    }
  })
  const [popup]=await Promise.all([page.waitForEvent('popup'),button('导出矢量 PDF',exportDialog).click()])
  await popup.locator('body[data-print-requested] svg').waitFor()
  assert.doesNotMatch(await popup.content(),/PRIVATE_STUDY_247|Author example|<metadata/)
  const pdf=await popup.pdf({preferCSSPageSize:true,path:join(results,'publication.pdf')})
  const pages=[...pdf.toString('latin1').matchAll(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/g)]
  assert.equal(pages.length,1)
  // Chromium rounds the paper size to device pixels.
  for(const [index,mm] of [[1,90],[2,55.8]])assert(Math.abs(Number(pages[0][index])*25.4/72-mm)<.5)
  await popup.close()
  await button('取消',exportDialog).click()

  await workspace.visit('metrics')
  await button('实验图表').click()
  await button('导入数据，让助手选图').click()
  const dataDialog=page.getByRole('dialog',{name:'导入数据与选图',exact:true})
  await dataDialog.getByLabel('导入选图数据文件',{exact:true}).setInputFiles({
    name:'raw.csv',mimeType:'text/csv',buffer:Buffer.from('Method,Run\nA,1\nB,2'),
  })
  await dataDialog.getByText(/raw\.csv · SHA-256/).waitFor()
  await dataDialog.getByLabel('选图数值含义',{exact:true}).selectOption('raw-observations')
  await dataDialog.getByLabel('选图误差含义',{exact:true}).fill('SD')
  await dataDialog.getByLabel('选图原始数据',{exact:true}).fill('Method,Mean\nA,3\nB,4')
  assert.equal(await dataDialog.getByLabel('选图数据名称',{exact:true}).inputValue(),'导入数据')
  assert.equal(await dataDialog.getByLabel('选图数值含义',{exact:true}).inputValue(),'unspecified')
  assert.equal(await dataDialog.getByLabel('选图误差含义',{exact:true}).inputValue(),'')
  assert.doesNotMatch(await dataDialog.textContent(),/raw\.csv/)
  await button('取消',dataDialog).click()
  await button('消融对比 · 六种方法与四项指标').click()
  await button('新建图件并插入').click()
  const example=await save('metrics')
  const panels=doc=>doc.containers.filter(c=>c.dataChart)
  assert.equal(panels(example).length,4)
  assert(panels(example).every(c=>c.dataChart.spec.origin==='example'))
  await page.keyboard.press('Shift+Digit1')
  const panel=panels(example)[0],spec=panel.dataChart.spec
  await page.keyboard.press('Control+k')
  await page.getByLabel('搜索命令或图层',{exact:true}).fill(panel.title)
  await page.getByRole('option',{name:'定位 · '+panel.title,exact:true}).first().click()
  await button('编辑图表数据').click()
  const dialog=page.getByRole('dialog',{name:'实验图表数据',exact:true})
  const upload=dialog.getByLabel('导入图表数据文件',{exact:true}),definition=dialog.getByLabel('误差棒含义',{exact:true})
  const csv=(labels,offset)=>Buffer.from(['Method,RMSE,RMSE_err',...labels.map((m,i)=>`${m},${(i+offset)/100},0.01`)].join('\n'))
  const table=dialog.getByLabel('实验图表数据表',{exact:true})
  await table.fill((await table.inputValue()).replace('0.46','0.47'))
  assert.equal(await dialog.getByLabel('图表数据标记',{exact:true}).inputValue(),'example')
  await upload.setInputFiles({name:'old-a.csv',mimeType:'text/csv',buffer:csv(spec.x,21)})
  await dialog.getByText(/old-a\.csv/).waitFor()
  await definition.fill('Mean ± SD')
  await dialog.getByLabel('实验数据来源',{exact:true}).fill('Test bench')
  await upload.setInputFiles({name:'new-b.csv',mimeType:'text/csv',buffer:csv([...spec.x].reverse(),33)})
  await dialog.getByText(/new-b\.csv/).waitFor()
  assert.equal(await definition.inputValue(),'')
  assert(await button('更新图表',dialog).isDisabled())
  await definition.fill('Mean ± SE')
  await button('更新图表',dialog).click()
  const revised=await save('metrics')
  const updated=panels(revised).find(c=>c.id===panel.id).dataChart.spec
  assert.equal(updated.errorLabel,'Mean ± SE')
  assert.equal(updated.origin,'user')
  assert.equal(updated.series[0].values[0],.33)
  assert.match(updated.dataSource,/new-b\.csv.*SHA-256 [a-f0-9]{64}\nTest bench/)
  assert.doesNotMatch(JSON.stringify(revised),/old-a\.csv/)
  const colors=(doc,data)=>Object.fromEntries(data.x.map((x,i)=>[x,doc.nodes.find(n=>n.parentId===panel.id&&n.chart?.key==='series-0-point-'+i).visual.fill]))
  assert.deepEqual(colors(revised,updated),colors(example,spec))
  assert.deepEqual(panels(revised).slice(1),panels(example).slice(1))
}
