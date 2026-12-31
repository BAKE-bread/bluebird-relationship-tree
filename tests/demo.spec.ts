import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Uint8ArrayWriter, TextReader, ZipWriter } from '@zip.js/zip.js'

const demo = pathToFileURL(resolve('dist/index.html')).href

test('standalone snapshot modes, dual themes, storage panel, and deep logs work offline', async ({ page, context }) => {
  await context.setOffline(true)
  const failures: Error[] = []
  page.on('pageerror', (error) => failures.push(error))
  await page.goto(demo)
  await expect(page.getByRole('heading', { name: '示例关系树' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'blush')

  // Primary view defaults to Family Tree, with atomic nowrap fact chips & Semantic Tree toggle
  const familyCanvas = page.getByLabel('家族树')
  await expect(familyCanvas.getByText('头号搭档')).toBeVisible()
  await expect(familyCanvas.getByRole('button', { name: /头号搭档.*Haru/ })).toBeVisible()

  // Verify fact chips never break mid-phrase
  const detailPanel = page.getByRole('complementary', { name: '关系详情' })
  await expect(detailPanel.locator('.fact-chip').first()).toBeVisible()
  const chipHeights = await detailPanel.locator('.fact-chip').evaluateAll((els) =>
    els.map((el) => Math.round(el.getBoundingClientRect().height)),
  )
  expect(chipHeights.length).toBeGreaterThan(0)
  for (const h of chipHeights) expect(h).toBeLessThanOrEqual(32)

  await page.getByRole('button', { name: '分类树', exact: true }).click()
  const core = page.getByRole('region', { name: '核心双向圈' })
  await expect(core).toBeVisible()
  await expect(core.getByRole('button', { name: /Haru/ })).toBeVisible()
  await expect(page.getByRole('region', { name: '主动偏爱' }).getByRole('button', { name: /柚子 Yuzu/ })).toBeVisible()

  // Theme switch inside More menu (Blush <-> Swiss) & Escape keyboard dismissal
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await expect(page.getByRole('menu')).toBeVisible()
  await page.getByRole('button', { name: '墨白拾光', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'swiss')
  await page.getByRole('button', { name: '晴樱雾蓝', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'blush')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)

  // Transparent storage modal from footer
  await page.getByRole('button', { name: '查看位置与备份' }).click()
  await expect(page.getByRole('dialog')).toContainText('x-relationship-tree-v1')
  await expect(page.getByRole('dialog').getByRole('button', { name: '保存到本地硬盘 (JSON)' })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()

  // Switch to Secondary Deep Logs view for full 5-branch TreeGraph
  await page.getByRole('button', { name: '全部分支', exact: true }).click()
  const visits = page.getByRole('region', { name: '主动回访' })
  const timeline = page.getByRole('region', { name: '时间线常刷' })
  await expect(visits.getByRole('button', { name: /柚子 Yuzu.*9 天主动回访/ })).toBeVisible()
  await page.getByRole('button', { name: '7 天', exact: true }).click()
  await expect(visits.getByRole('button', { name: /柚子 Yuzu.*4 天主动回访/ })).toBeVisible()
  await page.getByRole('button', { name: '30 天', exact: true }).click()
  await page.getByLabel('时间线来源').selectOption('following')
  await expect(timeline.getByRole('button', { name: /Studio Ao/ })).toHaveCount(0)
  await timeline.getByRole('button', { name: /Lulu/ }).click()
  const details = page.getByRole('complementary', { name: '关系详情' })
  await expect(details).toContainText('Lulu')
  await expect(details).toContainText('点开 4/9')

  await page.getByRole('button', { name: /12 个账号/ }).click()
  await page.getByRole('textbox', { name: '搜索名字或 @用户名' }).fill('orbit_2019')
  await page.getByRole('dialog').getByRole('button', { name: /Orbit/ }).click()
  await expect(details).toContainText('互相关注')
  await expect(page.getByRole('region', { name: '最近回复' }).getByRole('button', { name: /Orbit/ })).toHaveCount(0)
  await expect(page.getByRole('region', { name: '主动回访' }).getByRole('button', { name: /Orbit/ })).toHaveCount(0)
  await expect(page.getByText('@Aoi_Notes')).toBeVisible()
  expect(failures).toEqual([])
})

test('archive fixture, local list editing, JSON re-import, and snapshot/full PNG downloads work offline', async ({ page }, info) => {
  await page.goto(demo)
  await page.getByRole('button', { name: '导入数据', exact: true }).click()
  const archive = await Promise.all([
    ['account.js', [{ account: { accountId: '100', username: 'archive_lab', accountDisplayName: '离线归档' } }]],
    ['tweets.js', [{ tweet: { id_str: '200', created_at: new Date().toISOString(), in_reply_to_user_id_str: '300', in_reply_to_screen_name: 'reply_peer' } }]],
    ['following.js', [{ following: { accountId: '300' } }]],
  ].map(async ([name, rows]) => ({ name: String(name), mimeType: 'text/javascript',
    buffer: Buffer.from(`window.YTD.${String(name).split('.')[0]}.part0 = ${JSON.stringify(rows)};`) })))
  await page.getByLabel('选择文件', { exact: true }).setInputFiles(archive)
  await page.getByRole('dialog').getByRole('button', { name: '开始导入', exact: true }).click()
  await expect(page.getByText('离线归档', { exact: true })).toBeVisible()

  // Snapshot view export (Family mode is default)
  await page.getByRole('button', { name: '存图 / 导出', exact: true }).click()
  const downloadedFamilyPng = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出关系图 PNG' }).click()
  const familyImg = info.outputPath('family.png')
  await (await downloadedFamilyPng).saveAs(familyImg)
  expect((await readFile(familyImg)).subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')

  // Deep logs view checks & list persistence
  await page.getByRole('button', { name: '全部分支', exact: true }).click()
  const replies = page.getByRole('region', { name: '最近回复' })
  await replies.getByRole('button', { name: /reply_peer.*1 天有回复/ }).click()
  await expect(page.getByRole('complementary', { name: '关系详情' })).toContainText('回关状态未确认')

  // Create a new local list (create mode), then append a second account (append mode)
  await page.getByRole('button', { name: '本地列表', exact: true }).click()
  const listModal = page.getByRole('dialog')
  await expect(listModal).toContainText('正在创建新列表')
  await listModal.getByRole('textbox', { name: '列表名称' }).fill('测试关注列表')
  await listModal.getByRole('textbox', { name: 'X 用户名' }).fill('@external_lab')
  await listModal.getByRole('button', { name: '创建列表', exact: true }).click()
  await expect(page.getByRole('region', { name: '我的列表' }).getByRole('button', { name: /external_lab/ })).toBeVisible()

  await page.getByRole('button', { name: '本地列表', exact: true }).click()
  await expect(listModal).toContainText('正在编辑并追加到「测试关注列表」')
  await listModal.getByRole('textbox', { name: 'X 用户名' }).fill('@second_peer')
  await listModal.getByRole('textbox', { name: 'X 用户名' }).press('Enter')
  await expect(listModal).toBeVisible()
  await expect(listModal).toContainText('@second_peer')
  await listModal.getByRole('button', { name: '保存到「测试关注列表」', exact: true }).click()
  await expect(page.getByRole('region', { name: '我的列表' }).getByRole('button', { name: /second_peer/ })).toBeVisible()

  await page.getByRole('button', { name: '存图 / 导出', exact: true }).click()
  const downloadedJson = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载 JSON 备份' }).click()
  const json = await downloadedJson
  const snapshotFile = info.outputPath('roundtrip.json')
  await json.saveAs(snapshotFile)
  const snapshot = JSON.parse(await readFile(snapshotFile, 'utf8')) as { lists: { name: string }[] }
  expect(snapshot.lists[0]?.name).toBe('测试关注列表')
  await page.reload()
  await page.getByRole('button', { name: '导入数据', exact: true }).click()
  await page.getByLabel('选择文件', { exact: true }).setInputFiles(snapshotFile)
  await page.getByRole('dialog').getByRole('button', { name: '开始导入', exact: true }).click()
  await page.getByRole('button', { name: '全部分支', exact: true }).click()
  await expect(page.getByRole('region', { name: '我的列表' }).getByRole('button', { name: /external_lab/ })).toBeVisible()

  await page.getByRole('button', { name: '存图 / 导出', exact: true }).click()
  const downloadedPng = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出关系图 PNG' }).click()
  const image = await downloadedPng
  const png = info.outputPath('tree.png')
  await image.saveAs(png)
  expect((await readFile(png)).subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')

  // Verify deleting an imported/local list works cleanly
  await page.getByRole('button', { name: '本地列表', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: '删除此列表' }).click()
  await expect(page.getByRole('region', { name: '我的列表' }).getByRole('button', { name: /external_lab/ })).toHaveCount(0)
})

test('offline practice includes snapshot highlights, deep branches, case-aware handles, and interactions', async ({ page }) => {
  await page.goto(demo)
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await page.getByRole('menuitem', { name: '交互演练' }).click()
  await expect(page.getByTestId('lab-impressions')).not.toHaveText('0')
  await expect(page.getByText('最近记录')).toBeVisible()
  await expect(page.getByTestId('lab-actions')).toHaveText('7')
  const firstPost = page.locator('article').first()
  for (const name of ['点赞', '转发', '收藏']) await firstPost.getByRole('button', { name, exact: true }).click()
  await expect(page.getByTestId('lab-actions')).toHaveText('10')
  await firstPost.getByRole('button', { name: '打开帖子' }).click()
  await expect(page.getByTestId('lab-opens')).toHaveText('1')
  const search = () => page.getByRole('button', { name: '搜索', exact: true }).click()
  const sora = () => page.getByRole('button', { name: /Sora.*Sora_Lab.*访问主页/ }).click()
  await search()
  await sora()
  await expect(page.getByTestId('lab-visits')).toHaveText('1')
  await search()
  await sora()
  await expect(page.getByTestId('lab-visits')).toHaveText('1')
  await page.getByRole('button', { name: '推进一天' }).click()
  await search()
  await sora()
  await expect(page.getByTestId('lab-visits')).toHaveText('2')

  await page.getByRole('button', { name: '查看演练关系树' }).click()
  await page.getByRole('button', { name: '分类树', exact: true }).click()
  await expect(page.getByRole('region', { name: '核心双向圈' }).getByRole('button', { name: /Sora/ })).toBeVisible()
  await expect(page.getByRole('region', { name: '时间线常客' })).toContainText(/今日刷到 \d+ 次/)

  await page.getByRole('button', { name: '全部分支', exact: true }).click()
  await expect(page.getByRole('region', { name: '主动回访' }).getByRole('button', { name: /Sora.*2 天主动回访/ })).toBeVisible()
  await expect(page.getByRole('region', { name: '最近回复' }).getByRole('button', { name: /Sora.*1 天有回复/ })).toBeVisible()
  await expect(page.getByRole('region', { name: '关注关系' }).getByRole('button', { name: /Sora.*互相关注/ })).toBeVisible()
  await page.getByRole('button', { name: '互动明细' }).click()
  await expect(page.getByRole('dialog')).toContainText('帖子 701')
  await page.getByRole('dialog').getByRole('button', { name: '点赞', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('读取于')
  await expect(page.getByRole('dialog')).toContainText('@Min_Prints')
  await page.getByRole('dialog').getByRole('button', { name: '书签', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('帖子 651')
  await expect(page.getByRole('dialog')).toContainText('帖子 701')
  await page.getByRole('dialog').getByRole('button', { name: '转帖', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('帖子 701')
})

test('ZIP archive import parses mentions, likes, and mute exclusions with the machine offline', async ({ page, context }) => {
  await context.setOffline(true)
  const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false })
  await zip.add('data/account.js', new TextReader('window.YTD.account.part0 = [{"account":{"username":"Case_Aware","accountId":"301"}}]'))
  await zip.add('data/like.js', new TextReader('window.YTD.like.part0 = [{"like":{"tweetId":"802","expandedUrl":"https://x.com/Peer_Name/status/802"}}]'))
  await zip.add('data/tweets.js', new TextReader(`window.YTD.tweets.part0 = [{"tweet":{"id_str":"803","created_at":"${new Date().toISOString()}","full_text":"Thanks @Mention_Friend","entities":{"user_mentions":[{"id_str":"305","screen_name":"Mention_Friend","name":"✧𝓝𝓪𝓽𝓼𝓾𝓶𝓮・ふぃおろべ"}]}}}]`))
  await zip.add('data/direct-messages.js', new TextReader('not a usable data item'))
  const contents = await zip.close()
  await page.goto(demo)
  await page.getByRole('button', { name: '导入数据', exact: true }).click()
  await page.getByLabel('选择文件', { exact: true }).setInputFiles({ mimeType: 'application/zip', name: 'x-archive.zip', buffer: Buffer.from(contents) })
  await page.getByRole('dialog').getByRole('button', { name: '开始导入', exact: true }).click()
  await expect(page.getByText('@Case_Aware', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '分类树', exact: true }).click()
  await expect(page.getByRole('region', { name: '主动偏爱' }).getByRole('button', { name: /𝓝𝓪𝓽𝓼𝓾𝓶𝓮/ })).toBeVisible()

  // Verify NFKC fancy-font and Japanese small-kana normalized directory search
  await page.getByRole('button', { name: /个账号/ }).click()
  const dirDialog = page.getByRole('dialog')
  await dirDialog.getByRole('textbox', { name: '搜索名字或 @用户名' }).fill('Natsume')
  await expect(dirDialog.getByRole('button', { name: /@Mention_Friend/ })).toBeVisible()
  await dirDialog.getByRole('textbox', { name: '搜索名字或 @用户名' }).fill('ふいおろべ')
  await expect(dirDialog.getByRole('button', { name: /@Mention_Friend/ })).toBeVisible()
  await dirDialog.getByRole('button', { name: '关闭' }).click()

  await page.getByRole('button', { name: '全部分支', exact: true }).click()
  await page.getByRole('button', { name: '互动明细' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '点赞', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('@Peer_Name')
})

test('both themes, snapshot modes, and deep logs stay readable across realistic phone and tablet viewports', async ({ page }) => {
  await page.goto(demo)
  await expect(page.getByRole('heading', { name: '示例关系树' })).toBeVisible()

  // Verify unified card font size between 分类树 and 全部分支 on desktop
  await page.setViewportSize({ width: 1366, height: 860 })
  await page.getByRole('button', { name: '分类树', exact: true }).click()
  const snapFontSize = await page.locator('.tree-canvas .person-copy strong').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  await page.getByRole('button', { name: '全部分支', exact: true }).click()
  const logsFontSize = await page.locator('.tree-canvas .person-copy strong').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  expect(logsFontSize).toBe(snapFontSize)

  const viewports = [
    { name: 'compact-android', width: 360, height: 800 },
    { name: 'large-phone', width: 412, height: 915 },
    { name: 'tablet-portrait', width: 768, height: 1024 },
    { name: 'tablet-landscape', width: 1024, height: 768 },
  ]
  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    for (const themeLabel of ['晴樱雾蓝', '墨白拾光'] as const) {
      await page.getByRole('button', { name: '更多', exact: true }).click()
      await page.getByRole('button', { name: themeLabel, exact: true }).click()
      await page.getByRole('button', { name: '更多', exact: true }).click()
      for (const action of ['关系树', '分类树', '家族树', '全部分支'] as const) {
        await page.getByRole('button', { name: action, exact: true }).click()
        const [scrollW, innerW, clipped] = await page.evaluate(() => {
          const boxes = [...document.querySelectorAll('.tree-canvas .person-card, .tree-canvas .owner-node')]
          const bad = boxes.filter((el) => {
            const rect = el.getBoundingClientRect()
            return rect.width > 0 && (rect.left < -1 || rect.right > innerWidth + 1)
          })
          return [document.documentElement.scrollWidth, innerWidth, bad.length]
        })
        expect(scrollW, `${vp.name}/${themeLabel}/${action}`).toBeLessThanOrEqual(innerW)
        expect(clipped, `${vp.name}/${themeLabel}/${action}`).toBe(0)
      }
    }
  }
  await page.getByRole('button', { name: '导入数据' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.mouse.click(8, 8)
  await expect(page.getByRole('dialog')).not.toBeVisible()
})
