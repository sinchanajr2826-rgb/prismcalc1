/* PrismCalc — Paste-First Interactive UI + Background Web Worker Controller */
(function () {
  "use strict";

  const HISTORY_KEY = "prismcalc_history_v1";
  const THEME_KEY = "prismcalc_theme_v1";
  const WELCOME_KEY = "prismcalc_welcome_hidden_v1";
  const MAX_HISTORY = 50;

  // ---------- Cheat Sheet Data (1st-Year Engineering) ----------
  const CHEAT_DATA = {
    diff: [
      { name: "Power Rule", formula: "d/dx(xⁿ) = n·xⁿ⁻¹", tip: "Bring exponent down, subtract 1", tryQ: "Find the derivative of x^5 - 4x^3 + 2x" },
      { name: "Product Rule", formula: "(u·v)' = u'v + uv'", tip: "Two multiplied functions", tryQ: "Differentiate x^2 * sin(x)" },
      { name: "Quotient Rule", formula: "(u/v)' = (u'v − uv') / v²", tip: "Low d-high minus high d-low", tryQ: "Find the derivative of (x^2 + 1)/(x - 1)" },
      { name: "Chain Rule", formula: "d/dx f(g(x)) = f'(g)·g'", tip: "Outer derivative × inner derivative", tryQ: "Differentiate sin(3x^2 + 1)" },
      { name: "Exponential", formula: "d/dx(eᵃˣ) = a·eᵃˣ", tip: "Multiply by inner exponent slope", tryQ: "Find the derivative of e^(2x) * cos(x)" },
      { name: "Natural Log", formula: "d/dx(ln u) = u'/u", tip: "Derivative over original inside", tryQ: "Differentiate ln(x^2 + 4)" }
    ],
    int: [
      { name: "Power Rule", formula: "∫ xⁿ dx = xⁿ⁺¹/(n+1) + C", tip: "Works for all n ≠ −1", tryQ: "Integrate 4x^3 - 6x + 5 dx" },
      { name: "Logarithmic", formula: "∫ 1/x dx = ln|x| + C", tip: "Special case when exponent is −1", tryQ: "Integrate 1/(2x + 3) dx" },
      { name: "Definite Area", formula: "∫ₐᵇ f(x) dx = F(b) − F(a)", tip: "Fundamental Theorem of Calculus", tryQ: "Integrate x^2 + sin(x) from 0 to pi" },
      { name: "Trig Integral", formula: "∫ sin(ax) dx = −cos(ax)/a", tip: "Divide by coefficient a", tryQ: "Integrate sin(2x) + cos(x) from 0 to pi/2" },
      { name: "Inverse Tan", formula: "∫ 1/(x²+a²) dx = (1/a)atan(x/a)", tip: "Classic engineering denominator", tryQ: "Integrate 1/(x^2 + 4) from 0 to 2" },
      { name: "By Parts", formula: "∫ x·eˣ dx = eˣ(x − 1) + C", tip: "ILATE rule for product integrals", tryQ: "Integrate x * e^x from 0 to 1" }
    ],
    graph: [
      { name: "Critical Points", formula: "f'(x) = 0", tip: "Where slope flattens (max/min)", tryQ: "Plot and describe y = x^3 - 3x" },
      { name: "Concavity", formula: "f''(x) > 0 → ∪, < 0 → ∩", tip: "Sign change = inflection point", tryQ: "Describe the graph of y = x^4 - 4x^2" },
      { name: "Damped Wave", formula: "y = e⁻ᵃˣ·sin(x)", tip: "Common in circuits & vibrations", tryQ: "Plot and describe y = e^(-0.2*x) * sin(x)" },
      { name: "Asymptotes", formula: "Denominator → 0", tip: "Sharp vertical jump/break", tryQ: "Plot and describe y = 1/(x - 2)" },
      { name: "Even Symmetry", formula: "f(−x) = f(x)", tip: "Mirror image across y-axis", tryQ: "Describe the graph of y = cos(x) + 0.2*x^2" },
      { name: "Odd Symmetry", formula: "f(−x) = −f(x)", tip: "180° rotational symmetry", tryQ: "Describe the graph of y = sin(x) / (x^2 + 1)" }
    ],
    paste: [
      { name: "Copy from PDF", formula: "∫₀^π x² dx  or  x³ − 2x", tip: "Unicode superscripts & symbols work!", tryQ: "∫₀^π (x² + 1) dx" },
      { name: "Word Problems", formula: "Find the derivative of ...", tip: "Just paste the whole sentence", tryQ: "Find the derivative of 3x^3 - 2x^2 + 7" },
      { name: "Limits in Text", formula: "... from 0 to 2", tip: "Also supports 'from 0 to pi/2'", tryQ: "Integrate cos(x) from 0 to pi/2" },
      { name: "Quick Sums", formula: "(120 * 15) / 6 + sqrt(81)", tip: "Handles trig, logs, powers, factorial", tryQ: "Calculate (120 * 15) / 6 + sqrt(81) + 5!" },
      { name: "Equations", formula: "x^2 - 7x + 12 = 0", tip: "Finds real & complex roots", tryQ: "Solve x^2 - 7x + 12 = 0" },
      { name: "Keyboard Shortcut", formula: "Ctrl + Enter", tip: "Runs background solver instantly", tryQ: "Evaluate d/dx (tan(x) + ln(x))" }
    ]
  };

  // ---------- DOM Elements ----------
  const el = {
    questionInput: document.getElementById("questionInput"),
    inputZone: document.getElementById("inputZone"),
    pasteBtn: document.getElementById("pasteBtn"),
    clearBtn: document.getElementById("clearBtn"),
    solveBtn: document.getElementById("solveBtn"),
    autoSolveOnPaste: document.getElementById("autoSolveOnPaste"),
    detectChip: document.getElementById("detectChip"),
    detectLabel: document.getElementById("detectLabel"),
    parsedPreviewText: document.getElementById("parsedPreviewText"),
    boundsBar: document.getElementById("boundsBar"),
    boundLower: document.getElementById("boundLower"),
    boundUpper: document.getElementById("boundUpper"),
    modePills: document.querySelectorAll(".mode-pill"),

    engineStatus: document.getElementById("engineStatus"),
    statusText: document.getElementById("statusText"),
    pipelineCard: document.getElementById("pipelineCard"),
    workerBadge: document.getElementById("workerBadge"),
    pipelineTitle: document.getElementById("pipelineTitle"),
    pipelineTime: document.getElementById("pipelineTime"),
    pipeSteps: document.querySelectorAll(".pipe-step"),
    stageParseMsg: document.getElementById("stageParseMsg"),
    stageClassifyMsg: document.getElementById("stageClassifyMsg"),
    stageComputeMsg: document.getElementById("stageComputeMsg"),
    stageAnalyzeMsg: document.getElementById("stageAnalyzeMsg"),

    errorBanner: document.getElementById("errorBanner"),
    errorTitle: document.getElementById("errorTitle"),
    errorMessage: document.getElementById("errorMessage"),

    introBento: document.getElementById("introBento"),
    resultsSection: document.getElementById("resultsSection"),
    answerCard: document.getElementById("answerCard"),
    resultTopicPill: document.getElementById("resultTopicPill"),
    resultExecBadge: document.getElementById("resultExecBadge"),
    resultQuestionEcho: document.getElementById("resultQuestionEcho"),
    answerLabel: document.getElementById("answerLabel"),
    answerMain: document.getElementById("answerMain"),
    answerSub: document.getElementById("answerSub"),
    answerVerification: document.getElementById("answerVerification"),
    copyAnswerBtn: document.getElementById("copyAnswerBtn"),
    sendToGraphBtn: document.getElementById("sendToGraphBtn"),
    diffAgainBtn: document.getElementById("diffAgainBtn"),

    stepsCount: document.getElementById("stepsCount"),
    stepsList: document.getElementById("stepsList"),

    graphTitle: document.getElementById("graphTitle"),
    graphCanvas: document.getElementById("graphCanvas"),
    hoverReadout: document.getElementById("hoverReadout"),
    zoomInBtn: document.getElementById("zoomInBtn"),
    zoomOutBtn: document.getElementById("zoomOutBtn"),
    resetViewBtn: document.getElementById("resetViewBtn"),
    exportPngBtn: document.getElementById("exportPngBtn"),
    toggleMain: document.getElementById("toggleMain"),
    toggleDeriv: document.getElementById("toggleDeriv"),
    toggleSecond: document.getElementById("toggleSecond"),
    toggleArea: document.getElementById("toggleArea"),
    togglePoints: document.getElementById("togglePoints"),
    rangeBtns: document.querySelectorAll(".range-btn"),
    monoBar: document.getElementById("monoBar"),
    monoTicks: document.getElementById("monoTicks"),

    curveFamilyBadge: document.getElementById("curveFamilyBadge"),
    describeSummary: document.getElementById("describeSummary"),
    graphFactsGrid: document.getElementById("graphFactsGrid"),

    historyList: document.getElementById("historyList"),
    clearHistoryBtn: document.getElementById("clearHistoryBtn"),
    openHistoryFromCardBtn: document.getElementById("openHistoryFromCardBtn"),
    historyPanelToggle: document.getElementById("historyPanelToggle"),
    historyCountBadge: document.getElementById("historyCountBadge"),
    historyBackdrop: document.getElementById("historyBackdrop"),
    historyPanel: document.getElementById("historyPanel"),
    closeHistoryPanelBtn: document.getElementById("closeHistoryPanelBtn"),
    hpStatTotal: document.getElementById("hpStatTotal"),
    hpStatPinned: document.getElementById("hpStatPinned"),
    hpStatAvg: document.getElementById("hpStatAvg"),
    hpSearchInput: document.getElementById("hpSearchInput"),
    hpFilters: document.querySelectorAll(".hp-filter"),
    hpList: document.getElementById("hpList"),
    hpExportBtn: document.getElementById("hpExportBtn"),
    hpClearUnpinnedBtn: document.getElementById("hpClearUnpinnedBtn"),
    hpClearAllBtn: document.getElementById("hpClearAllBtn"),
    quickCmdBtn: document.getElementById("quickCmdBtn"),
    helpModalBtn: document.getElementById("helpModalBtn"),
    themeToggleBtn: document.getElementById("themeToggleBtn"),
    themeToggleIcon: document.getElementById("themeToggleIcon"),
    welcomeStrip: document.getElementById("welcomeStrip"),
    welcomeQuickDemoBtn: document.getElementById("welcomeQuickDemoBtn"),
    dismissWelcomeBtn: document.getElementById("dismissWelcomeBtn"),
    viewSwitcher: document.getElementById("viewSwitcher"),
    vsPills: document.querySelectorAll(".vs-pill"),
    studySection: document.getElementById("studySection"),
    mobileTabs: document.querySelectorAll(".mob-tab"),
    modalBackdrop: document.getElementById("modalBackdrop"),
    appModal: document.getElementById("appModal"),
    modalTag: document.getElementById("modalTag"),
    modalTitle: document.getElementById("modalTitle"),
    modalSearchWrap: document.getElementById("modalSearchWrap"),
    modalSearchInput: document.getElementById("modalSearchInput"),
    modalBody: document.getElementById("modalBody"),
    closeModalBtn: document.getElementById("closeModalBtn"),
    toastStack: document.getElementById("toastStack"),
    cheatTabs: document.querySelectorAll(".cheat-tab"),
    cheatContent: document.getElementById("cheatContent")
  };

  let currentMode = "auto";
  let currentResult = null;
  let worker = null;
  let workerSupported = false;
  let activeRunId = 0;
  let historyFilter = "all";
  let historySearch = "";
  let clearAllConfirmTimer = null;
  let activeModalKind = null;

  // ---------- Initialize Inline Blob Web Worker ----------
  function initBackgroundWorker() {
    try {
      const factorySrc = window.createPrismMathEngine.toString();
      const workerCode = `
        "use strict";
        ${factorySrc}
        const engine = createPrismMathEngine();
        self.onmessage = function(e) {
          const { id, payload } = e.data;
          try {
            const result = engine.solveQuestion(payload);
            self.postMessage({ id, result });
          } catch (err) {
            self.postMessage({
              id,
              result: { ok: false, stage: "compute", error: err && err.message ? err.message : "Unexpected solver error." }
            });
          }
        };
      `;
      const blob = new Blob([workerCode], { type: "application/javascript" });
      const url = URL.createObjectURL(blob);
      worker = new Worker(url);
      workerSupported = true;
      el.workerBadge.textContent = "WEB WORKER";
      el.statusText.textContent = "Background Worker Ready";
    } catch (_) {
      worker = null;
      workerSupported = false;
      el.workerBadge.textContent = "ASYNC ENGINE";
      el.statusText.textContent = "Background Engine Ready";
    }
  }

  // ---------- Initialize Graph Plotter ----------
  const plotter = new window.PrismGraphPlotter(
    el.graphCanvas,
    el.hoverReadout,
    (xMin, xMax) => {
      if (!currentResult || !currentResult.graph) return;
      // Re-analyze curve smoothly in-place when user pans/zooms
      try {
        const g = currentResult.graph;
        const ast = window.PrismEngine.parseExpression(g.expr);
        const d1 = g.derivExpr ? window.PrismEngine.parseExpression(g.derivExpr) : null;
        const d2 = g.secondExpr ? window.PrismEngine.parseExpression(g.secondExpr) : null;
        const an = window.PrismEngine.analyzeCurve(ast, d1, d2, g.variable, xMin, xMax);
        g.analysis = an;
        plotter.state.analysis = an;
        renderGraphDescription(an, g.variable);
      } catch (_) {}
    }
  );

  // ---------- Helpers ----------
  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function delay(ms) {
    return new Promise((res) => setTimeout(res, ms));
  }

  function setStatus(state, text) {
    el.engineStatus.classList.remove("busy", "error");
    if (state === "busy") el.engineStatus.classList.add("busy");
    if (state === "error") el.engineStatus.classList.add("error");
    el.statusText.textContent = text;
  }

  function setPipeStage(stage, status) {
    el.pipeSteps.forEach((step) => {
      if (step.dataset.stage === stage) {
        step.classList.remove("active", "done", "fail");
        if (status) step.classList.add(status);
      }
    });
  }

  function resetPipeline() {
    el.pipeSteps.forEach((step) => step.classList.remove("active", "done", "fail"));
    el.stageParseMsg.textContent = "Strip words & normalize math";
    el.stageClassifyMsg.textContent = "Calculus, graph, or arithmetic";
    el.stageComputeMsg.textContent = "Symbolic rules + numeric check";
    el.stageAnalyzeMsg.textContent = "Roots, slopes & curve notes";
  }

  function intentMeta(intent) {
    switch (intent) {
      case "differentiate": return { icon: "∂", label: "Detected: Differentiation (d/dx)" };
      case "integrate_definite": return { icon: "∫", label: "Detected: Definite Integral (area)" };
      case "integrate_indefinite": return { icon: "∫", label: "Detected: Indefinite Integral (+ C)" };
      case "graph": return { icon: "📈", label: "Detected: Graph & Curve Description" };
      case "solve": return { icon: "🧩", label: "Detected: Equation / Root Solver" };
      case "evaluate": return { icon: "🧮", label: "Detected: Numeric Calculation" };
      default: return { icon: "💡", label: "Waiting for a sum — paste anything!" };
    }
  }

  // ---------- Live Detection Preview ----------
  function updateLivePreview() {
    const raw = el.questionInput.value.trim();
    el.detectChip.className = "detect-chip";
    if (!raw) {
      el.detectLabel.textContent = "Waiting for a sum — paste anything!";
      el.parsedPreviewText.textContent = "Type or paste a question to see how PrismCalc reads it before solving.";
      if (currentMode !== "integrate") el.boundsBar.classList.add("hidden");
      return;
    }

    const parsed = window.PrismEngine.parseUserQuestion(
      raw,
      currentMode,
      el.boundLower.value,
      el.boundUpper.value
    );

    if (!parsed.ok) {
      el.detectLabel.textContent = "Still typing... check syntax";
      el.parsedPreviewText.textContent = parsed.error;
      return;
    }

    const meta = intentMeta(parsed.intent);
    el.detectChip.classList.add(`type-${parsed.intent}`);
    el.detectLabel.textContent = `${meta.icon} ${meta.label}`;

    if (parsed.intent === "integrate_definite") {
      el.parsedPreviewText.textContent = `∫ [${parsed.lowerStr} → ${parsed.upperStr}] (${parsed.prettyExpr}) d${parsed.variable}`;
      el.boundsBar.classList.remove("hidden");
    } else if (parsed.intent === "integrate_indefinite") {
      el.parsedPreviewText.textContent = `∫ (${parsed.prettyExpr}) d${parsed.variable}  (+ optional limits below)`;
      el.boundsBar.classList.remove("hidden");
    } else if (parsed.intent === "differentiate") {
      el.parsedPreviewText.textContent = `d/d${parsed.variable} ( ${parsed.prettyExpr} )`;
      if (currentMode !== "integrate") el.boundsBar.classList.add("hidden");
    } else if (parsed.intent === "solve") {
      el.parsedPreviewText.textContent = `Solve  ${parsed.prettyExpr} = 0  for ${parsed.variable}`;
      if (currentMode !== "integrate") el.boundsBar.classList.add("hidden");
    } else if (parsed.intent === "evaluate") {
      el.parsedPreviewText.textContent = `Evaluate  ${parsed.prettyExpr}`;
      if (currentMode !== "integrate") el.boundsBar.classList.add("hidden");
    } else {
      el.parsedPreviewText.textContent = `Plot & describe  y = ${parsed.prettyExpr}`;
      if (currentMode !== "integrate") el.boundsBar.classList.add("hidden");
    }
  }

  // ---------- Run Solver Off-Thread ----------
  function runSolverAsync(payload) {
    return new Promise((resolve) => {
      const id = ++activeRunId;
      if (workerSupported && worker) {
        const handler = (e) => {
          if (e.data && e.data.id === id) {
            worker.removeEventListener("message", handler);
            resolve(e.data.result);
          }
        };
        worker.addEventListener("message", handler);
        worker.postMessage({ id, payload });
      } else {
        setTimeout(() => {
          try {
            resolve(window.PrismEngine.solveQuestion(payload));
          } catch (err) {
            resolve({ ok: false, stage: "compute", error: err.message });
          }
        }, 12);
      }
    });
  }

  // ---------- Main Solve Flow with Animated Background Pipeline ----------
  async function solveCurrent(overrideRaw) {
    const raw = typeof overrideRaw === "string" ? overrideRaw : el.questionInput.value.trim();
    if (!raw) {
      el.questionInput.focus();
      el.inputZone.classList.add("paste-flash");
      setTimeout(() => el.inputZone.classList.remove("paste-flash"), 500);
      return;
    }

    if (typeof overrideRaw === "string") {
      el.questionInput.value = overrideRaw;
      updateLivePreview();
    }

    el.errorBanner.classList.add("hidden");
    resetPipeline();
    el.solveBtn.disabled = true;
    setStatus("busy", "Solving in background...");
    el.pipelineTitle.textContent = workerSupported
      ? "Running in Background Web Worker..."
      : "Running Async Background Engine...";
    el.pipelineTime.textContent = "Working...";

    // Kick off actual off-thread solve immediately while animating stages smoothly
    const solvePromise = runSolverAsync({
      raw,
      mode: currentMode,
      lower: el.boundLower.value.trim(),
      upper: el.boundUpper.value.trim(),
      viewRange: [-6.283, 6.283]
    });

    // Stage 1: Parse
    setPipeStage("parse", "active");
    el.stageParseMsg.textContent = "Cleaning copied symbols...";
    await delay(90);

    const preview = window.PrismEngine.parseUserQuestion(raw, currentMode, el.boundLower.value, el.boundUpper.value);
    if (!preview.ok) {
      setPipeStage("parse", "fail");
      el.stageParseMsg.textContent = "Could not parse input";
      el.solveBtn.disabled = false;
      setStatus("error", "Check Input Syntax");
      el.pipelineTitle.textContent = "Paused — needs a small fix";
      el.pipelineTime.textContent = "Input error";
      showError("Could not read that question", preview.error);
      return;
    }

    setPipeStage("parse", "done");
    el.stageParseMsg.textContent = `Parsed: ${preview.prettyExpr.slice(0, 26)}`;

    // Stage 2: Classify
    setPipeStage("classify", "active");
    const meta = intentMeta(preview.intent);
    el.stageClassifyMsg.textContent = meta.label.replace("Detected: ", "");
    await delay(90);
    setPipeStage("classify", "done");

    // Stage 3: Compute (await Web Worker result)
    setPipeStage("compute", "active");
    el.stageComputeMsg.textContent = "Running symbolic & numeric math...";
    const result = await solvePromise;
    await delay(80);

    if (!result.ok) {
      setPipeStage("compute", "fail");
      el.stageComputeMsg.textContent = "Solver error";
      el.solveBtn.disabled = false;
      setStatus("error", "Calculation Error");
      el.pipelineTime.textContent = "Failed";
      showError("Could not solve that sum", result.error);
      return;
    }

    setPipeStage("compute", "done");
    el.stageComputeMsg.textContent = `Done in ${result.elapsedMs} ms`;

    // Stage 4: Graph & Describe
    setPipeStage("analyze", "active");
    el.stageAnalyzeMsg.textContent = "Plotting & writing curve notes...";
    await delay(90);

    renderResult(result);
    saveToHistory(result);

    setPipeStage("analyze", "done");
    el.stageAnalyzeMsg.textContent = `${result.graph.analysis.family} ready`;
    el.pipelineTitle.textContent = "Solved cleanly in background!";
    el.pipelineTime.textContent = `${workerSupported ? "Web Worker" : "Async"} · ${result.elapsedMs} ms`;
    setStatus("ready", `Solved in ${result.elapsedMs} ms`);
    el.solveBtn.disabled = false;
  }

  function showError(title, msg) {
    el.errorTitle.textContent = title;
    el.errorMessage.textContent = msg;
    el.errorBanner.classList.remove("hidden");
  }

  // ---------- Render Results Bento Dashboard ----------
  function renderResult(res) {
    currentResult = res;
    // Update results UI
    el.introBento.classList.add("hidden");
    el.viewSwitcher.classList.remove("hidden");
    el.resultsSection.classList.remove("hidden");

    el.answerCard.className = `card answer-card theme-${res.theme}`;
    el.resultTopicPill.textContent = res.topicLabel;
    el.resultExecBadge.textContent = `${workerSupported ? "Worker" : "Async"} · ${res.elapsedMs} ms`;
    el.resultQuestionEcho.textContent = `Q: ${res.raw}`;
    el.answerLabel.textContent = res.answerLabel;
    el.answerMain.textContent = res.answerMain;
    el.answerSub.textContent = res.answerSub || "";
    el.answerVerification.textContent = res.verification || "";

    el.sendToGraphBtn.disabled = !res.answerExprForFollowup;
    el.diffAgainBtn.disabled = !res.answerExprForFollowup;

    // Steps list
    el.stepsCount.textContent = `${res.steps.length} step${res.steps.length !== 1 ? "s" : ""}`;
    el.stepsList.innerHTML = res.steps
      .map(
        (s, idx) => `
      <li class="step-item">
        <div class="step-index">${idx + 1}</div>
        <div class="step-body">
          <div class="step-title">
            ${escapeHtml(s.title)}
            ${s.rule ? `<span class="step-rule">${escapeHtml(s.rule)}</span>` : ""}
          </div>
          <div class="step-detail">${escapeHtml(s.detail)}</div>
          ${s.math ? `<div class="step-math">${escapeHtml(s.math)}</div>` : ""}
        </div>
      </li>`
      )
      .join("");

    // Graph overlays sensible defaults
    const isDiff = res.intent === "differentiate";
    const isIntDef = res.intent === "integrate_definite";
    el.toggleMain.checked = true;
    el.toggleDeriv.checked = isDiff;
    el.toggleArea.checked = isIntDef;
    el.togglePoints.checked = res.intent !== "evaluate";
    plotter.setOptions({
      showMain: true,
      showDeriv: isDiff,
      showSecond: el.toggleSecond.checked,
      showArea: isIntDef,
      showPoints: res.intent !== "evaluate"
    });

    el.graphTitle.textContent = `Plot of y = ${res.prettyExpr}`;
    plotter.setData(res.graph);
    renderGraphDescription(res.graph.analysis, res.graph.variable);
    setTimeout(() => plotter.resize(), 40);
  }

  function renderGraphDescription(an, v) {
    el.curveFamilyBadge.textContent = an.family;
    el.describeSummary.textContent = an.summary;

    const facts = [
      { label: "Domain (in view)", val: an.domain, cls: "hl-cobalt" },
      { label: "Observed Range", val: an.range, cls: "hl-mint" },
      {
        label: "Intercepts",
        val: `y: ${an.yIntercept !== null ? `(0, ${an.yIntercept})` : "none"} · ${v}-roots: ${an.roots.length ? an.roots.slice(0, 4).join(", ") : "none"}`,
        cls: "hl-amber"
      },
      {
        label: "Turning Points (Max / Min)",
        val: an.extrema.length
          ? an.extrema.slice(0, 3).map((e) => `${e.type} (${e.x}, ${e.y})`).join(" | ")
          : "No turning points in view",
        cls: "hl-coral"
      },
      {
        label: "Concavity & Inflection",
        val: an.concavity,
        note: an.inflections.length ? `Inflection near: ${an.inflections.map((i) => `(${i.x}, ${i.y})`).join(", ")}` : "",
        cls: "hl-purple"
      },
      {
        label: "Symmetry",
        val: an.symmetry,
        cls: "hl-cobalt"
      },
      {
        label: "End Behavior",
        val: an.endBehavior,
        cls: "hl-mint"
      }
    ];

    if (an.asymptotes && an.asymptotes.length > 0) {
      facts.push({
        label: "Vertical Asymptotes / Jumps",
        val: `Near ${v} ≈ ${an.asymptotes.join(", ")}`,
        cls: "hl-coral"
      });
    }

    el.graphFactsGrid.innerHTML = facts
      .map(
        (f) => `
      <div class="fact-box ${f.cls}">
        <div class="fact-label">${escapeHtml(f.label)}</div>
        <div class="fact-value">${escapeHtml(f.val)}</div>
        ${f.note ? `<div class="fact-note">${escapeHtml(f.note)}</div>` : ""}
      </div>`
      )
      .join("");

    // Render Monotonicity Color Bar
    const total = (an.monoSegments || []).reduce((acc, s) => acc + s.count, 0) || 1;
    el.monoBar.innerHTML = (an.monoSegments || [])
      .map((s) => {
        const pct = (s.count / total) * 100;
        const label = s.state === "inc" ? "Increasing" : s.state === "dec" ? "Decreasing" : s.state === "flat" ? "Flat" : "Undefined";
        return `<div class="mono-seg ${s.state}" style="width:${pct.toFixed(2)}%" title="${label}: [${s.from.toFixed(2)}, ${s.to.toFixed(2)}]"></div>`;
      })
      .join("");
    el.monoTicks.innerHTML = `
      <span>${v} = ${an.xMin.toFixed(2)}</span>
      <span>${v} = ${((an.xMin + an.xMax) / 2).toFixed(2)}</span>
      <span>${v} = ${an.xMax.toFixed(2)}</span>
    `;
  }

  // ---------- History Panel & Persistence (localStorage) ----------
  function topicToTheme(topic = "") {
    const t = topic.toUpperCase();
    if (t.includes("DIFF")) return "coral";
    if (t.includes("INTEGRAL")) return "cobalt";
    if (t.includes("GRAPH")) return "mint";
    if (t.includes("EQUATION") || t.includes("SOLVE")) return "purple";
    if (t.includes("CALC") || t.includes("NUMERIC")) return "amber";
    return "cobalt";
  }

  function topicToCategory(topic = "") {
    const t = topic.toUpperCase();
    if (t.includes("DIFF")) return "diff";
    if (t.includes("INTEGRAL")) return "int";
    if (t.includes("GRAPH")) return "graph";
    if (t.includes("EQUATION") || t.includes("SOLVE")) return "solve";
    return "calc";
  }

  function normalizeHistoryItems(rawItems) {
    if (!Array.isArray(rawItems)) return [];
    return rawItems.map((it, idx) => ({
      id: it.id || `legacy_${idx}_${String(it.raw || "").length}_${String(it.time || "")}`,
      raw: String(it.raw || ""),
      topic: String(it.topic || "CALCULATION"),
      theme: it.theme || topicToTheme(it.topic),
      answer: String(it.answer || ""),
      ms: Number.isFinite(it.ms) ? it.ms : 0,
      time: it.time || "",
      pinned: Boolean(it.pinned)
    }));
  }

  function loadHistory() {
    try {
      return normalizeHistoryItems(JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]"));
    } catch (_) {
      return [];
    }
  }

  function persistHistory(items) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, MAX_HISTORY)));
    } catch (_) {}
  }

  function saveToHistory(res) {
    const existing = loadHistory();
    const prev = existing.find((it) => it.raw === res.raw);
    const others = existing.filter((it) => it.raw !== res.raw);
    const entry = {
      id: `h_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      raw: res.raw,
      topic: res.topicLabel,
      theme: res.theme || topicToTheme(res.topicLabel),
      answer: res.answerMain,
      ms: res.elapsedMs,
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      pinned: prev ? prev.pinned : false
    };
    const next = [entry, ...others].slice(0, MAX_HISTORY);
    persistHistory(next);
    renderHistory();
  }

  function openHistoryPanel() {
    el.historyPanel.classList.add("open");
    el.historyPanel.setAttribute("aria-hidden", "false");
    el.historyBackdrop.classList.remove("hidden");
    el.historyPanelToggle.setAttribute("aria-expanded", "true");
    renderHistory();
    setTimeout(() => el.hpSearchInput.focus(), 180);
  }

  function closeHistoryPanel() {
    el.historyPanel.classList.remove("open");
    el.historyPanel.setAttribute("aria-hidden", "true");
    el.historyBackdrop.classList.add("hidden");
    el.historyPanelToggle.setAttribute("aria-expanded", "false");
  }

  function toggleHistoryPanel() {
    if (el.historyPanel.classList.contains("open")) closeHistoryPanel();
    else openHistoryPanel();
  }

  function getFilteredHistory(items) {
    const q = historySearch.trim().toLowerCase();
    return items
      .filter((it) => {
        if (historyFilter === "pinned" && !it.pinned) return false;
        if (historyFilter !== "all" && historyFilter !== "pinned" && topicToCategory(it.topic) !== historyFilter) {
          return false;
        }
        if (q && !it.raw.toLowerCase().includes(q) && !it.answer.toLowerCase().includes(q) && !it.topic.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }

  function exportHistoryNotes() {
    const items = loadHistory();
    if (!items.length) return;
    const lines = [
      "PrismCalc — 1st-Year Engineering Math History Notes",
      `Exported: ${new Date().toLocaleString()}`,
      `Total Entries: ${items.length}`,
      "=".repeat(52),
      ""
    ];
    items.forEach((it, idx) => {
      lines.push(`${idx + 1}. [${it.topic}]${it.pinned ? " ★ PINNED" : ""} (${it.time}, ${it.ms} ms)`);
      lines.push(`   Q: ${it.raw}`);
      lines.push(`   A: ${it.answer}`);
      lines.push("");
    });
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "prismcalc-history-notes.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  }

  function renderHistory() {
    const items = loadHistory();
    const pinnedCount = items.filter((it) => it.pinned).length;
    const avgMs = items.length
      ? `${Math.round(items.reduce((acc, it) => acc + (it.ms || 0), 0) / items.length)} ms`
      : "—";

    // Update topbar badge & panel stats
    el.historyCountBadge.textContent = String(items.length);
    el.hpStatTotal.textContent = String(items.length);
    el.hpStatPinned.textContent = String(pinnedCount);
    el.hpStatAvg.textContent = avgMs;

    // 1. Bottom card preview (latest 6)
    const previewItems = [...items].sort((a, b) => Number(b.pinned) - Number(a.pinned)).slice(0, 6);
    if (!previewItems.length) {
      el.historyList.innerHTML = `<p class="empty-muted">Your solved questions will appear here for one-click replay.</p>`;
    } else {
      el.historyList.innerHTML = previewItems
        .map(
          (it) => `
        <button type="button" class="history-item" data-raw="${escapeHtml(it.raw)}">
          <div class="hist-top">
            <span>${it.pinned ? "★ " : ""}${escapeHtml(it.topic)}</span>
            <span>${escapeHtml(it.time)} · ${it.ms} ms</span>
          </div>
          <div class="hist-q">${escapeHtml(it.raw)}</div>
          <div class="hist-a">→ ${escapeHtml(it.answer)}</div>
        </button>`
        )
        .join("");

      el.historyList.querySelectorAll(".history-item").forEach((btn) => {
        btn.addEventListener("click", () => {
          solveCurrent(btn.dataset.raw);
          window.scrollTo({ top: 180, behavior: "smooth" });
        });
      });
    }

    // 2. Full slide-out History Panel list
    const filtered = getFilteredHistory(items);
    if (!items.length) {
      el.hpList.innerHTML = `<div class="hp-empty">No solved questions yet.<br/>Paste any math sum to build your study log!</div>`;
      return;
    }
    if (!filtered.length) {
      el.hpList.innerHTML = `<div class="hp-empty">No history entries match your search or topic filter.</div>`;
      return;
    }

    el.hpList.innerHTML = filtered
      .map(
        (it) => `
      <div class="hp-item theme-${escapeHtml(it.theme)} ${it.pinned ? "is-pinned" : ""}" data-id="${escapeHtml(it.id)}">
        <button type="button" class="hp-item-main" data-action="replay" title="Click to reload and solve">
          <div class="hp-item-top">
            <span class="hp-topic-tag">${escapeHtml(it.topic)}</span>
            <span>${escapeHtml(it.time)} · ${it.ms} ms</span>
          </div>
          <div class="hp-item-q">${escapeHtml(it.raw)}</div>
          <div class="hp-item-a">→ ${escapeHtml(it.answer)}</div>
        </button>
        <div class="hp-item-actions">
          <button type="button" class="hp-act-btn ${it.pinned ? "pinned" : ""}" data-action="pin" title="${it.pinned ? "Unpin" : "Pin to top"}">${it.pinned ? "★ Pinned" : "☆ Pin"}</button>
          <button type="button" class="hp-act-btn" data-action="copy" title="Copy answer">📋 Copy</button>
          <button type="button" class="hp-act-btn delete" data-action="delete" title="Delete entry">🗑 Delete</button>
        </div>
      </div>`
      )
      .join("");

    el.hpList.querySelectorAll(".hp-item").forEach((card) => {
      const id = card.dataset.id;
      card.querySelector('[data-action="replay"]').addEventListener("click", () => {
        const target = loadHistory().find((x) => x.id === id);
        if (!target) return;
        closeHistoryPanel();
        solveCurrent(target.raw);
        window.scrollTo({ top: 140, behavior: "smooth" });
      });
      card.querySelector('[data-action="pin"]').addEventListener("click", () => {
        const current = loadHistory().find((x) => x.id === id);
        const nowPinned = current ? !current.pinned : true;
        const updated = loadHistory().map((x) => (x.id === id ? { ...x, pinned: nowPinned } : x));
        persistHistory(updated);
        renderHistory();
        showToast(nowPinned ? "★ Pinned to top of History" : "Unpinned from History", "cobalt");
      });
      card.querySelector('[data-action="copy"]').addEventListener("click", async (e) => {
        const target = loadHistory().find((x) => x.id === id);
        if (!target) return;
        try {
          await navigator.clipboard.writeText(target.answer);
          const btn = e.currentTarget;
          btn.textContent = "✓ Copied";
          showToast("✓ Copied answer to clipboard", "mint");
          setTimeout(() => (btn.textContent = "📋 Copy"), 1100);
        } catch (_) {}
      });
      card.querySelector('[data-action="delete"]').addEventListener("click", () => {
        const updated = loadHistory().filter((x) => x.id !== id);
        persistHistory(updated);
        renderHistory();
        showToast("Removed from History", "coral");
      });
    });
  }

  // ---------- Interactive Cheat Sheet ----------
  function renderCheatTab(tabKey) {
    const items = CHEAT_DATA[tabKey] || [];
    el.cheatContent.innerHTML = items
      .map(
        (it) => `
      <button type="button" class="cheat-item" data-try="${escapeHtml(it.tryQ)}">
        <div class="cheat-name">${escapeHtml(it.name)}</div>
        <div class="cheat-formula">${escapeHtml(it.formula)}</div>
        <div class="cheat-tip">${escapeHtml(it.tip)} · <strong>Try →</strong></div>
      </button>`
      )
      .join("");

    el.cheatContent.querySelectorAll(".cheat-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        solveCurrent(btn.dataset.try);
        window.scrollTo({ top: 120, behavior: "smooth" });
      });
    });
  }

  // ---------- Insert Symbol Helper ----------
  function insertAtCursor(textarea, text) {
    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? textarea.value.length;
    textarea.value = textarea.value.slice(0, start) + text + textarea.value.slice(end);
    textarea.focus();
    const pos = start + text.length;
    textarea.setSelectionRange(pos, pos);
    updateLivePreview();
  }

  // ---------- Event Wiring ----------
  el.questionInput.addEventListener("input", updateLivePreview);

  el.questionInput.addEventListener("paste", () => {
    el.boundLower.value = "";
    el.boundUpper.value = "";
    el.inputZone.classList.add("paste-flash");
    setTimeout(() => el.inputZone.classList.remove("paste-flash"), 650);
    setTimeout(() => {
      updateLivePreview();
      if (el.autoSolveOnPaste.checked && el.questionInput.value.trim()) {
        solveCurrent();
      }
    }, 30);
  });

  el.questionInput.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      solveCurrent();
    }
  });

  el.boundLower.addEventListener("input", updateLivePreview);
  el.boundUpper.addEventListener("input", updateLivePreview);

  el.solveBtn.addEventListener("click", () => solveCurrent());

  el.clearBtn.addEventListener("click", () => {
    el.questionInput.value = "";
    el.boundLower.value = "";
    el.boundUpper.value = "";
    el.errorBanner.classList.add("hidden");
    updateLivePreview();
    el.questionInput.focus();
  });

  el.pasteBtn.addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        el.questionInput.value = text.trim();
        el.boundLower.value = "";
        el.boundUpper.value = "";
        el.inputZone.classList.add("paste-flash");
        setTimeout(() => el.inputZone.classList.remove("paste-flash"), 600);
        updateLivePreview();
        if (el.autoSolveOnPaste.checked) solveCurrent();
      }
    } catch (_) {
      el.questionInput.focus();
      el.parsedPreviewText.textContent = "Clipboard permission blocked — press Ctrl+V right inside the box!";
    }
  });

  // Symbol toolbar
  document.querySelectorAll(".sym-btn").forEach((btn) => {
    btn.addEventListener("click", () => insertAtCursor(el.questionInput, btn.dataset.insert));
  });

  // Mode pills
  el.modePills.forEach((pill) => {
    pill.addEventListener("click", () => {
      el.modePills.forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      currentMode = pill.dataset.mode;
      if (currentMode === "integrate") el.boundsBar.classList.remove("hidden");
      updateLivePreview();
    });
  });

  // Example chips & intro tiles
  document.querySelectorAll("[data-q]").forEach((btn) => {
    btn.addEventListener("click", () => {
      solveCurrent(btn.dataset.q);
      el.pipelineCard?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });

  // Result quick actions
  el.copyAnswerBtn.addEventListener("click", async () => {
    if (!currentResult) return;
    try {
      await navigator.clipboard.writeText(currentResult.answerMain);
      const old = el.copyAnswerBtn.textContent;
      el.copyAnswerBtn.textContent = "✓ Copied!";
      setTimeout(() => (el.copyAnswerBtn.textContent = old), 1300);
    } catch (_) {}
  });

  el.sendToGraphBtn.addEventListener("click", () => {
    if (!currentResult || !currentResult.answerExprForFollowup) return;
    solveCurrent(`Plot and describe y = ${currentResult.answerExprForFollowup}`);
  });

  el.diffAgainBtn.addEventListener("click", () => {
    if (!currentResult || !currentResult.answerExprForFollowup) return;
    solveCurrent(`Differentiate ${currentResult.answerExprForFollowup}`);
  });

  // Graph controls & overlays
  el.zoomInBtn.addEventListener("click", () => plotter.zoom(0.75));
  el.zoomOutBtn.addEventListener("click", () => plotter.zoom(1.33));
  el.resetViewBtn.addEventListener("click", () => plotter.resetView());
  el.exportPngBtn.addEventListener("click", () => plotter.exportPng());

  const syncOverlays = () => {
    plotter.setOptions({
      showMain: el.toggleMain.checked,
      showDeriv: el.toggleDeriv.checked,
      showSecond: el.toggleSecond.checked,
      showArea: el.toggleArea.checked,
      showPoints: el.togglePoints.checked
    });
  };
  [el.toggleMain, el.toggleDeriv, el.toggleSecond, el.toggleArea, el.togglePoints].forEach((cb) =>
    cb.addEventListener("change", syncOverlays)
  );

  el.rangeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      el.rangeBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const [lo, hi] = btn.dataset.range.split(",").map(Number);
      plotter.setRange(lo, hi, true);
      if (currentResult && currentResult.graph) {
        try {
          const g = currentResult.graph;
          const ast = window.PrismEngine.parseExpression(g.expr);
          const d1 = g.derivExpr ? window.PrismEngine.parseExpression(g.derivExpr) : null;
          const d2 = g.secondExpr ? window.PrismEngine.parseExpression(g.secondExpr) : null;
          const an = window.PrismEngine.analyzeCurve(ast, d1, d2, g.variable, lo, hi);
          g.analysis = an;
          plotter.state.analysis = an;
          renderGraphDescription(an, g.variable);
        } catch (_) {}
      }
    });
  });

  el.clearHistoryBtn.addEventListener("click", () => {
    try { localStorage.removeItem(HISTORY_KEY); } catch (_) {}
    renderHistory();
    showToast("Cleared saved history", "coral");
  });

  // ---------- Toast Notifications ----------
  function showToast(message, tone = "default") {
    if (!el.toastStack) return;
    const toast = document.createElement("div");
    toast.className = `toast ${tone !== "default" ? `tone-${tone}` : ""}`;
    toast.textContent = message;
    el.toastStack.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transform = "translateY(8px)";
      toast.style.transition = "opacity 0.2s ease, transform 0.2s ease";
      setTimeout(() => toast.remove(), 220);
    }, 2200);
  }

  // ---------- Theme Switcher (Light / Dark) ----------
  function applyTheme(isDark, announce = false) {
    document.body.classList.toggle("dark", isDark);
    el.themeToggleIcon.textContent = isDark ? "☀️" : "🌙";
    el.themeToggleBtn.title = isDark ? "Switch to Light theme" : "Switch to Dark theme";
    if (plotter && typeof plotter.setTheme === "function") plotter.setTheme(isDark);
    try { localStorage.setItem(THEME_KEY, isDark ? "dark" : "light"); } catch (_) {}
    if (announce) showToast(isDark ? "🌙 Dark study mode on" : "☀️ Light sunny mode on", "cobalt");
  }

  function initTheme() {
    let saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch (_) {}
    applyTheme(saved === "dark", false);
  }

  // ---------- Welcome Strip ----------
  function initWelcomeStrip() {
    let hidden = false;
    try { hidden = localStorage.getItem(WELCOME_KEY) === "1"; } catch (_) {}
    if (hidden && el.welcomeStrip) el.welcomeStrip.classList.add("hidden");
  }

  // ---------- Workspace View Switcher ----------
  function setWorkspaceView(view) {
    el.vsPills.forEach((p) => p.classList.toggle("active", p.dataset.view === view));
    el.resultsSection.classList.remove("view-steps", "view-graph", "view-notes");
    if (view !== "all") el.resultsSection.classList.add(`view-${view}`);
    if (view === "all" || view === "graph") {
      setTimeout(() => plotter.resize(), 40);
    }
  }

  // ---------- Quick Launcher (Ctrl+K) & Guide Modal (?) ----------
  const QUICK_COMMANDS = [
    { ico: "∂", title: "Differentiate a Cubic", sub: "Find the derivative of x^3 - 3x^2 + 4x - 5", q: "Find the derivative of x^3 - 3x^2 + 4x - 5", kbd: "Calc" },
    { ico: "∫", title: "Definite Integral with Area", sub: "Integrate x^2 + sin(x) from 0 to pi", q: "Integrate x^2 + sin(x) from 0 to pi", kbd: "Area" },
    { ico: "∫", title: "Indefinite Integral (+ C)", sub: "Integrate 3x^2 + 2e^x dx", q: "Integrate 3x^2 + 2e^x dx", kbd: "+ C" },
    { ico: "∿", title: "Damped Engineering Wave", sub: "Plot and describe y = e^(-0.2*x) * sin(x)", q: "Plot and describe y = e^(-0.2*x) * sin(x)", kbd: "Graph" },
    { ico: "🧩", title: "Quadratic with Complex Roots", sub: "Solve 2x^2 + 4x + 10 = 0", q: "Solve 2x^2 + 4x + 10 = 0", kbd: "Solve" },
    { ico: "🧮", title: "Multi-step Quick Calculation", sub: "Calculate (245 * 18) / 7 + sqrt(625) - 3^4", q: "Calculate (245 * 18) / 7 + sqrt(625) - 3^4", kbd: "Sum" },
    { ico: "🕘", title: "Open History Panel", sub: "Search, pin, delete & export past runs", action: "history", kbd: "Alt+H" },
    { ico: "🌓", title: "Toggle Dark / Light Theme", sub: "Switch between Sunny Cream and Midnight Study", action: "theme", kbd: "Theme" },
    { ico: "❓", title: "Open Guide & Shortcuts", sub: "Paste tips & keyboard shortcuts", action: "help", kbd: "Guide" }
  ];

  function renderCmdItems(filter = "") {
    const q = filter.trim().toLowerCase();
    const list = QUICK_COMMANDS.filter(
      (c) => !q || c.title.toLowerCase().includes(q) || c.sub.toLowerCase().includes(q) || c.kbd.toLowerCase().includes(q)
    );
    if (!list.length) {
      el.modalBody.innerHTML = `<div class="hp-empty">No matching actions — try typing "integral", "graph", or "theme".</div>`;
      return;
    }
    el.modalBody.innerHTML = list
      .map(
        (c, i) => `
      <button type="button" class="cmd-item" data-idx="${i}">
        <span class="cmd-left">
          <span class="cmd-ico">${c.ico}</span>
          <span>
            <span class="cmd-title">${escapeHtml(c.title)}</span>
            <span class="cmd-sub">${escapeHtml(c.sub)}</span>
          </span>
        </span>
        <span class="cmd-kbd">${escapeHtml(c.kbd)}</span>
      </button>`
      )
      .join("");

    el.modalBody.querySelectorAll(".cmd-item").forEach((btn) => {
      const cmd = list[Number(btn.dataset.idx)];
      btn.addEventListener("click", () => {
        closeModal();
        if (cmd.q) {
          solveCurrent(cmd.q);
          showToast("🚀 Running example in background", "cobalt");
        } else if (cmd.action === "history") {
          openHistoryPanel();
        } else if (cmd.action === "theme") {
          applyTheme(!document.body.classList.contains("dark"), true);
        } else if (cmd.action === "help") {
          openModal("help");
        }
      });
    });
  }

  function renderHelpContent() {
    el.modalBody.innerHTML = `
      <div class="guide-grid">
        <div class="guide-card"><h4>📋 Paste Anything</h4><p>Copy a whole sentence or PDF math like <code>∫₀^π x² dx</code> and PrismCalc strips extra words automatically.</p></div>
        <div class="guide-card"><h4>⚡ Background Engine</h4><p>Heavy symbolic calculus & curve sampling run inside a Web Worker when supported so the UI stays snappy.</p></div>
        <div class="guide-card"><h4>📈 Touch & Mouse Graph</h4><p>Drag with mouse or finger to pan, scroll or pinch to zoom, and hover the curve for exact <code>f(x)</code> & <code>f'(x)</code>.</p></div>
        <div class="guide-card"><h4>🕘 History & Export</h4><p>Pin your favorite derivations, search old runs, or download a clean <code>.txt</code> study sheet.</p></div>
      </div>
      <div class="guide-card" style="margin-top:4px;">
        <h4>⌨️ Keyboard Shortcuts</h4>
        <p style="line-height:2;">
          <kbd>Ctrl + Enter</kbd> Solve question &nbsp;·&nbsp;
          <kbd>Ctrl + K</kbd> Quick launcher &nbsp;·&nbsp;
          <kbd>Alt + H</kbd> History panel &nbsp;·&nbsp;
          <kbd>Esc</kbd> Close drawer/modal
        </p>
      </div>
      <button type="button" class="solve-btn" id="modalTryDemoBtn" style="width:100%;justify-content:center;margin-top:4px;">
        <span>✨ Run Interactive Demo Sum</span>
      </button>
    `;
    const demo = document.getElementById("modalTryDemoBtn");
    if (demo) demo.addEventListener("click", () => {
      closeModal();
      solveCurrent("Integrate x^2 + sin(x) from 0 to pi");
    });
  }

  function openModal(kind = "cmd") {
    activeModalKind = kind;
    el.modalBackdrop.classList.remove("hidden");
    el.appModal.classList.remove("hidden");
    if (kind === "help") {
      el.modalTag.textContent = "USER GUIDE & SHORTCUTS";
      el.modalTitle.textContent = "How to Use PrismCalc";
      el.modalSearchWrap.classList.add("hidden");
      renderHelpContent();
    } else {
      el.modalTag.textContent = "QUICK LAUNCHER";
      el.modalTitle.textContent = "Jump Anywhere in PrismCalc";
      el.modalSearchWrap.classList.remove("hidden");
      el.modalSearchInput.value = "";
      renderCmdItems("");
      setTimeout(() => el.modalSearchInput.focus(), 50);
    }
  }

  function closeModal() {
    activeModalKind = null;
    el.modalBackdrop.classList.add("hidden");
    el.appModal.classList.add("hidden");
  }

  // Wire new app controls
  el.themeToggleBtn.addEventListener("click", () => {
    applyTheme(!document.body.classList.contains("dark"), true);
  });

  el.quickCmdBtn.addEventListener("click", () => openModal("cmd"));
  el.helpModalBtn.addEventListener("click", () => openModal("help"));
  el.closeModalBtn.addEventListener("click", closeModal);
  el.modalBackdrop.addEventListener("click", closeModal);
  el.modalSearchInput.addEventListener("input", () => {
    if (activeModalKind === "cmd") renderCmdItems(el.modalSearchInput.value);
  });

  el.welcomeQuickDemoBtn?.addEventListener("click", () => {
    solveCurrent("Integrate x^2 + sin(x) from 0 to pi");
    showToast("✨ Solving a definite integral demo!", "mint");
  });

  el.dismissWelcomeBtn?.addEventListener("click", () => {
    el.welcomeStrip.classList.add("hidden");
    try { localStorage.setItem(WELCOME_KEY, "1"); } catch (_) {}
  });

  el.vsPills.forEach((pill) => {
    pill.addEventListener("click", () => setWorkspaceView(pill.dataset.view));
  });

  el.mobileTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      el.mobileTabs.forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      const target = tab.dataset.mob;
      if (target === "solve") {
        closeHistoryPanel();
        closeModal();
        window.scrollTo({ top: 0, behavior: "smooth" });
        setTimeout(() => el.questionInput.focus(), 200);
      } else if (target === "graph") {
        closeHistoryPanel();
        if (!currentResult) {
          solveCurrent("Plot and describe y = x^3 - 3x");
        } else {
          setWorkspaceView("graph");
          document.getElementById("graphCard")?.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      } else if (target === "history") {
        openHistoryPanel();
      } else if (target === "formulas") {
        closeHistoryPanel();
        el.studySection?.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (target === "help") {
        openModal("help");
      }
    });
  });

  // Feedback toasts for existing actions
  el.copyAnswerBtn.addEventListener("click", () => {
    if (currentResult) showToast("✓ Final answer copied!", "mint");
  });
  el.exportPngBtn.addEventListener("click", () => {
    if (currentResult) showToast("⬇ Graph downloaded as PNG", "cobalt");
  });

  // History Panel drawer controls
  el.historyPanelToggle.addEventListener("click", toggleHistoryPanel);
  el.openHistoryFromCardBtn.addEventListener("click", openHistoryPanel);
  el.closeHistoryPanelBtn.addEventListener("click", closeHistoryPanel);
  el.historyBackdrop.addEventListener("click", closeHistoryPanel);

  el.hpSearchInput.addEventListener("input", () => {
    historySearch = el.hpSearchInput.value;
    renderHistory();
  });

  el.hpFilters.forEach((btn) => {
    btn.addEventListener("click", () => {
      el.hpFilters.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      historyFilter = btn.dataset.filter;
      renderHistory();
    });
  });

  el.hpExportBtn.addEventListener("click", () => {
    if (!loadHistory().length) {
      showToast("No history yet to export", "coral");
      return;
    }
    exportHistoryNotes();
    showToast("⬇ Exported history study notes (.txt)", "mint");
  });

  el.hpClearUnpinnedBtn.addEventListener("click", () => {
    const pinnedOnly = loadHistory().filter((it) => it.pinned);
    persistHistory(pinnedOnly);
    renderHistory();
    showToast("Cleared unpinned history items", "cobalt");
  });

  el.hpClearAllBtn.addEventListener("click", () => {
    if (el.hpClearAllBtn.dataset.confirm !== "yes") {
      el.hpClearAllBtn.dataset.confirm = "yes";
      el.hpClearAllBtn.textContent = "Confirm Clear?";
      clearTimeout(clearAllConfirmTimer);
      clearAllConfirmTimer = setTimeout(() => {
        delete el.hpClearAllBtn.dataset.confirm;
        el.hpClearAllBtn.textContent = "Clear All";
      }, 2800);
      return;
    }
    delete el.hpClearAllBtn.dataset.confirm;
    el.hpClearAllBtn.textContent = "Clear All";
    try { localStorage.removeItem(HISTORY_KEY); } catch (_) {}
    renderHistory();
    showToast("All history cleared", "coral");
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (activeModalKind) closeModal();
      else if (el.historyPanel.classList.contains("open")) closeHistoryPanel();
    } else if (e.altKey && e.key.toLowerCase() === "h") {
      e.preventDefault();
      toggleHistoryPanel();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (activeModalKind === "cmd") closeModal();
      else openModal("cmd");
    }
  });

  el.cheatTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      el.cheatTabs.forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      renderCheatTab(tab.dataset.tab);
    });
  });

  // Boot!
  initTheme();
  initWelcomeStrip();
  initBackgroundWorker();
  renderHistory();
  renderCheatTab("diff");
  updateLivePreview();
})();
