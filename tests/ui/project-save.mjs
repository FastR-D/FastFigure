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

    // A late response to the previous dialog must not dismiss a newly typed title.
    await openProject(page);
    const input = dialog.getByRole('textbox', { name: '工程名称', exact: true });
    const save = dialog.getByRole('button', { name: '保存工程', exact: true });
    const pause = Promise.withResolvers();
    const delayed = async route => {
        if (route.request().method() === 'PUT') {
            await pause.promise;
        }
        await route.fallback();
    };
    await page.route('**/api/projects/one', delayed);
    try {
        await input.fill('First title');
        await Promise.all([
            page.waitForRequest(r => r.method() === 'PUT' && r.url().endsWith('/api/projects/one')),
            save.click(),
        ]);
        const locked = await input.isDisabled() && await save.isDisabled();
        await dialog.getByRole('button', { name: '取消', exact: true }).click();
        await openProject(page);
        await input.fill('Another draft');
        pause.resolve();
        await page.locator('.save-indicator[data-sync=synced]').waitFor();
        assert.equal(await dialog.isVisible(), true, 'Older save closed the replacement dialog');
        assert.equal(await input.inputValue(), 'Another draft');
        assert(locked, 'Do not let typing race an in-flight save');
    } finally {
        pause.resolve();
        await page.unroute('**/api/projects/one', delayed);
    }
    await save.click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(project.payload.figure.title, 'Another draft');
}
