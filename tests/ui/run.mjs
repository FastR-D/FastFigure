import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { checkResearchWorkflow } from './research-workflow.mjs';
import { openWorkspace } from './workspace.mjs';
import { observeCommands, browserCommands } from './fixture-harness.mjs';
import { checkEditor } from './editor.mjs';
import {checkGalleryStudy} from './gallery-study.mjs';
import { checkData } from './data.mjs';
import { checkAssistant } from './assistant.mjs';
import { checkReconstruction } from './reconstruction.mjs';
import { checkNotifications } from './notifications.mjs';
import { checkFastUi } from './fastui.mjs';
import { checkProjectSave } from './project-save.mjs';
// One supported desktop viewport. A private fixture service never uses the user's CLI/session.
const libraryDirectory=mkdtempSync(join(tmpdir(),'fastfigure-ui-library-'));
process.env.FASTFIGURE_LIBRARY_DIR=libraryDirectory;
const checks = [['fastui', checkFastUi], ['project-save', checkProjectSave], ['editor', checkEditor], ['data', checkData], ['assistant', checkAssistant], ['reconstruction', checkReconstruction], ['notifications', checkNotifications], ['gallery-study', checkGalleryStudy]];
const selected = process.argv.includes('--research-workflow') ? ['research-workflow', checkResearchWorkflow] : checks.find(([name]) => process.argv.includes(`--${name}`));
const scenarios = selected ? [selected] : checks.filter(([name]) => name !== 'gallery-study');
const results = join(process.cwd(), selected ? `test-results/ui-${selected[0]}` : 'test-results/ui');
// This directory belongs to this runner; avoid stale passing screenshots/results after a failed run.
rmSync(results, { recursive: true, force: true });
mkdirSync(results, { recursive: true });
const cache = join(homedir(), '.cache/ms-playwright'), candidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, chromium.executablePath()];
if (existsSync(cache))
    for (const name of readdirSync(cache).filter(n => /^chromium-\d+$/.test(n)).sort().reverse())
        candidates.push(join(cache, name, 'chrome-linux64/chrome'), join(cache, name, 'chrome-linux/chrome'));
const executablePath = candidates.find(p => p && existsSync(p));
assert(executablePath, 'Install Chromium or set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH');
// Fire-and-forget unload beacons can bypass Playwright routes. Never forward them to a local service.
const plugins = [{
    name: 'isolated-product-fixture',
    configureServer(vite) {
        vite.middlewares.use('/api/', (_req, res) => { res.statusCode = 204; res.end(); });
    },
}];
const server = await createServer({ plugins, server: { host: '127.0.0.1', port: 0, strictPort: true } }), started = Date.now(), reports = [];
let browser;
try {
    await server.listen();
    const base = `http://127.0.0.1:${server.httpServer.address().port}`;
    browser = await chromium.launch({ headless: true, executablePath });
    for (const [name, check] of scenarios) {
        const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } }), errors = [];
        page.on('pageerror', e => errors.push(e.message));
        page.on('dialog', d => void d.dismiss());
        const choose = async (label, option, scope = page) => { await scope.getByRole('combobox', { name: label, exact: true }).selectOption({ label: option }); };
        page.setDefaultTimeout(15_000);
        const shortcut = async key => { await page.getByTestId('figure-canvas').focus(); await page.keyboard.press(key); };
        const undo = () => shortcut('Control+z'), redo = () => shortcut('Control+Shift+z');
        const panel = page.getByRole('complementary', { name: 'Harness 绘图助手', exact: true }), turn = id => panel.locator(`[data-turn-id="${id}"]`);
        try {
            const workspace = await openWorkspace(page, base, name);
            const saveProject = async () => {
                await shortcut('Control+s');
                await page.locator('.save-indicator[data-sync=synced]').waitFor();
                return structuredClone(workspace.projects.get('one').payload.figure);
            };
            if (['assistant', 'data', 'reconstruction', 'editor'].includes(name)) await observeCommands(page);
            const { commandRequest, getCommand, run } = browserCommands(page);
            const send = async content => {
                await panel.getByRole('textbox', { name: '绘图要求', exact: true }).fill(content);
                return commandRequest('/api/harness/runs', () => panel.getByRole('button', { name: '发送要求', exact: true }).click());
            };
            if (!reports.length) assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
            await check({ page, base, results, workspace, choose, saveProject, undo, redo, panel, turn, send, run, commandRequest, getCommand });
            assert.deepEqual(errors, []);
            await page.screenshot({ path: join(results, `${name}.png`), animations: 'disabled' });
            reports.push({ name, status: 'passed' });
            writeFileSync(join(results, 'results.json'), JSON.stringify({ status: 'partial', viewport: { width: 1920, height: 1080 }, reports }, null, 2));
            console.log(`1920px ${name}: passed`);
        }
        catch (error) {
            await page.screenshot({ path: join(results, `${name}-failure.png`), animations: 'disabled' }).catch(() => { });
            writeFileSync(join(results, name + '-failure.txt'), await page.locator('body').ariaSnapshot());
            if (errors.length) console.error(errors);
            throw error;
        }
        finally {
            await page.close();
        }
    }
    writeFileSync(join(results, 'results.json'), JSON.stringify({ status: 'passed', viewport: { width: 1920, height: 1080 }, seconds: (Date.now() - started) / 1000, reports }, null, 2));
}
finally {
    await browser?.close();
    await server.close();
    rmSync(libraryDirectory,{recursive:true,force:true});
}
