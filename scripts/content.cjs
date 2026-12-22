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
  // 公开资源路径只使用全站唯一的文章名，目录层级变化不会让旧图片链接失效。
  const resource = path.relative(directory, target).split(path.sep).map(encodeURIComponent).join("/");
  return "../assets/articles/blog/" + path.basename(directory) + "/" + resource + url.search + url.hash;
}

// 只复制文章内的附件；正文由博客构建器独立处理，系统元数据和符号链接均不进入产物。
function copyResources(root, posts, output) {
  // 只遍历构建器已确认可发布的文章，草稿目录中的文件不会进入站点。
  for (const { file, slug } of posts) {
    const directory = path.dirname(path.join(root, file));
    for (const name of fs.readdirSync(directory)) {
      // 跳过正文、旧格式的入口和系统文件，防止收录信息作为附件公开。
      if (name === "index.html" || name === "index.md" || name === ".DS_Store") continue;
      // 与 resourceHref 的输出保持一致，复制到原有公开目录以兼容跨站引用。
      fs.cpSync(path.join(directory, name), path.join(output, "assets/articles/blog", slug, name), {
        recursive: true,
        // 递归校验附件下的子目录，未被正文引用的符号链接同样不能进入公开目录。
        filter: source => {
          if (path.basename(source) === ".DS_Store") return false;
          if (fs.lstatSync(source).isSymbolicLink()) throw new Error("文章资源不允许符号链接：" + source);
          return true;
        }
      });
    }
  }
}

module.exports = { resourceHref, copyResources };
