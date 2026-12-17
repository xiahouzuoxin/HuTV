import { test, expect, type Page } from '@playwright/test';
import { defaults } from '../shared/defaults';
async function openAdvanced(page: Page) {
  await expect(page.getByRole('button', { name: '我的订阅' })).toHaveCount(0);
  await page.getByRole('button', { name: '偏好设置' }).click();
  const advanced = page.getByRole('button', { name: /高级设置/ });
  await expect(advanced).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: '编辑 暴风资源' })).toHaveCount(0);
  await advanced.click();
}
const fixture = {
  class: [{ type_id: 1, type_name: '电影' }],
  pagecount: 2,
  list: [
    {
      vod_id: '1',
      vod_name: '测试电影',
      vod_pic: '',
      vod_year: 2026,
      type_name: '剧情',
      vod_content: '这是一段影片介绍',
      vod_score: 8.2,
      vod_douban_score: 7.8,
      vod_play_from: '线路A',
      vod_play_url:
        '第1集$https://storage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4#第2集$https://storage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4',
    },
  ],
};
test.beforeEach(async ({ page }) => {
  // Keep fixtures independent of upstream network/CORS; auto then exercises the proxy.
  await page.route(
    (url) => defaults.some((source) => new URL(source.url).origin === url.origin),
    (route) => route.abort('failed')
  );
  await page.route('**/api/discovery**', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        subjects: [
          {
            id: '1',
            title: '推荐影片',
            rate: '8.6',
            cover: 'https://img9.doubanio.com/view/photo/s_ratio_poster/public/p1234567890.jpg',
          },
          { id: '2', title: '另一部推荐', rate: '7.4', cover: '' },
        ],
      }),
    })
  );
  await page.route('**/api/douban-cover**', (route) =>
    route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
        'base64'
      ),
    })
  );
  await page.route('**/api/fetch', async (route) => {
    const url = route.request().postDataJSON()?.url ?? '';
    if (url.includes('api.php'))
      return route.fulfill({ contentType: 'text/plain', body: JSON.stringify(fixture) });
    if (url.includes('m3u'))
      return route.fulfill({
        contentType: 'text/plain',
        body: '#EXTM3U\n#EXTINF:-1 group-title="演示",演示频道\nhttps://storage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
      });
    return route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: '{"error":"未允许的域名"}',
    });
  });
});
test('desktop browsing, subscriptions, search and metadata', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '热门电影' })).toBeVisible();
  await expect(page.getByRole('button', { name: '查看 推荐影片' }).first()).toBeVisible();
  await openAdvanced(page);
  await page.getByRole('button', { name: '编辑 暴风资源' }).click();
  await page.getByLabel('订阅名称', { exact: true }).fill('暴风测试');
  await page.getByRole('button', { name: '保存修改' }).click();
  await expect(page.getByRole('heading', { name: '暴风测试' })).toBeVisible();
  await page.getByRole('button', { name: '发现片库' }).click();
  await page.getByLabel('搜索影片').fill('测试');
  await page.getByLabel('搜索影片').press('Enter');
  await expect(page.getByRole('button', { name: '查看 测试电影' }).first()).toBeVisible();
  await page.getByRole('button', { name: '查看 测试电影' }).first().click();
  await expect(page.getByRole('heading', { name: '测试电影', exact: true })).toBeVisible();
  await expect(page.getByText('豆瓣评分（源提供） 7.8')).toBeVisible();
  await expect(page.getByText('这是一段影片介绍')).toBeVisible();
  await expect(page.getByText(/暴风测试/)).not.toBeVisible();
  await expect(page.getByText('切换订阅')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '第1集', exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/screenshots/hutv-web-detail.png', fullPage: true });
});
test('playback persists history and lock blocks controls', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('搜索影片').fill('测试');
  await page.getByLabel('搜索影片').press('Enter');
  await page.getByRole('button', { name: '查看 测试电影' }).first().click();
  await page.getByRole('button', { name: '开始观看' }).click();
  await page.locator('video').evaluate((v) => {
    v.dispatchEvent(new Event('loadedmetadata'));
    v.dispatchEvent(new Event('playing'));
  });
  await page.getByRole('button', { name: '锁定播放器', exact: true }).click();
  await expect(page.getByRole('button', { name: '解锁播放器', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '暂停播放', exact: true })).toHaveCount(0);
  await page.locator('.touch-shield').dblclick();
  await expect(page.getByRole('button', { name: '解锁播放器', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '解锁播放器', exact: true }).click();
  await expect(page.getByRole('button', { name: '重新加载', exact: true })).toBeVisible();
  await page.locator('video').evaluate((v) => {
    v.dispatchEvent(new Event('timeupdate'));
    v.dispatchEvent(new Event('pause'));
  });
  await page.getByRole('button', { name: '返回搜索结果' }).click();
  await page.getByRole('button', { name: '观看历史', exact: true }).click();
  await expect(page.getByRole('button', { name: '查看 测试电影' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '观看历史', exact: true }).click();
  await expect(page.getByRole('button', { name: '查看 测试电影' })).toBeVisible();
});
test('mobile layout and JSON subscription import', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: '打开导航' }).click();
  await openAdvanced(page);
  await page.getByRole('button', { name: '添加订阅' }).last().click();
  await page.getByRole('button', { name: 'JSON 批量导入' }).click();
  await page
    .getByLabel('JSON 内容或在线列表链接')
    .fill('[{"name":"自定义测试源","api":"https://example.com/api","kind":"cms"}]');
  await page.getByRole('button', { name: '预览订阅' }).click();
  await expect(page.getByText('识别到 1 个订阅', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: '确认导入' }).click();
  await expect(page.getByRole('heading', { name: '自定义测试源' })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
  ).toBeTruthy();
  await page.screenshot({ path: 'test-results/screenshots/hutv-web-mobile.png', fullPage: true });
});
test('discovery homepage has no errors and fits desktop', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('button', { name: '查看 另一部推荐' }).first()).toBeVisible();
  await page.screenshot({ path: 'test-results/screenshots/hutv-web-home.png', fullPage: true });
  expect(errors).toEqual([]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
  ).toBeTruthy();
});
test('next episode uses the loaded queue without another detail request', async ({ page }) => {
  let details = 0;
  page.on('request', (r) => {
    if (r.url().includes('/api/fetch') && r.postDataJSON()?.url.includes('ids=')) details++;
  });
  await page.goto('/');
  await page.getByLabel('搜索影片').fill('测试');
  await page.getByLabel('搜索影片').press('Enter');
  await page.getByRole('button', { name: '查看 测试电影' }).first().click();
  await page.getByRole('button', { name: '第1集', exact: true }).click();
  const before = details;
  await page.getByRole('button', { name: '下一集', exact: true }).click();
  await expect(page.getByRole('button', { name: '第2集', exact: true })).toHaveClass(/active/);
  expect(details).toBe(before);
});

test('home shelves share cached lists with the film and series grids', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/discovery?')) calls.push(r.url());
  });
  await page.goto('/');
  await expect(page.locator('.poster-rail')).toHaveCount(3);
  expect(calls).toHaveLength(3);
  await page.getByRole('button', { name: '电影', exact: true }).click();
  await page.getByRole('button', { name: '最新', exact: true }).click();
  await expect(page.getByRole('button', { name: '查看 推荐影片' })).toBeVisible();
  expect(calls).toHaveLength(3);
  await page.getByRole('button', { name: '剧集', exact: true }).click();
  await page.getByRole('button', { name: '美剧', exact: true }).click();
  await expect.poll(() => calls.length).toBe(4);
  expect(new URL(calls[3]).searchParams.get('type')).toBe('tv');
  await page.getByRole('button', { name: '刷新豆瓣推荐' }).click();
  await expect.poll(() => calls.length).toBe(5);
  expect(new URL(calls[4]).searchParams.get('refresh')).toBe('1');
  await page.getByRole('button', { name: '查看 推荐影片' }).click();
  await expect(page.getByRole('button', { name: '搜索更多版本' })).toBeVisible();
  await page.getByRole('button', { name: '返回片库' }).click();
  await expect(page.getByRole('button', { name: '美剧' })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.locator('.poster-rail')).toHaveCount(3);
  expect(calls).toHaveLength(5);
});

test('poster opens details directly and subscription changes keep the selected episode', async ({
  page,
}) => {
  await page.route('**/api/fetch', (route) =>
    route.fulfill({ json: { ...fixture, list: [{ ...fixture.list[0], vod_name: '推荐影片' }] } })
  );
  await page.goto('/');
  await page.locator('.poster-rail').first().getByRole('button', { name: '查看 推荐影片' }).click();
  await expect(page.getByLabel('搜索影片')).toHaveValue('');
  await page.getByRole('button', { name: '第2集', exact: true }).click();
  await expect(page.locator('.editions')).toBeHidden();
  await page.locator('.playback-options summary').click();
  const alternate = page.locator('.editions button:not(.active)').first();
  await alternate.click();
  await expect(page.locator('.playback-options summary')).toContainText('手动选线');
  await page.getByRole('button', { name: '自动换线', exact: true }).click();
  await expect(page.locator('.playback-options summary')).toContainText('自动换线');
  await expect(page.locator('.episode-grid button.active')).toHaveText('第2集');
  await expect(page.locator('video')).toHaveCount(1);
});

test('refresh errors preserve cached recommendations and native source browsing still works', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: '查看 推荐影片' }).first()).toBeVisible();
  await page.route('**/api/discovery**', (route) =>
    route.fulfill({
      status: 502,
      contentType: 'application/json',
      body: JSON.stringify({ error: '暂时无法获取推荐' }),
    })
  );
  await page.getByRole('button', { name: '刷新热门电影' }).click();
  await expect(page.getByRole('alert')).toContainText('当前保留上次的推荐');
  await expect(page.getByRole('button', { name: '查看 推荐影片' }).first()).toBeVisible();
  await openAdvanced(page);
  await page.getByRole('button', { name: '浏览内容' }).first().click();
  await expect(page.getByRole('button', { name: '查看 测试电影' })).toBeVisible();
  await expect(page.getByRole('button', { name: '刷新片库', exact: true })).toBeVisible();
});

test('request mode is editable and survives reload', async ({ page }) => {
  await page.goto('/');
  await openAdvanced(page);
  await page.getByRole('button', { name: '编辑 暴风资源' }).click();
  await expect(page.getByLabel('请求模式', { exact: true })).toHaveValue('auto');
  await page.getByLabel('请求模式', { exact: true }).selectOption('proxy');
  await page.getByRole('button', { name: '保存修改' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.reload();
  await openAdvanced(page);
  await page.getByRole('button', { name: '编辑 暴风资源' }).click();
  await expect(page.getByLabel('请求模式', { exact: true })).toHaveValue('proxy');
});

test.describe('touch phone', () => {
  test.use({ isMobile: true, hasTouch: true });
  test('phone playback fits narrow portrait and landscape and fullscreen exits cleanly', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto('/');
    await page.getByLabel('搜索影片').fill('测试');
    await page.getByLabel('搜索影片').press('Enter');
    await page.getByRole('button', { name: '查看 测试电影' }).first().click();
    await page.getByRole('button', { name: '第1集', exact: true }).click();
    const player = page.locator('.player');
    await expect(page.getByRole('button', { name: '全屏播放', exact: true })).toBeVisible();
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      const bounds = await player.boundingBox();
      const control = await page
        .getByRole('button', { name: '全屏播放', exact: true })
        .boundingBox();
      expect(control!.x + control!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width);
    }
    await page.screenshot({
      path: 'test-results/screenshots/hutv-web-mobile-player.png',
      fullPage: true,
    });
    await page.getByRole('button', { name: '全屏播放', exact: true }).click();
    await expect(player).toHaveAttribute('data-fullscreen', 'element');
    expect(
      await page.evaluate(() => document.fullscreenElement?.classList.contains('player'))
    ).toBe(true);
    await page.getByRole('button', { name: '退出全屏', exact: true }).click();
    await expect(player).toHaveAttribute('data-fullscreen', 'inline');
    // Simulate an iPhone browser exposing video-only fullscreen.
    await player.evaluate((box) => {
      Object.defineProperty(box, 'requestFullscreen', { configurable: true, value: undefined });
      const video = box.querySelector('video')!;
      Object.assign(video, {
        webkitEnterFullscreen: () => video.dispatchEvent(new Event('webkitbeginfullscreen')),
      });
    });
    await page.getByRole('button', { name: '全屏播放', exact: true }).click();
    await expect(player).toHaveAttribute('data-fullscreen', 'video');
    await page.locator('video').dispatchEvent('webkitendfullscreen');
    await expect(player).toHaveAttribute('data-fullscreen', 'inline');
    await expect(player).not.toHaveClass(/fullscreen/);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.getByRole('button', { name: '打开导航', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    const control = await page.getByRole('button', { name: '全屏播放', exact: true }).boundingBox();
    expect(control!.y + control!.height).toBeLessThanOrEqual(390);
    await page.screenshot({ path: 'test-results/screenshots/hutv-web-mobile-landscape.png' });
  });
});

test('M3U8 is the default line while manual line selection is respected', async ({ page }) => {
  const multi = {
    ...fixture,
    list: [
      {
        ...fixture.list[0],
        vod_play_from: 'MP4$$$HLS',
        vod_play_url:
          '第1集$https://example.com/1.mp4$$$第1集$https://example.com/1.m3u8#第2集$https://example.com/2.m3u8',
      },
    ],
  };
  await page.route('**/api/fetch', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(multi) })
  );
  await page.goto('/');
  await page.getByLabel('搜索影片').fill('测试');
  await page.getByLabel('搜索影片').press('Enter');
  await page.getByRole('button', { name: '查看 测试电影' }).first().click();
  await page.locator('.playback-options summary').click();
  const tabs = page.locator('.stream-lines button');
  await expect(tabs).toHaveText(['HLS', 'MP4']);
  await expect(tabs.first()).toHaveClass('active');
  await page.getByRole('button', { name: '开始观看', exact: true }).click();
  await expect(page.locator('.player-heading small')).toContainText('HLS');
  await page.getByRole('button', { name: '返回搜索结果', exact: true }).click();
  await page.getByRole('button', { name: '查看 测试电影' }).first().click();
  await page.locator('.playback-options summary').click();
  await page.locator('.stream-lines').getByRole('button', { name: 'MP4', exact: true }).click();
  await page.getByRole('button', { name: '开始观看', exact: true }).click();
  await expect(page.locator('.player-heading small')).toContainText('MP4');
});

test('recent searches open only on demand and can be reused', async ({ page }) => {
  await page.goto('/');
  const input = page.getByLabel('搜索影片');
  await input.fill('测试');
  await input.press('Enter');
  await expect(page.getByRole('button', { name: '查看 测试电影' })).toBeVisible();
  await page.getByRole('button', { name: '发现片库' }).click();
  const recent = page.getByRole('region', { name: '最近搜索' });
  await expect(recent).toBeHidden();
  await input.click();
  await expect(recent).toBeVisible();
  await input.press('Escape');
  await expect(recent).toBeHidden();
  await input.click();
  await recent.getByRole('button', { name: '测试' }).click();
  await expect(recent).toBeHidden();
  await expect(page.getByRole('button', { name: '查看 测试电影' })).toBeVisible();
});

test.describe('touch discovery', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 812 } });
  test('swiping featured films updates the indicator and still supports taps', async ({ page }) => {
    await page.goto('/');
    const second = page.getByRole('button', { name: '精选 另一部推荐' });
    await expect(second).toBeVisible();
    const box = (await page.locator('.slides').boundingBox())!;
    const session = await page.context().newCDPSession(page);
    const y = box.y + box.height * 0.4;
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: box.x + box.width * 0.85, y }],
    });
    for (let n = 1; n <= 8; n++)
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: box.x + box.width * (0.85 - n * 0.09), y }],
      });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(second).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: '精选 推荐影片' }).tap();
    await expect(second).toHaveAttribute('aria-pressed', 'false');
  });
});

test('live guide keeps playback while filtering and wraps within the filtered list', async ({
  page,
}) => {
  await page.route('**/api/fetch', (route) =>
    route.fulfill({
      body: '体育,#genre#\n体育一台,https://example.org/1.mp4\n体育二台,https://example.org/2.mp4\n新闻,#genre#\n新闻台,https://example.org/3.mp4',
    })
  );
  await page.route('https://example.org/**', (route) => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: '在线直播' }).click();
  await expect(page.getByLabel('选择直播源')).toHaveCount(0);
  const guide = page.getByRole('complementary', { name: '频道列表' });
  await guide.getByRole('button', { name: '体育', exact: true }).click();
  await guide.getByRole('button', { name: /体育一台/ }).click();
  const title = page.locator('.now-playing strong');
  await expect(title).toHaveText('体育一台');
  await page.getByRole('button', { name: '上一台' }).click();
  await expect(title).toHaveText('体育二台');
  await page.getByLabel('搜索频道').fill('一台');
  await expect(title).toHaveText('体育二台');
  await page.getByRole('button', { name: '下一台' }).click();
  await expect(title).toHaveText('体育一台');
  await expect(page.getByRole('button', { name: '下一台' })).toBeDisabled();
  await page.getByLabel('搜索频道').fill('其他');
  await guide.getByRole('button', { name: '清除筛选' }).click();
  await page.getByRole('button', { name: '上一个频道' }).click();
  await expect(title).toHaveText('新闻台');
  await expect(page.locator('video')).toHaveCount(1);
  for (const width of [1440, 375, 320]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
  }
});

test('public sources update independently and respect local choices', async ({ page }) => {
  const { createHash } = await import('node:crypto');
  const sha = (s: string) => createHash('sha256').update(s).digest('hex');
  const vod = JSON.stringify([
    { name: '额外测试源', url: 'https://api.tiankongapi.com/api.php/provide/vod/' },
  ]);
  const requests: string[] = [];
  await page.route('**/HuTV/source-data/**', (r) => {
    const path = r.request().url().split('/').pop()!;
    requests.push(path);
    return r.fulfill({
      contentType: 'application/json',
      body:
        path === 'manifest.json'
          ? JSON.stringify({
              schema: 1,
              version: sha(vod),
              files: { vod: sha(vod), live: sha('[]') },
            })
          : path === 'vod.json'
          ? vod
          : '[]',
    });
  });
  await page.goto('/');
  const open = async () => {
    await openAdvanced(page);
    await page.locator('.directory-panel summary').click();
  };
  await open();
  await page.getByLabel('额外测试源', { exact: false }).uncheck();
  await page.getByLabel('启用 暴风资源').uncheck();
  await page.getByRole('button', { name: '立即更新' }).click();
  await expect.poll(() => requests.length).toBe(4);
  await expect(page.getByRole('button', { name: '立即更新' })).toBeEnabled();
  await page.reload();
  await open();
  await expect(page.getByLabel('额外测试源', { exact: false })).not.toBeChecked();
  await expect(page.getByLabel('启用 暴风资源')).not.toBeChecked();
  expect(requests).toHaveLength(4);
});
test('smart search caps requests and can expand to all local subscriptions', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/fetch') && r.postDataJSON()?.url.includes('wd='))
      requests.push(r.url());
  });
  await page.goto('/');
  await page.getByLabel('搜索影片').fill('测试');
  await page.getByLabel('搜索影片').press('Enter');
  const more = page.getByRole('button', { name: '查看更多结果' });
  await expect(more).toBeVisible();
  expect(requests).toHaveLength(3);
  await more.click();
  await expect(page.getByRole('button', { name: '重新搜索' })).toBeVisible();
  expect(requests).toHaveLength(13);
});
test('failed stream switches to matching episode only', async ({ page }) => {
  const lines = {
    ...fixture,
    list: [
      {
        ...fixture.list[0],
        vod_play_from: '线路A$$$线路B',
        vod_play_url:
          '第1集$https://example.org/one.mp4#第2集$https://example.org/bad.mp4$$$第1集$https://example.org/other.mp4#第02集$https://example.org/good.mp4',
      },
    ],
  };
  await page.route('**/api/fetch', (r) => r.fulfill({ json: lines }));
  await page.route('https://example.org/bad.mp4', (r) => r.abort());
  await page.route('https://example.org/good.mp4', (r) => r.abort());
  await page.goto('/');
  await page.getByLabel('搜索影片').fill('测试');
  await page.getByLabel('搜索影片').press('Enter');
  await page.getByRole('button', { name: '查看 测试电影' }).click();
  await page.getByRole('button', { name: '第2集', exact: true }).click();
  await expect(page.locator('.episode-grid button.active')).toHaveText('第02集');
  await expect(page.locator('video')).toHaveAttribute('src', 'https://example.org/good.mp4');
});

test('manual live routing is optional and can return to automatic mode', async ({ page }) => {
  await page.route('**/api/fetch', (route) =>
    route.fulfill({
      body: '体育,#genre#\n比赛,https://example.org/first.mp4\n比赛,https://example.org/second.mp4',
    })
  );
  await page.route('https://example.org/**', (route) => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: '在线直播' }).click();
  await page.getByRole('button', { name: '观看直播' }).click();
  await expect(page.locator('video')).toHaveAttribute('src', 'https://example.org/second.mp4');
  await expect(page.locator('.playback-options .editions')).toBeHidden();
  await page.locator('.playback-options summary').click();
  const options = page.locator('.playback-options');
  await options.getByRole('button', { name: /^1 ·/ }).click();
  await expect(page.locator('video')).toHaveAttribute('src', 'https://example.org/first.mp4');
  await expect(page.locator('.player-error')).toBeVisible();
  await expect(options.locator('summary')).toContainText('手动选线');
  await expect(options.getByRole('button', { name: /^1 ·/ })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await options.getByRole('button', { name: '自动换线' }).click();
  await expect(options.locator('summary')).toContainText('自动换线');
});
test('empty film details automatically fall back without a source prompt', async ({ page }) => {
  let attempts = 0;
  await page.route('**/api/fetch', (route) => {
    const url = route.request().postDataJSON().url;
    const missing = url.includes('ids=') && ++attempts === 1;
    return route.fulfill({ json: missing ? { list: [] } : fixture });
  });
  await page.goto('/');
  await page.getByLabel('搜索影片').fill('测试');
  await page.getByLabel('搜索影片').press('Enter');
  await page.getByRole('button', { name: '查看 测试电影' }).click();
  await expect(page.getByRole('button', { name: '开始观看' })).toBeVisible();
  expect(attempts).toBe(2);
  await expect(page.locator('.playback-options .editions')).toBeHidden();
});

test('single-source details keep both routing modes even with failover disabled', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route('**/HuTV/source-data/**', (route) => route.abort());
  let supplement = 0;
  await page.route('**/api/fetch', (route) => {
    const url = new URL(route.request().postDataJSON().url);
    if (url.searchParams.get('wd') === '测试电影') {
      supplement++;
      return route.fulfill({ json: { list: [] } });
    }
    if (url.hostname === 'bfzyapi.com') return route.fulfill({ json: fixture });
    return route.fulfill({ json: { list: [{ ...fixture.list[0], vod_name: '其他影片' }] } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: '打开导航' }).click();
  await page.getByRole('button', { name: '偏好设置' }).click();
  await page.locator('.setting-row').filter({ hasText: '自动换线' }).click();
  await expect(page.getByLabel('自动换线', { exact: true })).not.toBeChecked();
  await page.getByRole('button', { name: '打开导航' }).click();
  await page.getByRole('button', { name: '发现片库' }).click();
  const input = page.getByLabel('搜索影片');
  await input.fill('测试');
  await input.press('Enter');
  const card = page.getByRole('button', { name: '查看 测试电影' });
  await card.click();
  const panel = page.locator('.playback-options');
  await expect(panel.locator('summary')).toContainText('手动选线');
  await panel.locator('summary').click();
  await expect(panel.getByText('暂无备用线路')).toBeVisible();
  await expect(panel.getByText('正在匹配片源…')).toHaveCount(0);
  await expect.poll(() => supplement).toBe(12);
  await expect(panel.locator('.editions button')).toHaveCount(1);
  await panel.getByRole('button', { name: '自动换线' }).click();
  await expect(panel.locator('summary')).toContainText('自动换线');
  await panel.getByRole('button', { name: '手动选线' }).click();
  await expect(panel.locator('summary')).toContainText('手动选线');
  await panel.getByRole('button', { name: '自动换线' }).click();
  await page.getByRole('button', { name: '返回搜索结果' }).click();
  await card.click();
  await expect(panel.locator('summary')).toContainText('手动选线');
});

for (const manual of [true, false]) {
  test(
    'late exact-title alternatives respect ' + (manual ? 'manual selection' : 'automatic recovery'),
    async ({ page }) => {
      let release!: () => void;
      let exactQueries = 0;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route('**/HuTV/source-data/**', (route) => route.abort());
      await page.route('https://example.org/**', (route) => route.abort());
      await page.route('**/api/fetch', async (route) => {
        const url = new URL(route.request().postDataJSON().url);
        const primary = url.hostname === 'bfzyapi.com';
        const exact = url.searchParams.get('wd') === '测试电影';
        if (exact) {
          exactQueries++;
          await gate;
        }
        const movie = {
          ...fixture.list[0],
          vod_name: primary || exact || url.searchParams.has('ids') ? '测试电影' : '不相关影片',
          vod_play_url: '第2集$https://example.org/' + (primary ? 'first' : 'second') + '.mp4',
          vod_year: !primary && url.hostname !== 'api.ffzyapi.com' ? 2020 : 2026,
        };
        return route.fulfill({ json: { list: [movie] } });
      });
      await page.goto('/');
      await page.getByLabel('搜索影片').fill('测试');
      await page.getByLabel('搜索影片').press('Enter');
      await page.getByRole('button', { name: '查看 测试电影' }).click();
      const panel = page.locator('.playback-options');
      await panel.locator('summary').click();
      await expect(panel.getByText('正在查找备用片源…')).toBeVisible();
      if (manual) await panel.getByRole('button', { name: '手动选线' }).click();
      await page.getByRole('button', { name: '开始观看' }).click();
      await expect(page.locator('.player-error')).toBeVisible();
      release();
      await expect(panel.locator('.editions button')).toHaveCount(2);
      if (manual) {
        await expect(panel.locator('summary')).toContainText('手动选线');
        await expect(page.locator('video')).toHaveAttribute('src', /first\.mp4/);
        await panel.getByRole('button', { name: /非凡资源/ }).click();
      }
      await expect(page.locator('video')).toHaveAttribute('src', /second\.mp4/);
      await expect(panel.locator('.editions button')).toHaveCount(2);
      await expect(panel.locator('summary')).toContainText(manual ? '手动选线' : '自动换线');
      await expect.poll(() => exactQueries).toBe(12);
      await expect(panel.getByText('正在匹配片源…')).toHaveCount(0);
    }
  );
}

test('one expansion finds all enabled sources and search reuses cached editions', async ({
  page,
}) => {
  const searches: string[] = [];
  await page.route('**/HuTV/source-data/**', (r) => r.abort());
  await page.route('**/api/fetch', (r) => {
    const url = new URL(r.request().postDataJSON().url);
    if (url.searchParams.has('wd')) searches.push(url.hostname);
    return r.fulfill({
      json: { list: [{ ...fixture.list[0], vod_name: '推荐影片', type_name: '电影' }] },
    });
  });
  await page.goto('/');
  await expect(page.locator('.wordmark img')).toHaveJSProperty('complete', true);
  await expect
    .poll(() => page.locator('.wordmark img').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/hutv.svg');
  await page.locator('.poster-rail').first().getByRole('button', { name: '查看 推荐影片' }).click();
  const panel = page.locator('.playback-options');
  const versions = panel.locator('[aria-label="播放版本"] button');
  await expect(versions).toHaveCount(3);
  await expect(page.getByRole('button', { name: '更多版本', exact: true })).toHaveCount(0);
  expect(searches.length).toBe(3);
  await panel.locator('summary').click();
  await expect(versions).toHaveCount(13);
  await panel.getByRole('button', { name: '手动选线' }).click();
  const current = await panel.locator('.editions .active').innerText();
  await panel.locator('summary').click();
  await panel.locator('summary').click();
  await expect(versions).toHaveCount(13);
  await expect(panel.locator('.editions .active')).toHaveText(current);
  await expect(panel.locator('summary')).toContainText('手动选线');
  await expect(panel.getByRole('button', { name: '查找更多片源' })).toHaveCount(0);
  expect(searches.length).toBe(13);
  expect(new Set(searches).size).toBe(13);
  await page.getByLabel('搜索影片').fill('推荐影片');
  await page.getByLabel('搜索影片').press('Enter');
  await page.getByRole('button', { name: '查看 推荐影片' }).click();
  await panel.locator('summary').click();
  await expect(versions).toHaveCount(13);
  expect(searches.length).toBe(13);
});

test('home keeps matching editions from a shorter search but excludes remakes', async ({
  page,
}) => {
  await page.route('**/HuTV/source-data/**', (r) => r.abort());
  await page.route('**/api/fetch', (r) => {
    const url = new URL(r.request().postDataJSON().url);
    if (url.hostname === 'sdzyapi.com' && url.searchParams.get('wd') === '推荐影片')
      return r.fulfill({ json: { list: [] } });
    const year = url.hostname === 'sdzyapi.com' ? 2020 : 2026;
    return r.fulfill({
      json: {
        list: [{ ...fixture.list[0], vod_name: '推荐影片', type_name: '电影', vod_year: year }],
      },
    });
  });
  await page.goto('/');
  await page.getByLabel('搜索影片').fill('推荐');
  await page.getByLabel('搜索影片').press('Enter');
  await page.getByRole('button', { name: '查看更多结果' }).click();
  await expect(page.getByRole('button', { name: '重新搜索' })).toBeVisible();
  await page.getByRole('button', { name: '发现片库' }).click();
  await page.locator('.poster-rail').first().getByRole('button', { name: '查看 推荐影片' }).click();
  const panel = page.locator('.playback-options');
  await panel.locator('summary').click();
  await expect(panel.locator('.editions button')).toHaveCount(12);
  await expect(panel.locator('.editions')).not.toContainText('2020');
});

test('refresh queries all enabled sources despite warm caches without replacing the player', async ({
  page,
}) => {
  const forced: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/HuTV/source-data/**', (r) => r.abort());
  await page.route('https://storage.googleapis.com/**', (r) => r.abort());
  await page.route('**/api/fetch', async (route) => {
    const data = route.request().postDataJSON();
    const url = new URL(data.url);
    if (data.refresh) {
      forced.push(url.hostname);
      expect(url.searchParams.get('wd')).toBe('测试电影');
      await gate;
      if (url.hostname === 'api.ffzyapi.com') return route.fulfill({ json: { list: [] } });
      if (url.hostname === 'suoniapi.com') return route.fulfill({ status: 503, body: '{}' });
    } else if (url.hostname === 'sdzyapi.com') {
      return route.fulfill({ json: { list: [] } });
    }
    return route.fulfill({ json: fixture });
  });
  await page.goto('/');
  await page.getByLabel('搜索影片').fill('测试电影');
  await page.getByLabel('搜索影片').press('Enter');
  await page.getByRole('button', { name: '查看 测试电影' }).click();
  const panel = page.locator('.playback-options');
  const refresh = page.getByRole('button', { name: '刷新全部片源' });
  await panel.locator('summary').click();
  const versions = panel.locator('.editions button');
  await expect(versions).toHaveCount(12);
  await expect(panel.getByText('正在匹配片源…')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: /闪电资源/ })).toHaveCount(0);
  await panel.getByRole('button', { name: '手动选线' }).click();
  await page.getByRole('button', { name: '第2集', exact: true }).click();
  await page.locator('video').evaluate((v) => v.setAttribute('data-original', 'yes'));
  await panel.locator('summary').click();
  expect(forced).toHaveLength(0);
  await refresh.click();
  await expect(refresh).toBeDisabled();
  await expect.poll(() => forced.length).toBe(4);
  release();
  await expect(refresh).toBeEnabled();
  expect(forced).toHaveLength(13);
  expect(new Set(forced).size).toBe(13);
  await expect(panel.getByRole('button', { name: /闪电资源/ })).toBeVisible();
  await expect(panel.getByRole('button', { name: /非凡资源/ })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: /索尼资源/ })).toBeVisible();
  await expect(page.locator('video')).toHaveAttribute('data-original', 'yes');
  await expect(panel.locator('summary')).toContainText('手动选线');
  await expect(page.locator('.episode-grid button.active')).toHaveText('第2集');
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
