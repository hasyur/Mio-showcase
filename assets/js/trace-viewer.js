(function () {
  "use strict";

  const AUTO_MS = 2400;
  const SVG_NS = "http://www.w3.org/2000/svg";
  const NODES = [
    { step: 1, name: "接收输入", sub: "ROOM → Core", status: "Core 已接收消息，准备 Graph 召回…", bridge: "前端 → Core" },
    { step: 2, name: "关系命中与聚合", sub: "关系投票 → 12 候选", status: "向量 + BM25 直接命中关系并投票聚合成事件…", bridge: "Core · 关系图谱" },
    { step: 3, name: "JevK5-4B 过滤与组装", sub: "12→3→2 · 612 tok", status: "Jev 过滤干扰并去重，组装首轮 Prompt…", bridge: "Jev 过滤 · 预算" },
    { step: 4, name: "Main #1 · search", sub: "返回 3 条候选", status: "线索缺并发数，模型发起语义搜索…", bridge: "Main ⇄ Runtime" },
    { step: 5, name: "Main #2 · open", sub: "展开 #1 → L0", status: "按编号回查 L0 原话与截图元数据…", bridge: "Main ⇄ L0 原证" },
    { step: 6, name: "Main #3 · 输出", sub: "1,114 tok → 答复", status: "", bridge: "Core → 前端投递" }
  ];

  const els = {
    loading: document.getElementById("loading"),
    error: document.getElementById("loadError"),
    errorMessage: document.getElementById("errorMessage"),
    workspace: document.getElementById("workspace"),
    stepCounter: document.getElementById("stepCounter"),
    btnPrev: document.getElementById("btnPrev"),
    btnNext: document.getElementById("btnNext"),
    btnAuto: document.getElementById("btnAuto"),
    chatStream: document.getElementById("chatStream"),
    chatFootNote: document.getElementById("chatFootNote"),
    bridgePill: document.getElementById("bridgePill"),
    flowMeta: document.getElementById("flowMeta"),
    flowRow1: document.getElementById("flowRow1"),
    flowRow2: document.getElementById("flowRow2"),
    flowBridge: document.getElementById("flowBridge"),
    inspector: document.getElementById("inspector")
  };

  let trace = null;
  let currentStep = 1;
  let showFullHistory = false;
  let autoTimer = null;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function svgEl(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, String(v)));
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function fmtNum(v) {
    const n = Number(v);
    return Number.isFinite(n) ? new Intl.NumberFormat("en-US").format(n) : "—";
  }

  function parseJson(raw) {
    if (typeof raw !== "string") return raw;
    try { return JSON.parse(raw); } catch (_e) { return raw; }
  }

  function badge(text, kind) {
    return el("span", `badge badge-${kind || "muted"}`, text);
  }

  function ioRow(label, contentNodes) {
    const row = el("div", "io-row");
    row.appendChild(el("div", "io-label", label));
    const wrap = el("div", "io-content");
    (Array.isArray(contentNodes) ? contentNodes : [contentNodes]).forEach((n) => {
      if (n) wrap.appendChild(n);
    });
    row.appendChild(wrap);
    return row;
  }

  function fold(title, children) {
    const details = el("details", "fold");
    details.appendChild(el("summary", "", title));
    const body = el("div", "fold-body");
    (Array.isArray(children) ? children : [children]).forEach((c) => {
      if (c) body.appendChild(c);
    });
    details.appendChild(body);
    return details;
  }

  /* ---------------- Left Pane: Frontend Conversation ---------------- */
  function renderChat() {
    const history = (trace.steps[0]?.request?.messages || []).filter((m) => m.section === "history");
    const visibleHistory = showFullHistory ? history : history.slice(-2);
    const hiddenCount = history.length - visibleHistory.length;

    els.chatStream.replaceChildren();

    if (hiddenCount > 0) {
      const btn = el("button", "history-toggle", `展开更早的 ${hiddenCount} 条保留历史`);
      btn.type = "button";
      btn.addEventListener("click", () => {
        showFullHistory = true;
        renderChat();
      });
      els.chatStream.appendChild(btn);
    } else if (history.length > 2) {
      const btn = el("button", "history-toggle", "收起更早历史");
      btn.type = "button";
      btn.addEventListener("click", () => {
        showFullHistory = false;
        renderChat();
      });
      els.chatStream.appendChild(btn);
    }

    visibleHistory.forEach((msg) => {
      const isUser = msg.role === "user";
      const isDedupSource = currentStep === 3 && String(msg.content || "").includes("最终数据由截图归档");
      const wrap = el("div", `bubble-wrap is-history ${isUser ? "is-user" : "is-assistant"}${isDedupSource ? " is-dedup-hit" : ""}`);
      wrap.appendChild(el("div", "bubble", msg.content));
      if (isDedupSource) {
        wrap.appendChild(el("span", "dedup-callout", "↑ 近期历史已包含此事实，右侧候选 #2 自动去重"));
      }
      els.chatStream.appendChild(wrap);
    });

    els.chatStream.appendChild(el("div", "chat-divider", "本轮触发"));

    const userWrap = el("div", "bubble-wrap is-user");
    userWrap.appendChild(el("div", "bubble", trace.turn.user_text));
    els.chatStream.appendChild(userWrap);

    if (currentStep < 6) {
      const status = el("div", "chat-status");
      status.append(el("span", "pulse-dot"), document.createTextNode(NODES[currentStep - 1].status));
      els.chatStream.appendChild(status);
      els.chatFootNote.textContent = "前端仅等待最终流式结果";
      els.bridgePill.textContent = NODES[currentStep - 1].bridge;
      els.bridgePill.classList.remove("is-done");
    } else {
      const replyWrap = el("div", "bubble-wrap is-assistant is-current-reply");
      replyWrap.appendChild(el("div", "bubble", trace.final.answer));
      els.chatStream.appendChild(replyWrap);
      els.chatFootNote.textContent = "最终答复已送达前端";
      els.bridgePill.textContent = NODES[5].bridge;
      els.bridgePill.classList.add("is-done");
    }

    els.chatStream.scrollTop = els.chatStream.scrollHeight;
  }

  /* ---------------- Right Top: Dataflow Diagram ---------------- */
  function buildFlowNodes() {
    const makeRow = (container, slice) => {
      container.replaceChildren();
      slice.forEach((node) => {
        const cell = el("div", "flow-cell");
        cell.dataset.step = String(node.step);
        const btn = el("button", "node-btn");
        btn.type = "button";
        btn.dataset.step = String(node.step);
        const top = el("span", "node-top");
        top.append(el("span", "node-idx", `0${node.step}`), el("span", "node-name", node.name));
        btn.append(top, el("span", "node-sub", node.sub));
        btn.addEventListener("click", () => {
          stopAuto();
          goTo(node.step);
        });
        cell.appendChild(btn);
        container.appendChild(cell);
      });
    };

    makeRow(els.flowRow1, NODES.slice(0, 3));
    makeRow(els.flowRow2, NODES.slice(3, 6));
  }

  function updateFlowStates() {
    document.querySelectorAll(".flow-cell").forEach((cell) => {
      const s = Number(cell.dataset.step);
      const btn = cell.querySelector(".node-btn");
      btn.classList.toggle("is-done", s < currentStep);
      btn.classList.toggle("is-active", s === currentStep);
      btn.classList.toggle("is-pending", s > currentStep);
      btn.setAttribute("aria-current", s === currentStep ? "step" : "false");

      cell.classList.toggle("edge-done", s + 1 < currentStep);
      cell.classList.toggle("edge-active", s + 1 === currentStep);
    });

    els.flowBridge.classList.toggle("is-done", currentStep > 4);
    els.flowBridge.classList.toggle("is-active", currentStep === 4);
  }

  /* ---------------- Step 2 Visual: Relation-to-Event Convergence ---------------- */
  function buildGraphConvergenceVisual() {
    const block = el("div", "graph-viz-block");
    const bar = el("div", "graph-viz-bar");
    bar.appendChild(el("span", "graph-viz-label", "关系命中与投票汇聚示意（点击切换高亮路径）"));

    const tabs = el("div", "viz-tabs");
    const tabDefs = [
      ["all", "全部路径"],
      ["event", "事件汇聚 ≥2 ✓"],
      ["entity", "实体支持 ≥3 ✓"],
      ["blocked", "单条拦截 <2 ✕"]
    ];

    const svg = svgEl("svg", {
      class: "graph-svg",
      viewBox: "0 0 820 336",
      role: "img",
      "aria-label": "Mio 关系图谱双路召回示意图：向量路使用 0.7 本次输入加 0.3 上轮助手回复，BM25 仅用本次用户输入，命中带事件 ID 的关系整句与实体画像后按门槛投票汇聚"
    });
    svg.dataset.focus = "all";

    const setFocus = (mode) => {
      svg.dataset.focus = mode;
      tabs.querySelectorAll("button").forEach((b) => {
        b.setAttribute("aria-pressed", b.dataset.focus === mode ? "true" : "false");
      });
    };

    tabDefs.forEach(([id, label]) => {
      const btn = el("button", "viz-tab", label);
      btn.type = "button";
      btn.dataset.focus = id;
      btn.setAttribute("aria-pressed", id === "all" ? "true" : "false");
      btn.addEventListener("click", () => setFocus(id));
      tabs.appendChild(btn);
    });
    bar.appendChild(tabs);
    block.appendChild(bar);

    // Column Headers
    [
      [4, "1. 双路检索输入"],
      [218, "2. 命中的带出处关系 / 实体画像"],
      [598, "3. 投票汇聚（达门槛进 Jev）"]
    ].forEach(([x, label]) => {
      svg.appendChild(svgEl("text", { x, y: 16, fill: "#5c6c7f", "font-size": 11.5, "font-weight": 700 }, label));
    });

    // Helper for cubic curve
    const curve = (x1, y1, x2, y2, stroke, groups, dashed, animated) => {
      const mx = (x1 + x2) / 2;
      const attrs = {
        class: `g-edge${animated ? " g-edge-flow" : ""}`,
        d: `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`,
        fill: "none",
        stroke,
        "stroke-width": 1.75,
        "data-groups": groups
      };
      if (dashed) attrs["stroke-dasharray"] = "5 4";
      return svgEl("path", attrs);
    };

    // Left-to-Middle Edges (Embedding port y=128, BM25 port y=218)
    // Embedding (0.7 current user + 0.3 last assistant) -> relations 1,2,3 + entity profile 4
    svg.appendChild(curve(180, 128, 218, 53, "#23875d", "event entity", false, true));
    svg.appendChild(curve(180, 128, 218, 105, "#23875d", "event", false, true));
    svg.appendChild(curve(180, 128, 218, 160, "#23875d", "event entity", false, true));
    svg.appendChild(curve(180, 128, 218, 221, "#315e6d", "entity", false, true));
    // BM25 (current user input only: 压测 / 截图 / 并发数) -> relations 2,3 + single-hit noise 5
    svg.appendChild(curve(180, 218, 218, 114, "#5c9e82", "event", true, false));
    svg.appendChild(curve(180, 218, 218, 170, "#5c9e82", "event entity", true, false));
    svg.appendChild(curve(180, 218, 218, 283, "#b85a52", "blocked", true, false));

    // Middle-to-Right Edges
    // Event E1 (3 relations -> Bucket 1)
    svg.appendChild(curve(562, 49, 598, 66, "#23875d", "event", false, true));
    svg.appendChild(curve(562, 109, 598, 81, "#23875d", "event", false, true));
    svg.appendChild(curve(562, 159, 598, 96, "#23875d", "event", false, true));

    // Entity (2 relation endpoints + 1 profile vector hit -> Bucket 2)
    svg.appendChild(curve(562, 60, 598, 168, "#315e6d", "entity", false, true));
    svg.appendChild(curve(562, 171, 598, 185, "#315e6d", "entity", false, true));
    svg.appendChild(curve(562, 221, 598, 202, "#315e6d", "entity", false, true));

    // Blocked Event E9 (1 relation -> Bucket 3)
    svg.appendChild(curve(562, 283, 598, 280, "#b85a52", "blocked", true, false));

    // Col 1: Dual Retrieval Query Card
    const qGroup = svgEl("g", { class: "g-item", "data-groups": "event entity blocked" });
    qGroup.appendChild(svgEl("rect", { x: 2, y: 50, width: 178, height: 224, rx: 10, fill: "#ffffff", stroke: "#b4c7d1", "stroke-width": 1.5 }));
    qGroup.appendChild(svgEl("text", { x: 14, y: 72, fill: "#172334", "font-size": 12.2, "font-weight": 750 }, "两路独立 Query"));

    // Embedding sub-box
    qGroup.appendChild(svgEl("rect", { x: 12, y: 84, width: 158, height: 88, rx: 7, fill: "#edf5f8", stroke: "#bdd3dc", "stroke-width": 1 }));
    qGroup.appendChild(svgEl("text", { x: 22, y: 102, fill: "#214855", "font-size": 11.2, "font-weight": 750 }, "Embedding 向量"));
    qGroup.appendChild(svgEl("text", { x: 22, y: 119, fill: "#315e6d", "font-size": 10.5, "font-weight": 700 }, "0.7 本次输入 + 0.3 上轮"));
    qGroup.appendChild(svgEl("text", { x: 22, y: 138, fill: "#5c6c7f", "font-size": 9.8 }, "融合本轮与上轮「确认记录」"));
    qGroup.appendChild(svgEl("text", { x: 22, y: 155, fill: "#5c6c7f", "font-size": 9.8 }, "语义匹配关系与实体画像"));

    // BM25 sub-box
    qGroup.appendChild(svgEl("rect", { x: 12, y: 184, width: 158, height: 74, rx: 7, fill: "#f4f7f9", stroke: "#d4dfe5", "stroke-width": 1 }));
    qGroup.appendChild(svgEl("text", { x: 22, y: 202, fill: "#334155", "font-size": 11.2, "font-weight": 750 }, "BM25 关键词"));
    qGroup.appendChild(svgEl("text", { x: 22, y: 219, fill: "#3b4b5e", "font-size": 10.5, "font-weight": 700 }, "仅本次用户输入"));
    qGroup.appendChild(svgEl("text", { x: 22, y: 238, fill: "#5c6c7f", "font-size": 9.8 }, "命中「压测 / 截图 / 并发数」"));

    qGroup.appendChild(svgEl("text", { x: 91, y: 294, "text-anchor": "middle", fill: "#5c6c7f", "font-size": 10.5 }, "双路去重 · 同关系只计 1 次"));
    svg.appendChild(qGroup);

    // Col 2: 5 Matched Relations / Entity Profile Hit
    const midItems = [
      {
        y: 30,
        title: "霁光服务 → 完成最终复测 → 结项轮次",
        sub: "向量命中（融合上轮「确认记录」）· 属 E1 · 含端点",
        tag: "E1",
        tagBg: "#e7f5ed",
        tagInk: "#166246",
        stroke: "#a7d5be",
        groups: "event entity",
        dashed: false
      },
      {
        y: 86,
        title: "最终复测截图 → 记录确认 → 并发数",
        sub: "向量 + BM25(截图/并发数) 命中 · 属 E1",
        tag: "E1",
        tagBg: "#e7f5ed",
        tagInk: "#166246",
        stroke: "#a7d5be",
        groups: "event",
        dashed: false
      },
      {
        y: 142,
        title: "霁光服务 → 归档本地压测截图 → 台账",
        sub: "向量 + BM25(压测/截图) 命中 · 属 E1 · 含端点",
        tag: "E1",
        tagBg: "#e7f5ed",
        tagInk: "#166246",
        stroke: "#a7d5be",
        groups: "event entity",
        dashed: false
      },
      {
        y: 198,
        title: "实体画像直命：霁光推理服务",
        sub: "仅向量命中画像「本地推理压测服务」（非 BM25 字面）",
        tag: "画像",
        tagBg: "#e6f0f4",
        tagInk: "#214855",
        stroke: "#adc8d3",
        groups: "entity",
        dashed: false
      },
      {
        y: 260,
        title: "截图工具 → 默认导出格式 → PNG",
        sub: "仅 BM25 命中「截图」· 属 E9（无其他关系共同支持）",
        tag: "E9",
        tagBg: "#fdeeed",
        tagInk: "#993934",
        stroke: "#dfb6b3",
        groups: "blocked",
        dashed: true
      }
    ];

    midItems.forEach((item) => {
      const g = svgEl("g", { class: "g-item", "data-groups": item.groups });
      const rectAttrs = {
        x: 218,
        y: item.y,
        width: 344,
        height: 46,
        rx: 8,
        fill: item.dashed ? "#fffaf9" : "#ffffff",
        stroke: item.stroke,
        "stroke-width": 1.3
      };
      if (item.dashed) rectAttrs["stroke-dasharray"] = "4 3";
      g.appendChild(svgEl("rect", rectAttrs));
      g.appendChild(svgEl("text", { x: 230, y: item.y + 19, fill: item.dashed ? "#6c4b49" : "#172334", "font-size": 12.2, "font-weight": 700 }, item.title));
      g.appendChild(svgEl("text", { x: 230, y: item.y + 36, fill: "#5c6c7f", "font-size": 10.5 }, item.sub));
      g.appendChild(svgEl("rect", { x: 516, y: item.y + 7, width: 36, height: 18, rx: 9, fill: item.tagBg }));
      g.appendChild(svgEl("text", { x: 534, y: item.y + 20, "text-anchor": "middle", fill: item.tagInk, "font-size": 10.5, "font-weight": 750 }, item.tag));
      svg.appendChild(g);
    });

    // Col 3: 3 Interactive Buckets
    const buckets = [
      {
        y: 38,
        h: 86,
        mode: "event",
        pill: "事件晋级 · 3 ≥ 2 ✓",
        pillBg: "#e7f5ed",
        pillInk: "#166246",
        stroke: "#23875d",
        fill: "#f5fcf8",
        title: "霁光服务｜最终压测截图归档",
        sub1: "3 条关系指向同一 event_id",
        sub2: "→ 跨过门槛，进入 Jev 语义判断",
        dashed: false
      },
      {
        y: 142,
        h: 86,
        mode: "entity",
        pill: "实体晋级 · 3 ≥ 3 ✓",
        pillBg: "#e6f0f4",
        pillInk: "#214855",
        stroke: "#315e6d",
        fill: "#f6fafc",
        title: "霁光推理服务",
        sub1: "2 条关系端点 + 1 次画像向量直命",
        sub2: "→ 凑足 3 处支持，进入 Jev 判断",
        dashed: false
      },
      {
        y: 246,
        h: 68,
        mode: "blocked",
        pill: "门前淘汰 · 1 < 2 ✕",
        pillBg: "#fdeeed",
        pillInk: "#993934",
        stroke: "#c96a65",
        fill: "#fff9f8",
        title: "仅命中「截图」的无关事件 (E9)",
        sub1: "单条关系未达门槛，直接拦截",
        sub2: "",
        dashed: true
      }
    ];

    buckets.forEach((b) => {
      const g = svgEl("g", { class: "g-item g-bucket", "data-groups": b.mode, tabindex: 0, role: "button", "aria-label": `高亮查看：${b.pill} ${b.title}` });
      const rectAttrs = {
        x: 598,
        y: b.y,
        width: 220,
        height: b.h,
        rx: 10,
        fill: b.fill,
        stroke: b.stroke,
        "stroke-width": 1.5
      };
      if (b.dashed) rectAttrs["stroke-dasharray"] = "5 4";
      g.appendChild(svgEl("rect", rectAttrs));
      g.appendChild(svgEl("rect", { x: 610, y: b.y + 10, width: 120, height: 20, rx: 10, fill: b.pillBg }));
      g.appendChild(svgEl("text", { x: 670, y: b.y + 24, "text-anchor": "middle", fill: b.pillInk, "font-size": 11, "font-weight": 750 }, b.pill));
      g.appendChild(svgEl("text", { x: 610, y: b.y + 47, fill: "#172334", "font-size": 12.2, "font-weight": 750 }, b.title));
      g.appendChild(svgEl("text", { x: 610, y: b.y + 64, fill: "#5c6c7f", "font-size": 10.6 }, b.sub1));
      if (b.sub2) {
        g.appendChild(svgEl("text", { x: 610, y: b.y + 78, fill: b.pillInk, "font-size": 10.6, "font-weight": 650 }, b.sub2));
      }

      const toggleMode = () => setFocus(svg.dataset.focus === b.mode ? "all" : b.mode);
      g.addEventListener("click", toggleMode);
      g.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          toggleMode();
        }
      });
      svg.appendChild(g);
    });

    const scroll = el("div", "graph-viz-scroll");
    scroll.appendChild(svg);
    block.appendChild(scroll);
    block.appendChild(el("p", "graph-viz-note", "注：本次输入未出现「霁光」字面词——实体直命来自向量路（0.7 本次输入 + 0.3 上轮助手回复）语义命中实体画像；BM25 仅针对本次用户输入匹配「压测 / 截图 / 并发数」等关键词。本轮共 12 条事件/实体跨过门槛。"));
    return block;
  }

  function buildGraphDiffTable() {
    const wrap = el("div", "diff-block");
    wrap.appendChild(el("h3", "diff-title", "Mio 关系图谱 vs 常规 GraphRAG（为何不直接套现成方案）"));

    const scroller = el("div", "diff-table-wrap");
    const table = el("table", "diff-table");
    const thead = el("thead");
    const hr = el("tr");
    hr.appendChild(el("th", "", "维度"));
    hr.appendChild(el("th", "", "常规 GraphRAG（如 MS GraphRAG）"));
    hr.appendChild(el("th", "col-mio", "Mio 关系图谱（本系统）"));
    thead.appendChild(hr);

    const tbody = el("tbody");
    const rows = [
      [
        "检索单位",
        "检索实体节点（Local）或社区摘要报告（Global），面向静态文档库的全局问答。",
        "向量用「0.7 本次输入 + 0.3 上轮回复」、BM25 仅用本次输入，双路去重检索带 event_id 的关系整句与实体画像。"
      ],
      [
        "如何防噪",
        "从命中实体沿邻接边扩散；同名对象反复出现时，容易把预跑、改参、旧版等无关轮次一并拖入。",
        "多关系投票门槛：同一事件需 ≥2 条不同关系命中，独立实体需 ≥3 处支持（端点 + 直命），挡掉单点泛泛命中。"
      ],
      [
        "交给主模型",
        "拼装大量图谱三元组、社区摘要或原文切片塞进上下文。",
        "只注入选中的事件与实体精简线索；若缺具体数字或原图，由模型按需调用 deep_recall 回查 L0 原证。"
      ]
    ];

    rows.forEach(([dim, std, mio]) => {
      const tr = el("tr");
      const th = el("th", "", dim);
      th.scope = "row";
      tr.appendChild(th);
      tr.appendChild(el("td", "", std));
      tr.appendChild(el("td", "col-mio", mio));
      tbody.appendChild(tr);
    });

    table.append(thead, tbody);
    scroller.appendChild(table);
    wrap.appendChild(scroller);
    return wrap;
  }

  /* ---------------- All 12 Candidates Table (Step 3 Fold) ---------------- */
  function buildAllCandidatesTable() {
    const candidates = trace.retrieval.candidates || [];
    const passed = candidates.filter((c) => c.decision === "passed").length;
    const blocked = candidates.filter((c) => c.decision === "blocked").length;
    const deduped = candidates.filter((c) => c.injection === "deduplicated").length;

    const filterRow = el("div", "filter-row");
    const table = el("table", "trace-table");
    const thead = el("thead");
    const hr = el("tr");
    ["Graph 候选与命中依据", "Graph 分", "Jev 样例分", "判定", "样例说明"].forEach((h) => hr.appendChild(el("th", "", h)));
    thead.appendChild(hr);

    const tbody = el("tbody");
    const rows = [];
    candidates.forEach((c) => {
      const tr = el("tr");
      tr.dataset.decision = c.decision;
      tr.dataset.injection = c.injection;

      const td1 = el("td");
      const support = c.kind === "event"
        ? `事件 · ${c.relation_hits} 条关系命中`
        : `实体 · ${c.relation_hits} 条关系端点命中${c.direct_entity_hit ? " + 实体直命" : ""}`;
      td1.append(el("span", "cell-main", c.title), el("span", "cell-sub", support));
      tr.appendChild(td1);
      tr.appendChild(el("td", "", Number(c.retrieval_score).toFixed(2)));
      tr.appendChild(el("td", "", Number(c.relevance).toFixed(2)));

      const td4 = el("td");
      if (c.injection === "included") td4.appendChild(badge("已注入", "ok"));
      else if (c.injection === "deduplicated") td4.appendChild(badge("近期去重", "warn"));
      else td4.appendChild(badge("拦截", "bad"));
      tr.appendChild(td4);

      const reason = c.injection === "deduplicated" ? `${c.reason}（${c.injection_reason}）` : c.reason;
      tr.appendChild(el("td", "", reason));

      tbody.appendChild(tr);
      rows.push(tr);
    });
    table.append(thead, tbody);

    const setFilter = (id) => {
      filterRow.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.filter === id ? "true" : "false"));
      rows.forEach((r) => {
        const ok = id === "all"
          || (id === "passed" && r.dataset.decision === "passed")
          || (id === "blocked" && r.dataset.decision === "blocked")
          || (id === "deduplicated" && r.dataset.injection === "deduplicated");
        r.hidden = !ok;
      });
    };

    [
      ["all", `全部 (${candidates.length})`],
      ["passed", `通过 (${passed})`],
      ["blocked", `拦截 (${blocked})`],
      ["deduplicated", `去重 (${deduped})`]
    ].forEach(([id, label]) => {
      const btn = el("button", "filter-btn", label);
      btn.type = "button";
      btn.dataset.filter = id;
      btn.setAttribute("aria-pressed", id === "all" ? "true" : "false");
      btn.addEventListener("click", () => setFilter(id));
      filterRow.appendChild(btn);
    });

    const wrap = el("div", "table-scroll");
    wrap.appendChild(table);
    return [filterRow, wrap];
  }

  /* ---------------- Right Bottom: In-Place Data Inspector ---------------- */
  function renderInspector() {
    const ins = els.inspector;
    ins.replaceChildren();
    ins.style.animation = "none";
    void ins.offsetHeight;
    ins.style.animation = "";

    const budget = trace.budget;
    const step1 = trace.steps[0];
    const step2 = trace.steps[1];
    const step3 = trace.steps[2];

    const addHead = (title, meta, lead) => {
      const head = el("div", "ins-head");
      head.append(el("h2", "", title), el("span", "ins-meta", meta));
      ins.appendChild(head);
      if (lead) ins.appendChild(el("p", "ins-lead", lead));
    };

    if (currentStep === 1) {
      addHead(
        "01 · 接收输入并进入 Core 路由",
        `trigger: ${trace.turn.trigger} · ${trace.turn.model}`,
        "前端发送提问后只负责等待展示，后续关系召回、语义过滤、工具循环和预算控制全部由共享 Core 在后端接管。"
      );

      const switches = el("div", "chip-row");
      (trace.switches || []).forEach((s) => {
        switches.appendChild(el("span", `chip${s.enabled ? "" : " is-off"}`, s.label));
      });

      const io = el("div", "io-flow");
      io.append(
        ioRow("输入数据", el("div", "mono-block", trace.turn.user_text)),
        ioRow("运行配置", switches),
        ioRow("流向下一站", el("p", "", `携带 ${fmtNum(budget.retained_messages)} 条近期历史（${fmtNum(budget.history_tokens)} tok），按 Graph 路由进入关系召回阶段。`))
      );
      ins.appendChild(io);
    }

    if (currentStep === 2) {
      const candidates = trace.retrieval.candidates || [];
      const eventCount = candidates.filter((c) => c.kind === "event").length;
      const entityCount = candidates.filter((c) => c.kind === "entity").length;

      addHead(
        "02 · 关系命中与投票汇聚（Mio Graph 召回）",
        `产出 ${candidates.length} 条达标候选（${eventCount} 事件 + ${entityCount} 实体）`,
        "不先找实体再做多跳扩散，而是直接用问题去匹配带事件 ID 的关系整句；同一事件至少需要 2 条不同关系命中，才能进入下一步语义判断。"
      );

      ins.appendChild(buildGraphConvergenceVisual());
      ins.appendChild(buildGraphDiffTable());
    }

    if (currentStep === 3) {
      const candidates = trace.retrieval.candidates || [];
      const threshold = Number(trace.retrieval.threshold) || 0.45;
      const passed = candidates.filter((c) => c.decision === "passed");
      const blocked = candidates.filter((c) => c.decision === "blocked");
      const included = candidates.filter((c) => c.injection === "included");
      const deduped = candidates.filter((c) => c.injection === "deduplicated");
      const topBlocked = [...blocked].sort((a, b) => Number(b.retrieval_score) - Number(a.retrieval_score))[0];
      const keyItems = [...included, ...deduped, ...(topBlocked ? [topBlocked] : [])];

      const limit = Number(budget.context_limit_tokens) || 32768;
      const target = Number(budget.history_soft_target_tokens) || 10000;
      const used = Number(step1.prompt_tokens) || 612;

      addHead(
        "03 · JevK5-4B 语义过滤、历史去重与上下文组装",
        `输入 ${fmtNum(used)} / ${fmtNum(limit)} tok · 样例阈值 ${threshold.toFixed(2)}`,
        "关系投票留下 12 条达标候选，其中「第一轮预跑」也有 3 条关系命中。本轮由 Jev 区分最终轮与预跑，再对照左侧历史去重并组装首轮 Prompt。Jev 不可用或超时无法完成筛选时，运行时自动沿用 Graph 候选排序。"
      );

      const funnel = el("div", "funnel-inline");
      funnel.append(
        el("span", "funnel-pill", `${candidates.length} 条达标候选`),
        el("span", "funnel-arrow", "→"),
        el("span", "funnel-pill", `Jev 留 ${passed.length} 条（拦 ${blocked.length}）`),
        el("span", "funnel-arrow", "→"),
        el("span", "funnel-pill", `去重后注入 ${included.length} 条`)
      );

      const list = el("ul", "data-list");
      keyItems.forEach((c) => {
        const li = el("li", "data-item");
        let label = "拦截";
        let kind = "bad";
        let desc = `${c.relation_hits} 条关系命中仍被 Jev 拦下：${c.reason}`;
        if (c.injection === "included") {
          label = "已注入";
          kind = "ok";
          desc = c.reason;
        } else if (c.injection === "deduplicated") {
          label = "近期去重";
          kind = "warn";
          desc = `${c.injection_reason}（见左侧高亮历史）`;
        }
        li.append(badge(label, kind), el("span", "data-title", c.title));
        const sc = el("span", "data-score");
        sc.append(document.createTextNode(`Graph ${Number(c.retrieval_score).toFixed(2)} → Jev `), el("b", "", Number(c.relevance).toFixed(2)));
        li.append(sc, el("p", "data-desc", desc));
        list.appendChild(li);
      });

      const track = el("div", "bar-track");
      const fill = el("div", "bar-fill");
      fill.style.width = `${Math.min(100, (used / limit) * 100)}%`;
      const mark = el("span", "bar-target");
      mark.style.left = `${Math.min(100, (target / limit) * 100)}%`;
      track.append(fill, mark);

      const legend = el("div", "bar-legend");
      legend.append(
        el("span", "", `首轮输入 ${fmtNum(used)} tokens（含 ${fmtNum(budget.retained_messages)} 条历史 · ${fmtNum(budget.history_tokens)} tok）`),
        el("span", "warn-key", `红线：${fmtNum(target)} 软目标`)
      );

      const toolRow = el("div", "chip-row");
      (step1.request?.tools || []).forEach((t) => {
        toolRow.appendChild(badge(t.function?.name || "tool", "muted"));
      });

      const io = el("div", "io-flow");
      io.append(
        ioRow("语义漏斗", [funnel, list]),
        ioRow("注入线索", [
          el("div", "mono-block", trace.retrieval.memory_context),
          el("p", "callout-note", "关键缺口：注入线索只说明「结果保存在结项截图中」，没有具体并发数 → 触发下一步主动调用 deep_recall。")
        ]),
        ioRow("预算与工具", [track, legend, toolRow])
      );
      ins.appendChild(io);
      ins.appendChild(fold(`展开全部 ${candidates.length} 条达标候选明细`, buildAllCandidatesTable()));
    }

    if (currentStep === 4) {
      const call = step1.response?.message?.tool_calls?.[0];
      const args = parseJson(call?.function?.arguments) || {};
      const res = parseJson(step1.tool_result?.content) || {};

      addHead(
        "04 · Main #1 发起语义搜索（deep_recall · search）",
        `输入 ${fmtNum(step1.prompt_tokens)} → ${fmtNum(step2.prompt_tokens)} tok`,
        "主模型不猜测数字，而是生成检索词调用工具；运行时查找事件并保留内部 ID，只向模型暴露当前页编号。"
      );

      const list = el("ul", "data-list");
      (res.candidates || []).forEach((c) => {
        const li = el("li", "data-item");
        li.append(
          badge(`#${c.candidate_index}`, c.candidate_index === 1 ? "ok" : "muted"),
          el("span", "data-title", c.title),
          el("span", "data-score", c.candidate_index === 1 ? "下一步选中" : "干扰项"),
          el("p", "data-desc", c.hint || "")
        );
        list.appendChild(li);
      });

      const io = el("div", "io-flow");
      io.append(
        ioRow("模型调用", el("div", "mono-block", `${call?.function?.name || "deep_recall"}(action="${args.action}", query="${args.query}")`)),
        ioRow("Runtime 返回", list)
      );
      ins.appendChild(io);
    }

    if (currentStep === 5) {
      const call = step2.response?.message?.tool_calls?.[0];
      const args = parseJson(call?.function?.arguments) || {};
      const res = parseJson(step2.tool_result?.content) || {};

      addHead(
        "05 · Main #2 展开候选 #1，回查 L0 原始证据",
        `输入 ${fmtNum(step2.prompt_tokens)} → ${fmtNum(step3.prompt_tokens)} tok`,
        "主模型选定编号 #1；运行时代码解析为内部来源引用，直接拉回不可变 L0 原话和压测截图元数据。"
      );

      const stack = el("div", "quote-stack");
      (res.excerpts || []).forEach((ex) => {
        const q = el("blockquote", "quote-line");
        q.append(el("strong", "", `${ex.level || "L0"} · ${ex.role}`), el("p", "", ex.text));
        stack.appendChild(q);
      });
      (res.images || []).forEach((img) => {
        const box = el("div", "img-strip");
        box.append(
          badge("L0 关联图片", "ok"),
          el("strong", "", img.label || img.id),
          el("span", "", `${img.width}×${img.height} · ${img.caption}`)
        );
        stack.appendChild(box);
      });

      const io = el("div", "io-flow");
      io.append(
        ioRow("模型调用", el("div", "mono-block", `${call?.function?.name || "deep_recall"}(action="${args.action}", candidate_index=${args.candidate_index})`)),
        ioRow("L0 原证回注", stack)
      );
      ins.appendChild(io);
    }

    if (currentStep === 6) {
      const limit = Number(budget.context_limit_tokens) || 32768;
      const target = Number(budget.history_soft_target_tokens) || 10000;
      const finalTok = Number(step3.prompt_tokens) || 1114;
      const persona = trace.final.persona;
      const unchanged = persona.before === persona.after && (!persona.changes || persona.changes.length === 0);

      addHead(
        "06 · Main #3 核对原证生成答复，并投递回前端",
        `输入 ${fmtNum(finalTok)} / 输出 ${fmtNum(step3.completion_tokens)} tok`,
        "主模型基于 L0 原话与截图元数据生成准确回答，经 Core 写入证据后投递至左侧对话窗口。"
      );

      const track = el("div", "bar-track");
      const fill = el("div", "bar-fill");
      fill.style.width = `${Math.min(100, (finalTok / limit) * 100)}%`;
      const mark = el("span", "bar-target");
      mark.style.left = `${Math.min(100, (target / limit) * 100)}%`;
      track.append(fill, mark);

      const legend = el("div", "bar-legend");
      legend.append(
        el("span", "", `三步输入增长：${fmtNum(step1.prompt_tokens)} → ${fmtNum(step2.prompt_tokens)} → ${fmtNum(finalTok)} / ${fmtNum(limit)} tok`),
        el("span", "warn-key", `红线：${fmtNum(target)} 软目标`)
      );

      const io = el("div", "io-flow");
      io.append(
        ioRow("最终输出", el("div", "answer-preview", trace.final.answer)),
        ioRow("Token 轨迹", [track, legend]),
        ioRow("状态收尾", el("p", "", `Persona：${unchanged ? "本轮未调用修改工具，前后快照一致。" : "本轮已更新。"}`))
      );
      ins.appendChild(io);
    }

    const foot = el("div", "ins-foot");
    foot.appendChild(el("span", "ins-hint", "支持键盘 ← / → 切换步骤，或直接点击上方数据流节点"));
    if (currentStep < 6) {
      const next = el("button", "btn btn-primary", `下一步：0${currentStep + 1} ${NODES[currentStep].name} →`);
      next.type = "button";
      next.addEventListener("click", () => {
        stopAuto();
        goTo(currentStep + 1);
      });
      foot.appendChild(next);
    } else {
      const replay = el("button", "btn", "↺ 回到第 1 步重新看一遍");
      replay.type = "button";
      replay.addEventListener("click", () => {
        stopAuto();
        goTo(1);
      });
      foot.appendChild(replay);
    }
    ins.appendChild(foot);
  }

  /* ---------------- Navigation & Playback ---------------- */
  function stopAuto() {
    if (autoTimer) {
      clearInterval(autoTimer);
      autoTimer = null;
    }
    els.btnAuto.textContent = "▶ 自动播放";
    els.btnAuto.classList.remove("btn-playing");
  }

  function startAuto() {
    if (autoTimer) {
      stopAuto();
      return;
    }
    if (currentStep >= NODES.length) {
      goTo(1);
    }
    els.btnAuto.textContent = "❚❚ 暂停";
    els.btnAuto.classList.add("btn-playing");
    autoTimer = setInterval(() => {
      if (currentStep < NODES.length) {
        goTo(currentStep + 1);
      } else {
        stopAuto();
      }
    }, AUTO_MS);
  }

  function goTo(step) {
    currentStep = Math.max(1, Math.min(NODES.length, step));
    els.stepCounter.textContent = `${currentStep} / ${NODES.length}`;
    els.btnPrev.disabled = currentStep <= 1;
    els.btnNext.disabled = currentStep >= NODES.length;
    updateFlowStates();
    renderChat();
    renderInspector();
  }

  function init() {
    const data = window.MIO_TRACE_SAMPLE;
    if (!data || data.synthetic !== true || !Array.isArray(data.steps) || data.steps.length < 3) {
      els.loading.hidden = true;
      els.error.hidden = false;
      els.errorMessage.textContent = "未检测到有效的 assets/js/trace-sample.js 本地样本。";
      return;
    }
    trace = data;
    els.flowMeta.textContent = `${data.turn.model} · ${data.steps.length} 次模型请求`;
    buildFlowNodes();
    els.loading.hidden = true;
    els.workspace.hidden = false;
    goTo(1);
  }

  els.btnPrev.addEventListener("click", () => { stopAuto(); goTo(currentStep - 1); });
  els.btnNext.addEventListener("click", () => { stopAuto(); goTo(currentStep + 1); });
  els.btnAuto.addEventListener("click", startAuto);

  document.addEventListener("keydown", (e) => {
    if (e.target && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
    if (e.key === "ArrowRight") { stopAuto(); goTo(currentStep + 1); }
    if (e.key === "ArrowLeft") { stopAuto(); goTo(currentStep - 1); }
  });

  init();
}());
