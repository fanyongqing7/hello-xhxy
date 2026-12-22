const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");

// 真实临时目录验证多篇文章、同名资源隔离、重建清理与失败保留上一版站点。
test("统一构建隔离源码、清理旧产物，失败不覆盖已有站点", async () => {
  const entry = join(__dirname, "../scripts/build.cjs");
  assert.ok(fs.existsSync(entry), "缺少统一构建入口");
  const { buildSite } = require(entry);
  assert.equal(typeof buildSite, "function", "统一构建入口必须导出 buildSite");
  const root = fs.mkdtempSync(join(tmpdir(), "hello-xhxy-build-"));
  try {
    const manifest = join(root, "content/guide.json");
    const files = ["java/first/index.md", "ai/second/index.md"];
    const articles = [
      "# 指南\n\n![概览图](images/diagram.svg)\n\n## 第一章\n\n**Q：第一题？**\nA：第一答案。\n\n![第一张图](images/diagram.svg?theme=dark#layer)\n\n[第一份附件](files/demo.txt?download=1#sample)\n\n[站外](https://example.com/a?q=1#x)\n\n[原锚点](#local-anchor)\n\n",
      "## 第二章\n\n**Q：第二题？**\nA：第二答案。\n\n![第二张图](images/diagram.svg)\n\n[第二份附件](files/demo.txt)\n\n"
    ];
    const source = join(root, "content", files[0]);
    const articleFiles = {};
    for (let i = 0; i < files.length; i++) {
      const directory = files[i].slice(0, -"index.md".length);
      Object.assign(articleFiles, { [files[i]]: articles[i], [directory + "images/diagram.svg"]: '<svg><title>article-' + i + '</title></svg>', [directory + "files/demo.txt"]: "文章附件 " + i, [directory + ".DS_Store"]: "不发布" });
    }
    const staticFiles = { "index.html": "<h1>首页</h1>", ".nojekyll": "", "assets/site.css": "body { color: #222; }", "designs/index.html": "<h1>预览</h1>" };
    fs.mkdirSync(join(root, "content"), { recursive: true });
    fs.writeFileSync(manifest, JSON.stringify({ files }));
    for (const [name, content] of Object.entries(articleFiles)) {
      fs.mkdirSync(join(root, "content", name, ".."), { recursive: true });
      fs.writeFileSync(join(root, "content", name), content);
    }
    // 越界目标真实存在，失败必须来自文章边界校验，不能靠文件缺失碰巧通过。
    fs.writeFileSync(join(root, "content/java/outside.txt"), "其他文章资源");
    for (const [name, content] of Object.entries(staticFiles)) {
      fs.mkdirSync(join(root, "src", name, ".."), { recursive: true });
      fs.writeFileSync(join(root, "src", name), content);
    }
    await buildSite(root);
    for (const [name, content] of Object.entries(staticFiles)) {
      assert.equal(fs.readFileSync(join(root, "dist", name), "utf8"), content, name);
      assert.equal(fs.readFileSync(join(root, "src", name), "utf8"), content, name);
    }
    for (const [name, content] of Object.entries(articleFiles)) assert.equal(fs.readFileSync(join(root, "content", name), "utf8"), content, name);
    assert.deepEqual(JSON.parse(fs.readFileSync(manifest, "utf8")), { files });
    assert.equal(fs.existsSync(join(root, "src/java-guide")), false);
    assert.match(fs.readFileSync(join(root, "dist/java-guide/index.html"), "utf8"), /chapter-02\.html/);
    assert.match(fs.readFileSync(join(root, "dist/java-guide/chapter-01.html"), "utf8"), /第一答案/);
    assert.ok(fs.existsSync(join(root, "dist/java-guide/chapter-02.html")));
    assert.ok(fs.existsSync(join(root, "dist/java-guide/routes.js")));
    // 概览在所有章节之后展示，图片仍必须使用原文章的资源上下文。
    assert.match(fs.readFileSync(join(root, "dist/java-guide/index.html"), "utf8"), /src="\.\.\/assets\/articles\/java\/first\/images\/diagram\.svg"/);

    // 同名图片和附件按分类/文章隔离发布，query/hash 保留且 Markdown 不进入资源目录。
    for (const [i, directory] of ["java/first", "ai/second"].entries()) {
      const html = fs.readFileSync(join(root, "dist/java-guide/chapter-0" + (i + 1) + ".html"), "utf8");
      assert.ok(html.includes('src="../assets/articles/' + directory + '/images/diagram.svg' + (i === 0 ? '?theme=dark#layer' : '') + '"'));
      assert.ok(html.includes('href="../assets/articles/' + directory + '/files/demo.txt' + (i === 0 ? '?download=1#sample' : '') + '"'));
      for (const name of ["images/diagram.svg", "files/demo.txt"]) assert.equal(fs.readFileSync(join(root, "dist/assets/articles", directory, name), "utf8"), articleFiles[directory + "/" + name]);
      assert.equal(fs.existsSync(join(root, "dist/assets/articles", directory, "index.md")), false);
      assert.equal(fs.existsSync(join(root, "dist/assets/articles", directory, ".DS_Store")), false);
    }
    const firstPage = fs.readFileSync(join(root, "dist/java-guide/chapter-01.html"), "utf8");
    assert.ok(firstPage.includes('href="https://example.com/a?q=1#x"'));
    assert.ok(firstPage.includes('href="#local-anchor"'));

    // 章节缩减与额外遗留文件都必须从新的发布目录消失。
    fs.writeFileSync(join(root, "dist/stale.txt"), "旧产物");
    fs.writeFileSync(manifest, JSON.stringify({ files: [files[0]] }));
    await buildSite(root);
    assert.equal(fs.existsSync(join(root, "dist/stale.txt")), false);
    assert.equal(fs.existsSync(join(root, "dist/java-guide/chapter-02.html")), false);
    assert.equal(fs.existsSync(join(root, "dist/assets/articles/ai/second")), false);
    const previous = fs.readFileSync(join(root, "dist/java-guide/chapter-01.html"), "utf8");
    // 文档与资源校验失败都不得替换已发布的完整目录。
    for (const [invalid, message] of [["## 章节\n\n**Q：无答案？**", /缺少答案/], ["", /没有问答/], [articles[0] + "[越界附件](../outside.txt)\n", /资源路径越界/], [articles[0] + "[缺失附件](files/missing.txt)\n", /ENOENT/]]) {
      fs.writeFileSync(source, invalid);
      await assert.rejects(buildSite(root), message);
      assert.equal(fs.readFileSync(join(root, "dist/java-guide/chapter-01.html"), "utf8"), previous);
      assert.equal(fs.readFileSync(join(root, "dist/index.html"), "utf8"), staticFiles["index.html"]);
    }

    // 未被正文引用的资源也不能用符号链接带入文章目录外的文件。
    fs.writeFileSync(source, articles[0]);
    const linkedResource = join(root, "content/java/first/files/linked.txt");
    fs.symlinkSync(join(root, "content/java/outside.txt"), linkedResource);
    await assert.rejects(buildSite(root), /符号链接/);
    assert.equal(fs.readFileSync(join(root, "dist/java-guide/chapter-01.html"), "utf8"), previous);
    fs.unlinkSync(linkedResource);

    // 同名普通文件不是可替换的构建目录，必须报错并保留文件内容。
    fs.rmSync(join(root, "dist"), { recursive: true });
    fs.writeFileSync(join(root, "dist"), "保留冲突文件");
    await assert.rejects(buildSite(root));
    assert.equal(fs.readFileSync(join(root, "dist"), "utf8"), "保留冲突文件");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
