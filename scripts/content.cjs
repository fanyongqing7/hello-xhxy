const fs = require("node:fs");
const path = require("node:path");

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

// 只复制文章内的附件；正文由博客构建器独立处理，系统元数据和符号链接均不进入产物。
function copyResources(root, parts, output) {
  for (const { file } of parts) {
    const directory = path.dirname(path.join(root, file));
    for (const name of fs.readdirSync(directory).filter(name => name !== "index.html" && name !== "index.md" && name !== ".DS_Store")) {
      fs.cpSync(path.join(directory, name), path.join(output, "assets/articles", path.dirname(file), name), { recursive: true, filter: source => {
        if (path.basename(source) === ".DS_Store") return false;
        if (fs.lstatSync(source).isSymbolicLink()) throw new Error("文章资源不允许符号链接：" + source);
        return true;
      } });
    }
  }
}

module.exports = { resourceHref, copyResources };
