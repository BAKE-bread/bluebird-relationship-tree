import { createServer } from 'node:http'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, expect, test } from '@playwright/test'
import { fakeRealX2026, fakeX } from './x-fixture'

async function loadExtension(directory: string, open = true) {
  const root = resolve(directory, 'chrome-mv3')
  const profile = await mkdtemp(join(tmpdir(), 'x-tree-e2e-'))
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: true, timezoneId: 'Asia/Tokyo', viewport: { width: 1440, height: 940 },
    args: ['--disable-extensions-except=' + root, '--load-extension=' + root],
  })
  const [activeWorker] = context.serviceWorkers()
  const worker = activeWorker || await context.waitForEvent('serviceworker', { timeout: 12_000 })
  const page = context.pages()[0] || await context.newPage()
  const origin = 'chrome-extension://' + new URL(worker.url()).hostname
  if (open) await page.goto(origin + '/dashboard.html')
  return { context, page, origin }
}

async function startScanFromToolbar(page: import('@playwright/test').Page, preset?: 'lite' | 'standard' | 'deep') {
  await page.getByRole('button', { name: '同步 X' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('开始同步近期 X 记录')
  if (preset) await dialog.getByLabel('读取范围').selectOption(preset)
  await dialog.getByRole('button', { name: '确认并开始同步' }).click()
}

test('released MV3 extension keeps practice records across a reload and registers web bridge', async () => {
  const { context, page } = await loadExtension('.output')
  try {
    await expect(page.getByRole('heading', { name: '我的关系树' })).toBeVisible()
    const manifest = JSON.parse(await readFile(resolve('.output/chrome-mv3/manifest.json'), 'utf8')) as {
      host_permissions?: unknown
      optional_host_permissions?: string[]
      content_scripts?: { js?: string[]; matches?: string[] }[]
    }
    expect(manifest.host_permissions).toBeUndefined()
    expect(manifest.optional_host_permissions).toEqual(['https://x.com/*'])
    expect(manifest.content_scripts?.some((entry) => entry.js?.some((file) => file.includes('bridge')))).toBe(true)

    await page.getByRole('button', { name: '更多', exact: true }).click()
    await page.getByRole('menuitem', { name: '交互演练' }).click()
    await expect(page.getByTestId('lab-impressions')).not.toHaveText('0')
    await page.getByRole('button', { name: '搜索', exact: true }).click()
    await page.getByRole('button', { name: /Sora.*Sora_Lab.*访问主页/ }).click()
    await expect(page.getByTestId('lab-visits')).toHaveText('1')
    await page.reload()
    await page.getByLabel('切换数据').selectOption('practice')
    await page.getByRole('button', { name: '全部分支', exact: true }).click()
    await expect(page.getByRole('region', { name: '主动回访' }).getByRole('button', { name: /Sora.*1 天主动回访/ })).toBeVisible()
    await expect(page.getByRole('region', { name: '关注关系' }).getByRole('button', { name: /Sora.*互相关注/ })).toBeVisible()
    await page.getByLabel('切换数据').selectOption('local')
    await expect(page.getByRole('region', { name: '主动回访' })).toContainText('还没有浏览记录')
  } finally { await context.close() }
})

test('connects passively without jumping tabs, scans 8 sections after confirmation, and records X activity', async () => {
  const { context, page } = await loadExtension('.test-extension')
  try {
    const requests: string[] = []
    await context.route('https://x.com/**', (route) => {
      const pathname = new URL(route.request().url()).pathname
      requests.push(pathname)
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: fakeX(pathname) })
    })

    await page.getByRole('button', { name: '连接 X', exact: true }).click()
    await expect(page.getByText(/扩展已连接，浏览 X 时会自动记录/)).toBeVisible()
    expect(requests).toEqual([])
    expect(context.pages().filter((tab) => tab.url().startsWith('https://x.com/'))).toHaveLength(0)

    await startScanFromToolbar(page, 'lite')
    await expect(page.getByText('已同步 8/8 项')).toBeVisible({ timeout: 40_000 })
    await expect(page.locator('.owner-node').getByText('@Fixture_User', { exact: true })).toBeVisible()
    expect(requests.map((path) => path.toLowerCase())).toEqual(expect.arrayContaining([
      '/home', '/fixture_user/following', '/fixture_user/followers', '/fixture_user/with_replies',
      '/notifications/mentions', '/notifications', '/fixture_user/likes', '/i/bookmarks',
    ]))
    await expect.poll(() => context.pages().filter((tab) => tab.url().startsWith('https://x.com/')).length).toBe(0)

    await page.getByRole('button', { name: '同步范围' }).click()
    const audit = page.getByRole('region', { name: '同步范围' })
    await expect(audit).toContainText('主页时间线')
    await expect(audit).toContainText('全部通知')
    await expect(audit).toContainText('已读全 2/2')

    await page.getByRole('button', { name: '全部分支', exact: true }).click()
    await expect(page.getByRole('region', { name: '关注关系' }).getByRole('button', { name: /Visited Lab.*互相关注/ })).toBeVisible()
    await page.getByRole('region', { name: '最近回复' }).getByRole('button', { name: /Visited Lab.*1 天有回复/ }).click()
    const details = page.getByRole('complementary', { name: '关系详情' })
    await expect(details).toContainText('你回复 2 次 · 对方回复 1 次')
    await expect(details).toContainText('1 个双向对话串')
    await expect(details).toContainText('收到对方赞转 1 次')

    const timeline = await context.newPage()
    await timeline.goto('https://x.com/home')
    await timeline.bringToFront()
    await expect(page.getByRole('region', { name: '时间线常刷' }).getByRole('button', { name: /Visited Lab.*1 天刷到/ })).toBeVisible()
    await timeline.evaluate(() => {
      const post = document.getElementById('tweet-813')!
      window.scrollTo({ top: post.offsetTop - 55, behavior: 'instant' })
      window.setTimeout(() => window.scrollTo({ top: 0, behavior: 'instant' }), 150)
    })
    await expect(page.getByRole('region', { name: '时间线常刷' })).toContainText('3')
    await timeline.getByRole('button', { name: 'Like', exact: true }).click()
    await timeline.getByRole('button', { name: 'Repost', exact: true }).click()
    await timeline.getByRole('button', { name: 'Bookmark', exact: true }).click()
    await timeline.getByRole('button', { name: 'Failed like', exact: true }).click()
    await expect(details).toContainText('赞过 TA 1 次')
    await expect(details).toContainText('转帖过 TA 1 次')
    await expect(details).toContainText('书签 1 条')

    await timeline.locator('#tweet-812 .post-link').click()
    await expect(timeline).toHaveURL(/812$/)
    await timeline.getByRole('button', { name: 'Home', exact: true }).click()
    await timeline.locator('#tweet-812').getByRole('link', { name: /Visited Lab/ }).click()
    await expect(page.getByRole('region', { name: '主动回访' }).getByRole('button', { name: /Visited Lab.*1 天主动回访/ })).toBeVisible()
    await expect(details).toContainText('从时间线进主页 1 天')
    await timeline.getByRole('button', { name: 'Search', exact: true }).click()
    await expect(timeline).toHaveURL(/search$/)
    await timeline.goBack()
    await expect(timeline).toHaveURL(/visited_lab$/)
    await timeline.waitForTimeout(550)
    await expect(details).not.toContainText('搜索或直接进主页')
    await timeline.getByRole('button', { name: 'Search', exact: true }).click()
    await timeline.getByRole('button', { name: 'Visit profile' }).click()
    await expect(details).toContainText('搜索或直接进主页 1 天')
    await expect(page.getByRole('region', { name: '主动回访' }).getByRole('button', { name: /Visited Lab.*1 天主动回访/ })).toBeVisible()

    await timeline.getByRole('button', { name: 'Switch account' }).click()
    await timeline.waitForTimeout(1100)
    await page.bringToFront()
    await page.getByRole('button', { name: '互动明细' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('帖子 812')
    await dialog.getByRole('button', { name: '时间线刷到' }).click()
    await expect(dialog).not.toContainText('帖子 913')
    const flash = dialog.locator('.history-row').filter({ hasText: '帖子 813' })
    await expect(flash).toContainText('@Fast_Pass')
    await expect(flash).not.toContainText('停留')
    await dialog.getByRole('button', { name: '主页访问', exact: true }).click()
    await expect(dialog.locator('.history-row').filter({ hasText: '@Visited_Lab' })).toHaveCount(2)
    await expect(dialog).toContainText('从时间线进入')
    await expect(dialog).toContainText('搜索或直接进入')
    await dialog.getByRole('button', { name: '点赞', exact: true }).click()
    await expect(dialog).toContainText('帖子 826')
    await expect(dialog).toContainText('读取于')
    await expect(dialog).not.toContainText('帖子 817')
    await dialog.getByRole('button', { name: '回复', exact: true }).click()
    await expect(dialog).toContainText('帖子 822')
    await expect(dialog).toContainText('帖子 824')
    await dialog.getByRole('button', { name: '关闭' }).click()
    await page.getByRole('button', { name: '更多', exact: true }).click()
    await page.getByRole('menuitem', { name: '扩展记录设置' }).click()
    await dialog.getByRole('button', { name: '暂停记录' }).click()
    await expect(page.getByRole('button', { name: '连接 X', exact: true })).toBeVisible()
  } finally { await context.close() }
})

test('a signed-out connection recovers when an X page becomes signed in', async () => {
  const { context, page } = await loadExtension('.test-extension')
  try {
    let signedIn = false
    await context.route('https://x.com/**', (route) => route.fulfill({
      contentType: 'text/html; charset=utf-8', body: fakeX(new URL(route.request().url()).pathname, signedIn),
    }))
    await page.getByRole('button', { name: '连接 X', exact: true }).click()
    await startScanFromToolbar(page)
    await expect(page.getByText('尚未检测到已登录的 X 账号')).toBeVisible({ timeout: 20_000 })
    signedIn = true
    const opened = context.waitForEvent('page')
    await page.getByRole('button', { name: '打开 X 登录' }).click()
    await (await opened).bringToFront()
    await expect(page.getByText('已同步 8/8 项')).toBeVisible({ timeout: 40_000 })
  } finally { await context.close() }
})

test('the v2 schema keeps the prior extension observations in the same origin', async () => {
  const { context, page, origin } = await loadExtension('.output', false)
  try {
    await page.goto(origin + '/manifest.json')
    await page.evaluate(async () => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open('x-relationship-tree-v1', 10)
        open.onupgradeneeded = () => {
          const db = open.result
          db.createObjectStore('imported', { keyPath: 'key' })
          db.createObjectStore('lists', { keyPath: 'key' }).createIndex('[scope+owner]', ['scope', 'owner'])
          db.createObjectStore('observations', { keyPath: 'id' }).createIndex('[scope+owner]', ['scope', 'owner'])
        }
        open.onsuccess = () => resolve(open.result)
        open.onerror = () => reject(open.error)
      })
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(['observations'], 'readwrite')
        transaction.objectStore('observations').put({ id: 'old-visit', scope: 'local', owner: 'owner_v1',
          signal: { type: 'visit', entry: 'intentional', at: new Date().toISOString(),
            peer: { id: 'handle:existing', name: 'Existing V1', handle: 'existing' } } })
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => reject(transaction.error)
      })
      database.close()
      await Reflect.get(globalThis, 'chrome').storage.local.set({ xTreeCaptureSettings: { enabled: false, handle: 'owner_v1' } })
    })
    await page.goto(origin + '/dashboard.html')
    await page.getByRole('button', { name: '全部分支', exact: true }).click()
    await expect(page.getByRole('region', { name: '主动回访' }).getByRole('button', { name: /Existing V1.*1 天主动回访/ })).toBeVisible()
  } finally { await context.close() }
})

const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWukAAAAASUVORK5CYII=', 'base64')

test('captures background GraphQL avatars/follows, mentions, notifications, shared facepile, and profile follows', async () => {
  const { context, page } = await loadExtension('.test-extension')
  try {
    await context.route('https://x.com/**', (route) => {
      const url = new URL(route.request().url())
      const pathname = url.pathname.toLowerCase()
      if (pathname.startsWith('/avatar/')) {
        return route.fulfill({ contentType: 'image/png', body: tinyPng })
      }
      if (pathname.startsWith('/i/api/graphql/q999/following')) {
        return route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              users: [
                {
                  __typename: 'User',
                  rest_id: '888',
                  core: { screen_name: 'Bg_Graphql_Peer', name: '后台图谱头像' },
                  avatar: { image_url: 'https://x.com/avatar/bg_graphql_peer_normal.png' },
                  relationship_perspectives: { following: true, followed_by: true },
                },
              ],
            },
          }),
        })
      }
      if (pathname.startsWith('/i/api/1.1/friends/following/list.json')) {
        return route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            total_count: 8,
            users: [
              { id_str: '202', screen_name: 'Alice_Real', name: '爱丽丝', following: true, followed_by: true, profile_image_url_https: 'https://x.com/avatar/alice_real.png' },
            ],
          }),
        })
      }
      if (pathname.startsWith('/i/api/graphql/q123/userbyscreenname')) {
        return route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              user: {
                result: {
                  __typename: 'User',
                  rest_id: '777',
                  core: { screen_name: 'GraphQL_Peer', name: 'GQL Peer' },
                  relationship_perspectives: { following: true, followed_by: true },
                },
              },
            },
          }),
        })
      }
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: fakeRealX2026(pathname) })
    })

    await page.getByRole('button', { name: '连接 X', exact: true }).click()
    await startScanFromToolbar(page, 'standard')
    await expect(page.getByText('已同步 8/8 项')).toBeVisible({ timeout: 40_000 })
    await expect(page.locator('.owner-node').getByText('@LichtSein_ATR', { exact: true })).toBeVisible()

    // Audited scope warns that following is 1/120 partial sample
    await page.getByRole('button', { name: '同步范围' }).click()
    const audit = page.getByRole('region', { name: '同步范围' })
    await expect(audit).toContainText('已读 1/120（仅前 1 条）')

    // Primary snapshot defaults to Family Tree and also highlights single-day repeat count in Semantic mode
    await expect(page.getByLabel('家族树').getByRole('button', { name: /爱丽丝/ })).toBeVisible()
    await page.getByRole('button', { name: '分类树', exact: true }).click()
    await expect(page.getByRole('region', { name: '时间线常客' }).getByRole('button', { name: /爱丽丝.*今日刷到 2 次/ })).toBeVisible()

    // Visit specific profile pages after initial scan -> record mutual/unfollowed status & facepile shared followers
    const browserTab = await context.newPage()
    await browserTab.goto('https://x.com/New_Mutual')
    await browserTab.bringToFront()
    await browserTab.waitForTimeout(350)
    await browserTab.goto('https://x.com/New_Unfollowed')
    await browserTab.waitForTimeout(350)

    // Passive MAIN-world GraphQL tap capture on /home
    await browserTab.goto('https://x.com/home')
    await browserTab.evaluate(() => fetch('/i/api/graphql/q123/UserByScreenName').then((r) => r.json()))

    await page.bringToFront()
    await page.getByRole('button', { name: '全部分支', exact: true }).click()

    const connections = page.getByRole('region', { name: '关注关系' })
    await expect(connections.getByRole('button', { name: /爱丽丝.*互相关注/ })).toBeVisible()
    await expect(connections.getByRole('button', { name: /简介提及/ })).toHaveCount(0)
    await expect(connections.getByRole('button', { name: /新互关主页.*互相关注/ })).toBeVisible()
    // Verify all 4 mutual peers in connections (tall right column shows up to 7 items directly)
    const showMore = connections.getByRole('button', { name: /展开其余/ })
    if (await showMore.isVisible()) await showMore.click()
    await expect(connections.getByRole('button', { name: /后台图谱头像.*互相关注/ })).toBeVisible()
    await expect(connections.locator('img[src*="avatar/bg_graphql_peer_bigger.png"]')).toBeVisible()
    await expect(connections.getByRole('button', { name: /GQL Peer.*互相关注/ })).toBeVisible()

    // Check Facepile shared followers recorded on New_Mutual via FriendsFollowingList without creating @unknown
    await connections.getByRole('button', { name: /新互关主页/ }).click()
    await expect(page.getByRole('complementary', { name: '关系详情' })).toContainText('你关注的账号中有 8 人也关注了 TA')
    await expect(connections.getByRole('button', { name: /@unknown/ })).toHaveCount(0)

    const visits = page.getByRole('region', { name: '主动回访' })
    await expect(visits.getByRole('button', { name: /新互关主页.*1 天主动回访/ })).toBeVisible()
    await visits.getByRole('button', { name: /未关注主页.*1 天主动回访/ }).click()
    await expect(page.getByRole('complementary', { name: '关系详情' })).toContainText('暂未互关')

    // Connected thread replies on /with_replies + /reposts tab reposts + owner @mention + incoming notification like
    const replies = page.getByRole('region', { name: '最近回复' })
    await replies.getByRole('button', { name: /爱丽丝.*1 天有回复/ }).click()
    const details = page.getByRole('complementary', { name: '关系详情' })
    await expect(details).toContainText('你回复 1 次 · 对方回复 2 次')
    await expect(details).toContainText('1 个双向对话串')
    await expect(details.getByRole('link', { name: '在 X 打开主页' })).toHaveAttribute('href', 'https://x.com/Alice_Real')

    await page.getByRole('button', { name: '互动明细' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: '@提及', exact: true }).click()
    await expect(dialog).toContainText('@Mention_Peer')
    await expect(dialog).toContainText('@Reposter_Peer')
    await dialog.getByRole('button', { name: '转帖', exact: true }).click()
    await expect(dialog).toContainText('@Fan_Supporter')
    await dialog.getByRole('button', { name: '点赞', exact: true }).click()
    await expect(dialog).toContainText('@Liked_Author')
    await expect(dialog).toContainText('@Fan_Supporter')
    await dialog.getByRole('button', { name: '书签', exact: true }).click()
    await expect(dialog).toContainText('@Book_Author')
    await dialog.getByRole('button', { name: '关闭' }).click()

    // Live /home timeline: filters ads, isolates quote tweets, attributes reposts to reposter, and renders real avatars
    const timelineBranch = page.getByRole('region', { name: '时间线常刷' })
    await expect(timelineBranch.getByRole('button', { name: /转发朋友.*1 天刷到/ })).toBeVisible()
    await expect(timelineBranch.getByRole('button', { name: /爱丽丝.*今日刷到 2 次/ })).toBeVisible()
    await expect(timelineBranch.getByRole('button', { name: /被引用者/ })).toHaveCount(0)
    await expect(timelineBranch.getByRole('button', { name: /广告账号/ })).toHaveCount(0)
    await expect(timelineBranch.getByRole('button', { name: /原作者/ })).toHaveCount(0)
    await expect(page.locator('.owner-node img[src*="avatar/lichtsein_atr.png"]')).toBeVisible()
    await expect(timelineBranch.locator('img[src*="avatar/alice_real.png"]')).toBeVisible()
  } finally { await context.close() }
})

test('hosted web app connects through install-once companion bridge on 127.0.0.1', async () => {
  const html = await readFile(resolve('dist/index.html'), 'utf8')
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(html)
  })
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  const address = server.address() as { port: number }
  const webUrl = `http://127.0.0.1:${address.port}/`

  const { context, page } = await loadExtension('.test-extension', false)
  try {
    await context.route('https://x.com/**', (route) => {
      const pathname = new URL(route.request().url()).pathname
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: fakeX(pathname) })
    })

    await page.goto(webUrl)
    await expect(page.locator('html')).toHaveAttribute('data-x-tree-bridge', '0.7.2', { timeout: 10_000 })
    await expect(page.getByText('已连接本机 X 伴侣扩展')).toBeVisible()
    await page.getByRole('button', { name: '切到我的数据' }).click()
    await page.getByRole('button', { name: '连接 X', exact: true }).click()
    await expect(page.getByText(/扩展已连接，浏览 X 时会自动记录/)).toBeVisible()
    await startScanFromToolbar(page, 'lite')
    await expect(page.getByText('已同步 8/8 项')).toBeVisible({ timeout: 40_000 })
    await expect(page.locator('.owner-node').getByText('@Fixture_User', { exact: true })).toBeVisible()
    await expect(page.getByLabel('家族树').getByRole('button', { name: /Visited Lab/ })).toBeVisible()
  } finally {
    await context.close()
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
  }
})

test('reloading extension while an X tab is open clears old context without onMessage errors', async () => {
  const { context, page, origin } = await loadExtension('.test-extension')
  try {
    await context.route('https://x.com/**', (route) => {
      const pathname = new URL(route.request().url()).pathname
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: fakeX(pathname) })
    })

    await page.getByRole('button', { name: '连接 X', exact: true }).click()
    await expect(page.getByText(/扩展已连接，浏览 X 时会自动记录/)).toBeVisible()

    const xPage = await context.newPage()
    const xErrors: string[] = []
    xPage.on('pageerror', (err) => xErrors.push(err.message))
    await xPage.goto('https://x.com/home')

    const extId = new URL(origin).hostname
    const extPage = await context.newPage()
    await extPage.goto('chrome://extensions/')
    const devToggle = extPage.locator('#devMode')
    if (await devToggle.isVisible() && await devToggle.getAttribute('aria-pressed') !== 'true') {
      await devToggle.click()
    }
    const card = extPage.locator(`extensions-item#${extId}`)
    await expect(card).toBeVisible()
    await card.locator('#dev-reload-button').click()
    await expect(card.locator('#errors-button')).toHaveCount(0, { timeout: 5_000 })

    // Reopened dashboard wakes the reloaded extension; then interact in the already-open X tab.
    const reopened = await context.newPage()
    await expect.poll(async () => {
      try {
        await reopened.goto(origin + '/dashboard.html')
        return await reopened.getByRole('heading', { name: '我的关系树' }).isVisible()
      } catch {
        return false
      }
    }, { timeout: 10_000 }).toBe(true)

    await xPage.bringToFront()
    await xPage.getByRole('button', { name: 'Search', exact: true }).click()
    await xPage.getByRole('button', { name: 'Visit profile' }).click()
    await expect.poll(async () => {
      await reopened.reload()
      await reopened.getByRole('button', { name: '全部分支', exact: true }).click()
      return await reopened.getByRole('region', { name: '主动回访' }).innerText()
    }, { timeout: 12_000 }).toContain('Visited Lab')

    await extPage.reload()
    await expect(extPage.locator(`extensions-item#${extId} #errors-button`)).toHaveCount(0)
    expect(xErrors).toEqual([])
  } finally { await context.close() }
})
