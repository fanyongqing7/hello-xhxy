const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
// 从设计预览的真实配置读取主题，检查链接时以已生成的博客分类页为准。
const { guideSubjects, guideResources } = require("../src/assets/catalog.js");

// 预览允许多个搜索入口共用同一个博客分类，但每个入口和主题仍须有独立标识。
test("设计预览的主题与入口 ID 唯一，目录链接指向已构建的博客分类", () => {
  // 分类页位于 dist/blog，核对实际页面可以发现拼写错误和已删除的分类。
  const output = join(__dirname, "../dist");
  const subjects = new Set();
  const resources = new Set();
  // 用集合去重，防止同名主题导致筛选结果混入其他主题。
  for (const subject of guideSubjects) subjects.add(subject.id);
  assert.equal(subjects.size, guideSubjects.length);
  // 只接受以站点根目录为基准的博客分类路径，避免意外跳转到外站或已移除的章节。
  for (const resource of guideResources) {
    resources.add(resource.id);
    assert.ok(subjects.has(resource.subjectId));
    assert.ok(resource.title && resource.description && resource.tags.length);
    assert.match(resource.href, /^blog\/category-[a-z][a-z\d-]*\.html$/);
    assert.match(readFileSync(join(output, resource.href), "utf8"), /<h1\b/, resource.href);
  }
  assert.equal(resources.size, guideResources.length);

  // 无脚本时浏览器使用预览 HTML 中的相对链接，两个主题均应能直接进入分类页。
  for (const design of ["a", "b", "c"]) {
    const page = readFileSync(join(output, "designs", design + ".html"), "utf8");
    assert.doesNotMatch(page, /java-guide|JavaGuide|知识库/, design);
    assert.match(page, /href="\.\.\/blog\/category-java\.html"/, design);
    assert.match(page, /href="\.\.\/blog\/category-ai\.html"/, design);
  }
});
