const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { join } = require("node:path");
const { Script } = require("node:vm");
const { parsePost, readCategories } = require("../scripts/build-blog.cjs");

const source = join(__dirname, "../content/blog");
const output = join(__dirname, "../dist");

// 从真实文章目录反查两级分类、归档和站点地图，避免只统计生成器返回的文章而漏掉迁移中的缺页。
test("所有公开 HTML 正文都按目录归类，共用阅读页且站内链接和图片可访问", () => {
  const home = fs.readFileSync(join(output, "index.html"), "utf8");
  const archive = fs.readFileSync(join(output, "blog/index.html"), "utf8");
  const sitemap = fs.readFileSync(join(output, "sitemap.xml"), "utf8");
  // 旧页面和导航都应退出正式站点，避免读者进入只包含部分文章的第二套目录。
  assert.equal(fs.existsSync(join(output, "java-guide")), false);
  assert.equal(fs.existsSync(join(output, "designs")), false);
  assert.doesNotMatch(home + archive + sitemap, /java-guide\/|class="knowledge-card"/);
  // 为两级分类预留空列表，即使专题没有源目录，也要验证对应页面和入口。
  const groups = readCategories(join(source, "categories.json"));
  const lists = new Map();
  const articles = [];
  for (const group of groups) {
    // 一级目录仅作汇总，文章源文件应全部位于二级目录中的独立文章文件夹内。
    lists.set(group.id, []);
    for (const child of group.children) {
      // 项目源码保留清单中的每个二级目录，即使暂时没有文章也便于直接新建。
      lists.set(child.id, []);
      const directory = join(source, group.id, child.id);
      assert.ok(fs.existsSync(directory), "缺少分类目录 " + directory);
      // 只读取文章这一层，防止把系统文件或附件中的 index.html 当作另一篇文章。
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        articles.push({ group: group.id, child: child.id, name: entry.name + ".html", file: join(directory, entry.name, "index.html") });
      }
    }
  }
  let count = 0;
  // 正文位置决定分类，最终访问地址仍然只取文章目录名。
  for (const { file, name, group, child } of articles) {
    const { meta } = parsePost(fs.readFileSync(file, "utf8"), file);
    // 明确以面试为主题的文章必须放在同一个源码目录，避免归档后又散落到技术分类。
    // 只检查标题和面试系列标签，正文偶尔提到面试的常规技术笔记仍允许留在原专题。
    if (/面试|面经/.test(meta.title) || meta.tags.some(tag => ["面试", "面试准备", "面试自测"].includes(tag))) {
      assert.equal(group + "/" + child, "growth/interview", file);
    }
    const page = join(output, "blog", name);
    // 草稿只有源码，不应拥有可公开访问的 URL 或参与任一层级的分类统计。
    assert.equal(fs.existsSync(page), !meta.draft, name);
    if (meta.draft) continue;
    // 同一篇文章只在所属的一级、二级列表中各出现一次。
    lists.get(group).push(name);
    lists.get(child).push(name);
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
  // 从首页和站点地图核对全部分类入口，逐个对照标题链接，防止跨组混入、遗漏或重复。
  for (const [id, expected] of lists) {
    const url = "blog/category-" + id + ".html";
    assert.ok(home.includes('href="./' + url + '"'), id);
    assert.ok(sitemap.includes("/" + url + "</loc>"), id);
    // 标题和阅读全文指向同一文章，只提取标题并忽略排序，让测试仅约束分类归属。
    const html = fs.readFileSync(join(output, url), "utf8");
    const names = [];
    for (const [, name] of html.matchAll(/class="post-title">\s*<a href="\.\/([^"]+)"/g)) names.push(name);
    assert.deepEqual(names.sort(), expected.sort(), id);
    // 空列表除无文章外，还要有明确的空状态，便于读者辨别内容是否加载完毕。
    if (!expected.length) assert.match(html, /这个分类还没有文章。/, id);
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
    ["blog/category-tools-career.html", "", "../index.html#group-tools"],
    ["missing.html", "#q-1", null]
  ]) {
    let destination = null;
    // 记录脚本请求的最后一次跳转，未识别的地址应停留在缺页提示。
    const location = { pathname: "/hello-xhxy/" + path, hash, replace(url) { destination = url; } };
    script.runInNewContext({ location }, { timeout: 1000 });
    // 原工具和面试合并页现在指向首页分组，其他题号仍指向 blog 目录。
    const target = expected && new URL(expected, "https://example.invalid/hello-xhxy/blog/");
    assert.equal(destination, target && target.pathname + target.hash, path + hash);
  }
});
