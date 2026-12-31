/* global window, DOMPoint, crypto, fetch */
import assert from 'node:assert/strict';
import {Buffer} from 'node:buffer';
import { reconstructionFixture } from '../../experiments/fixtures.mjs';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
export async function checkReconstruction({ page, panel, saveProject, undo, choose, results, commandRequest, run, turn }) {
    const expandAdvanced = async () => {
        const summary=page.locator('.inspector-advanced:not([open]) > summary');
        if(await summary.isVisible())await summary.click();
    };
    const png = await reconstructionFixture(page);
    await page.getByRole('button', { name: '参考图', exact: true }).click();
    await page.getByLabel('导入参考图', { exact: true }).setInputFiles(png);
    await page.getByRole('button', { name: '重建整张参考图', exact: true }).waitFor();
    const source = await saveProject();
    await page.getByRole('button', { name: 'AI 图像草稿', exact: true }).click();
    await page.getByRole('textbox', { name: 'AI 草稿名称', exact: true }).fill('Generated fixture draft');
    await page.getByRole('textbox', { name: 'AI 草稿内容规格', exact: true }).fill('Encoder and output with an editable curve and arrow; no measurements.');
    await page.getByText('选择参考图（0）', { exact: true }).click();
    await page.getByRole('checkbox', { name: `草稿参考图 ${source.references[0].title}`, exact: true }).check();
    const draft = await commandRequest('/api/image-drafts/runs', () => page.getByRole('button', { name: '生成一张草稿', exact: true }).click());
    await page.getByRole('button', { name: '重建草稿 Generated fixture draft', exact: true }).waitFor();
    await page.getByRole('button', { name: '放大草稿 Generated fixture draft', exact: true }).click();
    await page.getByRole('button', { name: '关闭大图', exact: true }).click();
    const bundleDownload=page.waitForEvent('download');
    await page.getByRole('button', { name: '导出草稿包 Generated fixture draft', exact: true }).click();
    const bundleFile=await bundleDownload,bundlePath=join(results,'generated-draft.json');await bundleFile.saveAs(bundlePath);const bundle=JSON.parse(readFileSync(bundlePath,'utf8'));
    assert.equal(bundle.format,'fastfigure.image-draft');assert.equal(bundle.origin.runId,draft.id);assert.equal(createHash('sha256').update(Buffer.from(bundle.image.base64,'base64')).digest('hex'),bundle.origin.sha256);
    assert.deepEqual(await saveProject(), source);
    await page.getByRole('button', { name: '重建草稿 Generated fixture draft', exact: true }).click();
    await panel.getByRole('button', { name: '发送要求', exact: true }).waitFor();
    await panel.getByRole('textbox',{name:'绘图要求',exact:true}).fill('IMAGE_COMPONENT_LOOKUP_TEST RECONSTRUCTION_REUSE_TEST：寻找裁片中可复用的张量片层，保留其他区域并说明差异。');
    // Lose just the first successful preview reply at the in-browser command boundary.
    await page.evaluate(async()=>{
        const {generation}=await import('/src/generation/api.ts');
        const submit=generation.submitSelectionPreviews;
        generation.submitSelectionPreviews=async function(...args){
            await submit.apply(this,args);
            generation.submitSelectionPreviews=submit;
            window.previewReplyLost=true;
            throw Object.assign(new Error('Fixture: preview reply lost'),{status:503});
        };
    });
    const lookup=await commandRequest('/api/harness/runs',()=>panel.getByRole('button',{name:'看图找重绘素材',exact:true}).click());
    const lookupTurn=turn(lookup.id);
    assert.equal(lookup.input.intent,'find-components');
    await panel.getByRole('button',{name:'采用素材并准备重绘',exact:true}).waitFor();
    const lookupRun=await run(lookup.id),lookupReport=lookupRun.summary.repositoryRecall;
    assert(await page.evaluate(()=>window.previewReplyLost));assert.equal(lookupReport.selection.previews.status,'ready');assert.equal(lookupReport.selection.previews.sheets.reduce((count,sheet)=>count+sheet.tiles.length,0),lookupReport.selection.candidates.length);
    assert.equal(lookupRun.summary.hasProposal,false);assert.equal(lookupReport.catalogue.length,1);assert(!lookupReport.visualQuery.searchQuery.includes('invisible-secret-algorithm'));
    await lookupTurn.locator('summary').filter({hasText:'看图素材检索'}).click();await lookupTurn.locator('summary').filter({hasText:'助手逐项筛选'}).click();await lookupTurn.getByRole('button',{name:'查看筛选图谱第 1 页',exact:true}).click();const selectionImage=page.getByRole('img',{name:'第 1 页实际筛选图谱',exact:true});const selectionHash=await selectionImage.evaluate(async image=>{await image.decode();return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await(await fetch(image.src)).arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('')});assert.equal(selectionHash,lookupReport.selection.previews.sheets[0].sha256);await page.getByRole('button',{name:'关闭组件图谱',exact:true}).click();await panel.getByRole('button',{name:'核对检索裁片',exact:true}).click();const queryImage=panel.getByRole('img',{name:'模型实际用于素材检索的裁片',exact:true});await queryImage.waitFor();const queryHash=await queryImage.evaluate(async image=>{await image.decode();const bytes=await(await fetch(image.src)).arrayBuffer();return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')});assert.equal(queryHash,lookupReport.visualQuery.imageSha256);
    await panel.getByRole('button',{name:'采用素材并准备重绘',exact:true}).click();await panel.getByText('已采用看图检索的冻结素材与裁片',{exact:true}).waitFor();
    await panel.getByRole('textbox',{name:'绘图要求',exact:true}).fill('RECONSTRUCTION_REUSE_TEST：用指定原生素材近似输出区域，并明确列出差异；左侧保留描摹图元。');
    const original = await saveProject();
    assert.equal(original.imageDrafts[0].runId, draft.id);
    const generatedReference = original.references.find(r => r.generated?.runId === draft.id);
    assert(generatedReference);
    const {id:captureRunId}=await commandRequest('/api/harness/runs',()=>panel.getByRole('button', { name: '发送要求', exact: true }).click());
    await panel.getByRole('button', { name: '应用候选图', exact: true }).waitFor();
    await panel.getByRole('button',{name:'查看本轮组件图谱',exact:true}).click();
    const atlas=page.getByRole('img',{name:'本轮实际组件图谱',exact:true});await atlas.waitFor();
    const preview=await atlas.evaluate(async image=>{await image.decode();const bytes=await(await fetch(image.src)).arrayBuffer(),sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');return{width:image.naturalWidth,height:image.naturalHeight,sha256}});assert.equal(preview.width,800);assert.equal(preview.height,480);await page.getByRole('button',{name:'原始像素',exact:true}).click();await page.getByRole('button',{name:'适合窗口',exact:true}).waitFor();
    await page.getByRole('button',{name:'关闭组件图谱',exact:true}).click();
    await panel.getByRole('button',{name:'从候选图采集素材',exact:true}).click();
    const capture=page.getByRole('dialog',{name:'从原生图件采集素材',exact:true});
    const captured=[];
    for(const [preset,name]of [['透视张量栈','Collected native output'],['描摹分区 · Encoder','Collected traced encoder']]){
        await choose('采集范围预设',preset,capture);await capture.getByRole('textbox',{name:'采集组件名称',exact:true}).fill(name);await capture.getByRole('button',{name:'准备采集预览',exact:true}).click();
        const [download]=await Promise.all([page.waitForEvent('download'),capture.getByRole('button',{name:'导出采集组件',exact:true}).click()]);const path=join(results,`${name}.component.json`);await download.saveAs(path);captured.push(JSON.parse(readFileSync(path,'utf8')));
    }
    assert.equal(await capture.getByRole('button',{name:'加入待入库队列',exact:true}).count(),0);
    const captureDownload=page.waitForEvent('download');await capture.getByRole('button',{name:'导出来源快照',exact:true}).click();const sourceDownload=await captureDownload,sourceSnapshotPath=join(results,'capture-source.fastfigure.json');await sourceDownload.saveAs(sourceSnapshotPath);const sourceSnapshotHash=createHash('sha256').update(readFileSync(sourceSnapshotPath)).digest('hex');
    for(const asset of captured){const origin=asset.sources.find(source=>source.collection)?.collection;assert(origin);assert.equal(origin.kind,'candidate');assert.equal(origin.runId,captureRunId);assert.equal(origin.review,'pending');assert.equal(origin.figureSha256,sourceSnapshotHash);assert(asset.sources.some(source=>source.image?.sha256===generatedReference.sha256));}
    await capture.getByRole('button',{name:'关闭采集素材',exact:true}).click();
    assert.deepEqual(await saveProject(), original);assert.equal((await run(captureRunId)).summary.review,'pending');
    await panel.getByRole('button', { name: '应用候选图', exact: true }).click();
    const rebuilt = await saveProject();
    assert(rebuilt.nodes.some(n => n.path?.points.some(p => p.c1)));
    assert(rebuilt.nodes.filter(n=>n.reconstruction).every(n => n.evidence?.image?.sha256 === generatedReference.sha256 && n.evidence?.generated?.runId === draft.id));
    const nativeGroup=rebuilt.containers.find(c=>c.reconstructionReuse);assert(nativeGroup);assert.equal(nativeGroup.reconstructionReuse.componentKey,'recipe:tensor-stack');assert.equal(nativeGroup.evidence.generated.runId,draft.id);assert.equal(nativeGroup.reconstructionReuse.differences.length,1);assert.equal(nativeGroup.reconstructionReuse.cataloguePreview.sha256,preview.sha256);assert.equal(nativeGroup.reconstructionReuse.cataloguePreview.tile,1);
    assert.deepEqual(rebuilt.imageDrafts, original.imageDrafts);
    assert.equal(rebuilt.containers[0].reconstruction.revision, 0);
    const leader=rebuilt.nodes.find(n=>n.reconstruction?.objectId==='arrow');assert.equal(leader.path.end.anchorIndex,1);
    // Click a real, unobstructed segment, a few screen pixels off its thin ink.
    // The union box of a bound line and arrowhead is not a reliable click point.
    const leaderHit=await page.getByTestId('figure-canvas').evaluate(async(svg,{doc,node})=>{const {pathPoints}=await import('/src/core/paths.ts');const points=pathPoints(doc,node),a=points[0],b=points[1],matrix=svg.getScreenCTM(),start=new DOMPoint(a.x,a.y).matrixTransform(matrix),end=new DOMPoint(b.x,b.y).matrixTransform(matrix),dx=end.x-start.x,dy=end.y-start.y,norm=Math.hypot(dx,dy);return{x:start.x+dx*.25-dy/norm*4,y:start.y+dy*.25+dx/norm*4}},{doc:rebuilt,node:leader});
    await page.mouse.click(leaderHit.x,leaderHit.y);
    await expandAdvanced();
    await choose('终点绑定对象','自由端点');assert.equal((await saveProject()).nodes.find(n=>n.id===leader.id).path.end,undefined);await undo();assert.deepEqual(await saveProject(),rebuilt);
    await page.getByTestId('figure-canvas').getByRole('button',{name:'选择容器 透视张量栈',exact:true}).focus();await page.keyboard.press('Enter');await page.keyboard.press('ArrowRight');
    const moved=await saveProject();assert(moved.containers.find(c=>c.id===nativeGroup.id).x>nativeGroup.x);assert.deepEqual(moved.nodes.find(n=>n.id===leader.id).path.end,leader.path.end);await undo();assert.deepEqual(await saveProject(),rebuilt);

    await page.getByRole('button', { name: '组件', exact: true }).click();
    await page.getByRole('button',{name:'基础',exact:true}).click();
    await page.getByRole('button', { name: '添加文字与注释', exact: true }).click();
    await expandAdvanced();
    const label = page.getByRole('textbox', { name: '对象标签', exact: true });
    await label.fill('Human annotation');
    await label.press('Tab');
    const annotated = await saveProject(), note = annotated.nodes.find(n => n.label === 'Human annotation'), output = annotated.nodes.filter(n => n.parentId === nativeGroup.id);assert(output.length);
    await page.getByRole('button', { name: '图层', exact: true }).click();
    await page.getByRole('button', { name: '主容器', exact: true }).click();
    await expandAdvanced();
    await choose('重建修复分区', 'Encoder');
    await page.getByRole('button', { name: '交给助手修复此分区', exact: true }).click();
    await panel.getByRole('button', { name: '发送要求', exact: true }).click();
    await panel.getByRole('button', { name: '应用候选图', exact: true }).waitFor();
    assert.deepEqual(await saveProject(), annotated);
    await panel.getByRole('button', { name: '应用候选图', exact: true }).click();
    const repaired = await saveProject();
    assert(repaired.nodes.some(n => n.label === 'Encoder corrected'));
    assert.deepEqual(repaired.nodes.find(n => n.id === note.id), note);
    assert.deepEqual(repaired.nodes.filter(n => n.parentId === nativeGroup.id), output);
    assert.deepEqual(repaired.containers.find(c=>c.id===nativeGroup.id),nativeGroup);
    assert.equal(repaired.containers[0].reconstruction.revision, 1);
    await undo();
    assert.deepEqual(await saveProject(), annotated);
}
