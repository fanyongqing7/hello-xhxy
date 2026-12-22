const fs = require("node:fs");
const path = require("node:path");
const { resourceHref, copyResources } = require("./content.cjs");

// 站点固定部署在 GitHub Pages 的项目路径下；RSS、sitemap 和 canonical 需要绝对地址。
const SITE = "https://fanyongqing7.github.io/hello-xhxy/";
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SLUG_PATTERN = /^[a-z][a-z\d-]*$/;
const FIELDS = ["title", "date", "summary", "tags", "category", "draft"];

const escape = value => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const displayDate = date => {
  const [year, month, day] = date.split("-");
  return year + "年" + Number(month) + "月" + Number(day) + "日";
};
// RSS 的 pubDate 使用北京时间零点，保证同一篇内容的输出稳定可复现。
const rssDate = date => new Date(date + "T00:00:00+08:00").toUTCString();

// 标签以逗号分隔，兼容中英文逗号和方括号写法；竖线是列表数据的内部分隔符，不允许出现。
function parseTags(value, file) {
  const raw = String(value || "").trim();
  if (!raw) return [];
  const tags = raw.replace(/^\[|\]$/g, "").split(/[,，]/).map(tag => tag.trim()).filter(Boolean);
  const seen = new Set();
  for (const tag of tags) {
    if (tag.length > 24) throw new Error("标签过长（" + file + "）：" + tag);
    if (/[|#<>]/.test(tag)) throw new Error("标签包含非法字符（" + file + "）：" + tag);
    if (seen.has(tag)) throw new Error("标签重复（" + file + "）：" + tag);
    seen.add(tag);
  }
  return tags;
}

// 文件首条 HTML 注释保存收录信息，正文是由站点作者维护的 HTML 片段。
function parsePost(source, file) {
  // 开头的多行注释是唯一的信息区，支持两种换行符，防止把正文第一段当成收录信息。
  const match = /^<!--\r?\n([\s\S]*?)\r?\n-->[ \t]*\r?\n?/.exec(source);
  if (!match) throw new Error("缺少文章信息：" + file);
  // 逐行解析第一个冒号，标题和摘要中的后续冒号保留原样。
  const fields = Object.create(null);
  for (const line of match[1].split(/\r?\n/)) {
    // 无键名的行给出原文与文件路径，方便批量导入时定位格式错误。
    const item = /^([a-z]+):[ \t]*(.*)$/.exec(line);
    if (!item) throw new Error("文章信息格式错误（" + file + "）：" + line);
    const [, key, value] = item;
    // 拼错或重复的字段可能让草稿意外公开，因此拒绝静默覆盖。
    if (!FIELDS.includes(key)) throw new Error("文章信息未知字段 " + key + "（" + file + "）");
    if (key in fields) throw new Error("文章信息字段重复 " + key + "（" + file + "）");
    fields[key] = value.trim();
  }
  // 标题将用于封面与目录，日期控制归档排序和订阅时间，两者都必须明确给出。
  const title = fields.title;
  if (!title) throw new Error("文章信息缺少 title：" + file);
  const date = fields.date || "";
  if (!DATE_PATTERN.test(date)) throw new Error("文章信息中的 date 必须是 YYYY-MM-DD（" + file + "）");
  // 回读 ISO 日期，拒绝 2026-02-30 这类格式正确但不存在的日期。
  const stamp = Date.parse(date + "T00:00:00Z");
  if (Number.isNaN(stamp) || new Date(stamp).toISOString().slice(0, 10) !== date) throw new Error("文章信息中的 date 不是有效日期（" + file + "）：" + date);
  // 每篇文章必须归入一个主题。仅未填写草稿字段时默认公开，拒绝非布尔写法。
  const category = fields.category;
  if (!category) throw new Error("文章信息缺少 category：" + file);
  const draft = fields.draft === undefined ? "false" : fields.draft;
  if (draft !== "true" && draft !== "false") throw new Error("文章信息中的 draft 只能是 true 或 false（" + file + "）");
  // 标签与日期先完成校验，避免正文错误掩盖重复标签。
  const tags = parseTags(fields.tags, file);
  // 这是作者写作时的格式检查，只接受正文片段。外部 HTML 须先审核，不能依靠此处消毒。
  const body = source.slice(match[0].length).trim();
  if (!body || /<\/?(?:html|head|body|script|style|title|meta|link|iframe|object|base|h1)\b|<[^>]+\s(?:on\w+|style)\s*=/i.test(body)) {
    throw new Error("正文应为非空的 HTML 片段，不能含整页、主标题、样式或脚本：" + file);
  }
  return {
    meta: { title, date, summary: fields.summary || "", tags, category, draft: draft === "true" },
    body
  };
}

function readCategories(file) {
  if (!fs.existsSync(file)) throw new Error("缺少博客分类清单：" + file);
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(data) || !data.length) throw new Error("博客分类清单为空：" + file);
  const seen = new Set();
  return data.map(item => {
    if (!item || typeof item !== "object") throw new Error("分类格式错误：" + file);
    if (typeof item.id !== "string" || !SLUG_PATTERN.test(item.id)) throw new Error("分类 id 非法：" + String(item.id));
    if (seen.has(item.id)) throw new Error("分类 id 重复：" + item.id);
    seen.add(item.id);
    if (typeof item.name !== "string" || !item.name.trim()) throw new Error("分类缺少名称：" + item.id);
    if (typeof item.description !== "string" || !item.description.trim()) throw new Error("分类缺少说明：" + item.id);
    return { id: item.id, name: item.name.trim(), english: (item.english || item.name).trim(), description: item.description.trim() };
  });
}

// 只读取 content/blog 下的文章目录；categories.json 和系统元数据不参与扫描。
function readPosts(blogDir, categories) {
  const ids = new Set(categories.map(category => category.id));
  const posts = [];
  for (const entry of fs.readdirSync(blogDir).sort()) {
    if (entry === "categories.json" || entry === ".DS_Store") continue;
    const directory = path.join(blogDir, entry);
    const stat = fs.lstatSync(directory);
    if (stat.isSymbolicLink()) throw new Error("博客文章目录不允许符号链接：" + entry);
    if (!stat.isDirectory()) throw new Error("content/blog 下只允许文章目录和 categories.json：" + entry);
    if (!SLUG_PATTERN.test(entry)) throw new Error("文章目录名只允许小写字母、数字和连字符：" + entry);
    const source = path.join(directory, "index.html");
    if (!fs.existsSync(source)) throw new Error("文章缺少 index.html：" + entry);
    // 入口文件和文章目录一样不能通过符号链接读取仓库外的内容。
    if (fs.lstatSync(source).isSymbolicLink()) throw new Error("文章正文不允许符号链接：" + entry);
    const { meta, body } = parsePost(fs.readFileSync(source, "utf8"), "content/blog/" + entry + "/index.html");
    if (!ids.has(meta.category)) throw new Error("文章分类不存在（" + entry + "）：" + meta.category);
    posts.push({ slug: entry, file: "blog/" + entry + "/index.html", ...meta, body });
  }
  // 新文章在前，同一天按 slug 保证稳定顺序。
  posts.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
  return posts;
}

// 本地图片与附件从当前文章目录读取。保留跨文章地址、锚点、站点入口和外部链接。
function resolveResources(html, contentDir, file) {
  // 仅改写真实图片与链接标签中的路径，代码示例已经转义，不会触发文件读取。
  return html.replace(/(<(?:img|a)\b[^>]*?\s)(src|href)\s*=\s*(["'])(.*?)\3/gi, (match, prefix, attr, quote, href) => {
    // 普通 HTML 页面链接和订阅地址使用构建后的站内路径，附件必须通过路径边界检查。
    if (attr.toLowerCase() === "href" && /^(?:\.{1,2}\/)?(?:[\w-]+\.html|feed\.xml)(?:[?#]|$)/i.test(href)) return match;
    // 附件文件名按 URL 编码，保留查询参数和片段标识。
    const url = resourceHref(contentDir, file, href);
    return prefix + attr + "=" + quote + url + quote;
  });
}

// 保留导入文章的原始题号与深链接，缺少锚点的标题根据可读文字自动生成。
function attachHeadingIds(html, reservedIds) {
  // 每篇文章独立去重，前一篇的同名标题不会改变下一篇的链接。
  const toc = [];
  const used = new Set(reservedIds);
  // 属性前要求空白，避免将 data-id 当作真正的锚点。允许单引号、双引号及无引号写法。
  const idAttribute = /\sid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
  // 预留作者指定的锚点，重名会破坏旧书签，应在构建阶段明确报错。
  for (const [tag] of html.matchAll(/<[a-z][^>]*>/gi)) {
    // 没有 ID 的元素不占用目录锚点，空值和不能直接用于片段定位的字符则需要作者调整。
    const attr = idAttribute.exec(tag);
    if (!attr) continue;
    const id = attr[1] ?? attr[2] ?? attr[3];
    if (!id || /[\s%&]/.test(id)) throw new Error("正文锚点为空或包含特殊字符：" + id);
    // 在生成自动编号前锁定全部手写 ID，重复时中止构建，避免错误定位。
    if (used.has(id)) throw new Error("正文锚点重复或与模板冲突：" + id);
    used.add(id);
  }
  // 支持标题内的强调和行内代码，目录只保留纯文本。
  const output = html.replace(/<h([2-5])\b([^>]*)>([\s\S]*?)<\/h\1>/gi, (match, level, attrs, inner) => {
    // 目录只保留可读文字，锚点按原有规则规范化大小写、全角字符和空白。
    const text = inner.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    // 已有 ID 的标题直接加入目录，保持导入前的链接不变。
    const explicit = idAttribute.exec(attrs);
    if (explicit) {
      toc.push({ level: Number(level), text, id: explicit[1] ?? explicit[2] ?? explicit[3] });
      return match;
    }
    // 纯符号标题使用统一前缀，避免空锚点把读者送回页首。
    const base = text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s+/g, "-") || "section";
    // 和模板或上文重名时递增数字后缀，直到找到本页未使用的 ID。
    let id = base, suffix = 2;
    while (used.has(id)) id = base + "-" + suffix++;
    // 同时更新目录与正文，保证点击目录时只定位到该标题。
    used.add(id);
    toc.push({ level: Number(level), text, id });
    return "<h" + level + attrs + ' id="' + escape(id) + '">' + inner + "</h" + level + ">";
  });
  return { html: output, toc };
}

function tagCounts(posts) {
  const counts = new Map();
  for (const post of posts) for (const tag of post.tags) counts.set(tag, (counts.get(tag) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh"));
}

// 依据当前页面层级生成侧栏导航。显式写出 index.html，直接从磁盘打开时也能进入目标页。
function navItems(root, active) {
  // 分类导航定位到首页已有的分类目录，不额外生成汇总页。
  const links = [
    ["home", "index.html", "首页"], ["blog", "blog/index.html", "全部文章"],
    ["category", "index.html#categories", "文章分类"], ["tags", "blog/tags.html", "标签"],
    ["rss", "feed.xml", "订阅 RSS"]
  ];
  // 图标与导航使用同一组固定键，当前栏目额外提供读屏可识别的选中状态。
  return links.map(([key, href, label]) =>
    `<a href="${root + href}"${key === active ? ' aria-current="page"' : ""}><svg aria-hidden="true"><use href="#i-${key}"/></svg>${label}</a>`
  ).join("");
}

// 生成首页、文章页、分类页、标签页、RSS 和 sitemap；每篇文章的 HTML 同时提供收录信息和正文。
async function buildBlog(root = path.resolve(__dirname, ".."), directory = path.join(root, "dist")) {
  const blogDir = path.join(root, "content", "blog");
  // 保留纯静态站点夹具（没有博客内容），但正式仓库必须有博客或静态首页兜底。
  if (!fs.existsSync(blogDir)) {
    if (!fs.existsSync(path.join(root, "src", "index.html"))) throw new Error("缺少 content/blog，且没有静态首页 src/index.html");
    console.log("Skipped blog: content/blog 不存在");
    return null;
  }
  const contentDir = path.join(root, "content");
  const categories = readCategories(path.join(blogDir, "categories.json"));
  const allPosts = readPosts(blogDir, categories);
  const published = allPosts.filter(post => !post.draft);
  // 仅从本站模板读取固定 ID，新增菜单项或图标后无需手工维护保留名称。
  const template = fs.readFileSync(path.join(__dirname, "blog-template.html"), "utf8");
  const reservedIds = Array.from(template.matchAll(/\sid="([^"]+)"/g), match => match[1]);
  // 所有已发布文章都经过同一套模板，草稿的正文和附件不会进入产物。
  for (const post of published) {
    // 先验证附件，再补齐目录。阅读时间只统计正文内容，不包含 HTML 标签和链接地址。
    const html = resolveResources(post.body, contentDir, post.file);
    const rendered = attachHeadingIds(html, reservedIds);
    post.html = rendered.html;
    post.toc = rendered.toc;
    // 中文逐字、英文逐词统计，标记实体与空白不计入；不足一分钟的短文显示一分钟。
    const text = post.body.replace(/<[^>]+>|&(?:\w+|#\d+);/g, " ");
    const characters = (text.match(/[\u3400-\u9fff]/g) || []).length;
    const words = (text.match(/[A-Za-z0-9][A-Za-z0-9_-]*/g) || []).length;
    post.words = characters + words;
    post.minutes = Math.max(1, Math.round(characters / 400 + words / 200));
  }
  if (published.length) copyResources(contentDir, published.map(post => ({ file: post.file })), directory);

  const page = data => template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    if (!Object.hasOwn(data, key)) throw new Error("模板变量缺失：" + key);
    return data[key];
  });
  // 封面与正文由各页面分别生成，只有首页使用全屏高度。菜单统计只计入已发布的文章。
  const pageData = (rootPath, active, { title, description, canonical, ogType = "website", cover, body, scenery = "", extraHead = "" }) => ({
    pageTitle: escape(title), description: escape(description), canonical, ogType,
    scenery, cover, coverClass: active === "home" ? "cover-home" : ogType === "article" ? "cover-inner cover-post" : "cover-inner",
    stats: published.length + " 篇文章 · " + categories.length + " 个分类",
    root: rootPath, nav: navItems(rootPath, active), body, extraHead, year: String(new Date().getFullYear())
  });

  const categoryById = new Map(categories.map(category => [category.id, category]));
  // 只有归档和分类页输出具体文章，两者的正文、分类和标签链接均相对于 blog 目录。
  const postRows = items => items.map(post => {
    // 每篇文章的标题与“阅读全文”共用地址，搜索数据继续包含标题、可选摘要和全部标签。
    const href = "./" + post.slug + ".html";
    const search = [post.title, post.summary, ...post.tags].join(" ");
    // 元数据可能包含引号和特殊字符，标签分别按 URL 参数和可见文本的规则编码。
    const tags = post.tags.map(tag => `<a href="./index.html?tag=${encodeURIComponent(tag)}">${escape(tag)}</a>`).join(" / ");
    // 没有标签或摘要时省略对应部分，避免留下空图标或将维护注释当作摘要。
    return `<li class="post-row" data-post-row data-tags="${escape(post.tags.join("|"))}" data-search="${escape(search)}">
      <h2 class="post-title"><a href="${href}">${escape(post.title)}</a></h2>
      <div class="post-meta">
        <time datetime="${post.date}"><svg aria-hidden="true"><use href="#i-clock"/></svg>发表于 ${post.date}</time>
        <a href="./category-${post.category}.html"><svg aria-hidden="true"><use href="#i-category"/></svg>${escape(categoryById.get(post.category).name)}</a>
        ${tags ? '<span><svg aria-hidden="true"><use href="#i-tags"/></svg>' + tags + '</span>' : ""}
      </div>
      ${post.summary ? '<p class="post-summary">摘要：' + escape(post.summary) + '</p>' : ""}
      <a class="read-more" href="${href}" aria-label="阅读全文：${escape(post.title)}">阅读全文 »</a>
    </li>`;
  }).join("\n");
  const tagChips = tags => '<a class="tag-chip" data-tag="" href="./index.html">全部</a>' + tags.map(([tag, count]) => '<a class="tag-chip" data-tag="' + escape(tag) + '" href="?tag=' + encodeURIComponent(tag) + '">' + escape(tag) + '<span class="tag-count">' + count + "</span></a>").join("");

  // 首页只展示主题目录和汇总入口，不将单篇文章的标题、摘要或链接写入首页 HTML。
  const renderHome = () => {
    // 仅首页加载轮播插画，内页继续使用一张短封面。图片说明用于生成可访问的选图按钮。
    const scenery = `
    <div class="cover-scenes" aria-hidden="true">
      <img src="./assets/woodland.webp" alt="" data-name="林间溪流">
      <img src="./assets/sunset.webp" alt="" data-name="海湾落日">
      <img src="./assets/starlake.webp" alt="" data-name="雪山星湖">
    </div>
    <div class="scene-controls" role="group" aria-label="切换封面" hidden>
      <button class="scene-pause" aria-label="暂停背景动画"></button>
    </div>`;
    // 先输出完整寄语供无脚本访问，只有首页会轮播。下箭头与菜单共用分类锚点。
    const cover = `
      <h1>Hello xhxy</h1>
      <p class="cover-quote"><span>把问题想清楚，把答案写下来。</span></p>
      <a class="scroll-down" href="#categories" aria-label="浏览文章分类">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
      </a>`;
    // 按清单顺序展示全部分类，插画由稳定的分类 ID 选择，调整顺序不会错配。
    const directory = categories.map(category => {
      // 首页仅汇总各分类的已发布文章，空分类仍保留入口。
      const count = published.filter(post => post.category === category.id).length;
      // 整个分类只使用一个原生链接，分类名与说明按普通文本转义。
      return `<a class="category-card" data-category="${category.id}" href="./blog/category-${category.id}.html">
        <h3>${escape(category.name)}</h3>
        <span class="category-count">${count ? count + " 篇文章" : "待更新"}</span>
        <p>${escape(category.description)}</p>
      </a>`;
    }).join("");
    // 通过目录标题旁的归档链接浏览全部博文。
    const body = `
<section id="categories" aria-labelledby="category-title">
  <div class="category-heading">
    <h2 id="category-title">文章分类</h2>
    <a class="all-posts" href="./blog/index.html">全部文章（${published.length}） →</a>
  </div>
  <div class="category-grid">${directory}</div>
</section>`;
    // 保留原首页地址和供搜索引擎使用的站点简介。
    return page(pageData("./", "home", {
      title: "Hello xhxy · 把问题写清楚",
      description: "个人学习博客。记录 Java、系统设计、AI 工程和日常思考。",
      canonical: SITE,
      scenery, cover, body
    }));
  };

  // 归档页完整输出所有文章，脚本只对已有内容做关键词和标签过滤。
  const renderArchive = () => {
    // 标签统计和搜索结果共用发布集合，初次渲染时给出未筛选的总数。
    const tags = tagCounts(published);
    const body = `
<div class="archive-tools">
  <label class="search"><span class="sr-only">搜索文章</span><input type="search" data-blog-search placeholder="搜索标题、摘要或标签…" autocomplete="off"><kbd>/</kbd></label>
  <div class="tag-filter" role="group" aria-label="按标签筛选">${tagChips(tags)}</div>
  <p class="result-count" data-count role="status">共 ${published.length} 篇</p>
</div>
<ol class="post-list" data-post-list>${postRows(published)}</ol>
<p class="empty" data-empty${published.length ? " hidden" : ""}>没有匹配的文章。</p>`;
    // 筛选控件放在封面下方，避免窄屏上的多个标签挤占标题区域。
    return page(pageData("../", "blog", {
      title: "文章 · Hello xhxy",
      description: "全部博客文章，共 " + published.length + " 篇。",
      canonical: SITE + "blog/",
      cover: "<h1>全部文章</h1>",
      body
    }));
  };

  // 标签目录按收录数排序，链接到带参数的归档，未发布文章不参与计数。
  const renderTags = () => {
    // 同一个标签分别用于链接和显示文本，保持 URL 编码和 HTML 转义相互独立。
    const tags = tagCounts(published);
    const links = tags.map(([tag, count]) =>
      '<li><a href="./index.html?tag=' + encodeURIComponent(tag) + '"><span>' + escape(tag) + '</span><span class="tag-count">' + count + "</span></a></li>"
    ).join("");
    // 没有标签时使用明确的空状态，避免显示没有内容的列表。
    return page(pageData("../", "tags", {
      title: "标签 · Hello xhxy",
      description: "按标签浏览全部博客文章。",
      canonical: SITE + "blog/tags.html",
      cover: `<h1>标签</h1><p>${tags.length} 个标签 · ${published.length} 篇文章</p>`,
      body: links ? '<ul class="tag-list">' + links + '</ul>' : '<p class="empty">还没有标签。</p>'
    }));
  };

  // 分类页只展示当前主题的已发布博文，保留空分类的返回导航。
  const renderCategory = category => {
    const posts = published.filter(post => post.category === category.id);
    const body = `
${posts.length ? '<ol class="post-list" aria-label="博客文章">' + postRows(posts) + "</ol>" : '<p class="empty">这个分类还没有文章。</p>'}
<nav class="category-nav" aria-label="分类导航">
  <a href="../index.html#categories">← 文章分类</a>
  <a class="all-posts" href="./index.html">全部文章 →</a>
</nav>`;
    // 分类说明与标题一起进入内页封面，供读者确认当前主题。
    return page(pageData("../", "category", {
      title: category.name + " · Hello xhxy",
      description: category.description,
      canonical: SITE + "blog/category-" + category.id + ".html",
      cover: `<h1>${escape(category.name)}</h1><p>${escape(category.description)}</p>`,
      body
    }));
  };

  // 全站文章使用相同的插画横幅、阅读栏、目录与相邻文章导航。
  const renderPost = post => {
    // 前后文章以全部已发布文章的时间顺序为准，边界处返回归档。
    const index = published.indexOf(post);
    const newer = published[index - 1];
    const older = published[index + 1];
    const category = categoryById.get(post.category);
    // 桌面把可折叠目录放在正文右侧，窄屏复用原生 details，关闭脚本也能按标题跳转。
    const toc = post.toc.length ? '<details class="toc" open><summary>文章目录</summary><nav aria-label="文章目录">' + post.toc.map(item =>
      '<a class="toc-' + item.level + '" href="#' + escape(item.id) + '">' + item.text + "</a>").join("") + "</nav></details>" : "";
    // 封面只展示真实信息，字数与阅读时间来自当前正文，标签和分类分别链接到归档与分类页。
    const tags = post.tags.map(tag => '<a class="tag" href="./index.html?tag=' + encodeURIComponent(tag) + '">' + escape(tag) + "</a>").join("");
    const cover = `
      <h1>${escape(post.title)}</h1>
      <p class="post-info">
        <time datetime="${post.date}"><svg aria-hidden="true"><use href="#i-clock"/></svg>${displayDate(post.date)}</time>
        <span><svg aria-hidden="true"><use href="#i-blog"/></svg>${post.words} 字</span>
        <span><svg aria-hidden="true"><use href="#i-read"/></svg>约 ${post.minutes} 分钟</span>
      </p>
      <div class="post-tags"><a class="tag tag-category" href="./category-${post.category}.html">${escape(category.name)}</a>${tags}</div>`;
    // 阻止文章标题或摘要中的尖括号提前闭合结构化数据脚本。
    const extraHead = '<meta property="article:published_time" content="' + post.date + '">\n<script type="application/ld+json">' + JSON.stringify({ "@context": "https://schema.org", "@type": "BlogPosting", headline: post.title, datePublished: post.date, url: SITE + "blog/" + post.slug + ".html", description: post.summary }).replace(/</g, "\\u003c") + "</script>";
    // 阅读栏只承载正文和前后翻页，标题较长时让封面自行增高。
    const body = `
<div class="post-layout">
  ${toc}
  <article class="post">
    <div class="post-body">${post.html}</div>
    <nav class="post-pager" aria-label="前后文章">
      <a class="pager-newer" href="${newer ? "./" + newer.slug + ".html" : "./index.html"}"><span>更新</span>${newer ? escape(newer.title) : "回到文章列表"}</a>
      <a class="pager-older" href="${older ? "./" + older.slug + ".html" : "./index.html"}"><span>更早</span>${older ? escape(older.title) : "回到文章列表"}</a>
    </nav>
  </article>
</div>`;
    // 摘要为可选字段，未设置时使用文章标题填充页面描述。
    return page(pageData("../", "blog", {
      title: post.title + " · Hello xhxy",
      description: post.summary || post.title,
      canonical: SITE + "blog/" + post.slug + ".html",
      ogType: "article",
      cover, body, extraHead
    }));
  };

  const renderFeed = () => {
    const items = published.slice(0, 20).map(post => `    <item>
      <title>${escape(post.title)}</title>
      <link>${escape(SITE + "blog/" + post.slug + ".html")}</link>
      <guid isPermaLink="true">${escape(SITE + "blog/" + post.slug + ".html")}</guid>
      <pubDate>${rssDate(post.date)}</pubDate>
      <description>${escape(post.summary)}</description>
${post.tags.map(tag => "      <category>" + escape(tag) + "</category>\n").join("")}    </item>`).join("\n");
    return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Hello xhxy</title>
    <link>${SITE}</link>
    <description>个人学习博客。</description>
    <language>zh-CN</language>
    <atom:link href="${SITE}feed.xml" rel="self" type="application/rss+xml"/>
${published.length ? "    <lastBuildDate>" + rssDate(published[0].date) + "</lastBuildDate>\n" : ""}${items}
  </channel>
</rss>
`;
  };

  const renderSitemap = () => {
    const urls = [
      { loc: SITE, lastmod: published[0] ? published[0].date : "", priority: "1.0" },
      { loc: SITE + "blog/", lastmod: published[0] ? published[0].date : "", priority: "0.8" },
      { loc: SITE + "blog/tags.html", priority: "0.5" },
      ...categories.map(category => ({ loc: SITE + "blog/category-" + category.id + ".html", priority: "0.6" })),
      ...published.map(post => ({ loc: SITE + "blog/" + post.slug + ".html", lastmod: post.date, priority: "0.8" }))
    ];
    const body = urls.map(url => "  <url>\n    <loc>" + escape(url.loc) + "</loc>\n" + (url.lastmod ? "    <lastmod>" + url.lastmod + "</lastmod>\n" : "") + "    <priority>" + url.priority + "</priority>\n  </url>").join("\n");
    return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>
`;
  };

  // 旧题号只在 Pages 的缺页响应中查找，正常访问博客无需下载迁移表或保留旧章节页面。
  const renderNotFound = () => {
    const questions = Object.create(null);
    // 仅记录实际发布的专题标题，目录中的题号就是新页面的定位锚点。
    for (const post of published) {
      if (!/^study-\d{3}-/.test(post.slug)) continue;
      for (const { id } of post.toc) {
        // 页面内其他标题不使用全站编号，不参与题号跳转。
        if (/^q-\d+$/.test(id)) questions[id] = post.slug;
      }
    }
    // 未识别的站内路径或禁用脚本时，保留可直接进入文章归档的链接。
    return `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>页面未找到 · Hello xhxy</title>
<script>
  // 只接管曾经公开的总览和 11 个章节地址。其他栏目找不到页面时保留正常的 404。
  const oldPage = /^\\/hello-xhxy\\/java-guide(?:\\/(?:index\\.html|chapter-(0[1-9]|1[01])\\.html)?)?$/.exec(location.pathname);
  if (oldPage) {
    // 旧章节没有指定题号时打开对应的首篇文章，最后一章是资料来源。
    const first = [null, 1, 149, 324, 484, 612, 815, 967, 1137, 1278, 1405];
    const questions = ${JSON.stringify(questions)};
    const chapter = Number(oldPage[1]);
    const key = location.hash.slice(1);
    // 跳转目标只取自构建时写入的站内文章，未知片段不能作为网址拼接。
    const fallback = chapter === 11 ? "study-240-references" : questions["q-" + first[chapter]] || "study-000-overview";
    const target = Object.hasOwn(questions, key) ? questions[key] + ".html#" + key : fallback + ".html";
    location.replace("/hello-xhxy/blog/" + target);
  }
</script>
<h1>页面未找到</h1>
<p>可以从<a href="/hello-xhxy/blog/">全部文章</a>查找学习笔记。</p>
</html>
`;
  };

  const files = new Map();
  files.set("404.html", renderNotFound());
  files.set("index.html", renderHome());
  files.set(path.join("blog", "index.html"), renderArchive());
  files.set(path.join("blog", "tags.html"), renderTags());
  for (const category of categories) files.set(path.join("blog", "category-" + category.id + ".html"), renderCategory(category));
  for (const post of published) {
    const name = path.join("blog", post.slug + ".html");
    // 一份正文只生成一个地址，所有页面都继承博客主题。
    files.set(name, renderPost(post));
  }
  files.set("feed.xml", renderFeed());
  files.set("sitemap.xml", renderSitemap());
  fs.mkdirSync(path.join(directory, "blog"), { recursive: true });
  for (const [name, content] of files) {
    const destination = path.join(directory, name);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination + ".tmp", content);
    fs.renameSync(destination + ".tmp", destination);
  }
  console.log("Generated blog: home + " + published.length + " post pages + " + categories.length + " category pages + tags + feed + sitemap");
  return { posts: published, categories, directory };
}

if (require.main === module) buildBlog().catch(error => { console.error("build-blog: " + error.message); process.exitCode = 1; });
module.exports = { buildBlog, parsePost, readCategories };
