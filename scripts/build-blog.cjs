const fs = require("node:fs");
const path = require("node:path");
const { resourceHref, copyResources } = require("./content.cjs");

// 用户站点以域名根目录为准，订阅、站点地图和旧项目页跳转共用这一公开地址。
const SITE = "https://fanyongqing7.github.io/";
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SLUG_PATTERN = /^[a-z][a-z\d-]*$/;
const FIELDS = ["title", "date", "summary", "tags", "draft", "topic"];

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
  // 分类由文章目录唯一确定。草稿标记只允许布尔写法，避免误发未完成的正文。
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
    // 只有面试文章需要可选的技术方向，缺省时沿用原有文章信息结构。
    meta: { title, date, summary: fields.summary || "", tags, draft: draft === "true", ...("topic" in fields ? { topic: fields.topic } : {}) },
    body
  };
}

// 两层分类共用 category-<id>.html 地址空间，必须在读取清单时排除重名和层级错误。
function readCategories(file) {
  // 清单是必需的受版本控制的文件，不应通过符号链接从仓库外引入配置。
  if (!fs.existsSync(file)) throw new Error("缺少博客分类清单：" + file);
  if (fs.lstatSync(file).isSymbolicLink()) throw new Error("分类清单不允许符号链接：" + file);
  const groups = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(groups) || !groups.length) throw new Error("博客分类清单为空：" + file);
  const seen = new Set();
  // 验证每个层级的目录名、公开地址与显示名称，错误时提供冲突标识供维护者定位。
  function validate(item) {
    if (!item || typeof item.id !== "string" || !SLUG_PATTERN.test(item.id)) throw new Error("分类 id 非法：" + item?.id);
    if (seen.has(item.id)) throw new Error("分类 id 重复：" + item.id);
    if (typeof item.name !== "string" || !item.name.trim()) throw new Error("分类缺少名称：" + item.id);
    // 去掉名称两侧的空白，按清单顺序保留菜单和首页入口。
    item.name = item.name.trim();
    seen.add(item.id);
  }
  for (const group of groups) {
    // 一级分类至少包含一个可写作的专题，允许专题暂时没有文章。
    validate(group);
    if (!Array.isArray(group.children) || !group.children.length) throw new Error("缺少二级分类：" + group.id);
    for (const category of group.children) {
      // 只维护两个目录层级，更细的内容通过文章标签检索。
      validate(category);
      if (Object.hasOwn(category, "children")) throw new Error("不支持三级分类：" + category.id);
    }
  }
  return groups;
}

// 逐层扫描真实目录，不静默跳过放错路径的文章，避免迁移时丢失收录或误发附件。
function readPosts(blogDir, groups) {
  const posts = [];
  const slugs = new Set();
  // 技术方向只引用个人成长之外的二级分类，避免把面试页本身当作交叉入口。
  const topics = new Set();
  for (const group of groups) {
    // 简历、面经等内容留在综合区，不额外指向成长分类下的其他栏目。
    if (group.id === "growth") continue;
    // 复用清单中已校验的标识，生成锚点时无需维护另一组技术名称。
    for (const child of group.children) topics.add(child.id);
  }
  // 各层只允许普通目录，入口处额外接受分类清单。任何一级符号链接都可能跳出内容根目录。
  function directories(...parts) {
    const directory = path.join(blogDir, ...parts);
    const names = [];
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      // 系统元数据不属于博客内容，已单独校验的清单也不参与分类遍历。
      if (entry.name === ".DS_Store" || (!parts.length && entry.name === "categories.json")) continue;
      // Git 依靠普通占位文件保留空专题目录，不将它视作正文，也不允许同名链接绕过下一步检查。
      if (parts.length === 2 && entry.name === ".gitkeep" && entry.isFile()) continue;
      const location = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error("分类和文章目录不允许符号链接：" + location);
      if (!entry.isDirectory() || !SLUG_PATTERN.test(entry.name)) throw new Error("分类或文章目录名非法：" + location);
      names.push(entry.name);
    }
    return names.sort();
  }

  // 以目录为准核对隶属关系，允许还未创建物理目录的空分类。
  for (const groupId of directories()) {
    const group = groups.find(item => item.id === groupId);
    if (!group) throw new Error("未知一级分类：" + groupId);
    for (const category of directories(groupId)) {
      // 即使二级名称存在，放错父级也会破坏汇总，因此必须在当前父级内查找。
      if (!group.children.some(child => child.id === category)) throw new Error("二级分类不存在或放错目录：" + groupId + "/" + category);
      for (const slug of directories(groupId, category)) {
        // 公开地址不包含分类，草稿也要预留地址，避免发布后覆盖归档、分类页或其他文章。
        const relative = path.join(groupId, category, slug, "index.html");
        if (slugs.has(slug) || slug === "index" || slug === "tags" || slug.startsWith("category-")) {
          throw new Error("文章地址重复或与系统页面冲突：" + relative);
        }
        slugs.add(slug);
        // 入口必须是实际 HTML 文件，禁止从其他文章目录借用正文。
        const source = path.join(blogDir, relative);
        const stat = fs.lstatSync(source, { throwIfNoEntry: false });
        if (stat?.isSymbolicLink()) throw new Error("文章正文不允许符号链接：" + source);
        if (!stat?.isFile()) throw new Error("文章缺少 index.html：" + source);
        // 分类只取自路径。附件解析需要真实路径，归档和站内链接继续使用旧文章名。
        const { meta, body } = parsePost(fs.readFileSync(source, "utf8"), source);
        // 错放文章或拼错方向会导致面试目录缺项，构建时连同文件路径一并报告。
        if (meta.topic !== undefined && (category !== "interview" || !topics.has(meta.topic))) {
          throw new Error("面试技术方向 topic 无效或文章不在面试目录：" + relative + " (" + meta.topic + ")");
        }
        posts.push({ slug, group: groupId, category, file: path.join("blog", relative), ...meta, body });
      }
    }
  }
  // 文件移动不能改变同日文章的前后顺序。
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
  // 在访问分类清单前检查内容根目录，避免从仓库外的符号链接读取整套文章。
  if (fs.lstatSync(contentDir).isSymbolicLink() || fs.lstatSync(blogDir).isSymbolicLink()) throw new Error("博客根目录不允许符号链接：" + blogDir);
  const groups = readCategories(path.join(blogDir, "categories.json"));
  const categories = groups.flatMap(group => group.children);
  const allPosts = readPosts(blogDir, groups);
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
  if (published.length) copyResources(contentDir, published, directory);

  const page = data => template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    if (!Object.hasOwn(data, key)) throw new Error("模板变量缺失：" + key);
    return data[key];
  });
  // 封面与正文由各页面分别生成，只有首页使用全屏高度。菜单统计只计入已发布的文章。
  const pageData = (rootPath, active, { title, description, canonical, ogType = "website", cover, body, scenery = "", extraHead = "" }) => ({
    pageTitle: escape(title), description: escape(description), canonical, ogType,
    scenery, cover, coverClass: active === "home" ? "cover-home" : ogType === "article" ? "cover-inner cover-post" : "cover-inner",
    stats: published.length + " 篇文章 · " + groups.length + " 个一级分类 · " + categories.length + " 个二级分类",
    root: rootPath, nav: navItems(rootPath, active), body, extraHead, year: String(new Date().getFullYear())
  });

  // 分类页和首页计数共用同一份公开文章索引。一次按归档顺序分发，同时保留零篇的预设分类。
  const allCategories = [...groups, ...categories];
  const categoryById = new Map(allCategories.map(category => [category.id, category]));
  const postsByCategory = new Map(allCategories.map(category => [category.id, []]));
  // 面试页按技术方向组织锚点，未指定方向的面经和备考资料单独汇总。技术页只引用这些锚点。
  const interviews = new Map(categories.map(category => [category.id, []]));
  for (const post of published) {
    // 一篇文章仅属于一个二级分类，在所属一级分类的汇总页也只出现一次。
    postsByCategory.get(post.group).push(post);
    postsByCategory.get(post.category).push(post);
    // 只在面试列表内分组，不把文章再次计入原技术分类或归档。
    if (post.category === "interview") interviews.get(post.topic || "interview").push(post);
  }
  // 首页与分类页区分本栏文章和可跳转的面试文章。二级入口缩短文案，留出标题换行空间。
  const counts = (item, compact = false) => {
    const total = postsByCategory.get(item.id).length;
    let related = 0;
    // 综合面试已经计入个人成长，只有技术方向需要另行提示相关的面试篇数。
    for (const child of item.children || [item]) {
      if (child.id !== "interview") related += interviews.get(child.id).length;
    }
    // 没有相关面试文章时沿用普通分类的计数规则，空栏目显示待更新。
    if (!related) return compact ? (total || "待更新") : total + " 篇文章";
    // 尚未发布普通笔记的技术专题也应清楚标明面试入口和篇数。
    if (!total) return compact ? "面试 " + related : related + " 篇面试文章";
    // 既有手册又有问答时，明确显示两类内容的独立数量。
    return total + (compact ? " 篇" : " 篇文章") + " · 面试 " + related;
  };
  // 只有归档和分类页输出具体文章，两者的正文、分类和标签链接均相对于 blog 目录。
  const postRows = (items, heading = "h2") => items.map(post => {
    // 每篇文章的标题与“阅读全文”共用地址，搜索数据继续包含标题、可选摘要和全部标签。
    const href = "./" + post.slug + ".html";
    const search = [post.title, post.summary, ...post.tags].join(" ");
    // 元数据可能包含引号和特殊字符，标签分别按 URL 参数和可见文本的规则编码。
    const tags = post.tags.map(tag => `<a href="./index.html?tag=${encodeURIComponent(tag)}">${escape(tag)}</a>`).join(" / ");
    // 没有标签或摘要时省略对应部分，避免留下空图标或将维护注释当作摘要。
    return `<li class="post-row" data-post-row data-tags="${escape(post.tags.join("|"))}" data-search="${escape(search)}">
      <${heading} class="post-title"><a href="${href}">${escape(post.title)}</a></${heading}>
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
    // 两级入口全部使用普通链接，读者从首页就能直接打开任一专题，无需先展开菜单。
    const directory = groups.map(group => {
      // 专题的面试数量只表示可跳转的文章，原分类仍可用来发布普通技术笔记。
      const links = group.children.map(child => {
        return `<a class="category-item" data-category="${child.id}" href="./blog/category-${child.id}.html">
          <span>${escape(child.name)}</span><small>${counts(child, true)}</small></a>`;
      }).join("");
      // 一级分类标题和各二级入口互相独立，避免嵌套链接影响键盘和触屏访问。
      return `<section class="category-card" data-category="${group.id}" id="group-${group.id}" aria-labelledby="title-${group.id}">
        <div class="category-intro">
          <h3 id="title-${group.id}"><a class="category-title" href="./blog/category-${group.id}.html">${escape(group.name)}</a></h3>
          <span class="category-count">${counts(group)}</span>
        </div>
        <div class="category-items">${links}</div>
      </section>`;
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

  // 一级页默认汇总该组的全部文章，二级页只显示当前专题，两个层级共用切换导航。
  const renderCategory = (group, current = group) => {
    const posts = postsByCategory.get(current.id);
    const title = escape(current.name);
    // 页面标题保留父子关系，直接从搜索引擎进入时也能返回该组或选择其他专题。
    const parent = group === current ? "" : `<a href="./category-${group.id}.html">${escape(group.name)}</a> · `;
    const links = [group, ...group.children].map(item => {
      // 选中的标题同时标注给读屏器；空分类仍然可切回其他有文章的专题。
      const active = current.id === item.id ? ' aria-current="page"' : "";
      const label = item === group ? "全部" : escape(item.name);
      return `<a href="./category-${item.id}.html"${active}>${label}<span>${counts(item, true)}</span></a>`;
    }).join("");
    // 面试页显示完整的分组目录。技术分类只提供当前范围内的跳转，普通笔记仍按日期列出。
    const isInterview = current.id === "interview";
    // 面试本身也是二级分类，用 Set 将综合区置顶并去重，其他方向保留配置顺序。
    const directions = isInterview ? new Set([current, ...categories]) : current.children || [current];
    const shortcuts = [];
    const sections = [];
    for (const direction of directions) {
      // 综合区放在最前面，仅在面试页出现一次，个人成长汇总页已有全部面试文章。
      if (direction.id === "interview" && direction !== current) continue;
      const entries = interviews.get(direction.id);
      // 没有公开题目的专题不生成空链接，防止草稿或空文件夹产生无效锚点。
      if (!entries.length) continue;
      const label = direction.id === "interview" ? "综合与面经" : escape(direction.name);
      const anchor = "topic-" + direction.id;
      const href = (isInterview ? "" : "./category-interview.html") + "#" + anchor;
      shortcuts.push(`<a href="${href}">${label}<span>${entries.length} 篇</span></a>`);
      // 各方向共用文章模板，标题降一级以保持目录层次，长列表可随时返回技术方向索引。
      if (isInterview) {
        sections.push(`<section class="interview-topic" id="${anchor}">
  <div class="category-heading"><h2>${label}</h2><a class="all-posts" href="#topics">返回目录 ↑</a></div>
  <ol class="post-list" aria-label="${label}">${postRows(entries, "h3")}</ol>
</section>`);
      }
    }
    // 单独的技术页即使没有普通笔记也能直接查看相应题目，完全没有内容时才显示空状态。
    const directory = shortcuts.length ? `<nav class="topic-links" id="topics" aria-label="面试专题">
  <h2>${isInterview ? "面试专题" : "前往面试专题"}</h2>
  <div class="category-switch">${shortcuts.join("")}</div>
</nav>` : "";
    // 已分组的面试文章不再重复渲染总表，其余分类保留普通文章列表。
    if (!isInterview && posts.length) sections.push('<ol class="post-list" aria-label="博客文章">' + postRows(posts) + "</ol>");
    const count = counts(current);
    const body = `
<nav class="category-switch" aria-label="${escape(group.name)}分类">${links}</nav>
${directory}${directory || posts.length ? sections.join("\n") : '<p class="empty">这个分类还没有文章。</p>'}
<nav class="category-nav" aria-label="分类导航">
  <a href="../index.html#group-${group.id}">← 文章分类</a>
  <a class="all-posts" href="./index.html">全部文章 →</a>
</nav>`;
    // 使用稳定的分类 ID 生成唯一网址，分类改名无需修改引用。
    return page(pageData("../", "category", {
      title: current.name + " · Hello xhxy",
      description: (group === current ? "" : group.name + " · ") + current.name + "，" + count + "。",
      canonical: SITE + "blog/category-" + current.id + ".html",
      cover: `<h1>${title}</h1><p>${parent}${count}</p>`,
      body
    }));
  };

  // 全站文章使用相同的插画横幅、阅读栏、目录与相邻文章导航。
  const renderPost = post => {
    // 前后文章以全部已发布文章的时间顺序为准，边界处返回归档。
    const index = published.indexOf(post);
    const newer = published[index - 1];
    const older = published[index + 1];
    // 文章页保留大类和当前专题两个返回地址，入口文字来自同一份分类清单。
    const group = categoryById.get(post.group);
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
      <div class="post-tags">
        <span class="tag tag-category"><a href="./category-${group.id}.html">${escape(group.name)}</a> <span aria-hidden="true">›</span> <a href="./category-${category.id}.html">${escape(category.name)}</a></span>
        ${tags}
      </div>`;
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
      ...allCategories.map(category => ({ loc: SITE + "blog/category-" + category.id + ".html", priority: "0.6" })),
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
  // 旧项目与根站的历史书签共用映射，只移除路径开头的旧项目名。
  const pathname = location.pathname.replace(/^\\/hello-xhxy\\//, "/");
  // 旧的工具与面试合并入口已拆为相邻两组，旧书签直接定位到这两组所在的首页区域。
  if (pathname === "/blog/category-tools-career.html") {
    location.replace("/index.html#group-tools");
  }
  // 兼容曾经公开的总览和 11 个章节地址，其余未知页面保留正常的 404。
  const oldPage = /^\\/java-guide(?:\\/(?:index\\.html|chapter-(0[1-9]|1[01])\\.html)?)?$/.exec(pathname);
  if (oldPage) {
    // 旧章节没有指定题号时打开对应的首篇文章，最后一章是资料来源。
    const first = [null, 1, 149, 324, 484, 612, 815, 967, 1137, 1278, 1405];
    const questions = ${JSON.stringify(questions)};
    const chapter = Number(oldPage[1]);
    const key = location.hash.slice(1);
    // 跳转目标只取自构建时写入的站内文章，未知片段不能作为网址拼接。
    const fallback = chapter === 11 ? "study-240-references" : questions["q-" + first[chapter]] || "study-000-overview";
    const target = Object.hasOwn(questions, key) ? questions[key] + ".html#" + key : fallback + ".html";
    location.replace("/blog/" + target);
  }
</script>
<h1>页面未找到</h1>
<p>可以从<a href="/blog/">全部文章</a>查找学习笔记。</p>
</html>
`;
  };

  const files = new Map();
  files.set("404.html", renderNotFound());
  files.set("index.html", renderHome());
  files.set(path.join("blog", "index.html"), renderArchive());
  files.set(path.join("blog", "tags.html"), renderTags());
  // 两层各自提供独立静态列表。地址保持扁平，旧分类书签可以继续定位同名主题。
  for (const group of groups) {
    files.set(path.join("blog", "category-" + group.id + ".html"), renderCategory(group));
    // 已知空分类也输出页面，让导航中的所有链接可直接打开。
    for (const child of group.children) {
      files.set(path.join("blog", "category-" + child.id + ".html"), renderCategory(group, child));
    }
  }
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
  console.log("Generated blog: home + " + published.length + " post pages + " + groups.length + " groups + " + categories.length + " subcategories + tags + feed + sitemap");
  return { posts: published, categories: groups, directory };
}

if (require.main === module) buildBlog().catch(error => { console.error("build-blog: " + error.message); process.exitCode = 1; });
module.exports = { buildBlog, parsePost, readCategories };
