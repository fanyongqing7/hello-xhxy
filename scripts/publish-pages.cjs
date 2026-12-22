const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { buildSite } = require("./build.cjs");
const root = path.resolve(__dirname, "..");
// 源码仍推送到 hello-xhxy，根站仓库只接收经过白名单筛选的静态产物。
const pages = "https://github.com/fanyongqing7/fanyongqing7.github.io.git";
// 正式博客的首页、错误页、文章、资源和订阅等文件均须齐全，遗留预览目录不进入发布树。
const siteFiles = [".nojekyll", "404.html", "index.html", "assets", "blog", "feed.xml", "sitemap.xml"];

// 发布树只含静态站点；脚本、测试、内容源和其他同级项目都不会进入公网目录。
function selectSiteEntries(tree) {
  const lines = tree.trim().split("\n").filter(line => siteFiles.includes(line.split("\t")[1]));
  if (lines.length !== siteFiles.length) throw new Error("dist 缺少必需的静态文件，请先完成构建");
  return lines.join("\n") + "\n";
}
// 使用独立索引收集被忽略的构建产物，绝不写入用户正在使用的暂存区。
function createSiteTree(repository = root) {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "hello-xhxy-publish-"));
  const git = (args, input) => execFileSync("git", args, { cwd: repository, input, encoding: "utf8", timeout: 25000, env: { ...process.env, GIT_INDEX_FILE: path.join(temporary, "index") }, stdio: ["pipe", "pipe", "pipe"] }).trim();
  try {
    git(["read-tree", "--empty"]);
    git(["--work-tree=" + path.join(repository, "dist"), "add", "--all", "--force"]);
    return git(["mktree"], selectSiteEntries(git(["ls-tree", git(["write-tree"])])));
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

async function publish() {
  const git = (args, input) => execFileSync("git", args, { cwd: root, input, encoding: "utf8", timeout: 25000, stdio: ["pipe", "pipe", "pipe"] }).trim();
  const revision = git(["rev-parse", "HEAD"]);
  // status 不显示忽略项，但它们可能被复制并强制发布；仅放行构建会排除的系统元数据。
  const changedInputs = () => git(["status", "--porcelain", "--untracked-files=all", "--", "src", "content", "scripts", "package.json"]) ||
    git(["ls-files", "--others", "--ignored", "--exclude-standard", "--", "src", "content"]).split("\n").some(file => file && path.basename(file) !== ".DS_Store");
  // 产物不提交；检查真正影响站点的输入，并重新构建以免发布过期 dist。
  if (changedInputs()) throw new Error("构建输入有未提交修改或被忽略的本地文件，请先清理并提交，再发布");
  console.log("重新构建完整静态站点…");
  await buildSite();
  // 构建跨越异步读取，期间的编辑或提交必须在任何远端操作前被拒绝。
  // ponytail: 前后检查覆盖常规并发改动；需要隔离瞬时改写时改为从提交快照构建。
  if (changedInputs() || git(["rev-parse", "HEAD"]) !== revision) throw new Error("构建期间输入或 HEAD 发生变化，请重新检查并发布");
  const tree = createSiteTree();
  console.log("同步 fanyongqing7.github.io 的 main 分支…");
  // 首次发布空仓库时创建独立的根提交，避免把源码历史带到公开站点。网络或鉴权失败会中止发布。
  const parents = [];
  if (git(["ls-remote", "--heads", pages, "refs/heads/main"])) {
    // 已发布过的站点必须接续远端历史，禁止将源码仓库的 main 当作父提交。
    git(["fetch", "--no-tags", pages, "refs/heads/main"]);
    parents.push("-p", git(["rev-parse", "FETCH_HEAD"]));
  }
  const commit = git(["commit-tree", tree, ...parents, "-m", "Publish pages from " + git(["rev-parse", "--short", revision])]);
  // 普通快进推送；远端若已变化则失败，不强行覆盖其他人的发布。
  console.log("发布静态站点…");
  git(["push", pages, commit + ":refs/heads/main"]);
  console.log("已推送用户根站，等待 GitHub Pages 构建完成。");
}
if (require.main === module) {
  publish().catch(error => {
    console.error("publish-pages: " + (error.stderr?.toString().trim() || error.message));
    process.exitCode = 1;
  });
}
module.exports = { selectSiteEntries, createSiteTree };
