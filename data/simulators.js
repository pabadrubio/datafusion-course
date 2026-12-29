/* 4 Interactive Visual Simulators embedded inside modules and in the #labs view */
window.SIMULATORS = {
  "parquet-pruning": {
    id: "parquet-pruning",
    module: "m5",
    badge: "Part I · Module 5 Lab",
    title: "Parquet 5-Layer Pruning, NULL-Inversion & Dynamic Filter Simulator",
    desc: "Toggle predicate shape, missing statistics (NULL inversion!), Bloom filters, and runtime TopK/Join dynamic filters to watch how DataFusion shrinks 1,000 Parquet files down to surviving decoded rows.",
    mount(el) {
      el.innerHTML = `
        <div class="sim-controls">
          <div class="ctrl">
            <label>Query Predicate</label>
            <select data-k="pred">
              <option value="range">WHERE amount &gt; 900 (High selectivity)</option>
              <option value="eq">WHERE user_id = 424242 (Point lookup + Bloom)</option>
              <option value="nullstats">WHERE amount &gt; 900 (Missing RG min/max stats → NULL!)</option>
              <option value="fully">WHERE ts &gt;= '2026-12-01' (Aligned Hive + RG bounds)</option>
            </select>
          </div>
          <div class="ctrl">
            <label>Parquet Bloom Filter</label>
            <select data-k="bloom">
              <option value="on">Enabled (Sbbf)</option>
              <option value="off">Disabled</option>
            </select>
          </div>
          <div class="ctrl">
            <label>Dynamic Filter Pushdown</label>
            <select data-k="dyn">
              <option value="on">Active (HashJoin / TopK gen=3)</option>
              <option value="off">None (Static only)</option>
            </select>
          </div>
          <div class="ctrl">
            <label>Late Materialization (RowFilter)</label>
            <select data-k="late">
              <option value="on">Enabled (smallest col first)</option>
              <option value="off">Disabled (decode all cols)</option>
            </select>
          </div>
        </div>
        <div class="sim-out" data-out></div>
      `;
      const out = el.querySelector("[data-out]");
      const update = () => {
        const pred = el.querySelector('[data-k="pred"]').value;
        const bloom = el.querySelector('[data-k="bloom"]').value === "on";
        const dyn = el.querySelector('[data-k="dyn"]').value === "on";
        const late = el.querySelector('[data-k="late"]').value === "on";

        let rewrite = "", note = "", rgClass = "";
        let files = 1000, rgs = 4000, pages = 40000, decodedColsPct = 100, finalRowsPct = 1.2;

        if (pred === "range") {
          rewrite = "amount_max > 900   // false ⇒ PRUNE; true or NULL ⇒ KEEP";
          files = dyn ? 48 : 160;
          rgs = dyn ? 110 : 420;
          pages = dyn ? 380 : 1900;
          decodedColsPct = late ? 4.5 : 100;
          finalRowsPct = dyn ? 0.4 : 1.5;
          rgClass = `Skip: ${4000 - rgs} · Scan(RowFilter): ${rgs - 12} · fully_matched: 12`;
          note = dyn
            ? "Dynamic filter (generation=3) tightened bounds between files via FilePruner & RowGroupAccessPlanFilter!"
            : "Static min/max pruning eliminates 84% of files before opening a single Parquet footer.";
        } else if (pred === "eq") {
          rewrite = "user_id_min <= 424242 AND user_id_max >= 424242  [+ Sbbf Bloom check]";
          files = dyn ? 12 : 40;
          rgs = bloom ? (dyn ? 3 : 9) : (dyn ? 45 : 140);
          pages = bloom ? (dyn ? 6 : 18) : (dyn ? 180 : 620);
          decodedColsPct = late ? 1.2 : 100;
          finalRowsPct = 0.01;
          rgClass = `Skip: ${4000 - rgs} · Scan(RowFilter): ${rgs} · fully_matched: 0`;
          note = bloom
            ? "Parquet Bloom Filter (Sbbf) kills >93% of row groups whose wide min/max range overlapped 424242!"
            : "Without Bloom filters, wide user_id min/max ranges force scanning 15× more row groups.";
        } else if (pred === "nullstats") {
          rewrite = "amount_max (NULL) > 900  ⇒  NULL  ⇒  KEEP! (Tri-state NULL Inversion)";
          files = 1000;
          rgs = 4000;
          pages = 40000;
          decodedColsPct = late ? 18 : 100;
          finalRowsPct = 1.5;
          rgClass = "Skip: 0 · Scan(RowFilter): 4000 · fully_matched: 0";
          note = "CRITICAL INVARIANT: Because min/max stats are missing, PruningPredicate yields NULL. Unlike SQL WHERE (which drops NULL), PruningPredicate MUST KEEP all 4,000 row groups to avoid silent data loss! Late materialization still saves 82% of projected column decoding.";
        } else {
          rewrite = "ts_min >= '2026-12-01' AND null_count == 0  ⇒  fully_matched!";
          files = 32;
          rgs = 128;
          pages = 1280;
          decodedColsPct = late ? 3.2 : 3.2;
          finalRowsPct = 3.2;
          rgClass = "Skip: 3872 · Scan(RowFilter): 4 · fully_matched: 124 (RowFilter SKIPPED + early LIMIT!)";
          note = "124 row groups are proven mathematically inside the predicate (ParquetAccessPlan::fully_matched): DataFusion skips evaluating RowFilter completely and counts their exact row counts toward pushed-down LIMITs!";
        }

        const pct = (v, tot) => Math.max(1.5, Math.min(100, (v / tot) * 100)).toFixed(1);
        out.innerHTML = `
          <div class="callout ${pred === "nullstats" ? "warn" : "ok"}">
            <strong>Rewritten <code>PruningPredicate</code>:</strong> <code>${rewrite}</code><br>
            <span>${note}</span>
          </div>
          <div class="funnel-row">
            <strong>1. FilePruner</strong>
            <div class="funnel-track"><div class="funnel-bar" style="width:${pct(files, 1000)}%"></div></div>
            <span class="mono">${files} / 1,000 files</span>
          </div>
          <div class="funnel-row">
            <strong>2. Row Groups (+Bloom)</strong>
            <div class="funnel-track"><div class="funnel-bar" style="width:${pct(rgs, 4000)}%"></div></div>
            <span class="mono">${rgs} / 4,000 RGs</span>
          </div>
          <div class="funnel-row">
            <strong>3. Page Index</strong>
            <div class="funnel-track"><div class="funnel-bar" style="width:${pct(pages, 40000)}%"></div></div>
            <span class="mono">${pages.toLocaleString()} / 40k pgs</span>
          </div>
          <div class="funnel-row">
            <strong>4. Projected Col Decode</strong>
            <div class="funnel-track"><div class="funnel-bar ${late ? "ok" : "dist"}" style="width:${decodedColsPct}%"></div></div>
            <span class="mono">${decodedColsPct}% cols decoded</span>
          </div>
          <div class="src-note mono" style="font-size:0.76rem;color:var(--ink-2)">RowGroupAccessPlan classification → ${rgClass}</div>
        `;
      };
      el.querySelectorAll("select").forEach(s => s.addEventListener("change", update));
      update();
    }
  },

  "task-count-hare": {
    id: "task-count-hare",
    module: "m8",
    badge: "Part II · Module 8 Lab",
    title: "TaskCountAnnotation (f64) Merge & Hare Union Apportionment Playground",
    desc: "Experiment with fractional Desired(f64) leaf hints, hard Maximum(usize) caps, and ChildrenIsolatorUnionExec::split_children Hare largest-remainder allocation.",
    mount(el) {
      el.innerHTML = `
        <div class="sim-controls">
          <div class="ctrl">
            <label>Cluster Max Tasks <span class="mono" data-v="budget">6</span></label>
            <input type="range" min="1" max="16" value="6" data-k="budget">
          </div>
          <div class="ctrl">
            <label>Child 0 Desired(f64) <span class="mono" data-v="w0">2.60</span></label>
            <input type="range" min="0.1" max="8" step="0.05" value="2.6" data-k="w0">
          </div>
          <div class="ctrl">
            <label>Child 1 Desired(f64) <span class="mono" data-v="w1">1.70</span></label>
            <input type="range" min="0.1" max="8" step="0.05" value="1.7" data-k="w1">
          </div>
          <div class="ctrl">
            <label>Child 2 Desired(f64) <span class="mono" data-v="w2">0.70</span></label>
            <input type="range" min="0.1" max="8" step="0.05" value="0.7" data-k="w2">
          </div>
          <div class="ctrl">
            <label>Child 0 Optional Max Cap</label>
            <select data-k="cap0">
              <option value="none">None (Desired only)</option>
              <option value="1">Maximum(1)</option>
              <option value="2">Maximum(2)</option>
              <option value="3">Maximum(3)</option>
            </select>
          </div>
        </div>
        <div class="sim-out" data-out></div>
      `;
      const out = el.querySelector("[data-out]");
      const update = () => {
        const maxTasks = parseInt(el.querySelector('[data-k="budget"]').value, 10);
        const w = [0, 1, 2].map(i => parseFloat(el.querySelector(`[data-k="w${i}"]`).value));
        const cap0Raw = el.querySelector('[data-k="cap0"]').value;
        const caps = [cap0Raw === "none" ? null : parseInt(cap0Raw, 10), null, null];

        el.querySelector('[data-v="budget"]').textContent = maxTasks;
        w.forEach((v, i) => { el.querySelector(`[data-v="w${i}"]`).textContent = v.toFixed(2); });

        // Phase 1: Union sums children's as_f64() (if capped, cap is the annotation)
        const effWeights = w.map((v, i) => (caps[i] !== null ? Math.min(v, caps[i]) : v));
        const rawSum = effWeights.reduce((a, b) => a + b, 0);
        const naiveCeilSum = effWeights.reduce((a, b) => a + Math.max(1, Math.ceil(b)), 0);
        const unionDesiredTasks = Math.min(maxTasks, Math.max(1, Math.ceil(rawSum)));

        // Phase 2: Hare largest-remainder split_children
        const sumW = effWeights.reduce((a, b) => a + b, 0) || 1;
        const exact = effWeights.map(x => (unionDesiredTasks * x) / sumW);
        const alloc = exact.map((q, i) => {
          let f = Math.floor(q);
          if (caps[i] !== null) f = Math.min(f, caps[i]);
          return f;
        });
        let rem = unionDesiredTasks - alloc.reduce((a, b) => a + b, 0);
        const order = [0, 1, 2]
          .map(i => ({ i, frac: exact[i] - Math.floor(exact[i]) }))
          .sort((a, b) => (b.frac - a.frac) || (a.i - b.i));
        for (const item of order) {
          if (rem <= 0) break;
          if (caps[item.i] === null || alloc[item.i] < caps[item.i]) {
            alloc[item.i] += 1;
            rem -= 1;
          }
        }
        // Check zero-allocation children (placed round-robin into occupied slots)
        const zeroChildren = alloc.map((a, i) => a === 0 ? i : -1).filter(i => i >= 0);

        out.innerHTML = `
          <div class="grid-3">
            <div class="stat-card">
              <div class="eyebrow">Union Phase 1 Sum</div>
              <div class="stat-val mono">Desired(${rawSum.toFixed(2)})</div>
              <div class="stat-sub">vs naive usize ceil sum: ${naiveCeilSum}</div>
            </div>
            <div class="stat-card">
              <div class="eyebrow">Clamped Stage Budget</div>
              <div class="stat-val mono">${unionDesiredTasks} tasks</div>
              <div class="stat-sub">min(ceil(${rawSum.toFixed(2)}), max_tasks=${maxTasks})</div>
            </div>
            <div class="stat-card">
              <div class="eyebrow">Hare Allocation</div>
              <div class="stat-val mono">[${alloc.join(", ")}]</div>
              <div class="stat-sub">${rem > 0 ? `${rem} leftover slot(s) empty (all capped)` : zeroChildren.length ? `Child ${zeroChildren.join(",")} placed round-robin into occupied slots` : "Exact budget fit"}</div>
            </div>
          </div>
          <div class="tbl-wrap">
            <table>
              <thead><tr><th>Union Child</th><th>Effective Weight</th><th>Exact Quota</th><th>Floor</th><th>Fractional Part</th><th>Final Tasks</th></tr></thead>
              <tbody>
                ${[0, 1, 2].map(i => `
                  <tr>
                    <td><code>Child ${i}</code>${caps[i] !== null ? ` <span class="badge warn">Max(${caps[i]})</span>` : ""}</td>
                    <td class="mono">${effWeights[i].toFixed(2)}</td>
                    <td class="mono">${exact[i].toFixed(3)}</td>
                    <td class="mono">${Math.floor(exact[i])}</td>
                    <td class="mono">${(exact[i] - Math.floor(exact[i])).toFixed(3)}</td>
                    <td class="mono"><strong>${alloc[i]}</strong>${alloc[i] === 0 ? " (shares slot)" : ""}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        `;
      };
      el.querySelectorAll("input, select").forEach(x => x.addEventListener("input", update));
      update();
    }
  },

  "shuffle-topology": {
    id: "shuffle-topology",
    module: "m9",
    badge: "Part II · Module 9 Lab",
    title: "Distributed Join Normalization & Direct vs. Two-Phase Salted Shuffle Simulator",
    desc: "Tune producer/consumer tasks, local partitions, fanout threshold (default 128), and join type to inspect the exact NetworkShuffleExec mode, partition fanout, salt behavior, and live stage DAG.",
    mount(el) {
      el.innerHTML = `
        <div class="sim-controls">
          <div class="ctrl">
            <label>Producer Tasks (N) <span class="mono" data-v="n">4</span></label>
            <input type="range" min="1" max="32" value="4" data-k="n">
          </div>
          <div class="ctrl">
            <label>Consumer Tasks (M) <span class="mono" data-v="m">16</span></label>
            <input type="range" min="1" max="32" value="16" data-k="m">
          </div>
          <div class="ctrl">
            <label>Local Partitions (P) <span class="mono" data-v="p">8</span></label>
            <input type="range" min="1" max="16" value="8" data-k="p">
          </div>
          <div class="ctrl">
            <label>Two-Phase Threshold <span class="mono" data-v="th">128</span></label>
            <input type="range" min="16" max="256" step="16" value="128" data-k="th">
          </div>
          <div class="ctrl">
            <label>CollectLeft Join Type</label>
            <select data-k="join">
              <option value="inner">Inner / Right / RightSemi (Broadcast-Safe)</option>
              <option value="left">Left / Full / LeftAnti (Build-Emitting)</option>
              <option value="null_anti">LeftAnti (null_aware = true)</option>
            </select>
          </div>
        </div>
        <div class="sim-out" data-out></div>
      `;
      const out = el.querySelector("[data-out]");
      const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
      const update = () => {
        const N = parseInt(el.querySelector('[data-k="n"]').value, 10);
        const M = parseInt(el.querySelector('[data-k="m"]').value, 10);
        const P = parseInt(el.querySelector('[data-k="p"]').value, 10);
        const th = parseInt(el.querySelector('[data-k="th"]').value, 10);
        const join = el.querySelector('[data-k="join"]').value;

        el.querySelector('[data-v="n"]').textContent = N;
        el.querySelector('[data-v="m"]').textContent = M;
        el.querySelector('[data-v="p"]').textContent = P;
        el.querySelector('[data-v="th"]').textContent = th;

        const elided = N === 1 && M === 1;
        const fanout = M * P;
        const twoPhase = !elided && fanout >= th;
        const prodParts = elided ? P : (twoPhase ? M : fanout);
        const g = gcd(M, P);

        let joinMsg = "";
        if (join === "inner") {
          joinMsg = "Broadcast-safe! insert_broadcast_execs wraps build side in CoalescePartitionsExec(BroadcastExec) → NetworkBroadcastExec.";
        } else if (join === "left") {
          joinMsg = "Build-side-emitting! normalize_collect_joins rewrites CollectLeft → PartitionMode::Partitioned with Hash RepartitionExec on BOTH sides (preserving DynamicFilter Arc identity).";
        } else {
          joinMsg = "null_aware anti-join! Cannot broadcast AND cannot run Partitioned (global NULL existence) → forced to Maximum(1) task!";
        }

        const dag = elided
          ? `1→1 Boundary Elision!\nprepare_network_boundaries strips NetworkShuffleExec completely.\nReturns original vanilla DataFusion ExecutionPlan (0 gRPC hops).`
          : twoPhase
            ? `┌───── Stage 2 ── tasks=${M}, partitions=${P} (total streams: ${M * P})
│ RepartitionExec: Hash([k], ${P})                     ◄── consumer-side local re-hash!
│   [Stage 1] => NetworkShuffleExec (TwoPhase): output_partitions=${N} (UnknownPartitioning), input_tasks=${N}
│                Each partition p pulls ONLY global partition ${"{task_index}"} from producer task p
└───────────────────────────────────────────────────────────────────────
  ┌───── Stage 1 ── tasks=${N}, partitions=${P} → producer head: ${prodParts} (was ${fanout}!)
  │ RepartitionExec: Hash([k, lit(0x517cc1b727220a95)], ${M})  ◄── SALTED! breaks gcd(M=${M}, P=${P})=${g} skew
  │   Partial / Scan ...
  └─────────────────────────────────────────────────────────────────────`
            : `┌───── Stage 2 ── tasks=${M}, partitions=${P} (total streams: ${M * P})
│ AggregateExec(FinalPartitioned) / HashJoinExec
│   [Stage 1] => NetworkShuffleExec (Direct): output_partitions=${P} (Hash([k], ${P})), input_tasks=${N}
│                Task t multiplexes range [t*${P} .. (t+1)*${P}) over 1 Flight stream per producer task
└───────────────────────────────────────────────────────────────────────
  ┌───── Stage 1 ── tasks=${N}, partitions=${P} → producer head: ${prodParts} partitions
  │ RepartitionExec: Hash([k], ${fanout})
  │   Partial / Scan ...
  └─────────────────────────────────────────────────────────────────────`;

        out.innerHTML = `
          <div class="grid-4">
            <div class="stat-card">
              <div class="eyebrow">Shuffle Mode</div>
              <div class="stat-val">${elided ? "Elided" : (twoPhase ? "TwoPhase" : "Direct")}</div>
              <div class="stat-sub">M × P = ${fanout} ${twoPhase ? "≥" : "<"} ${th}</div>
            </div>
            <div class="stat-card">
              <div class="eyebrow">Producer Fan-Out</div>
              <div class="stat-val mono">${prodParts}</div>
              <div class="stat-sub">${twoPhase ? `${(fanout / prodParts).toFixed(1)}× reduction vs Direct` : "M × P partitions / task"}</div>
            </div>
            <div class="stat-card">
              <div class="eyebrow">Flight Streams</div>
              <div class="stat-val mono">${elided ? 0 : N * M}</div>
              <div class="stat-sub">1 multiplexed stream per (N, M)</div>
            </div>
            <div class="stat-card">
              <div class="eyebrow">Hash Correlation</div>
              <div class="stat-val mono">gcd=${g}</div>
              <div class="stat-sub">${g > 1 ? `Without salt, ${((1 - 1 / g) * 100).toFixed(0)}% cores idle!` : "Coprime, salt still protects"}</div>
            </div>
          </div>
          <div class="callout ${join === "null_anti" ? "warn" : "dist"}"><strong>Join Normalization:</strong> ${joinMsg}</div>
          <div class="stage-diagram">${dag}</div>
        `;
      };
      el.querySelectorAll("input, select").forEach(x => x.addEventListener("input", update));
      update();
    }
  },

  "aqe-sampler": {
    id: "aqe-sampler",
    module: "m11",
    badge: "Part II · Module 11 Lab",
    title: "AQE SamplerExec LoadInfo Extrapolation & Task-Sizing Simulator",
    desc: "Simulate runtime LoadInfo reports arriving at the coordinator, driver-path progress extrapolation, FALLBACK_PCT_COMPLETION (0.2), reached_eos handling, and downstream task sizing.",
    mount(el) {
      el.innerHTML = `
        <div class="sim-controls">
          <div class="ctrl">
            <label>Total Stage Partitions <span class="mono" data-v="tot">16</span></label>
            <input type="range" min="2" max="64" value="16" data-k="tot">
          </div>
          <div class="ctrl">
            <label>Sampled Bytes Reported (MiB) <span class="mono" data-v="bytes">24</span></label>
            <input type="range" min="1" max="200" value="24" data-k="bytes">
          </div>
          <div class="ctrl">
            <label>Consumed Driver Rows (k) <span class="mono" data-v="cons">400</span></label>
            <input type="range" min="10" max="5000" step="10" value="400" data-k="cons">
          </div>
          <div class="ctrl">
            <label>Est. Total Driver Rows (k)</label>
            <select data-k="est">
              <option value="10000">10,000k (10M exact/inexact stat)</option>
              <option value="2000">2,000k (2M rows)</option>
              <option value="absent">Absent (Unknown leaf stats!)</option>
            </select>
          </div>
          <div class="ctrl">
            <label>All Sampled Reached EOS?</label>
            <select data-k="eos">
              <option value="no">No (streaming mid-stage)</option>
              <option value="yes">Yes (reached_eos = true)</option>
            </select>
          </div>
          <div class="ctrl">
            <label>dynamic_bytes_per_partition (MiB)</label>
            <select data-k="bpp">
              <option value="32">32 MiB</option>
              <option value="64" selected>64 MiB</option>
              <option value="128">128 MiB</option>
            </select>
          </div>
        </div>
        <div class="sim-out" data-out></div>
      `;
      const out = el.querySelector("[data-out]");
      const update = () => {
        const tot = parseInt(el.querySelector('[data-k="tot"]').value, 10);
        const bytesMiB = parseFloat(el.querySelector('[data-k="bytes"]').value);
        const consK = parseFloat(el.querySelector('[data-k="cons"]').value);
        const estRaw = el.querySelector('[data-k="est"]').value;
        const eos = el.querySelector('[data-k="eos"]').value === "yes";
        const bpp = parseFloat(el.querySelector('[data-k="bpp"]').value);

        el.querySelector('[data-v="tot"]').textContent = tot;
        el.querySelector('[data-v="bytes"]').textContent = bytesMiB;
        el.querySelector('[data-v="cons"]').textContent = consK;

        const thresholdParts = Math.max(1, Math.round(tot * 0.2));
        const scale = tot / thresholdParts;
        const normBytes = bytesMiB * scale;
        const normConsK = consK * scale;

        let pctSampled, pctReason;
        if (eos) {
          pctSampled = 1.0;
          pctReason = "All reporting partitions reached EOS → completion = 100% (prevents 0/0 blowup)";
        } else if (estRaw === "absent") {
          pctSampled = 0.2;
          pctReason = "Driver leaf lacks row-count statistics → FALLBACK_PCT_COMPLETION = 0.20";
        } else {
          const estK = parseFloat(estRaw);
          pctSampled = Math.min(1.0, Math.max(0.001, normConsK / estK));
          pctReason = `min(1.0, normalized_driver_rows (${normConsK.toFixed(0)}k) / estimated_leaf_rows (${estK}k)) = ${(pctSampled * 100).toFixed(1)}%`;
        }

        const estOutputMiB = normBytes / pctSampled;
        const localParts = 4;
        const estTasks = Math.max(1, Math.ceil(estOutputMiB / (bpp * localParts)));

        out.innerHTML = `
          <div class="grid-4">
            <div class="stat-card">
              <div class="eyebrow">20% Threshold</div>
              <div class="stat-val mono">${thresholdParts} / ${tot}</div>
              <div class="stat-sub">short-circuit reporting parts</div>
            </div>
            <div class="stat-card">
              <div class="eyebrow">Normalized Sample</div>
              <div class="stat-val mono">${normBytes.toFixed(0)} MiB</div>
              <div class="stat-sub">${bytesMiB} MiB × (${tot}/${thresholdParts})</div>
            </div>
            <div class="stat-card">
              <div class="eyebrow">Est. Completion</div>
              <div class="stat-val mono">${(pctSampled * 100).toFixed(1)}%</div>
              <div class="stat-sub">${eos ? "EOS exact" : (estRaw === "absent" ? "fallback 0.2" : "driver-path ratio")}</div>
            </div>
            <div class="stat-card">
              <div class="eyebrow">Extrapolated Output</div>
              <div class="stat-val mono">${estOutputMiB.toFixed(0)} MiB</div>
              <div class="stat-sub">≈ ${estTasks} downstream tasks (@${localParts}p)</div>
            </div>
          </div>
          <div class="callout ${estRaw === "absent" && !eos ? "warn" : "ok"}">
            <strong>Completion Formula:</strong> ${pctReason}<br>
            <strong>Downstream Boundary Annotation:</strong> Attached runtime <code>Statistics</code> (${estOutputMiB.toFixed(0)} MiB) onto <code>Stage::Remote</code> and seeded boundary with <code>Desired(0.0)</code> so 3D <code>Cost { cpu, memory, network }</code> drives Stage N+1 sizing!
          </div>
        `;
      };
      el.querySelectorAll("input, select").forEach(x => x.addEventListener("input", update));
      update();
    }
  }
};
