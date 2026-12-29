/* Part I: Apache DataFusion Core (Modules 1–6) — Visual, Concept-First Senior Systems Curriculum */
window.MODULES_CORE = [
  {
    id: "m1",
    num: "01",
    part: "core",
    partLabel: "Part I · DataFusion Core",
    title: "Architecture, Query Lifecycle & Runtime Ownership",
    subtitle: "Why DataFusion is 'LLVM for Databases', how its 6-layer workspace enforces modularity, how a query transforms from SQL to lazy streams, and how SessionContext, SessionState, TaskContext, and RuntimeEnv divide responsibilities.",
    estTime: "50 min",
    tags: ["Architecture", "Query Lifecycle", "TaskContext", "RuntimeEnv", "DefaultPhysicalPlanner"],
    sections: [
      {
        heading: "1. The Core Thesis: Embeddable Library vs. Monolithic Engine",
        html: `
          <p>As articulated in the <strong>SIGMOD 2024 Industrial Track paper</strong> (<em>Apache Arrow DataFusion: A Fast, Embeddable, Modular Analytic Query Engine</em>), DataFusion is intentionally <strong>not</strong> a standalone database. Just as LLVM supplies reusable compiler IRs and optimization passes so language authors focus on differentiating semantics, DataFusion supplies the hardest 80% of an analytical engine — parsing, logical/physical optimization, Arrow-native vectorized execution, and spilling — with <strong>explicit Rust trait extension points at every boundary</strong>.</p>
          <div class="tbl-wrap">
            <table>
              <thead>
                <tr><th>Dimension</th><th>Apache DataFusion</th><th>DuckDB</th><th>Meta Velox</th></tr>
              </thead>
              <tbody>
                <tr><td><strong>Execution Model</strong></td><td>Pull-based async <code>Stream&lt;Result&lt;RecordBatch&gt;&gt;</code> on Tokio</td><td>Push-based morsel-driven parallelism</td><td>Push/pull hybrid C++ driver threads</td></tr>
                <tr><td><strong>Memory Format</strong></td><td>Apache Arrow zero-copy end-to-end</td><td>Custom DuckDB vectors (Arrow FFI at edges)</td><td>Arrow-compatible Velox vectors</td></tr>
                <tr><td><strong>Primary Delivery</strong></td><td>Embeddable Rust crates (forking discouraged)</td><td>Embeddable single-node SQL database</td><td>C++ execution library (no SQL parser/planner)</td></tr>
                <tr><td><strong>Optimizer Philosophy</strong></td><td>Extensible rule-based heuristics + statistics</td><td>Cost-based join ordering + hypergraph DP</td><td>Delegated to Presto / Spark / Gluten</td></tr>
              </tbody>
            </table>
          </div>
          <div class="callout">
            <strong>Why Forking Is Discouraged (<code>architecture.md</code>):</strong> DataFusion's internal APIs evolve rapidly across releases. Systems like InfluxDB 3.0, Apache Comet, GreptimeDB, Spice.ai, and <code>datafusion-distributed</code> all customize DataFusion purely through traits (<code>TableProvider</code>, <code>OptimizerRule</code>, <code>PhysicalOptimizerRule</code>, <code>ExecutionPlan</code>, <code>QueryPlanner</code>).
          </div>
        `
      },
      {
        heading: "2. The 6-Layer Crate Topology",
        html: `
          <p>DataFusion's workspace (<code>apache/datafusion</code> <code>Cargo.toml</code>, v53.1.0, Rust Edition 2024, MSRV 1.88, Arrow 58.3) is partitioned into strict acyclic layers. An embedder building a custom non-SQL engine can depend on expression and execution layers without pulling in <code>sqlparser</code> or Parquet:</p>
          <div class="viz-wrap">
            <div class="viz-cap"><span>Workspace Dependency Layers (Top depends downward only)</span><span>6 Acyclic Tiers</span></div>
            <div class="arch-stack">
              <div class="arch-row ok">
                <div class="arch-lbl">Layer 5 · Façade &amp; Wire<small>User entry points</small></div>
                <div class="arch-items">
                  <span class="arch-pill">datafusion (core)</span>
                  <span class="arch-pill">datafusion-proto</span>
                  <span class="arch-pill">datafusion-substrait</span>
                  <span class="arch-pill">datafusion-ffi</span>
                </div>
              </div>
              <div class="arch-row dist">
                <div class="arch-lbl">Layer 4 · Exec &amp; I/O<small>Operators, catalogs, scans</small></div>
                <div class="arch-items">
                  <span class="arch-pill">datafusion-physical-plan</span>
                  <span class="arch-pill">datafusion-physical-optimizer</span>
                  <span class="arch-pill">datafusion-datasource-*</span>
                  <span class="arch-pill">datafusion-pruning</span>
                  <span class="arch-pill">datafusion-catalog</span>
                  <span class="arch-pill">datafusion-session</span>
                </div>
              </div>
              <div class="arch-row quiz">
                <div class="arch-lbl">Layer 3 · SQL &amp; Rules<small>Expressions &amp; logical opt</small></div>
                <div class="arch-items">
                  <span class="arch-pill">datafusion-physical-expr</span>
                  <span class="arch-pill">datafusion-sql</span>
                  <span class="arch-pill">datafusion-optimizer</span>
                  <span class="arch-pill">datafusion-functions-*</span>
                  <span class="arch-pill">datafusion-physical-expr-adapter</span>
                </div>
              </div>
              <div class="arch-row teal">
                <div class="arch-lbl">Layer 2 · Logical &amp; Runtime<small>Plans &amp; resource pools</small></div>
                <div class="arch-items">
                  <span class="arch-pill">datafusion-expr (LogicalPlan, UDFs)</span>
                  <span class="arch-pill">datafusion-execution (TaskContext, RuntimeEnv, MemoryPool, DiskManager)</span>
                </div>
              </div>
              <div class="arch-row">
                <div class="arch-lbl">Layer 1 · Common Traits<small>Shared contracts</small></div>
                <div class="arch-items">
                  <span class="arch-pill">datafusion-expr-common (ColumnarValue, GroupsAccumulator)</span>
                  <span class="arch-pill">datafusion-physical-expr-common (PhysicalExpr, LexOrdering)</span>
                </div>
              </div>
              <div class="arch-row">
                <div class="arch-lbl">Layer 0 · Foundations<small>Zero internal deps</small></div>
                <div class="arch-items">
                  <span class="arch-pill">datafusion-common (DFSchema, ScalarValue, TreeNode)</span>
                  <span class="arch-pill">datafusion-common-runtime (SpawnedTask)</span>
                </div>
              </div>
            </div>
          </div>
          <p><strong>Why does <code>datafusion-session</code> exist on Layer 4?</strong> Both <code>datafusion-catalog</code> and <code>datafusion-datasource</code> need access to session configuration during <code>TableProvider::scan</code>, while <code>datafusion-core</code> (Layer 5) depends on catalog and datasource to construct <code>SessionState</code>. Extracting the <code>Session</code> trait into <code>datafusion-session</code> breaks that cyclic dependency cleanly.</p>
        `
      },
      {
        heading: "3. End-to-End Query Lifecycle & the Async/Sync Planning Boundary",
        html: `
          <p>Every SQL query travels through seven distinct stages — moving from SQL text, to an untyped AST, to a relationally typed <code>LogicalPlan</code>, to a hardware-aware <code>ExecutionPlan</code>, and finally to lazy Arrow <code>RecordBatch</code> streams. Notice how <strong>asynchronous I/O is isolated to specific stages</strong> while pure tree transformations remain synchronous:</p>
          <div class="viz-wrap">
            <div class="viz-cap"><span>End-to-End Query Transformation Pipeline</span><span>IR &amp; Sync/Async Boundaries</span></div>
            <div class="flow-pipe">
              <div class="flow-node">
                <span class="flow-kicker">1 · Sync</span>
                <span class="flow-title">SQL Parse</span>
                <span class="flow-desc"><code>DFParserBuilder</code> + <code>sqlparser</code> dialect</span>
                <span class="flow-ir">→ Statement AST</span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-teal">
                <span class="flow-kicker">2a · Async → 2b · Sync</span>
                <span class="flow-title">Resolve &amp; Bind</span>
                <span class="flow-desc">Fetch tables async, then bind with <code>SqlToRel</code></span>
                <span class="flow-ir">→ LogicalPlan</span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-quiz">
                <span class="flow-kicker">3 · Sync</span>
                <span class="flow-title">Analyzer</span>
                <span class="flow-desc">Function rewrites &amp; type coercion</span>
                <span class="flow-ir">→ Typed LogicalPlan</span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-core">
                <span class="flow-kicker">4 · Sync (Fixed-Point)</span>
                <span class="flow-title">Logical Optimizer</span>
                <span class="flow-desc">Pushdowns, decorrelation, pruning</span>
                <span class="flow-ir">→ Opt. LogicalPlan</span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-teal">
                <span class="flow-kicker">5 · Async (Parallel)</span>
                <span class="flow-title">Physical Planner</span>
                <span class="flow-desc">DFS leaf-up <code>TableProvider::scan</code></span>
                <span class="flow-ir">→ ExecutionPlan</span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-dist">
                <span class="flow-kicker">6 · Sync (21 Rules)</span>
                <span class="flow-title">Physical Optimizer</span>
                <span class="flow-desc"><code>JoinSelection</code>, <code>EnsureRequirements</code></span>
                <span class="flow-ir">→ Ready ExecutionPlan</span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-ok">
                <span class="flow-kicker">7 · Sync → Async Poll</span>
                <span class="flow-title">Execute</span>
                <span class="flow-desc"><code>execute(p, TaskContext)</code> returns lazy stream</span>
                <span class="flow-ir">→ RecordBatches</span>
              </div>
            </div>
          </div>

          <div class="step-grid">
            <div class="step-card">
              <div class="step-num">01</div>
              <div class="step-body">
                <h4>SQL Parsing <span class="badge">Sync</span></h4>
                <p><code>SessionState::create_logical_plan(sql)</code> parses SQL text via <code>DFParserBuilder</code> (wrapping <code>sqlparser-rs</code> with your chosen dialect: Generic, PostgreSQL, Snowflake, MySQL, etc.) into a pure syntax <code>Statement</code> AST. The DataFrame API skips steps 1–2 and builds a <code>LogicalPlan</code> directly with <code>LogicalPlanBuilder</code>.</p>
              </div>
            </div>

            <div class="step-card">
              <div class="step-num teal">02</div>
              <div class="step-body">
                <h4>The Async/Sync Catalog Boundary <span class="badge">Async Snapshot → Sync Bind</span></h4>
                <p>Real catalogs (Iceberg REST, AWS Glue, Hive Metastore) require network calls to fetch table metadata, so <code>SchemaProvider::table(name)</code> is <strong>async</strong> — in fact, it is the <em>only</em> async method in the entire catalog trait hierarchy. Rather than making the entire 5,000-line SQL-to-relational binder async, <code>SessionState::statement_to_plan</code> splits binding into two clean phases:</p>
                <p><strong>(a) Async pre-resolution:</strong> <code>resolve_table_references</code> walks the AST to collect every referenced table name (excluding CTEs), awaits <code>SchemaProvider::table().await</code> for each, wraps every <code>TableProvider</code> in <code>DefaultTableSource</code>, and stores them in a local snapshot (<code>SessionContextProvider</code>).<br>
                <strong>(b) Synchronous binding:</strong> <code>SqlToRel::statement_to_plan(&amp;provider)</code> resolves columns, aliases, subqueries, and function signatures synchronously against that snapshot to emit a <code>LogicalPlan</code>.</p>
                <div class="step-why"><strong>Why this design wins:</strong> Keeps <code>datafusion-sql</code> completely runtime-agnostic (zero Tokio dependency, usable in WASM) while still supporting remote async metastores!</div>
              </div>
            </div>

            <div class="step-card">
              <div class="step-num quiz">03</div>
              <div class="step-body">
                <h4>Analysis (<code>Analyzer</code>) vs. Logical Optimization (<code>Optimizer</code>) <span class="badge">Sync</span></h4>
                <p><strong>Why are there two separate logical pass managers?</strong> Because they obey different contracts:</p>
                <p>• <strong><code>Analyzer</code></strong> is allowed to <em>change types and rewrite syntax</em> to make a plan executable. It runs <code>ApplyFunctionRewrites</code> <em>first</em> (so rewrites inspect original scalar/list types before casts alter them), then <code>ResolveGroupingFunction</code> and <code>TypeCoercion</code>, verifying <code>InvariantLevel::Executable</code>.<br>
                • <strong><code>Optimizer</code></strong> runs strictly <em>semantics- and schema-preserving</em> rules (<code>SimplifyExpressions</code>, <code>DecorrelatePredicateSubquery</code>, <code>PushDownFilter</code>, <code>OptimizeProjections</code>) in a <strong>fixed-point loop</strong> up to <code>max_passes</code>, stopping early as soon as a pass returns <code>Transformed::no</code> or a repeated <code>LogicalPlanSignature</code>.</p>
              </div>
            </div>

            <div class="step-card">
              <div class="step-num teal">04</div>
              <div class="step-body">
                <h4>DFS-Flattened Parallel Physical Planning (<code>DefaultPhysicalPlanner</code>) <span class="badge">Async · Leaf-Up</span></h4>
                <p>Translating a <code>LogicalPlan</code> to an <code>ExecutionPlan</code> is <strong>async</strong> because <code>TableProvider::scan()</code> often lists S3 prefixes or fetches Parquet metadata. A naive recursive <code>async fn plan(node)</code> suffers from two severe problems in Rust: (1) deeply nested queries create giant async future state machines (blowing stacks — DataFusion enables <code>large_futures = "warn"</code>), and (2) multi-table joins serialize their S3 listing latency.</p>
                <p><code>create_initial_plan_inner</code> solves both by <strong>DFS-flattening</strong> the entire <code>LogicalPlan</code> into a flat <code>Vec&lt;LogicalNode&gt;</code>, spawning independent leaf tasks concurrently (bounded by <code>planning_concurrency</code>), and synchronizing multi-child parents via <code>NodeState::TwoOrMoreChildren(Mutex&lt;Vec&lt;ExecutionPlanChild&gt;&gt;)</code>. It also pre-plans uncorrelated scalar subqueries into <code>ScalarSubqueryExec</code> (storing results in <code>ExecutionProps</code>) and invokes registered <code>ExtensionPlanner</code>s.</p>
              </div>
            </div>

            <div class="step-card">
              <div class="step-num dist">05</div>
              <div class="step-body">
                <h4>Physical Optimization (<code>PhysicalOptimizer</code>) <span class="badge">Sync · 21 Ordered Rules</span></h4>
                <p>Unlike the logical optimizer's fixed-point loop, physical optimization is an <strong>explicitly ordered single pass</strong> where rule ordering matters deeply: <code>OutputRequirements</code> → <code>AggregateStatistics</code> → <code>JoinSelection</code> → early static <code>FilterPushdown</code> → unified <strong><code>EnsureRequirements</code></strong> (distribution + sorting) → projections/limits/TopK/<code>PushdownSort</code> → <code>EnsureCooperative</code> → <strong>post-optimization dynamic <code>FilterPushdown</code></strong> → <code>SanityCheckPlan</code> (final safety gatekeeper).</p>
              </div>
            </div>

            <div class="step-card">
              <div class="step-num">06</div>
              <div class="step-body">
                <h4>Synchronous <code>execute()</code> → Lazy Pull Execution <span class="badge">Sync Setup → Async Stream</span></h4>
                <p><code>SessionState::task_ctx()</code> builds a lightweight <code>TaskContext</code>. Calling <code>plan.execute(partition, task_ctx)</code> is <strong>synchronous</strong> and must never block: it merely constructs and returns a lazy <code>SendableRecordBatchStream</code>. Actual file reads, hashing, and sorting only begin when the caller polls <code>stream.next().await</code> (via <code>execute_stream</code> / <code>collect</code>).</p>
              </div>
            </div>
          </div>
        `
      },
      {
        heading: "4. Runtime Ownership Model: SessionContext, SessionState, TaskContext & RuntimeEnv",
        html: `
          <p>A common point of confusion when embedding DataFusion in a multi-tenant server is knowing <strong>which struct is shared across the whole process, which lives per user session, and which lives per query execution</strong>. DataFusion separates them into four cleanly scoped layers (plus planner-only <code>ExecutionProps</code>):</p>

          <div class="viz-wrap">
            <div class="viz-cap"><span>Object Lifetime &amp; Ownership Hierarchy</span><span>Process vs. Session vs. Query Execution</span></div>
            <div class="nest-box core">
              <div class="nest-head">
                <strong><code>SessionContext</code></strong>
                <span class="nest-scope">User-facing handle · wraps <code>Arc&lt;RwLock&lt;SessionState&gt;&gt;</code> · cheaply cloneable</span>
              </div>
              <div class="nest-box">
                <div class="nest-head">
                  <strong><code>SessionState</code></strong>
                  <span class="nest-scope">Per-Session Planning &amp; Catalog State · built via <code>SessionStateBuilder</code> (no <code>new()</code> / <code>Default</code>)</span>
                </div>
                <div class="nest-grid">
                  <div class="nest-leaf">
                    <b>Catalogs &amp; Tables</b>
                    <span><code>CatalogProviderList</code> (catalogs → schemas → tables), <code>TableProviderFactory</code>, <code>FileFormatFactory</code></span>
                  </div>
                  <div class="nest-leaf">
                    <b>Planners &amp; Rules</b>
                    <span><code>Analyzer</code>, <code>Optimizer</code>, <code>PhysicalOptimizer</code>, <code>QueryPlanner</code>, <code>ExprPlanner</code></span>
                  </div>
                  <div class="nest-leaf">
                    <b>Session Config &amp; UDFs</b>
                    <span><code>SessionConfig</code> (<code>target_partitions</code>, <code>batch_size</code>, custom extensions) + Scalar/Agg/Window UDF maps</span>
                  </div>
                  <div class="nest-leaf">
                    <b><code>ExecutionProps</code> (Planner-Only!)</b>
                    <span>Scratch state used <em>only</em> during planning (query start timestamp, <code>ScalarSubqueryResults</code>). Deliberately kept out of <code>TaskContext</code>!</span>
                  </div>
                </div>

                <div class="nest-box teal">
                  <div class="nest-head">
                    <strong><code>TaskContext</code></strong>
                    <span class="nest-scope">Per-Query Execution Handle · passed to <code>ExecutionPlan::execute(partition, Arc&lt;TaskContext&gt;)</code></span>
                  </div>
                  <p style="margin:0;font-size:0.84rem;color:var(--ink-2)">Created via <code>SessionState::task_ctx()</code>. Carries only what physical operators need at runtime: <code>session_id</code>, optional <code>task_id</code>, <code>SessionConfig</code>, function registries (for dynamic lookup), and <code>Arc&lt;RuntimeEnv&gt;</code>. <strong>No catalogs, no optimizer rules, no planner scratch state.</strong></p>

                  <div class="nest-box dist">
                    <div class="nest-head">
                      <strong><code>RuntimeEnv</code> (<code>Arc&lt;RuntimeEnv&gt;</code>)</strong>
                      <span class="nest-scope">Process-Wide / Tenant-Wide Shared System Resources · built via <code>RuntimeEnvBuilder</code></span>
                    </div>
                    <div class="nest-grid">
                      <div class="nest-leaf">
                        <b><code>MemoryPool</code></b>
                        <span>Enforces hard RAM budgets across concurrent queries &amp; spilling operators (<code>Unbounded</code>, <code>Greedy</code>, <code>FairSpill</code>, <code>TrackConsumersPool</code>). Deep dive in <strong>Module 4</strong>.</span>
                      </div>
                      <div class="nest-leaf">
                        <b><code>DiskManager</code></b>
                        <span>Manages local temp spill directories (<code>OsTmpDirectory</code>, <code>Directories</code>, <code>Disabled</code>) and enforces <code>max_temp_directory_size</code> (default 100 GiB) via RAII <code>RefCountedTempFile</code>s. Deep dive in <strong>Module 4</strong>.</span>
                      </div>
                      <div class="nest-leaf">
                        <b><code>CacheManager</code></b>
                        <span>Shared in-memory caches across queries: Parquet footer/metadata cache, <code>list_files</code> cache (with TTL), and file statistics cache.</span>
                      </div>
                      <div class="nest-leaf">
                        <b><code>ObjectStoreRegistry</code></b>
                        <span>Maps URL schemes + buckets (<code>s3://bucket/</code>, <code>gs://</code>, <code>file://</code>) via a <code>DashMap</code> to <code>Arc&lt;dyn ObjectStore&gt;</code> clients.</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="callout ok">
            <strong>Production Pattern:</strong> In a multi-tenant query server (and on every <code>datafusion-distributed</code> worker), construct <strong>ONE</strong> shared <code>Arc&lt;RuntimeEnv&gt;</code> per process (holding one shared <code>MemoryPool</code>, <code>DiskManager</code>, <code>CacheManager</code>, and S3 <code>ObjectStoreRegistry</code>), and pass it into every per-request <code>SessionStateBuilder::new().with_runtime_env(runtime.clone())</code>. That way 50 concurrent queries share a single global RAM cap, reuse cached Parquet footers, and reuse HTTP connection pools!
          </div>
        `
      }
    ],
    codeTour: [
      { path: "datafusion/core/src/lib.rs", why: "Official in-code architecture overview, crate map, and Tokio runtime guidance." },
      { path: "datafusion/core/src/execution/session_state.rs", why: "SessionStateBuilder, async table resolution -> sync SqlToRel boundary, and full query lifecycle." },
      { path: "datafusion/execution/src/runtime_env.rs", why: "RuntimeEnv & RuntimeEnvBuilder wiring MemoryPool, DiskManager, CacheManager, and ObjectStoreRegistry." },
      { path: "datafusion/execution/src/task.rs", why: "TaskContext struct and its documented design split from planner-only ExecutionProps." },
      { path: "datafusion/core/src/physical_planner.rs", why: "DefaultPhysicalPlanner::create_initial_plan_inner DFS-flattened parallel async planner & ExtensionPlanner hooks." }
    ],
    pitfalls: [
      "<strong>Recursive async planning trap:</strong> Naive recursive <code>async fn</code> planning causes huge future state-machine sizes (DataFusion enables <code>large_futures = 'warn'</code>) and serializes remote metadata I/O in <code>TableProvider::scan</code>; hence DFS flattening.",
      "<strong>Uncorrelated scalar subquery side-channel:</strong> <code>DefaultPhysicalPlanner</code> caches <code>ScalarSubqueryResults</code> in a cloned <code>ExecutionProps</code> inside <code>ScalarSubqueryExec</code>. Notice in Module 7 that <code>datafusion-distributed</code> explicitly <em>disables</em> <code>enable_physical_uncorrelated_scalar_subquery</code> because in-memory subquery result sharing does not cross network boundaries!",
      "<strong><code>execute()</code> is synchronous, not async:</strong> Never call <code>Handle::current().block_on(...)</code> inside <code>ExecutionPlan::execute()</code>; return a stream whose <code>poll_next</code> drives async I/O or spawns a <code>SpawnedTask</code>.",
      "<strong>Accidental per-query <code>RuntimeEnv</code>:</strong> Calling <code>SessionContext::new()</code> per HTTP request creates an isolated <code>RuntimeEnv</code> every time — throwing away Parquet metadata caches and letting concurrent queries bypass your global <code>MemoryPool</code> limit!"
    ]
  },

  {
    id: "m2",
    num: "02",
    part: "core",
    partLabel: "Part I · DataFusion Core",
    title: "ExecutionPlan, PlanProperties & EquivalenceProperties",
    subtitle: "How physical operators declare ordering, distribution, boundedness, and emission contracts — and why EnsureRequirements unified EnforceDistribution + EnforceSorting.",
    estTime: "50 min",
    tags: ["ExecutionPlan", "PlanProperties", "EquivalenceProperties", "EnsureRequirements"],
    sections: [
      {
        heading: "1. The PlanProperties Contract",
        html: `
          <p>Every <code>ExecutionPlan</code> caches a <code>&amp;PlanProperties</code> struct computed once at construction (and recomputed in <code>with_new_children</code>). Think of <code>PlanProperties</code> as a <strong>trust-based contract between operators and the physical optimizer</strong>: rules like <code>EnsureRequirements</code> and <code>SanityCheckPlan</code> never inspect your stream implementation — they make planning decisions solely from these declarations. <strong>Lying in <code>PlanProperties</code> causes silent wrong results or deadlocks, not compile errors.</strong></p>
          <div class="tbl-wrap">
            <table>
              <thead>
                <tr><th>Property</th><th>Values / Types</th><th>What the Optimizer Uses It For</th></tr>
              </thead>
              <tbody>
                <tr><td><code>eq_properties</code></td><td><code>EquivalenceProperties</code></td><td>Eliminating redundant <code>SortExec</code>, switching to <code>PartialSortExec</code>, normalizing hash keys across equijoins.</td></tr>
                <tr><td><code>partitioning</code></td><td><code>RoundRobinBatch(n)</code>, <code>Hash(exprs, n)</code>, <code>Range(RangePartitioning)</code>, <code>UnknownPartitioning(n)</code></td><td>Satisfying <code>Distribution::HashPartitioned</code> / <code>SinglePartition</code> without inserting <code>RepartitionExec</code>.</td></tr>
                <tr><td><code>emission_type</code></td><td><code>Incremental</code>, <code>Final</code>, <code>Both</code></td><td>Pipeline-breaker detection; <code>SanityCheckPlan</code> rejects <code>Final</code> operators over <code>Unbounded</code> streams.</td></tr>
                <tr><td><code>boundedness</code></td><td><code>Bounded</code>, <code>Unbounded { requires_infinite_memory }</code></td><td>Streaming safety checks (e.g. <code>Limit</code> turns <code>Unbounded</code> into <code>Bounded</code>).</td></tr>
                <tr><td><code>evaluation_type</code></td><td><code>Lazy</code> vs <code>Eager</code></td><td><code>need_data_exchange(plan)</code> detects exchange nodes (<code>RepartitionExec</code>, <code>CoalescePartitionsExec</code>, <code>SortPreservingMergeExec</code>) that eagerly spawn Tokio tasks.</td></tr>
                <tr><td><code>scheduling_type</code></td><td><code>NonCooperative</code> vs <code>Cooperative</code></td><td><code>EnsureCooperative</code> wraps non-cooperative leaves/exchanges in <code>CooperativeExec</code> for cancellation responsiveness.</td></tr>
              </tbody>
            </table>
          </div>
          <p class="callout"><strong>Reading Tip:</strong> Inspect every <code>ExecutionPlan</code> declaration method alongside <code>EXPLAIN VERBOSE</code> output on a real query in <code>datafusion-cli</code> to watch each physical optimizer rule transform <code>PlanProperties</code> step by step.</p>
        `
      },
      {
        heading: "2. EquivalenceProperties: Algebraic Reasoning Over Order & Constants",
        html: `
          <p>Traditional planners track a single <code>Option&lt;Vec&lt;SortExpr&gt;&gt;</code>. That misses huge optimization opportunities — e.g. after <code>SELECT * FROM t1 JOIN t2 ON t1.a = t2.b</code> where <code>t1</code> is sorted by <code>t1.a</code>, the output is <em>simultaneously</em> sorted by <code>t2.b</code>! DataFusion's <code>EquivalenceProperties</code> models three interacting algebraic structures:</p>

          <div class="viz-wrap">
            <div class="viz-cap"><span>Inside EquivalenceProperties</span><span>Three Coupled Invariants</span></div>
            <div class="grid-3" style="margin:0">
              <div class="nest-leaf">
                <b>1. <code>EquivalenceGroup</code></b>
                <span>Disjoint equality sets (e.g. <code>{t1.a, t2.b}</code> from equijoins or <code>WHERE a = b</code>) plus constant expressions. Normalizes any column to its canonical class representative.</span>
              </div>
              <div class="nest-leaf">
                <b>2. <code>OrderingEquivalenceClass</code></b>
                <span>Tracks <em>all</em> simultaneously valid <code>LexOrdering</code>s — including monotonic UDFs (<code>output_ordering</code>) and widening casts (<code>check_bigger_cast</code>; narrowing casts are rejected because collapsing values breaks sort order!).</span>
              </div>
              <div class="nest-leaf">
                <b>3. <code>OrderingEquivalenceCache</code></b>
                <span>Pre-strips constants and substitutes canonical representatives, indexing by leading expression (<code>leading_map</code>) so satisfaction checks stay O(1) during planning.</span>
              </div>
            </div>
          </div>

          <h3>Crucial Concept: <code>AcrossPartitions::Uniform</code> vs. <code>Heterogeneous</code> Constants</h3>
          <p>Why does a constant column matter for sorting? Because a constant column is trivially sorted in <em>any</em> direction (<code>ASC</code> or <code>DESC</code>)! If a stream has constant <code>day</code> and is sorted by <code>ts ASC</code>, it automatically satisfies <code>ORDER BY day ASC, ts ASC</code>. <strong>But there are two kinds of constants across partitions:</strong></p>

          <div class="vs-grid">
            <div class="vs-panel ok">
              <h4><code>AcrossPartitions::Uniform</code> (Global Constant)</h4>
              <p><strong>Example:</strong> <code>WHERE region = 'eu'</code> or literal <code>'eu' AS region</code>.</p>
              <p>Partition 0 has <code>region = 'eu'</code>; Partition 1 also has <code>region = 'eu'</code>. Even if you merge Partition 0 and Partition 1 together, <code>region</code> is <strong>still</strong> constant everywhere.</p>
              <p><strong>Survives merging partitions?</strong> ✅ YES.</p>
            </div>
            <div class="vs-panel bad">
              <h4><code>AcrossPartitions::Heterogeneous</code> (Per-Partition Constant)</h4>
              <p><strong>Example:</strong> Hive-partitioned Parquet files where Partition 0 reads <code>day=2026-01-01/</code> and Partition 1 reads <code>day=2026-01-02/</code>.</p>
              <p><code>day</code> is constant <em>within</em> each partition, but differs <em>across</em> partitions! Merging them interleaves both days, destroying constancy.</p>
              <p><strong>Survives merging partitions?</strong> ❌ NO — merging operators (<code>SortPreservingMergeExec</code>, <code>NetworkShuffleExec</code>) MUST call <code>eq.clear_per_partition_constants()</code>!</p>
            </div>
          </div>
        `
      },
      {
        heading: "3. Distribution Satisfaction & Why EnsureRequirements Unified Two Rules",
        html: `
          <p>Before inserting a shuffle (<code>RepartitionExec</code>), the optimizer checks <code>Partitioning::satisfaction(required, eq_properties, allow_subset)</code>, which returns <code>NotSatisfied</code>, <code>Exact</code>, or <code>Subset</code>:</p>
          <ul>
            <li><strong>Single partition shortcut:</strong> <code>partition_count == 1</code> <em>always</em> satisfies <code>HashPartitioned</code> (all equal keys already live in the one partition).</li>
            <li><strong>Equivalence normalization:</strong> If <code>{a, b}</code> is in <code>eq_group</code>, then <code>Hash([a], 8)</code> satisfies <code>HashPartitioned([b])</code>!</li>
            <li><strong>Subset satisfaction:</strong> When <code>allow_subset = true</code> (e.g., <code>AggregateExec</code> grouping by <code>(a, b)</code>), <code>Hash([a], 8)</code> satisfies <code>HashPartitioned([a, b])</code> because rows with the same <code>(a, b)</code> already share the same <code>a</code>. For joins, DataFusion enforces exact key tuples to prevent skew.</li>
          </ul>

          <div class="mech">
            <div class="mech-title">Major Architectural Evolution · Issue #21973</div>
            <h3>Why <code>EnforceDistribution</code> + <code>EnforceSorting</code> Merged into <code>EnsureRequirements</code></h3>
            <p>Historically, DataFusion ran <code>EnforceDistribution</code> and then <code>EnforceSorting</code> as two separate physical rules. That composition was <strong>non-idempotent</strong>: <code>SortExec.preserve_partitioning</code> couples sorting with distribution, so when <code>EnforceSorting</code> pushed down or rewrote sorts afterwards, it could violate distribution invariants established earlier! DataFusion 53+ replaces both with one unified, idempotent 3-phase rule:</p>
            <div class="viz-wrap" style="margin:0.9rem 0 0">
              <div class="flow-pipe">
                <div class="flow-node c-core">
                  <span class="flow-kicker">Phase 1 · Top-Down</span>
                  <span class="flow-title">Align Join Keys</span>
                  <span class="flow-desc"><code>adjust_input_keys_ordering</code> reorders join keys to match existing child partitionings &amp; sort orders</span>
                </div>
                <div class="flow-arrow">→</div>
                <div class="flow-node c-dist">
                  <span class="flow-kicker">Phase 2a · Bottom-Up</span>
                  <span class="flow-title">Ensure Distribution</span>
                  <span class="flow-desc">Inserts <code>RepartitionExec</code>, <code>CoalescePartitionsExec</code>, or <code>SPM</code>; calls <code>repartitioned()</code> on file scans</span>
                </div>
                <div class="flow-arrow">→</div>
                <div class="flow-node c-quiz">
                  <span class="flow-kicker">Phase 2b · Bottom-Up</span>
                  <span class="flow-title">Ensure Sorting</span>
                  <span class="flow-desc">Inserts <code>SortExec</code> only where <code>EquivalenceProperties</code> fail, with distribution-aware <code>preserve_partitioning</code></span>
                </div>
                <div class="flow-arrow">→</div>
                <div class="flow-node c-ok">
                  <span class="flow-kicker">Phase 3 · Follow-Ups</span>
                  <span class="flow-title">Parallelize &amp; Refine</span>
                  <span class="flow-desc"><code>parallelize_sorts</code>, order-preserving exchanges, distribution-aware <code>pushdown_sorts</code>, <code>PartialSortExec</code></span>
                </div>
              </div>
            </div>
          </div>
        `
      }
    ],
    codeTour: [
      { path: "datafusion/physical-plan/src/execution_plan.rs", why: "ExecutionPlan trait, PlanProperties, check_invariants, benefits_from_input_partitioning, downcast_delegate." },
      { path: "datafusion/physical-expr/src/equivalence/properties/mod.rs", why: "EquivalenceProperties, AcrossPartitions, OrderingEquivalenceClass, monotonicity propagation." },
      { path: "datafusion/physical-expr/src/partitioning.rs", why: "Partitioning::satisfaction (Exact vs Subset), RangePartitioning (unvalidated at runtime)." },
      { path: "datafusion/physical-optimizer/src/ensure_requirements/mod.rs", why: "Unified 3-phase EnsureRequirements replacing EnforceDistribution + EnforceSorting." }
    ],
    pitfalls: [
      "<strong>Unchecked <code>maintains_input_order</code> contract:</strong> Default is <code>vec![false; children.len()]</code>. Overriding it to <code>true</code> on an operator that reorders rows across batches causes <code>EnsureRequirements</code> to omit required <code>SortExec</code>s, producing silent wrong answers.",
      "<strong><code>required_input_ordering().is_empty()</code> bug:</strong> The return type is <code>Vec&lt;Option&lt;OrderingRequirements&gt;&gt;</code> with one entry per child. Checking <code>!is_empty()</code> is always true for any non-leaf node! Always check <code>.iter().any(Option::is_some)</code>.",
      "<strong><code>Partitioning::Range</code> is trusted, not validated:</strong> Declaring <code>RangePartitioning</code> with <code>N</code> split points asserts <code>N + 1</code> lower-inclusive, upper-exclusive partitions — DataFusion never validates rows at runtime, and <code>datafusion-distributed</code> currently rejects <code>Range</code> in <code>scale_partitioning</code> (#628).",
      "<strong>Method name typo trap:</strong> The trait method is <code>benefits_from_input_partitioning()</code>, not <code>repartitioning</code>, and it defaults to <code>true</code> unless the child requires <code>SinglePartition</code>."
    ]
  },

  {
    id: "m3",
    num: "03",
    part: "core",
    partLabel: "Part I · DataFusion Core",
    title: "Vectorized Pull-Based Streaming, Tokio Scheduling & Backpressure",
    subtitle: "SendableRecordBatchStream, CPU vs I/O Tokio runtime isolation, cancel-on-drop SpawnedTask, CooperativeExec, and RepartitionExec's deadlock-free distributor_channels.",
    estTime: "50 min",
    tags: ["Tokio", "Streaming", "RepartitionExec", "Backpressure", "CooperativeExec"],
    sections: [
      {
        heading: "1. Pull-Based Arrow Streams & Expression Evaluation Safety",
        html: `
          <p>DataFusion executes plans as trees of lazy async pull streams: <code>type SendableRecordBatchStream = Pin&lt;Box&lt;dyn RecordBatchStream + Send&gt;&gt;</code>. When the root consumer calls <code>poll_next()</code>, demand propagates down the tree and columnar Arrow <code>RecordBatch</code>es (~8,192 rows by default) flow upward.</p>
          <p>Expressions evaluate via <code>PhysicalExpr::evaluate(&amp;batch) -&gt; Result&lt;ColumnarValue&gt;</code>, where <code>ColumnarValue</code> is either a full <code>Array(ArrayRef)</code> or an unexpanded <code>Scalar(ScalarValue)</code> constant. For conditional branches (<code>CASE WHEN</code>) and selective evaluation, DataFusion also provides <code>evaluate_selection(batch, selection: &amp;BooleanArray)</code>:</p>
          <div class="grid-3">
            <div class="card">
              <h3>All-True Mask</h3>
              <p>Fast-paths straight to <code>evaluate(batch)</code> with zero filtering or copy overhead.</p>
            </div>
            <div class="card">
              <h3>All-False Mask (Correctness!)</h3>
              <p>Returns an empty array <strong>without calling <code>evaluate</code></strong> — critical so guarded fallible expressions like <code>CASE WHEN x != 0 THEN 1/x END</code> don't throw division-by-zero on filtered-out rows!</p>
            </div>
            <div class="card">
              <h3>Mixed Mask</h3>
              <p>Runs <code>filter_record_batch → evaluate → scatter</code> — preserves safety at the cost of partial array copies.</p>
            </div>
          </div>
          <div class="callout warn">
            <strong>DataFusion 52.0+ Change — <code>CoalesceBatchesExec</code> is DEPRECATED:</strong> Previously a separate <code>CoalesceBatches</code> physical optimizer rule wrapped filters and joins to stitch tiny surviving batches back up to <code>batch_size</code>. Now <code>FilterExec</code>, <code>HashJoinExec</code>, <code>RepartitionExec</code>, <code>SortMergeJoinExec</code>, and <code>NestedLoopJoinExec</code> embed Arrow's <code>LimitedBatchCoalescer</code> <em>inline</em>, cutting operator dispatch overhead.
          </div>
        `
      },
      {
        heading: "2. Tokio Scheduling: Runtime Isolation, Cancel-on-Drop & Cooperative Yielding",
        html: `
          <p>Rather than maintaining a custom OS thread pool, DataFusion runs CPU-bound vectorized operators directly on <strong>Tokio work-stealing worker threads</strong> (not <code>spawn_blocking</code>, which loses async composability and CPU L1/L2 cache locality). That choice works brilliantly, provided you respect three systems engineering rules:</p>

          <div class="viz-wrap">
            <div class="viz-cap"><span>Production Tokio Topology</span><span>Why CPU &amp; I/O Runtimes Must Be Isolated</span></div>
            <div class="vs-grid" style="margin:0">
              <div class="vs-panel bad">
                <h4>❌ Single Shared Tokio Runtime</h4>
                <p>CPU-heavy Parquet decoding, LZ4 decompression, and hash probing monopolize worker threads → socket epoll/kqueue polling is delayed → delayed TCP ACKs trigger S3/gRPC flow-control throttling and tail-latency spikes.</p>
              </div>
              <div class="vs-panel ok">
                <h4>✅ Dedicated CPU + I/O Tokio Runtimes</h4>
                <p><strong>CPU Runtime:</strong> Polls DataFusion <code>ExecutionPlan</code> streams (sized ≈ vCPUs).<br>
                <strong>I/O Runtime:</strong> Handles <code>ObjectStore</code> S3 HTTP/2 sockets &amp; Tonic gRPC channels, feeding prefetched bytes cleanly across channels (<code>examples/thread_pools.rs</code>).</p>
              </div>
            </div>
          </div>

          <div class="step-grid">
            <div class="step-card">
              <div class="step-num">A</div>
              <div class="step-body">
                <h4>Cancel-on-Drop via <code>SpawnedTask</code> (<code>tokio::spawn</code> is Clippy-Banned)</h4>
                <p>In Tokio, dropping a raw <code>JoinHandle</code> <strong>detaches</strong> the task — it keeps burning CPU and RAM until EOF even if the client disconnected or a <code>LIMIT 10</code> operator already finished! DataFusion bans <code>tokio::task::spawn</code> via Clippy and requires <code>SpawnedTask&lt;R&gt;</code> (aborts handle in <code>Drop</code>; <code>join_unwind()</code> propagates panics cleanly) or <code>RecordBatchReceiverStreamBuilder</code> (bounded <code>mpsc</code> + abort-on-drop <code>JoinSet</code>).</p>
              </div>
            </div>
            <div class="step-card">
              <div class="step-num teal">B</div>
              <div class="step-body">
                <h4>Cooperative Preemption via <code>CooperativeExec</code></h4>
                <p>If an operator scans an in-memory table or local file synchronously without ever returning <code>Poll::Pending</code>, Tokio cannot preempt it to service cancellation or sibling queries. <code>EnsureCooperative</code> wraps leaves/exchanges reporting <code>SchedulingType::NonCooperative</code> in <code>CooperativeExec</code>, which consumes Tokio's coop budget via <code>tokio::task::coop::poll_proceed(cx)</code> on every batch (or yields every <code>YIELD_FREQUENCY = 128</code> batches in fallback mode).</p>
              </div>
            </div>
          </div>
        `
      },
      {
        heading: "3. Deep Dive: Why RepartitionExec Deadlocks with Bounded Channels",
        html: `
          <p>Inside <code>RepartitionExec</code>, <code>N</code> input tasks hash-split every batch and route slices into <code>M</code> output partition channels. Why doesn't DataFusion simply create <code>M</code> standard bounded <code>tokio::sync::mpsc::channel(k)</code> queues?</p>

          <div class="viz-wrap">
            <div class="viz-cap"><span>Parallel Hash Shuffle Backpressure</span><span>Bounded Per-Partition Deadlock vs. Global Gate</span></div>
            <svg class="viz-svg" viewBox="0 0 760 230" role="img" aria-label="Bounded channel deadlock versus distributor_channels global Gate">
              <!-- Left side: Deadlock -->
              <rect x="8" y="8" width="356" height="214" class="box-bad" />
              <text x="22" y="30" font-size="13" font-weight="700">❌ Naive Bounded mpsc per Partition → DEADLOCK</text>

              <rect x="24" y="76" width="98" height="72" class="box" />
              <text x="34" y="102" font-size="11.5" font-weight="700">Input Task 0</text>
              <text x="34" y="120" class="sub">Blocked on P0</text>
              <text x="34" y="135" class="sub">send().await!</text>

              <rect x="150" y="54" width="90" height="44" class="box-bad" />
              <text x="160" y="73" class="mono-t" font-weight="700">Ch P0: FULL</text>
              <text x="160" y="89" class="sub">cap = 2/2</text>

              <rect x="150" y="126" width="90" height="44" class="box" />
              <text x="160" y="145" class="mono-t" font-weight="700">Ch P1: EMPTY</text>
              <text x="160" y="161" class="sub">cap = 0/2</text>

              <rect x="266" y="76" width="84" height="72" class="box" />
              <text x="275" y="102" font-size="11.5" font-weight="700">Consumer</text>
              <text x="275" y="120" class="sub">Polling P1</text>
              <text x="275" y="135" class="sub">only (SPM)!</text>

              <path d="M122 98 L150 76" class="ln-bad" />
              <path d="M122 128 L150 148" class="ln" stroke-dasharray="3 3" />
              <path d="M240 148 L266 120" class="ln-bad" />
              <text x="24" y="204" class="sub">Task 0 cannot reach P1 while P0 is full; Consumer waits on P1 forever.</text>

              <!-- Right side: Global Gate -->
              <rect x="384" y="8" width="368" height="214" class="box-ok" />
              <text x="398" y="30" font-size="13" font-weight="700">✅ distributor_channels (Unbounded + Global Gate)</text>

              <rect x="400" y="76" width="102" height="72" class="box" />
              <text x="410" y="100" font-size="11.5" font-weight="700">Input Task 0</text>
              <text x="410" y="118" class="sub">Checks Gate:</text>
              <text x="410" y="134" class="mono-t">empty_ch &gt; 0 ✓</text>

              <rect x="528" y="48" width="102" height="44" class="box" />
              <text x="537" y="67" class="mono-t" font-weight="700">P0: Unbounded</text>
              <text x="537" y="83" class="sub">+ Spill fallback</text>

              <rect x="528" y="108" width="102" height="44" class="box-ok" />
              <text x="537" y="127" class="mono-t" font-weight="700">P1: Drained!</text>
              <text x="537" y="143" class="sub">Wakes Gate!</text>

              <rect x="652" y="76" width="84" height="72" class="box" />
              <text x="661" y="102" font-size="11.5" font-weight="700">Consumer</text>
              <text x="661" y="120" class="sub">Polls P1 →</text>
              <text x="661" y="135" class="sub">keeps flowing!</text>

              <path d="M502 98 L528 70" class="ln-ok" />
              <path d="M502 122 L528 130" class="ln-ok" />
              <path d="M630 130 L652 115" class="ln-ok" />
              <text x="400" y="182" class="sub">• Blocks senders ONLY when ALL open channels are non-empty</text>
              <text x="400" y="200" class="sub">• Memory bounded via SharedMemoryReservation + SpillPoolWriter (FIFO)</text>
              <text x="400" y="215" class="sub">• Lock order invariant: ALWAYS lock Channel before Gate</text>
            </svg>
          </div>

          <p><strong>How memory stays bounded despite unbounded queues:</strong> Before enqueuing, a producer-side <code>SharedCoalescer</code> merges tiny hash-split slices, then calls <code>SharedMemoryReservation::try_grow(size)</code>. If memory is available, it enqueues <code>RepartitionBatch::Memory(batch)</code>. If the <code>MemoryPool</code> refuses, it writes to <code>SpillPoolWriter</code> on disk and enqueues a <code>RepartitionBatch::Spilled</code> marker so the consumer reads spilled batches back in strict FIFO order!</p>
          <p><em>Preview for Part II:</em> Compare this exact mechanism with how <code>datafusion-distributed</code> solves multiplexed Arrow Flight backpressure over gRPC in Module 10!</p>
        `
      }
    ],
    codeTour: [
      { path: "datafusion/common-runtime/src/common.rs", why: "SpawnedTask abort-on-drop wrapper and join_unwind panic forwarding." },
      { path: "datafusion/physical-plan/src/coop.rs", why: "CooperativeStream Tokio budget consumption and YIELD_FREQUENCY=128 fallback." },
      { path: "datafusion/physical-plan/src/repartition/distributor_channels.rs", why: "Deadlock-free N->M global Gate backpressure and lock-ordering invariant." },
      { path: "datafusion/physical-plan/src/repartition/mod.rs", why: "SharedCoalescer, REPARTITION_RANDOM_STATE, SpillPoolWriter FIFO spilling, order-preserving SPSC matrix." }
    ],
    pitfalls: [
      "<strong><code>spawn_blocking</code> cannot be aborted mid-flight:</strong> Even with <code>SpawnedTask</code>, an already-started blocking thread runs until it finishes or checks <code>tx.blocking_send</code> errors.",
      "<strong><code>SortPreservingMergeExec</code> tie-breaking &amp; stability:</strong> By default <code>enable_round_robin_repartition = true</code> round-robins tied winners across input partitions for balanced drain (faster, <em>not</em> stable). Set <code>false</code> if deterministic input-partition stability is required.",
      "<strong>Forgetting <code>clear_per_partition_constants()</code> in custom merge operators:</strong> Merging <code>N</code> streams invalidates <code>AcrossPartitions::Heterogeneous</code> constants."
    ]
  },

  {
    id: "m4",
    num: "04",
    part: "core",
    partLabel: "Part I · DataFusion Core",
    title: "MemoryPool, DiskManager, Spilling & Core Physical Operators",
    subtitle: "How MemoryPool, MemoryConsumer, MemoryReservation, DiskManager, and SpillManager coordinate out-of-core execution — plus GroupsAccumulator, hash-seed isolation, and Join/Sort internals.",
    estTime: "60 min",
    tags: ["MemoryPool", "DiskManager", "FairSpillPool", "AggregateExec", "HashJoinExec"],
    sections: [
      {
        heading: "1. MemoryPool, DiskManager & SpillManager: The Resource Accounting Architecture",
        html: `
          <p>DataFusion uses <strong>pragmatic memory accounting</strong>: instead of intercepting every tiny Rust allocation or tracking streaming <code>RecordBatch</code>es passing transiently through filters/projections, it strictly tracks <strong>buffering operators</strong> whose memory grows proportionally with input rows (sorts, hash aggregations, hash joins, repartition queues). <strong>Rule of thumb:</strong> consumers (not producers) reserve memory for buffered batches, and you should leave ≥10% container RAM headroom for untracked decoder/streaming buffers.</p>

          <div class="viz-wrap">
            <div class="viz-cap"><span>Memory &amp; Out-of-Core Spill Ownership Architecture</span><span>Live inside <code>RuntimeEnv</code></span></div>
            <div class="vs-grid" style="margin:0">
              <div class="nest-box core">
                <div class="nest-head"><strong>RAM Path: <code>MemoryPool</code></strong><span class="nest-scope">datafusion-execution</span></div>
                <div class="nest-leaf">
                  <b>1. <code>MemoryPool</code> (1 per <code>RuntimeEnv</code>)</b>
                  <span>Global byte budget shared across all concurrent queries &amp; partitions.</span>
                </div>
                <div class="nest-leaf">
                  <b>2. <code>MemoryConsumer</code> → <code>SharedRegistration</code></b>
                  <span>One per operator partition (<code>{ name, can_spill, unique_id }</code>). Non-<code>Clone</code> (use <code>clone_with_new_id</code>).</span>
                </div>
                <div class="nest-leaf">
                  <b>3. <code>MemoryReservation</code> (RAII Handle)</b>
                  <span>Operator calls <code>try_grow(bytes)</code> before buffering. On <code>Err(ResourcesExhausted)</code> → triggers spill! <code>Drop</code> automatically shrinks &amp; unregisters.</span>
                </div>
              </div>

              <div class="nest-box dist">
                <div class="nest-head"><strong>Disk Path: <code>DiskManager</code> + <code>SpillManager</code></strong><span class="nest-scope">execution + physical-plan</span></div>
                <div class="nest-leaf">
                  <b>1. <code>DiskManager</code> (in <code>datafusion-execution</code>)</b>
                  <span>Built via <code>DiskManagerBuilder</code>: <code>OsTmpDirectory</code>, <code>Directories(Vec&lt;PathBuf&gt;)</code>, or <code>Disabled</code>. Enforces <code>max_temp_directory_size</code> (default 100 GiB, dynamically adjustable).</span>
                </div>
                <div class="nest-leaf">
                  <b>2. <code>RefCountedTempFile</code> (RAII Temp File)</b>
                  <span>Tracks <code>used_disk_space</code> &amp; <code>active_files_count</code>; deletes temp file from disk automatically when last handle drops!</span>
                </div>
                <div class="nest-leaf">
                  <b>3. <code>SpillManager</code> (in <code>datafusion-physical-plan</code>)</b>
                  <span>Writes/reads Arrow IPC streams (uncompressed, LZ4, or Zstd). Runs <code>gc_view_arrays</code> before tracking <code>max_record_batch_memory</code> for safe merge fan-in.</span>
                </div>
              </div>
            </div>
          </div>

          <h3>Choosing a <code>MemoryPool</code> Implementation (and <code>FairSpillPool</code>'s Two Traps)</h3>
          <div class="tbl-wrap">
            <table>
              <thead>
                <tr><th>Pool</th><th>Allocation Policy</th><th>When to Use &amp; Subtle Traps</th></tr>
              </thead>
              <tbody>
                <tr><td><code>UnboundedMemoryPool</code></td><td>Atomic counter, infinite limit</td><td>Default; metrics only, will hit OS OOM killer under heavy load.</td></tr>
                <tr><td><code>GreedyMemoryPool</code></td><td>Lock-free CAS <code>fetch_update</code>; first-come-first-served</td><td>Best when 0 or 1 spillable operator runs; with multiple concurrent spillers, whichever arrives first can starve the others.</td></tr>
                <tr><td><code>FairSpillPool</code></td><td>Mutex; unspillables take FCFS, each spillable reservation capped at <code>(limit - unspillable) / num_spill</code></td><td><strong>Trap 1:</strong> Doubling <code>target_partitions</code> halves every partition's cap, causing premature spills even if other partitions are idle.<br><strong>Trap 2:</strong> Cap is checked per individual <code>MemoryReservation</code>, NOT summed across multiple reservations owned by one <code>MemoryConsumer</code>!</td></tr>
                <tr><td><code>TrackConsumersPool&lt;I&gt;</code></td><td>Decorator tracking reserved &amp; peak per <code>MemoryConsumer</code></td><td>Used by <code>RuntimeEnvBuilder::with_memory_limit()</code>; prints the top-K memory hogs directly inside <code>ResourcesExhausted</code> errors.</td></tr>
              </tbody>
            </table>
          </div>

          <div class="callout">
            <strong>Exact Spilling Support Matrix (DataFusion 53.1):</strong><br>
            ✅ <strong>Spills to Disk:</strong> <code>SortExec</code>, <code>AggregateExec</code> (<code>Final</code>/<code>Single</code> spill; <code>Partial</code> early-emits), <code>SortMergeJoinExec</code> (buffered matching key-groups), <code>NestedLoopJoinExec</code> (multi-pass right-side spill via <code>ReplayableStreamSource</code>), <code>RepartitionExec</code> (<code>SpillPoolWriter</code>).<br>
            ❌ <strong>Does NOT Spill:</strong> <code>HashJoinExec</code> (build side returns <code>ResourcesExhausted</code>), <code>CrossJoinExec</code>, <code>SymmetricHashJoinExec</code> (prunes stale rows via interval arithmetic instead), <code>WindowAggExec</code> / <code>BoundedWindowAggExec</code>.
          </div>
        `
      },
      {
        heading: "2. AggregateExec: Why GroupsAccumulator Beats Per-Group Accumulators (+ Hash-Seed Isolation)",
        html: `
          <p><code>AggregateExec</code> supports 6 <code>AggregateMode</code>s (<code>Partial</code>, <code>Final</code>, <code>FinalPartitioned</code>, <code>Single</code>, <code>SinglePartitioned</code>, <code>PartialReduce</code>). Its high-cardinality speed (2–3× faster at millions of groups) comes from decoupling <strong>key interning</strong> from <strong>columnar state accumulation</strong>:</p>

          <div class="viz-wrap">
            <div class="viz-cap"><span>Vectorized Hash Grouping Architecture</span><span>Dense <code>group_index</code> + Columnar State</span></div>
            <svg class="viz-svg" viewBox="0 0 760 170" role="img" aria-label="GroupValues interning into dense group indices feeding columnar GroupsAccumulator">
              <rect x="10" y="25" width="145" height="110" class="box" />
              <text x="22" y="50" font-size="12" font-weight="700">Input RecordBatch</text>
              <text x="22" y="72" class="mono-t">keys: [k0, k1, ...]</text>
              <text x="22" y="92" class="mono-t">vals: [v0, v1, ...]</text>
              <text x="22" y="116" class="sub">~8,192 rows / batch</text>

              <path d="M155 72 L195 72" class="ln-core" />
              <rect x="195" y="15" width="235" height="130" class="box-core" />
              <text x="208" y="39" font-size="12" font-weight="700">GroupValues (Key Interning)</text>
              <text x="208" y="60" class="sub">Hashes with AGGREGATION_HASH_SEED</text>
              <text x="208" y="80" class="mono-t">• Primitive / Bytes / View fast paths</text>
              <text x="208" y="98" class="mono-t">• Multi-col: GroupValuesColumn</text>
              <text x="208" y="116" class="mono-t">• Fallback: arrow-row contiguous buf</text>
              <text x="208" y="135" font-size="11" font-weight="700">→ Emits dense group_indices: [0..G-1]</text>

              <path d="M430 80 L470 80" class="ln-ok" />
              <rect x="470" y="15" width="280" height="130" class="box-ok" />
              <text x="484" y="39" font-size="12" font-weight="700">GroupsAccumulator (1 per Agg Expr)</text>
              <text x="484" y="60" class="sub">Contiguous Rust Vecs indexed by group_index!</text>
              <text x="484" y="82" class="mono-t">sums:   Vec&lt;i64&gt;  [s0, s1, s2, ...]</text>
              <text x="484" y="100" class="mono-t">counts: Vec&lt;u64&gt;  [c0, c1, c2, ...]</text>
              <text x="484" y="120" class="sub">Zero per-group Box&lt;dyn Accumulator&gt; allocs!</text>
              <text x="484" y="136" class="sub">EmitTo::First(n) streams ordered groups early</text>
            </svg>
          </div>

          <div class="grid-2">
            <div class="card">
              <h3><code>SkipAggregationProbe</code> (High-Cardinality Escape)</h3>
              <p>In <code>Partial</code> mode, grouping by a near-unique key (like <code>request_id</code>) wastes CPU building a hash table that barely shrinks rows. Once <code>num_groups / input_rows &gt;= threshold</code> after probing (and accumulators implement <code>supports_convert_to_state()</code>), DataFusion switches to <code>SkippingAggregation</code> — bypassing local hashing and emitting single-row partial states directly to the shuffle.</p>
            </div>
            <div class="card">
              <h3><code>OutOfMemoryMode</code>: <code>EmitEarly</code> vs. <code>Spill</code></h3>
              <p>• <strong><code>Partial</code> mode → <code>EmitEarly</code>:</strong> Immediately flushes current partial aggregates downstream (the <code>Final</code> phase re-groups them anyway — zero disk I/O!).<br>
              • <strong><code>Final</code>/<code>Single</code> mode → <code>Spill</code>:</strong> Sorts buffered partial states by group key into sorted Arrow IPC spill files, then executes a bounded-memory sort-merge aggregation at EOF.</p>
            </div>
          </div>

          <div class="callout bad">
            <strong>Subtle Systems Gem — Why Hash Seeds Are Isolated Across Operators:</strong><br>
            <code>RepartitionExec</code> (<code>REPARTITION_RANDOM_STATE</code>), <code>AggregateExec</code> (<code>AGGREGATION_HASH_SEED</code>), and <code>HashJoinExec</code> (<code>HASH_JOIN_SEED</code>) intentionally hard-code <strong>different hash seeds</strong>. Why? If Partition <code>3</code> of <code>8</code> only receives keys with <code>hash(k) % 8 == 3</code>, reusing the exact same hash function inside that partition's local <code>hashbrown</code> table collapses the low 3 bits of every key to <code>011</code> — causing severe bucket clustering and probe collisions!
          </div>
        `
      },
      {
        heading: "3. Join Families, Multi-Level External Sort & Streaming Windows",
        html: `
          <div class="grid-2">
            <div class="card">
              <h3><code>HashJoinExec</code></h3>
              <p><strong>Modes:</strong> <code>CollectLeft</code> (1 shared <code>OnceAsync&lt;JoinLeftData&gt;</code> across all probe partitions) vs. <code>Partitioned</code> (co-partitioned per-partition build).<br>
              <strong>Fast paths:</strong> Single dense integer keys upgrade to a <strong>Perfect Hash <code>ArrayMap</code></strong> (O(1) array lookup, zero hashing). Unmatched Left/Full/Anti build rows use a shared <code>SharedBitmapBuilder</code> + <code>probe_threads_counter: AtomicUsize</code> so the <em>last</em> probe thread emits them. Pushes min/max + <code>InList</code> / <code>HashTableLookupExpr</code> dynamic filters via <code>SharedBuildAccumulator</code>, embeds projections, and optionally inserts probe-side <code>BufferExec</code> (<code>HashJoinBuffering</code>) to overlap build &amp; probe I/O.</p>
            </div>
            <div class="card">
              <h3><code>SortMergeJoinExec</code></h3>
              <p>Requires pre-sorted inputs on join keys and uses <strong>two specialized engines</strong>:<br>
              • <code>MaterializingSortMergeJoinStream</code> (Inner/Outer): buffers matching key-groups of one side and spills under memory pressure.<br>
              • <code>BitwiseSortMergeJoinStream</code> (Semi/Anti/Mark): tracks matches via a per-outer-batch bitset — avoiding pair materialization completely!</p>
            </div>
            <div class="card">
              <h3><code>SymmetricHashJoinExec</code> &amp; <code>NestedLoopJoinExec</code></h3>
              <p>• <strong><code>SymmetricHashJoinExec</code>:</strong> Built for <strong>unbounded streams</strong> — maintains hash tables on both sides and uses <code>ExprIntervalGraph</code> interval arithmetic on sorted predicates (e.g. timestamp windows) to prune unjoinable rows.<br>
              • <strong><code>NestedLoopJoinExec</code>:</strong> Non-equijoins; if left side OOMs, falls back to chunked left loading and multi-pass right-side spilling via <code>ReplayableStreamSource</code>.</p>
            </div>
            <div class="card">
              <h3><code>SortExec</code> (TopK + Multi-Level Merge) &amp; Windows</h3>
              <p>• <strong>TopK (<code>fetch = Some(k)</code>):</strong> Bounded <code>TopKHeap</code> using <code>arrow-row</code> keys, early exit on <code>common_sort_prefix</code>, and cross-partition <code>TopKDynamicFilters</code>.<br>
              • <strong>External Sort:</strong> When spilling produces many sorted runs, <code>MultiLevelMergeBuilder</code> caps merge fan-in to fit memory and runs multi-pass merge-to-spill instead of OOMing.<br>
              • <strong>Windows:</strong> <code>WindowAggExec</code> is a pipeline breaker (<code>Final</code>); <code>BoundedWindowAggExec</code> streams incrementally over sorted/partially-sorted inputs and evicts expired frame rows.</p>
            </div>
          </div>
        `
      }
    ],
    codeTour: [
      { path: "datafusion/execution/src/memory_pool/pool.rs", why: "GreedyMemoryPool CAS loop and FairSpillPool per-reservation formula." },
      { path: "datafusion/execution/src/disk_manager.rs", why: "DiskManagerBuilder, max_temp_directory_size, and RAII RefCountedTempFile." },
      { path: "datafusion/physical-plan/src/spill/spill_manager.rs", why: "Arrow IPC spilling, gc_view_arrays, and max_record_batch_memory tracking." },
      { path: "datafusion/physical-plan/src/aggregates/row_hash.rs", why: "GroupValues, GroupsAccumulator, SkipAggregationProbe, EmitEarly vs Spill OOM modes." },
      { path: "datafusion/physical-plan/src/joins/hash_join/exec.rs", why: "CollectLeft OnceAsync, ArrayMap perfect hash, SharedBitmapBuilder, and SharedBuildAccumulator dynamic filters." },
      { path: "datafusion/physical-plan/src/sorts/multi_level_merge.rs", why: "Multi-pass external merge sort bounding merge fan-in under tight memory limits." }
    ],
    pitfalls: [
      "<strong><code>StringView</code>/<code>BinaryView</code> hidden memory bloat on slice:</strong> Slicing an Arrow <code>StringViewArray</code> retains references to entire uncompacted variadic buffers. <code>SpillManager</code> explicitly runs <code>gc_view_arrays</code> before computing batch size and spilling.",
      "<strong><code>FairSpillPool</code> + high <code>target_partitions</code>:</strong> Doubling <code>target_partitions</code> halves every partition's spillable cap in <code>FairSpillPool</code>, often triggering premature disk spills even when total memory is underutilized.",
      "<strong><code>HashJoinExec</code> cannot spill:</strong> If a bad estimate makes <code>JoinSelection</code> pick a huge table as the build side, <code>HashJoinExec</code> fails with <code>ResourcesExhausted</code> — unlike <code>SortMergeJoinExec</code> or <code>AggregateExec</code>."
    ]
  },

  {
    id: "m5",
    num: "05",
    part: "core",
    partLabel: "Part I · DataFusion Core",
    title: "Storage, Multi-Layered Parquet Pruning & Dynamic Filters",
    subtitle: "From TableProvider to Morselizer, PhysicalExprAdapter schema evolution, the 5-layer Parquet pruning funnel, tri-state NULL inversion, and runtime dynamic filter pushdown.",
    estTime: "55 min",
    tags: ["Parquet", "PruningPredicate", "Late Materialization", "DynamicFilter", "Morselizer"],
    simulators: ["parquet-pruning"],
    sections: [
      {
        heading: "1. The 5-Tier Storage Abstraction Stack & Morsel-Driven I/O",
        html: `
          <p>DataFusion decouples logical table metadata from physical file formats and cloud storage through five composable tiers:</p>
          <div class="viz-wrap">
            <div class="viz-cap"><span>Data Source Abstraction Stack</span><span>Logical Catalog → Physical Cloud I/O</span></div>
            <div class="arch-stack">
              <div class="arch-row ok">
                <div class="arch-lbl">1. <code>TableProvider</code><small>Logical / Catalog boundary</small></div>
                <div class="arch-items"><span class="arch-pill">schema()</span><span class="arch-pill">supports_filters_pushdown (Exact | Inexact | Unsupported)</span><span class="arch-pill">scan_with_args()</span></div>
              </div>
              <div class="arch-row">
                <div class="arch-lbl">2. <code>DataSourceExec</code><small>ExecutionPlan wrapper</small></div>
                <div class="arch-items"><span class="arch-pill">Single uniform scan operator for files &amp; memory tables</span></div>
              </div>
              <div class="arch-row teal">
                <div class="arch-lbl">3. <code>DataSource</code><small>Partitioning &amp; schema config</small></div>
                <div class="arch-items"><span class="arch-pill">FileScanConfig (file_groups, FileRange byte splits)</span><span class="arch-pill">MemorySourceConfig</span><span class="arch-pill">PhysicalExprAdapter</span></div>
              </div>
              <div class="arch-row dist">
                <div class="arch-lbl">4. <code>FileSource</code><small>Format-specific reader</small></div>
                <div class="arch-items"><span class="arch-pill">ParquetSource</span><span class="arch-pill">CsvSource</span><span class="arch-pill">JsonSource</span><span class="arch-pill">ArrowSource</span><span class="arch-pill">AvroSource</span></div>
              </div>
              <div class="arch-row quiz">
                <div class="arch-lbl">5. <code>FileStream</code> + I/O<small>Morsels &amp; cloud storage</small></div>
                <div class="arch-items"><span class="arch-pill">Morselizer / MorselPlanner (CPU planning vs async I/O)</span><span class="arch-pill">ObjectStore (via ObjectStoreRegistry)</span></div>
              </div>
            </div>
          </div>
          <ul>
            <li><strong>Intra-File Parallelism:</strong> <code>FileGroupPartitioner</code> splits large Parquet files by byte <code>FileRange</code> across <code>FileGroup</code>s (1 <code>FileGroup</code> = 1 output partition), so even a single 2 GB Parquet file is scanned concurrently across cores without duplicating row groups (each row group belongs to the range containing its byte midpoint).</li>
            <li><strong>Schema Evolution (<code>PhysicalExprAdapter</code>):</strong> Rewrites table-level predicates and projections onto each individual file's schema — replacing Hive partition columns with literals (<code>replace_columns_with_literals</code>), filling missing columns with NULL/defaults, and casting evolved types.</li>
            <li><strong>Experimental <code>Morselizer</code> / <code>MorselPlanner</code> (53.x):</strong> Separates <em>synchronous CPU planning</em> (metadata parsing, pruning) from <em>asynchronous I/O futures</em>, yielding CPU-ready <code>Morsel</code>s for tighter CPU/IO overlap.</li>
          </ul>
        `
      },
      {
        heading: "2. The 5-Layer Parquet Pruning Funnel & Tri-State NULL Inversion",
        html: `
          <p>Why can DataFusion answer selective queries over 1,000 Parquet files while opening 1 file and decoding &lt;1% of bytes? Because it eliminates non-matching data at five progressively finer granularities before decoding projected columns:</p>
          <div class="step-grid">
            <div class="step-card">
              <div class="step-num">01</div>
              <div class="step-body">
                <h4>File-Level Pruning (<code>FilePruner</code>)</h4>
                <p>Prunes entire <code>PartitionedFile</code>s using file-level statistics and Hive partition values <em>before</em> opening the Parquet footer. Re-checked automatically whenever a dynamic filter's <code>generation</code> advances.</p>
              </div>
            </div>
            <div class="step-card">
              <div class="step-num">02</div>
              <div class="step-body">
                <h4>Row-Group Pruning + Bloom Filters + <code>fully_matched</code> (<code>RowGroupAccessPlanFilter</code>)</h4>
                <p>Filters by byte <code>FileRange</code>, evaluates <code>PruningPredicate</code> on row-group min/max/null counts, then checks Parquet <strong>Bloom Filters</strong> (<code>Sbbf</code>) for equality / <code>IN</code> predicates. Classifies every row group into three states: <strong><code>Skip</code></strong> (pruned), <strong><code>Scan</code></strong> (partially matching → run RowFilter), or <strong><code>fully_matched</code></strong> (every row guaranteed inside predicate → skips RowFilter completely AND enables early row-group <code>LIMIT</code> pruning!).</p>
              </div>
            </div>
            <div class="step-card">
              <div class="step-num">03</div>
              <div class="step-body">
                <h4>Page-Index Pruning (<code>PagePruningAccessPlanFilter</code>)</h4>
                <p>Evaluates <code>PruningPredicate</code> against Parquet ColumnIndex/OffsetIndex to build sparse <code>RowSelection</code> masks skipping individual data pages before downloading or decompressing them.</p>
              </div>
            </div>
            <div class="step-card">
              <div class="step-num teal">04</div>
              <div class="step-body">
                <h4>Late Materialization (<code>RowFilter</code>)</h4>
                <p>Splits conjunctions into <code>FilterCandidate</code>s, sorts them by <strong>smallest compressed column bytes first</strong>, and evaluates them serially via <code>arrow-rs</code> <code>ArrowPredicate</code> + <code>RowSelection::and_then</code>. Non-matching rows are <em>never decoded</em> in the remaining wide projected columns!</p>
              </div>
            </div>
            <div class="step-card">
              <div class="step-num dist">05</div>
              <div class="step-body">
                <h4>Residual <code>FilterExec</code></h4>
                <p>Evaluates anything Parquet couldn't absorb (whole-struct references, <code>ParquetVirtualColumn</code>s, or <code>Inexact</code> pushdowns).</p>
              </div>
            </div>
          </div>

          <div class="callout warn">
            <strong>Mental-Model Check — The Tri-State SQL NULL Inversion in <code>PruningPredicate</code>:</strong><br>
            Suppose a query asks <code>WHERE amount &gt; 900</code>. <code>PruningPredicate</code> rewrites it for a row group as <code>amount_max &gt; 900</code>:
            <div class="tbl-wrap" style="margin:0.65rem 0 0">
              <table>
                <thead><tr><th>Rewritten Min/Max Result</th><th>Meaning in SQL <code>WHERE</code></th><th>Meaning in <code>PruningPredicate</code></th></tr></thead>
                <tbody>
                  <tr><td><code>true</code> (e.g. <code>amount_max = 1200</code>)</td><td>Keep row</td><td><strong>KEEP</strong> row group (may contain matches)</td></tr>
                  <tr><td><code>false</code> (e.g. <code>amount_max = 500</code>)</td><td>Drop row</td><td><strong>PRUNE</strong> row group (mathematically impossible to match!)</td></tr>
                  <tr><td><code>NULL</code> (e.g. missing Parquet stats)</td><td>Drop row</td><td><strong>KEEP!</strong> (unknown stats cannot prove impossibility — pruning would lose data!)</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        `
      },
      {
        heading: "3. Dynamic Filter Pushdown: Why PhysicalOptimizer Runs FilterPushdown Twice",
        html: `
          <p>Static pruning only sees query literals. <code>DynamicFilterPhysicalExpr</code> shares live runtime bounds (from <code>HashJoinExec</code> build sides, <code>SortExec</code> TopK heaps, or <code>TopKAggregation</code>) directly with leaf Parquet scans via a shared <code>Arc&lt;RwLock&lt;Inner&gt;&gt;</code> + monotonic <code>generation: u64</code> counter + <code>tokio::sync::watch</code>:</p>
          <div class="viz-wrap">
            <div class="viz-cap"><span>Two-Pass FilterPushdown in PhysicalOptimizer</span><span>Protecting Shared <code>Arc</code> Identity</span></div>
            <div class="flow-pipe">
              <div class="flow-node c-core">
                <span class="flow-kicker">Rule #5 · Early</span>
                <span class="flow-title">Static FilterPushdown</span>
                <span class="flow-desc">Pushes static predicates down early so <code>EnsureRequirements</code> sees pruned plans</span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node">
                <span class="flow-kicker">Rules #6–#19</span>
                <span class="flow-title">Structural Rewrites</span>
                <span class="flow-desc"><code>EnsureRequirements</code>, <code>LimitPushdown</code>, <code>PushdownSort</code>, <code>EnsureCooperative</code> clone/rewrite nodes</span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-dist">
                <span class="flow-kicker">Rule #20 · Late!</span>
                <span class="flow-title">Post-Opt FilterPushdown</span>
                <span class="flow-desc">Pushes <code>DynamicFilterPhysicalExpr</code> AFTER all rewrites so shared <code>Arc</code> links stay intact!</span>
              </div>
              <div class="flow-arrow">→</div>
              <div class="flow-node c-ok">
                <span class="flow-kicker">Runtime</span>
                <span class="flow-title">Live Re-Pruning</span>
                <span class="flow-desc">Parquet checks <code>snapshot_generation()</code> between files, RGs &amp; batches to prune dynamically</span>
              </div>
            </div>
          </div>
          <p>Paired with <code>PushdownSort</code> (July 2026 Apache blog), almost-sorted Parquet scans reorder files/row-groups so TopK thresholds tighten immediately and prune remaining row groups before they are ever read.</p>
        `
      }
    ],
    codeTour: [
      { path: "datafusion/pruning/src/pruning_predicate.rs", why: "LiteralGuarantee extraction and tri-state NULL-safe min/max expression rewriting." },
      { path: "datafusion/datasource-parquet/src/row_group_filter.rs", why: "RowGroupAccessPlanFilter, BloomFilterStatistics, and ParquetAccessPlan::fully_matched." },
      { path: "datafusion/datasource-parquet/src/row_filter.rs", why: "Compressed-byte predicate ordering and late-materialization ArrowPredicate construction." },
      { path: "datafusion/physical-expr/src/expressions/dynamic_filters/mod.rs", why: "DynamicFilterPhysicalExpr generation counter and FilterState watch channel." }
    ],
    pitfalls: [
      "<strong>Single-GET footer tuning:</strong> Set <code>metadata_size_hint</code> on <code>ParquetSource</code> so S3 reads fetch the Parquet footer in 1 HTTP Range GET instead of 2 round trips.",
      "<strong><code>FilterPushdown</code> ordering trap:</strong> Adding a custom <code>PhysicalOptimizerRule</code> that clones/replaces <code>HashJoinExec</code> or <code>SortExec</code> <em>after</em> <code>FilterPushdown::new_post_optimization()</code> breaks live <code>Arc</code> identity of dynamic filters (see Module 8 for how <code>datafusion-distributed</code> preserves <code>Arc::ptr_eq</code> via <code>join.builder()</code>!).",
      "<strong>Whole-struct &amp; virtual columns block Parquet <code>RowFilter</code>:</strong> Struct leaf access (<code>get_field(s, 'a')</code>) pushes down, but whole-struct references and <code>ParquetVirtualColumn</code>s cannot become <code>FilterCandidate</code>s."
    ]
  },

  {
    id: "m6",
    num: "06",
    part: "core",
    partLabel: "Part I · DataFusion Core",
    title: "Extension APIs, Formal Invariants & Community RFCs",
    subtitle: "Designing clean TableProviders, UDFs, custom Logical/Physical nodes, protobuf codecs — and the active Apache DataFusion GitHub Discussions shaping its future.",
    estTime: "45 min",
    tags: ["Extensions", "Invariants", "UDFs", "Codecs", "GitHub Discussions"],
    sections: [
      {
        heading: "1. The Extension Trait Map (Customizing Without Forking)",
        html: `
          <div class="tbl-wrap">
            <table>
              <thead>
                <tr><th>Goal</th><th>Trait to Implement</th><th>Critical Methods &amp; Contracts</th></tr>
              </thead>
              <tbody>
                <tr><td>Custom data source</td><td><code>TableProvider</code></td><td><code>supports_filters_pushdown</code> (<code>Exact</code> deletes parent <code>FilterExec</code>; <code>Inexact</code> keeps it as safeguard!), <code>scan_with_args</code>.</td></tr>
                <tr><td>Scalar / Async function</td><td><code>ScalarUDFImpl</code> / <code>AsyncScalarUDFImpl</code></td><td><code>return_field_from_args</code>, <code>invoke_with_args</code>, optional <code>simplify</code>, <code>evaluate_bounds</code>, <code>output_ordering</code>, <code>short_circuits</code>.</td></tr>
                <tr><td>High-speed aggregate</td><td><code>AggregateUDFImpl</code></td><td>Implement <code>groups_accumulator_supported() == true</code> + <code>create_groups_accumulator</code> for vectorized multi-million-group speed.</td></tr>
                <tr><td>Custom SQL / Logical op</td><td><code>ExprPlanner</code> / <code>UserDefinedLogicalNodeCore</code></td><td><code>UserDefinedLogicalNodeCore</code> auto-implements dyn Hash/Eq/Ord and safely defaults <code>prevent_predicate_push_down_columns</code> to ALL columns!</td></tr>
                <tr><td>Logical → Physical hook</td><td><code>ExtensionPlanner</code></td><td><code>plan_extension</code> / <code>plan_table_scan</code>; registered on <code>DefaultPhysicalPlanner</code>; first <code>Some</code> wins.</td></tr>
                <tr><td>Wire serialization</td><td><code>PhysicalExtensionCodec</code></td><td><code>try_encode</code> / <code>try_decode</code> for custom <code>ExecutionPlan</code>, <code>PhysicalExpr</code>, UDFs; essential for distributed execution.</td></tr>
              </tbody>
            </table>
          </div>
        `
      },
      {
        heading: "2. Formal Schema Invariants Across Logical & Physical Planes",
        html: `
          <p>Because Arrow <code>Array</code>s are dynamically typed at runtime (downcast via <code>as_any()</code> based on <code>DataType</code>), DataFusion relies on strict schema invariants (<code>docs/source/contributor-guide/specification/invariants.md</code>). Violating them causes runtime panics on downcast:</p>
          <div class="viz-wrap">
            <div class="viz-cap"><span>Schema Invariance Contract</span><span>Logical Plane vs. Physical Plane</span></div>
            <div class="vs-grid" style="margin:0">
              <div class="vs-panel">
                <h4>Logical Plane (<code>DFSchema</code>)</h4>
                <p>• Columns identified by unique <strong><code>(relation, name)</code></strong> tuples (disambiguates <code>t1.id</code> vs <code>t2.id</code>).<br>
                • <code>optimize(logical).schema === logical.schema</code> (optimizer rules must never silently change types or nullability!).</p>
              </div>
              <div class="vs-panel dist">
                <h4>Physical Plane (Arrow <code>Schema</code>)</h4>
                <p>• Relation qualifiers are stripped: <code>plan(logical).schema === strip_relation(logical.schema)</code>. Columns use <strong><code>(name, index)</code></strong>.<br>
                • <code>optimize(physical).schema === physical.schema</code>.<br>
                • Every emitted <code>RecordBatch</code> MUST match <code>plan.schema()</code>; operators may legally <code>panic!</code> if upstream violates this contract.</p>
              </div>
            </div>
          </div>
        `
      },
      {
        heading: "3. Frontier Discussions from apache/datafusion GitHub",
        html: `
          <p>Understanding active design tensions in <code>apache/datafusion/discussions</code> shows where DataFusion's architecture is heading next:</p>
          <div class="grid-2">
            <div class="card">
              <h3>Reusing Physical Plans &amp; Prepared Statements</h3>
              <p>Rebuilding physical plans costs 100–200ms on large queries. Two architectural blockers prevent sharing one <code>Arc&lt;dyn ExecutionPlan&gt;</code> concurrently: (1) <strong>Metrics live inside physical plan nodes</strong> (causing contention/mixing across executions) and (2) no physical parameter placeholders. Proposal: move metric storage into <code>TaskContext</code> and add physical placeholders.</p>
            </div>
            <div class="card">
              <h3>Partition-at-a-Time <code>WindowAggExec</code> Streaming</h3>
              <p>Proposes emitting completed partitions incrementally when sorted by <code>PARTITION BY</code> keys instead of O(N) buffering. Highlights a deep Arrow memory accounting dilemma: zero-copy slicing across partition boundaries retains parent buffers (proportional logical reservation vs. deep buffer copy).</p>
            </div>
            <div class="card">
              <h3>External Compute Kernels (<code>libcudf</code> / <code>Velox</code>)</h3>
              <p>Compares <strong>coarse</strong> integration (one custom <code>ExecutionPlan</code> encapsulating an entire GPU/Velox subplan) vs. <strong>granular</strong> integration (custom <code>PhysicalPlanner</code> emitting per-operator GPU nodes with Arrow C Data Interface / device-memory handoff).</p>
            </div>
            <div class="card">
              <h3>Discussion #8139 · Distributed Execution</h3>
              <p>Early RFC debating logical-plane subplan pushdown vs. post-physical-plan network boundary injection — setting the stage directly for <strong>Part II: <code>datafusion-distributed</code></strong>!</p>
            </div>
          </div>
        `
      }
    ],
    codeTour: [
      { path: "docs/source/contributor-guide/specification/invariants.md", why: "The formal contract governing logical vs physical schemas and optimizer invariance." },
      { path: "datafusion/expr/src/logical_plan/extension.rs", why: "UserDefinedLogicalNodeCore safe defaults for predicate pushdown and necessary columns." },
      { path: "datafusion/proto/src/physical_plan/mod.rs", why: "PhysicalExtensionCodec and PhysicalProtoConverterExtension (crucial for distributed execution)." },
      { path: "datafusion/optimizer/src/optimizer.rs", why: "How Optimizer::optimize validates schema invariance and fixed-point termination." }
    ],
    pitfalls: [
      "<strong>Returning <code>TableProviderFilterPushDown::Exact</code> wrongly:</strong> If your <code>TableProvider</code> claims <code>Exact</code> when it only filters via coarse index bounds (like Bloom filters), DataFusion <em>deletes</em> the parent <code>FilterExec</code> and leaks non-matching rows. Always return <code>Inexact</code> unless 100% row-exact.",
      "<strong>Optimizer infinite loops:</strong> Returning <code>Transformed::yes(plan)</code> from an <code>OptimizerRule</code> when the plan did not actually change prevents fixed-point termination and wastes up to <code>max_passes</code> iterations.",
      "<strong><code>reset_state()</code> for recursive CTEs:</strong> Custom <code>ExecutionPlan</code>s with interior mutable state (like caches or dynamic filters) must implement <code>reset_state()</code> or recursive CTE re-execution reads stale state."
    ]
  }
];
