// 一次性浏览器回归：直接读取 dist 静态文件，无需启动服务器；复用环境中的 Playwright/Chrome。
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");
const root = pathToFileURL(path.resolve(__dirname, "../dist") + path.sep).href;
const { readdirSync } = require("node:fs");
// 构建产物中的文章排除分类、标签及归档本身，新增博文时无需手动修改期望数量。
const expectedPosts = readdirSync(new URL("blog/", root)).filter(name =>
  name.endsWith(".html") && !/^(?:category-|index\.html$|tags\.html$)/.test(name)).length;
// 归档应完整收录原有文章和本次转成独立博客的学习专题，首页和无脚本模式使用同一总数。
assert.ok(expectedPosts >= 12 + 241);

(async () => {
  const browser = await chromium.launch({ headless: true, channel: "chrome" });
  try {
    // 显式启用动画，确保即便运行测试的电脑偏好减少动态效果，也能检查打字过程。
    const page = await browser.newPage({ reducedMotion: "no-preference" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    // 首页只展示博客分类，正文和摘要不能以隐藏列表的形式保留在页面中。
    await page.setViewportSize({ width: 1440, height: 600 });
    await page.goto(new URL("index.html", root).href);
    assert.equal(await page.locator(".post-row,.post-title,.post-summary,.read-more").count(), 0);
    // 每个一级分类都有聚合入口，AI 和个人成长分别收录自己的二级分类。
    assert.equal(await page.locator("#categories a.category-title").count(), 8);
    assert.equal(await page.locator("#categories a.category-item").count(), 38);
    assert.equal(await page.locator('.category-card[data-category="ai"] [data-category="agent"]').count(), 1);
    assert.equal(await page.locator('.category-card[data-category="growth"] [data-category="interview"]').count(), 1);
    // 公共导航和首页不再提供独立知识库入口，只有面试专题的技术分类也应标出可读篇数。
    assert.equal(await page.locator('.knowledge-card,.chapter-card,a[href*="java-guide/"]').count(), 0);
    const counts = await page.locator("#categories .category-card .category-count").allInnerTexts();
    assert.equal(counts.length, 8);
    for (const count of counts) {
      // 只检查一级分类的独立统计，避免二级链接上的数字掩盖一级统计缺失或把面试文章重复计入笔记。
      assert.match(count, /^[1-9]\d*\s*篇(?:文章|面试)/);
      assert.doesNotMatch(count, /个章节/);
    }
    // 技术类首页入口要标明面试文章，数据库已有普通笔记，两者的数量需要分别展示。
    assert.match(await page.locator('.category-card[data-category="java"] .category-count').innerText(), /面试/);
    assert.match(await page.locator('.category-card[data-category="database"] .category-count').innerText(), /^[1-9]\d*\s*篇文章.*面试\s*[1-9]\d*/);
    // 宽屏首页应有背景飘带，三张封面均须从本地成功加载，避免切换后出现空图。
    assert.equal(await page.locator(".page-ribbons").count(), 1);
    const scenes = page.locator(".cover-home .cover-scenes img");
    const controls = page.locator(".scene-controls button[data-scene]");
    assert.equal(await scenes.count(), 3);
    assert.equal(await controls.count(), 3);
    // 图片地址与固有宽度共同验证离线资源可读，加载失败的图片宽度为零。
    for (const image of await scenes.all()) {
      assert(await image.evaluate(img => img.currentSrc.startsWith("file:") && img.naturalWidth > 0));
    }
    // 宽屏可见时，两组背景动画都必须实际播放，不能只插入静止的装饰节点。
    for (const layer of [".page-ribbons", ".cover-particles"]) {
      assert.equal(await page.locator(layer).evaluate(element => getComputedStyle(element, "::before").animationPlayState), "running");
      assert.notEqual(await page.locator(layer).evaluate(element => getComputedStyle(element, "::before").animationName), "none");
    }
    // 暂停时背景和气泡同时停住，再次播放后快进到下一轮，验证自动换图。
    const pause = page.locator(".scene-pause");
    await pause.click();
    assert.equal(await page.locator(".cover-particles").evaluate(element => getComputedStyle(element, "::before").animationPlayState), "paused");
    await pause.click();
    const previousScene = await page.locator(".cover-scenes .current").getAttribute("src");
    // 仅推进底图的缩放周期，保留浏览器真实派发的轮换事件。
    await page.locator(".cover-scenes").evaluate(element => {
      const pan = element.getAnimations()[0];
      pan.currentTime = pan.effect.getTiming().duration * 1.01;
    });
    // 新图应与随机开场图不同，图片切换不依赖用户点击。
    await page.waitForFunction(src => document.querySelector(".cover-scenes .current").getAttribute("src") !== src, previousScene, { timeout: 2000 });
    // 用浏览器的动画时间轴检查半句、整句和回删，避免依赖定时截屏或等待一整轮。
    const quote = page.locator(".cover-quote span");
    const first = await quote.textContent();
    const widths = await quote.evaluate(element => {
      // 只快进打字动画，排除独立闪烁的光标。
      const typing = element.getAnimations().find(animation => animation.animationName === "type-quote");
      const duration = typing.effect.getTiming().duration;
      // 读取各阶段实际显示的宽度，最后跳到下一轮让浏览器自然触发换句。
      return [0.15, 0.5, 0.97, 1.01].map(fraction => {
        typing.currentTime = duration * fraction;
        return element.clientWidth;
      });
    });
    assert(widths[0] > 0 && widths[0] < widths[1] && widths[2] < widths[0]);
    // 轮换后必须是一句新的完整文案，不能连续播放同一句或清空文本。
    await page.waitForFunction(previous => document.querySelector(".cover-quote span").textContent !== previous, first, { timeout: 2000 });
    assert((await quote.textContent()).trim());
    // 封面箭头和侧栏指向同一个目录，较矮的桌面视口能完整滚过封面并触发菜单配色切换。
    assert.equal((await page.locator(".cover-home").boundingBox()).height, 600);
    assert.equal(await page.locator(".site-nav a[href$='#categories']").count(), 1);
    await page.locator(".scroll-down").click();
    await page.waitForURL(/#categories$/, { timeout: 3000 });
    await page.locator("body.past-cover").waitFor({ timeout: 3000 });
    // 同一浏览器刷新后仍使用所选主题，开关读屏状态与实际配色同步。
    const theme = page.getByRole("switch", { name: "夜间模式" });
    await theme.click();
    await page.reload();
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    assert.equal(await theme.getAttribute("aria-checked"), "true");
    await theme.click();
    assert.equal(await theme.getAttribute("aria-checked"), "false");
    // 数据库分类保留普通笔记，面试专题应仅有跳转入口，不能混入普通文章列表。
    await page.locator('.category-title[href="./blog/category-database.html"]').click({ timeout: 3000 });
    await page.waitForURL(/blog\/category-database\.html$/, { timeout: 3000 });
    assert.equal(await page.locator(".chapter-card").count(), 0);
    assert.equal(await page.locator('.post-title a[href^="./study-"]').count(), 0);
    const redis = page.locator(".post-row").filter({ has: page.locator('.post-title a[href="./redis-core-knowledge.html"]') });
    assert.equal(await redis.count(), 1);
    assert.equal(await redis.locator(".read-more").getAttribute("href"), "./redis-core-knowledge.html");
    // 从大类进入 Redis，核对当前选项、文章列表与详情封面上的两级返回链接。
    await page.locator('.category-switch a[href="./category-redis.html"]').click();
    assert.equal(await page.locator('.category-switch [aria-current="page"]').getAttribute("href"), "./category-redis.html");
    assert.equal(await page.locator('.post-title a[href*="mysql"]').count(), 0);
    await redis.locator(".read-more").click();
    for (const id of ["database", "redis"]) {
      // 两级链接都应从正文直接返回相应列表，避免只能退到首页重新查找。
      assert.equal(await page.locator('.post-tags a[href="./category-' + id + '.html"]').count(), 1);
    }
    // 从原笔记返回数据库，切换到尚无普通笔记的 MySQL 分类，确认读者仍可直接进入面试专题。
    await page.locator('.post-tags a[href="./category-database.html"]').click({ timeout: 3000 });
    await page.locator('.category-switch a[href="./category-mysql.html"]').click({ timeout: 3000 });
    await page.waitForURL(/blog\/category-mysql\.html$/, { timeout: 3000 });
    assert.equal(await page.locator('.post-title a[href^="./study-"]').count(), 0);
    const mysql = page.locator('a[href="./category-interview.html#topic-mysql"]');
    // 跳转前保留入口标注的数量，跳转后仅统计目标分组，其他技术方向不能补足缺失的 MySQL 文章。
    const advertised = await mysql.locator("span").innerText({ timeout: 3000 });
    await mysql.click({ timeout: 3000 });
    await page.waitForURL(/blog\/category-interview\.html#topic-mysql$/, { timeout: 3000 });
    const mysqlPosts = await page.locator("#topic-mysql .post-title").count();
    assert(mysqlPosts >= 19);
    assert.equal(advertised, mysqlPosts + " 篇");
    // 先从 MySQL 返回页内目录，确保深层链接打开后可以直接切换到另一组题目。
    await page.locator('#topic-mysql a[href="#topics"]').click({ timeout: 3000 });
    await page.waitForURL(/category-interview\.html#topics$/, { timeout: 3000 });
    // 通过面试页自己的目录切换到 Redis，只从该分组打开原题，避免误点同主题的普通笔记。
    await page.locator('a[href="#topic-redis"]').click({ timeout: 3000 });
    await page.waitForURL(/blog\/category-interview\.html#topic-redis$/, { timeout: 3000 });
    await page.locator('#topic-redis .post-title a[href="./study-117-redis.html"]').click({ timeout: 3000 });
    // 详情页保留面试分类返回入口和旧题号，目录链接必须指向对应的 Redis 问题。
    assert.equal(await page.locator('.post-tags a[href="./category-interview.html"]').count(), 1);
    assert.equal(await page.locator('.toc a[href="#q-732"]').count(), 1);
    assert.match(await page.locator(".post-body #q-732").innerText({ timeout: 3000 }), /Redis 为什么快/);
    // 窄屏通过菜单检索所有文章，验证键盘关闭、全角查询和清空后的地址。
    await page.setViewportSize({ width: 390, height: 844 });
    // 减少动态效果时首页仍随机选句，但不闪烁、不裁剪，也不会触发自动换句。
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(new URL("index.html", root).href);
    assert((await quote.textContent()).trim());
    // 静态模式下浏览器不应为寄语创建任何动画。
    assert.equal(await quote.evaluate(element => element.getAnimations().length), 0);
    // 减少动态效果时，封面和粒子层都应停止动画，但保留手动选图能力。
    for (const layer of [".cover-scenes", ".cover-particles"]) {
      // 包括元素的前后伪元素和图片，防止静态模式下仍在播放气泡或转场。
      assert.equal(await page.locator(layer).evaluate(element => element.getAnimations({ subtree: true }).length), 0);
    }
    // 逐一点击三个开关，确保当前图片与唯一按下的按钮始终对应，无需假设初始图序号。
    for (let index = 0; index < 3; index++) {
      await controls.nth(index).click({ timeout: 3000 });
      assert.equal(await page.locator(".cover-scenes img.current").count(), 1);
      assert.match(await scenes.nth(index).getAttribute("class"), /\bcurrent\b/);
      assert.equal(await page.locator('.scene-controls [aria-pressed="true"]').count(), 1);
      assert.equal(await controls.nth(index).getAttribute("aria-pressed"), "true");
    }
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const openMenu = page.getByRole("button", { name: "打开菜单" });
    await openMenu.click();
    assert(await page.locator("#site-menu").isVisible());
    await page.keyboard.press("Escape");
    assert(!(await page.locator("#site-menu").isVisible()));
    await openMenu.click();
    const query = page.getByRole("searchbox", { name: "搜索全部文章" });
    // 用全角英文和完整标题确认规范化匹配，其他含 Redis 的学习专题不应混入结果。
    await query.fill("Ｒｅｄｉｓ核心技术知识点全集");
    await query.press("Enter");
    await page.waitForURL(/blog\/index\.html\?q=/, { timeout: 3000 });
    assert.equal(await page.locator(".post-row:visible").count(), 1);
    assert.equal(await page.locator(".post-row:visible .read-more").getAttribute("href"), "./redis-core-knowledge.html");
    // 清空关键词不会在下一次刷新时重新应用旧搜索。
    await page.locator("[data-blog-search]").press("Escape");
    assert.equal(await page.locator(".post-row:visible").count(), expectedPosts);
    assert(!new URL(page.url()).searchParams.has("q"));
    await page.setViewportSize({ width: 1440, height: 1000 });
    // 文章页：正文标题锚点、目录和上下篇导航应与 HTML 正文一致。
    await page.goto(new URL("blog/hello-blog.html", root).href);
    // 宽屏文章页与首页共享背景飘带，不依赖首页轮播容器。
    assert.equal(await page.locator(".page-ribbons").count(), 1);
    assert.equal(await page.locator(".post-body h2").count(), 3);
    assert.equal(await page.locator(".toc a.toc-2").count(), 3);
    assert.match(await page.locator(".post-body").innerText(), /博客/);
    // 归档页：搜索随输入过滤，标签筛选写入 aria-current；空结果有独立提示。
    await page.goto(new URL("blog/index.html", root).href);
    assert.equal(await page.locator(".post-row").count(), expectedPosts);
    // 在筛选前从归档读取实际地址，按站点根路径去掉本机目录，校验每篇文章都有唯一链接。
    const archive = await page.locator(".post-title a").evaluateAll((links, base) => links.map(link => link.href.slice(base.length)), root);
    assert.equal(archive.length, expectedPosts);
    assert.equal(new Set(archive).size, expectedPosts);
    // 保留全部原文回归，另从学习专题中按编号抽取 Java、数据库和面试文章，避免重复加载全部长文。
    const articles = archive.filter(file => !file.startsWith("blog/study-"));
    assert.ok(articles.length >= 12);
    for (const number of ["002", "121", "230"]) {
      // 每个编号应且只应对应一篇文章，标题或发布时间调整不会改变取样结果。
      const sample = archive.filter(file => file.startsWith("blog/study-" + number + "-"));
      assert.equal(sample.length, 1, number);
      articles.push(sample[0]);
    }
    // 关键词可能命中新增专题，结果提示应与真实可见行数一致。
    await page.locator("[data-blog-search]").fill("构建");
    const matches = await page.locator(".post-row:not([hidden])").count();
    assert(matches > 0 && matches < archive.length);
    assert.equal(await page.locator("[data-count]").innerText(), "显示 " + matches + " / " + archive.length + " 篇");
    // 切换标签只保留交集，原构建文章依旧可见，不能假定其他专题没有相同标签。
    await page.locator("[data-tag='构建']").click();
    assert.equal(await page.locator("[data-tag='构建']").getAttribute("aria-current"), "true");
    assert(await page.locator('.post-title a[href="./build-a-static-blog.html"]').isVisible());
    assert(await page.locator(".post-row:not([hidden])").evaluateAll(rows => rows.every(row => row.dataset.tags.split("|").includes("构建"))));
    // 不存在的关键词即使与有效标签组合也应出现空态。
    await page.locator("[data-blog-search]").fill("不存在的关键词");
    await page.locator("[data-empty]").waitFor({ state: "visible" });
    // 博客页面在窄屏下不能出现横向滚动。
    for (const file of ["index.html", "blog/index.html", "blog/tags.html", ...articles, "blog/category-java.html"]) {
      await page.goto(new URL(file, root).href, { timeout: 3000 });
      // 旧章节入口不能残留在博客导航中，学习专题也采用普通文章列表和阅读页。
      assert.equal(await page.locator('.knowledge-card,.chapter-card,.site-nav a[href*="java-guide/"]').count(), 0, file);
      // 对原文及抽样专题使用相同的页面结构、目录链接和图片加载约束。
      if (articles.includes(file)) {
        for (const selector of [".cover-post h1", ".post-body", ".post-pager", ".post-info"]) {
          assert.equal(await page.locator(selector).count(), 1, file + " " + selector);
        }
        // 原文不应带入内嵌脚本或样式，页面加载后所有正文图片都应有可用的固有尺寸。
        assert.equal(await page.locator(".post-body script, .post-body style").count(), 0, file);
        assert(await page.locator(".post-body img").evaluateAll(images => images.every(img => img.complete && img.naturalWidth > 0)), file);
        // 没有小节的短文无需目录，有小节时逐项比对实际标题与目录的目标和顺序。
        assert(await page.evaluate(() => {
          const headings = document.querySelectorAll(".post-body :is(h2,h3,h4,h5)");
          const links = Array.from(document.querySelectorAll(".toc a"));
          // 使用浏览器解析后的哈希值检查中文标题和作者指定的锚点。
          return links.length === headings.length && links.every((link, index) =>
            document.getElementById(decodeURIComponent(link.hash.slice(1))) === headings[index]);
        }), file + " 目录锚点");
      }
      // 保留所有原有宽度检查，长文还要验证宽窄屏目录的真实跳转。
      for (const width of [1440, 1024, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: innerWidth }));
        assert(dimensions.scroll <= dimensions.inner, file + " overflow at " + width + "px");
        // 按当前视口重新打开 Redis，避免上一次点击留下的锚点或展开状态干扰默认行为。
        if (file === "blog/redis-core-knowledge.html" && (width === 1440 || width === 390)) {
          await page.goto(new URL(file, root).href, { timeout: 3000 });
          const section = page.locator('.toc a[href^="#"]:not([href="#top"])').nth(2);
          // 桌面默认可用，手机需先点击目录摘要才能访问章节。
          assert.equal(await section.isVisible(), width === 1440);
          if (width === 390) await page.locator(".toc summary").click({ timeout: 2000 });
          // 点击非首节，等浏览器完成锚点切换后检查当前章节的无障碍标记。
          const hash = await section.evaluate(link => link.hash);
          await section.click({ timeout: 2000 });
          await page.waitForFunction(target => location.hash === target && document.querySelector('.toc a[aria-current="location"]')?.hash === target, hash, { timeout: 2000 });
        }
      }
      console.log("PASS", file, "blog layout");
    }
    // 所有层级的分类列表及暂未发布文章的分类也要适配窄屏。
    for (const id of ["frameworks", "ai", "agent", "kubernetes", "growth", "interview"]) {
      await page.goto(new URL("blog/category-" + id + ".html", root).href);
      // 断点两侧都检查标签换行和页面宽度，防止长分类名称挤出视口。
      for (const width of [320, 768, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), id + " " + width);
      }
      assert.equal(await page.locator('.category-switch [aria-current="page"]').count(), 1);
    }
    // 后台标签页的动画可能被冻结，使用减少动态效果模式验证无脚本的原生导航。
    const noScript = await browser.newContext({ javaScriptEnabled: false, reducedMotion: "reduce" });
    const staticPage = await noScript.newPage();
    // 禁用脚本时菜单仍可键盘打开，链接直接访问静态归档，不向读者展示无效的搜索框。
    await staticPage.goto(new URL("index.html", root).href);
    // 脚本不可用时保留构建产出的原句，避免封面出现空白行。
    assert.equal(await staticPage.locator(".cover-quote").innerText(), "把问题想清楚，把答案写下来。");
    // 没有脚本接管换图时隐藏开关，避免留下无法响应的操作。
    assert(!(await staticPage.locator(".scene-controls").isVisible()));
    // 无脚本时直接从首页打开二级分类，并能切回所属的 AI 汇总页。
    await staticPage.locator('.category-item[data-category="agent"]').click();
    assert.equal(await staticPage.locator("h1").innerText(), "Agent");
    await staticPage.locator('.category-switch a[href="./category-ai.html"]').click();
    assert.equal(await staticPage.locator("h1").innerText(), "AI");
    await staticPage.locator(".menu-button").press("Enter");
    await staticPage.locator(".site-nav a", { hasText: "全部文章" }).click({ timeout: 3000 });
    assert.equal(await staticPage.locator(".post-row:visible").count(), expectedPosts);
    assert(!(await staticPage.locator("[data-blog-search]").isVisible()));
    // 禁用脚本也可从归档打开独立学习专题，正文无需客户端初始化。
    await staticPage.locator('.post-title a[href^="./study-002-"]').click({ timeout: 3000 });
    assert(await staticPage.locator(".post-body").isVisible());
    assert((await staticPage.locator(".post-body").innerText()).trim());
    await noScript.close();
    console.log("PASS", archive.length, "blog links,", articles.length, "article layouts, search, mobile, no-JS");
    assert.deepEqual(errors, []);
    console.log("PASS two-level categories, article navigation, mobile, zero JS errors");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
