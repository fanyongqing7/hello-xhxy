const fs = require("node:fs");
const path = require("node:path");

// 清单只指定文章顺序；正文和附件均由各自的分类/文章目录维护。
function readGuide(manifestFile = path.resolve(__dirname, "../content/guide.json")) {
  const root = path.resolve(path.dirname(manifestFile));
  if (fs.lstatSync(root).isSymbolicLink()) throw new Error("内容目录不允许符号链接：" + root);
  const { files } = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  if (!Array.isArray(files) || !files.length) throw new Error("清单没有文章：" + manifestFile);
  const seen = new Set();
  const parts = files.map(file => {
    if (typeof file !== "string" || !/^[^./\\][^/\\]*\/[^./\\][^/\\]*\/index\.md$/.test(file)) throw new Error("文章路径越界或格式错误：" + file);
    // 同时检查分类、文章目录与正文，防止外部目录用正文回链绕过最终路径校验。
    let current = root;
    for (const segment of file.split("/")) {
      current = path.join(current, segment);
      if (fs.lstatSync(current).isSymbolicLink()) throw new Error("文章路径不允许符号链接：" + file);
    }
    const absolute = fs.realpathSync(path.join(root, file));
    if (!absolute.startsWith(fs.realpathSync(root) + path.sep)) throw new Error("文章路径越界：" + file);
    if (seen.has(absolute)) throw new Error("重复文章：" + file);
    seen.add(absolute);
    return { file, source: fs.readFileSync(absolute, "utf8") };
  });
  return { source: parts.map(part => part.source).join(""), parts };
}

// 资源仅能来自当前文章目录，保留查询参数和锚点，避免同名图片在文章间互相覆盖。
function resourceHref(root, article, href) {
  if (!article || !href || /^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(href)) return href;
  const base = new URL("https://content.invalid/" + article.split("/").map(encodeURIComponent).join("/"));
  const url = new URL(href, base);
  const directory = path.resolve(root, path.dirname(article));
  const target = path.resolve(root, "." + decodeURIComponent(url.pathname));
  if (!target.startsWith(directory + path.sep)) throw new Error("资源路径越界：" + article + " -> " + href);
  const real = fs.realpathSync(target);
  if (!real.startsWith(fs.realpathSync(directory) + path.sep)) throw new Error("资源路径越界：" + article + " -> " + href);
  if (!fs.statSync(real).isFile() || target === path.resolve(root, article)) throw new Error("资源不是附件文件：" + article + " -> " + href);
  return "../assets/articles/" + path.relative(root, target).split(path.sep).map(encodeURIComponent).join("/") + url.search + url.hash;
}

// 只复制文章内的附件；Markdown 是维护源，系统元数据和符号链接均不进入产物。
function copyResources(root, parts, output) {
  for (const { file } of parts) {
    const directory = path.dirname(path.join(root, file));
    for (const name of fs.readdirSync(directory).filter(name => name !== "index.md" && name !== ".DS_Store")) {
      fs.cpSync(path.join(directory, name), path.join(output, "assets/articles", path.dirname(file), name), { recursive: true, filter: source => {
        if (path.basename(source) === ".DS_Store") return false;
        if (fs.lstatSync(source).isSymbolicLink()) throw new Error("文章资源不允许符号链接：" + source);
        return true;
      } });
    }
  }
}

module.exports = { readGuide, resourceHref, copyResources };
