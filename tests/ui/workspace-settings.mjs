import assert from 'node:assert/strict';
import {join} from 'node:path';
import {advanced} from './workspace.mjs';

export async function checkWorkspaceSettings({page,canvas,panel,original,saveProject,undo,results}){
    const menu=page.getByRole('button',{name:'工作空间菜单',exact:true});assert(await menu.isVisible());
    const navigation=page.getByRole('navigation',{name:'工作区导航',exact:true});await navigation.getByRole('button',{name:'助手',exact:true}).click();
    assert.equal(await panel.locator('.assistant-settings,header.assistant-heading').count(),0);
    const taskRow=await panel.locator('.assistant-task-row').evaluate(element=>{const label=element.querySelector('span').getBoundingClientRect(),dropdown=element.querySelector('select').getBoundingClientRect();return{labelX:label.x,labelEnd:label.right,selectX:dropdown.x,labelY:label.y+label.height/2,selectY:dropdown.y+dropdown.height/2};});assert(taskRow.selectX>taskRow.labelEnd);assert((await panel.getByRole('combobox',{name:'助手本轮任务',exact:true}).boundingBox()).height<=24);assert(Math.abs(taskRow.labelY-taskRow.selectY)<1);
    assert.equal(await panel.getByRole('button',{name:'助手设置',exact:true}).count(),0);await panel.getByRole('button',{name:'切换模型设置',exact:true}).click();const dialog=page.getByRole('dialog',{name:'助手设置',exact:true});await dialog.waitFor();const box=await dialog.boundingBox();assert(Math.abs(box.x+box.width/2-960)<1);assert(Math.abs(box.y+box.height/2-540)<1);assert.equal(await dialog.getByRole('button',{name:'运行时限',exact:true}).count(),0);
    const provider=dialog.getByRole('combobox',{name:'Harness 类型',exact:true});
    await provider.selectOption({label:'Claude'});
    await dialog.getByRole('button',{name:'保存 Harness 设置',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    await panel.getByRole('button',{name:'切换模型设置',exact:true}).click();assert.equal(await provider.inputValue(),'claude');
    await provider.selectOption({label:'Codex'});await page.screenshot({path:join(results,'assistant-settings.png'),animations:'disabled'});
    await dialog.getByRole('button',{name:'保存 Harness 设置',exact:true}).click();await dialog.waitFor({state:'hidden'});
    const execution=await page.evaluate(()=>JSON.parse(localStorage.getItem('fastfigure.harness.execution')));
    assert.equal(execution.provider,'codex');assert(!('timeoutSeconds' in execution));
    await navigation.getByRole('button',{name:'组件',exact:true}).click();assert.deepEqual(await saveProject(),original);
    const width=page.getByRole('spinbutton',{name:'画布宽度',exact:true}),height=page.getByRole('spinbutton',{name:'画布高度',exact:true});assert.equal(await width.inputValue(),'1000');assert.equal(await height.inputValue(),'620');
    await width.fill('1200');await width.press('Enter');await height.fill('800');await height.press('Enter');const resized=await saveProject();assert.deepEqual(resized.canvas,{...original.canvas,width:1200,height:800});assert.deepEqual(resized.nodes,original.nodes);assert.deepEqual(resized.edges,original.edges);assert.equal(await canvas.getAttribute('viewBox'),'0 0 1200 800');const paper=await page.locator('.figure-paper').boundingBox();assert(Math.abs(paper.width/paper.height-1.5)<.01);
    for(const value of ['400','','4097','1200.5']){await width.fill(value);await width.press('Enter');assert.equal(await width.inputValue(),'1200');assert.deepEqual(await saveProject(),resized);}
    await height.fill('200');await height.press('Tab');assert.equal(await height.inputValue(),'800');
    assert.equal(await height.getAttribute('aria-invalid'),'true');assert.deepEqual(await saveProject(),resized);
    const png=await page.evaluate(async doc=>{const {exportPng}=await import('/src/core/export.ts'),blob=await exportPng(doc),image=await createImageBitmap(blob),result={width:image.width,height:image.height,type:blob.type};image.close();return result;},resized);assert.deepEqual(png,{width:2400,height:1600,type:'image/png'});
    await page.screenshot({path:join(results,'custom-canvas.png'),animations:'disabled'});await undo();await undo();assert.deepEqual(await saveProject(),original);assert.equal(await width.inputValue(),'1000');assert.equal(await height.inputValue(),'620');
    assert.notEqual(await height.getAttribute('aria-invalid'),'true');
}

export async function checkRootDeletion({page,saveProject,undo,results}){
    const original=await saveProject(),canvas=page.getByTestId('figure-canvas'),sidebar=page.locator('#workspace-sidebar'),inspector=page.getByRole('complementary',{name:'对象属性',exact:true});
    const search=sidebar.getByRole('textbox',{name:'搜索组件',exact:true});await search.fill('Editing text');await search.press('Delete');assert.deepEqual(await saveProject(),original);await search.fill('');
    const clear=inspector.getByRole('button',{name:'清空画布内容',exact:true});
    await canvas.locator('[data-container-handle="stage"]').press('Space');await page.keyboard.press('Delete');
    const blank=await saveProject();assert.equal(blank.nodes.length,0);assert.equal(blank.edges.length,0);assert.equal(blank.containers.length,1);assert.deepEqual(blank.containers[0].visual,{fill:'none',stroke:'none'});assert.equal(blank.containers[0].width,original.canvas.width);assert.equal(blank.containers[0].height,original.canvas.height);assert.equal(await canvas.locator('[data-object-paint-id]').count(),0);
    await page.screenshot({path:join(results,'deleted-root-canvas.png'),animations:'disabled'});
    await sidebar.getByRole('button',{name:'添加矩形',exact:true}).click();assert.equal((await saveProject()).nodes.length,1);await undo();assert.deepEqual(await saveProject(),blank);await undo();assert.deepEqual(await saveProject(),original);
    await page.getByRole('button',{name:'重做 · Ctrl / ⌘ Shift Z',exact:true}).click();assert.deepEqual(await saveProject(),blank);await undo();assert.deepEqual(await saveProject(),original);
    await advanced(page);
    await clear.click();assert.deepEqual(await saveProject(),blank);await undo();assert.deepEqual(await saveProject(),original);
}

export async function checkCompactAttachments({page,panel,saveProject,undo,choose,results}){
    const original=await saveProject(),navigation=page.getByRole('navigation',{name:'工作区导航',exact:true}),sidebar=page.locator('#workspace-sidebar');
    await sidebar.getByRole('button',{name:'基础',exact:true}).click();await sidebar.getByRole('textbox',{name:'搜索组件',exact:true}).fill('配对身份矩阵');await sidebar.getByRole('button',{name:'查看图库构件 配对身份矩阵',exact:true}).click();
    const componentDialog=page.getByRole('dialog',{name:'组件详情',exact:true});assert((await componentDialog.locator(':scope > header').boundingBox()).height<=50);
    assert(await componentDialog.getByRole('spinbutton',{name:'组件插入缩放百分比',exact:true}).evaluate(el=>!!el.closest('.component-settings')));
    assert(await componentDialog.getByText('参考与派生来源',{exact:true}).evaluate(el=>!!el.closest('.component-settings')));
    const columns=await componentDialog.evaluate(el=>{const left=el.querySelector('.component-preview-pane').getBoundingClientRect(),right=el.querySelector('.component-settings').getBoundingClientRect();return{leftEnd:left.right,rightX:right.x,leftY:left.y,rightY:right.y}});assert(columns.rightX>columns.leftEnd);assert(Math.abs(columns.leftY-columns.rightY)<1);
    await page.screenshot({path:join(results,'compact-component-dialog.png'),animations:'disabled'});await componentDialog.getByRole('button',{name:'关闭组件弹窗',exact:true}).click();await sidebar.getByRole('textbox',{name:'搜索组件',exact:true}).fill('');
    await navigation.getByRole('button',{name:'助手',exact:true}).click();assert.equal(await panel.getByRole('button',{name:'助手设置',exact:true}).count(),0);assert.equal(await panel.getByText(/参考组件（/).count(),0);
    const task=await panel.getByRole('combobox',{name:'助手本轮任务',exact:true}).boundingBox();assert(task.height<=24);
    await panel.getByRole('button',{name:'切换模型设置',exact:true}).click();const settings=page.getByRole('dialog',{name:'助手设置',exact:true});
    assert((await settings.locator(':scope > header').boundingBox()).height<=50);
    // The embedded execution settings add four fields. Keep the surrounding controls compact.
    const dialogHeight=(await settings.boundingBox()).height,executionHeight=(await settings.locator('.harness-settings').boundingBox()).height;
    assert(dialogHeight-executionHeight<360);assert(dialogHeight<page.viewportSize().height*.6);
    assert(await settings.locator('.fastui-modal-body').evaluate(el=>el.scrollHeight<=el.clientHeight+1));
    await page.screenshot({path:join(results,'compact-assistant-settings.png'),animations:'disabled'});await settings.getByRole('button',{name:'完成',exact:true}).click();
    const draft=panel.getByRole('textbox',{name:'绘图要求',exact:true}),prior=await draft.inputValue();await draft.fill('Keep my request while adding references.');
    await panel.getByRole('button',{name:'选组件',exact:true}).click();const components=page.getByRole('dialog',{name:'选择参考组件',exact:true});await components.getByRole('searchbox',{name:'搜索参考组件',exact:true}).fill('训练部署');const card=components.getByRole('button',{name:'选择组件 训练部署 · 阶段与参数迁移',exact:true});await card.click();await components.getByRole('button',{name:'取消',exact:true}).click();assert.equal(await panel.getByRole('button',{name:'移除参考组件 训练部署 · 阶段与参数迁移',exact:true}).count(),0);
    await panel.getByRole('button',{name:'选组件',exact:true}).click();await card.click();await page.screenshot({path:join(results,'component-attachment-picker.png'),animations:'disabled'});await components.getByRole('button',{name:'插入本轮',exact:true}).click();await panel.getByRole('button',{name:'移除参考组件 训练部署 · 阶段与参数迁移',exact:true}).waitFor();assert.deepEqual(await saveProject(),original);
    const image=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=200;c.height=120;const ctx=c.getContext('2d');ctx.fillStyle='#f1f6ff';ctx.fillRect(0,0,200,120);ctx.fillStyle='#476ea8';ctx.fillRect(30,30,70,50);return c.toDataURL('image/png').split(',')[1]});
    await navigation.getByRole('button',{name:'参考图',exact:true}).click();await page.getByLabel('导入参考图',{exact:true}).setInputFiles({name:'Picker reference.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});await page.getByRole('button',{name:'重建整张参考图',exact:true}).waitFor();const source=await saveProject(),ref=source.references[0];
    await navigation.getByRole('button',{name:'助手',exact:true}).click();await panel.getByRole('button',{name:'选参考图',exact:true}).click();const refs=page.getByRole('dialog',{name:'选择参考图',exact:true});await refs.getByRole('button',{name:`选择参考图 ${ref.title}`,exact:true}).click();await choose(`参考用途 ${ref.title}`,'构图',refs);await refs.getByRole('button',{name:'插入本轮',exact:true}).click();await panel.getByRole('button',{name:`移除参考图 ${ref.title}`,exact:true}).waitFor();
    await panel.getByRole('button',{name:'选参考图',exact:true}).click();await refs.getByRole('button',{name:`选择参考图 ${ref.title}`,exact:true}).click();await page.keyboard.press('Escape');await panel.getByRole('button',{name:`移除参考图 ${ref.title}`,exact:true}).waitFor();
    const galleryImage=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=240;c.height=140;const ctx=c.getContext('2d');ctx.fillStyle='#eff7ed';ctx.fillRect(0,0,240,140);ctx.fillStyle='#56975a';ctx.fillRect(40,40,130,50);return c.toDataURL('image/jpeg').split(',')[1]});
    const routePattern='https://raw.githubusercontent.com/qwdwqfwq/topconf-paper-figure-gallery/**',respond=route=>route.fulfill({status:200,contentType:'image/jpeg',headers:{'access-control-allow-origin':'*'},body:Buffer.from(galleryImage,'base64')});await page.route(routePattern,respond);
    await panel.getByRole('button',{name:'选图库',exact:true}).click();const gallery=page.getByRole('dialog',{name:'从论文图库选择',exact:true});await gallery.getByRole('button',{name:/^选择论文图 /}).first().click();assert.deepEqual(await saveProject(),source);await page.screenshot({path:join(results,'paper-attachment-picker.png'),animations:'disabled'});await gallery.getByRole('button',{name:'插入本轮',exact:true}).click();assert.equal(await Promise.race([gallery.waitFor({state:'hidden'}).then(()=> 'imported'),gallery.getByRole('alert').waitFor().then(()=>gallery.getByRole('alert').innerText())]),'imported');const withPaper=await saveProject();assert.equal(withPaper.references.length,2);assert(withPaper.references[1].citation.includes('Top-Conf'));assert.equal(await draft.inputValue(),'Keep my request while adding references.');
    await page.screenshot({path:join(results,'compact-assistant-attachments.png'),animations:'disabled'});
    await panel.getByRole('button',{name:'移除参考组件 训练部署 · 阶段与参数迁移',exact:true}).click();for(const item of withPaper.references)await panel.getByRole('button',{name:`移除参考图 ${item.title}`,exact:true}).click();await draft.fill(prior);await page.unroute(routePattern,respond);await undo();await undo();assert.deepEqual(await saveProject(),original);await navigation.getByRole('button',{name:'组件',exact:true}).click();
}
