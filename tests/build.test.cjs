const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { dirname, join } = require("node:path");
const { tmpdir } = require("node:os");
const { buildSite } = require("../scripts/build.cjs");

// 在隔离目录中使用真实 HTML 文章构建整站，确保两级分类、博客页面和文章附件一起发布或一起回滚。
test("统一构建隔离博客资源、清理旧产物，失败不覆盖已有站点", async () => {
  // 每次运行均使用独立根目录，后续删除文章和模拟路径冲突不会触及项目中的实际站点。
  const root = fs.mkdtempSync(join(tmpdir(), "hello-xhxy-build-"));
  const output = join(root, "dist");
  const blog = join(root, "content/blog");
  // 源文件分属同一个一级分类的两个专题，输出地址只由最后一层文章名确定。
  const folders = { first: "java/java-basics/first", second: "java/jvm/second" };
  const source = join(blog, folders.first, "index.html");
  // 读取指定的已发布文件，供首次构建、重建和失败后的内容比对共用。
  const read = name => fs.readFileSync(join(output, name), "utf8");
  try {
    // 注释不再包含分类，同名图片和附件由各自文章目录隔离。
    const metadata = "<!--\ntitle: 第一篇\ndate: 2026-10-24\n-->\n";
    const articles = {
      "categories.json": JSON.stringify([{ id: "java", name: "Java", children: [{ id: "java-basics", name: "语言基础" }, { id: "jvm", name: "虚拟机" }] }]),
      [folders.first + "/index.html"]: metadata + `<h2 id="local-anchor">示例</h2>
<p>第一篇正文。</p>
<img src="./images/diagram.png?theme=dark#layer" alt="第一张图">
<a href="./files/demo.txt?download=1#sample">第一份附件</a>
<a href="https://example.com/a?q=1#x">站外</a>
<a href="#local-anchor">原锚点</a>`,
      [folders.second + "/index.html"]: `<!--
title: 第二篇
date: 2026-10-23
-->
<p>第二篇正文。</p>
<img src="./images/diagram.png" alt="第二张图">
<a href="./files/demo.txt">第二份附件</a>`
    };
    // 只需验证资源按原文复制，不依赖特定图片解码器或浏览器。
    for (const [slug, folder] of Object.entries(folders)) {
      articles[folder + "/images/diagram.png"] = "图片 " + slug;
      articles[folder + "/files/demo.txt"] = "附件 " + slug;
      articles[folder + "/.DS_Store"] = "不发布";
    }
    // 首页由博客构建器生成，静态源码只提供资源和 Pages 所需标记。
    const staticFiles = { ".nojekyll": "", "assets/site.css": "body { color: #222; }" };
    // 将全部夹具写到各自的源码根目录，排他创建以免两个夹具误用同一个路径。
    for (const [directory, files] of [[blog, articles], [join(root, "src"), staticFiles]]) {
      // 先创建每个文件的父目录，确保真实文章的嵌套资源结构完整。
      for (const [name, content] of Object.entries(files)) {
        const file = join(directory, name);
        fs.mkdirSync(dirname(file), { recursive: true });
        fs.writeFileSync(file, content, { flag: "wx" });
      }
    }
    // 越界目标真实存在，失败必须来自目录边界校验，不能靠文件缺失碰巧通过。
    const outside = join(root, "content/outside.png");
    fs.writeFileSync(outside, "文章目录外的图片", { flag: "wx" });

    // 第一次完整构建不得更改静态源码或文章输入，样式和发布标记原样复制。
    await buildSite(root);
    for (const [name, content] of Object.entries(staticFiles)) {
      assert.equal(read(name), content, name);
      assert.equal(fs.readFileSync(join(root, "src", name), "utf8"), content, name);
    }
    // 包括分类配置在内的所有文章源文件均需保留原貌。
    for (const [name, content] of Object.entries(articles)) {
      assert.equal(fs.readFileSync(join(blog, name), "utf8"), content, name);
    }
    // 首页只链接分类，具体文章从分类页或归档打开，任何生成页面都不得回写 src。
    assert.equal(fs.existsSync(join(root, "src/blog")), false);
    assert.equal(fs.existsSync(join(output, "java-guide")), false);
    assert.match(read("index.html"), /href="\.\/blog\/category-java\.html"/);
    assert.doesNotMatch(read("index.html"), /第一篇|第二篇|first\.html|second\.html/);
    const category = read("blog/category-java.html");
    const archive = read("blog/index.html");
    // 一级分类详情页汇总公开文章，切换二级分类时列表必须严格按源目录隔离。
    assert.match(category, /<p>2 篇文章<\/p>/);
    assert.match(read("blog/category-java-basics.html"), /href="\.\/first\.html"/);
    assert.doesNotMatch(read("blog/category-java-basics.html"), /href="\.\/second\.html"/);
    assert.match(read("blog/category-jvm.html"), /href="\.\/second\.html"/);
    assert.doesNotMatch(read("blog/category-jvm.html"), /href="\.\/first\.html"/);

    // 图片和附件统一改写到文章专属路径，保留查询参数、片段和各自对应的文件内容。
    for (const [slug, folder] of Object.entries(folders)) {
      const html = read("blog/" + slug + ".html");
      const directory = "assets/articles/blog/" + slug;
      assert.ok(category.includes('href="./' + slug + '.html"'), slug);
      assert.ok(archive.includes('href="./' + slug + '.html"'), slug);
      assert.ok(html.includes('src="../' + directory + '/images/diagram.png' + (slug === "first" ? "?theme=dark#layer" : "") + '"'), slug);
      assert.ok(html.includes('href="../' + directory + '/files/demo.txt' + (slug === "first" ? "?download=1#sample" : "") + '"'), slug);
      // 同名资源按所属文章逐一比对，禁止只复制最后处理的一份文件。
      for (const name of ["images/diagram.png", "files/demo.txt"]) {
        assert.equal(read(directory + "/" + name), articles[folder + "/" + name], slug + "/" + name);
      }
      // HTML 维护源和系统元数据都不能作为附件直接公开。
      assert.equal(fs.existsSync(join(output, directory, "index.html")), false);
      assert.equal(fs.existsSync(join(output, directory, ".DS_Store")), false);
    }
    // 普通 HTML、站外链接和页内锚点都应保留，不能误判为本地附件。
    const firstPage = read("blog/first.html");
    assert.ok(firstPage.includes("<p>第一篇正文。</p>"));
    assert.ok(firstPage.includes('href="https://example.com/a?q=1#x"'));
    assert.ok(firstPage.includes('<a href="#local-anchor">原锚点</a>'));

    // 删除整个二级目录以模拟暂时无文章的分类，旧正文和资源应清理但分类页仍可打开。
    fs.writeFileSync(join(output, "stale.txt"), "旧产物", { flag: "wx" });
    fs.rmSync(join(blog, "java/jvm"), { recursive: true });
    await buildSite(root);
    assert.equal(fs.existsSync(join(output, "stale.txt")), false);
    assert.equal(fs.existsSync(join(output, "blog/second.html")), false);
    assert.equal(fs.existsSync(join(output, "assets/articles/blog/second")), false);
    assert.doesNotMatch(read("blog/category-java.html"), /second\.html/);
    assert.match(read("blog/category-jvm.html"), /这个分类还没有文章/);
    // 删除专题后仍应更新一级分类页的统计，首页分类区无需显示该数字。
    assert.match(read("blog/category-java.html"), /<p>1 篇文章<\/p>/);

    // 记录重建成功后的页面，下面的失败用例必须保留同一版本的首页、文章及附件。
    const previous = read("blog/first.html");
    const home = read("index.html");
    const valid = articles[folders.first + "/index.html"];
    // 空正文、越界图片和缺失附件分别触发不同的检查，避免某一种错误掩盖其他失效的校验。
    for (const [invalid, message] of [
      [metadata + " \n", /正文/],
      [valid + '<img src="../../../../outside.png" alt="越界图片">', /资源路径越界/],
      [valid + '<a href="./files/missing.txt">缺失附件</a>', /ENOENT/]
    ]) {
      fs.writeFileSync(source, invalid);
      await assert.rejects(buildSite(root), message);
      assert.equal(read("blog/first.html"), previous);
      assert.equal(read("index.html"), home);
      assert.equal(read("assets/articles/blog/first/files/demo.txt"), articles[folders.first + "/files/demo.txt"]);
    }

    // 未被正文引用的附件也不能经符号链接引入文章目录外的文件。
    fs.writeFileSync(source, valid);
    const linkedResource = join(blog, folders.first, "images/linked.png");
    fs.symlinkSync(outside, linkedResource);
    await assert.rejects(buildSite(root), /符号链接/);
    assert.equal(read("blog/first.html"), previous);
    assert.equal(fs.existsSync(join(output, "assets/articles/blog/first/images/linked.png")), false);
    fs.unlinkSync(linkedResource);

    // 若 dist 是普通文件，构建必须拒绝覆盖并原样保留冲突文件。
    fs.rmSync(output, { recursive: true });
    fs.writeFileSync(output, "保留冲突文件", { flag: "wx" });
    await assert.rejects(buildSite(root));
    assert.equal(fs.readFileSync(output, "utf8"), "保留冲突文件");
  } finally {
    // 即使有断言失败，也只删除本次创建的独立临时目录。
    fs.rmSync(root, { recursive: true, force: true });
  }
});
