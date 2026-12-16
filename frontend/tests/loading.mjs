import { expect } from '@playwright/test'

// Hold each response until its loading state is visible. No timing assumptions
// about the real database, the module cache, or the collaboration connection.
export async function verifyLoading(browser, origin) {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  const releases = []
  async function hold(pattern) {
    let release
    const gate = new Promise(resolve => { release = resolve })
    releases.push(release)
    await page.route(pattern, async route => {
      await gate
      await route.continue()
    })
    return release
  }

  try {
    const directory = await hold('**/api/catalog/page')
    const card = await hold('**/api/catalog/page?canvas=*')
    const frame = await hold('**/workbench.html?studio')
    const graph = await hold(/\/api\/canvases\/[^/?]+$/)
    const indicator = page.locator('.loading > span')
    const stage = page.locator('.editorStage iframe')
    await page.goto(origin, { waitUntil: 'domcontentloaded' })
    await expect(indicator).toHaveText('正在載入工作區…')
    await expect(indicator).toHaveCSS('opacity', '1')
    directory()
    await page.locator('.cardOpen').filter({ hasText: '協作測試' }).click()
    await expect(indicator).toHaveText('正在開啟畫布…')
    await expect(indicator).toHaveCSS('opacity', '1')
    card()
    await expect(indicator).toHaveText('正在初始化編輯器…')
    await expect(stage).toHaveAttribute('aria-busy', 'true')
    frame()
    await expect(indicator).toHaveText('正在載入畫布資料…')
    await expect(stage).toHaveAttribute('inert', '')
    await expect(page.getByRole('button', { name: '返回工作區' })).toBeEnabled()
    graph()
    await expect(indicator).toHaveCount(0)
    await expect(stage).toHaveAttribute('aria-busy', 'false')
    await expect(stage).not.toHaveAttribute('inert', '')
    await expect(page.frameLocator('iframe').locator('#workspace-save-state')).toHaveText('已同步')
  } finally {
    for (const release of releases) release()
    await page.close()
  }
}
