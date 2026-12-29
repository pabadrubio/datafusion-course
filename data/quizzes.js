/* 72 Senior/Staff/Principal-level Diagnostic Questions across all 12 Modules (6 per module)
 * Types:
 *  - "mcq"   : single choice (answer: number index)
 *  - "multi" : select all that apply (answer: sorted number[] indices)
 *  - "bug"   : code/plan diagnosis single choice (answer: number index)
 *  - "trace" : plan/math/partition prediction single choice (answer: number index)
 *  - "order" : sequence items into exact order (items: string[] in CORRECT order; UI deterministically shuffles)
 */
window.QUIZ_BANK = [
  // ===================== MODULE 1: Architecture & Query Lifecycle =====================
  {
    id: "q-m1-1", module: "m1", part: "core", type: "mcq", difficulty: "Senior",
    tags: ["SessionState", "Catalog", "SqlToRel"],
    prompt: "Why does SessionState::statement_to_plan walk the SQL AST with resolve_table_references BEFORE calling SqlToRel::statement_to_plan?",
    options: [
      "Because sqlparser-rs cannot parse table names inside CTEs without catalog metadata",
      "Because SchemaProvider::table() is async (may hit remote metastores), while SqlToRel binding is synchronous and reads from a local SessionContextProvider snapshot",
      "Because LogicalPlanBuilder requires tables to be sorted alphabetically before type coercion",
      "Because DataFusion caches every table's Parquet footers globally before parsing expressions"
    ],
    answer: 1,
    explanation: "In DataFusion's catalog hierarchy, SchemaProvider::table(&self, name) is the ONLY async method (supporting remote catalogs like Iceberg/Hive/Glue). statement_to_plan resolves all referenced tables asynchronously upfront (excluding CTEs), snapshots them into SessionContextProvider, and then invokes synchronous SqlToRel::statement_to_plan.",
    citation: "datafusion/core/src/execution/session_state.rs (statement_to_plan) & datafusion-catalog/src/schema.rs"
  },
  {
    id: "q-m1-2", module: "m1", part: "core", type: "mcq", difficulty: "Staff",
    tags: ["DefaultPhysicalPlanner", "Async", "Performance"],
    prompt: "How does DefaultPhysicalPlanner::create_initial_plan_inner translate a deep LogicalPlan tree into an ExecutionPlan without blowing the async future stack or serializing TableProvider::scan I/O?",
    options: [
      "It runs every recursive async call through Box::pin inside a single-threaded LocalSet",
      "It converts the LogicalPlan to Substrait protobuf first and spawns worker threads per node",
      "It DFS-flattens the LogicalPlan into a Vec<LogicalNode>, spawns leaf-up tasks bounded by planning_concurrency, and synchronizes multi-child parents via NodeState::TwoOrMoreChildren",
      "It defers all TableProvider::scan calls until ExecutionPlan::execute() is invoked"
    ],
    answer: 2,
    explanation: "Recursive async functions produce huge state machines (DataFusion enables large_futures = 'warn') and serialize async TableProvider::scan calls. Flattening the tree into Vec<LogicalNode> and scheduling leaf-up bounded by ExecutionOptions::planning_concurrency avoids recursion depth issues and parallelizes remote scan planning.",
    citation: "datafusion/core/src/physical_planner.rs (create_initial_plan_inner)"
  },
  {
    id: "q-m1-3", module: "m1", part: "core", type: "order", difficulty: "Senior",
    tags: ["Query Lifecycle", "Pipeline"],
    prompt: "Put DataFusion's end-to-end SQL query lifecycle stages in their exact execution order (first to last):",
    items: [
      "DFParserBuilder parses SQL text into a sqlparser Statement AST",
      "Async SchemaProvider::table() resolution builds SessionContextProvider for synchronous SqlToRel binding",
      "Analyzer runs ApplyFunctionRewrites, ResolveGroupingFunction, and TypeCoercion",
      "Optimizer runs fixed-point semantics-preserving LogicalPlan rewrites",
      "DefaultPhysicalPlanner DFS-flattens the plan and builds an initial ExecutionPlan",
      "PhysicalOptimizer runs ordered PhysicalOptimizerRules ending in SanityCheckPlan",
      "ExecutionPlan::execute(partition, TaskContext) synchronously returns a lazy SendableRecordBatchStream"
    ],
    explanation: "Each phase operates on a distinct IR and contract: AST → async table snapshot + sync LogicalPlan → Analyzer (may change types/semantics) → Optimizer (semantics-preserving fixed-point) → DefaultPhysicalPlanner → PhysicalOptimizer (ending in SanityCheckPlan) → synchronous execute() returning a lazy async stream.",
    citation: "datafusion/core/src/execution/session_state.rs"
  },
  {
    id: "q-m1-4", module: "m1", part: "core", type: "bug", difficulty: "Staff",
    tags: ["ExecutionPlan", "Async", "Tokio"],
    prompt: "A senior engineer implements a custom ExecutionPlan::execute() that opens a remote S3 connection before returning a stream. What is the architectural bug in this code?",
    code: `fn execute(&self, partition: usize, ctx: Arc<TaskContext>) -> Result<SendableRecordBatchStream> {
    let handle = tokio::runtime::Handle::current();
    let meta = handle.block_on(self.store.head(&self.path))?;
    Ok(Box::pin(MyStream::new(meta, self.schema.clone())))
}`,
    options: [
      "execute() should return a Vec<RecordBatch> instead of SendableRecordBatchStream",
      "execute() is synchronous and called inside an async Tokio runtime — calling block_on panics or starves the worker thread; async I/O must happen lazily inside poll_next() or a SpawnedTask",
      "TaskContext cannot be used to access ObjectStore inside ExecutionPlan::execute()",
      "MyStream must implement Unpin instead of being wrapped in Box::pin"
    ],
    answer: 1,
    explanation: "ExecutionPlan::execute() is intentionally synchronous and lazy: operators must do zero blocking I/O inside execute(). Calling Handle::block_on inside a Tokio worker thread panics ('Cannot start a runtime from within a runtime') or deadlocks worker pools. Defer async work to stream polling or a SpawnedTask.",
    citation: "datafusion/physical-plan/src/execution_plan.rs"
  },
  {
    id: "q-m1-5", module: "m1", part: "core", type: "mcq", difficulty: "Senior",
    tags: ["Crate Topology", "Modularity"],
    prompt: "Why does the separate crate `datafusion-session` exist in Layer 4 of DataFusion's workspace?",
    options: [
      "To hold the Tokio runtime and DiskManager implementations",
      "To break the cyclic dependency between catalog/datasource crates (which need session config during TableProvider::scan) and datafusion-core (which defines SessionState)",
      "To isolate sqlparser-rs behind a feature flag",
      "To provide Python PyO3 bindings for SessionContext"
    ],
    answer: 1,
    explanation: "datafusion-catalog and datafusion-datasource depend on a `Session` trait during TableProvider::scan, while datafusion-core depends on catalog and datasource to build SessionState. Extracting `Session` into datafusion-session keeps the workspace DAG strictly acyclic.",
    citation: "datafusion/session/Cargo.toml & datafusion/core/src/execution/session_state.rs"
  },
  {
    id: "q-m1-6", module: "m1", part: "core", type: "multi", difficulty: "Staff",
    tags: ["Analyzer", "Optimizer", "Invariants"],
    prompt: "Select ALL true statements distinguishing DataFusion's Analyzer from its logical Optimizer:",
    options: [
      "Analyzer runs ApplyFunctionRewrites before TypeCoercion so rewrites inspect original scalar/list types before casts alter them",
      "Analyzer rules are permitted to change expression types (e.g. TypeCoercion), whereas Optimizer rules must preserve logical schema and semantics",
      "Optimizer runs in a fixed-point loop up to max_passes, using Transformed::no / LogicalPlanSignature to detect convergence",
      "Analyzer runs after DefaultPhysicalPlanner to fix physical column indices"
    ],
    answer: [0, 1, 2],
    explanation: "Analyzer runs on LogicalPlan BEFORE logical optimization (never after physical planning). ApplyFunctionRewrites runs first so casts don't obscure original types, Analyzer enforces InvariantLevel::Executable, and Optimizer iterates semantics-preserving rules to a fixed point.",
    citation: "datafusion/optimizer/src/analyzer/mod.rs & datafusion/optimizer/src/optimizer.rs"
  },

  // ===================== MODULE 2: ExecutionPlan, PlanProperties & EquivalenceProperties =====================
  {
    id: "q-m2-1", module: "m2", part: "core", type: "mcq", difficulty: "Staff",
    tags: ["EnsureRequirements", "PhysicalOptimizer"],
    prompt: "Why did DataFusion merge EnforceDistribution and EnforceSorting into a single EnsureRequirements rule (Issue #21973)?",
    options: [
      "To reduce compile time by deleting one crate from the workspace",
      "Because running EnforceSorting's pushdown_sorts after EnforceDistribution was non-idempotent: SortExec.preserve_partitioning couples sorting with distribution and could violate distribution invariants set earlier",
      "Because DataFusion removed SortPreservingMergeExec in favor of single-threaded sorts",
      "Because Partitioning::Hash no longer participates in physical optimization"
    ],
    answer: 1,
    explanation: "SortExec carries preserve_partitioning, coupling ordering and distribution. When EnforceSorting pushed down or rewrote sorts after EnforceDistribution, it could break distribution invariants, making the composition non-idempotent. EnsureRequirements unifies top-down join-key reordering, bottom-up distribution+sorting, and follow-up passes into one idempotent rule.",
    citation: "datafusion/physical-optimizer/src/ensure_requirements/mod.rs"
  },
  {
    id: "q-m2-2", module: "m2", part: "core", type: "bug", difficulty: "Staff",
    tags: ["EquivalenceProperties", "AcrossPartitions", "SortPreservingMergeExec"],
    prompt: "A custom K-way merge ExecutionPlan merges 4 input partitions whose files each have a constant Hive partition column `day` (AcrossPartitions::Heterogeneous). Its compute_properties clones child.equivalence_properties() unchanged. What fails?",
    code: `let mut eq = input.equivalence_properties().clone();
// forgot to update per-partition constants!
PlanProperties::new(eq, Partitioning::UnknownPartitioning(1), EmissionType::Incremental, Boundedness::Bounded)`,
    options: [
      "Compilation fails because PlanProperties checks AcrossPartitions at type-check time",
      "Downstream EnsureRequirements still believes `day` is constant across the merged stream, allowing it to illegally elide a SortExec or GROUP BY key on `day` — the operator MUST call eq.clear_per_partition_constants()",
      "The merge operator will panic in SanityCheckPlan with an Unbounded error",
      "Nothing fails because AcrossPartitions::Heterogeneous is automatically stripped by Partitioning::UnknownPartitioning(1)"
    ],
    answer: 1,
    explanation: "AcrossPartitions::Heterogeneous means a column is constant WITHIN each partition (e.g., file 0 has day='2026-01-01', file 1 has day='2026-01-02'), NOT uniform across all partitions. Merging partitions invalidates heterogeneous constants (only Uniform constants survive). Both SortPreservingMergeExec and NetworkShuffleExec explicitly call eq_properties.clear_per_partition_constants().",
    citation: "datafusion/physical-plan/src/sorts/sort_preserving_merge.rs & datafusion-physical-expr/src/equivalence/"
  },
  {
    id: "q-m2-3", module: "m2", part: "core", type: "bug", difficulty: "Senior",
    tags: ["ExecutionPlan", "OrderingRequirements"],
    prompt: "Spot the classic bug in this helper checking whether an ExecutionPlan requires any input ordering:",
    code: `fn needs_sorted_input(plan: &dyn ExecutionPlan) -> bool {
    !plan.required_input_ordering().is_empty()
}`,
    options: [
      "required_input_ordering() returns a Result that must be unwrapped",
      "required_input_ordering() returns Vec<Option<OrderingRequirements>> with one entry per child, so !is_empty() is true for EVERY non-leaf operator even when all entries are None!",
      "required_input_ordering() only reports global ordering, never local partition ordering",
      "required_input_ordering() panics on leaf plans"
    ],
    answer: 1,
    explanation: "ExecutionPlan::required_input_ordering() returns a Vec of length children().len() where each element is Option<OrderingRequirements>. Checking !is_empty() returns true for FilterExec, ProjectionExec, etc.! You must check `.iter().any(Option::is_some)`.",
    citation: "datafusion/physical-plan/src/execution_plan.rs"
  },
  {
    id: "q-m2-4", module: "m2", part: "core", type: "trace", difficulty: "Staff",
    tags: ["Partitioning", "Distribution", "EquivalenceGroup"],
    prompt: "A child outputs Partitioning::Hash([a], 8) and its EquivalenceProperties record `a = b` (from an earlier equijoin). A parent AggregateExec groups by (b, c) and requests Distribution::HashPartitioned([b, c]) with allow_subset = true. What does Partitioning::satisfaction return?",
    options: [
      "NotSatisfied — column names `a` and `b` differ",
      "NotSatisfied — grouping requires both `b` and `c` in the hash key",
      "Subset (Satisfied!) — eq_group normalizes `b` to `a`, and hashing on subset [a] guarantees all rows with identical (b, c) already co-locate in the same partition",
      "Exact — because 8 partitions is a power of two"
    ],
    answer: 2,
    explanation: "Partitioning::satisfaction normalizes expressions via EquivalenceGroup (mapping `b` to canonical representative `a`) and, when allow_subset = true, recognizes that Hash([a], 8) satisfies HashPartitioned([a, c]) as PartitioningSatisfaction::Subset. (For joins, DataFusion requires exact key tuples to avoid data skew.)",
    citation: "datafusion/physical-expr/src/partitioning.rs (Partitioning::satisfaction)"
  },
  {
    id: "q-m2-5", module: "m2", part: "core", type: "order", difficulty: "Staff",
    tags: ["EnsureRequirements", "Optimizer Phases"],
    prompt: "Order the phases of EnsureRequirements in datafusion-physical-optimizer from first to last:",
    items: [
      "Top-down adjust_input_keys_ordering (reorders join keys to match existing child partitionings/orderings)",
      "Bottom-up ensure_distribution (inserts RepartitionExec / CoalescePartitionsExec / SPM and calls repartitioned())",
      "Bottom-up ensure_sorting (inserts SortExec only where EquivalenceProperties fail, with distribution-aware preserve_partitioning)",
      "Follow-up parallelize_sorts & replace_with_order_preserving_variants",
      "Follow-up pushdown_sorts (distribution-aware) & replace_with_partial_sort"
    ],
    explanation: "EnsureRequirements runs top-down join-key alignment first, then bottom-up distribution BEFORE sorting (so sorting sees final partitioning), then follow-up optimizations (parallelizing sorts, order-preserving exchanges, distribution-aware sort pushdown, and PartialSortExec).",
    citation: "datafusion/physical-optimizer/src/ensure_requirements/mod.rs"
  },
  {
    id: "q-m2-6", module: "m2", part: "core", type: "multi", difficulty: "Staff",
    tags: ["EquivalenceProperties", "PlanProperties", "RangePartitioning"],
    prompt: "Select ALL true statements about PlanProperties and EquivalenceProperties in DataFusion:",
    options: [
      "Widening CastExprs (check_bigger_cast) preserve ordering in EquivalenceProperties, whereas narrowing casts do not because collapsing distinct values can break sort order",
      "Partitioning::Range declares N split points for N+1 lower-inclusive, upper-exclusive partitions and is NOT validated at runtime",
      "Setting maintains_input_order() to true when an operator actually reorders rows is caught automatically by SanityCheckPlan",
      "EvaluationType::Eager identifies exchange operators (RepartitionExec, CoalescePartitionsExec, SortPreservingMergeExec) via need_data_exchange(plan)"
    ],
    answer: [0, 1, 3],
    explanation: "maintains_input_order() is an UNCHECKED correctness contract — SanityCheckPlan trusts operator declarations and cannot detect an operator whose runtime stream secretly reorders batches! The other three statements are exact codebase facts.",
    citation: "datafusion/physical-plan/src/execution_plan.rs & datafusion/physical-expr/src/"
  },

  // ===================== MODULE 3: Vectorized Streaming, Tokio & Backpressure =====================
  {
    id: "q-m3-1", module: "m3", part: "core", type: "mcq", difficulty: "Principal",
    tags: ["RepartitionExec", "Deadlock", "distributor_channels"],
    prompt: "Why does RepartitionExec use custom `distributor_channels` (unbounded per-partition queues + global Gate) instead of standard bounded `tokio::sync::mpsc::channel(k)` per output partition?",
    options: [
      "tokio::sync::mpsc is not Send + Sync across Tokio work-stealing threads",
      "In an N→M hash shuffle, if output partition P0 fills while a downstream consumer (e.g. SortPreservingMergeExec) is blocked polling P1 from the same input task, bounded per-partition channels DEADLOCK; the global Gate only blocks senders when ALL open output channels are non-empty",
      "Bounded Tokio channels cannot transfer Arrow RecordBatch Arcs without deep-copying",
      "distributor_channels completely eliminates the need for MemoryPool accounting in RepartitionExec"
    ],
    answer: 1,
    explanation: "Classic parallel shuffle deadlock: one skewed/unpolled output channel stalls the producer task, starving sibling output channels that the consumer is actually polling. distributor_channels keeps per-partition queues unbounded and only pauses producers when empty_channels == 0 (ALL open channels have data), while bounding memory via SharedMemoryReservation + SpillPoolWriter!",
    citation: "datafusion/physical-plan/src/repartition/distributor_channels.rs"
  },
  {
    id: "q-m3-2", module: "m3", part: "core", type: "mcq", difficulty: "Senior",
    tags: ["PhysicalExpr", "evaluate_selection", "Correctness"],
    prompt: "Why must PhysicalExpr::evaluate_selection(batch, selection) return an empty array WITHOUT calling evaluate(batch) when `selection` is all-false?",
    options: [
      "Arrow RecordBatch panics if passed to evaluate() with a boolean mask",
      "Not just for speed — it prevents fallible expressions (like division by zero or invalid casts guarded by a CASE/WHERE predicate) from raising runtime errors on filtered-out rows",
      "Because all-false BooleanArrays cannot be downcast in arrow-rs",
      "Because ScalarValue::Null cannot be broadcast to 0 rows"
    ],
    answer: 1,
    explanation: "Short-circuiting all-false selections is a semantic correctness requirement for guarded fallible expressions (e.g. CASE WHEN x != 0 THEN 1/x END). Calling evaluate() on the unfiltered batch would evaluate 1/0 on rows where x == 0.",
    citation: "datafusion/physical-expr-common/src/physical_expr.rs (evaluate_selection)"
  },
  {
    id: "q-m3-3", module: "m3", part: "core", type: "mcq", difficulty: "Staff",
    tags: ["Tokio", "Runtime Isolation", "Production"],
    prompt: "Why do DataFusion's architecture docs recommend isolating CPU-bound query execution and network/S3 I/O onto two separate Tokio runtimes in production?",
    options: [
      "Because ObjectStore does not compile on multi-threaded Tokio runtimes",
      "Because CPU-heavy vectorized Parquet decoding/filtering on the same runtime starves network event-loop polling, delaying TCP packet processing and causing flow-control throttling",
      "Because DataFusion operators use std::thread::sleep internally",
      "Because CooperativeExec only works on single-threaded runtimes"
    ],
    answer: 1,
    explanation: "DataFusion deliberately runs CPU work directly on Tokio worker threads (not spawn_blocking) for cache locality and async composition. Under high query concurrency, CPU bursts delay socket polling on the same runtime, hurting S3/gRPC latency and TCP throughput. Isolating CPU and I/O runtimes prevents starvation.",
    citation: "datafusion/core/src/lib.rs & datafusion-examples/examples/thread_pools.rs"
  },
  {
    id: "q-m3-4", module: "m3", part: "core", type: "bug", difficulty: "Senior",
    tags: ["SpawnedTask", "Cancellation", "Clippy"],
    prompt: "Why does DataFusion's Clippy configuration forbid calling `tokio::task::spawn` directly inside operators, requiring `SpawnedTask::spawn` or `RecordBatchReceiverStreamBuilder` instead?",
    code: `// Clippy ERROR: disallowed method tokio::task::spawn
let handle = tokio::task::spawn(async move {
    while let Some(batch) = input.next().await { ... }
});`,
    options: [
      "tokio::task::spawn allocates on the global system allocator instead of MemoryPool",
      "Dropping a raw tokio::task::JoinHandle detaches the background task (leaking CPU/memory after query cancellation or LIMIT), whereas SpawnedTask aborts the handle in Drop and join_unwind() propagates panics",
      "tokio::task::spawn cannot return Result<RecordBatch>",
      "SpawnedTask automatically migrates tasks to a separate I/O thread pool"
    ],
    answer: 1,
    explanation: "In Tokio, dropping a JoinHandle detaches the task — it keeps running until EOF even after a client disconnects or LIMIT finishes! SpawnedTask<R> calls inner.abort() in Drop, guaranteeing cancel-on-drop semantics.",
    citation: "datafusion/common-runtime/src/common.rs (SpawnedTask)"
  },
  {
    id: "q-m3-5", module: "m3", part: "core", type: "multi", difficulty: "Staff",
    tags: ["CoalesceBatchesExec", "CooperativeExec", "SortPreservingMergeExec"],
    prompt: "Select ALL true statements about execution operators in DataFusion 53.1:",
    options: [
      "CoalesceBatchesExec is deprecated (since 52.0.0); FilterExec, HashJoinExec, RepartitionExec, and SortMergeJoinExec now embed BatchCoalescer / LimitedBatchCoalescer inline",
      "EnsureCooperative inserts CooperativeExec above leaf/exchange plans with SchedulingType::NonCooperative to enforce Tokio coop yielding and responsive cancellation",
      "SortPreservingMergeExec defaults to enable_round_robin_repartition = true, which is faster for balanced consumption but NOT stable with respect to input partition order on ties",
      "A spawn_blocking task wrapped in SpawnedTask is instantaneously killed mid-instruction when the stream is dropped"
    ],
    answer: [0, 1, 2],
    explanation: "spawn_blocking threads that have already started CANNOT be forcibly aborted on Drop in Rust/Tokio — they must periodically check channel send errors (`tx.blocking_send(...).is_err()`) to exit cleanly. The first three statements are exact facts from 53.1.",
    citation: "datafusion/physical-plan/src/{coalesce_batches.rs, coop.rs, sorts/sort_preserving_merge.rs, stream.rs}"
  },
  {
    id: "q-m3-6", module: "m3", part: "core", type: "mcq", difficulty: "Staff",
    tags: ["RepartitionExec", "Spilling", "Lock Ordering"],
    prompt: "How does RepartitionExec bound memory usage while keeping per-partition distributor_channels unbounded, and how does it avoid lock-inversion deadlocks?",
    options: [
      "It drops batches when memory exceeds 64 MiB and acquires Gate lock before Channel lock",
      "It reserves memory via SharedMemoryReservation::try_grow; on Err it spills to SpillPoolWriter and enqueues a RepartitionBatch::Spilled marker for strict FIFO reading, and ALWAYS acquires Channel lock before Gate lock",
      "It converts RecordBatches to Parquet files on every hash split",
      "It blocks inside malloc() using a custom Rust GlobalAllocator"
    ],
    answer: 1,
    explanation: "RepartitionExec combines inline SharedCoalescer + SharedMemoryReservation::try_grow + SpillPoolWriter FIFO markers (`RepartitionBatch::Memory` vs `RepartitionBatch::Spilled`). And distributor_channels enforces a strict lock ordering invariant: always lock Channel before Gate.",
    citation: "datafusion/physical-plan/src/repartition/{mod.rs, distributor_channels.rs}"
  },

  // ===================== MODULE 4: Physical Operators, Memory & Spilling =====================
  {
    id: "q-m4-1", module: "m4", part: "core", type: "mcq", difficulty: "Principal",
    tags: ["Hash Seeds", "RepartitionExec", "HashJoinExec", "AggregateExec"],
    prompt: "Why do RepartitionExec, AggregateExec, and HashJoinExec intentionally hard-code DIFFERENT hash seeds (`REPARTITION_RANDOM_STATE`, `AGGREGATION_HASH_SEED`, `HASH_JOIN_SEED`)?",
    options: [
      "To prevent cryptographic hash-flooding DoS attacks from untrusted SQL strings",
      "If they shared a seed, hash-repartitioning by hash(k) % P would send only keys with identical low hash bits to each partition, causing severe bucket clustering and probe collisions in downstream hashbrown tables",
      "Because Arrow's hash_utils requires a distinct seed per thread ID",
      "To make hash values non-deterministic across query runs"
    ],
    answer: 1,
    explanation: "When partition `i` only receives keys with `hash(k) % P == i`, reusing the exact same hash function inside that partition's local hash table collapses the entropy of the low `log2(P)` bits — causing massive collision chains in power-of-2 hash tables! Distinct seeds completely decouple shuffle routing from local bucket indexing.",
    citation: "datafusion/physical-plan/src/{repartition/mod.rs, aggregates/row_hash.rs, joins/hash_join/exec.rs}"
  },
  {
    id: "q-m4-2", module: "m4", part: "core", type: "multi", difficulty: "Staff",
    tags: ["Spilling", "MemoryPool"],
    prompt: "Select ALL physical operators that support out-of-core disk spilling (via SpillManager / SpillPool) in DataFusion 53.1:",
    options: [
      "SortExec (ExternalSorter + MultiLevelMergeBuilder)",
      "AggregateExec in Final / Single modes (sorted spill + merge-aggregation)",
      "HashJoinExec (build-side grace hash spill)",
      "SortMergeJoinExec (buffered matching key-groups) & NestedLoopJoinExec (multi-pass ReplayableStreamSource)",
      "RepartitionExec (SpillPoolWriter FIFO markers)",
      "WindowAggExec"
    ],
    answer: [0, 1, 3, 4],
    explanation: "SortExec, AggregateExec (Final/Single; Partial emits early), SortMergeJoinExec, NestedLoopJoinExec, and RepartitionExec all spill. HashJoinExec, CrossJoinExec, SymmetricHashJoinExec (which prunes via intervals), and WindowAggExec do NOT spill in DataFusion 53.1.",
    citation: "datafusion/physical-plan/src/{sorts, aggregates, joins, repartition, windows}"
  },
  {
    id: "q-m4-3", module: "m4", part: "core", type: "trace", difficulty: "Staff",
    tags: ["FairSpillPool", "MemoryPool", "Tuning"],
    prompt: "A service configures FairSpillPool with 4 GiB total. An unspillable HashJoinExec build side holds 1 GiB. You increase `target_partitions` from 4 to 16 for a spilling SortExec (1 spillable reservation per partition). What happens to each SortExec partition's spill cap?",
    options: [
      "It stays 768 MiB because FairSpillPool dynamically steals idle quota from other partitions",
      "It drops from 768 MiB ((4-1)/4) to 192 MiB ((4-1)/16), causing 4x earlier disk spilling — even if 15 partitions are currently empty!",
      "It drops to 256 MiB (4 GiB / 16) because FairSpillPool ignores unspillable consumers",
      "SortExec refuses to run and returns ResourcesExhausted immediately"
    ],
    answer: 1,
    explanation: "FairSpillPool caps each spillable MemoryReservation at `(pool_size - unspillable) / num_spill`. With 1 GiB taken by the unspillable join, 3 GiB remains: divided by 4 = 768 MiB vs. divided by 16 = 192 MiB. Increasing target_partitions shrinks per-partition quota and triggers spurious early spills when partitions are skewed or staggered!",
    citation: "datafusion/execution/src/memory_pool/pool.rs (FairSpillPool)"
  },
  {
    id: "q-m4-4", module: "m4", part: "core", type: "mcq", difficulty: "Senior",
    tags: ["AggregateExec", "GroupsAccumulator", "SkipAggregationProbe"],
    prompt: "In `AggregateExec`, how do `GroupsAccumulator` and `SkipAggregationProbe` accelerate high-cardinality `GROUP BY` queries?",
    options: [
      "GroupsAccumulator allocates one Box<dyn Accumulator> per group on a bump allocator; SkipAggregationProbe drops duplicate rows",
      "GroupsAccumulator stores state for ALL groups in contiguous columnar Vecs indexed by dense group_index (zero per-group heap allocs); SkipAggregationProbe detects near-unique Partial inputs and bypasses hashing altogether to emit single-row partial states directly",
      "GroupsAccumulator spills every batch to disk immediately; SkipAggregationProbe switches to SortMergeJoinExec",
      "GroupsAccumulator runs only on single-partition inputs; SkipAggregationProbe disables Final aggregation"
    ],
    answer: 1,
    explanation: "GroupValues interns keys to dense `0..G-1` indices and a single GroupsAccumulator holds columnar vectors indexed by `group_index` (2–3x faster than per-group Box<dyn Accumulator>). When Partial aggregation probes high cardinality (`num_groups / input_rows >= threshold`) and accumulators implement `supports_convert_to_state()`, SkipAggregationProbe skips local hashing completely.",
    citation: "datafusion/physical-plan/src/aggregates/row_hash.rs & datafusion/expr-common/src/groups_accumulator.rs"
  },
  {
    id: "q-m4-5", module: "m4", part: "core", type: "mcq", difficulty: "Staff",
    tags: ["HashJoinExec", "SortMergeJoinExec", "ArrayMap"],
    prompt: "Which statement accurately describes specialized fast paths inside DataFusion's join operators?",
    options: [
      "HashJoinExec upgrades single dense integer join keys to a Perfect Hash Join ArrayMap (O(1) direct indexing), and SortMergeJoinExec uses BitwiseSortMergeJoinStream (per-batch matched bitset, no pair materialization) for Semi/Anti/Mark joins",
      "HashJoinExec automatically falls back to NestedLoopJoinExec when the build side exceeds MemoryPool",
      "CollectLeft HashJoinExec builds one independent copy of the left hash table per probe partition",
      "SymmetricHashJoinExec spills both hash tables to disk whenever timestamps are unsorted"
    ],
    answer: 0,
    explanation: "HashJoinExec uses `try_create_array_map` for dense single-integer build keys and shares ONE `JoinLeftData` across probe partitions via `OnceAsync`. SortMergeJoinExec separates `MaterializingSortMergeJoinStream` (Inner/Outer) from `BitwiseSortMergeJoinStream` (Semi/Anti/Mark). SymmetricHashJoinExec prunes via `ExprIntervalGraph` instead of spilling.",
    citation: "datafusion/physical-plan/src/joins/{hash_join/array_map.rs, sort_merge_join/}"
  },
  {
    id: "q-m4-6", module: "m4", part: "core", type: "bug", difficulty: "Staff",
    tags: ["StringView", "SpillManager", "Memory"],
    prompt: "A query filters 99% of rows from a Parquet table with `Utf8View` (`StringViewArray`) columns and feeds the tiny surviving batches into `SortExec`. Why would naive Arrow `get_array_memory_size()` without GC cause `MultiLevelMergeBuilder` to miscompute merge fan-in or waste disk?",
    code: `// Filtered StringViewArray: 80 rows kept out of 8,192
// Backing variadic data buffers still hold all 8,192 strings (~16 MiB)!`,
    options: [
      "Utf8View arrays cannot be serialized in Arrow IPC stream format",
      "Sliced/filtered StringViewArrays retain references to their full uncompacted variadic backing buffers; SpillManager must run gc_view_arrays before measuring max_record_batch_memory and spilling",
      "StringViewArray uses UTF-16 encoding that doubles size on disk",
      "Arrow IPC automatically gzips StringViewArray into 1 byte"
    ],
    answer: 1,
    explanation: "Arrow's StringView/BinaryView store inline prefixes + offsets into shared variadic buffers. Filtering or slicing doesn't shrink those backing buffers until `.gc()` compacts them! SpillManager runs `gc_view_arrays` before measuring `max_record_batch_memory` and writing IPC spills — and you'll see the exact same issue on gRPC wire sends in Module 10 (`garbage_collect_arrays`).",
    citation: "datafusion/physical-plan/src/spill/spill_manager.rs"
  },

  // ===================== MODULE 5: Storage, Parquet Pruning & Dynamic Filters =====================
  {
    id: "q-m5-1", module: "m5", part: "core", type: "mcq", difficulty: "Staff",
    tags: ["PruningPredicate", "NULL Semantics", "Parquet"],
    prompt: "In `PruningPredicate`, a rewritten row-group min/max expression evaluates to `NULL` (for example because the Parquet file lacks min/max statistics for that column). What MUST DataFusion do with that row group, and why?",
    options: [
      "PRUNE it, because SQL WHERE clauses drop NULL rows",
      "KEEP it, because PruningPredicate inverts SQL NULL semantics: it returns false (prune) ONLY when it is mathematically impossible for any row in the container to evaluate to true — both true and NULL mean KEEP",
      "Abort the query with a ParquetMetadataError",
      "Treat NULL as 0 and compare against the literal"
    ],
    answer: 1,
    explanation: "This tri-state NULL inversion is one of the most important correctness invariants in analytical pruning engines. Missing/unknown stats produce NULL; pruning on NULL would silently drop matching data! PruningPredicate ONLY prunes on proven `false`.",
    citation: "datafusion/pruning/src/pruning_predicate.rs"
  },
  {
    id: "q-m5-2", module: "m5", part: "core", type: "order", difficulty: "Senior",
    tags: ["Parquet", "Pruning Funnel", "Late Materialization"],
    prompt: "Order DataFusion's 5-layer Parquet pruning & filtering funnel from coarsest (earliest) to finest (latest):",
    items: [
      "FilePruner prunes entire PartitionedFiles using file statistics and Hive partition values",
      "RowGroupAccessPlanFilter prunes row groups via FileRange, min/max PruningPredicate, and Bloom filters (classifying Skip / Scan / fully_matched)",
      "PagePruningAccessPlanFilter evaluates ColumnIndex/OffsetIndex to build page-skipping RowSelections",
      "Parquet RowFilter evaluates FilterCandidates (ordered by smallest compressed column bytes) via late materialization before decoding projected columns",
      "Residual FilterExec evaluates predicates Parquet could not absorb (e.g. whole-struct refs, virtual columns, Inexact pushdowns)"
    ],
    explanation: "Each layer shrinks I/O and CPU before the next layer decodes data: File → Row Group (+ Bloom + fully_matched) → Data Page Index → Late-Materialization RowFilter → Residual FilterExec.",
    citation: "datafusion/datasource-parquet/src/{row_group_filter.rs, page_filter.rs, row_filter.rs}"
  },
  {
    id: "q-m5-3", module: "m5", part: "core", type: "mcq", difficulty: "Staff",
    tags: ["DynamicFilterPhysicalExpr", "PhysicalOptimizer"],
    prompt: "Why does DataFusion's PhysicalOptimizer run `FilterPushdown` TWICE — once early (rule #5) and a second time (`FilterPushdown::new_post_optimization()`, rule #20) right before `SanityCheckPlan`?",
    options: [
      "Because the first pass only handles `=` predicates and the second handles `<` / `>`",
      "Pass 1 pushes static filters early so EnsureRequirements and JoinSelection see pruned plans; Pass 2 pushes DynamicFilterPhysicalExprs AFTER all structural plan rewrites finish so cloning/rewriting operators cannot sever the live Arc<RwLock<Inner>> link between producer and scan",
      "Because ParquetSource only exists after EnsureCooperative runs",
      "To fix a fixed-point convergence bug in ProjectionPushdown"
    ],
    answer: 1,
    explanation: "Dynamic filters rely on pointer-shared `Arc<RwLock<Inner>>` state between a runtime producer (HashJoinExec / SortExec TopK) and a leaf ParquetSource. Pushing them before JoinSelection or EnsureRequirements would risk subsequent rewrites cloning or replacing one side and breaking the shared reference!",
    citation: "datafusion/physical-optimizer/src/optimizer.rs & datafusion/physical-expr/src/expressions/dynamic_filters/mod.rs"
  },
  {
    id: "q-m5-4", module: "m5", part: "core", type: "mcq", difficulty: "Senior",
    tags: ["Parquet", "ParquetAccessPlan", "fully_matched"],
    prompt: "What are the TWO optimizations unlocked when `RowGroupAccessPlanFilter` classifies a Parquet row group as `fully_matched`?",
    options: [
      "It skips decompressing Parquet pages and returns metadata directly",
      "It skips row-level filter evaluation for that row group AND enables early row-group LIMIT pruning (counting the row group's exact row count toward the query limit)",
      "It converts the row group to an Arrow IPC file and caches it in DiskManager",
      "It broadcasts the row group to all workers automatically"
    ],
    answer: 1,
    explanation: "If `min >= 100` for `WHERE x >= 100` (and null_count == 0), every single row in the row group is mathematically guaranteed to match! Marking it `fully_matched` skips decoding/evaluating the row filter AND lets Parquet safely count its rows toward a pushed-down LIMIT to skip all subsequent row groups.",
    citation: "datafusion/datasource-parquet/src/row_group_filter.rs"
  },
  {
    id: "q-m5-5", module: "m5", part: "core", type: "mcq", difficulty: "Staff",
    tags: ["RowFilter", "Late Materialization"],
    prompt: "When DataFusion compiles multiple pushed-down conjunctions (`p1 AND p2 AND p3`) into Parquet `RowFilter` `ArrowPredicate`s, in what order does it evaluate them?",
    options: [
      "Strict left-to-right SQL text order",
      "Sorted by total compressed byte size of each predicate's referenced columns (smallest / cheapest to read & decode first) so early RowSelection masks skip reading larger columns",
      "Alphabetically by column name",
      "In parallel across separate Tokio tasks per predicate, then bitwise-ANDed"
    ],
    answer: 1,
    explanation: "In `row_filter.rs`, `FilterCandidate`s are ordered by the total compressed byte size of their referenced columns. Evaluating a tiny Int32/dictionary column first yields a sparse `RowSelection` that avoids I/O and decoding on wide Utf8/binary predicate columns and final projected columns.",
    citation: "datafusion/datasource-parquet/src/row_filter.rs"
  },
  {
    id: "q-m5-6", module: "m5", part: "core", type: "multi", difficulty: "Staff",
    tags: ["Morselizer", "PhysicalExprAdapter", "FileRange"],
    prompt: "Select ALL true statements about DataFusion's storage and I/O pipeline:",
    options: [
      "FileGroupPartitioner splits large Parquet files by byte FileRange across FileGroups so a single large file is scanned in parallel across cores",
      "PhysicalExprAdapter rewrites table-level predicates onto each file's physical schema, substituting Hive partition columns with literals and filling missing evolved columns with NULL/defaults",
      "Experimental Morselizer / MorselPlanner explicitly separates synchronous CPU metadata/pruning planning from asynchronous I/O futures",
      "Whole-struct column references and ParquetVirtualColumns are supported as Parquet RowFilter FilterCandidates"
    ],
    answer: [0, 1, 2],
    explanation: "Struct leaf access (`get_field(s, 'a')`) IS supported in RowFilter, but whole-struct references and `ParquetVirtualColumn`s are NOT supported as FilterCandidates and remain in residual FilterExec.",
    citation: "datafusion/datasource/src/morsel/mod.rs, datafusion/physical-expr-adapter/, datafusion/datasource-parquet/src/row_filter.rs"
  },

  // ===================== MODULE 6: Extension APIs, Invariants & Discussions =====================
  {
    id: "q-m6-1", module: "m6", part: "core", type: "bug", difficulty: "Senior",
    tags: ["TableProvider", "Filter Pushdown", "Correctness"],
    prompt: "You implement a custom `TableProvider` backed by a Bloom-filter index that prunes non-matching shards (possible false positives, zero false negatives). Spot the silent data-corruption bug:",
    code: `fn supports_filters_pushdown(&self, filters: &[&Expr]) -> Result<Vec<TableProviderFilterPushDown>> {
    Ok(filters.iter().map(|_| TableProviderFilterPushDown::Exact).collect())
}`,
    options: [
      "Bloom filters must return TableProviderFilterPushDown::Unsupported",
      "Returning Exact tells DataFusion's PushDownFilter optimizer to DELETE the parent FilterExec — because Bloom filters have false positives, unmatching rows leak into query results! It MUST return Inexact.",
      "supports_filters_pushdown must return filters in reverse order",
      "Exact is only allowed for Parquet tables"
    ],
    answer: 1,
    explanation: "TableProviderFilterPushDown::Exact promises that the scan will NEVER emit a row failing the predicate, so DataFusion removes FilterExec. Coarse indexes (Bloom, min/max, inverted shards with false positives) MUST return `Inexact` so DataFusion keeps FilterExec above the scan as a correctness safeguard.",
    citation: "datafusion/catalog/src/table.rs & datafusion/optimizer/src/push_down_filter.rs"
  },
  {
    id: "q-m6-2", module: "m6", part: "core", type: "mcq", difficulty: "Staff",
    tags: ["GitHub Discussions", "ExecutionPlan Reuse", "Prepared Statements"],
    prompt: "According to the apache/datafusion GitHub Discussion on reusing physical plans for prepared statements (avoiding 100–200ms re-planning overhead), what are the TWO architectural blockers preventing concurrent reuse of one `Arc<dyn ExecutionPlan>`?",
    options: [
      "Arrow RecordBatch is not Sync, and Tokio cannot clone Arcs",
      "Metrics are currently stored inside physical plan nodes (causing contention/bleeding across concurrent runs), and PhysicalExpr lacks physical parameter placeholders for runtime substitution in execute()",
      "LogicalPlan cannot hold SQL parameters, and ParquetSource deletes files after reading",
      "SessionContext locks the entire plan behind a global Mutex during execution"
    ],
    answer: 1,
    explanation: "Storing `ExecutionPlanMetricsSet` inside each ExecutionPlan struct couples plan definition with per-execution mutable runtime state! Moving metric storage into `TaskContext` and adding physical placeholders to `PhysicalExpr` are the two proposed unlocks.",
    citation: "apache/datafusion GitHub Discussions (Reusing Physical Plans & Physical Placeholders)"
  },
  {
    id: "q-m6-3", module: "m6", part: "core", type: "mcq", difficulty: "Senior",
    tags: ["Invariants", "Schema"],
    prompt: "According to `docs/source/contributor-guide/specification/invariants.md`, how do logical and physical column identifiers differ, and what happens if a physical function's output Array disagrees with its declared DataType?",
    options: [
      "Both planes require (relation, name) tuples; physical mismatches are auto-cast at runtime",
      "Logical fields have unique (relation, name) tuples; physical columns drop relation qualifiers and use (name, column_index). Physical schema mismatches are allowed to panic! on Arrow downcast because runtime validation on every batch is too expensive",
      "Physical columns are identified solely by UUID; mismatches return NULL",
      "Logical optimizers may freely widen column DataTypes without updating DFSchema"
    ],
    answer: 1,
    explanation: "DataFusion's Arrow-native execution downcasts `Array::as_any()` based on declared schema. `plan(logical).schema === strip_relation(logical.schema)`, optimizers must preserve schema, and physical operators may legitimately `panic!` if upstream violates the physical schema contract.",
    citation: "docs/source/contributor-guide/specification/invariants.md"
  },
  {
    id: "q-m6-4", module: "m6", part: "core", type: "mcq", difficulty: "Staff",
    tags: ["UserDefinedLogicalNodeCore", "ExtensionPlanner"],
    prompt: "Why should you implement `UserDefinedLogicalNodeCore` instead of raw `UserDefinedLogicalNode`, and what is its default behavior for predicate pushdown?",
    options: [
      "UserDefinedLogicalNodeCore automatically generates a PhysicalExtensionCodec; it pushes all predicates through by default",
      "UserDefinedLogicalNodeCore auto-implements dyn Hash/Eq/Ord/as_any boilerplate, and SAFELY defaults prevent_predicate_push_down_columns() to ALL columns so PushDownFilter will not illegally push filters past an opaque custom operator unless you opt in",
      "UserDefinedLogicalNodeCore runs inside the SQL parser before SqlToRel",
      "It bypasses Optimizer schema validation"
    ],
    answer: 1,
    explanation: "Safe-by-default extensibility: `UserDefinedLogicalNodeCore` prevents `PushDownFilter` from pushing predicates past your custom node until you explicitly declare which columns are safe to push down.",
    citation: "datafusion/expr/src/logical_plan/extension.rs"
  },
  {
    id: "q-m6-5", module: "m6", part: "core", type: "bug", difficulty: "Staff",
    tags: ["OptimizerRule", "Fixed-Point"],
    prompt: "A custom `OptimizerRule` causes query planning latency to spike 3x (running `max_passes` iterations every time). What is the bug?",
    code: `fn rewrite(&self, plan: LogicalPlan, _config: &dyn OptimizerConfig) -> Result<Transformed<LogicalPlan>> {
    let rewritten = self.maybe_rewrite(plan)?; // returns original plan unchanged when pattern misses
    Ok(Transformed::yes(rewritten))
}`,
    options: [
      "OptimizerRule must mutate LogicalPlan via &mut instead of returning Transformed",
      "Returning Transformed::yes even when the plan was unchanged tricks Optimizer::optimize into thinking progress occurred, preventing early fixed-point convergence and burning all max_passes",
      "OptimizerRule must call plan.check_invariants() manually",
      "maybe_rewrite must return an ExecutionPlan"
    ],
    answer: 1,
    explanation: "DataFusion's `Optimizer::optimize` loops up to `max_passes` until a full pass reports `Transformed::no` (or signature repeats). Always return `Transformed::no(plan)` when no rewrite occurred!",
    citation: "datafusion/optimizer/src/optimizer.rs"
  },
  {
    id: "q-m6-6", module: "m6", part: "core", type: "multi", difficulty: "Staff",
    tags: ["GitHub Discussions", "WindowAggExec", "External Kernels", "reset_state"],
    prompt: "Select ALL accurate statements about DataFusion extensibility and active GitHub Discussions:",
    options: [
      "Custom ExecutionPlans with interior mutable state (caches, dynamic filters) must implement reset_state() so recursive CTE re-execution does not observe stale state",
      "Integrating external compute engines like libcudf or Velox can be coarse (one ExecutionPlan wrapping an entire subplan) or granular (custom PhysicalPlanner emitting per-operator external nodes)",
      "The WindowAggExec partition-at-a-time streaming discussion highlights an Arrow memory dilemma: zero-copy slicing across partition boundaries retains parent buffers (proportional logical reservation vs deep copy)",
      "DataFusion recommends forking datafusion-physical-plan whenever you need a custom join operator"
    ],
    answer: [0, 1, 2],
    explanation: "DataFusion strongly discourages forking (architecture.md) in favor of trait extensions (`ExecutionPlan`, `PhysicalOptimizerRule`, `ExtensionPlanner`). The first three statements reflect exact code contracts and active maintainer discussions.",
    citation: "docs/source/contributor-guide/architecture.md & apache/datafusion Discussions"
  },

  // ===================== MODULE 7: Distributed Philosophy & Concepts =====================
  {
    id: "q-m7-1", module: "m7", part: "dist", type: "mcq", difficulty: "Senior",
    tags: ["Ballista vs DF-Dist", "Architecture"],
    prompt: "What is the primary architectural trade-off separating `datafusion-distributed` from Apache DataFusion Ballista (discussed in docs and ASF Donation Issue #784)?",
    options: [
      "Ballista is written in Java while datafusion-distributed is written in Rust",
      "datafusion-distributed is an embeddable library targeting low-latency interactive analytics via pipelined in-memory gRPC Flight streaming (whole-query retry on mid-query failure), whereas Ballista is a standalone batch engine with materialized disk shuffles and task-level recovery",
      "datafusion-distributed replaces DataFusion's SQL parser and logical optimizer, whereas Ballista only touches the physical plan",
      "Ballista cannot run TPC-H queries over Parquet on S3"
    ],
    answer: 1,
    explanation: "Both projects are Rust/DataFusion-based and complementary (the reason the ASF DataFusion PMC voted in Nov 2026 to host datafusion-distributed alongside Ballista). For sub-second interactive analytics, avoiding disk shuffle serialization beats mid-query task checkpointing.",
    citation: "datafusion-distributed/docs/source/index.rst & GitHub Issue #784"
  },
  {
    id: "q-m7-2", module: "m7", part: "dist", type: "trace", difficulty: "Senior",
    tags: ["Stage", "Task", "Partition"],
    prompt: "A distributed EXPLAIN shows `┌───── Stage 1 ── tasks=3, partitions=4`. How many total parallel DataFusion execution streams (partitions) run across the cluster for Stage 1, and how many worker tasks run the Head Stage inside `DistributedExec`?",
    options: [
      "4 total partitions across 3 workers; Head Stage runs on 3 tasks",
      "12 total partitions (3 tasks × 4 partitions per task); Head Stage ALWAYS runs on 1 task (the coordinator)",
      "7 total partitions (3 + 4); Head Stage runs on 4 tasks",
      "3 total partitions (1 per worker); Head Stage runs on 1 task"
    ],
    answer: 1,
    explanation: "Tasks = parallel machine instances of a stage; Partitions = in-process DataFusion streams per task. So tasks=3, partitions=4 spans 3×4 = 12 streams. The Head Stage inside DistributedExec always executes as a single task on the coordinator.",
    citation: "datafusion-distributed/docs/source/learn/02-how-a-distributed-plan-is-built.md"
  },
  {
    id: "q-m7-3", module: "m7", part: "dist", type: "bug", difficulty: "Staff",
    tags: ["SessionStateBuilderExt", "QueryPlanner", "Codebase Gotcha"],
    prompt: "Spot the subtle configuration bug in this SessionState setup (caused by a real stale doc comment in `session_state_builder_ext.rs`!):",
    code: `let state = SessionStateBuilder::new()
    .with_default_features()
    .with_distributed_planner()
    .with_query_planner(Arc::new(MyCustomQueryPlanner::new()))
    .build();`,
    options: [
      "with_default_features() must be called AFTER build()",
      "with_distributed_planner() wraps std::mem::take(self.query_planner()), so calling with_query_planner() AFTER it OVERWRITES and completely removes DistributedQueryPlanner! Call with_query_planner() FIRST, then with_distributed_planner().",
      "DistributedQueryPlanner does not implement DataFusion's QueryPlanner trait",
      "with_distributed_planner() requires disabling Parquet features"
    ],
    answer: 1,
    explanation: "Real codebase gotcha! `with_distributed_planner()` takes the existing QueryPlanner (`std::mem::take`) and wraps it inside `DistributedQueryPlanner`. Calling `with_query_planner()` afterwards replaces it completely — even though the stale doc comment says the opposite!",
    citation: "datafusion-distributed/src/distributed_planner/session_state_builder_ext.rs"
  },
  {
    id: "q-m7-4", module: "m7", part: "dist", type: "mcq", difficulty: "Senior",
    tags: ["Symmetric Nodes", "LocalWorkerContext"],
    prompt: "What happens in `datafusion-distributed` when a query's leaf stage only needs 1 task (every boundary resolves to 1→1), vs. when a multi-stage task routes onto the coordinator's own URL?",
    options: [
      "Both cases serialize plans over loopback TCP gRPC to localhost",
      "If all boundaries collapse to 1→1, prepare_network_boundaries strips them and returns the vanilla ExecutionPlan (zero overhead); if a distributed task routes to self and LocalWorkerContext is set, WorkerConnectionPool short-circuits via InProcessWorkerClient with zero serde",
      "Both cases fail because coordinators cannot act as workers",
      "1→1 queries are still wrapped in DistributedExec and sent to a random remote worker"
    ],
    answer: 1,
    explanation: "Two layers of zero-overhead efficiency: (1) lightweight queries that fit in 1 task never even enter DistributedExec (`prepare_network_boundaries` returns `original_plan`); (2) symmetric nodes with `LocalWorkerContext` bypass gRPC/protobuf via `InProcessWorkerClient` when self-routing.",
    citation: "datafusion-distributed/src/distributed_planner/prepare_network_boundaries.rs & src/worker/worker_connection_pool.rs"
  },
  {
    id: "q-m7-5", module: "m7", part: "dist", type: "mcq", difficulty: "Staff",
    tags: ["Evolution", "Architecture"],
    prompt: "You read an older blog post mentioning `DistributedPhysicalOptimizerRule`, `PartitionIsolatorExec`, and `TaskEstimator`. What replaced them on current `main` (v4.0 / pre-5.0)?",
    options: [
      "BallistaScheduler, CoalesceBatchesExec, and CostEstimator",
      "DistributedQueryPlanner (QueryPlanner trait), DistributedLeafExec + ChildrenIsolatorUnionExec, and the event handler traits (DesiredTaskCountHandler, ScaleUpLeafNodeHandler, RouteTaskHandler)",
      "EnsureRequirements, BroadcastExec, and MemoryPool",
      "They were removed with no replacement because distribution is now automatic inside core DataFusion"
    ],
    answer: 1,
    explanation: "Moving from PhysicalOptimizerRule to QueryPlanner guarantees distributed planning runs strictly AFTER all DataFusion physical optimization (including post-optimization dynamic FilterPushdown). `DistributedLeafExec` pre-specializes per-task leaf variants at plan time, and composable event handlers replaced monolithic `TaskEstimator`.",
    citation: "datafusion-distributed/src/{distributed_planner/distributed_query_planner.rs, execution_plans/, events/}"
  },
  {
    id: "q-m7-6", module: "m7", part: "dist", type: "mcq", difficulty: "Staff",
    tags: ["SessionStateBuilderExt", "Scalar Subqueries"],
    prompt: "Why does `SessionStateBuilderExt::with_distributed_planner()` explicitly set `enable_physical_uncorrelated_scalar_subquery = false`?",
    options: [
      "Because SQL scalar subqueries are not supported by sqlparser-rs in distributed mode",
      "Because DataFusion's physical uncorrelated scalar subquery optimization shares in-memory ScalarSubqueryResults via ExecutionProps inside ScalarSubqueryExec, which cannot transparently cross worker network boundaries",
      "Because scalar subqueries cause Clippy disallowed_methods errors",
      "Because Arrow Flight does not support single-row RecordBatches"
    ],
    answer: 1,
    explanation: "Cross-referencing Module 1! Core DataFusion's `ScalarSubqueryExec` communicates results to `ScalarSubqueryExpr` via an in-memory `ExecutionProps` side-channel. Disabling that physical shortcut forces logical decorrelation (joins) which distribute cleanly across stages.",
    citation: "datafusion-distributed/src/distributed_planner/session_state_builder_ext.rs"
  },

  // ===================== MODULE 8: DistributedQueryPlanner =====================
  {
    id: "q-m8-1", module: "m8", part: "dist", type: "mcq", difficulty: "Staff",
    tags: ["AGENTS.md", "Planner Invariants"],
    prompt: "According to `src/distributed_planner/AGENTS.md`, what is the strict architectural invariant separating preparatory passes (`normalize_collect_joins`, `insert_broadcast_execs`, etc.) from `inject_network_boundaries.rs`?",
    options: [
      "Preparatory passes may produce broken placeholder nodes as long as inject_network_boundaries fixes them",
      "inject_network_boundaries must NEVER alter plan topology or swap operators — only inject NetworkBoundaries; and every preparatory pass must leave a completely valid, executable single-node DataFusion physical plan",
      "inject_network_boundaries runs before DataFusion's EnsureRequirements rule",
      "Preparatory passes only run when AQE is enabled"
    ],
    answer: 1,
    explanation: "Keeping every intermediate plan a valid executable single-node plan makes preparatory passes independently testable with vanilla DataFusion and guarantees `inject_network_boundaries` has a clean, uniform contract (and lets AQE stop right before boundary injection!).",
    citation: "datafusion-distributed/src/distributed_planner/AGENTS.md"
  },
  {
    id: "q-m8-2", module: "m8", part: "dist", type: "multi", difficulty: "Principal",
    tags: ["Join Normalization", "Broadcast", "Correctness"],
    prompt: "Select ALL correct join-normalization and broadcast-safety invariants in `normalize_collect_joins.rs` and `insert_broadcast.rs`:",
    options: [
      "Build-side-emitting CollectLeft HashJoinExecs (Left, Full, LeftSemi, LeftAnti) cannot broadcast because each task would emit duplicate unmatched build rows — they are converted to PartitionMode::Partitioned with Hash RepartitionExec",
      "Null-aware anti-joins are NOT converted to Partitioned (they require global NULL-existence state) and are forced to Maximum(1) task",
      "Joins where BOTH sides have 1 partition are skipped by normalize_collect_joins because DataFusion applies single-partition-only optimizations that break with >1 partition",
      "A fetch-bearing CoalescePartitionsExec on a broadcast build side must remain BELOW BroadcastExec so the LIMIT stays global rather than becoming a per-task limit",
      "collect_left_to_partitioned may freely construct a fresh DynamicFilterPhysicalExpr because DataFusion re-links filters afterwards"
    ],
    answer: [0, 1, 2, 3],
    explanation: "The 5th option is FALSE and a critical trap: distributed planning runs AFTER DataFusion's post-optimization FilterPushdown, so `collect_left_to_partitioned` MUST preserve exact `Arc::ptr_eq` identity of `DynamicFilterPhysicalExpr` via `join.builder()`! The first four are all exact invariants.",
    citation: "datafusion-distributed/src/distributed_planner/{normalize_collect_joins.rs, insert_broadcast.rs}"
  },
  {
    id: "q-m8-3", module: "m8", part: "dist", type: "trace", difficulty: "Staff",
    tags: ["TaskCountAnnotation", "Fractional Tasks", "Union"],
    prompt: "Why does `TaskCountAnnotation::Desired` hold an `f64` instead of a `usize` (PR #714)? Suppose a `ChildrenIsolatorUnionExec` has 4 small leaf tables each returning `Desired(0.25)`, and its parent also has a sibling constraint `Maximum(3)`. What does the Union compute, and what does merging with `Maximum(3)` yield?",
    options: [
      "Each child rounds up to 1, Union sums to 4, merge yields Desired(4.0)",
      "Union sums the raw f64s to Desired(1.0) (avoiding over-allocating 4 workers for 4 tiny tables!), and merge(Desired(1.0), Maximum(3)) yields Maximum(3) — Wait: carefully check TaskCountAnnotation::merge!",
      "Union takes max(0.25) = Desired(0.25); merge yields Desired(0.25)",
      "Union sums to Desired(1.0); merge(Desired(1.0), Maximum(3)) yields Desired(1.0)"
    ],
    answer: 1,
    explanation: "LOOK CLOSELY AT BOTH PARTS! (1) ChildrenIsolatorUnionExec computes `Desired(sum of children's as_f64())` = `Desired(1.0)` so 4 tiny 0.25-task tables run on 1 worker instead of 4. (2) In `TaskCountAnnotation::merge`: `(Desired(_), Maximum(b)) => Maximum(b)`! Notice that `Maximum` is a hard cap/override variant in the enum, while `(Desired(a), Desired(b)) => Desired(a.max(b))` and `(Maximum(a), Maximum(b)) => Maximum(a.min(b))`. Knowing the exact `merge` table prevents subtle bugs when writing handlers!",
    citation: "datafusion-distributed/src/distributed_planner/inject_network_boundaries.rs"
  },
  {
    id: "q-m8-4", module: "m8", part: "dist", type: "order", difficulty: "Staff",
    tags: ["DistributedQueryPlanner", "Pipeline"],
    prompt: "Put the auto-distribution static planning steps in `DistributedQueryPlanner::create_distributed_plan` in their exact execution order:",
    items: [
      "normalize_collect_joins (converts build-emitting CollectLeft joins to Partitioned)",
      "Wrap root in CoalescePartitionsExec if root partition_count > 1",
      "insert_broadcast_execs (wraps broadcast-safe build sides in CoalescePartitionsExec(BroadcastExec))",
      "insert_children_isolator_unions (replaces UnionExec with ChildrenIsolatorUnionExec)",
      "inject_network_boundaries (3-phase bottom-up sizing, top-down leaf scale-up, boundary building)",
      "prepare_network_boundaries (elides 1→1 boundaries, stamps producer heads & stage IDs)",
      "Optional partial_reduce_below_network_shuffles & push_fetch_into_network_coalesce, then wrap in DistributedExec"
    ],
    explanation: "Preparatory valid-plan rewrites happen first (normalize joins → root coalesce → broadcast → union isolator), then if AQE is enabled we fork here; otherwise static boundary injection → preparation (1→1 elision + producer heads) → partial reduce & fetch pushdown → DistributedExec.",
    citation: "datafusion-distributed/src/distributed_planner/distributed_query_planner.rs"
  },
  {
    id: "q-m8-5", module: "m8", part: "dist", type: "trace", difficulty: "Staff",
    tags: ["ChildrenIsolatorUnionExec", "Hare Apportionment"],
    prompt: "A `ChildrenIsolatorUnionExec` receives a parent budget of 5 tasks for 3 children with weights `[2.6, 1.7, 0.7]` (sum = 5.0) and no `max` caps. Using Hare largest-remainder apportionment (`split_children`), how many tasks are allocated to each child?",
    options: [
      "[3, 1, 1] because child 0 has the largest weight",
      "[2, 2, 1] — floors are [2, 1, 0] (sum=3, remainder=2); fractional parts are [0.6, 0.7, 0.7], so children 1 and 2 (0.7 each) receive the 2 remainder slots!",
      "[3, 2, 0] — child 2 gets 0 and is placed round-robin",
      "[2, 2, 2] — budget expands to 6"
    ],
    answer: 1,
    explanation: "Hare largest-remainder (`split_children`): exact quotas = `5 * w_i / 5.0 = [2.6, 1.7, 0.7]`. Floors = `[2, 1, 0]` (2 remainder slots left). Fractional parts = `[0.6, 0.7, 0.7]`. Top 2 fractional parts are child 1 (`0.7`) and child 2 (`0.7`), yielding `[2, 2, 1]`! Try this live in the Module 8 simulator.",
    citation: "datafusion-distributed/src/execution_plans/children_isolator_union.rs (split_children)"
  },
  {
    id: "q-m8-6", module: "m8", part: "dist", type: "mcq", difficulty: "Senior",
    tags: ["Custom Distributed Plan", "Fetch Pushdown"],
    prompt: "What happens when a user's custom `PhysicalOptimizerRule` has ALREADY inserted a `NetworkCoalesceExec` or `NetworkShuffleExec` before `DistributedQueryPlanner` runs?",
    options: [
      "DistributedQueryPlanner returns an internal_err! because boundaries already exist",
      "DistributedQueryPlanner skips auto-distribution (no join normalization or automatic boundary injection), and only runs top-down ScaleUpLeafNodeHandlers, prepare_network_boundaries, and push_fetch_into_network_coalesce",
      "DistributedQueryPlanner strips user boundaries and re-plans from scratch",
      "The plan executes only on the coordinator without dialing any workers"
    ],
    answer: 1,
    explanation: "This is the custom distributed plan fast-path (`docs/source/advanced/05-custom-distributed-plans.md`): it lets advanced users craft bespoke topologies (like multi-tier `Partial → NetworkCoalesce → PartialReduce → NetworkCoalesce → Final` trees) while still reusing leaf scaling, 1→1 elision, and fetch pushdown!",
    citation: "datafusion-distributed/src/distributed_planner/distributed_query_planner.rs"
  },

  // ===================== MODULE 9: Distributed ExecutionPlans & Shuffles =====================
  {
    id: "q-m9-1", module: "m9", part: "dist", type: "mcq", difficulty: "Principal",
    tags: ["NetworkShuffleExec", "TwoPhase", "Salt"],
    prompt: "In `ShuffleMode::TwoPhase`, why does the producer hash on `[keys..., Literal(UInt64(0x517cc1b727220a95))]` modulo `consumer_tasks` instead of hashing directly on `keys` modulo `consumer_tasks`?",
    options: [
      "To encrypt join keys over plaintext gRPC",
      "To prevent hash correlation when consumer_tasks (M) and local consumer partitions (P) share a common factor (e.g. both powers of 2): without the salt, hash(k) % M == t pins hash(k) % P == t % P, routing 100% of a worker's rows to ONE local partition!",
      "Because Arrow's hash function cannot hash a single column",
      "To force every worker to receive an identical broadcast copy"
    ],
    answer: 1,
    explanation: "Classic modular arithmetic trap in two-phase shuffles! Suppose M=16 tasks and P=8 local partitions. If both producer and consumer run the same hash function on `keys`, every row arriving at task 3 has `h % 16 == 3`, which implies `h % 8 == 3` — starving 7 of the 8 CPU cores on every worker! Appending `PRODUCER_SALT_DEFAULT` decorrelates the two hash stages.",
    citation: "datafusion-distributed/src/execution_plans/{network_shuffle.rs, common.rs}"
  },
  {
    id: "q-m9-2", module: "m9", part: "dist", type: "trace", difficulty: "Staff",
    tags: ["NetworkShuffleExec", "Fanout", "TwoPhase"],
    prompt: "A stage has N=8 producer tasks, M=16 consumer tasks, and P=8 local partitions per task (`two_step_shuffle_fanout_threshold = 128`). Which `ShuffleMode` is chosen, and how many output partitions does each producer's head `RepartitionExec` create?",
    options: [
      "Direct mode — 128 output partitions per producer task",
      "TwoPhase mode (since M * P = 16 * 8 = 128 >= 128) — ONLY 16 output partitions per producer task (8× fan-out reduction!), followed by a local consumer-side RepartitionExec(Hash(keys, 8))",
      "TwoPhase mode — 128 output partitions per producer task",
      "Direct mode — 16 output partitions per producer task"
    ],
    answer: 1,
    explanation: "Condition is `consumer_tasks * consumer_partitions >= threshold` (16 * 8 = 128 >= 128, exact default in code — ignore the stale doc saying 50!). TwoPhase cuts each producer's `RepartitionExec` fan-out from `M * P = 128` down to `M = 16`, advertising `UnknownPartitioning(N=8)` on the consumer with a local `RepartitionExec` restoring `Hash(keys, 8)`.",
    citation: "datafusion-distributed/src/distributed_planner/inject_network_boundaries.rs & network_shuffle.rs"
  },
  {
    id: "q-m9-3", module: "m9", part: "dist", type: "mcq", difficulty: "Staff",
    tags: ["NetworkShuffleExec", "Ordering", "StreamingMerge"],
    prompt: "When `NetworkShuffleExec` has `input_task_count > 1` and a non-empty `output_ordering()` (PR #735), how does it preserve ordering across worker streams without distorting metrics?",
    options: [
      "It collects all remote batches into a Vec and calls SortExec on the coordinator",
      "It uses futures::stream::select_all and relies on TCP packet ordering",
      "It merges the sorted worker streams via DataFusion's StreamingMergeBuilder with its own MemoryReservation and an isolated BaselineMetrics (to avoid double-counting against NetworkShuffleExec's own metrics), and clears per-partition constants in compute_properties",
      "It restricts the producer stage to 1 task whenever output_ordering is Some"
    ],
    answer: 2,
    explanation: "select_all destroys ordering across multiple sorted worker streams. PR #735 switches to `StreamingMergeBuilder` when ordered + >1 task, passing an isolated `BaselineMetrics` so output rows aren't counted twice, and calling `clear_per_partition_constants()` just like `SortPreservingMergeExec`.",
    citation: "datafusion-distributed/src/execution_plans/network_shuffle.rs"
  },
  {
    id: "q-m9-4", module: "m9", part: "dist", type: "trace", difficulty: "Senior",
    tags: ["NetworkCoalesceExec", "TaskGroup", "Padding"],
    prompt: "A `NetworkCoalesceExec` coalesces N=5 producer tasks (each with P=4 partitions) into M=2 consumer tasks. How are producer tasks grouped, how many output partitions does `NetworkCoalesceExec` advertise, and what happens for the extra partition slots on consumer task 1?",
    options: [
      "Task 0 gets 3 producers, Task 1 gets 2 producers; advertises max_group_size * P = 3 * 4 = 12 output partitions; Task 1 returns EmptyRecordBatchStream for its 4 padding partitions without opening network connections",
      "Task 0 gets 2.5 producers via round-robin row splitting; advertises 10 partitions",
      "NetworkCoalesceExec only supports N → 1 and returns exec_err! for M=2",
      "Task 0 gets 12 partitions and Task 1 gets 8 partitions (different partition counts per task)"
    ],
    answer: 0,
    explanation: "All tasks in a stage must agree on `output_partitioning().partition_count()`! `NetworkCoalesceExec` supports arbitrary N→M via contiguous TaskGroups (`base = 5/2 = 2`, first `5%2 = 1` task gets `2+1 = 3` producers), advertises `ceil(5/2) * 4 = 12` partitions, and returns `EmptyRecordBatchStream` for padding indices on smaller groups.",
    citation: "datafusion-distributed/src/execution_plans/network_coalesce.rs"
  },
  {
    id: "q-m9-5", module: "m9", part: "dist", type: "bug", difficulty: "Principal",
    tags: ["RepartitionExec", "In-Process", "QueryCoordinator"],
    prompt: "When running multiple tasks of a stage IN-PROCESS (e.g., local tests or self-routed tasks), `StageCoordinator::task_specialized_plan` rebuilds every `RepartitionExec` via `replace_children`. What happens if you skip rebuilding `RepartitionExec` and share one `Arc<RepartitionExec>` across tasks?",
    code: `// Bug: cloning Arc<Stage> plan directly for task 0 and task 1 in-process
// without rebuilding RepartitionExec instances`,
    options: [
      "Task 1 runs slightly slower due to atomic contention on metrics",
      "DataFusion's RepartitionExec holds internal per-execution channel state in a Mutex/OnceLock; sharing one Arc<RepartitionExec> across tasks in-process PANICS with 'partition not used yet' or corrupts cross-task streams!",
      "Task 1 silently returns empty batches",
      "Protobuf serialization rejects shared Arc pointers"
    ],
    answer: 1,
    explanation: "Vanilla DataFusion's `RepartitionExec` stores mutable channel state (`state: Arc<Mutex<RepartitionExecState>>`) inside the plan struct itself! When two in-process tasks execute the same `Arc<RepartitionExec>`, they collide on the same internal channels and panic. Rebuilding via `replace_children` allocates fresh state per task.",
    citation: "datafusion-distributed/src/coordinator/query_coordinator.rs (task_specialized_plan)"
  },
  {
    id: "q-m9-6", module: "m9", part: "dist", type: "multi", difficulty: "Staff",
    tags: ["BroadcastExec", "DistributedLeafExec", "RangePartitioning"],
    prompt: "Select ALL true statements about `BroadcastExec`, `DistributedLeafExec`, and `scale_partitioning`:",
    options: [
      "BroadcastExec's BroadcastQueue buffers batches with MemoryPool accounting so late consumer tasks replay from index 0, and dropping one consumer does NOT abort the producer while any sibling retains Arc<SpawnedTask<()>>",
      "DistributedLeafExec returns children() == vec![] so DataFusion's optimizer still treats it as a leaf, while delegating expressions and statistics to its original plan",
      "All per-task variants inside DistributedLeafExec must agree on schema and partition count (though they do not have to match original's partition count)",
      "scale_partitioning fully supports Partitioning::Range by multiplying split points across tasks"
    ],
    answer: [0, 1, 2],
    explanation: "`scale_partitioning` currently returns `not_impl_err!` for `Partitioning::Range(_)` (tracked in issue #628). The first three statements are exact codebase mechanics.",
    citation: "datafusion-distributed/src/execution_plans/{broadcast.rs, distributed_leaf.rs, common.rs}"
  },

  // ===================== MODULE 10: Wire Protocol, gRPC/Flight & Backpressure =====================
  {
    id: "q-m10-1", module: "m10", part: "dist", type: "mcq", difficulty: "Principal",
    tags: ["Backpressure", "Arrow Flight", "Deadlock", "Livelock"],
    prompt: "In `GrpcWorkerClient`'s multiplexed `ExecuteTask` demuxer (`worker_client.rs`), how does it prevent BOTH cross-partition deadlocks AND oversized-batch livelocks while still bounding memory?",
    options: [
      "Bounded 16-slot mpsc channels per partition + dropping batches over 64 MiB",
      "Unbounded per-partition channels (preventing head-of-line deadlock) + a global 64 MiB byte-budget pause across the connection, WITH an explicit exemption admitting a single >64 MiB batch whenever reservation == 0 (preventing livelock)",
      "One separate TCP connection per partition with kernel TCP window tuning",
      "Spilling all FlightData messages to DiskManager before decoding"
    ],
    answer: 1,
    explanation: "Notice the beautiful parallel with DataFusion's `distributor_channels`! Unbounded per-partition queues prevent cross-partition deadlock on the shared HTTP/2 stream; a global `worker_connection_buffer_budget_bytes` (64 MiB) applies backpressure via `mem_available_notify`; and admitting one oversized batch when `reservation == 0` prevents permanent livelock.",
    citation: "datafusion-distributed/src/protocol/grpc/worker_client.rs"
  },
  {
    id: "q-m10-2", module: "m10", part: "dist", type: "mcq", difficulty: "Staff",
    tags: ["SingleWriteMultiRead", "Concurrency", "Worker"],
    prompt: "Why does `Worker::task_data_entries` wrap each cached task in `SingleWriteMultiRead<ResultTaskData>` instead of a plain `OnceLock`?",
    options: [
      "Because OnceLock is not Send across threads",
      "Because (1) a consumer's ExecuteTask can arrive BEFORE SetPlanRequest (readers must await up to 10s), AND (2) a same-URL CoordinatorChannel retry may legitimately overwrite an unconsumed SetPlanRequest — while writes must fail once read_started == true",
      "Because multiple different queries share the same TaskKey",
      "Because SingleWriteMultiRead compresses protobuf plans with Zstd"
    ],
    answer: 1,
    explanation: "Two real distributed race conditions solved cleanly by one primitive: out-of-order data-plane arrival (wait up to 10s for control plane) and idempotent retry replacement before execution begins (rejected once reading starts).",
    citation: "datafusion-distributed/src/worker/single_write_multi_read.rs"
  },
  {
    id: "q-m10-3", module: "m10", part: "dist", type: "mcq", difficulty: "Staff",
    tags: ["WorkerConnectionPool", "Moka", "TTI"],
    prompt: "Why does `WorkerConnectionPool` eagerly spawn the `execute_task` RPC inside `ExecutionPlan::execute()` instead of lazily on the first `poll_next()`?",
    options: [
      "Because Tonic clients panic if polled inside Stream::poll_next",
      "Because if a downstream operator (e.g. a long hash-join build phase) delays polling the probe side past Moka's 10-minute TASK_CACHE_TTI, a lazy RPC would arrive after the worker evicted TaskData!",
      "Because Arrow Flight requires all streams to finish before poll_next begins",
      "To force workers to spill immediately"
    ],
    answer: 1,
    explanation: "Subtle production TTL bug prevented by eager spawning: `execute()` kicks off the `execute_task` call in a shared `SpawnedTask` immediately so the worker retrieves `TaskData` before Moka's 10-min TTI can expire — while gRPC flow control / client demux budget still prevents unbounded buffering!",
    citation: "datafusion-distributed/src/worker/worker_connection_pool.rs"
  },
  {
    id: "q-m10-4", module: "m10", part: "dist", type: "bug", difficulty: "Staff",
    tags: ["Arrow IPC", "StringView", "Dictionary", "Network Perf"],
    prompt: "A worker executes a highly selective filter (`WHERE user_id = 42`, keeping 0.1% of rows) on a table with `Utf8View` and `Dictionary` columns, then streams batches over Arrow Flight. Without `garbage_collect_arrays` before IPC encoding, what happens on the wire?",
    code: `// Worker server before FlightDataEncoderBuilder:
let batch = garbage_collect_arrays(batch)?;`,
    options: [
      "Arrow IPC refuses to encode DictionaryArray and returns an error",
      "Filtered DictionaryArrays send their entire unreferenced dictionary values and filtered StringViewArrays send entire unreferenced variadic backing buffers — amplifying network traffic by 100–1000×!",
      "LZ4 compression crashes on sparse StringViewArrays",
      "FlightAppMetadata partition numbers become misaligned"
    ],
    answer: 1,
    explanation: "Just like `SpillManager` in Module 4, slicing/filtering Arrow Dictionary and StringView/BinaryView arrays keeps references to giant backing buffers. `garbage_collect_arrays` compacts both before IPC encoding so only live bytes cross the network!",
    citation: "datafusion-distributed/src/protocol/grpc/worker_service.rs"
  },
  {
    id: "q-m10-5", module: "m10", part: "dist", type: "order", difficulty: "Senior",
    tags: ["CoordinatorChannel", "Lifecycle", "Teardown"],
    prompt: "Order the exact control-plane lifecycle of a task's `CoordinatorChannel` from query start to cleanup:",
    items: [
      "Coordinator dials worker via RouteTaskHandler and sends SetPlanRequest as the mandatory first message",
      "Worker writes TaskData into Moka task_data_entries via SingleWriteMultiRead",
      "Coordinator keeps c2w stream alive via keep_stream_alive(end_stream_notifier) while streaming optional WorkUnitBatch / KickOffSampling",
      "DistributedExec's output stream completes or drops, dropping NotifyGuard and closing the c2w stream",
      "Worker observes c2w EOS, cancels dynamic filter streams, sends TaskMetrics & TaskCompletedDynamicFilters, invalidates task_data_entries, and closes w2c"
    ],
    explanation: "Closing the coordinator-to-worker stream via `NotifyGuard` is the clean teardown signal that triggers worker metric collection, dynamic-filter summary reporting, and Moka cache invalidation.",
    citation: "datafusion-distributed/src/coordinator/query_coordinator.rs & src/worker/worker_service.rs"
  },
  {
    id: "q-m10-6", module: "m10", part: "dist", type: "multi", difficulty: "Staff",
    tags: ["Cancellation", "ChannelResolver", "Errors"],
    prompt: "Select ALL true statements about client cancellation, `ChannelResolver`, and error propagation in `datafusion-distributed`:",
    options: [
      "If ONE partition receiver in a multiplexed ExecuteTask stream drops early, the demuxer shrinks its reservation and `continue`s without aborting sibling partitions",
      "If ALL partition streams drop — even BEFORE their first poll — the demuxer fires CancellationToken and drops execute_task so the remote worker does not hang",
      "A custom ChannelResolver must be registered on BOTH the coordinator and all workers, and must cache channels rather than dialing per RPC",
      "DataFusionErrorProto preserves Diagnostic and JoinError losslessly over gRPC"
    ],
    answer: [0, 1, 2],
    explanation: "`DataFusionErrorProto` preserves Arrow, Parquet, ObjectStore, IO, SQL, and Schema errors (feature-gated), but `Diagnostic` and `JoinError` are explicitly lossy across the wire. The first three are exact wire invariants.",
    citation: "datafusion-distributed/src/protocol/grpc/{worker_client.rs, channel_resolver.rs, errors/}"
  },

  // ===================== MODULE 11: AQE, Failover & Distributed Dynamic Filters =====================
  {
    id: "q-m11-1", module: "m11", part: "dist", type: "mcq", difficulty: "Principal",
    tags: ["AQE", "Driver Path", "SamplerExec"],
    prompt: "In AQE, why does `apply_driver_path` follow ONLY the right-hand probe side of `HashJoinExec`, `NestedLoopJoinExec`, and `CrossJoinExec` (ignoring the left-hand build side)?",
    options: [
      "Because build-side leaves do not expose output_rows metrics",
      "Because the build side must be completely materialized BEFORE the join yields its first output batch — build-side rows are setup work, not an indicator of how far the join has progressed through the stream driving its output!",
      "Because HashJoinExec always broadcasts its right-hand side",
      "Because left-hand children cannot contain DataSourceExec"
    ],
    answer: 1,
    explanation: "Suppose the build side has 1M rows and the probe side has 100M rows. When the sampler receives its first output batch, 100% of the build side has been consumed (1M rows), while only 1% of the probe side (1M rows) has been consumed! Including build rows would wildly overestimate completion and under-size the downstream stage.",
    citation: "datafusion-distributed/docs/source/learn/03-how-adaptive-query-execution-works.md & src/common/recursion.rs"
  },
  {
    id: "q-m11-2", module: "m11", part: "dist", type: "trace", difficulty: "Staff",
    tags: ["AQE", "LoadInfo", "Extrapolation"],
    prompt: "A stage has 10 total sampler partitions (2 tasks × 5 partitions). AQE short-circuits once 2 partitions (20% threshold) report: combined `bytes_ready = 10 MiB`, combined `rows_pulled_from_leaf = 200,000`, `reached_eos = false`. Driver leaf `partition_statistics` estimates `10,000,000` total rows across the stage. What is the extrapolated stage output byte estimate?",
    options: [
      "50 MiB (only scaling 2 → 10 partitions)",
      "500 MiB — normalized bytes = 10 MiB × (10/2) = 50 MiB; normalized driver rows = 200k × (10/2) = 1M; estimated completion = 1M / 10M = 10%; extrapolated output = 50 MiB / 0.10 = 500 MiB!",
      "100 MiB (dividing 50 MiB by FALLBACK_PCT_COMPLETION = 0.5)",
      "10 MiB (AQE waits until 100% of partitions finish)"
    ],
    answer: 1,
    explanation: "Step 1: Scale reporting partitions (2) to total partitions (10) → factor 5× → `50 MiB` sampled bytes and `1,000,000` consumed driver rows. Step 2: `estimated_pct_sampled = 1,000,000 / 10,000,000 = 0.10`. Step 3: `estimated_output = 50 MiB / 0.10 = 500 MiB`. Test edge cases like `reached_eos = true` and missing leaf stats (`FALLBACK_PCT_COMPLETION = 0.2`) in the Module 11 simulator!",
    citation: "datafusion-distributed/src/coordinator/prepare_dynamic_plan.rs (gather_runtime_statistics)"
  },
  {
    id: "q-m11-3", module: "m11", part: "dist", type: "mcq", difficulty: "Staff",
    tags: ["AQE", "SamplerGate", "Retry"],
    prompt: "Why does `SamplerExec` gate its `input.execute()` behind `SamplerGate` (`watch::channel(false)`) until the coordinator explicitly sends `KickOffSampling`?",
    options: [
      "To let the coordinator garbage-collect old stages first",
      "So workers do not start irreversible sampling/buffering immediately on SetPlanRequest while sibling tasks are still dialing and possibly retrying/failing over via RouteTaskHandler",
      "Because Arrow Flight does not allow polling before a 1-second warmup",
      "To force SamplerExec to discard its first 1,000 rows"
    ],
    answer: 1,
    explanation: "Dial-time retryability! Because `SamplerGate` defers execution until all task dials succeed and `KickOffSampling` arrives (paired with `SingleWriteMultiRead` allowing unconsumed overwrites), failed dials can cleanly retry on other workers with zero wasted I/O or partial side effects.",
    citation: "datafusion-distributed/src/execution_plans/sampler.rs"
  },
  {
    id: "q-m11-4", module: "m11", part: "dist", type: "mcq", difficulty: "Principal",
    tags: ["Dynamic Filtering", "In-Process", "Arc Aliasing"],
    prompt: "In `src/dynamic_filtering/mod.rs`, why does `maybe_roundtrip_plan_to_sever_in_memory_dynamic_filter_relationships` round-trip plans through protobuf for in-process tasks, and how does `DynamicFilterRegistry` combine bounds from multiple producer tasks of the same stage?",
    options: [
      "Round-tripping compresses the plan; DynamicFilterRegistry combines per-task bounds via AND conjunction",
      "Round-tripping severs aliased Arc<DynamicFilterPhysicalExpr> pointers across in-process tasks (preventing premature completion, producer–producer overwrite races, and cross-task leaks); DynamicFilterRegistry (keyed by TaskKey) combines per-task bounds via OR disjunction!",
      "Round-tripping is only used for EXPLAIN formatting; DynamicFilterRegistry keeps only task 0's bounds",
      "Round-tripping strips DynamicFilterPhysicalExpr completely so in-process queries don't use dynamic filters"
    ],
    answer: 1,
    explanation: "Two crucial subtleties: (1) Across N build tasks of a partitioned hash join, a probe row matches if it falls within Task 0's bounds OR Task 1's bounds OR ... — ANDing them would wrongly prune valid matches! (2) In-process tasks sharing an `Arc<DynamicFilterPhysicalExpr>` suffer 3 pointer-aliasing bugs unless severed via protobuf roundtrip.",
    citation: "datafusion-distributed/src/dynamic_filtering/mod.rs & src/coordinator/dynamic_filter_registry.rs"
  },
  {
    id: "q-m11-5", module: "m11", part: "dist", type: "multi", difficulty: "Staff",
    tags: ["Worker Retry", "Routing", "RetryOutcome"],
    prompt: "Select ALL true statements about `RouteTaskHandler` and dial-time worker retry (`PR #723`):",
    options: [
      "The default routing chain tries SingleTaskCoordinatorRouteTaskHandler (co-locate 1-task stage on coordinator) → SingleTaskChildUrlRouteTaskHandler (co-locate on 1-worker child) → RandomRouteTaskHandler (with failover)",
      "gRPC Unavailable, DeadlineExceeded, and ResourceExhausted map to RetryOutcome::OtherUrl (fail over to shuffled unattempted URLs)",
      "gRPC Aborted maps to RetryOutcome::SameUrl with exponential backoff (100ms..1000ms, up to 3 retries)",
      "An encoded DataFusionError (e.g. division by zero or missing table) is retried on all remaining workers"
    ],
    answer: [0, 1, 2],
    explanation: "Encoded `DataFusionError`s are explicitly classified as non-retryable and fail immediately — retrying a deterministic query/planning error across every worker would just waste cluster resources!",
    citation: "datafusion-distributed/src/events/defaults/routing.rs & src/common/retry_outcome.rs"
  },
  {
    id: "q-m11-6", module: "m11", part: "dist", type: "mcq", difficulty: "Staff",
    tags: ["AQE", "TaskCountAnnotation", "Planner"],
    prompt: "When AQE closes a sampled stage into `Stage::Remote` with runtime statistics, why does it seed the downstream network boundary's `TaskCountAnnotation` with `Desired(0.0)` instead of `Desired(1.0)`?",
    options: [
      "Because 0.0 triggers an automatic fallback to single-node execution",
      "Because Desired(0.0) lets the downstream stage's 3D cost model (`compute_based_task_count`) and any sibling leaf's fractional hints take effect without masking smaller fractional hints or inflating ChildrenIsolatorUnionExec sums!",
      "Because RemoteStage always runs on 0 workers",
      "Because TaskCountAnnotation::Desired(1.0) is forbidden by Clippy"
    ],
    answer: 1,
    explanation: "Think about `ChildrenIsolatorUnionExec` summing `Desired(f64)` across children, or `merge(Desired(0.0), Desired(0.25)) = Desired(0.25)`! Seeding with `1.0` would artificially floor sibling merges and inflate union sums; `0.0` is the neutral identity element for both `max` and `+`.",
    citation: "datafusion-distributed/src/coordinator/prepare_dynamic_plan.rs"
  },

  // ===================== MODULE 12: Production Extensibility, Feeds, Metrics & Gotchas =====================
  {
    id: "q-m12-1", module: "m12", part: "dist", type: "bug", difficulty: "Staff",
    tags: ["Metrics", "Dynamic Filtering", "Observability"],
    prompt: "A user executes a distributed query and renders post-execution `EXPLAIN ANALYZE` with dynamic filters and metrics, but dynamic filter summaries disappear from the output. Spot the ordering bug:",
    code: `let plan = rewrite_distributed_plan_with_metrics(plan, DistributedMetricsFormat::Aggregated)?;
let plan = rewrite_distributed_plan_with_dynamic_filters(plan)?;
println!("{}", display_plan_ascii(plan.as_ref(), false));`,
    options: [
      "display_plan_ascii must be called BEFORE rewriting metrics",
      "rewrite_distributed_plan_with_dynamic_filters MUST run BEFORE rewrite_distributed_plan_with_metrics — running metrics first wraps every node in MetricsWrapperExec and disrupts dynamic-filter rewrite attachment!",
      "DistributedMetricsFormat::Aggregated strips dynamic filters by design; use PerTask instead",
      "rewrite_distributed_plan_with_metrics consumes the plan and returns an empty tree"
    ],
    answer: 1,
    explanation: "Documented explicitly in `docs/source/user-guide/05-metrics.md`: strict pipeline order is (1) `rewrite_distributed_plan_with_dynamic_filters` → (2) `rewrite_distributed_plan_with_metrics` → (3) `display_plan_ascii`.",
    citation: "datafusion-distributed/docs/source/user-guide/05-metrics.md"
  },
  {
    id: "q-m12-2", module: "m12", part: "dist", type: "mcq", difficulty: "Staff",
    tags: ["Codecs", "DeduplicatingProtoConverter", "DataFusion 55"],
    prompt: "When writing a custom `PhysicalExtensionCodec` for `datafusion-distributed` (targeting DataFusion 55), why MUST your codec encode child `PhysicalExpr`s using the provided `PhysicalProtoConverterExtension` (`DeduplicatingProtoConverter`) rather than standalone `serialize_physical_expr`?",
    options: [
      "Standalone serialize_physical_expr is deprecated and removed from Rust",
      "Because DeduplicatingProtoConverter preserves pointer-sharing identity across repeated expressions in the protobuf payload — without it, shared DynamicFilterPhysicalExpr references break deduplication across nodes!",
      "Because standalone serialization uses JSON instead of Protobuf",
      "Because DeduplicatingProtoConverter automatically registers your codec on remote workers"
    ],
    answer: 1,
    explanation: "In DataFusion 55, `DeduplicatingProtoConverter` serializes shared `Arc<dyn PhysicalExpr>` nodes (crucially `DynamicFilterPhysicalExpr`) once by reference ID so decoding reconstructs shared `Arc` links within a stage!",
    citation: "datafusion-distributed/src/codec/distributed_codec.rs"
  },
  {
    id: "q-m12-3", module: "m12", part: "dist", type: "mcq", difficulty: "Senior",
    tags: ["Headers", "ConfigExtension", "Multi-Hop"],
    prompt: "How does multi-hop propagation differ between `with_distributed_passthrough_headers` and `with_distributed_option_extension_from_headers` across a 3-stage plan (Coordinator → Stage 2 → Stage 1)?",
    options: [
      "Both automatically propagate across all hops without worker changes",
      "Passthrough headers are SINGLE-HOP by default (worker must manually re-inject them in WorkerSessionBuilder, and prefix `x-datafusion-distributed-config-*` is rejected), whereas option extensions loaded via `with_distributed_option_extension_from_headers` are automatically marked for multi-hop propagation!",
      "Passthrough headers are multi-hop; option extensions only reach Stage 2",
      "Neither works over gRPC; both only work in-process"
    ],
    answer: 1,
    explanation: "A classic production surprise when rolling out auth/trace headers vs. custom query config options! Always re-inject passthrough headers in `WorkerSessionBuilder` if Stage 1 needs them, and never use the reserved `x-datafusion-distributed-config-*` prefix.",
    citation: "datafusion-distributed/docs/source/advanced/{01-passthrough-headers.md, 02-config-extensions.md}"
  },
  {
    id: "q-m12-4", module: "m12", part: "dist", type: "multi", difficulty: "Staff",
    tags: ["WorkUnitFeed", "Custom Leaf"],
    prompt: "Select ALL true statements about `WorkUnitFeed<P>` in `datafusion-distributed`:",
    options: [
      "Protobuf serialization of a WorkUnitFeed sends ONLY its UUID (actual work items stream over CoordinatorChannel via WorkUnitBatch in chunks of 256 + WorkUnitEosOnDrop)",
      "It tracks 4 timestamps per unit (created, sent, received, processed) to expose per-hop scheduling and network latency metrics",
      "Using WorkUnitFeed eliminates the need for a DesiredTaskCountHandler because the coordinator auto-scales workers as items stream in",
      "Workers receive a RemoteFeedProvider handle after the coordinator converts the plan via roundtrip_pb"
    ],
    answer: [0, 1, 3],
    explanation: "`WorkUnitFeed<P>` streams work items dynamically to an already-sized stage — it does NOT size the stage! Without a `DesiredTaskCountHandler`, your leaf stage silently defaults to `Maximum(1)` task!",
    citation: "datafusion-distributed/docs/source/advanced/04-work-unit-feeds.md & src/work_unit_feed/"
  },
  {
    id: "q-m12-5", module: "m12", part: "dist", type: "multi", difficulty: "Staff",
    tags: ["WorkerPlanRewriteHandler", "Invariants"],
    prompt: "Which invariants MUST a `WorkerPlanRewriteHandler` preserve when rewriting a stage plan on a worker before execution? (Select ALL that apply)",
    options: [
      "Must NOT add, remove, or reorder NetworkBoundary or ChildrenIsolatorUnionExec nodes",
      "Must preserve the head node's schema, output partitioning, ordering, boundedness, and emission type",
      "Must preserve row semantics and multiplicity",
      "Only the first registered WorkerPlanRewriteHandler returning Some(...) runs (short-circuiting like DesiredTaskCountHandler)"
    ],
    answer: [0, 1, 2],
    explanation: "Unlike `DesiredTaskCountHandler` / `ScaleUpLeafNodeHandler` / `RouteTaskHandler` (first `Some` wins), `WorkerPlanRewriteHandlers` chains EVERY registered handler sequentially! And violating stage topology or head properties breaks wire protocol alignment with the coordinator.",
    citation: "datafusion-distributed/docs/source/advanced/03-plan-hooks.md & src/events/common.rs"
  },
  {
    id: "q-m12-6", module: "m12", part: "dist", type: "mcq", difficulty: "Principal",
    tags: ["Metrics", "DDSketch", "In-Process", "Compiler Trap"],
    prompt: "Which pair of subtle observability engineering details is TRUE of `datafusion-distributed`'s metrics subsystem?",
    options: [
      "Percentile latencies are averaged across workers using arithmetic mean; MetricsWrapperExec only runs on remote gRPC workers",
      "P50/P75/P95/P99 latencies use bincode-serialized DDSketches merged across workers via DDSketch::merge, AND MetricsWrapperExec deduplicates identical (value, partition) pairs to prevent double-counting on in-process workers",
      "TaskMetrics are sent inside Arrow FlightData app_metadata on every RecordBatch",
      "Worker versions are negotiated using DDSketch histograms"
    ],
    answer: 1,
    explanation: "Averaging percentiles across workers is mathematically invalid — `datafusion-distributed` merges true `sketches_ddsketch::DDSketch` quantiles! And on in-process workers where coordinator & worker share the same `MetricsSet`, `MetricsWrapperExec` deduplicates `(value, partition)` to avoid 2× row counts.",
    citation: "datafusion-distributed/src/metrics/ & src/execution_plans/metrics.rs"
  }
];

/* Curated 12-question Principal Systems Engineer Capstone Exam (1 hardest/most-representative Q per module) */
window.CAPSTONE_IDS = [
  "q-m1-2", "q-m2-1", "q-m3-1", "q-m4-1", "q-m5-1", "q-m6-1",
  "q-m7-3", "q-m8-2", "q-m9-1", "q-m10-1", "q-m11-1", "q-m12-1"
];
