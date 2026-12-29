/* Part II: DataFusion Distributed (Modules 7–12) — Visual, Concept-First Senior Systems Curriculum */
window.MODULES_DISTRIBUTED = [
  {
    id: "m7",
    num: "07",
    part: "dist",
    partLabel: "Part II · DataFusion Distributed",
    title: "Philosophy, Core Concepts & Comparing Distributed Engines",
    subtitle: "Why DataFusion Distributed is a post-physical-plan Rust library for interactive streaming analytics — and how Stages, Tasks, Partitions, and symmetric nodes fit together.",
    estTime: "45 min",
    tags: ["Architecture", "Ballista vs DF-Dist", "Apache Donation #784", "Datadog"],
    sections: [
      {
        heading: "1. Four Core Tenets & Origin Story",
        html: `
          <p>Originally built by Datadog engineers (detailed in Datadog's Oct &amp; Nov 2026 engineering blogs) and proposed for donation to the Apache Software Foundation under the DataFusion PMC (<strong>Issue #784</strong>, Nov 2026 PMC vote), <code>datafusion-distributed</code> scales Apache DataFusion across a cluster using four explicit design bets:</p>
          <div class="grid-2">
            <div class="card">
              <h3>1. A Library, Not an Engine</h3>
              <p>A distributed plan <em>is</em> a vanilla DataFusion <code>ExecutionPlan</code> with network boundary nodes injected <strong>after</strong> normal physical planning. Existing custom <code>TableProvider</code>s, UDFs, and <code>PhysicalOptimizerRule</code>s keep working unchanged.</p>
            </div>
            <div class="card">
              <h3>2. Unopinionated Networking</h3>
              <p>No built-in cluster manager, Raft scheduler, or service discovery. Your app supplies <code>WorkerResolver</code> (worker <code>Url</code>s), optional <code>ChannelResolver</code> (mTLS/auth/pooling), and mounts <code>Worker::into_worker_server()</code> onto its own Tonic gRPC server.</p>
            </div>
            <div class="card">
              <h3>3. Symmetric Nodes</h3>
              <p>No hard coordinator/worker split: any node can coordinate one query while serving worker tasks for another. When a task routes to self, <code>LocalWorkerContext</code> short-circuits through <code>InProcessWorkerClient</code> with zero serialization.</p>
            </div>
            <div class="card">
              <h3>4. Interactive Streaming (No Disk Shuffle)</h3>
              <p>Stages execute concurrently and stream Arrow <code>RecordBatch</code>es directly over gRPC Arrow Flight. Mid-query worker crashes fail the query — for sub-second interactive queries, retrying from scratch beats checkpointing intermediate shuffles to disk!</p>
            </div>
          </div>
          <div class="tbl-wrap">
            <table>
              <thead>
                <tr><th>Dimension</th><th><code>datafusion-distributed</code></th><th>Apache DataFusion Ballista</th><th>Spark SQL</th></tr>
              </thead>
              <tbody>
                <tr><td><strong>Workload Target</strong></td><td>Interactive, low-latency analytics (Trino/ClickHouse style)</td><td>Batch ETL &amp; long-running analytical jobs</td><td>Large-scale batch ETL &amp; ML pipelines</td></tr>
                <tr><td><strong>Shuffle Transport</strong></td><td>In-memory streaming over gRPC Arrow Flight</td><td>Materialized shuffle files on local disk</td><td>Materialized disk shuffle + external shuffle service</td></tr>
                <tr><td><strong>Stage Execution</strong></td><td>Pipelined (all-at-once) or progressive AQE</td><td>Stage-by-stage barrier scheduling</td><td>Stage-by-stage barrier scheduling</td></tr>
                <tr><td><strong>Fault Tolerance</strong></td><td>Dial-time worker failover; mid-query retry whole query</td><td>Task-level recovery from disk shuffles</td><td>Lineage-based task recomputation</td></tr>
                <tr><td><strong>TPC-H SF100 (12× c5n.2xl)</strong></td><td><strong>42s</strong> (README benchmark)</td><td>237s</td><td>261s (Trino: 93s)</td></tr>
              </tbody>
            </table>
          </div>
        `
      },
      {
        heading: "2. Visual Anatomy: Stages, Tasks, Partitions & Network Boundaries",
        html: `
          <p>The single most important mental model in <code>datafusion-distributed</code> is distinguishing <strong>Stages</strong> (plan fragments separated by network hops), <strong>Tasks</strong> (machine instances executing a stage in parallel), and <strong>Partitions</strong> (in-process DataFusion streams/threads <em>inside</em> a single task):</p>
          <div class="viz-wrap">
            <div class="viz-cap"><span>Anatomy of a Distributed Plan</span><span>tasks = machines · partitions = streams per task</span></div>
            <svg class="viz-svg" viewBox="0 0 760 270" role="img" aria-label="Head Stage on Coordinator pulling from Stage 2 tasks pulling from Stage 1 tasks">
              <!-- Head Stage -->
              <rect x="200" y="10" width="360" height="62" class="box-ok" />
              <text x="216" y="32" font-size="12.5" font-weight="700">Head Stage (DistributedExec) · ALWAYS tasks = 1 (Coordinator)</text>
              <text x="216" y="51" class="mono-t">SortPreservingMergeExec ← NetworkCoalesceExec (4 parts)</text>

              <!-- Arrows Stage 2 -> Head -->
              <path d="M210 108 L310 72" class="ln-ok" />
              <path d="M550 108 L450 72" class="ln-ok" />
              <text x="336" y="96" class="sub" font-weight="700">Arrow Flight (Coalesce)</text>

              <!-- Stage 2 -->
              <rect x="30" y="108" width="320" height="58" class="box-core" />
              <text x="44" y="128" font-size="12" font-weight="700">Stage 2 · Task 0 (Worker A) · partitions=2</text>
              <text x="44" y="147" class="mono-t">Sort ← Agg(Final) ← NetworkShuffleExec</text>

              <rect x="410" y="108" width="320" height="58" class="box-core" />
              <text x="424" y="128" font-size="12" font-weight="700">Stage 2 · Task 1 (Worker B) · partitions=2</text>
              <text x="424" y="147" class="mono-t">Sort ← Agg(Final) ← NetworkShuffleExec</text>

              <!-- Cross Shuffle Arrows -->
              <path d="M180 202 L180 166" class="ln-dist" />
              <path d="M180 202 L560 166" class="ln-dist" />
              <path d="M560 202 L180 166" class="ln-dist" />
              <path d="M560 202 L560 166" class="ln-dist" />
              <text x="302" y="191" class="sub" font-weight="700">All-to-All Hash Shuffle (Flight)</text>

              <!-- Stage 1 -->
              <rect x="30" y="202" width="320" height="58" class="box-dist" />
              <text x="44" y="222" font-size="12" font-weight="700">Stage 1 · Task 0 (Worker A) · partitions=4</text>
              <text x="44" y="241" class="mono-t">Repartition(4) ← Agg(Partial) ← Leaf[t0]</text>

              <rect x="410" y="202" width="320" height="58" class="box-dist" />
              <text x="424" y="222" font-size="12" font-weight="700">Stage 1 · Task 1 (Worker B) · partitions=4</text>
              <text x="424" y="241" class="mono-t">Repartition(4) ← Agg(Partial) ← Leaf[t1]</text>
            </svg>
            <div style="font-family:var(--f-display);font-size:0.8rem;color:var(--ink-2);margin-top:0.5rem">
              Stage 1 (<code>tasks=2, partitions=4</code>) spans <strong>8 total parallel streams</strong> across 2 workers, each pre-specialized with its own file-group slice inside <code>DistributedLeafExec</code>.
            </div>
          </div>

          <div class="callout dist">
            <strong>Watch Out for Outdated Blog Terminology vs. Current <code>main</code> (v4.0.0 + pre-5.0 <code>db6a843</code>):</strong>
            <ul>
              <li><code>DistributedPhysicalOptimizerRule</code> → replaced by <strong><code>DistributedQueryPlanner</code></strong> (implements DataFusion's <code>QueryPlanner</code> trait so distribution runs strictly <em>after</em> all 21 physical optimizer rules, including post-optimization dynamic <code>FilterPushdown</code>!).</li>
              <li><code>PartitionIsolatorExec</code> → replaced by <strong><code>DistributedLeafExec</code></strong> + <strong><code>ChildrenIsolatorUnionExec</code></strong>.</li>
              <li><code>TaskEstimator</code> (removed in 3.0) → replaced by composable event handler chains: <strong><code>DesiredTaskCountHandler</code></strong>, <strong><code>ScaleUpLeafNodeHandler</code></strong>, and async per-task <strong><code>RouteTaskHandler</code></strong>.</li>
            </ul>
          </div>
        `
      }
    ],
    codeTour: [
      { path: "datafusion-distributed/README.md", why: "Core tenets, TPC-H / TPC-DS benchmarks vs Ballista/Spark/Trino." },
      { path: "datafusion-distributed/docs/source/learn/01-concepts.md", why: "Canonical definitions of Stage, Task, Partition, Worker, Leaf/Head, and public API entry points." },
      { path: "datafusion-distributed/src/stage.rs", why: "Stage::{Local, Remote}, LocalStage, RemoteStage, ExecutionTask, and DistributedTaskContext." },
      { path: "datafusion-distributed/src/distributed_planner/session_state_builder_ext.rs", why: "Exactly what with_distributed_planner() wires up (and what it disables!)." }
    ],
    pitfalls: [
      "<strong><code>with_distributed_planner()</code> ordering doc bug:</strong> In <code>session_state_builder_ext.rs</code>, <code>with_distributed_planner()</code> wraps <code>std::mem::take(self.query_planner())</code>. Despite its stale doc comment saying to call it <em>before</em> <code>with_query_planner()</code>, calling <code>with_query_planner()</code> afterwards actually <em>overwrites</em> the distributed planner!",
      "<strong>Zero-overhead fallback for tiny queries:</strong> If every stage resolves to 1 task (1→1), <code>prepare_network_boundaries</code> strips all boundaries and returns the original vanilla <code>ExecutionPlan</code> untouched — no gRPC hop at all!"
    ]
  },

  {
    id: "m8",
    num: "08",
    part: "dist",
    partLabel: "Part II · DataFusion Distributed",
    title: "How a Distributed Plan Is Built (DistributedQueryPlanner)",
    subtitle: "The valid-intermediate-plan invariant, join normalization guards, 3-phase boundary injection, fractional TaskCountAnnotation(f64), and Hare union apportionment.",
    estTime: "60 min",
    tags: ["DistributedQueryPlanner", "TaskCountAnnotation", "Hare Apportionment", "Join Normalization"],
    simulators: ["task-count-hare"],
    sections: [
      {
        heading: "1. The Golden Invariant & End-to-End Planner Pipeline",
        html: `
          <p><code>src/distributed_planner/AGENTS.md</code> enforces a clean separation of concerns: <strong><code>inject_network_boundaries.rs</code> MUST NEVER alter plan topology or swap operators</strong> — it strictly inserts network boundaries. Every preparatory rewrite running before it must leave a completely valid, executable single-node DataFusion physical plan (making each pass independently testable and allowing AQE to pause right before boundary injection!):</p>
          <div class="viz-wrap">
            <div class="viz-cap"><span>DistributedQueryPlanner::create_distributed_plan Pipeline</span><span>Every Prep Step Leaves a Valid Single-Node Plan</span></div>
            <div class="flow-pipe">
              <div class="flow-node">
                <span class="flow-kicker">Prep 1</span>
                <span class="flow-title">Normalize Joins</span>
                <span class="flow-desc">Build-emitting <code>CollectLeft</code> → <code>Partitioned</code></span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node">
                <span class="flow-kicker">Prep 2</span>
                <span class="flow-title">Root Coalesce</span>
                <span class="flow-desc">Ensure head has 1 output partition</span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-teal">
                <span class="flow-kicker">Prep 3</span>
                <span class="flow-title">Insert Broadcasts</span>
                <span class="flow-desc">Wrap broadcast-safe build sides in <code>BroadcastExec</code></span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-teal">
                <span class="flow-kicker">Prep 4</span>
                <span class="flow-title">Isolate Unions</span>
                <span class="flow-desc"><code>UnionExec</code> → <code>ChildrenIsolatorUnionExec</code></span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-quiz">
                <span class="flow-kicker">AQE Fork?</span>
                <span class="flow-title">Dynamic vs Static</span>
                <span class="flow-desc">If AQE: stop &amp; wrap! Else 3-phase <code>inject_network_boundaries</code></span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-dist">
                <span class="flow-kicker">Finalize</span>
                <span class="flow-title">Prepare &amp; Push</span>
                <span class="flow-desc">1→1 elision, producer heads, optional <code>PartialReduce</code>, fetch pushdown</span>
              </div>
            </div>
          </div>

          <h3>Why Join Normalization &amp; Broadcast Wrapping Have Strict Guards</h3>
          <div class="vs-grid">
            <div class="vs-panel bad">
              <h4>Why Build-Emitting <code>CollectLeft</code> Cannot Broadcast</h4>
              <p>In a <code>LEFT OUTER</code>, <code>FULL</code>, <code>LEFT SEMI</code>, or <code>LEFT ANTI</code> join, unmatched rows from the <strong>left (build) side</strong> must be emitted once. If you replicated the build table to 4 worker tasks, each task sees only ¼ of the probe rows and would emit <strong>duplicate false-unmatched left rows</strong>!</p>
              <p><strong>Fix (<code>normalize_collect_joins</code>):</strong> Rewrites it to <code>PartitionMode::Partitioned</code> with hash <code>RepartitionExec</code> on both sides (preserving exact <code>Arc::ptr_eq</code> of <code>DynamicFilterPhysicalExpr</code> via <code>join.builder()</code>!).</p>
              <p><strong>Two exclusions:</strong> (1) <code>null_aware</code> anti-joins need global NULL existence → forced to <code>Maximum(1)</code>; (2) joins where <em>both</em> sides have 1 partition are skipped so DataFusion's single-partition optimizations don't break.</p>
            </div>
            <div class="vs-panel ok">
              <h4>Broadcast-Safe Joins &amp; The <code>LIMIT</code> Guard</h4>
              <p>For <code>Inner</code>, <code>Right</code>, <code>RightSemi</code>, <code>RightAnti</code>, and <code>RightMark</code> joins, output rows are strictly driven by the probe side, so broadcasting the build table to every task is 100% exact!</p>
              <p><strong><code>insert_broadcast_execs</code></strong> wraps the build side in <code>CoalescePartitionsExec(BroadcastExec(input, 1))</code>.</p>
              <p><strong>Subtle Limit Guard:</strong> If the build side already has a fetch-bearing <code>CoalescePartitionsExec(fetch=K)</code>, it MUST stay <strong>below</strong> <code>BroadcastExec</code> — moving it above would turn a global <code>LIMIT K</code> into K rows <em>per task</em>!</p>
            </div>
          </div>
          <p class="callout"><strong>Custom Distributed Plan Fast-Path:</strong> If a user's own <code>PhysicalOptimizerRule</code> already inserted any <code>NetworkBoundary</code> (e.g., a custom 3-tier aggregation tree), <code>DistributedQueryPlanner</code> skips auto-distribution completely and only runs top-down leaf scale-up → <code>prepare_network_boundaries</code> → fetch pushdown.</p>
        `
      },
      {
        heading: "2. Three-Phase Boundary Injection & Fractional TaskCountAnnotation(f64)",
        html: `
          <p>In static mode, <code>inject_network_boundaries</code> stores per-node task hints in a raw-pointer-keyed map (<code>Arc::as_ptr</code>) using <code>TaskCountAnnotation</code>:</p>
          <ul>
            <li><strong><code>Desired(f64)</code></strong> — a soft <em>fractional</em> hint (materialized as <code>(d.ceil() as usize).max(1)</code>). Why <code>f64</code> instead of <code>usize</code>? Because <code>ChildrenIsolatorUnionExec</code> computes <strong><code>Desired(sum of children's as_f64())</code></strong>: four tiny tables each wanting <code>0.25</code> tasks sum cleanly to <code>1.0</code> task instead of ceiling individually to <code>4</code> workers!</li>
            <li><strong><code>Maximum(usize)</code></strong> — a hard cap/override variant. Know the exact <code>merge()</code> rules:
              <code>merge(Desired(a), Desired(b)) = Desired(max(a, b))</code> ·
              <code>merge(Desired(_), Maximum(b)) = Maximum(b)</code> ·
              <code>merge(Maximum(a), Maximum(b)) = Maximum(min(a, b))</code>.</li>
          </ul>

          <div class="step-grid">
            <div class="step-card">
              <div class="step-num dist">P1</div>
              <div class="step-body">
                <h4>Phase 1 · Bottom-Up Concurrent Sizing &amp; Boundary Delimitation</h4>
                <p>Recurses into children concurrently (<code>try_join_all</code>), queries async <code>DesiredTaskCountHandlers</code> (default file handler: <code>total_bytes / bytes_per_partition / target_partitions</code>), reconciles across nodes (Union sums <code>f64</code>; non-broadcastable joins force <code>Maximum(1)</code>; others fold via <code>merge()</code>), and clamps by <code>max_tasks()</code> (config or <code>worker_resolver.get_urls().len()</code>).</p>
                <div class="step-why"><strong>Boundary Triggers (injected ABOVE the node):</strong> Hash <code>RepartitionExec</code> → <code>NetworkShuffleExec</code> · <code>BroadcastExec</code> → <code>NetworkBroadcastExec</code> · child of <code>CoalescePartitionsExec</code>/<code>SPM</code> → <code>NetworkCoalesceExec</code> (forces <code>Maximum(1)</code> above).</div>
              </div>
            </div>
            <div class="step-card">
              <div class="step-num teal">P2</div>
              <div class="step-body">
                <h4>Phase 2 · Top-Down Propagation &amp; Leaf Specialization</h4>
                <p>Once a stage's final task count is fixed, walks top-down stopping at child <code>NetworkBoundary</code> nodes:</p>
                <p>• <strong>Leaves:</strong> runs <code>ScaleUpLeafNodeHandlers</code> (default slices file groups into <code>DistributedLeafExec</code> per-task variants).<br>
                • <strong><code>ChildrenIsolatorUnionExec</code>:</strong> splits the parent task budget across union branches via <strong>Hare largest-remainder apportionment</strong> (<code>split_children</code>).<br>
                • <strong><code>NetworkShuffleExec</code>:</strong> upgrades <code>Direct</code> → <code>TwoPhase</code> salted shuffle whenever <code>consumer_tasks * consumer_partitions &gt;= 128</code>.</p>
              </div>
            </div>
            <div class="step-card">
              <div class="step-num quiz">P3</div>
              <div class="step-body">
                <h4>Phase 3 · Boundary Sizing (<code>CardinalityBasedNetworkBoundaryBuilder</code>)</h4>
                <p>Estimates how much the producer stage shrank or expanded data using DataFusion's <code>ExecutionPlan::cardinality_effect()</code>: <code>LowerEqual</code> (Filter/Aggregate) divides by <code>cardinality_task_count_factor</code> (default <code>2.0</code>), <code>GreaterEqual</code> (Unnest/Join) multiplies by it, and annotates the newly created boundary with <code>Desired(sf * producer_tasks)</code> (or <code>Maximum(1)</code> for <code>NetworkCoalesceExec</code>).</p>
              </div>
            </div>
          </div>
        `
      },
      {
        heading: "3. Finalization: 1→1 Elision, PartialReduce & Fetch Pushdown",
        html: `
          <div class="grid-3">
            <div class="card">
              <h3>1. <code>prepare_network_boundaries</code></h3>
              <p>Walks bottom-up: strips any <code>1 → 1</code> boundary completely, stamps final producer heads (<code>nb.producer_head(consumer_tasks).insert(...)</code>), and assigns unique <code>(query_id, stage_id)</code>. If zero boundaries survive, returns the original vanilla single-node plan!</p>
            </div>
            <div class="card">
              <h3>2. <code>partial_reduce_below_network_shuffles</code></h3>
              <p>Gated by <code>distributed.partial_reduce</code> (default <code>false</code>): injects <code>AggregateMode::PartialReduce</code> below <code>NetworkShuffleExec</code> to shrink wire volume on heavy aggregations.</p>
            </div>
            <div class="card">
              <h3>3. <code>push_fetch_into_network_coalesce</code></h3>
              <p>Pushes <code>fetch</code> (or <code>GlobalLimitExec</code>'s <code>skip + fetch</code>) across <code>NetworkCoalesceExec</code> into the upstream stage (peeking through row-count-preserving <code>ProjectionExec</code> and calling <code>with_fetch</code> or adding <code>LocalLimitExec</code>) so workers stop streaming early!</p>
            </div>
          </div>
        `
      }
    ],
    codeTour: [
      { path: "datafusion-distributed/src/distributed_planner/AGENTS.md", why: "The two golden invariants governing preparatory passes vs. boundary injection." },
      { path: "datafusion-distributed/src/distributed_planner/distributed_query_planner.rs", why: "Full create_distributed_plan orchestration, custom-plan fast path, and AQE fork." },
      { path: "datafusion-distributed/src/distributed_planner/normalize_collect_joins.rs", why: "CollectLeft -> Partitioned rewrite, null-aware & 1-part guards, DynamicFilter Arc preservation." },
      { path: "datafusion-distributed/src/distributed_planner/inject_network_boundaries.rs", why: "TaskCountAnnotation(f64), 3-phase injection, and CardinalityBasedNetworkBoundaryBuilder." },
      { path: "datafusion-distributed/src/execution_plans/children_isolator_union.rs", why: "Hare largest-remainder split_children apportionment and EmptyExec task specialization." }
    ],
    pitfalls: [
      "<strong><code>transform_up_async</code> concurrency caveat:</strong> Sibling subtrees recurse concurrently via <code>try_join_all</code> without fan-out limit; returning <code>TreeNodeRecursion::Stop</code> does <em>not</em> cancel already-running sibling futures (their callbacks still run, though their rewrites are discarded).",
      "<strong>Fetch-bearing <code>CoalescePartitionsExec</code> on broadcast build side:</strong> Moving or stripping it above <code>BroadcastExec</code> silently changes <code>LIMIT K</code> from a global limit to a per-task limit of K rows.",
      "<strong>Null-aware anti-joins cannot be partitioned:</strong> Even <code>PartitionMode::Partitioned</code> produces wrong NULL semantics on distributed anti-joins; they must stay on a single task (<code>Maximum(1)</code>)."
    ]
  },

  {
    id: "m9",
    num: "09",
    part: "dist",
    partLabel: "Part II · DataFusion Distributed",
    title: "Distributed Execution Plans & Shuffle Mechanics",
    subtitle: "Direct vs. Two-Phase salted NetworkShuffleExec, cross-task StreamingMerge ordering, N→M NetworkCoalesceExec, BroadcastQueue replay, and DistributedLeafExec.",
    estTime: "55 min",
    tags: ["NetworkShuffleExec", "TwoPhase Salt", "NetworkCoalesceExec", "BroadcastExec", "Ordering"],
    simulators: ["shuffle-topology"],
    sections: [
      {
        heading: "1. NetworkShuffleExec: Direct vs. Two-Phase Salted Shuffle",
        html: `
          <p><code>NetworkShuffleExec</code> connects <code>N</code> producer tasks to <code>M</code> consumer tasks (each running <code>P</code> local partitions). At small cluster scales, every producer can hash directly into all <code>M × P</code> global consumer partitions. At large scales (e.g. <code>M=32, P=8 ⇒ 256</code> partitions per producer), slicing every 8,192-row batch into 256 tiny 32-row fragments destroys vectorized efficiency! That is why <code>NetworkShuffleExec</code> switches automatically at <code>M × P &gt;= 128</code>:</p>

          <div class="viz-wrap">
            <div class="viz-cap"><span>NetworkShuffleExec Modes</span><span>Direct (M×P &lt; 128) vs. Two-Phase Salted (M×P ≥ 128)</span></div>
            <svg class="viz-svg" viewBox="0 0 760 225" role="img" aria-label="Comparison of Direct shuffle versus Two-Phase salted shuffle">
              <!-- Left: Direct -->
              <rect x="8" y="8" width="356" height="209" class="box-core" />
              <text x="22" y="30" font-size="13" font-weight="700">ShuffleMode::Direct (M × P &lt; 128)</text>

              <rect x="24" y="46" width="324" height="44" class="box" />
              <text x="36" y="65" font-size="11.5" font-weight="700">Consumer Task t (P local partitions)</text>
              <text x="36" y="81" class="mono-t">Output: Hash(keys, P) — NO extra local re-hash</text>

              <path d="M186 126 L186 90" class="ln-core" />
              <text x="196" y="112" class="sub">1 Flight stream / producer: range [t*P .. (t+1)*P)</text>

              <rect x="24" y="126" width="324" height="48" class="box" />
              <text x="36" y="145" font-size="11.5" font-weight="700">Producer Head (each of N tasks)</text>
              <text x="36" y="162" class="mono-t">RepartitionExec: Hash([keys], M * P)</text>

              <text x="24" y="198" class="sub">Fast for small clusters; high fan-out (M*P) at large scale.</text>

              <!-- Right: Two-Phase -->
              <rect x="384" y="8" width="368" height="209" class="box-dist" />
              <text x="398" y="30" font-size="13" font-weight="700">ShuffleMode::TwoPhase (M × P ≥ 128)</text>

              <rect x="400" y="44" width="336" height="54" class="box" />
              <text x="412" y="61" font-size="11.5" font-weight="700">Consumer Task t: Local RepartitionExec(Hash(keys, P))</text>
              <text x="412" y="77" class="mono-t">← NetworkShuffleExec: UnknownPartitioning(N)</text>
              <text x="412" y="92" class="sub">Local partition p pulls ONLY from producer task p!</text>

              <path d="M568 130 L568 98" class="ln-dist" />
              <text x="578" y="118" class="sub">Range [t .. t+1) (only 1 partition / producer)</text>

              <rect x="400" y="130" width="336" height="48" class="box" />
              <text x="412" y="149" font-size="11.5" font-weight="700">Producer Head: Only M partitions (P× smaller!)</text>
              <text x="412" y="166" class="mono-t">Hash([keys..., lit(0x517cc1b727220a95)], M)</text>

              <text x="400" y="200" class="sub">SALT breaks hash(k)%M ↔ hash(k)%P correlation!</text>
            </svg>
          </div>

          <div class="callout bad">
            <strong>Why Must Two-Phase Append <code>PRODUCER_SALT_DEFAULT (0x517cc1b727220a95)</code>?</strong><br>
            Suppose <code>M = 16</code> consumer tasks and <code>P = 8</code> local partitions per worker. If Stage 1 and Stage 2 both hash <code>keys</code> with the exact same hash function, every row routed to Task <code>3</code> satisfies <code>hash(k) % 16 == 3</code> — which mathematically forces <code>hash(k) % 8 == 3</code>! That sends <strong>100% of a worker's data to Core 3</strong> while the other 7 cores sit completely idle! Appending a fixed <code>UInt64</code> salt decorrelates Stage 1 (task routing) from Stage 2 (local partition routing).
          </div>

          <p><strong>Preserving Output Ordering Across Tasks (PR #735):</strong> When <code>input_task_count &gt; 1</code> and <code>properties.output_ordering()</code> is non-empty, <code>futures::stream::select_all</code> would destroy sort order by interleaving worker batches arbitrarily. Instead, <code>NetworkShuffleExec::execute()</code> merges the sorted worker streams via DataFusion's <strong><code>StreamingMergeBuilder</code></strong> (with its own <code>MemoryReservation</code> and an isolated <code>BaselineMetrics</code> to prevent double-counting!) and clears per-partition constants in <code>compute_properties</code>.</p>
        `
      },
      {
        heading: "2. NetworkCoalesceExec (N→M), BroadcastExec & Leaf/Union Isolation",
        html: `
          <div class="grid-2">
            <div class="card">
              <h3><code>NetworkCoalesceExec</code> (Arbitrary <code>N → M</code>)</h3>
              <p>Not limited to <code>N → 1</code>! Partitions <code>N</code> producer tasks into <code>M</code> contiguous <code>TaskGroup</code>s (<code>base = N / M</code>, first <code>N % M</code> consumer tasks get <code>base + 1</code>). Because every task in a stage must advertise the same partition count, it scales output partitions by <code>max_group_size = ceil(N / M)</code>; tasks in smaller groups return <code>EmptyRecordBatchStream</code> for padding indices without opening network connections. Its <code>producer_head</code> is <code>ProducerHead::None</code>.</p>
            </div>
            <div class="card">
              <h3><code>BroadcastExec</code> + <code>NetworkBroadcastExec</code></h3>
              <p><code>BroadcastExec</code> exposes <code>N × M</code> virtual partitions (<code>real_p = p % N</code>) backed by <code>BroadcastQueue&lt;T&gt;</code> (<code>Arc&lt;Mutex&lt;Vec&lt;T&gt;&gt;&gt;</code> + <code>watch</code>) and one producer <code>SpawnedTask</code> per real partition reserving memory via <code>MemoryConsumer::clone_with_new_id()</code>. <strong>Late consumers replay from index 0</strong>, and dropping one consumer never aborts the producer while any sibling holds <code>Arc&lt;SpawnedTask&lt;()&gt;&gt;</code>.</p>
            </div>
            <div class="card">
              <h3><code>DistributedLeafExec</code></h3>
              <p>Returns <code>children() == vec![]</code> so DataFusion still sees a leaf, holding <code>original</code> (for expressions &amp; stats) + <code>variants: Vec&lt;Arc&lt;dyn ExecutionPlan&gt;&gt;</code> (one pre-specialized plan per task, all matching on schema and partition count). Swapped for <code>variants[task_i]</code> in <code>task_specialized_plan</code> before wire serialization.</p>
            </div>
            <div class="card">
              <h3><code>ChildrenIsolatorUnionExec</code> (<code>DistributedUnionExec</code>)</h3>
              <p>Replaces inactive union children on task <code>i</code> with <code>EmptyExec</code> (preserving schema &amp; partition count), returns <code>EmptyRecordBatchStream</code> for padding partitions across shorter tasks, and overrides <code>DistributedTaskContext</code> per active child.</p>
            </div>
          </div>
        `
      }
    ],
    codeTour: [
      { path: "datafusion-distributed/src/execution_plans/network_shuffle.rs", why: "Direct vs TwoPhase mode, StreamingMergeBuilder ordering preservation, and compute_properties." },
      { path: "datafusion-distributed/src/execution_plans/common.rs", why: "PRODUCER_SALT_DEFAULT (0x517cc1b727220a95) and scale_partitioning (note Range not_impl_err!)." },
      { path: "datafusion-distributed/src/execution_plans/broadcast.rs", why: "BroadcastQueue replay buffer, OnceLockResult, and shared Arc<SpawnedTask<()>> drop semantics." },
      { path: "datafusion-distributed/src/execution_plans/network_coalesce.rs", why: "N->M TaskGroup partitioning, padding EmptyRecordBatchStream, and with_fetch_on_input_stage." }
    ],
    pitfalls: [
      "<strong>Stale config doc mismatch:</strong> <code>src/distributed_ext.rs</code> doc comment says <code>two_step_shuffle_fanout_threshold</code> defaults to <code>50</code>, while the actual code default is <code>128</code> (and <code>broadcast_joins</code> defaults to <code>true</code> since 3.0 despite docs saying disabled)!",
      "<strong>In-process <code>RepartitionExec</code> panic across tasks:</strong> In <code>task_specialized_plan</code>, every <code>RepartitionExec</code> MUST be rebuilt via <code>replace_children</code> per task — sharing one <code>Arc&lt;RepartitionExec&gt;</code> across tasks in-process panics with <code>'partition not used yet'</code>!",
      "<strong>StreamingMerge metrics double-counting:</strong> <code>NetworkShuffleExec</code> deliberately gives <code>StreamingMergeBuilder</code> an isolated <code>BaselineMetrics</code> because <code>NetworkShuffleExec</code> already records output rows/time itself."
    ]
  },

  {
    id: "m10",
    num: "10",
    part: "dist",
    partLabel: "Part II · DataFusion Distributed",
    title: "Wire Protocol, gRPC/Flight Streaming, Backpressure & Fault Semantics",
    subtitle: "The dual control/data plane (CoordinatorChannel + ExecuteTask), garbage_collect_arrays before IPC, SingleWriteMultiRead, Moka TTL traps, and 64 MiB demux backpressure.",
    estTime: "55 min",
    tags: ["gRPC", "Arrow Flight", "Backpressure", "SingleWriteMultiRead", "Moka Cache"],
    sections: [
      {
        heading: "1. Control Plane vs. Data Plane (worker.proto)",
        html: `
          <p>All remote calls go through the <code>WorkerChannel</code> trait — implemented by <code>GrpcWorkerClient</code> (Tonic + Arrow Flight) and <code>InProcessWorkerClient</code> (zero-serde direct calls when <code>LocalWorkerContext::self_url == target_url</code>). Notice how control metadata and Arrow data travel on two completely separate RPC planes:</p>
          <div class="viz-wrap">
            <div class="viz-cap"><span>Dual-Plane Wire Architecture</span><span>Control Plane (Bidi Stream) vs. Data Plane (Arrow Flight)</span></div>
            <svg class="viz-svg" viewBox="0 0 760 220" role="img" aria-label="Control plane CoordinatorChannel and Data plane ExecuteTask Flight streaming">
              <rect x="16" y="20" width="170" height="175" class="box-ok" />
              <text x="34" y="46" font-size="13" font-weight="700">Coordinator</text>
              <text x="34" y="66" class="sub">QueryCoordinator</text>
              <text x="34" y="84" class="sub">NotifyGuard teardown</text>
              <text x="34" y="102" class="sub">DynamicFilterRegistry</text>
              <text x="34" y="120" class="sub">WorkUnitFeed stream</text>
              <text x="34" y="156" class="mono-t">1 bidi stream / task</text>

              <rect x="295" y="20" width="195" height="175" class="box-core" />
              <text x="311" y="46" font-size="13" font-weight="700">Producer Worker</text>
              <text x="311" y="66" class="mono-t">Moka task_data_entries</text>
              <text x="311" y="84" class="sub">(SingleWriteMultiRead)</text>
              <text x="311" y="102" class="sub">TTI = 10 min</text>
              <text x="311" y="124" class="mono-t">garbage_collect_arrays()</text>
              <text x="311" y="142" class="sub">FlightDataEncoder (LZ4)</text>
              <text x="311" y="160" class="sub">spawn_select_all (buf=2)</text>

              <rect x="575" y="20" width="170" height="175" class="box-dist" />
              <text x="590" y="46" font-size="13" font-weight="700">Consumer Task</text>
              <text x="590" y="66" class="sub">(Worker or Coord)</text>
              <text x="590" y="86" class="mono-t">WorkerConnectionPool</text>
              <text x="590" y="104" class="sub">Eager RPC in execute()</text>
              <text x="590" y="124" class="sub">Unbounded per-part ch</text>
              <text x="590" y="142" class="mono-t">64 MiB global budget</text>
              <text x="590" y="160" class="sub">Pre-poll cancel guard</text>

              <!-- Control plane arrows -->
              <path d="M186 72 L295 72" class="ln-ok" />
              <text x="193" y="54" class="mono-t">SetPlanRequest →</text>
              <text x="193" y="67" class="sub">WorkUnits / KickOff</text>
              <path d="M295 135 L186 135" class="ln-core" />
              <text x="193" y="127" class="mono-t">← LoadInfo / DynFilt</text>
              <text x="193" y="150" class="sub">EOS: Metrics + Cleanup</text>

              <!-- Data plane arrows -->
              <path d="M575 82 L490 82" class="ln-dist" />
              <text x="496" y="72" class="mono-t">← ExecuteTask</text>
              <text x="496" y="96" class="sub">[p_start..p_end)</text>
              <path d="M490 140 L575 140" class="ln-dist" />
              <text x="496" y="132" class="mono-t">FlightData →</text>
              <text x="496" y="155" class="sub">app_metadata: p</text>
            </svg>
          </div>
          <p><strong>Clean Teardown via <code>NotifyGuard</code>:</strong> The coordinator keeps each task's <code>CoordinatorChannel</code> open via <code>.chain(keep_stream_alive(end_stream_notifier))</code>. The instant <code>DistributedExec</code>'s output stream finishes or drops, <code>NotifyGuard</code> drops → closes <code>c2w</code> → worker sees EOS → cancels dynamic filter streams, sends final <code>TaskMetrics</code> &amp; <code>TaskCompletedDynamicFilters</code>, invalidates its Moka cache entry, and closes <code>w2c</code>.</p>
        `
      },
      {
        heading: "2. Out-of-Order Arrival, Moka TTL & Server-Side IPC Hygiene",
        html: `
          <div class="step-grid">
            <div class="step-card">
              <div class="step-num">01</div>
              <div class="step-body">
                <h4><code>SingleWriteMultiRead&lt;T&gt;</code>: Solving Out-of-Order Arrival + Idempotent Retries</h4>
                <p>Because stages launch concurrently, a consumer's <code>ExecuteTask</code> RPC can arrive at a producer worker <em>before</em> the coordinator's <code>SetPlanRequest</code>! Wrapping each cached task in <code>SingleWriteMultiRead&lt;ResultTaskData&gt;</code> solves two distributed race conditions at once: (1) early <code>ExecuteTask</code> readers block cleanly for up to <strong>10 seconds</strong> waiting for <code>SetPlanRequest</code>; (2) a same-URL <code>CoordinatorChannel</code> retry may overwrite a written-but-unconsumed entry, while writes are rejected once <code>read_started == true</code>.</p>
              </div>
            </div>
            <div class="step-card">
              <div class="step-num dist">02</div>
              <div class="step-body">
                <h4>Eager RPC Spawn in <code>WorkerConnectionPool</code> (Avoiding Moka's 10-Min TTI)</h4>
                <p><code>Worker::task_data_entries</code> is a Moka cache with <code>TASK_CACHE_TTI = 10 min</code>. If a slow downstream hash-join build side took &gt;10 minutes before polling the probe side, a lazily spawned <code>execute_task</code> RPC would arrive after Moka evicted <code>TaskData</code>! Therefore <code>WorkerConnectionPool</code> eagerly spawns the <code>execute_task</code> RPC inside <code>ExecutionPlan::execute()</code> (in a shared <code>SpawnedTask</code>), while HTTP/2 &amp; demux byte-budget backpressure prevent unbounded buffering.</p>
              </div>
            </div>
            <div class="step-card">
              <div class="step-num teal">03</div>
              <div class="step-body">
                <h4>Server-Side <code>garbage_collect_arrays</code> Before Arrow IPC Encoding</h4>
                <p>Remember <code>SpillManager::gc_view_arrays</code> from Module 4? The exact same Arrow trap hits network shuffles! Filtering 99.9% of rows from a <code>Utf8View</code> or <code>Dictionary</code> column leaves giant unreferenced backing buffers attached. Before feeding <code>FlightDataEncoderBuilder</code> (<code>DictionaryHandling::Resend</code>, <code>max_flight_data_size(usize::MAX)</code>, default LZ4 compression), the worker runs <strong><code>garbage_collect_arrays</code></strong> so only live bytes cross the wire!</p>
              </div>
            </div>
          </div>
        `
      },
      {
        heading: "3. Client-Side Demux Backpressure: 4 Anti-Hang Invariants",
        html: `
          <p>One <code>ExecuteTask</code> gRPC stream multiplexes <code>P</code> partitions for a consumer task. Every single one of these four invariants inside <code>src/protocol/grpc/worker_client.rs</code> prevents a real production deadlock, livelock, or worker hang:</p>
          <div class="grid-2">
            <div class="card">
              <h3>1. Unbounded Per-Partition Queues</h3>
              <p>Just like DataFusion's <code>RepartitionExec</code> (Module 3), bounding per-partition demux channels causes head-of-line blocking and cross-partition deadlocks across a shared HTTP/2 stream.</p>
            </div>
            <div class="card">
              <h3>2. Global 64 MiB Byte-Budget Pause</h3>
              <p>The demux loop pauses reading from gRPC whenever <code>memory_reservation.size() &gt;= worker_connection_buffer_budget_bytes</code> (64 MiB), waking via <code>mem_available_notify</code> as soon as <em>any</em> partition consumer pops a batch.</p>
            </div>
            <div class="card">
              <h3>3. Oversized-Batch Livelock Exemption</h3>
              <p>What if a single <code>RecordBatch</code> is 80 MiB (&gt; 64 MiB budget)? The demuxer explicitly admits a single batch exceeding the budget whenever <code>reservation == 0</code>, preventing permanent livelock!</p>
            </div>
            <div class="card">
              <h3>4. Partial Drop vs. Pre-Poll Full Cancel</h3>
              <p>Dropping <em>one</em> partition shrinks its reservation and <code>continue</code>s (sibling partitions finish normally). Dropping <em>all</em> partition streams — <strong>even before first poll</strong> — fires <code>CancellationToken</code> and drops <code>execute_task</code> so the remote worker never hangs!</p>
            </div>
          </div>
          <div class="callout">
            <strong>Error Fidelity &amp; <code>RuntimeEnv</code> Channel Caching:</strong> Errors cross gRPC via a full protobuf mirror <code>DataFusionErrorProto</code> inside <code>tonic::Status</code> details. Because DataFusion's <code>RuntimeEnv</code> (Module 1) has no arbitrary extension map, <code>DefaultChannelResolver</code> lives in a global Moka cache keyed by raw <code>Arc&lt;RuntimeEnv&gt;</code> pointer, caching <code>Shared&lt;BoxFuture&lt;BoxCloneSyncChannel&gt;&gt;</code> per worker URL (TTI 5 min) and invalidating on connect error.
          </div>
        `
      }
    ],
    codeTour: [
      { path: "datafusion-distributed/src/protocol/grpc/worker.proto", why: "Exact protobuf definitions of CoordinatorChannel, ExecuteTask, GetWorkerInfo, and FlightAppMetadata." },
      { path: "datafusion-distributed/src/worker/single_write_multi_read.rs", why: "How out-of-order ExecuteTask arrival and idempotent SetPlanRequest retries synchronize safely." },
      { path: "datafusion-distributed/src/protocol/grpc/worker_service.rs", why: "garbage_collect_arrays before IPC, FlightDataEncoderBuilder settings, and spawn_select_all." },
      { path: "datafusion-distributed/src/protocol/grpc/worker_client.rs", why: "Unbounded per-partition demux, 64 MiB global byte budget, livelock exemption, and pre-poll cancellation." },
      { path: "datafusion-distributed/src/worker/worker_connection_pool.rs", why: "Eager RPC spawn avoiding Moka 10-min TTI eviction and LocalWorkerContext in-process short-circuit." }
    ],
    pitfalls: [
      "<strong>Custom <code>ChannelResolver</code> double-registration requirement:</strong> Must be registered on <em>both</em> the coordinator and every worker (since workers dial upstream workers in multi-stage plans), and MUST cache clients rather than dialing per RPC!",
      "<strong>GitHub Issue #771 (Task Cache Resurrection):</strong> Be careful with late <code>ExecuteTask</code> requests arriving after a task cleans up at EOS — naive cache lookups can resurrect an empty entry and hang until the 10s timeout.",
      "<strong>Lossy error variants:</strong> <code>DataFusionErrorProto</code> preserves Arrow/Parquet/ObjectStore/SQL errors when features are enabled, but <code>Diagnostic</code> and <code>JoinError</code> are lossy across the wire."
    ]
  },

  {
    id: "m11",
    num: "11",
    part: "dist",
    partLabel: "Part II · DataFusion Distributed",
    title: "Adaptive Query Execution (AQE), Failover & Distributed Dynamic Filters",
    subtitle: "Progressive leaf-up stage sizing via SamplerExec & driver-path extrapolation, dial-time worker retry/failover, and cross-stage DynamicFilterPhysicalExpr propagation.",
    estTime: "60 min",
    tags: ["AQE", "SamplerExec", "Driver Path", "Worker Retry", "Dynamic Filtering"],
    simulators: ["aqe-sampler"],
    sections: [
      {
        heading: "1. Progressive AQE: Interleaving Planning, Sampling & Streaming Execution",
        html: `
          <p>Static planning guesses intermediate stage sizes via fixed heuristics (<code>÷2</code> or <code>×2</code>). Spark's AQE waits for each stage to materialize completely to disk before planning the next. How does <code>datafusion-distributed</code> do AQE <strong>without disk barriers</strong>? By interleaving progressive leaf-up planning with zero-discard in-memory sampling (<code>dynamic_task_count = true</code>):</p>

          <div class="viz-wrap">
            <div class="viz-cap"><span>Progressive AQE Execution Loop</span><span>Zero-Discard Sampling Without Disk Barriers</span></div>
            <div class="flow-pipe">
              <div class="flow-node c-core">
                <span class="flow-kicker">Step 1 · Leaf Stats</span>
                <span class="flow-title">Size Stage 1</span>
                <span class="flow-desc">Use <code>partition_statistics</code> + 3D <code>Cost { cpu, mem, net }</code></span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-teal">
                <span class="flow-kicker">Step 2 · Gate</span>
                <span class="flow-title">Inject SamplerExec</span>
                <span class="flow-desc">Below head <code>Repartition</code>; paused on <code>SamplerGate</code> while dialing</span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-dist">
                <span class="flow-kicker">Step 3 · KickOff</span>
                <span class="flow-title">Sample &amp; Buffer</span>
                <span class="flow-desc"><code>KickOffSampling</code> starts Stage 1; buffers batches (never discarded!)</span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-quiz">
                <span class="flow-kicker">Step 4 · 20% Stop</span>
                <span class="flow-title">Extrapolate Stats</span>
                <span class="flow-desc">Short-circuit at 20% partitions; divide by driver-path completion %</span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-ok">
                <span class="flow-kicker">Step 5 · Stage N+1</span>
                <span class="flow-title">Size &amp; Stream</span>
                <span class="flow-desc">Attach runtime <code>Statistics</code> + <code>Desired(0.0)</code>; launch Stage 2!</span>
              </div>
            </div>
          </div>

          <h3>Why the "Driver Path" Ignores Join Build Sides</h3>
          <p>Suppose Stage 1 contains a selective filter or join. You cannot compare <code>SamplerExec</code>'s output rows against the leaf's total input rows directly (a 1% filter outputs 1% of rows even at 100% completion!). Instead, AQE measures <em>input progress</em> along the <strong>driver path</strong> (<code>apply_driver_path</code>) and extrapolates:</p>
          <div class="viz-wrap">
            <div class="viz-cap"><span>Driver-Path Progress Measurement</span><span>Setup Work (Build Side) Excluded!</span></div>
            <div class="vs-grid" style="margin:0">
              <div class="vs-panel bad">
                <h4>❌ Build Side (Left Child of HashJoin / NLJ / Cross)</h4>
                <p>Must be 100% materialized <em>before</em> the join emits its very first output batch. Counting build-side rows as "progress" would make a 1%-complete probe look nearly finished and severely under-size Stage 2!</p>
              </div>
              <div class="vs-panel ok">
                <h4>✅ Driver Path (Right-Hand Probe Side)</h4>
                <p><code>consumed_driver_rows / estimated_leaf_rows</code> measures true output progress! (If all sampled partitions hit <code>reached_eos</code> → <code>1.0</code>; if leaf lacks row stats → <code>FALLBACK_PCT_COMPLETION = 0.2</code>). Then <code>est_output = normalized_sample / est_completion</code>.</p>
              </div>
            </div>
          </div>
          <div class="callout warn">
            <strong>AQE Caveats:</strong> (1) Unexecuted <code>EXPLAIN</code> shows only <code>DistributedExec</code> wrapping the pre-boundary plan (boundaries don't exist until runtime; <code>PlanReconstructor</code> rebuilds <code>plan_for_viz</code> for <code>EXPLAIN ANALYZE</code>); (2) <code>UNION</code> time-to-first-batch increases because upstream branches sample before downstream planning.
          </div>
        `
      },
      {
        heading: "2. Dial-Time Worker Routing & Failover (PR #723)",
        html: `
          <p>Because <code>SamplerGate</code> holds off execution until <code>KickOffSampling</code> and <code>SingleWriteMultiRead</code> allows overwriting unconsumed plans, dial-time failures can fail over cleanly with zero side effects. The default <code>RouteTaskHandler</code> chain runs in order:</p>
          <div class="flow-pipe" style="margin:0.8rem 0 1rem">
            <div class="flow-node c-ok">
              <span class="flow-kicker">1st Priority</span>
              <span class="flow-title">Co-locate on Coordinator</span>
              <span class="flow-desc"><code>SingleTaskCoordinatorRouteTaskHandler</code> (1-task stage + <code>LocalWorkerContext</code>)</span>
            </div>
            <div class="flow-arrow">→</div>
            <div class="flow-node c-core">
              <span class="flow-kicker">2nd Priority</span>
              <span class="flow-title">Co-locate on Child</span>
              <span class="flow-desc"><code>SingleTaskChildUrlRouteTaskHandler</code> (1-task stage on 1-worker child → skip network hop!)</span>
            </div>
            <div class="flow-arrow">→</div>
            <div class="flow-node c-dist">
              <span class="flow-kicker">3rd Priority</span>
              <span class="flow-title">Random + Failover</span>
              <span class="flow-desc"><code>RandomRouteTaskHandler</code> (deterministic per-(query, stage) offset + <code>dial_with_failover</code>)</span>
            </div>
          </div>
          <div class="tbl-wrap">
            <table>
              <thead><tr><th>gRPC Status on Dial</th><th><code>RetryOutcome</code></th><th>Action</th></tr></thead>
              <tbody>
                <tr><td><code>Unavailable</code>, <code>DeadlineExceeded</code>, <code>ResourceExhausted</code></td><td><code>OtherUrl</code></td><td>Fail over to shuffled unattempted worker URLs</td></tr>
                <tr><td><code>Aborted</code></td><td><code>SameUrl</code></td><td>Retry same worker with exponential backoff (100ms..1000ms, max 3 retries)</td></tr>
                <tr><td>Encoded <code>DataFusionError</code> / other codes</td><td>Non-retryable</td><td>Fail query immediately (deterministic error)</td></tr>
              </tbody>
            </table>
          </div>
        `
      },
      {
        heading: "3. Distributed Dynamic Filtering & the 3 In-Process Arc-Aliasing Bugs (PRs #634, #635)",
        html: `
          <p>In vanilla DataFusion (Module 5), a <code>HashJoinExec</code> or <code>SortExec</code> updates an in-memory <code>Arc&lt;DynamicFilterPhysicalExpr&gt;</code> shared with a leaf scan. Across machines, producer and consumer live in different stages!</p>
          <div class="step-grid">
            <div class="step-card">
              <div class="step-num">01</div>
              <div class="step-body">
                <h4>Cross-Stage Discovery &amp; Coordinator OR-Disjunction</h4>
                <p><code>discovery.rs</code> locates producer/consumer pairs; cross-stage consumers attach to <code>RemoteStage::dynamic_filter_anchors</code>. Producer workers stream <code>ProducedDynamicFilter</code> updates over <code>CoordinatorChannel</code> to <code>DynamicFilterRegistry</code> (keyed by <strong><code>TaskKey</code></strong>, not <code>stage_id</code>!), which merges bounds from sibling tasks via <strong>OR disjunction</strong> (a probe row matches if it matches Task 0's bounds <em>OR</em> Task 1's bounds!) and forwards updates to consumer stages.</p>
              </div>
            </div>
            <div class="step-card">
              <div class="step-num dist">02</div>
              <div class="step-body">
                <h4>The 3 In-Process Pointer-Aliasing Bugs (<code>src/dynamic_filtering/mod.rs</code>)</h4>
                <p>When multiple tasks execute <em>in-process</em> (tests or self-routed coordinator tasks), cloning a stage plan leaves every task sharing the <em>exact same</em> <code>Arc&lt;DynamicFilterPhysicalExpr&gt;</code> pointer, triggering three subtle races: (1) <em>Producer–Consumer premature completion</em>, (2) <em>Producer–Producer race</em> overwriting sibling bounds instead of OR-combining, and (3) <em>Local Producer–Consumer cross-task leak</em>.</p>
                <div class="step-why"><strong>Fix:</strong> <code>maybe_roundtrip_plan_to_sever_in_memory_dynamic_filter_relationships</code> round-trips the plan through protobuf to break aliased <code>Arc</code> pointers cleanly!</div>
              </div>
            </div>
          </div>
        `
      }
    ],
    codeTour: [
      { path: "datafusion-distributed/docs/source/learn/03-how-adaptive-query-execution-works.md", why: "Clear visual guide to progressive AQE, SamplerExec, driver path, and LoadInfo extrapolation." },
      { path: "datafusion-distributed/src/coordinator/prepare_dynamic_plan.rs", why: "3D Cost model, gather_runtime_statistics (20% threshold, FALLBACK_PCT_COMPLETION=0.2), PlanReconstructor." },
      { path: "datafusion-distributed/src/execution_plans/sampler.rs", why: "SamplerGate, ready_chunks(1_048_576), NDV_MAX_ROWS_SAMPLE=1000, LoadInfoDropHandler." },
      { path: "datafusion-distributed/src/events/defaults/routing.rs", why: "Co-location routing chain and dial_with_failover RetryOutcome logic." },
      { path: "datafusion-distributed/src/dynamic_filtering/mod.rs", why: "Cross-stage dynamic filter discovery, OR disjunction, and the 3 in-process Arc-aliasing bugs." }
    ],
    pitfalls: [
      "<strong>Driver-path leaf row approximation is skew-blind:</strong> <code>LoadInfoDropHandler</code> estimates per-partition leaf progress as <code>leaf.metrics().output_rows() / partition_count</code>; severe intra-task partition skew can distort completion estimates.",
      "<strong><code>SamplerExec</code> seeds downstream stage with <code>Desired(0.0)</code>:</strong> Why <code>0.0</code> instead of <code>1.0</code>? Because <code>0.0</code> is the neutral identity element for both <code>max()</code> merges and <code>ChildrenIsolatorUnionExec</code> fractional sums!",
      "<strong>Why <code>TaskKey</code> (not <code>stage_id</code>) keys <code>DynamicFilterRegistry</code>:</strong> Multiple tasks within the same stage each produce their own partial bounds; keying by <code>stage_id</code> would clobber sibling tasks instead of OR-combining them."
    ]
  },

  {
    id: "m12",
    num: "12",
    part: "dist",
    partLabel: "Part II · DataFusion Distributed",
    title: "Production Extensibility, Work Unit Feeds, Observability & Gotchas",
    subtitle: "Distributing custom ExecutionPlans, streaming WorkUnitFeed<P>, WorkerPlanRewriteHandler invariants, header vs config propagation, rolling upgrades, and DDSketch metrics.",
    estTime: "50 min",
    tags: ["Extensibility", "WorkUnitFeed", "Codecs", "Metrics", "Production Traps"],
    sections: [
      {
        heading: "1. The 3-Step Recipe for Custom Leaf Plans (+ DeduplicatingProtoConverter)",
        html: `
          <p>To distribute any custom leaf <code>ExecutionPlan</code> (metrics store, Iceberg index, or RPC table), wire three clean extension points:</p>
          <div class="step-grid">
            <div class="step-card">
              <div class="step-num">01</div>
              <div class="step-body">
                <h4>Wire Codec (<code>PhysicalExtensionCodec</code>)</h4>
                <p>Register via <code>with_distributed_user_codec</code> on <strong>both</strong> coordinator and workers (<code>ComposedPhysicalExtensionCodec</code> checks <code>DistributedCodec</code> first, then user codecs). <strong>DataFusion 55 rule:</strong> Always encode child expressions with the supplied <code>DeduplicatingProtoConverter</code> (<code>PhysicalProtoConverterExtension</code>) so shared <code>DynamicFilterPhysicalExpr</code> nodes keep their pointer-deduplication identity across deserialization!</p>
              </div>
            </div>
            <div class="step-card">
              <div class="step-num dist">02</div>
              <div class="step-body">
                <h4>Task Sizing (<code>DesiredTaskCountHandler</code>)</h4>
                <p>Return <code>Some(TaskCountAnnotation::Desired(f64))</code> or <code>Maximum(usize)</code>. User handlers in <code>EventHandlerChain</code> always run <em>before</em> built-in defaults; first <code>Some</code> wins.</p>
              </div>
            </div>
            <div class="step-card">
              <div class="step-num teal">03</div>
              <div class="step-body">
                <h4>Per-Task Work Partitioning (<code>ScaleUpLeafNodeHandler</code>)</h4>
                <p>Either return a <code>DistributedLeafExec</code> carrying pre-specialized per-task plan variants (preferred — zero runtime dispatch), OR inspect <code>DistributedTaskContext { task_index, task_count }</code> inside <code>execute()</code>.</p>
              </div>
            </div>
          </div>
          <p><strong>Custom Distributed Topologies:</strong> You can also inject <code>NetworkShuffleExec</code> / <code>NetworkCoalesceExec</code> directly inside your own <code>PhysicalOptimizerRule</code> (e.g. a 3-tier <code>Partial → NetworkCoalesce → PartialReduce → NetworkCoalesce → Final</code> tree) and <code>DistributedQueryPlanner</code> will respect it automatically.</p>
        `
      },
      {
        heading: "2. WorkUnitFeed<P>, Worker Hooks, Headers vs. Config Extensions & Rolling Upgrades",
        html: `
          <div class="viz-wrap">
            <div class="viz-cap"><span>WorkUnitFeed&lt;P&gt; Streaming Pipeline</span><span>Dynamic Runtime Work Discovery (UUID-Only Proto!)</span></div>
            <div class="flow-pipe">
              <div class="flow-node c-core">
                <span class="flow-kicker">T1 · created</span>
                <span class="flow-title">Local Feed Producer</span>
                <span class="flow-desc">Coordinator discovers feed via <code>WorkUnitFeedRegistry</code>; serializes <strong>only UUID</strong> in plan proto</span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-dist">
                <span class="flow-kicker">T2 · sent</span>
                <span class="flow-title">WorkUnitBatch (256)</span>
                <span class="flow-desc">Streams chunks via <code>ready_chunks(256)</code> over <code>CoordinatorChannel</code> + <code>WorkUnitEosOnDrop</code></span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-teal">
                <span class="flow-kicker">T3 · received</span>
                <span class="flow-title">RemoteFeedProvider</span>
                <span class="flow-desc">Worker plan receives remote feed handle after <code>roundtrip_pb</code></span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-ok">
                <span class="flow-kicker">T4 · processed</span>
                <span class="flow-title">4-Hop Latency Metrics</span>
                <span class="flow-desc">Exposes queueing, wire &amp; processing latency (still needs a <code>DesiredTaskCountHandler</code>!)</span>
              </div>
            </div>
          </div>

          <div class="vs-grid">
            <div class="vs-panel bad">
              <h4><code>with_distributed_passthrough_headers</code> (Single-Hop!)</h4>
              <p>Forwards raw HTTP/gRPC metadata (auth, trace IDs) only <strong>1 hop</strong> by default — in a 3-stage plan, Stage 2 workers must manually re-inject headers in <code>WorkerSessionBuilder</code> to reach Stage 1. Rejects the reserved prefix <code>x-datafusion-distributed-config-*</code>.</p>
            </div>
            <div class="vs-panel ok">
              <h4><code>with_distributed_option_extension_from_headers</code> (Multi-Hop!)</h4>
              <p>Propagates typed DataFusion <code>ConfigExtension</code> structs via gRPC metadata and <strong>automatically</strong> marks them for multi-hop forwarding across every downstream stage!</p>
            </div>
          </div>

          <div class="grid-2">
            <div class="card">
              <h3><code>WorkerPlanRewriteHandler</code> (Worker-Side Hooks)</h3>
              <p>Unlike other handlers (first <code>Some</code> wins), <strong>every</strong> registered rewrite handler runs sequentially on the worker before <code>execute()</code>. Strict invariants: must NEVER add/remove/reorder <code>NetworkBoundary</code> or <code>ChildrenIsolatorUnionExec</code>, and must preserve head schema, partitioning, ordering, boundedness, emission type, and row multiplicity.</p>
            </div>
            <div class="card">
              <h3>Rolling Upgrades (<code>Worker::with_version</code>)</h3>
              <p>Workers advertise a version string via <code>GetWorkerInfo</code> RPC; coordinators poll versions in the background and filter compatible workers inside <code>WorkerResolver</code> so codec/proto changes roll out safely without mid-query wire mismatches.</p>
            </div>
          </div>
        `
      },
      {
        heading: "3. Distributed Observability (DDSketch Metrics) & Real Codebase Traps",
        html: `
          <p><code>datafusion-distributed</code> collects per-task <code>MetricsSet</code>s on <code>CoordinatorChannel</code> teardown and merges custom metrics — including <strong>DDSketch-backed P50/P75/P95/P99 latency metrics</strong> (bincode-serialized sketches merged mathematically via <code>DDSketch::merge</code> — never invalid arithmetic averaging of percentiles!) plus stage timestamps (<code>plan_added_at</code>, <code>plan_executed_at</code>, <code>plan_finished_at</code>).</p>

          <div class="viz-wrap">
            <div class="viz-cap"><span>Strict Post-Execution Display Pipeline Order</span><span>docs/source/user-guide/05-metrics.md</span></div>
            <div class="flow-pipe">
              <div class="flow-node c-core">
                <span class="flow-kicker">1st · MUST BE FIRST</span>
                <span class="flow-title">Dynamic Filters</span>
                <span class="flow-desc"><code>rewrite_distributed_plan_with_dynamic_filters(plan)</code></span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-dist">
                <span class="flow-kicker">2nd · Wraps Nodes</span>
                <span class="flow-title">Attach Metrics</span>
                <span class="flow-desc"><code>rewrite_distributed_plan_with_metrics(plan, format)</code> (wraps in <code>MetricsWrapperExec</code>)</span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-ok">
                <span class="flow-kicker">3rd · Render</span>
                <span class="flow-title">ASCII Tree</span>
                <span class="flow-desc"><code>display_plan_ascii(plan, verbose)</code></span>
              </div>
            </div>
          </div>

          <div class="callout bad">
            <strong>Hall-of-Fame Real-World Compiler Trap (<code>src/coordinator/query_coordinator.rs</code>):</strong><br>
            Passing a closure <code>|b| b.with_label(...)</code> to <code>LatencyMetric::new</code> triggered a <strong><code>rustc &lt;= 1.96</code> LLVM miscompilation UAF</strong> under <code>--release</code> + <code>panic = "abort"</code>, aliasing the heap <code>Vec</code> buffers of <code>_avg</code> and <code>_max</code> label vectors! Worked around via a named function <code>fn with_task_id_label</code> and locked down by a 10,000-iteration regression test.
          </div>
        `
      }
    ],
    codeTour: [
      { path: "datafusion-distributed/docs/source/user-guide/04-distribute-custom-plan.md", why: "3-step custom leaf distribution guide and DistributedLeafExec vs DistributedTaskContext trade-offs." },
      { path: "datafusion-distributed/src/work_unit_feed/work_unit_feed.rs", why: "UUID-only protobuf wire representation, ready_chunks(256), and 4-timestamp latency instrumentation." },
      { path: "datafusion-distributed/src/metrics/task_metrics_rewriter.rs", why: "Pre-order node mapping via apply_with_dt_ctx, skipping inactive union branches, and MetricsWrapperExec." },
      { path: "datafusion-distributed/src/dynamic_filtering/display.rs", why: "SortExec EmptyExec-placeholder roundtrip trick for safe display serialization." },
      { path: "datafusion-distributed/src/coordinator/query_coordinator.rs", why: "RepartitionExec rebuild per task and the rustc <= 1.96 closure UAF workaround." }
    ],
    pitfalls: [
      "<strong>In-process <code>MetricsWrapperExec</code> double-counting:</strong> On in-process workers where coordinator &amp; worker share the exact same <code>MetricsSet</code>, <code>MetricsWrapperExec::metrics()</code> explicitly deduplicates identical <code>(value, partition)</code> pairs!",
      "<strong><code>SortExec</code> placeholder trick in display serialization:</strong> <code>sever_dynamic_filter_relationships_in_plan_for_display</code> temporarily swaps <code>SortExec</code>'s child with <code>EmptyExec</code> before <code>roundtrip_pb</code> so it doesn't try to serialize unserializable custom subtrees just to clone the dynamic filter.",
      "<strong><code>WorkUnitFeed</code> forgets <code>DesiredTaskCountHandler</code>:</strong> Streaming work units dynamically doesn't tell the planner how many tasks to allocate — without a <code>DesiredTaskCountHandler</code>, the leaf defaults to <code>Maximum(1)</code>!",
      "<strong>Active upstream issues to watch:</strong> Unpolled dropped partition streams retaining <code>RepartitionExec</code>/<code>BroadcastExec</code> buffers until stage end, #970 alignment copies in FlightData decoding, #973 reducing two-phase shuffle RPC fanout, and #978 sharing IPC encoding across multiplexed partitions."
    ]
  }
];
