const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { join } = require("node:path");
const { Script } = require("node:vm");
const { parsePost } = require("../scripts/build-blog.cjs");

const source = join(__dirname, "../content/blog");
const output = join(__dirname, "../dist");

// 从真实文章目录反查归档和站点地图，避免只验证生成器返回的数量而漏掉未实际写出的文章。
test("所有公开 HTML 正文共用阅读页，站内链接和图片可访问", () => {
  const archive = fs.readFileSync(join(output, "blog/index.html"), "utf8");
  const sitemap = fs.readFileSync(join(output, "sitemap.xml"), "utf8");
  // 旧页面和导航都应退出正式站点，避免读者进入只包含部分文章的第二套目录。
  assert.equal(fs.existsSync(join(output, "java-guide")), false);
  assert.doesNotMatch(archive + sitemap, /java-guide\/|class="knowledge-card"/);
  let count = 0;
  // 略过分类配置和系统文件，按正文声明的草稿状态检查公开范围。
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = join(source, entry.name, "index.html");
    const { meta } = parsePost(fs.readFileSync(file, "utf8"), file);
    const name = entry.name + ".html";
    const page = join(output, "blog", name);
    // 草稿只有源码，不应拥有可公开访问的 URL。
    assert.equal(fs.existsSync(page), !meta.draft, name);
    if (meta.draft) continue;
    count++;
    // 每篇文章都能通过归档与站点地图找到，并且只使用公共模板提供的主标题。
    assert.ok(archive.includes('href="./' + name + '"'), name);
    assert.ok(sitemap.includes('/blog/' + name + '</loc>'), name);
    const html = fs.readFileSync(page, "utf8");
    assert.match(html, /cover-post/, name);
    assert.equal(html.match(/<h1\b/g)?.length, 1, name);
    assert.match(html, /class="post-body"/, name);
    // 只查真实标签里的本地路径，避免把教程中转义展示的图片代码当成附件。
    for (const [, url] of html.matchAll(/<[^>]+\s(?:src|href)=["'](\.{1,2}\/[^"'?#]+)["'?#]/g)) {
      assert.ok(fs.existsSync(join(output, "blog", decodeURIComponent(url))), name + " -> " + url);
    }
  }
  // 保留原文及迁入专题的最低数量，允许日常新增文章或草稿。
  assert.ok(count >= 12 + 241);
  assert.equal(archive.match(/data-post-row/g).length, count);
});

// 用有序的专题编号检查问答完整性，保证读者保存的题号没有丢失、重复或换序。
test("241 篇专题保留 1413 组问答及 1287 组追问与解答", () => {
  let questions = 0, followups = 0;
  const topics = fs.readdirSync(join(output, "blog")).filter(name => /^study-\d{3}-.*\.html$/.test(name)).sort();
  assert.equal(topics.length, 241);
  // 每篇专题的主问题、追问与对应答案必须成对出现，不能用其他文章的多余答案抵消缺失。
  for (const [index, name] of topics.entries()) {
    assert.equal(Number(name.slice(6, 9)), index, name);
    const html = fs.readFileSync(join(output, "blog", name), "utf8");
    const ids = [...html.matchAll(/<h[2-5] id="q-(\d+)"/g)];
    assert.equal((html.match(/<strong>解答：<\/strong>/g) || []).length, ids.length, name);
    // 同一题号应同时存在于正文和文章目录中。
    for (const [, id] of ids) {
      assert.equal(Number(id), ++questions, name);
      assert.ok(html.includes('href="#q-' + id + '"'), name);
    }
    const prompts = (html.match(/<strong>追问：<\/strong>/g) || []).length;
    assert.equal((html.match(/<strong>追问解答：<\/strong>/g) || []).length, prompts, name);
    followups += prompts;
  }
  assert.equal(questions, 1413);
  assert.equal(followups, 1287);
});

// 离线模拟 Pages 返回的 404 文档，检查旧题号跨章节跳转，未知路径不能触发任意重定向。
test("旧题号定位到博客正文，普通 404 和伪造的锚点不能指定目标地址", () => {
  const html = fs.readFileSync(join(output, "404.html"), "utf8");
  const script = new Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
  // 只替换浏览器的 location 对象，收集跳转地址，不发送真实请求。
  for (const [path, hash, expected] of [
    ["java-guide/", "#q-1", "study-001-java.html#q-1"],
    ["java-guide/chapter-10.html", "#q-1405", "study-230-thread-pool.html#q-1405"],
    ["java-guide/chapter-11.html", "", "study-240-references.html"],
    ["java-guide/index.html", "#//other.invalid", "study-000-overview.html"],
    ["missing.html", "#q-1", null]
  ]) {
    let destination = null;
    // 记录脚本请求的最后一次跳转，未识别的地址应停留在缺页提示。
    const location = { pathname: "/hello-xhxy/" + path, hash, replace(url) { destination = url; } };
    script.runInNewContext({ location }, { timeout: 1000 });
    assert.equal(destination, expected && "/hello-xhxy/blog/" + expected, path + hash);
  }
});
