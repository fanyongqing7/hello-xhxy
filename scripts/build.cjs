const fs = require("node:fs");
const path = require("node:path");
const { buildGuide } = require("./build-guide.cjs");
const { buildBlog } = require("./build-blog.cjs");

// 只把人工静态源码和生成章节写入产物目录；失败时保留上一份完整站点。
async function buildSite(root = path.resolve(__dirname, "..")) {
  const output = path.join(root, "dist");
  if (fs.existsSync(output) && !fs.lstatSync(output).isDirectory()) throw new Error("dist 不是目录，拒绝覆盖：" + output);
  const staging = fs.mkdtempSync(path.join(root, ".dist-"));
  const next = path.join(staging, "next");
  const previous = path.join(staging, "previous");
  let replaced = false;
  try {
    fs.cpSync(path.join(root, "src"), next, { recursive: true, filter: source => path.basename(source) !== ".DS_Store" });
    // 内容按清单读取各分类下的独立文章，资源跟随文章一起构建。
    // 问答页先生成，博客首页与分类页需要引用章节标题、题量等结果。
    const guide = await buildGuide(path.join(root, "content", "guide.json"), path.join(next, "java-guide"));
    await buildBlog(root, guide, next);
    // 先保留旧目录；若最后一步替换失败，恢复旧站点，避免构建中断造成数据丢失。
    if (fs.existsSync(output)) fs.renameSync(output, previous);
    try { fs.renameSync(next, output); } catch (error) {
      if (fs.existsSync(previous)) fs.renameSync(previous, output);
      throw error;
    }
    replaced = true;
    console.log("Built complete site: dist/");
  } finally {
    // 回滚若也失败，保留 previous 所在临时目录以便人工恢复。
    if (replaced || !fs.existsSync(previous)) fs.rmSync(staging, { recursive: true, force: true });
  }
}

if (require.main === module) buildSite().catch(error => { console.error("build: " + error.message); process.exitCode = 1; });
module.exports = { buildSite };
