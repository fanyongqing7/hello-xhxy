const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");

// 清单只决定文章顺序，读取不能替换换行、补分隔符或允许越界和重复文章。
test("文章清单原样按序读取，并拒绝空清单、重复、越界及缺失文章", () => {
  const entry = join(__dirname, "../scripts/content.cjs");
  assert.ok(fs.existsSync(entry), "缺少文章清单读取入口");
  const { readGuide } = require(entry);
  assert.equal(typeof readGuide, "function", "内容入口必须导出 readGuide");
  const root = fs.mkdtempSync(join(tmpdir(), "hello-xhxy-content-"));
  try {
    const manifest = join(root, "guide.json");
    const parts = [{ file: "ai/second/index.md", source: "## 后一章\r\n\r\n**Q：第二题？**\r\nA：第二答案。\r\n\r\n" }, { file: "java/first/index.md", source: "## 前一章\n\n**Q：第一题？**\nA：第一答案。" }];
    for (const part of parts) {
      fs.mkdirSync(join(root, part.file, ".."), { recursive: true });
      fs.writeFileSync(join(root, part.file), part.source);
    }
    fs.writeFileSync(manifest, JSON.stringify({ files: parts.map(part => part.file) }));
    assert.deepEqual(readGuide(manifest), { source: parts.map(part => part.source).join(""), parts });
    for (const [files, message] of [
      [[], /清单没有文章/],
      [[parts[0].file, parts[0].file], /重复文章/],
      [["../outside/index.md"], /文章路径越界或格式错误/],
      [["java/first/deeper/index.md"], /文章路径越界或格式错误/],
      [["java/index.md"], /文章路径越界或格式错误/],
      [["java/first/article.md"], /文章路径越界或格式错误/],
      [["java/missing/index.md"], /ENOENT|文章不存在/]
    ]) {
      fs.writeFileSync(manifest, JSON.stringify({ files }));
      assert.throws(() => readGuide(manifest), message);
    }
    for (const part of parts) assert.equal(fs.readFileSync(join(root, part.file), "utf8"), part.source);
    // 文章目录指向外部、index.md 再指回合法正文，不能借此导入外部附件。
    const external = fs.mkdtempSync(join(tmpdir(), "hello-xhxy-outside-"));
    try {
      fs.symlinkSync(join(root, parts[0].file), join(external, "index.md"));
      fs.writeFileSync(join(external, "private.txt"), "不应作为文章附件发布");
      fs.symlinkSync(external, join(root, "java/linked"), "dir");
      fs.writeFileSync(manifest, JSON.stringify({ files: ["java/linked/index.md"] }));
      assert.throws(() => readGuide(manifest), /符号链接/);
    } finally {
      fs.rmSync(external, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// 直接按清单逐篇核对正文与题量；新增文章无需修改固定总题数。
test("真实文章按清单顺序完整合并，保留各篇问答", () => {
  const entry = join(__dirname, "../scripts/content.cjs");
  assert.ok(fs.existsSync(entry), "缺少文章清单读取入口");
  const { readGuide } = require(entry);
  const directory = join(__dirname, "../content");
  const { files } = JSON.parse(fs.readFileSync(join(directory, "guide.json"), "utf8"));
  const parts = files.map(file => ({ file, source: fs.readFileSync(join(directory, file), "utf8") }));
  const expectedQuestions = parts.reduce((sum, part) => sum + (part.source.match(/^\*\*Q[：:]/gm) || []).length, 0);
  assert.ok(expectedQuestions > 0);
  assert.deepEqual(readGuide(), { source: parts.map(part => part.source).join(""), parts });
});
