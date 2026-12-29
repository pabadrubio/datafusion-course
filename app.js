/* Apache DataFusion & DataFusion Distributed Interactive Course Engine */
(() => {
  "use strict";

  const STORAGE_KEY = "df_mastery_course_v1";
  const ALL_MODULES = [...window.MODULES_CORE, ...window.MODULES_DISTRIBUTED];
  const MODULE_MAP = Object.fromEntries(ALL_MODULES.map(m => [m.id, m]));
  const QUIZ_MAP = Object.fromEntries(window.QUIZ_BANK.map(q => [q.id, q]));
  const DOCS_LINKS = window.DOCS_RS_LINKS || {};

  // Match qualified Rust paths (Type::item), datafusion-* crate names, or plain identifiers
  const DOC_TOKEN_RE = /\b(?:datafusion(?:-[a-z]+)+|[A-Z][A-Za-z0-9_]*::[A-Za-z_][A-Za-z0-9_]*|[A-Za-z_][A-Za-z0-9_]{2,})\b/g;

  function makeDocAnchor(href, label, inline) {
    const a = document.createElement("a");
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.className = inline ? "doc-link-inline" : "doc-link";
    a.title = `Open docs.rs documentation for ${label}`;
    return a;
  }

  function linkifyTextNode(textNode) {
    const text = textNode.nodeValue;
    if (!text) return;
    DOC_TOKEN_RE.lastIndex = 0;
    let last = 0;
    let m;
    let frag = null;
    while ((m = DOC_TOKEN_RE.exec(text)) !== null) {
      const tok = m[0];
      let url = DOCS_LINKS[tok];
      let label = tok;
      if (!url && tok.includes("::")) {
        // Fallback: if Type::member isn't anchored, link only the Type part
        const [lhs, rhs] = tok.split("::");
        if (DOCS_LINKS[lhs]) {
          if (!frag) frag = document.createDocumentFragment();
          if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
          const a = makeDocAnchor(DOCS_LINKS[lhs], lhs, true);
          a.textContent = lhs;
          frag.appendChild(a);
          frag.appendChild(document.createTextNode("::" + rhs));
          last = m.index + tok.length;
          continue;
        }
      }
      if (!url) continue;
      if (!frag) frag = document.createDocumentFragment();
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      const a = makeDocAnchor(url, label, true);
      a.textContent = tok;
      frag.appendChild(a);
      last = m.index + tok.length;
    }
    if (frag) {
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      textNode.replaceWith(frag);
    }
  }

  function linkifyDocsRs(rootEl) {
    if (!rootEl || !Object.keys(DOCS_LINKS).length) return;
    const targets = rootEl.querySelectorAll("code, .arch-pill");
    targets.forEach(el => {
      if (el.dataset.docLinked) return;
      if (el.closest("a, button, pre, .quiz-code, .stage-diagram")) return;
      el.dataset.docLinked = "1";

      const raw = el.textContent.trim();
      // Exact whole-span match (also tolerating trailing () or (args) call syntax)
      const stripped = raw.replace(/\([^)]*\)$/, "").replace(/^&/, "").trim();
      if (el.tagName === "CODE" && DOCS_LINKS[stripped]) {
        const a = makeDocAnchor(DOCS_LINKS[stripped], stripped, false);
        el.parentNode.insertBefore(a, el);
        a.appendChild(el);
        return;
      }

      // Compound expression or arch-pill: link matching symbols inside text nodes
      const textNodes = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) textNodes.push(n);
      textNodes.forEach(linkifyTextNode);
    });
  }

  const defaultState = () => ({
    completedModules: {},      // { m1: true }
    completedMilestones: {},   // { "ms-1-1": true }
    quizAnswers: {},           // { qId: { selected, correct, confidence, attempts, timestamp } }
    theme: null                // "light" | "dark" | null
  });

  let state = loadState();
  // Ephemeral draft UI state for unanswered questions & filters
  const drafts = {};           // { qId: { selected, confidence } }
  const arenaFilter = {
    part: "all",               // all | core | dist
    type: "all",               // all | mcq | multi | bug | trace | order
    status: "all",             // all | unanswered | missed | calibration | weak
    module: "all",             // all | m1..m12
    shuffled: false,
    seed: 1
  };
  let capstoneSubmitted = false;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      return Object.assign(defaultState(), parsed);
    } catch {
      return defaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch { /* ignore storage quota issues */ }
    updateChromeProgress();
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatInlineCode(str) {
    return escapeHtml(str).replace(/`([^`]+)`/g, "<code>$1</code>");
  }

  // Deterministic shuffle for order-type questions so they never start solved
  function deterministicOrderIndices(qId, len) {
    let h = 2166136261;
    for (let i = 0; i < qId.length; i++) {
      h ^= qId.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const arr = Array.from({ length: len }, (_, i) => i);
    for (let i = len - 1; i > 0; i--) {
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      const j = (h >>> 0) % (i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    if (arr.every((v, idx) => v === idx) && len > 1) {
      [arr[0], arr[1]] = [arr[1], arr[0]];
    }
    return arr;
  }

  function computeStats() {
    const totalMods = ALL_MODULES.length;
    const doneMods = ALL_MODULES.filter(m => state.completedModules[m.id]).length;
    const totalQs = window.QUIZ_BANK.length;
    let answered = 0, correct = 0, calibAlerts = 0, weakCount = 0;

    for (const q of window.QUIZ_BANK) {
      const rec = state.quizAnswers[q.id];
      if (rec) {
        answered++;
        if (rec.correct) correct++;
        if (!rec.correct && rec.confidence === "high") calibAlerts++;
        if (!rec.correct || rec.confidence === "guess") weakCount++;
      }
    }
    const masteryPct = Math.round(((doneMods / totalMods) * 35) + ((correct / totalQs) * 65));
    return { totalMods, doneMods, totalQs, answered, correct, calibAlerts, weakCount, masteryPct };
  }

  function moduleQuizStats(modId) {
    const qs = window.QUIZ_BANK.filter(q => q.module === modId);
    const correct = qs.filter(q => state.quizAnswers[q.id]?.correct).length;
    const answered = qs.filter(q => state.quizAnswers[q.id]).length;
    return { total: qs.length, answered, correct };
  }

  // ==================== CHROME & SIDEBAR ====================
  function applyTheme() {
    if (state.theme === "dark" || state.theme === "light") {
      document.documentElement.setAttribute("data-theme", state.theme);
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
  }

  function renderSidebar() {
    const renderList = (mods, containerId) => {
      const el = document.getElementById(containerId);
      el.innerHTML = mods.map(m => {
        const qs = moduleQuizStats(m.id);
        const done = !!state.completedModules[m.id];
        let statusHtml = `<span class="side-status">${qs.correct}/${qs.total}</span>`;
        if (done && qs.correct === qs.total) {
          statusHtml = `<span class="side-status done">✓</span>`;
        } else if (done || qs.answered > 0) {
          statusHtml = `<span class="side-status partial">${qs.correct}/${qs.total}</span>`;
        }
        return `
          <a href="#module/${m.id}" class="side-link" data-route="module/${m.id}">
            <span class="side-num">${m.num}</span>
            <span class="side-title">${escapeHtml(m.title)}</span>
            ${statusHtml}
          </a>
        `;
      }).join("");
    };
    renderList(window.MODULES_CORE, "sidebarCoreList");
    renderList(window.MODULES_DISTRIBUTED, "sidebarDistList");
    updateChromeProgress();
    highlightActiveRoute();
  }

  function updateChromeProgress() {
    const s = computeStats();
    document.getElementById("sidebarMastery").textContent = `${s.masteryPct}%`;
    document.getElementById("sidebarMasteryBar").style.width = `${s.masteryPct}%`;
    document.getElementById("sidebarLessonsDone").textContent = `${s.doneMods}/${s.totalMods} modules`;
    document.getElementById("sidebarQuizStats").textContent = `${s.correct}/${s.totalQs} correct`;
    document.getElementById("navModProgress").textContent = `${s.doneMods}/${s.totalMods}`;
    document.getElementById("navQuizProgress").textContent = `${s.correct}/${s.totalQs}`;
    const mobQuiz = document.getElementById("mobQuizProgress");
    if (mobQuiz) mobQuiz.textContent = `${s.correct}/${s.totalQs}`;

    const calibBox = document.getElementById("sidebarCalibAlert");
    if (s.calibAlerts > 0) {
      calibBox.hidden = false;
      document.getElementById("sidebarCalibText").textContent =
        `${s.calibAlerts} calibration alert${s.calibAlerts === 1 ? "" : "s"}`;
    } else {
      calibBox.hidden = true;
    }

    // Refresh module badges in sidebar without full re-bind
    for (const m of ALL_MODULES) {
      const link = document.querySelector(`.side-link[data-route="module/${m.id}"]`);
      if (!link) continue;
      const badge = link.querySelector(".side-status");
      if (!badge) continue;
      const qs = moduleQuizStats(m.id);
      const done = !!state.completedModules[m.id];
      badge.className = "side-status" + (done && qs.correct === qs.total ? " done" : (done || qs.answered > 0 ? " partial" : ""));
      badge.textContent = (done && qs.correct === qs.total) ? "✓" : `${qs.correct}/${qs.total}`;
    }
  }

  function parseRoute() {
    const hash = (window.location.hash || "#overview").replace(/^#/, "");
    if (hash.startsWith("module/")) {
      const modId = hash.slice("module/".length).split("?")[0];
      if (MODULE_MAP[modId]) return { view: "module", modId };
    }
    if (["overview", "plan", "quiz-arena", "capstone", "labs"].includes(hash)) {
      return { view: hash };
    }
    return { view: "overview" };
  }

  function highlightActiveRoute() {
    const r = parseRoute();
    const routeKey = r.view === "module" ? `module/${r.modId}` : r.view;
    document.querySelectorAll(".side-link").forEach(a => {
      a.classList.toggle("active", a.dataset.route === routeKey);
    });
    document.querySelectorAll(".top-nav .nav-pill").forEach(a => {
      const nav = a.dataset.nav;
      const active = nav === r.view || (nav === "modules" && r.view === "module") || (nav === "quiz-arena" && r.view === "capstone");
      a.classList.toggle("active", active);
    });
    document.querySelectorAll(".mobile-tabs .mob-tab").forEach(a => {
      const nav = a.dataset.mnav;
      const active = nav === r.view || (nav === "modules" && r.view === "module") || (nav === "quiz-arena" && r.view === "capstone");
      a.classList.toggle("active", active);
    });
    if (r.view === "module") {
      const mobMod = document.getElementById("mobModulesTab");
      if (mobMod) mobMod.setAttribute("href", `#module/${r.modId}`);
    }
  }

  function closeMobileSidebar() {
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("sidebarBackdrop").classList.remove("open");
    document.getElementById("mobileMenuBtn").setAttribute("aria-expanded", "false");
  }

  // ==================== VIEWS ====================
  function renderView() {
    const main = document.getElementById("mainContent");
    const r = parseRoute();
    closeMobileSidebar();
    highlightActiveRoute();

    if (r.view === "overview") renderOverview(main);
    else if (r.view === "plan") renderPlan(main);
    else if (r.view === "module") renderModule(main, MODULE_MAP[r.modId]);
    else if (r.view === "quiz-arena") renderQuizArena(main);
    else if (r.view === "capstone") renderCapstone(main);
    else if (r.view === "labs") renderLabs(main);

    linkifyDocsRs(main);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function renderOverview(main) {
    const s = computeStats();
    const coreQs = window.QUIZ_BANK.filter(q => q.part === "core");
    const distQs = window.QUIZ_BANK.filter(q => q.part === "dist");
    const coreCorrect = coreQs.filter(q => state.quizAnswers[q.id]?.correct).length;
    const distCorrect = distQs.filter(q => state.quizAnswers[q.id]?.correct).length;

    const nextMod = ALL_MODULES.find(m => !state.completedModules[m.id]) || ALL_MODULES[0];

    main.innerHTML = `
      <header class="hero">
        <div class="badge-row">
          <span class="badge core">DataFusion 53.1 / 55</span>
          <span class="badge dist">DataFusion Distributed 4.0 / pre-5.0</span>
          <span class="badge quiz">72 Diagnostic Quizzes</span>
          <span class="badge">Live docs.rs API Links</span>
        </div>
        <h1>Apache DataFusion &amp; DataFusion Distributed Mastery</h1>
        <p class="lede">
          A senior-systems curriculum skipping Database 101 to focus directly on Rust/Arrow execution mechanics,
          <code>PlanProperties</code> invariants, deadlock-free shuffles, multi-layer Parquet pruning, progressive AQE,
          Arrow Flight backpressure, and real production traps straight from both codebases and community RFCs.
        </p>
        <div class="btn-row">
          <a href="#module/${nextMod.id}" class="btn primary">${s.doneMods === 0 ? "Start Module 01 →" : `Continue: Module ${nextMod.num} →`}</a>
          <a href="#plan" class="btn">View 4-Week Study Plan</a>
          <a href="#quiz-arena" class="btn quiz">Open Quiz Arena (${s.correct}/${s.totalQs})</a>
          <a href="#capstone" class="btn">Principal Review Exam</a>
        </div>
      </header>

      <div class="grid-4">
        <div class="stat-card">
          <div class="eyebrow">Overall Mastery</div>
          <div class="stat-val mono">${s.masteryPct}%</div>
          <div class="stat-sub">${s.doneMods}/12 modules · ${s.correct}/72 Qs</div>
        </div>
        <div class="stat-card">
          <div class="eyebrow">Part I · Core Quiz</div>
          <div class="stat-val mono" style="color:var(--core)">${coreCorrect}/${coreQs.length}</div>
          <div class="stat-sub">Modules 01–06</div>
        </div>
        <div class="stat-card">
          <div class="eyebrow">Part II · Distributed</div>
          <div class="stat-val mono" style="color:var(--dist)">${distCorrect}/${distQs.length}</div>
          <div class="stat-sub">Modules 07–12</div>
        </div>
        <div class="stat-card">
          <div class="eyebrow">Calibration Alerts</div>
          <div class="stat-val mono" style="color:${s.calibAlerts > 0 ? "var(--bad)" : "var(--ok)"}">${s.calibAlerts}</div>
          <div class="stat-sub">High-confidence misses</div>
        </div>
      </div>

      <div class="callout">
        <strong>How the Confidence-Calibrated Quiz System Works:</strong>
        Before submitting any question, tag your confidence (<em>Guess</em>, <em>Somewhat Sure</em>, or <em>High Confidence</em>).
        Answering <strong>High Confidence + Wrong</strong> triggers a <strong>Calibration Alert</strong> — isolating subtle mental-model mismatches carried over from Postgres, Spark, or ClickHouse (like SQL NULL semantics in <code>PruningPredicate</code>, bounded shuffle channels, or <code>FairSpillPool</code> per-reservation caps).
      </div>

      <div class="grid-2">
        <div class="card">
          <span class="badge core">Part I · Modules 01–06</span>
          <h3 style="margin-top:0.55rem">Apache DataFusion Core</h3>
          <p>Crate topology, async-to-sync planning, <code>EquivalenceProperties</code> &amp; unified <code>EnsureRequirements</code>, Tokio cooperative streaming, deadlock-free <code>distributor_channels</code>, memory/spilling, <code>GroupsAccumulator</code>, 5-layer Parquet pruning + dynamic filters, and extension invariants.</p>
          <div class="btn-row"><a href="#module/m1" class="btn">Enter Part I →</a></div>
        </div>
        <div class="card">
          <span class="badge dist">Part II · Modules 07–12</span>
          <h3 style="margin-top:0.55rem">DataFusion Distributed</h3>
          <p>Library-not-engine philosophy vs. Ballista, <code>DistributedQueryPlanner</code> preparatory invariants, fractional <code>TaskCountAnnotation(f64)</code> &amp; Hare union apportionment, Direct vs. Two-Phase salted shuffles, gRPC Arrow Flight backpressure, progressive AQE <code>SamplerExec</code>, distributed dynamic filters, and DDSketch metrics.</p>
          <div class="btn-row"><a href="#module/m7" class="btn">Enter Part II →</a></div>
        </div>
      </div>

      <div class="mech">
        <div class="mech-title">Codebase &amp; Literature Provenance</div>
        <div class="tbl-wrap" style="margin-top:0.4rem">
          <table>
            <tbody>
              <tr><th>DataFusion Core</th><td><code>${escapeHtml(window.COURSE_PLAN.provenance.datafusionVersion)}</code></td></tr>
              <tr><th>DataFusion Distributed</th><td><code>${escapeHtml(window.COURSE_PLAN.provenance.distributedVersion)}</code></td></tr>
              <tr><th>External Sources Integrated</th><td>SIGMOD 2024 DataFusion paper, Apache DataFusion Engineering Blogs (2024–2026), Datadog Engineering Blogs (Oct &amp; Nov 2026), <code>apache/datafusion</code> Discussions, and <code>datafusion-distributed</code> ASF Donation Issue #784.</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderPlan(main) {
    const weeks = window.COURSE_PLAN.weeks;
    const totalMs = weeks.reduce((n, w) => n + w.milestones.length, 0);
    const doneMs = weeks.reduce((n, w) => n + w.milestones.filter(m => state.completedMilestones[m.id]).length, 0);

    main.innerHTML = `
      <header class="hero">
        <div class="badge-row">
          <span class="badge core">4-Week Roadmap</span>
          <span class="badge ok">${doneMs}/${totalMs} Milestones Complete</span>
        </div>
        <h1>Structured 4-Week Senior Systems Study Plan</h1>
        <p class="lede">
          Designed for ~7–9 hours/week. Each week pairs targeted source-code reading tours in your local checkouts
          with interactive simulators, primary papers/blogs, and confidence-calibrated quizzes.
        </p>
      </header>

      ${weeks.map(w => `
        <section class="week-card">
          <div class="week-head">
            <div>
              <span class="badge ${w.focus}">${escapeHtml(w.week)} · ${escapeHtml(w.hours)}</span>
              <h2 style="font-size:1.25rem;margin-top:0.4rem">${escapeHtml(w.theme)}</h2>
            </div>
            <div class="badge-row">
              ${w.modules.map(mid => `<a href="#module/${mid}" class="badge">Module ${MODULE_MAP[mid].num}</a>`).join("")}
            </div>
          </div>
          <p style="color:var(--ink-2);font-size:0.93rem;margin:0.35rem 0 0.7rem">${escapeHtml(w.goal)}</p>
          <div class="milestone-list">
            ${w.milestones.map(ms => {
              const checked = !!state.completedMilestones[ms.id];
              return `
                <label class="milestone ${checked ? "done" : ""}">
                  <input type="checkbox" data-ms="${ms.id}" ${checked ? "checked" : ""}>
                  <div>
                    <div class="ms-title">${escapeHtml(ms.title)}</div>
                    <div class="ms-desc">${escapeHtml(ms.desc)} <a href="${ms.link}">Open →</a></div>
                  </div>
                  <span class="ms-time">${escapeHtml(ms.time)}</span>
                </label>
              `;
            }).join("")}
          </div>
        </section>
      `).join("")}

      <section class="lesson-sec">
        <h2>Curated Papers, Engineering Blogs &amp; GitHub Discussions</h2>
        <div class="tbl-wrap">
          <table>
            <thead><tr><th>Type</th><th>Resource</th><th>Why It Matters for This Course</th></tr></thead>
            <tbody>
              ${window.COURSE_PLAN.readings.map(r => `
                <tr>
                  <td><span class="badge">${escapeHtml(r.cat)}</span></td>
                  <td><strong>${escapeHtml(r.title)}</strong><br><small style="color:var(--ink-3)">${escapeHtml(r.authors)}</small></td>
                  <td>${escapeHtml(r.takeaway)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </section>
    `;

    main.querySelectorAll('input[data-ms]').forEach(cb => {
      cb.addEventListener("change", () => {
        if (cb.checked) state.completedMilestones[cb.dataset.ms] = true;
        else delete state.completedMilestones[cb.dataset.ms];
        saveState();
        renderPlan(main);
      });
    });
  }

  function renderModule(main, mod) {
    const idx = ALL_MODULES.findIndex(m => m.id === mod.id);
    const prev = idx > 0 ? ALL_MODULES[idx - 1] : null;
    const next = idx < ALL_MODULES.length - 1 ? ALL_MODULES[idx + 1] : null;
    const qs = window.QUIZ_BANK.filter(q => q.module === mod.id);
    const qStats = moduleQuizStats(mod.id);
    const isDone = !!state.completedModules[mod.id];

    main.innerHTML = `
      <header class="hero">
        <div class="badge-row">
          <span class="badge ${mod.part}">${escapeHtml(mod.partLabel)}</span>
          <span class="badge">Module ${mod.num} · ${escapeHtml(mod.estTime)}</span>
          <span class="badge ${qStats.correct === qStats.total ? "ok" : "quiz"}" id="modQuizBadge">Quiz: ${qStats.correct}/${qStats.total}</span>
          ${isDone ? `<span class="badge ok">✓ Marked Complete</span>` : ""}
        </div>
        <h1>${escapeHtml(mod.title)}</h1>
        <p class="lede">${escapeHtml(mod.subtitle)}</p>
        <div class="chips" style="margin-top:0.85rem">
          ${mod.tags.map(t => `<span class="badge">${escapeHtml(t)}</span>`).join("")}
        </div>
        <div class="docs-hint">Tip: Dotted-underlined DataFusion structs, traits, enums &amp; functions link directly to <strong>docs.rs</strong>.</div>
      </header>

      ${mod.sections.map(sec => `
        <section class="lesson-sec">
          <h2>${escapeHtml(sec.heading)}</h2>
          ${sec.html}
        </section>
      `).join("")}

      ${(mod.simulators || []).map(simId => {
        const sim = window.SIMULATORS[simId];
        return `
          <section class="sim-box" data-sim="${sim.id}">
            <div class="sim-head">
              <div>
                <span class="badge ${mod.part}">${escapeHtml(sim.badge)}</span>
                <h3 style="margin-top:0.4rem">${escapeHtml(sim.title)}</h3>
              </div>
            </div>
            <p style="color:var(--ink-2);font-size:0.9rem;margin:0 0 0.85rem">${escapeHtml(sim.desc)}</p>
            <div data-sim-mount="${sim.id}"></div>
          </section>
        `;
      }).join("")}

      <section class="code-tour">
        <h4>📂 Source-Code Reading Tour (Local Checkouts)</h4>
        <ul>
          ${mod.codeTour.map(c => `
            <li>
              <span class="path">${escapeHtml(c.path)}</span>
              <span class="why">${escapeHtml(c.why)}</span>
            </li>
          `).join("")}
        </ul>
      </section>

      <section class="pitfalls-box">
        <h4>⚠ Senior-Engineer Production Traps &amp; Invariants</h4>
        <ul>
          ${mod.pitfalls.map(p => `<li>${p}</li>`).join("")}
        </ul>
      </section>

      <section class="quiz-section" id="moduleQuiz">
        <div class="week-head">
          <div>
            <span class="badge quiz">Module ${mod.num} Diagnostic Quiz</span>
            <h2 style="margin-top:0.35rem" id="modQuizHead">Verify Your Understanding (${qStats.correct}/${qStats.total} Correct)</h2>
          </div>
          <button class="btn" id="resetModQuizBtn">Reset Module Quiz</button>
        </div>
        <p style="color:var(--ink-2);font-size:0.92rem;margin:0.35rem 0 1rem">
          Tag your confidence before submitting. Every question tests real invariants, bug diagnosis, or planner mechanics from this module.
        </p>
        <div id="moduleQuizMount"></div>
      </section>

      <footer class="module-footer">
        <div>
          ${prev ? `<a href="#module/${prev.id}" class="btn">← Module ${prev.num}: ${escapeHtml(prev.title)}</a>` : `<a href="#overview" class="btn">← Course Overview</a>`}
        </div>
        <div class="btn-row" style="margin-top:0">
          <button class="btn ${isDone ? "ok" : "primary"}" id="toggleCompleteBtn">
            ${isDone ? "✓ Completed (Click to Unmark)" : "Mark Module Complete"}
          </button>
          ${next ? `<a href="#module/${next.id}" class="btn ${next.part}">Next: Module ${next.num} →</a>` : `<a href="#capstone" class="btn quiz">Take Principal Review Exam →</a>`}
        </div>
      </footer>
    `;

    // Mount simulators
    (mod.simulators || []).forEach(simId => {
      const mountEl = main.querySelector(`[data-sim-mount="${simId}"]`);
      if (mountEl && window.SIMULATORS[simId]) {
        window.SIMULATORS[simId].mount(mountEl);
        new MutationObserver(() => linkifyDocsRs(mountEl)).observe(mountEl, { childList: true, subtree: true });
      }
    });

    // Mount module quiz
    const quizMount = document.getElementById("moduleQuizMount");
    renderQuizList(quizMount, qs, () => renderModule(main, mod), {
      onCardUpdate: () => {
        const cur = moduleQuizStats(mod.id);
        const b = document.getElementById("modQuizBadge");
        const h = document.getElementById("modQuizHead");
        if (b) {
          b.textContent = `Quiz: ${cur.correct}/${cur.total}`;
          b.className = `badge ${cur.correct === cur.total ? "ok" : "quiz"}`;
        }
        if (h) h.textContent = `Verify Your Understanding (${cur.correct}/${cur.total} Correct)`;
      }
    });

    document.getElementById("toggleCompleteBtn").addEventListener("click", () => {
      if (state.completedModules[mod.id]) delete state.completedModules[mod.id];
      else state.completedModules[mod.id] = true;
      saveState();
      renderModule(main, mod);
    });

    document.getElementById("resetModQuizBtn").addEventListener("click", () => {
      qs.forEach(q => { delete state.quizAnswers[q.id]; delete drafts[q.id]; });
      saveState();
      renderModule(main, mod);
    });
  }

  // ==================== QUIZ ENGINE ====================
  function typeLabel(t) {
    return {
      mcq: "Architectural MCQ",
      multi: "Multi-Select (All That Apply)",
      bug: "Spot the Production Bug",
      trace: "Plan / Math Trace",
      order: "Sequence Pipeline"
    }[t] || t;
  }

  function evaluateQuestion(q, selected) {
    if (q.type === "multi") {
      const got = [...(selected || [])].sort((a, b) => a - b);
      const exp = [...q.answer].sort((a, b) => a - b);
      return got.length === exp.length && got.every((v, i) => v === exp[i]);
    }
    if (q.type === "order") {
      return Array.isArray(selected) && selected.length === q.items.length && selected.every((v, i) => v === i);
    }
    return selected === q.answer;
  }

  function renderQuizList(container, questions, onStateChange, opts = {}) {
    if (!questions.length) {
      container.innerHTML = `<div class="callout"><strong>No questions match this filter.</strong> Try switching filters above or resetting a module quiz.</div>`;
      return;
    }
    container.innerHTML = questions.map((q, idx) => renderQuestionCardHtml(q, idx, opts)).join("");
    bindQuestionEvents(container, questions, onStateChange, opts);
  }

  function getDraft(q) {
    if (!drafts[q.id]) {
      drafts[q.id] = {
        selected: q.type === "multi" ? [] : (q.type === "order" ? deterministicOrderIndices(q.id, q.items.length) : null),
        confidence: "medium"
      };
    }
    return drafts[q.id];
  }

  function renderQuestionCardHtml(q, idx, opts = {}) {
    const saved = state.quizAnswers[q.id];
    const hideFeedback = !!opts.examMode && !capstoneSubmitted;
    const locked = !!saved && !hideFeedback;
    const draft = getDraft(q);
    const activeSelected = locked ? saved.selected : (saved && hideFeedback ? saved.selected : draft.selected);
    const activeConf = locked ? saved.confidence : (saved && hideFeedback ? saved.confidence : draft.confidence);

    const mod = MODULE_MAP[q.module];
    const cardStateClass = locked ? (saved.correct ? "state-correct" : "state-wrong") : "";

    let bodyHtml = "";
    if (q.type === "order") {
      const order = activeSelected;
      bodyHtml = `
        <div class="order-list">
          ${order.map((origIdx, pos) => {
            let cls = "";
            if (locked) cls = (origIdx === pos) ? "correct" : "wrong";
            return `
              <div class="order-item ${cls}">
                <span class="order-pos">${pos + 1}</span>
                <span>${escapeHtml(q.items[origIdx])}${locked && origIdx !== pos ? ` <strong class="mono" style="font-size:0.74rem;color:var(--bad)">(should be #${origIdx + 1})</strong>` : ""}</span>
                <div class="order-controls">
                  <button class="order-btn" data-move="up" data-qid="${q.id}" data-pos="${pos}" ${locked || pos === 0 ? "disabled" : ""} aria-label="Move up">↑</button>
                  <button class="order-btn" data-move="down" data-qid="${q.id}" data-pos="${pos}" ${locked || pos === order.length - 1 ? "disabled" : ""} aria-label="Move down">↓</button>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      `;
    } else {
      const letters = ["A", "B", "C", "D", "E", "F"];
      bodyHtml = `
        <div class="options">
          ${q.options.map((opt, oi) => {
            const isSel = q.type === "multi"
              ? (Array.isArray(activeSelected) && activeSelected.includes(oi))
              : (activeSelected === oi);
            let cls = isSel ? "selected" : "";
            if (locked) {
              const isTrue = q.type === "multi" ? q.answer.includes(oi) : q.answer === oi;
              if (isTrue && isSel) cls = "correct";
              else if (isTrue && !isSel) cls = q.type === "multi" ? "missed" : "correct";
              else if (!isTrue && isSel) cls = "wrong";
              else cls = "";
            }
            return `
              <button class="opt ${cls}" data-opt="${oi}" data-qid="${q.id}" ${locked ? "disabled" : ""}>
                <span class="opt-key">${q.type === "multi" ? (isSel ? "✓" : "☐") : letters[oi]}</span>
                <span>${escapeHtml(opt)}</span>
              </button>
            `;
          }).join("")}
        </div>
      `;
    }

    const canSubmit = q.type === "order"
      ? true
      : (q.type === "multi" ? (Array.isArray(activeSelected) && activeSelected.length > 0) : activeSelected !== null);

    let feedbackHtml = "";
    if (locked) {
      const isCalibAlert = !saved.correct && saved.confidence === "high";
      feedbackHtml = `
        <div class="quiz-feedback ${saved.correct ? "ok" : "bad"}">
          <div class="fb-head">
            <span class="badge ${saved.correct ? "ok" : "bad"}">${saved.correct ? "✓ Correct" : "✕ Incorrect"}</span>
            <span class="badge">Confidence: ${escapeHtml(saved.confidence)}</span>
            ${isCalibAlert ? `<span class="badge bad">⚠ Calibration Alert — High Confidence Miss!</span>` : ""}
          </div>
          <div>${formatInlineCode(q.explanation)}</div>
          <div class="fb-cite">Source: ${escapeHtml(q.citation)}</div>
        </div>
      `;
    }

    return `
      <article class="quiz-card ${cardStateClass}" data-card="${q.id}" data-qidx="${idx}">
        <div class="quiz-meta">
          <div class="badge-row">
            <span class="badge ${q.part}">Q${idx + 1} · M${mod.num}</span>
            <span class="badge quiz">${typeLabel(q.type)}</span>
            <span class="badge">${escapeHtml(q.difficulty)}</span>
          </div>
          <div class="badge-row">
            ${q.tags.slice(0, 3).map(t => `<span class="badge">${escapeHtml(t)}</span>`).join("")}
          </div>
        </div>
        <div class="quiz-prompt">${formatInlineCode(q.prompt)}</div>
        ${q.code ? `<div class="quiz-code">${escapeHtml(q.code)}</div>` : ""}
        ${bodyHtml}
        <div class="quiz-bar">
          <div class="conf-group">
            <span>Confidence:</span>
            ${["guess", "medium", "high"].map(c => `
              <button class="conf-btn ${activeConf === c ? "active" : ""}" data-conf="${c}" data-qid="${q.id}" ${locked ? "disabled" : ""}>
                ${c === "guess" ? "Guess" : c === "medium" ? "Somewhat Sure" : "High"}
              </button>
            `).join("")}
          </div>
          <div class="btn-row" style="margin-top:0">
            ${locked ? `<button class="btn" data-retry="${q.id}">Retry Question</button>` : ""}
            ${!locked && !opts.examMode ? `<button class="btn primary" data-submit="${q.id}" ${canSubmit ? "" : "disabled"}>Check Answer</button>` : ""}
            ${opts.examMode && !capstoneSubmitted ? `<span class="badge ${canSubmit ? "ok" : ""}">${canSubmit ? "Answered" : "Pending"}</span>` : ""}
          </div>
        </div>
        ${feedbackHtml}
      </article>
    `;
  }

  function bindQuestionEvents(scopeEl, questions, onStateChange, opts = {}) {
    const qLookup = Object.fromEntries(questions.map(q => [q.id, q]));
    const getCardAndIdx = (el) => {
      const card = el.closest("[data-card]");
      const idx = card ? parseInt(card.dataset.qidx || "0", 10) : 0;
      return { card, idx };
    };

    scopeEl.querySelectorAll("[data-opt]").forEach(btn => {
      btn.addEventListener("click", () => {
        const q = qLookup[btn.dataset.qid];
        const oi = parseInt(btn.dataset.opt, 10);
        const d = getDraft(q);
        if (q.type === "multi") {
          const set = new Set(Array.isArray(d.selected) ? d.selected : []);
          if (set.has(oi)) set.delete(oi);
          else set.add(oi);
          d.selected = [...set].sort((a, b) => a - b);
        } else {
          d.selected = oi;
        }
        const { card, idx } = getCardAndIdx(btn);
        reRenderSingleCard(card, q, idx, onStateChange, opts);
      });
    });

    scopeEl.querySelectorAll("[data-move]").forEach(btn => {
      btn.addEventListener("click", () => {
        const q = qLookup[btn.dataset.qid];
        const pos = parseInt(btn.dataset.pos, 10);
        const dir = btn.dataset.move === "up" ? -1 : 1;
        const d = getDraft(q);
        const arr = [...d.selected];
        const target = pos + dir;
        if (target >= 0 && target < arr.length) {
          [arr[pos], arr[target]] = [arr[target], arr[pos]];
          d.selected = arr;
          const { card, idx } = getCardAndIdx(btn);
          reRenderSingleCard(card, q, idx, onStateChange, opts);
        }
      });
    });

    scopeEl.querySelectorAll("[data-conf]").forEach(btn => {
      btn.addEventListener("click", () => {
        const q = qLookup[btn.dataset.qid];
        const d = getDraft(q);
        d.confidence = btn.dataset.conf;
        const { card, idx } = getCardAndIdx(btn);
        reRenderSingleCard(card, q, idx, onStateChange, opts);
      });
    });

    scopeEl.querySelectorAll("[data-submit]").forEach(btn => {
      btn.addEventListener("click", () => {
        const q = qLookup[btn.dataset.submit];
        const d = getDraft(q);
        const correct = evaluateQuestion(q, d.selected);
        const prevAttempts = state.quizAnswers[q.id]?.attempts || 0;
        state.quizAnswers[q.id] = {
          selected: Array.isArray(d.selected) ? [...d.selected] : d.selected,
          correct,
          confidence: d.confidence,
          attempts: prevAttempts + 1,
          timestamp: Date.now()
        };
        saveState();
        const { card, idx } = getCardAndIdx(btn);
        reRenderSingleCard(card, q, idx, onStateChange, opts);
      });
    });

    scopeEl.querySelectorAll("[data-retry]").forEach(btn => {
      btn.addEventListener("click", () => {
        const q = qLookup[btn.dataset.retry];
        delete state.quizAnswers[q.id];
        delete drafts[q.id];
        saveState();
        const { card, idx } = getCardAndIdx(btn);
        reRenderSingleCard(card, q, idx, onStateChange, opts);
      });
    });
  }

  function reRenderSingleCard(oldCard, q, idx, onStateChange, opts) {
    if (!oldCard) return;
    const temp = document.createElement("div");
    temp.innerHTML = renderQuestionCardHtml(q, idx, opts);
    const newCard = temp.firstElementChild;
    oldCard.replaceWith(newCard);
    bindQuestionEvents(newCard, [q], onStateChange, opts);
    linkifyDocsRs(newCard);
    if (opts.onCardUpdate) opts.onCardUpdate();
  }

  // ==================== QUIZ ARENA ====================
  function renderQuizArena(main) {
    const s = computeStats();
    let filtered = window.QUIZ_BANK.filter(q => {
      if (arenaFilter.part !== "all" && q.part !== arenaFilter.part) return false;
      if (arenaFilter.type !== "all" && q.type !== arenaFilter.type) return false;
      if (arenaFilter.module !== "all" && q.module !== arenaFilter.module) return false;
      const rec = state.quizAnswers[q.id];
      if (arenaFilter.status === "unanswered" && rec) return false;
      if (arenaFilter.status === "missed" && (!rec || rec.correct)) return false;
      if (arenaFilter.status === "calibration" && (!rec || rec.correct || rec.confidence !== "high")) return false;
      if (arenaFilter.status === "weak" && rec && rec.correct && rec.confidence !== "guess") return false;
      return true;
    });

    if (arenaFilter.shuffled) {
      let seed = arenaFilter.seed;
      filtered = [...filtered].sort((a, b) => {
        const ha = ((a.id.charCodeAt(4) || 1) * 2654435761 ^ seed) >>> 0;
        const hb = ((b.id.charCodeAt(4) || 1) * 2654435761 ^ seed) >>> 0;
        return (ha % 997) - (hb % 997);
      });
    }

    // Calibration breakdown
    const buckets = { guess: [0, 0], medium: [0, 0], high: [0, 0] };
    for (const q of window.QUIZ_BANK) {
      const r = state.quizAnswers[q.id];
      if (r && buckets[r.confidence]) {
        buckets[r.confidence][1]++;
        if (r.correct) buckets[r.confidence][0]++;
      }
    }

    main.innerHTML = `
      <header class="hero">
        <div class="badge-row">
          <span class="badge quiz">Interactive Assessment Arena</span>
          <span class="badge ok">${s.correct}/${s.totalQs} Correct</span>
          ${s.calibAlerts > 0 ? `<span class="badge bad">${s.calibAlerts} Calibration Alerts</span>` : `<span class="badge ok">0 Calibration Alerts</span>`}
        </div>
        <h1>Quiz Arena &amp; Spaced-Repetition Drill</h1>
        <p class="lede">
          72 senior-to-principal diagnostic questions spanning architectural reasoning, invariant multi-selects,
          production bug diagnosis, plan/math traces, and pipeline sequencing. Filter by weak spots or calibration alerts to close blind spots fast.
        </p>
      </header>

      <div class="grid-3">
        <div class="stat-card">
          <div class="eyebrow">High-Confidence Accuracy</div>
          <div class="stat-val mono">${buckets.high[1] ? Math.round((buckets.high[0] / buckets.high[1]) * 100) + "%" : "—"}</div>
          <div class="stat-sub">${buckets.high[0]}/${buckets.high[1]} correct (goal: 100%)</div>
        </div>
        <div class="stat-card">
          <div class="eyebrow">Somewhat-Sure Accuracy</div>
          <div class="stat-val mono">${buckets.medium[1] ? Math.round((buckets.medium[0] / buckets.medium[1]) * 100) + "%" : "—"}</div>
          <div class="stat-sub">${buckets.medium[0]}/${buckets.medium[1]} correct</div>
        </div>
        <div class="stat-card">
          <div class="eyebrow">Guess Accuracy</div>
          <div class="stat-val mono">${buckets.guess[1] ? Math.round((buckets.guess[0] / buckets.guess[1]) * 100) + "%" : "—"}</div>
          <div class="stat-sub">${buckets.guess[0]}/${buckets.guess[1]} correct (review!)</div>
        </div>
      </div>

      <div class="card" style="margin:1.2rem 0">
        <div class="eyebrow">Filter by Track</div>
        <div class="chips" data-fg="part">
          ${[["all", "All (72)"], ["core", "Part I · DataFusion Core (36)"], ["dist", "Part II · Distributed (36)"]].map(([v, l]) =>
            `<button class="chip ${arenaFilter.part === v ? "active" : ""}" data-fv="${v}">${l}</button>`
          ).join("")}
        </div>

        <div class="eyebrow" style="margin-top:0.8rem">Filter by Study Mode</div>
        <div class="chips" data-fg="status">
          ${[
            ["all", "All Questions"],
            ["unanswered", "Unanswered"],
            ["missed", "Missed Only"],
            ["calibration", `Calibration Alerts (${s.calibAlerts})`],
            ["weak", `Spaced Review: Weak Spots (${s.weakCount})`]
          ].map(([v, l]) =>
            `<button class="chip ${arenaFilter.status === v ? "active" : ""}" data-fv="${v}">${l}</button>`
          ).join("")}
        </div>

        <div class="eyebrow" style="margin-top:0.8rem">Filter by Format</div>
        <div class="chips" data-fg="type">
          ${[
            ["all", "All Formats"],
            ["mcq", "Architectural MCQ"],
            ["multi", "Multi-Select"],
            ["bug", "Spot the Bug"],
            ["trace", "Plan / Math Trace"],
            ["order", "Sequence Pipeline"]
          ].map(([v, l]) =>
            `<button class="chip ${arenaFilter.type === v ? "active" : ""}" data-fv="${v}">${l}</button>`
          ).join("")}
        </div>

        <div class="btn-row">
          <select id="arenaModSelect" class="btn" style="border-radius:8px;padding:0.42rem 0.7rem">
            <option value="all" ${arenaFilter.module === "all" ? "selected" : ""}>All 12 Modules</option>
            ${ALL_MODULES.map(m => `<option value="${m.id}" ${arenaFilter.module === m.id ? "selected" : ""}>M${m.num} · ${escapeHtml(m.title)}</option>`).join("")}
          </select>
          <button class="btn" id="arenaShuffleBtn">${arenaFilter.shuffled ? "↻ Re-Shuffle" : "🔀 Shuffle Order"}</button>
          <a href="#capstone" class="btn quiz">Switch to Principal Exam (12 Qs) →</a>
          <span class="mono" style="margin-left:auto;font-size:0.78rem;color:var(--ink-3)">Showing ${filtered.length} question${filtered.length === 1 ? "" : "s"}</span>
        </div>
      </div>

      <div id="arenaMount"></div>
    `;

    main.querySelectorAll("[data-fg]").forEach(group => {
      const k = group.dataset.fg;
      group.querySelectorAll("[data-fv]").forEach(btn => {
        btn.addEventListener("click", () => {
          arenaFilter[k] = btn.dataset.fv;
          renderQuizArena(main);
        });
      });
    });

    document.getElementById("arenaModSelect").addEventListener("change", e => {
      arenaFilter.module = e.target.value;
      renderQuizArena(main);
    });

    document.getElementById("arenaShuffleBtn").addEventListener("click", () => {
      arenaFilter.shuffled = true;
      arenaFilter.seed = Math.floor(Math.random() * 100000);
      renderQuizArena(main);
    });

    renderQuizList(document.getElementById("arenaMount"), filtered, () => renderQuizArena(main));
  }

  // ==================== CAPSTONE EXAM ====================
  function renderCapstone(main) {
    const qs = window.CAPSTONE_IDS.map(id => QUIZ_MAP[id]).filter(Boolean);
    const coreQs = qs.filter(q => q.part === "core");
    const distQs = qs.filter(q => q.part === "dist");

    let scoreHtml = "";
    if (capstoneSubmitted) {
      const totalCorrect = qs.filter(q => state.quizAnswers[q.id]?.correct).length;
      const coreOk = coreQs.filter(q => state.quizAnswers[q.id]?.correct).length;
      const distOk = distQs.filter(q => state.quizAnswers[q.id]?.correct).length;
      const pct = Math.round((totalCorrect / qs.length) * 100);
      const passed = pct >= 90;
      scoreHtml = `
        <div class="callout ${passed ? "ok" : "warn"}">
          <strong>${passed ? "🎉 Principal Design Review PASSED!" : "📋 Review Complete — Keep Drilling Weak Spots"}</strong><br>
          Score: <strong class="mono">${totalCorrect}/${qs.length} (${pct}%)</strong> ·
          Part I Core: <strong class="mono">${coreOk}/${coreQs.length}</strong> ·
          Part II Distributed: <strong class="mono">${distOk}/${distQs.length}</strong>
          (Target threshold: ≥ 90% = 11/12).
        </div>
      `;
    }

    main.innerHTML = `
      <header class="hero">
        <div class="badge-row">
          <span class="badge quiz">Capstone Assessment</span>
          <span class="badge core">6 Core Questions</span>
          <span class="badge dist">6 Distributed Questions</span>
        </div>
        <h1>Principal Engineer Architecture Review Exam</h1>
        <p class="lede">
          One high-signal question from each of the 12 modules — covering DFS parallel planning, EnsureRequirements,
          deadlock-free shuffles, hash-seed isolation, NULL-inversion pruning, join normalization, Two-Phase salt,
          Arrow Flight backpressure, AQE driver paths, and observability ordering.
        </p>
        <div class="btn-row">
          ${!capstoneSubmitted
            ? `<button class="btn quiz" id="gradeCapstoneBtn">Grade All 12 Answers</button>`
            : `<button class="btn" id="retakeCapstoneBtn">Retake Capstone Exam</button>`}
          <a href="#quiz-arena" class="btn">Back to Full Quiz Arena</a>
        </div>
      </header>
      ${scoreHtml}
      <div id="capstoneMount"></div>
      ${!capstoneSubmitted ? `<div class="btn-row" style="margin-top:1.5rem"><button class="btn quiz" id="gradeCapstoneBtnBottom">Grade All 12 Answers</button></div>` : ""}
    `;

    const mount = document.getElementById("capstoneMount");
    renderQuizList(mount, qs, () => renderCapstone(main), { examMode: true });

    const grade = () => {
      qs.forEach(q => {
        const d = getDraft(q);
        const correct = evaluateQuestion(q, d.selected);
        const prev = state.quizAnswers[q.id]?.attempts || 0;
        state.quizAnswers[q.id] = {
          selected: Array.isArray(d.selected) ? [...d.selected] : d.selected,
          correct,
          confidence: d.confidence,
          attempts: prev + 1,
          timestamp: Date.now()
        };
      });
      capstoneSubmitted = true;
      saveState();
      renderCapstone(main);
    };

    document.getElementById("gradeCapstoneBtn")?.addEventListener("click", grade);
    document.getElementById("gradeCapstoneBtnBottom")?.addEventListener("click", grade);
    document.getElementById("retakeCapstoneBtn")?.addEventListener("click", () => {
      qs.forEach(q => { delete state.quizAnswers[q.id]; delete drafts[q.id]; });
      capstoneSubmitted = false;
      saveState();
      renderCapstone(main);
    });
  }

  // ==================== SIMULATORS LABS VIEW ====================
  function renderLabs(main) {
    const sims = Object.values(window.SIMULATORS);
    main.innerHTML = `
      <header class="hero">
        <div class="badge-row">
          <span class="badge core">Interactive Playgrounds</span>
          <span class="badge dist">${sims.length} Live Simulators</span>
        </div>
        <h1>Interactive Systems Simulators</h1>
        <p class="lede">
          Manipulate pruning predicates, fractional union task counts, Two-Phase salted shuffle fanout,
          and AQE driver-path extrapolation directly to build intuition for both codebases.
        </p>
      </header>
      ${sims.map(sim => {
        const mod = MODULE_MAP[sim.module];
        return `
          <section class="sim-box">
            <div class="sim-head">
              <div>
                <span class="badge ${mod.part}">${escapeHtml(sim.badge)}</span>
                <h2 style="font-size:1.25rem;margin-top:0.4rem">${escapeHtml(sim.title)}</h2>
              </div>
              <a href="#module/${sim.module}" class="btn">Read Module ${mod.num} →</a>
            </div>
            <p style="color:var(--ink-2);font-size:0.92rem;margin:0 0 0.85rem">${escapeHtml(sim.desc)}</p>
            <div data-sim-mount="${sim.id}"></div>
          </section>
        `;
      }).join("")}
    `;
    sims.forEach(sim => {
      const mountEl = main.querySelector(`[data-sim-mount="${sim.id}"]`);
      if (mountEl) {
        sim.mount(mountEl);
        new MutationObserver(() => linkifyDocsRs(mountEl)).observe(mountEl, { childList: true, subtree: true });
      }
    });
  }

  // ==================== SEARCH MODAL ====================
  function openSearch() {
    const modal = document.getElementById("searchModal");
    modal.hidden = false;
    const input = document.getElementById("searchInput");
    input.value = "";
    input.focus();
    runSearch("");
  }

  function closeSearch() {
    document.getElementById("searchModal").hidden = true;
  }

  function runSearch(query) {
    const q = query.trim().toLowerCase();
    const resEl = document.getElementById("searchResults");
    const hits = [];

    for (const m of ALL_MODULES) {
      const hay = `${m.title} ${m.subtitle} ${m.tags.join(" ")} ${m.codeTour.map(c => c.path + " " + c.why).join(" ")} ${m.sections.map(s => s.heading).join(" ")}`.toLowerCase();
      if (!q || hay.includes(q)) {
        hits.push({
          href: `#module/${m.id}`,
          title: `Module ${m.num}: ${m.title}`,
          sub: `${m.partLabel} · ${m.tags.join(", ")}`
        });
      }
    }
    if (q.length >= 2) {
      for (const item of window.QUIZ_BANK) {
        const hay = `${item.prompt} ${item.tags.join(" ")} ${item.citation}`.toLowerCase();
        if (hay.includes(q)) {
          hits.push({
            href: `#module/${item.module}`,
            title: `Quiz (M${MODULE_MAP[item.module].num}): ${item.prompt.slice(0, 88)}...`,
            sub: `${typeLabel(item.type)} · ${item.citation}`
          });
        }
      }
    }

    resEl.innerHTML = hits.slice(0, 14).map(h => `
      <a class="search-hit" href="${h.href}">
        <strong>${escapeHtml(h.title)}</strong>
        <small>${escapeHtml(h.sub)}</small>
      </a>
    `).join("") || `<div style="padding:0.75rem;color:var(--ink-3);font-family:var(--f-display)">No matches for "${escapeHtml(query)}".</div>`;

    resEl.querySelectorAll("a").forEach(a => a.addEventListener("click", closeSearch));
  }

  // ==================== INIT & CONTROLS ====================
  function init() {
    applyTheme();
    renderSidebar();
    renderView();

    window.addEventListener("hashchange", renderView);

    document.getElementById("themeToggle").addEventListener("click", () => {
      const isDark = document.documentElement.getAttribute("data-theme") === "dark" ||
        (!state.theme && window.matchMedia("(prefers-color-scheme: dark)").matches);
      state.theme = isDark ? "light" : "dark";
      applyTheme();
      saveState();
    });

    document.getElementById("mobileMenuBtn").addEventListener("click", () => {
      const sb = document.getElementById("sidebar");
      const open = sb.classList.toggle("open");
      document.getElementById("sidebarBackdrop").classList.toggle("open", open);
      document.getElementById("mobileMenuBtn").setAttribute("aria-expanded", String(open));
    });
    document.getElementById("sidebarBackdrop").addEventListener("click", closeMobileSidebar);

    // Swipe-left to close mobile drawer cleanly
    let touchStartX = null;
    const sbEl = document.getElementById("sidebar");
    sbEl.addEventListener("touchstart", e => {
      touchStartX = e.touches?.[0]?.clientX ?? null;
    }, { passive: true });
    sbEl.addEventListener("touchend", e => {
      if (touchStartX === null) return;
      const endX = e.changedTouches?.[0]?.clientX ?? touchStartX;
      if (touchStartX - endX > 55) closeMobileSidebar();
      touchStartX = null;
    }, { passive: true });

    document.getElementById("searchBtn").addEventListener("click", openSearch);
    document.getElementById("closeSearchBtn").addEventListener("click", closeSearch);
    document.getElementById("searchModal").addEventListener("click", e => {
      if (e.target.id === "searchModal") closeSearch();
    });
    document.getElementById("searchInput").addEventListener("input", e => runSearch(e.target.value));

    document.addEventListener("keydown", e => {
      if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        openSearch();
      } else if (e.key === "Escape") {
        closeSearch();
        closeMobileSidebar();
      }
    });

    // Export / Import / Reset
    document.getElementById("exportProgressBtn").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "datafusion-course-progress.json";
      a.click();
      URL.revokeObjectURL(a.href);
    });

    const fileIn = document.getElementById("importFileInput");
    document.getElementById("importProgressBtn").addEventListener("click", () => fileIn.click());
    fileIn.addEventListener("change", async () => {
      const f = fileIn.files?.[0];
      if (!f) return;
      try {
        const imported = JSON.parse(await f.text());
        state = Object.assign(defaultState(), imported);
        applyTheme();
        saveState();
        renderSidebar();
        renderView();
      } catch {
        alert("Invalid progress JSON file.");
      }
      fileIn.value = "";
    });

    document.getElementById("resetProgressBtn").addEventListener("click", () => {
      if (!confirm("Reset all completed modules, milestones, and quiz answers?")) return;
      const keepTheme = state.theme;
      state = defaultState();
      state.theme = keepTheme;
      Object.keys(drafts).forEach(k => delete drafts[k]);
      capstoneSubmitted = false;
      saveState();
      renderSidebar();
      renderView();
    });
  }

  init();
})();
