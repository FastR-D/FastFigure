import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
const require=createRequire(import.meta.url)
let chromium;try{({chromium}=require('playwright-core'))}catch{({chromium}=require('../../packages/render-worker/node_modules/playwright'))}
const [origin,product,output]=process.argv.slice(2)
const browser=await chromium.launch({executablePath:process.env.TEST_BROWSER_PATH,headless:true})
try{
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[]
 if(process.env.TEST_CDN_FONT!=='1')await page.route('https://cdn.jsdelivr.net/**',route=>route.abort());
 page.on('pageerror',error=>errors.push(error.message));page.on('requestfailed',r=>{if(process.env.TEST_CDN_FONT==='1'&&r.url().includes('jsdelivr')&&r.failure()?.errorText!=='net::ERR_ABORTED')console.log('CDN request failed:',r.url(),r.failure()?.errorText)})
 await page.goto(origin,{waitUntil:"domcontentloaded"});await page.getByRole('heading',{level:1}).waitFor();assert.equal((await page.locator('.product-wordmark').textContent()).trim(),product)
 if(process.env.TEST_CDN_FONT==='1'){
 await page.waitForFunction(()=>Array.from(document.fonts).some(f=>f.family.includes('Harmony')),{},{timeout:20000});
 const loadedFonts=await page.evaluate(async()=>{await document.fonts.load('400 14px "HarmonyOS Sans SC"','科研');await document.fonts.ready;return Array.from(document.fonts).filter(f=>f.family.includes('Harmony')&&f.status==='loaded').length});assert(loadedFonts>0,'CDN HarmonyOS Sans must load');console.log('Harmony CDN faces loaded:',loadedFonts);
 }else{assert.equal(await page.locator('link[data-product-font]').count(),1);console.log('CDN unavailable: system font fallback keeps product UI usable')}
 await mkdir(output,{recursive:true});await page.screenshot({path:output+'/landing.png',fullPage:true})
 await page.goto(origin+'/login');await page.getByRole('heading',{level:1}).waitFor();await page.screenshot({path:output+'/login.png',fullPage:true});
 const cookie=product.toLowerCase()+'_session'
 await context.addCookies([{name:cookie,value:'alice',url:origin}]);await page.goto(origin+'/panel');await page.getByRole('heading',{name:'我的项目'}).waitFor()
 await page.getByRole('button',{name:'新建项目',exact:true}).first().click();await page.getByLabel('新项目').fill('Browser smoke');await page.getByRole('button',{name:'创建项目',exact:true}).click();await page.waitForURL('**/workspace?project=*')
 if(product==='FastFigure'){await page.locator('.workspace-shell').waitFor();const saved=page.waitForResponse(response=>response.request().method()==='PUT'&&response.url().includes('/api/projects/'));await page.getByRole('button',{name:'保存',exact:true}).first().click();assert.equal((await saved).status(),200);const stored=await page.evaluate(()=>fetch('/api/projects/'+new URL(location.href).searchParams.get('project')).then(r=>r.json()));assert(stored.payload.figure)}
 else {await page.waitForTimeout(2500)}

 if(product==='FastFigure'){
  const aliceURL=page.url()
  await page.evaluate(()=>localStorage.setItem('fastfigure.image-drafts.v1',JSON.stringify({content:'legacy-unowned-private-draft'})))
  const openDraft=async()=>{await page.getByRole('button',{name:'参考图',exact:true}).click();await page.getByRole('button',{name:'AI 图像草稿',exact:true}).click();await page.getByLabel('AI 草稿内容').waitFor()}
  await openDraft();assert.equal(await page.getByLabel('AI 草稿内容').inputValue(),'');await page.getByLabel('AI 草稿内容').fill('alice-project-private-draft')
  await page.waitForFunction(()=>Object.keys(localStorage).some(k=>k.includes(':scoped:')&&(localStorage.getItem(k)||'').includes('alice-project-private-draft')))
  const second=await page.evaluate(()=>fetch('/api/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Second isolation project'})}).then(r=>r.json()))
  await page.goto(origin+'/workspace?project='+second.id);await page.locator('.workspace-shell').waitFor();await openDraft();assert.equal(await page.getByLabel('AI 草稿内容').inputValue(),'')
  await page.goto(aliceURL);await page.locator('.workspace-shell').waitFor();await openDraft();assert.equal(await page.getByLabel('AI 草稿内容').inputValue(),'alice-project-private-draft')
  await context.addCookies([{name:cookie,value:'bob',url:origin}]);const otherTab=await context.newPage();await otherTab.goto(origin+'/panel');await otherTab.getByRole('heading',{name:'我的项目'}).waitFor()
  await page.waitForFunction(()=>!document.querySelector('.workspace-shell'));await otherTab.close()
  await page.goto(origin+'/panel');const bob=await page.evaluate(()=>fetch('/api/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Bob isolation project'})}).then(r=>r.json()))
  await page.goto(origin+'/workspace?project='+bob.id);await page.locator('.workspace-shell').waitFor();await openDraft();assert.equal(await page.getByLabel('AI 草稿内容').inputValue(),'');await page.getByLabel('AI 草稿内容').fill('bob-private-draft')
  await context.addCookies([{name:cookie,value:'alice',url:origin}]);await page.goto(aliceURL);await page.locator('.workspace-shell').waitFor();await openDraft();assert.equal(await page.getByLabel('AI 草稿内容').inputValue(),'alice-project-private-draft')
  console.log('Private cache: legacy ignored, projects/accounts isolated, stale tab unmounted')
 }
 await page.screenshot({path:output+'/workspace.png',fullPage:true})
 await page.goto(origin+'/panel');await page.getByRole('heading',{name:'我的项目'}).waitFor();await page.locator('.product-project-link').first().waitFor();await page.screenshot({path:output+'/projects.png',fullPage:true});
 await page.getByLabel('搜索项目').fill('__no_matching_project__');assert.equal(await page.locator('.product-project-link').count(),0);await page.getByLabel('搜索项目').fill('');
 await page.getByRole('button',{name:'归档',exact:true}).first().click();await page.getByText('项目已归档',{exact:true}).waitFor();await page.getByRole('button',{name:/已归档/}).click();await page.locator('.product-project-link').first().waitFor();await page.getByRole('button',{name:'恢复项目',exact:true}).first().click();await page.getByText('项目已恢复',{exact:true}).waitFor();
 await page.getByRole('button',{name:/我的项目/}).click();await page.locator('.product-project-link').first().waitFor();
 await context.addCookies([{name:cookie,value:'admin',url:origin}]);await page.goto(origin+'/panel');await page.getByRole('button',{name:'用户与权限'}).click();await page.getByRole('heading',{name:'用户与权限'}).waitFor();assert(await page.getByRole('button',{name:'停用',exact:true}).count()>=3)
 await page.screenshot({path:output+'/admin.png',fullPage:true})
 await page.getByRole('button',{name:'站点设置',exact:true}).click();await page.getByRole('checkbox').uncheck();await page.getByRole('button',{name:'保存设置'}).click();await page.waitForTimeout(300)
 const settings=await page.evaluate(()=>fetch('/api/admin/settings').then(r=>r.json()));assert.equal(settings.registration,false)
 await page.setViewportSize({width:390,height:844});await page.goto(origin,{waitUntil:"domcontentloaded"});await page.getByRole('heading',{level:1}).waitFor();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile page overflows');await page.screenshot({path:output+'/mobile.png',fullPage:true})
 assert.deepEqual(errors,[]);console.log(product+' browser product flow passed')
}finally{await browser.close()}
