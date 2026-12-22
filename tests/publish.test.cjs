const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { execFileSync, spawnSync } = require("node:child_process");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { selectSiteEntries, createSiteTree } = require("../scripts/publish-pages.cjs");

// 发布树只包含正式博客必需的文件，旧预览和历史目录即使残留也不能进入站点。
test("只发布 dist 的完整静态目录", () => {
  // 模拟历史产物混入的 dist 根目录，检查筛选逻辑是否严格遵守白名单。
  const names = [".nojekyll", "404.html", "index.html", "assets", "blog", "designs", "feed.xml", "java-guide", "sitemap.xml", "scripts", "tests", "package.json", "other-project"];
  // 按 Git ls-tree 的格式为每个条目生成占位记录。
  const tree = names.map(name => "100644 blob " + "a".repeat(40) + "\t" + name).join("\n");
  const output = selectSiteEntries(tree);
  // 保留七个公开条目，单独检查错误页，防止清理预览时将其移出发布清单。
  assert.equal(output.trim().split("\n").length, 7);
  assert.match(output, /\t404\.html$/m);
  assert.match(output, /\tblog$/m);
  assert.match(output, /\tfeed\.xml$/m);
  assert.match(output, /\tsitemap\.xml$/m);
  assert.doesNotMatch(output, /designs|java-guide|scripts|tests|package\.json|other-project/);
  // 缺少 404 页时仍须停止发布，不能以其他历史文件凑足条目数。
  assert.throws(() => selectSiteEntries(tree.replace(/^.*\t404\.html$/m, "")), /缺少必需/);
  assert.throws(() => selectSiteEntries(""), /缺少必需/);
});

// 使用独立 Git 仓库验证真实发布树的白名单，同时保护用户暂存区。
test("从 dist 创建发布树，不夹带工具文件且不改变用户暂存区", () => {
  assert.equal(typeof createSiteTree, "function", "发布脚本必须导出 createSiteTree");
  const root = fs.mkdtempSync(join(tmpdir(), "hello-xhxy-publish-"));
  // 每条命令都限定在临时仓库内，避免测试修改项目的真实暂存区。
  const git = args => execFileSync("git", args, { cwd: root, encoding: "utf8", timeout: 25000 });
  try {
    // 预先暂存一份非站点源码，在两次创建发布树后检查暂存记录是否保持不变。
    git(["init", "-q"]);
    fs.writeFileSync(join(root, "source.txt"), "用户暂存内容");
    git(["add", "source.txt"]);
    const staged = git(["ls-files", "--stage"]);
    // 模拟从干净的博客构建目录发布，确保没有旧目录时也能生成完整的 Git 树。
    const files = [".nojekyll", "404.html", "index.html", "assets/blog.css", "blog/index.html", "blog/category-java.html", "feed.xml", "sitemap.xml", "tests/private.cjs"];
    // 按真实的静态目录层级写入测试文件，私有测试文件应由发布白名单过滤。
    for (const name of files) {
      fs.mkdirSync(join(root, "dist", name, ".."), { recursive: true });
      fs.writeFileSync(join(root, "dist", name), name);
    }
    const tree = createSiteTree(root);
    // 顶层目录与白名单一致，临时索引构建过程不得写入用户的暂存区。
    assert.deepEqual(git(["ls-tree", "--name-only", tree]).trim().split("\n"), [".nojekyll", "404.html", "assets", "blog", "feed.xml", "index.html", "sitemap.xml"]);
    assert.doesNotMatch(git(["ls-tree", "-r", "--name-only", tree]), /tests|source\.txt|private\.cjs/);
    // 模拟升级后残留的设计预览，重新收集发布文件后 Git 树对象必须完全相同。
    fs.mkdirSync(join(root, "dist/designs"));
    fs.writeFileSync(join(root, "dist/designs/index.html"), "过期的设计预览", { flag: "wx" });
    assert.equal(createSiteTree(root), tree);
    // 两次收集均只应使用临时索引，不改变原暂存区。
    assert.equal(git(["ls-files", "--stage"]), staged);
  } finally {
    // 无论检查结果如何，都只清理本用例独立创建的临时仓库。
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
  // 依次模拟静态源码根目录、公共资源和博客文章内被忽略的编辑器或依赖文件。
  for (const localFile of ["src/.idea/workspace.xml", "src/assets/node_modules/local/index.js", "content/blog/article/.idea/workspace.xml"]) {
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
