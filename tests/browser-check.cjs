// 一次性浏览器回归：直接读取 dist 静态文件，无需启动服务器；复用环境中的 Playwright/Chrome。
const assert = require("node:assert/strict");
const path = require("node:path");
const { readGuide } = require("../scripts/content.cjs");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");
const root = pathToFileURL(path.resolve(__dirname, "../dist") + path.sep).href;
// 直接对清单合并后的正文计数，独立核对实际页面且锁定本次迁移的全书题量。
const expectedQuestions = (readGuide().source.match(/^\*\*Q[：:]/gm) || []).length;
assert.equal(expectedQuestions, 1413);

(async () => {
  const browser = await chromium.launch({ headless: true, channel: "chrome" });
  try {
    // 显式启用动画，确保即便运行测试的电脑偏好减少动态效果，也能检查打字过程。
    const page = await browser.newPage({ reducedMotion: "no-preference" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    // 首页只展示分类和知识库入口，正文和摘要不能以隐藏列表的形式保留在页面中。
    await page.setViewportSize({ width: 1440, height: 600 });
    await page.goto(new URL("index.html", root).href);
    assert.equal(await page.locator(".post-row,.post-title,.post-summary,.read-more").count(), 0);
    assert.equal(await page.locator("#categories a.category-card").count(), 9);
    assert.equal(await page.locator(".knowledge-card").count(), 1);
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
    // 只有章节的 Java 分类仍需提供有效入口，卡片不列出零篇文章。
    const java = page.locator('.category-card[href="./blog/category-java.html"]');
    assert.match(await java.innerText(), /2 个章节/);
    assert.doesNotMatch(await java.innerText(), /0 篇文章/);
    // 同一浏览器刷新后仍使用所选主题，开关读屏状态与实际配色同步。
    const theme = page.getByRole("switch", { name: "夜间模式" });
    await theme.click();
    await page.reload();
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    assert.equal(await theme.getAttribute("aria-checked"), "true");
    await theme.click();
    assert.equal(await theme.getAttribute("aria-checked"), "false");
    // 从数据库分类打开文章列表，核对标题和阅读全文指向同一篇 Redis 正文。
    await page.locator('.category-card[href="./blog/category-database.html"]').click({ timeout: 3000 });
    await page.waitForURL(/blog\/category-database\.html$/, { timeout: 3000 });
    assert.equal(await page.locator(".post-title a").getAttribute("href"), "./redis-core-knowledge.html");
    assert.equal(await page.locator(".read-more").getAttribute("href"), "./redis-core-knowledge.html");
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
    await query.fill("Ｒｅｄｉｓ");
    await query.press("Enter");
    await page.waitForURL(/blog\/index\.html\?q=/, { timeout: 3000 });
    assert.equal(await page.locator(".post-row:visible").count(), 1);
    assert.equal(await page.locator(".post-row:visible .read-more").getAttribute("href"), "./redis-core-knowledge.html");
    // 清空关键词不会在下一次刷新时重新应用旧搜索。
    await page.locator("[data-blog-search]").press("Escape");
    assert.equal(await page.locator(".post-row:visible").count(), 12);
    assert(!new URL(page.url()).searchParams.has("q"));
    await page.setViewportSize({ width: 1440, height: 1000 });
    // 文章页：正文标题锚点、目录和上下篇导航应与 Markdown 一致。
    await page.goto(new URL("blog/hello-blog.html", root).href);
    // 宽屏文章页与首页共享背景飘带，不依赖首页轮播容器。
    assert.equal(await page.locator(".page-ribbons").count(), 1);
    assert.equal(await page.locator(".post-body h2").count(), 3);
    assert.equal(await page.locator(".toc a.toc-2").count(), 3);
    assert.match(await page.locator(".post-body").innerText(), /主题花园/);
    // 归档页：搜索随输入过滤，标签筛选写入 aria-current；空结果有独立提示。
    await page.goto(new URL("blog/index.html", root).href);
    assert.equal(await page.locator(".post-row").count(), 12);
    await page.locator("[data-blog-search]").fill("构建");
    await page.waitForFunction(() => document.querySelectorAll(".post-row:not([hidden])").length === 2);
    assert.match(await page.locator("[data-count]").innerText(), /显示 2 \/ 12/);
    await page.locator("[data-tag='构建']").click();
    assert.equal(await page.locator("[data-tag='构建']").getAttribute("aria-current"), "true");
    assert.equal(await page.locator(".post-row:not([hidden])").count(), 1);
    await page.locator("[data-blog-search]").fill("不存在的关键词");
    await page.locator("[data-empty]").waitFor({ state: "visible" });
    // 博客页面在窄屏下不能出现横向滚动。
    for (const file of ["index.html", "blog/index.html", "blog/tags.html", "blog/hello-blog.html", "blog/build-a-static-blog.html", "blog/write-in-markdown.html", "blog/agent-context-overflow.html", "blog/langgraph-source-00.html", "blog/rag-rrf-four-questions.html", "blog/agent-memory-selection.html", "blog/agent-knowledge-lifecycle.html", "blog/agent-intent-routing.html", "blog/rag-rerank.html", "blog/langgraph-production-handbook.html", "blog/redis-core-knowledge.html", "blog/category-java.html"]) {
      await page.goto(new URL(file, root).href);
      for (const width of [1440, 1024, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: innerWidth }));
        assert(dimensions.scroll <= dimensions.inner, file + " overflow at " + width + "px");
      }
      console.log("PASS", file, "blog layout");
    }
    // 设计预览保留旧首页的目录交互，作为独立页面继续回归。
    for (const file of ["designs/a.html", "designs/b.html", "designs/c.html"]) {
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(new URL(file, root).href);
      assert.equal(await page.locator(".subject-card").count(), 2, file);
      assert.equal(await page.locator(".resource-row").count(), 9, file);
      await page.locator('.subject-card[data-subject="ai"]').click();
      assert.equal(await page.locator(".resource-row").count(), 1);
      assert.match(decodeURI(await page.locator(".resource-row").getAttribute("href")), /java-guide\/chapter-08\.html/);
      await page.locator("#subject-select").selectOption("all");
      await page.locator("#library-search").fill("Ｒｅｄｉｓ MySQL");
      assert.equal(await page.locator(".resource-row").count(), 1);
      await page.locator("#library-search").fill("<script>");
      assert(await page.locator("#library-empty").isVisible());
      await page.locator("#library-reset").click();
      assert.equal(await page.locator(".resource-row").count(), 9);
      // 覆盖装饰图形旋转后的边界，防止窄屏出现横向滚动。
      for (const width of [1440, 1024, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: innerWidth }));
        assert(dimensions.scroll <= dimensions.inner, file + " overflow at " + width + "px");
      }
      console.log("PASS", file, "responsive layout, search, reset, AI link");
    }
    for (const style of ["a", "b", "c", "__proto__", "https://example.com"]) {
      await page.goto(new URL("designs/index.html?style=" + encodeURIComponent(style), root).href);
      const selected = ["a", "b", "c"].includes(style) ? style : "a";
      assert.equal(await page.locator("#design-frame").getAttribute("src"), "./" + selected + ".html");
      await page.locator('[data-width="mobile"]').click();
      assert.match(await page.locator("#design-frame").getAttribute("class"), /mobile/);
    }
    // 问答页必须默认关闭，键盘可展开，搜索与原有章节深链接可以配合使用。
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(new URL("java-guide/index.html", root).href);
    assert.equal(await page.locator(".qa-item").count(), 0);
    assert.equal(await page.locator(".chapter-card").count(), 11);
    // 所有独立页面各含一章，来源页没有题目但不能出现搜索空态。
    let total = 0;
    for (let chapter = 1; chapter <= 11; chapter++) {
      await page.goto(new URL("java-guide/chapter-" + String(chapter).padStart(2, "0") + ".html", root).href);
      assert.equal(await page.locator(".qa-chapter").count(), 1);
      assert.equal(await page.locator('.chapter-menu a[aria-current="page"]').count(), 1);
      assert.equal(await page.locator(".qa-item[open]").count(), 0);
      assert(!(await page.locator("#qa-empty").isVisible()));
      total += await page.locator(".qa-item").count();
    }
    assert.equal(total, expectedQuestions);
    await page.goto(new URL("java-guide/chapter-01.html", root).href);
    const questionCount = await page.locator(".qa-item").count();
    assert.equal(questionCount, 148);
    assert.equal(await page.locator(".qa-item[open],.qa-follow[open]").count(), 0);
    await page.locator("#q-1>summary").focus();
    await page.keyboard.press("Enter");
    assert(await page.locator("#q-1>.qa-answer").isVisible());
    await page.locator("#q-1 .qa-follow>summary").click();
    assert(await page.locator("#q-1 .qa-follow-answer").isVisible());
    await page.locator("#qa-collapse").click();
    assert.equal(await page.locator(".qa-item[open],.qa-follow[open]").count(), 0);
    await page.locator("#qa-search").fill("ＪＶＭ");
    await page.waitForFunction(() => document.querySelector("#qa-status").textContent.startsWith("找到"));
    const found = await page.locator(".qa-item:not([hidden])").count();
    assert(found > 0 && found < questionCount);
    await page.locator("#qa-search").fill("<script>__nothing__");
    await page.locator("#qa-empty").waitFor({ state: "visible" });
    await page.locator("#qa-clear").click();
    assert.equal(await page.locator(".qa-item:not([hidden])").count(), questionCount);
    await page.goto(new URL("java-guide/index.html#q-" + expectedQuestions, root).href);
    await page.waitForURL(/chapter-10\.html/);
    await page.waitForFunction(id => document.getElementById(id).open, "q-" + expectedQuestions);
    await page.locator("#qa-search").fill("__nothing__");
    await page.locator("#qa-empty").waitFor({ state: "visible" });
    await page.locator('.chapter-menu a[href="./chapter-08.html"]').click();
    await page.waitForURL(/chapter-08\.html/);
    assert.equal(await page.locator("#qa-search").inputValue(), "");
    assert(await page.locator('[id="八ai-应用开发与-ai-编程"]').isVisible());
    // 新增专题保留八组独立问答与追问，展开长答案后也检查窄屏布局。
    const streamingTopic = page.locator(".qa-topic").filter({ has: page.locator("#sse-流式输出安全检测阻断与撤回") });
    assert.equal(await streamingTopic.locator(".qa-item").count(), 8);
    assert.equal(await streamingTopic.locator(".qa-follow").count(), 8);
    assert.equal(await streamingTopic.locator("details[open]").count(), 0);
    await streamingTopic.locator(".qa-item>summary").first().click();
    assert(await streamingTopic.locator(".qa-answer").first().isVisible());
    assert.match(await streamingTopic.innerText(), /已经发送出去的字节不能召回/);
    await page.evaluate(() => { location.hash = "%invalid"; });
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "QA overflow at " + width);
    }
    // 关闭脚本也仍有完整问答，而且答案默认收起。
    // 后台标签页的动画可能被冻结，使用减少动态效果模式验证无脚本的原生导航。
    const noScript = await browser.newContext({ javaScriptEnabled: false, reducedMotion: "reduce" });
    const staticPage = await noScript.newPage();
    // 禁用脚本时菜单仍可键盘打开，链接直接访问静态归档，不向读者展示无效的搜索框。
    await staticPage.goto(new URL("index.html", root).href);
    // 脚本不可用时保留构建产出的原句，避免封面出现空白行。
    assert.equal(await staticPage.locator(".cover-quote").innerText(), "把问题想清楚，把答案写下来。");
    // 没有脚本接管换图时隐藏开关，避免留下无法响应的操作。
    assert(!(await staticPage.locator(".scene-controls").isVisible()));
    await staticPage.locator(".menu-button").press("Enter");
    await staticPage.locator(".site-nav a", { hasText: "全部文章" }).click({ timeout: 3000 });
    assert.equal(await staticPage.locator(".post-row:visible").count(), 12);
    assert(!(await staticPage.locator("[data-blog-search]").isVisible()));
    // 无脚本下继续检查知识库的原生问答折叠。
    await staticPage.goto(new URL("java-guide/index.html", root).href);
    await staticPage.locator('.chapter-card[href="./chapter-01.html"]').click();
    assert.equal(await staticPage.locator(".qa-item[open]").count(), 0);
    await staticPage.locator("#q-1>summary").click();
    assert(await staticPage.locator("#q-1>.qa-answer").isVisible());
    await noScript.close();
    console.log("PASS 11 chapter pages, " + total + " questions, SSE safety topic, legacy redirects, QA, search, mobile, no-JS");
    assert.deepEqual(errors, []);
    console.log("PASS preview selection, URL allowlist, mobile toggle; zero JS errors");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
