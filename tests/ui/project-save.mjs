import { openProject } from './workspace.mjs';
import assert from 'node:assert/strict';

export async function checkProjectSave({ page, workspace }) {
    await openProject(page);
    const dialog = page.getByRole('dialog', { name: '工程管理', exact: true });
    const title = 'Retry after cloud storage failure';
    await dialog.getByRole('textbox', { name: '工程名称', exact: true }).fill(title);
    const project = workspace.projects.get('one'), initial = project.payload.figure.title;
    const fail = route => route.request().method() === 'PUT' ? route.fulfill({status:503,json:{error:'Save unavailable'}}) : route.fallback();
    await page.route('**/api/projects/one', fail);
    try {
        await dialog.getByRole('button', { name: '保存工程', exact: true }).click();
        assert(await dialog.isVisible(), 'A failed save must leave the project dialog open');
        await dialog.getByRole('alert').waitFor();
        assert.equal(await dialog.getByRole('textbox', { name: '工程名称', exact: true }).inputValue(), title);
        assert.equal(project.payload.figure.title, initial);
        const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: '备份 JSON', exact: true }).click()]);
        const chunks = [];
        for await (const chunk of await download.createReadStream()) chunks.push(chunk);
        assert.equal(JSON.parse(Buffer.concat(chunks).toString()).title, title);
    } finally {
        await page.unroute('**/api/projects/one', fail);
    }
    await dialog.getByRole('button', { name: '保存工程', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.reload();
    assert.equal(project.payload.figure.title, title);
    await page.getByTestId('figure-canvas').waitFor();
    assert.equal(await page.getByRole('button', { name:'编辑图件名称' }).textContent(), title);
}
