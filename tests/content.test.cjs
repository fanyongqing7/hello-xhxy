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
    const { meta, body } = parsePost(fs.readFileSync(file, "utf8"), file);
    // 同时识别带稳定题号的问答和已标明的面试文章。普通教程里的疑问句不代表整篇是面试题。
    const question = /<h[2-5]\b[^>]*\bid="q-\d+"/.test(body) && body.includes("<strong>解答：</strong>");
    // 题目可能没有追问，标题也可能只写了技术名，仍须统一收在面试目录。
    if (question || /面试|面经/.test(meta.title) || meta.tags.some(tag => ["面试", "面试准备", "面试自测"].includes(tag))) {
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
    // 空栏目必须有明确提示或指向面试专题。原技术页不重复输出问答文章。
    if (!expected.length) assert.match(html, /这个分类还没有文章。|href="\.\/category-interview\.html#topic-/, id);
  }
  // 保留原文及迁入专题的最低数量，允许日常新增文章或草稿。
  assert.ok(count >= 12 + 241);
  assert.equal(archive.match(/data-post-row/g).length, count);
});

// 校验每篇技术面试文章所属的分组以及从原分类到该组的入口，防止只有总数正确。
test("面试目录按技术方向保留单篇入口，原技术页指向真实锚点", () => {
  const interview = fs.readFileSync(join(output, "blog/category-interview.html"), "utf8");
  const topics = new Map();
  // 读取实际生成的独立分区，一次性获取每组的文章列表，不依赖显示名称或日期。
  for (const [, id, body] of interview.matchAll(/<section class="interview-topic" id="topic-([^"]+)">([\s\S]*?)<\/section>/g)) {
    assert.ok(!topics.has(id), "重复方向 " + id);
    topics.set(id, body);
    // 综合与面经只有面试页内入口，其余方向还必须能通过原技术分类访问。
    if (id !== "interview") {
      const technology = fs.readFileSync(join(output, "blog/category-" + id + ".html"), "utf8");
      assert.ok(technology.includes('href="./category-interview.html#topic-' + id + '"'), id);
    }
  }
  // 逐篇验证每个公开的面试目录，未指定方向的文章统一进入综合区。
  const directory = join(source, "growth/interview");
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    // 只检查文章文件夹，跳过目录占位文件和本地系统文件。
    if (!entry.isDirectory()) continue;
    const file = join(directory, entry.name, "index.html");
    const { meta } = parsePost(fs.readFileSync(file, "utf8"), file);
    // 草稿不公开，不能要求分区中预留其链接。
    if (!meta.draft) assert.ok(topics.get(meta.topic || "interview")?.includes('href="./' + entry.name + '.html"'), file);
  }
  // 固定站点中用户指出的两个实例，防止源数据和渲染同时丢失技术方向后错误通过。
  assert.match(topics.get("redis"), /study-117-redis\.html/);
  assert.ok(topics.get("mysql").match(/class="post-title"/g).length >= 19);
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
    // 旧项目路径和根站的历史题号都应进入根站文章，未知地址仍保留 404。
    for (const prefix of ["/hello-xhxy/", "/"]) {
      let destination = null;
      // 以记录目标的替身代替浏览器导航，避免测试发出真实网络请求。
      const location = { pathname: prefix + path, hash, replace(url) { destination = url; } };
      script.runInNewContext({ location }, { timeout: 1000 });
      const target = expected && new URL(expected, "https://example.invalid/blog/");
      assert.equal(destination, target && target.pathname + target.hash, prefix + path + hash);
    }
  }
});

// 模拟项目地址、根站和离线打开正文，防止漏传搜索词、丢失题号或反复重定向。
test("旧项目页面跳到根站，根站和本地不跳转，订阅和站点地图使用新地址", () => {
  const root = "https://fanyongqing7.github.io/";
  const article = "blog/study-117-redis.html";
  const html = fs.readFileSync(join(output, article), "utf8");
  assert.ok(html.includes('rel="canonical" href="' + root + article + '"'));
  const script = new Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
  // 固定同一个题号，即使查询条件看起来像外站地址也只能跳到已生成的正式页面。
  const suffix = "?next=//example.invalid/#q-732";
  for (const base of [root + "hello-xhxy/", root, "file:///hello-xhxy/"]) {
    const location = new URL(article + suffix, base);
    let destination;
    // 只收集跳转意图，模拟未设置过夜间主题的浏览器。
    location.replace = url => { destination = url; };
    script.runInNewContext({ location, localStorage: { getItem: () => null } }, { timeout: 1000 });
    assert.equal(destination, base === root + "hello-xhxy/" ? root + article + suffix : undefined);
  }
  // 外部订阅器和搜索引擎依赖绝对地址，不能给它们发送旧项目路径。
  for (const name of ["feed.xml", "sitemap.xml"]) {
    const xml = fs.readFileSync(join(output, name), "utf8");
    assert.ok(xml.includes(root + "blog/"), name);
    assert.ok(!xml.includes(root + "hello-xhxy/"), name);
  }
});
