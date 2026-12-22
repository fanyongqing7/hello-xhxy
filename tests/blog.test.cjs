const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { buildBlog, parsePost, readCategories } = require("../scripts/build-blog.cjs");

const root = path.resolve(__dirname, "..");

// 每个用例独立建临时站点，避免测试之间互写产物或内容。
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hello-xhxy-blog-"));
  const blog = path.join(dir, "content", "blog");
  fs.mkdirSync(path.join(blog, "post-a", "images"), { recursive: true });
  fs.mkdirSync(path.join(blog, "post-b"), { recursive: true });
  fs.writeFileSync(path.join(blog, "categories.json"), JSON.stringify([
    { id: "java", name: "Java", description: "Java 笔记" },
    { id: "notes", name: "随笔", description: "随手记录" }
  ]));
  fs.writeFileSync(path.join(blog, "post-a", "index.html"), `<!--
title: 第一篇
date: 2026-10-24
summary: 一篇测试文章。
tags: [测试, 构建]
category: java
-->

<h2>小节一</h2>
<p>正文段落。</p>
<h3>更深一层</h3>
<img src="./images/a.png" alt="示意图">
<pre><code>console.log("ok");</code></pre>
`);
  // 只校验存在性与路径改写，不需要真实可解码的图片内容。
  fs.writeFileSync(path.join(blog, "post-a", "images", "a.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  fs.writeFileSync(path.join(blog, "post-b", "index.html"), `<!--
title: 草稿
date: 2026-10-23
summary: 不应发布。
tags: [测试]
category: notes
draft: true
-->

草稿正文。
`);
  return { dir };
}

test("parsePost 校验文章信息并拆分正文", () => {
  const { meta, body } = parsePost("<!--\ntitle: 标题\ndate: 2026-02-28\nsummary: 摘要\ntags: [A, B]\ncategory: notes\n-->\n\n正文", "x.html");
  assert.deepEqual(meta, { title: "标题", date: "2026-02-28", summary: "摘要", tags: ["A", "B"], category: "notes", draft: false });
  assert.match(body, /正文/);
  assert.throws(() => parsePost("没有文章信息", "x.html"), /文章信息/);
  assert.throws(() => parsePost("<!--\ntitle: t\ndate: 2026-02-30\ncategory: notes\n-->\n", "x.html"), /有效日期/);
  assert.throws(() => parsePost("<!--\ntitle: t\ndate: 2026-01-01\ncategory: notes\ndraft: yes\n-->\n", "x.html"), /draft/);
  assert.throws(() => parsePost("<!--\ntitle: t\ndate: 2026-01-01\ncategory: notes\ntags: [a, a]\n-->\n", "x.html"), /标签重复/);
  assert.throws(() => parsePost("<!--\ntitle: t\ndate: 2026-01-01\ntags: [a]\n-->\n", "x.html"), /category/);
  assert.throws(() => parsePost("<!--\ntitle: t\ndate: 2026-01-01\ncategory: notes\nunknown: x\n-->\n", "x.html"), /未知字段/);
});

// 分类只需要主题信息，所有页面从同一份公开文章集合统计数量。
test("分类清单保留九个主题且不再依赖章节", () => {
  const categories = readCategories(path.join(root, "content/blog/categories.json"));
  assert.equal(new Set(categories.map(category => category.id)).size, 9);
  assert(categories.every(category => !Object.hasOwn(category, "chapters")));
});

test("构建博客首页、文章、分类、标签、RSS 与 sitemap", async () => {
  const { dir } = fixture();
  try {
    const out = path.join(dir, "out");
    const result = await buildBlog(dir, out);
    assert.equal(result.posts.length, 1);
    const read = name => fs.readFileSync(path.join(out, name), "utf8");
    for (const name of ["index.html", "blog/index.html", "blog/tags.html", "blog/category-java.html", "blog/post-a.html", "feed.xml", "sitemap.xml"]) {
      assert(fs.existsSync(path.join(out, name)), "缺少产物：" + name);
    }
    // 草稿不生成页面，首页也不输出公开文章的标题、摘要或正文链接。
    assert(!fs.existsSync(path.join(out, "blog/post-b.html")));
    const home = read("index.html");
    assert.doesNotMatch(home, /第一篇|一篇测试文章|post-a\.html|草稿|post-b\.html|阅读全文|data-post-row/);
    // 仅统计公开文章，仅含草稿的分类仍可访问并提示待更新。
    assert.match(home, /href="\.\/blog\/category-java\.html"[^]*?1 篇文章/);
    assert.match(home, /Java 笔记/);
    assert.match(home, /href="\.\/blog\/category-notes\.html"[^]*?待更新/);
    assert.match(read("blog/category-notes.html"), /这个分类还没有文章/);
    // 文章移出首页后，归档与所属分类都必须能看到摘要并打开正文。
    for (const name of ["blog/index.html", "blog/category-java.html"]) {
      // 各列表相对于 blog 目录解析地址，不能保留原首页使用的 blog/ 前缀。
      const list = read(name);
      assert.match(list, /href="\.\/post-a\.html">第一篇<\/a>/);
      assert.match(list, /一篇测试文章。/);
      assert.doesNotMatch(list, /草稿|post-b\.html/);
    }
    // 独立文章页保留标题锚点及图片路径改写。
    const post = read("blog/post-a.html");
    assert.match(post, /<h2 id="小节一">/);
    assert.match(post, /<h3 id="更深一层">/);
    assert.match(post, /href="#小节一"/);
    assert.match(post, /src="\.\.\/assets\/articles\/blog\/post-a\/images\/a\.png"/);
    assert(fs.existsSync(path.join(out, "assets/articles/blog/post-a/images/a.png")));
    assert.match(read("feed.xml"), /blog\/post-a\.html/);
    assert.doesNotMatch(read("feed.xml"), /草稿/);
    assert.match(read("blog/index.html"), /data-blog-search/);
    assert.doesNotMatch(read("blog/category-java.html") + home + read("sitemap.xml"), /java-guide|知识库/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// 让正文标题与模板控件重名，同时检查空摘要、特殊字符和全草稿时的静态导航。
test("封面和菜单不占用正文目录锚点，摘要列表兼容空数据", async () => {
  const { dir } = fixture();
  const file = path.join(dir, "content/blog/post-a/index.html");
  const out = path.join(dir, "out");
  try {
    // 仅修改夹具内的公开文章，未提供摘要与标签时仍能从标题或阅读全文进入正文。
    const source = '<!--\ntitle: A & "B" <em>\ndate: 2026-10-24\ncategory: java\n-->\n<h2>Top</h2>\n<h2>Site Menu</h2>\n';
    fs.writeFileSync(file, source);
    await buildBlog(dir, out);
    const archive = fs.readFileSync(path.join(out, "blog/index.html"), "utf8");
    assert.match(archive, /aria-label="阅读全文：A &amp; &quot;B&quot; &lt;em&gt;"/);
    assert.doesNotMatch(archive, /class="post-summary"|index\.html\?tag=/);
    // 顶部和导航已有固定 ID，正文标题与目录链接应共同使用去重后的 ID。
    const post = fs.readFileSync(path.join(out, "blog/post-a.html"), "utf8");
    for (const anchor of ["top", "site-menu"]) {
      // 页面只能有一个同名元素，目录不能把读者带回菜单或封面。
      assert.equal(post.split('id="' + anchor + '"').length, 2);
      assert(post.includes('href="#' + anchor + '-2"'));
      assert(post.includes('<h2 id="' + anchor + '-2">'));
    }
    // 全部为草稿时，每个分类显示空状态，不暴露草稿或过期的章节入口。
    fs.writeFileSync(file, source.replace("category: java", "category: java\ndraft: true"));
    await buildBlog(dir, out);
    const home = fs.readFileSync(path.join(out, "index.html"), "utf8");
    assert.match(home, /0 篇文章 · 2 个分类/);
    assert.doesNotMatch(home, /java-guide|知识库|data-post-row/);
    assert.match(fs.readFileSync(path.join(out, "blog/category-java.html"), "utf8"), /这个分类还没有文章/);
  } finally {
    // 即使断言失败也回收本次测试创建的临时站点。
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// 手工指定的旧链接应保留，整份网页、内联脚本和重复锚点不能静默覆盖模板。
test("博客只接受独立的正文片段，保护原有深链接和附件边界", async () => {
  const { dir } = fixture();
  const file = path.join(dir, "content/blog/post-a/index.html");
  const out = path.join(dir, "out");
  const header = "<!--\ntitle: 正文\ndate: 2026-01-01\ncategory: java\n-->\n";
  try {
    // 指定的题号作为稳定网址，代码示例中的转义字符应保留。
    fs.writeFileSync(file, header + '<h2 id="q-30">第 30 题</h2><pre>&lt;script&gt;</pre>' +
      "<h3 id='detail'>说明</h3><h3 class=\"example\" data-id=\"demo\">示例</h3>");
    await buildBlog(dir, out);
    const page = fs.readFileSync(path.join(out, "blog/post-a.html"), "utf8");
    assert.match(page, /href="#q-30"/);
    // 合法的单引号 ID 和作者设置的属性都应保留，data-id 不可充当跳转目标。
    assert.match(page, /href="#detail"/);
    assert.match(page, /href="#示例"/);
    assert.match(page, /class="example" data-id="demo"/);
    assert.match(page, /&lt;script&gt;/);
    // 不允许文档壳、脚本、失效分类和重名 ID 破坏同一份公共布局。
    for (const [body, expected] of [
      ["", /正文/], ["<body>重复页面</body>", /正文/], ["<script>alert(1)</script>", /正文/],
      ['<h2 id="top">冲突</h2>', /锚点/], ["<h2 id='top'>冲突</h2>", /锚点/],
      ['<img src="../outside.png">', /越界/]
    ]) {
      fs.writeFileSync(file, header + body);
      await assert.rejects(buildBlog(dir, out), expected);
    }
    // 分类配置、源文件类型和来源路径在读取时校验，即使文件存在也不接受符号链接。
    fs.writeFileSync(file, header.replace("java", "missing") + "<p>正文</p>");
    await assert.rejects(buildBlog(dir, out), /文章分类不存在/);
    fs.renameSync(file, path.join(dir, "outside.html"));
    await assert.rejects(buildBlog(dir, out), /缺少 index.html/);
    fs.symlinkSync(path.join(dir, "outside.html"), file);
    await assert.rejects(buildBlog(dir, out), /符号链接/);
  } finally {
    // 只删除本次测试创建的临时站点。
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
