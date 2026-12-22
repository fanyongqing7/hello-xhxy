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
  // 同一一级分类下分别放置公开文章和草稿，分类关系只来自目录。
  const article = path.join(blog, "java/java-basics/post-a");
  const draft = path.join(blog, "java/jvm/post-b");
  const file = path.join(article, "index.html");
  fs.mkdirSync(path.join(article, "images"), { recursive: true });
  fs.mkdirSync(draft, { recursive: true });
  fs.writeFileSync(path.join(blog, "categories.json"), JSON.stringify([
    { id: "java", name: "Java", children: [{ id: "java-basics", name: "语言基础" }, { id: "jvm", name: "虚拟机" }] }
  ]));
  // 公开文章包含两级标题与本地图片，用于验证目录和附件路径。
  fs.writeFileSync(file, `<!--
title: 第一篇
date: 2026-10-24
summary: 一篇测试文章。
tags: [测试, 构建]
-->

<h2>小节一</h2>
<p>正文段落。</p>
<h3>更深一层</h3>
<img src="./images/a.png" alt="示意图">
<pre><code>console.log("ok");</code></pre>
`);
  // 只校验存在性与路径改写，不需要真实可解码的图片内容。
  fs.writeFileSync(path.join(article, "images/a.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  // 草稿参与目录合法性检查，不应计入任一层级的公开文章。
  fs.writeFileSync(path.join(draft, "index.html"), `<!--
title: 草稿
date: 2026-10-23
summary: 不应发布。
tags: [测试]
draft: true
-->

草稿正文。
`);
  return { dir, blog, file };
}

// 文章头只描述正文和发布信息，分类由读取目录时决定。
test("parsePost 校验文章信息并拆分正文", () => {
  // 移除分类后，标签、摘要和默认发布状态应保持原样。
  const { meta, body } = parsePost("<!--\ntitle: 标题\ndate: 2026-02-28\nsummary: 摘要\ntags: [A, B]\n-->\n\n正文", "x.html");
  assert.deepEqual(meta, { title: "标题", date: "2026-02-28", summary: "摘要", tags: ["A", "B"], draft: false });
  assert.match(body, /正文/);
  // 非法日期、草稿标记和重复标签应在解析阶段被拒绝。
  assert.throws(() => parsePost("没有文章信息", "x.html"), /文章信息/);
  assert.throws(() => parsePost("<!--\ntitle: t\ndate: 2026-02-30\n-->\n正文", "x.html"), /有效日期/);
  assert.throws(() => parsePost("<!--\ntitle: t\ndate: 2026-01-01\ndraft: yes\n-->\n正文", "x.html"), /draft/);
  assert.throws(() => parsePost("<!--\ntitle: t\ndate: 2026-01-01\ntags: [a, a]\n-->\n正文", "x.html"), /标签重复/);
  // 旧分类字段不得静默覆盖路径所指定的分类，其他未知字段也应保持严格校验。
  assert.throws(() => parsePost("<!--\ntitle: t\ndate: 2026-01-01\ncategory: notes\n-->\n正文", "x.html"), /category/);
  assert.throws(() => parsePost("<!--\ntitle: t\ndate: 2026-01-01\nunknown: x\n-->\n正文", "x.html"), /未知字段/);
});

// 两级分类都发布在同一目录中，检查正式清单的组织方式以及共享地址空间。
test("分类清单包含八个一级分类和 38 个二级分类，所有地址唯一", () => {
  const groups = readCategories(path.join(root, "content/blog/categories.json"));
  // 按清单顺序提取一级目录名，确保首页顺序没有意外改变。
  assert.deepEqual(groups.map(group => group.id), ["java", "frameworks", "database", "os-network", "architecture", "ai", "tools", "growth"]);
  // 逐组核对专题数，防止迁移时漏掉二级入口。
  assert.deepEqual(groups.map(group => group.children.length), [5, 4, 5, 4, 5, 5, 6, 4]);
  // 逐组汇总两级 ID，分类页都使用同一地址前缀，所以跨层级也不能同名。
  const ids = new Set();
  for (const group of groups) {
    ids.add(group.id);
    // 二级分类与一级共用去重集合，若出现重名则总数会少于预期。
    for (const child of group.children) ids.add(child.id);
  }
  assert.equal(ids.size, 8 + 38);
  // 保留常用专题的固定地址，避免仅数量正确但链接已失效。
  for (const id of ["java-basics", "jvm", "redis", "agent", "rag", "interview"]) assert(ids.has(id), id);
});

// 各层共用同一组静态地址，清单中的跨层与跨组冲突都必须在生成页面前报错。
test("拒绝重名分类、缺少二级分类和额外的第三级", () => {
  const { dir, blog } = fixture();
  // 保留原有 Java 分类作为对照，每轮只让新增的数据库分类违反一条约束。
  try {
    const manifest = path.join(blog, "categories.json");
    const groups = readCategories(manifest);
    // 依次复用一级和二级 ID，再模拟空组和向二级分类继续挂接子分类。
    for (const [children, expected] of [
      [[{ id: "java", name: "复用一级地址" }], /重复/],
      [[{ id: "jvm", name: "复用其他组的二级地址" }], /重复/],
      [[], /分类/],
      [[{ id: "redis", name: "Redis", children: [{ id: "cache", name: "缓存" }] }], /分类/]
    ]) {
      // 始终从原始清单创建测试输入，避免上轮错误配置使后续断言误通过。
      fs.writeFileSync(manifest, JSON.stringify([...groups, { id: "database", name: "数据库", children }]));
      // 重新读取临时清单，验证错误来自分类检查而非文章读取。
      assert.throws(() => readCategories(manifest), expected);
    }
  } finally {
    // 失败时一并清理非法清单与临时正文。
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// 技术方向只用于面试目录内的分组，不能覆盖文章分类或产生不存在的锚点。
test("普通文章不能指定面试方向，未知、空白和指向自身的方向都拒绝发布", async () => {
  const { dir, blog, file } = fixture();
  const out = path.join(dir, "out");
  // 在临时清单中补充面试分类，同时保留原有 Java 专题作为合法方向的对照。
  try {
    const manifest = path.join(blog, "categories.json");
    const groups = readCategories(manifest);
    groups.push({ id: "growth", name: "个人成长", children: [{ id: "interview", name: "面试" }] });
    fs.writeFileSync(manifest, JSON.stringify(groups));
    // 即使方向有效，普通文章也必须先移动目录才能进入面试分区。
    const source = "<!--\ntitle: 测试\ndate: 2026-01-01\ntopic: ";
    fs.writeFileSync(file, source + "jvm\n-->\n<p>正文</p>");
    await assert.rejects(buildBlog(dir, out), /topic.*post-a/);
    // 用同一篇文章覆盖非法方向、一级分类和综合区自引用，避免漏掉任何一种错误配置。
    const target = path.join(blog, "growth/interview/post-a");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.renameSync(path.dirname(file), target);
    for (const topic of ["", "missing", "java", "interview"]) {
      fs.writeFileSync(path.join(target, "index.html"), source + topic + "\n-->\n<p>正文</p>");
      await assert.rejects(buildBlog(dir, out), /topic.*post-a/);
    }
  } finally {
    // 无论断言结果如何都只清理本用例创建的临时目录。
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// 目录是正文归属的唯一来源。错误目录不能被静默跳过，地址冲突也不能靠写入顺序解决。
test("拒绝未知或错放的分类、重名文章以及归档和分类页地址冲突", async () => {
  const { dir, blog } = fixture();
  const out = path.join(dir, "out");
  // 声明独立的 Redis 分类，区分二级 ID 未定义和已定义但父级错误两种情况。
  try {
    const manifest = path.join(blog, "categories.json");
    const groups = readCategories(manifest);
    groups.push({ id: "database", name: "数据库", children: [{ id: "redis", name: "Redis" }] });
    fs.writeFileSync(manifest, JSON.stringify(groups));
    // 没有物理目录的一级分类仍应能生成可访问的空列表。
    await buildBlog(dir, out);
    assert.match(fs.readFileSync(path.join(out, "blog/category-database.html"), "utf8"), /这个分类还没有文章/);
    // 跨组文章与草稿也要预留唯一地址，否则未来发布时会覆盖现有页面。
    for (const [relative, expected] of [
      ["unknown/redis/post-c", /分类/], ["java/missing/post-c", /分类/],
      ["java/redis/post-c", /分类/], ["java/post-c", /分类/],
      ["database/redis/post-a", /重复/], ["java/java-basics/post-b", /重复/],
      ["java/jvm/index", /重复/], ["java/jvm/tags", /重复/], ["java/jvm/category-java", /重复/]
    ]) {
      // 记录递归创建的首个新目录，每轮仅清除此目录，避免上次遗留的无效父级影响下一轮。
      const article = path.join(blog, relative);
      const created = fs.mkdirSync(article, { recursive: true });
      fs.writeFileSync(path.join(article, "index.html"), "<!--\ntitle: 测试\ndate: 2026-01-01\n-->\n<p>正文</p>", { flag: "wx" });
      await assert.rejects(buildBlog(dir, out), expected, relative);
      fs.rmSync(created, { recursive: true });
    }
  } finally {
    // 保证用例异常退出时也只回收本次创建的独立站点。
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// 每个链接都指向完好的原始内容，确保构建失败源于链接本身，而非目标缺失。
test("清单、分类目录和文章目录都禁止符号链接", async () => {
  const { dir, blog } = fixture();
  // 在博客目录外暂存真实内容，每次只替换其中一层。
  try {
    const target = path.join(dir, "outside");
    for (const name of ["categories.json", "java", "java/java-basics", "java/java-basics/post-a"]) {
      // 将当前入口改为指向临时站点内的符号链接，核对拒绝原因后恢复原路径。
      const source = path.join(blog, name);
      fs.renameSync(source, target);
      fs.symlinkSync(target, source);
      await assert.rejects(buildBlog(dir, path.join(dir, "out")), /符号链接/, name);
      fs.unlinkSync(source);
      fs.renameSync(target, source);
    }
  } finally {
    // 若断言提前失败，也同时清除临时链接和它指向的文件。
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// 用同一篇公开文章核对首页、两个层级的列表、订阅以及最终资源路径。
test("构建博客首页、文章、分类、标签、RSS 与 sitemap", async () => {
  const { dir } = fixture();
  // 只在临时站点中执行生成器，便于核对输出与草稿的发布边界。
  try {
    const out = path.join(dir, "out");
    const result = await buildBlog(dir, out);
    assert.equal(result.posts.length, 1);
    // 按站点相对路径读取生成的文档，不依赖开发机上的 dist。
    const read = name => fs.readFileSync(path.join(out, name), "utf8");
    // 两级分类都须拥有独立静态页面，只有草稿的二级分类也必须能打开。
    for (const name of ["index.html", "blog/index.html", "blog/tags.html", "blog/category-java.html", "blog/category-java-basics.html", "blog/category-jvm.html", "blog/post-a.html", "feed.xml", "sitemap.xml"]) {
      assert(fs.existsSync(path.join(out, name)), "缺少产物：" + name);
    }
    // 草稿不生成页面，首页也不输出公开文章的标题、摘要或正文链接。
    assert(!fs.existsSync(path.join(out, "blog/post-b.html")));
    const home = read("index.html");
    assert.doesNotMatch(home, /第一篇|一篇测试文章|post-a\.html|草稿|post-b\.html|阅读全文|data-post-row/);
    // 菜单统计只包含公开文章，首页分类区的入口只展示名称，空专题也不附加数量或状态。
    assert.match(home, /1 篇文章 · 1 个一级分类 · 2 个二级分类/);
    const directory = home.match(/<section id="categories"[\s\S]*?<\/main>/)[0];
    assert.match(directory, /href="\.\/blog\/index\.html">全部文章 →<\/a>/);
    assert.doesNotMatch(directory, /class="category-count"|<small>|待更新/);
    assert.match(home, /class="category-card"[^>]*data-category="java"/);
    assert.match(home, /class="category-title"[^>]*href="\.\/blog\/category-java\.html"/);
    assert.match(home, /class="category-item"[^>]*data-category="java-basics"[^>]*href="\.\/blog\/category-java-basics\.html"/);
    assert.match(home, /class="category-item"[^>]*data-category="jvm"[^>]*href="\.\/blog\/category-jvm\.html"/);
    // 即使当前专题为空，也可切换到同一一级主题下有文章的专题。
    const empty = read("blog/category-jvm.html");
    assert.match(empty, /这个分类还没有文章/);
    assert.match(empty, /href="\.\/category-java-basics\.html"/);
    assert.doesNotMatch(empty, /第一篇|post-a\.html|草稿|post-b\.html/);
    // 归档与两级分类页都应有摘要和正文链接，不能把草稿引入任意一层。
    for (const name of ["blog/index.html", "blog/category-java.html", "blog/category-java-basics.html"]) {
      // 各列表相对于 blog 目录解析地址，不能保留原首页使用的 blog/ 前缀。
      const list = read(name);
      assert.match(list, /href="\.\/post-a\.html">第一篇<\/a>/);
      assert.match(list, /一篇测试文章。/);
      assert.doesNotMatch(list, /草稿|post-b\.html/);
    }
    // 正文页能直接返回两个层级的分类，原有标题锚点及图片地址不受目录迁移影响。
    const post = read("blog/post-a.html");
    assert.match(post, /href="\.\/category-java\.html"/);
    assert.match(post, /href="\.\/category-java-basics\.html"/);
    assert.match(post, /<h2 id="小节一">/);
    assert.match(post, /<h3 id="更深一层">/);
    assert.match(post, /href="#小节一"/);
    assert.match(post, /src="\.\.\/assets\/articles\/blog\/post-a\/images\/a\.png"/);
    assert(fs.existsSync(path.join(out, "assets/articles/blog/post-a/images/a.png")));
    // RSS 和站点地图继续使用扁平文章地址，不泄露分类目录或草稿。
    for (const name of ["feed.xml", "sitemap.xml"]) {
      const xml = read(name);
      assert.match(xml, /blog\/post-a\.html/);
      assert.doesNotMatch(xml, /草稿|post-b\.html/);
    }
    assert.match(read("sitemap.xml"), /blog\/category-java-basics\.html/);
    assert.match(read("blog/index.html"), /data-blog-search/);
    assert.doesNotMatch(read("blog/category-java.html") + home + read("sitemap.xml"), /java-guide|知识库/);
  } finally {
    // 避免测试成功或失败后留下含公开文章和草稿的临时文件。
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// 让正文标题与模板控件重名，同时检查空摘要、特殊字符和全草稿时的静态导航。
test("封面和菜单不占用正文目录锚点，摘要列表兼容空数据", async () => {
  const { dir, file } = fixture();
  const out = path.join(dir, "out");
  try {
    // 仅修改夹具内的公开文章，未提供摘要与标签时仍能从标题或阅读全文进入正文。
    const source = '<!--\ntitle: A & "B" <em>\ndate: 2026-10-24\n-->\n<h2>Top</h2>\n<h2>Site Menu</h2>\n';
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
    fs.writeFileSync(file, source.replace("-->", "draft: true\n-->"));
    await buildBlog(dir, out);
    const home = fs.readFileSync(path.join(out, "index.html"), "utf8");
    assert.match(home, /0 篇文章 · 1 个一级分类 · 2 个二级分类/);
    assert.doesNotMatch(home, /java-guide|知识库|data-post-row/);
    assert.match(fs.readFileSync(path.join(out, "blog/category-java.html"), "utf8"), /这个分类还没有文章/);
  } finally {
    // 即使断言失败也回收本次测试创建的临时站点。
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// 手工指定的旧链接应保留，整份网页、内联脚本和重复锚点不能静默覆盖模板。
test("博客只接受独立的正文片段，保护原有深链接和附件边界", async () => {
  const { dir, file } = fixture();
  const out = path.join(dir, "out");
  const header = "<!--\ntitle: 正文\ndate: 2026-01-01\n-->\n";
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
    // 不允许文档壳、脚本、越界资源和重名 ID 破坏同一份公共布局。
    for (const [body, expected] of [
      ["", /正文/], ["<body>重复页面</body>", /正文/], ["<script>alert(1)</script>", /正文/],
      ['<h2 id="top">冲突</h2>', /锚点/], ["<h2 id='top'>冲突</h2>", /锚点/],
      ['<img src="../outside.png">', /越界/]
    ]) {
      fs.writeFileSync(file, header + body);
      await assert.rejects(buildBlog(dir, out), expected);
    }
    // 即使链接指向真实有效的正文，也必须在读取文件前拒绝符号链接。
    fs.writeFileSync(file, header + "<p>正文</p>");
    fs.renameSync(file, path.join(dir, "outside.html"));
    await assert.rejects(buildBlog(dir, out), /缺少 index.html/);
    fs.symlinkSync(path.join(dir, "outside.html"), file);
    await assert.rejects(buildBlog(dir, out), /符号链接/);
  } finally {
    // 只删除本次测试创建的临时站点。
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
