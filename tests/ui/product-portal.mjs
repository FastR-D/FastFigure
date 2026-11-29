import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const base = `http://127.0.0.1:${server.httpServer.address().port}`
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || chromium.executablePath(), headless: true })
const project = { id: 'theme-test', name: '主题回归项目', payload: {}, revision: 0, archived: false, updatedAt: '2026-11-29T00:00:00Z' }
async function mock(context) {
  await context.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname
    const data = path === '/api/session' ? { id: 'test-user', name: '测试账户', role: 'user', enabled: true }
      : path === '/api/projects' ? route.request().method() === 'POST' ? project : [project]
      : path === '/api/projects/theme-test' ? project : []
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) })
  })
}
async function contrast(locator, minimum = 4.5) {
  const result = await locator.evaluate(element => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const rgb = color => { ctx.clearRect(0,0,1,1); ctx.fillStyle = color; ctx.fillRect(0,0,1,1); return Array.from(ctx.getImageData(0,0,1,1).data).slice(0,3) }
    const luminance = c => rgb(c).map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum,v,i) => sum + v * [.2126,.7152,.0722][i],0)
    let parent = element, background
    while (parent) { background = getComputedStyle(parent).backgroundColor; if (background !== 'rgba(0, 0, 0, 0)' && background !== 'transparent') break; parent = parent.parentElement }
    const color = getComputedStyle(element).color, a = luminance(color), b = luminance(background)
    return { text: element.textContent, color, background, ratio: (Math.max(a,b)+.05)/(Math.min(a,b)+.05) }
  })
  assert(result.ratio >= minimum, JSON.stringify(result))
}
try {
  for (const scheme of ['light','dark']) {
    const context = await browser.newContext({ colorScheme: scheme })
    await mock(context)
    const page = await context.newPage()
    await page.goto(base + '/panel')
    await page.locator('.product-project-link').waitFor()
    assert.equal(await page.locator('html').getAttribute('data-fastui-theme'), scheme)
    for (const locator of [page.locator('h1'), page.getByRole('button', { name: '新建项目', exact: true }), page.locator('.product-project-link strong'), page.locator('th').first(), page.locator('.product-date').first(), page.locator('.product-row-actions button').first()]) await contrast(locator)
    await page.getByRole('button', { name: '新建项目', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.waitFor()
    await contrast(dialog.locator('h2'))
    await contrast(dialog.getByRole('button', { name: '取消', exact: true }))
    await contrast(dialog.getByRole('button', { name: '创建项目', exact: true }))
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
    await page.getByRole('button', { name: scheme === 'dark' ? '切换浅色模式' : '切换深色模式' }).click()
    await page.reload()
    assert.equal(await page.locator('html').getAttribute('data-fastui-theme'), scheme === 'dark' ? 'light' : 'dark')
    await page.getByRole('button', { name: '新建项目', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: '创建项目', exact: true }).click()
    await page.getByTestId('figure-canvas').waitFor({ timeout: 30000 })
    assert(page.url().endsWith('/workspace?project=theme-test'))
    await context.close()
    console.log(`${scheme}: table, buttons, dialog contrast, persistence and new-project workbench passed`)
  }
  const context = await browser.newContext()
  await mock(context)
  let releaseChunk
  const blocked = new Promise(resolve => { releaseChunk = resolve })
  await context.route('**/components/workspace/WorkspaceShell.vue', async route => { await blocked; await route.abort() })
  const page = await context.newPage()
  await page.goto(base + '/workspace?project=theme-test', { waitUntil: 'domcontentloaded' })
  await page.getByRole('status').filter({ hasText: '正在加载项目与绘图工作台' }).waitFor()
  releaseChunk()
  await page.getByRole('alert').waitFor()
  await page.getByRole('button', { name: '重新加载' }).waitFor()
  await context.close()
  console.log('Failed workbench chunk retains a visible error and reload action')
} finally { await browser.close(); await server.close() }
