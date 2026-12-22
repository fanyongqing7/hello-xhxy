const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { execFileSync, spawnSync } = require("node:child_process");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { selectSiteEntries, createSiteTree } = require("../scripts/publish-pages.cjs");

// 旧目录即使存在也不能进入发布树，博客和设计预览则是必须同时保留的发布内容。
test("只发布 dist 的完整静态目录", () => {
  // 模拟历史产物混入的 dist 根目录，检查筛选逻辑是否严格遵守白名单。
  const names = [".nojekyll", "404.html", "index.html", "assets", "blog", "designs", "feed.xml", "java-guide", "sitemap.xml", "scripts", "tests", "package.json", "other-project"];
  // 按 Git ls-tree 的格式为每个条目生成占位记录。
  const tree = names.map(name => "100644 blob " + "a".repeat(40) + "\t" + name).join("\n");
  const output = selectSiteEntries(tree);
  // 保留八个公开条目，禁止旧目录、工具和其他项目进入站点。
  assert.equal(output.trim().split("\n").length, 8);
  assert.match(output, /\tblog$/m);
  assert.match(output, /\tdesigns$/m);
  assert.match(output, /\tfeed\.xml$/m);
  assert.match(output, /\tsitemap\.xml$/m);
  assert.doesNotMatch(output, /java-guide|scripts|tests|package\.json|other-project/);
  // 即使其他文件完整，缺少设计预览也必须中止发布。
  assert.throws(() => selectSiteEntries(tree.replace(/^.*\tdesigns$/m, "")), /缺少必需/);
  assert.throws(() => selectSiteEntries(""), /缺少必需/);
});

// 使用独立 Git 仓库验证真实发布树的白名单，同时保护用户暂存区。
test("从 dist 创建发布树，不夹带工具文件且不改变用户暂存区", () => {
  assert.equal(typeof createSiteTree, "function", "发布脚本必须导出 createSiteTree");
  const root = fs.mkdtempSync(join(tmpdir(), "hello-xhxy-publish-"));
  const git = args => execFileSync("git", args, { cwd: root, encoding: "utf8", timeout: 25000 });
  try {
    git(["init", "-q"]);
    fs.writeFileSync(join(root, "source.txt"), "用户暂存内容");
    git(["add", "source.txt"]);
    const staged = git(["ls-files", "--stage"]);
    // 模拟从干净的博客构建目录发布，确保没有旧目录时也能生成完整的 Git 树。
    const files = [".nojekyll", "404.html", "index.html", "assets/site.css", "blog/index.html", "blog/category-java.html", "designs/index.html", "feed.xml", "sitemap.xml", "tests/private.cjs"];
    for (const name of files) {
      fs.mkdirSync(join(root, "dist", name, ".."), { recursive: true });
      fs.writeFileSync(join(root, "dist", name), name);
    }
    const tree = createSiteTree(root);
    // 顶层目录与白名单一致，临时索引构建过程不得写入用户的暂存区。
    assert.deepEqual(git(["ls-tree", "--name-only", tree]).trim().split("\n"), [".nojekyll", "404.html", "assets", "blog", "designs", "feed.xml", "index.html", "sitemap.xml"]);
    assert.doesNotMatch(git(["ls-tree", "-r", "--name-only", tree]), /tests|source\.txt|private\.cjs/);
    assert.equal(git(["ls-files", "--stage"]), staged);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// 用构建替身稳定触发构建期间的编辑和提交；必须在任何远端操作前终止发布。
test("构建期间输入或 HEAD 改变时拒绝发布", () => {
  for (const commitChange of [false, true]) {
    const root = fs.mkdtempSync(join(tmpdir(), "hello-xhxy-publish-race-"));
    const git = args => execFileSync("git", args, { cwd: root, encoding: "utf8", timeout: 25000 });
    try {
      fs.mkdirSync(join(root, "src"));
      fs.mkdirSync(join(root, "scripts"));
      fs.writeFileSync(join(root, "src/index.html"), "已提交首页");
      fs.copyFileSync(join(__dirname, "../scripts/publish-pages.cjs"), join(root, "scripts/publish-pages.cjs"));
      fs.writeFileSync(join(root, "scripts/build.cjs"), 'exports.buildSite = async () => { require("node:fs").appendFileSync("src/index.html", "构建期间编辑");' + (commitChange ? ' require("node:child_process").execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-am", "during build"], { stdio: "ignore" });' : '') + ' };');
      git(["init", "-q"]);
      git(["add", "."]);
      git(["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture"]);
      assert.equal(git(["status", "--porcelain"]), "");
      const result = spawnSync(process.execPath, ["scripts/publish-pages.cjs"], { cwd: root, encoding: "utf8", timeout: 25000 });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /构建期间.*变化/, commitChange ? "提交改变 HEAD" : "未提交编辑");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

// 被忽略的源码内本地文件不会出现在 status 中，仍必须在构建和联网前拒绝。
test("源码内含被 Git 忽略的本地文件时拒绝发布", () => {
  // 依次模拟设计预览、公共资源和博客文章目录内被忽略的编辑器或依赖文件。
  for (const localFile of ["src/designs/.idea/workspace.xml", "src/assets/node_modules/local/index.js", "content/blog/article/.idea/workspace.xml"]) {
    const root = fs.mkdtempSync(join(tmpdir(), "hello-xhxy-publish-ignored-"));
    const git = args => execFileSync("git", args, { cwd: root, encoding: "utf8", timeout: 25000 });
    try {
      fs.mkdirSync(join(root, "scripts"));
      fs.writeFileSync(join(root, ".gitignore"), ".idea/\nnode_modules/\n");
      fs.copyFileSync(join(__dirname, "../scripts/publish-pages.cjs"), join(root, "scripts/publish-pages.cjs"));
      fs.writeFileSync(join(root, "scripts/build.cjs"), 'exports.buildSite = async () => { throw new Error("不应开始构建"); };');
      git(["init", "-q"]);
      git(["add", "."]);
      git(["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture"]);
      fs.mkdirSync(join(root, localFile, ".."), { recursive: true });
      fs.writeFileSync(join(root, localFile), "本地文件不应发布");
      assert.equal(git(["status", "--porcelain"]), "");
      const result = spawnSync(process.execPath, ["scripts/publish-pages.cjs"], { cwd: root, encoding: "utf8", timeout: 25000 });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /被忽略/, localFile);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});
