// 一次性预览检查：使用现有 Playwright，直接读取 dist 中的预览页面，不启动 Web 服务。
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { join } = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const style of ['a', 'b', 'c']) {
      await page.goto(pathToFileURL(join(__dirname, '../dist/designs/blog-preview/index.html')).href + '?style=' + style);
      assert.equal(await page.locator('.row').count(), 4);
      // 分别验证每种主题的正文和辅助文字，不能从浅色主题推断深色可读性。
      const contrasts = await page.evaluate(() => {
        const css = getComputedStyle(document.body);
        const lum = name => {
          const hex = css.getPropertyValue(name).trim().slice(1);
          const value = hex.length === 3 ? [...hex].map(x => x + x).join('') : hex;
          return value.match(/../g).map(x => parseInt(x, 16) / 255)
            .map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)
            .reduce((sum, x, i) => sum + x * [.2126, .7152, .0722][i], 0);
        };
        return ['--ink', '--muted', '--accent'].flatMap(text => ['--bg', '--side', '--surface'].map(bg => {
          const a = lum(text), b = lum(bg);
          return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
        }));
      });
      assert(contrasts.every(value => value >= 4.5), style + ': text contrast');
      await page.locator('#directory-search').fill('Rerank');
      assert.equal(await page.locator('.article-link:visible').count(), 1);
      await page.locator('#directory-search').fill('<script>');
      assert.equal(await page.locator('.article-link:visible').count(), 0);
      assert(await page.locator('.empty-filter').isVisible());
      await page.locator('#directory-search').fill('');
      await page.locator('.row').first().click();
      assert.equal(await page.locator('.toc a').count(), 5);
      const left = await page.locator('.sidebar').evaluate(el => { el.scrollTop = 100; return el.scrollTop; });
      await page.locator('.reading').evaluate(el => el.scrollTop = 700);
      assert.equal(await page.locator('.sidebar').evaluate(el => el.scrollTop), left);
      assert.equal(await page.locator('header').evaluate(el => el.getBoundingClientRect().top), 0);
      await page.locator('.next [data-list]').click();
      assert.equal(await page.locator('.row').count(), 4);
      for (const category of ['后端开发', '数据库', '网络', '其他']) {
        await page.locator('[data-category="' + category + '"]').click();
        assert(await page.locator('.row').count() > 0);
      }
      for (const size of [{ width: 375, height: 812 }, { width: 812, height: 375 }]) {
        await page.setViewportSize(size);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
      await page.setViewportSize({ width: 375, height: 812 });
      await page.locator('.mobile-menu').click();
      assert(await page.locator('.sidebar').isVisible());
      await page.keyboard.press('Escape');
      assert(!(await page.locator('.sidebar').isVisible()));
      await page.setViewportSize({ width: 1440, height: 900 });
      console.log('PASS', style, 'navigation, search, independent scroll, mobile, contrast ≥ 4.5');
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
