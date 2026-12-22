// 初始化博客公共菜单和阅读主题，归档页额外启用关键词搜索与标签筛选。
(() => {
  // 封面滚过顶部控件后切换为纸面配色，避免逐帧监听滚动、测量页面高度。
  const cover = document.querySelector(".cover");
  const observer = new IntersectionObserver(([entry]) => {
    // 扣除控件占用的 60px，高度恰好等于一屏时点击下箭头也能触发切换。
    document.body.classList.toggle("past-cover", !entry.isIntersecting);
  }, { rootMargin: "-60px 0px 0px" });
  observer.observe(cover);

  // 同页跳转到分类时浏览器不会卸载文档，跟随链接收起菜单以免遮住定位结果。
  const menu = document.getElementById("site-menu");
  menu.addEventListener("click", event => {
    // 保留链接的默认行为，点击搜索输入框或关闭按钮由原生控件自行处理。
    if (event.target.closest("a")) menu.hidePopover?.();
  });

  // 页面头部已恢复配色，开关直接读取当前状态，禁用存储也能完成本页切换。
  const theme = document.querySelector(".theme-switch");
  const root = document.documentElement;
  theme.setAttribute("aria-checked", String(root.dataset.theme === "dark"));
  theme.hidden = false;
  theme.addEventListener("click", () => {
    // 先更新画面和辅助技术读到的开关状态，持久化失败不影响当次阅读。
    const dark = root.dataset.theme !== "dark";
    root.dataset.theme = dark ? "dark" : "light";
    theme.setAttribute("aria-checked", String(dark));
    try {
      // 只保存本站的主题选择，其他站点偏好保持原样。
      localStorage.setItem("hello-xhxy-theme", root.dataset.theme);
    } catch (error) {
      // 浏览器可能拒绝写入本地存储，不记录浏览地址或搜索内容。
      console.warn("博客主题仅在当前页面生效", error.name);
    }
  });

  // 仅首页轮播。等本地图片完成加载再生成选项，慢网或禁用脚本时先显示 CSS 中的海湾落日。
  const scenes = cover.querySelector(".cover-scenes");
  if (scenes) {
    // 跳过损坏或无法下载的图片，避免某一轮出现空白封面。
    window.addEventListener("load", () => {
      const images = Array.from(scenes.children).filter(image => image.naturalWidth > 0);
      // 全部失败时保留封面底色和原有导航，不显示不能使用的切换按钮。
      if (!images.length) return;
      const controls = cover.querySelector(".scene-controls");
      const pause = controls.querySelector(".scene-pause");
      let current = 0;

      // 按图片顺序建立可键盘操作的按钮，名称来自本地构建模板。
      const buttons = images.map((image, index) => {
        const button = document.createElement("button");
        button.dataset.scene = image.dataset.name;
        button.ariaLabel = button.title = "切换到" + image.dataset.name;
        // 手动选图只切换画面，保留读者选择的暂停状态。
        button.addEventListener("click", () => showScene(index));
        controls.insertBefore(button, pause);
        return button;
      });

      // 切换到已加载的图片，同步更新读屏状态和画面下方的选中标记。
      function showScene(index) {
        current = index;
        // 所有选项共享同一序号，始终只保留一张当前图。
        images.forEach((image, i) => {
          image.classList.toggle("current", i === current);
          buttons[i].setAttribute("aria-pressed", String(i === current));
        });
      }

      // 随机选择开场画面，仅有一张可用图片时无需切换控件。
      showScene(Math.floor(Math.random() * images.length));
      controls.hidden = images.length < 2;
      // 复用背景缓慢推进的动画周期，离开首屏或减少动态效果时不产生轮换事件。
      scenes.addEventListener("animationiteration", () => showScene((current + 1) % images.length));
      // 暂停时保留当前进度，再次点击从原处继续播放背景和光点。
      pause.addEventListener("click", () => {
        const paused = cover.classList.toggle("scene-paused");
        pause.ariaLabel = pause.title = paused ? "播放背景动画" : "暂停背景动画";
      });
    });
  }

  // 仅首页有寄语。保留 HTML 里的原句，其他短句也使用全角中文，方便按字宽逐格显示。
  const quote = document.querySelector(".cover-quote span");
  if (quote) {
    const quotes = [
      quote.textContent,
      "写完这一行，带小狗去看海。",
      "代码跑通了，晚霞还没散。",
      "咖啡凉了，思路倒是清楚了。",
      "给明天的自己留两行注释。",
      "有些问题，是在洗碗时想通的。",
      "抬头时，云已经变成了橘色。"
    ];
    let current = "";

    // 首次从全部语录中随机选一句，之后排除上一句，避免连续两次打出同样的内容。
    function nextQuote() {
      // 按句子内容过滤，首次的空字符串不会排除静态原句。
      const choices = quotes.filter(text => text !== current);
      current = choices[Math.floor(Math.random() * choices.length)];
      // 一次写入整句供读屏工具读取，逐字显隐由 CSS 按当前句长完成。
      quote.textContent = current;
      quote.style.setProperty("--characters", current.length);
    }

    // 有脚本时才开启动画，减少动态效果模式下 CSS 不播放，随机首句保持完整。
    nextQuote();
    quote.classList.add("typing");
    // 同一元素也有光标闪烁动画，仅在整句回删完毕时切换语录。
    quote.addEventListener("animationiteration", event => {
      if (event.animationName === "type-quote") nextQuote();
    });
  }

  // 目录直接链接到正文锚点。脚本只负责窄屏收起与滚动时的章节提示。
  const toc = document.querySelector(".toc");
  if (toc) {
    const wide = window.matchMedia("(min-width: 1210px)");
    const nav = toc.querySelector("nav");
    const links = Array.from(nav.querySelectorAll("a"));
    // 正文和目录由同一组标题按顺序生成，缓存目标避免每次滚动都重新查找。
    const headings = links.map(link => document.getElementById(decodeURIComponent(link.hash.slice(1))));
    let active;
    let frame;

    // 以视口上方的阅读位置判定当前章节，长章节即使标题离开视口也继续高亮。
    function trackHeading() {
      frame = null;
      // 从下向上找到最后一个已读到的标题，首节之前不预选目录项。
      const index = headings.findLastIndex(heading => heading.getBoundingClientRect().top <= 80);
      const next = links[index];
      // 同一章节内的滚动不重复更新 DOM，也不干涉读者手动翻阅目录。
      if (active === next) return;
      active?.removeAttribute("aria-current");
      active = next;
      // 返回封面后清除之前的高亮。
      if (!active) return;
      active.setAttribute("aria-current", "location");
      // 只移动侧栏自己的滚动条，不能让页面正文跟着第二次跳动。
      if (wide.matches && toc.open) {
        const row = active.getBoundingClientRect();
        const box = nav.getBoundingClientRect();
        // 链接滚出可视范围时将它放回目录中部，给相邻标题留出空间。
        if (row.top < box.top || row.bottom > box.bottom) nav.scrollTop += row.top - box.top - box.height / 2;
      }
    }

    // 合并连续滚动事件，每帧最多读取一次标题位置。
    function scheduleHeading() {
      if (!frame) frame = requestAnimationFrame(trackHeading);
    }

    // 初次加载及跨越断点时设置默认展开状态，同一宽度内保留用户的手动开合选择。
    function fitToc() {
      toc.open = wide.matches;
      scheduleHeading();
    }
    fitToc();
    wide.addEventListener("change", fitToc);
    window.addEventListener("scroll", scheduleHeading, { passive: true });
    window.addEventListener("resize", scheduleHeading);
    // 图片加载后各节高度可能变化，重新校准从分享链接进入时的位置。
    window.addEventListener("load", scheduleHeading);
  }

  // 仅对完整归档启用筛选，首页分类目录和分类页内容由静态链接直接访问。
  const list = document.querySelector("[data-post-list]");
  if (!list) return;
  // 缓存静态列表及反馈控件，输入时无需重新查找元素。
  const rows = Array.from(list.querySelectorAll("[data-post-row]"));
  const input = document.querySelector("[data-blog-search]");
  const status = document.querySelector("[data-count]");
  const empty = document.querySelector("[data-empty]");
  const chips = Array.from(document.querySelectorAll("[data-tag]"));
  const total = rows.length;
  // 菜单提交的关键词和分享链接的标签取交集，用户输入只写入表单值。
  const params = new URLSearchParams(window.location.search);
  input.value = params.get("q") || "";
  let activeTag = (params.get("tag") || "").trim();

  // 统一全角与大小写，避免中文输入法下搜不到结果。
  const normalize = value => String(value || "").normalize("NFKC").toLowerCase();
  // 还原构建时以竖线隔开的标签，整项匹配以区分 Java 和 JavaScript。
  const tagsOf = row => (row.dataset.tags || "").split("|").filter(Boolean);

  // 根据输入框和标签刷新文章、计数、空状态及浏览地址，不重新创建列表。
  function render() {
    // 搜索使用规范化文本，地址栏仍保留读者输入的原始大小写。
    const keyword = input.value.trim();
    const query = normalize(keyword);
    let shown = 0;
    // 每行同时通过关键词和标签条件才显示，未设置的条件不限制结果。
    for (const row of rows) {
      const matchesQuery = !query || normalize(row.dataset.search).includes(query);
      // 单篇文章中任意一个完整标签匹配即可。
      const matchesTag = !activeTag || tagsOf(row).some(tag => normalize(tag) === normalize(activeTag));
      row.hidden = !(matchesQuery && matchesTag);
      // 计数只包括可见文章，空集合也会正确进入零结果状态。
      if (!row.hidden) shown++;
    }
    // 结果数通过状态区通知读屏用户，没有匹配项时另行显示空状态。
    if (status) status.textContent = shown === total ? "共 " + total + " 篇" : "显示 " + shown + " / " + total + " 篇";
    if (empty) empty.hidden = shown !== 0;
    // 根据实际筛选状态更新每个标签，避免旧选择残留高亮。
    for (const chip of chips) {
      const tag = chip.dataset.tag || "";
      // “全部”保持普通样式，只将当前的具体标签标为选中。
      if (tag !== "" && normalize(tag) === normalize(activeTag)) chip.setAttribute("aria-current", "true");
      // 未匹配的标签及“全部”都移除旧状态。
      else chip.removeAttribute("aria-current");
    }
    // 清除筛选时同步去掉相应参数，刷新后不会重新应用旧关键词。
    try {
      const url = new URL(window.location.href);
      // 只改变当前筛选字段，保留原地址中的其他参数和锚点。
      for (const [key, value] of [["tag", activeTag], ["q", keyword]]) {
        // 有值时按 URL 规则编码，清空时删除该项。
        if (value) url.searchParams.set(key, value);
        else url.searchParams.delete(key);
      }
      // 初次载入时没有变化则跳过写入；输入过程不向后退历史添加记录。
      if (url.href !== window.location.href) window.history.replaceState(null, "", url);
    } catch (error) {
      // file:// 下部分浏览器禁止改写地址，保留已筛选的列表并提示原因。
      console.warn("文章筛选条件未同步到地址栏", error.name);
    }
  }

  // 输入时即时过滤。点击标签只切换标签条件，保留已有关键词。
  input.addEventListener("input", render);
  for (const chip of chips) {
    // 对普通点击就地筛选，组合键打开新标签页时沿用链接的原生行为。
    chip.addEventListener("click", event => {
      // 保留操作系统的组合键链接操作。
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      activeTag = (chip.dataset.tag || "").trim();
      render();
    });
  }
  // 首次打开分享链接时立即显示匹配结果。
  render();

  // “/” 聚焦搜索，“Escape” 清空；在输入控件内不拦截。
  document.addEventListener("keydown", event => {
    // 菜单打开时交给原生弹层处理键盘操作，避免焦点跳到背景的归档输入框。
    if (menu.hidePopover && menu.matches(":popover-open")) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    // 只有不在表单输入时，斜线才是搜索快捷键。
    if (event.key === "/" && !typing) {
      event.preventDefault();
      input.focus();
    }
    // 清除当前关键词后保留已选标签。
    if (event.key === "Escape" && document.activeElement === input && input.value) {
      input.value = "";
      render();
    }
  });
})();
