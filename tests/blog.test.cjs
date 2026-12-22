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
    { id: "java", name: "Java", description: "Java 笔记", chapters: [1] },
    { id: "notes", name: "随笔", description: "随手记录", chapters: [] }
  ]));
  fs.writeFileSync(path.join(blog, "post-a", "index.md"), `---
title: 第一篇
date: 2026-10-24
summary: 一篇测试文章。
tags: [测试, 构建]
category: java
---

## 小节一

正文段落。

### 更深一层

![示意图](./images/a.png)

\`\`\`js
console.log("ok");
\`\`\`
`);
  // 只校验存在性与路径改写，不需要真实可解码的图片内容。
  fs.writeFileSync(path.join(blog, "post-a", "images", "a.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  fs.writeFileSync(path.join(blog, "post-b", "index.md"), `---
title: 草稿
date: 2026-10-23
summary: 不应发布。
tags: [测试]
category: notes
draft: true
---

草稿正文。
`);
  const guide = { pages: [{ file: "chapter-01.html", title: "一、基础", count: 3 }], chapters: 1, count: 3 };
  return { dir, guide };
}

test("parsePost 校验 front-matter 并拆分正文", () => {
  const { meta, body } = parsePost("---\ntitle: 标题\ndate: 2026-02-28\nsummary: 摘要\ntags: [A, B]\ncategory: notes\n---\n\n正文", "x.md");
  assert.deepEqual(meta, { title: "标题", date: "2026-02-28", summary: "摘要", tags: ["A", "B"], category: "notes", draft: false });
  assert.match(body, /正文/);
  assert.throws(() => parsePost("没有 front-matter", "x.md"), /front-matter/);
  assert.throws(() => parsePost("---\ntitle: t\ndate: 2026-02-30\ncategory: notes\n---\n", "x.md"), /有效日期/);
  assert.throws(() => parsePost("---\ntitle: t\ndate: 2026-01-01\ncategory: notes\ndraft: yes\n---\n", "x.md"), /draft/);
  assert.throws(() => parsePost("---\ntitle: t\ndate: 2026-01-01\ncategory: notes\ntags: [a, a]\n---\n", "x.md"), /标签重复/);
  assert.throws(() => parsePost("---\ntitle: t\ndate: 2026-01-01\ntags: [a]\n---\n", "x.md"), /category/);
  assert.throws(() => parsePost("---\ntitle: t\ndate: 2026-01-01\ncategory: notes\nunknown: x\n---\n", "x.md"), /未知字段/);
});

// 分类与知识库章节是博客首页和分类页的骨架，数量或编号变化必须显式更新测试。
test("仓库博客分类与知识库章节一一对应", () => {
  const categories = readCategories(path.join(root, "content", "blog", "categories.json"));
  assert.equal(categories.length, 9);
  const ids = categories.map(category => category.id);
  assert.equal(new Set(ids).size, ids.length);
  const chapters = categories.flatMap(category => category.chapters);
  assert.equal(chapters.length, 9);
  assert.equal(new Set(chapters).size, 9);
  for (const index of chapters) assert(index >= 1 && index <= 11);
  assert.deepEqual(categories.find(category => category.id === "notes").chapters, []);
});

test("构建博客首页、文章、分类、标签、RSS 与 sitemap", async () => {
  const { dir, guide } = fixture();
  try {
    const out = path.join(dir, "out");
    const result = await buildBlog(dir, guide, out);
    assert.equal(result.posts.length, 1);
    const read = name => fs.readFileSync(path.join(out, name), "utf8");
    for (const name of ["index.html", "blog/index.html", "blog/tags.html", "blog/category-java.html", "blog/post-a.html", "feed.xml", "sitemap.xml"]) {
      assert(fs.existsSync(path.join(out, name)), "缺少产物：" + name);
    }
    // 草稿不生成页面，首页也不输出公开文章的标题、摘要或正文链接。
    assert(!fs.existsSync(path.join(out, "blog/post-b.html")));
    const home = read("index.html");
    assert.doesNotMatch(home, /第一篇|一篇测试文章|post-a\.html|草稿|post-b\.html|阅读全文|data-post-row/);
    // 公开文章和知识库章节按分类计数，仅含草稿的分类仍可访问并提示待更新。
    assert.match(home, /href="\.\/blog\/category-java\.html"[^]*?1 篇文章 · 1 个章节/);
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
    assert.match(read("sitemap.xml"), /java-guide\/chapter-01\.html/);
    assert.match(read("blog/index.html"), /data-blog-search/);
    assert.match(read("blog/category-java.html"), /\.\.\/java-guide\/chapter-01\.html/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// 让正文标题与模板控件重名，同时检查空摘要、特殊字符和全草稿时的静态导航。
test("封面和菜单不占用正文目录锚点，摘要列表兼容空数据", async () => {
  const { dir, guide } = fixture();
  const file = path.join(dir, "content/blog/post-a/index.md");
  const out = path.join(dir, "out");
  try {
    // 仅修改夹具内的公开文章，未提供摘要与标签时仍能从标题或阅读全文进入正文。
    const source = '---\ntitle: A & "B" <em>\ndate: 2026-10-24\ncategory: java\n---\n## Top\n\n## Site Menu\n';
    fs.writeFileSync(file, source);
    await buildBlog(dir, guide, out);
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
    // 所有文章都是草稿时，分类与知识库仍开放，菜单统计不会暴露草稿数。
    fs.writeFileSync(file, source.replace("category: java", "category: java\ndraft: true"));
    await buildBlog(dir, guide, out);
    const empty = fs.readFileSync(path.join(out, "index.html"), "utf8");
    assert.match(empty, /0 篇文章 · 2 个分类 · 3 个问答/);
    // 即使没有已发布文章，也要显示现有章节并省略零值统计。
    assert.match(empty, /href="\.\/blog\/category-java\.html"[^]*?1 个章节/);
    assert.doesNotMatch(empty, /0 篇文章 · 1 个章节|还没有发布文章/);
    assert.match(empty, /href="\.\/java-guide\/index.html"/);
    assert.doesNotMatch(empty, /data-post-row/);
    // 仅收录知识库章节的分类直接提供阅读和返回目录的入口，避免用空文章提示误导读者。
    const chapterOnly = fs.readFileSync(path.join(out, "blog/category-java.html"), "utf8");
    assert.doesNotMatch(chapterOnly, /这个分类还没有文章|data-post-row/);
    assert.match(chapterOnly, /href="\.\.\/java-guide\/chapter-01\.html"/);
    assert.match(chapterOnly, /<main[^]*?href="\.\.\/index\.html#categories"/);
  } finally {
    // 即使断言失败也回收本次测试创建的临时站点。
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("原文 HTML 保留页面结构并继续收录在博客", async () => {
  const { dir, guide } = fixture();
  try {
    const out = path.join(dir, "out");
    const sourceDir = path.join(dir, "src", "blog");
    const sourcePage = path.join(sourceDir, "post-a.html");
    const original = '<!doctype html><title>原文</title><article style="color: red">保留原文排版</article>';
    fs.mkdirSync(sourceDir, { recursive: true });
    fs.writeFileSync(sourcePage, original);
    await buildBlog(dir, guide, out);
    // 静态文章的页面本体由源 HTML 提供，标题和链接仍从文章元数据生成。
    assert.equal(fs.readFileSync(path.join(out, "blog", "post-a.html"), "utf8"), original);
    assert.match(fs.readFileSync(path.join(out, "blog/index.html"), "utf8"), /href="\.\/post-a\.html">第一篇<\/a>/);
    // 同名符号链接不读入文章页，避免将源码目录外的文件写入站点。
    const outside = path.join(dir, "outside.html");
    fs.renameSync(sourcePage, outside);
    fs.symlinkSync(outside, sourcePage);
    await buildBlog(dir, guide, out);
    assert.match(fs.readFileSync(path.join(out, "blog", "post-a.html"), "utf8"), /正文段落/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("章节越界、未知分类或缺少博客内容时构建失败", async () => {
  const outOfRange = fixture();
  try {
    // 保留 notes 分类，让校验走到章节越界分支而不是文章分类分支。
    fs.writeFileSync(path.join(outOfRange.dir, "content", "blog", "categories.json"), JSON.stringify([
      { id: "java", name: "Java", description: "d", chapters: [99] },
      { id: "notes", name: "随笔", description: "d", chapters: [] }
    ]));
    await assert.rejects(() => buildBlog(outOfRange.dir, outOfRange.guide, path.join(outOfRange.dir, "out")), /不存在的知识库章节/);
  } finally {
    fs.rmSync(outOfRange.dir, { recursive: true, force: true });
  }
  const unknown = fixture();
  try {
    fs.writeFileSync(path.join(unknown.dir, "content", "blog", "post-a", "index.md"), "---\ntitle: 标题\ndate: 2026-01-01\ncategory: nope\n---\n\n正文\n");
    await assert.rejects(() => buildBlog(unknown.dir, unknown.guide, path.join(unknown.dir, "out")), /文章分类不存在/);
  } finally {
    fs.rmSync(unknown.dir, { recursive: true, force: true });
  }
  const duplicate = fixture();
  try {
    fs.writeFileSync(path.join(duplicate.dir, "content", "blog", "categories.json"), JSON.stringify([
      { id: "java", name: "Java", description: "d", chapters: [1] },
      { id: "notes", name: "随笔", description: "d", chapters: [1] }
    ]));
    await assert.rejects(() => buildBlog(duplicate.dir, duplicate.guide, path.join(duplicate.dir, "out")), /同时属于分类/);
  } finally {
    fs.rmSync(duplicate.dir, { recursive: true, force: true });
  }
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), "hello-xhxy-blog-empty-"));
  try {
    await assert.rejects(() => buildBlog(empty, null, path.join(empty, "out")), /缺少 content\/blog/);
  } finally {
    fs.rmSync(empty, { recursive: true, force: true });
  }
});
