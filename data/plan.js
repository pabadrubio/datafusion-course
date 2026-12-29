/* 4-Week Senior Systems Engineer Learning Plan, Provenance & Curated External/Repo Readings */
window.COURSE_PLAN = {
  provenance: {
    datafusionVersion: "53.1.0 (apache/datafusion main @ bb121a8fc)",
    distributedVersion: "4.0.0 + pre-5.0 main (datafusion-contrib/datafusion-distributed @ db6a843, targeting DataFusion 55)",
    builtDate: "2026-12-29"
  },
  weeks: [
    {
      id: "w1",
      week: "Week 1",
      theme: "DataFusion Core: Architecture, Planning Contracts & Equivalence Reasoning",
      focus: "core",
      hours: "6–8 hrs",
      goal: "Internalize DataFusion's crate layering, async-to-sync planning boundary, PlanProperties contracts, and how EnsureRequirements unifies distribution and sorting.",
      modules: ["m1", "m2"],
      milestones: [
        {
          id: "ms-1-1",
          title: "Read SIGMOD 2024 Paper (Sections 4–6) + Module 1",
          desc: "Contrast DataFusion's LLVM-style embeddable library model and pull-based Arrow streams against DuckDB (push/morsel) and Velox.",
          time: "90m",
          link: "#module/m1"
        },
        {
          id: "ms-1-2",
          title: "Code Tour: Trace SQL -> PhysicalPlan in SessionState & DefaultPhysicalPlanner",
          desc: "Read datafusion/core/src/execution/session_state.rs (statement_to_plan) and datafusion/core/src/physical_planner.rs (create_initial_plan_inner DFS flattening).",
          time: "60m",
          link: "#module/m1"
        },
        {
          id: "ms-1-3",
          title: "Master Module 2 + ExecutionPlan Contracts & EquivalenceProperties",
          desc: "Study EquivalenceProperties, AcrossPartitions (Uniform vs Heterogeneous), Partitioning::satisfaction, and the EnsureRequirements 3-phase merge.",
          time: "90m",
          link: "#module/m2"
        },
        {
          id: "ms-1-4",
          title: "Pass Modules 1–2 Diagnostic Quizzes (>= 85% with zero High-Confidence misses)",
          desc: "Focus on schema invariants, DFS parallel planning, and non-idempotency of legacy EnforceDistribution + EnforceSorting.",
          time: "45m",
          link: "#quiz-arena"
        }
      ]
    },
    {
      id: "w2",
      week: "Week 2",
      theme: "DataFusion Core: Vectorized Execution, Memory/Spilling, Parquet Pruning & Extensions",
      focus: "core",
      hours: "8–10 hrs",
      goal: "Master Tokio cooperative streaming, deadlock-free repartitioning, FairSpillPool traps, GroupsAccumulator, 5-layer Parquet pruning + dynamic filters, and extension traits.",
      modules: ["m3", "m4", "m5", "m6"],
      milestones: [
        {
          id: "ms-2-1",
          title: "Read Module 3 & inspect distributor_channels.rs + coop.rs",
          desc: "Understand why naive bounded Tokio mpsc channels deadlock in N->M hash shuffles, how the global Gate works, and why CoalesceBatchesExec was deprecated in 52.0.",
          time: "75m",
          link: "#module/m3"
        },
        {
          id: "ms-2-2",
          title: "Read Module 4 + 'Aggregating Millions of Groups Fast' blog",
          desc: "Inspect GroupValues vs GroupsAccumulator, hash-seed isolation across Repartition/Aggregate/HashJoin, FairSpillPool per-reservation caps, and MultiLevelMergeBuilder.",
          time: "90m",
          link: "#module/m4"
        },
        {
          id: "ms-2-3",
          title: "Read Module 5 + Run the Parquet 5-Layer Pruning Simulator",
          desc: "Experiment with PruningPredicate's tri-state NULL inversion, ParquetAccessPlan::fully_matched, late materialization RowFilter, and post-optimization DynamicFilterPhysicalExpr.",
          time: "75m",
          link: "#module/m5"
        },
        {
          id: "ms-2-4",
          title: "Read Module 6 + Review Key Apache DataFusion GitHub Discussions",
          desc: "Study TableProvider/UDF/ExtensionPlanner contracts, invariants.md, and community RFCs (WindowAggExec streaming, ExecutionPlan reuse, #8139 distributed, libcudf/Velox).",
          time: "60m",
          link: "#module/m6"
        },
        {
          id: "ms-2-5",
          title: "Hands-On Lab: Run a custom EXPLAIN ANALYZE + Spilling test locally",
          desc: "Run cargo test -p datafusion --test memory_limit or write a tiny DataFusion query with FairSpillPool and observe SortExec multi-level spills.",
          time: "60m",
          link: "#quiz-arena"
        }
      ]
    },
    {
      id: "w3",
      week: "Week 3",
      theme: "DataFusion Distributed: Planner Architecture, Shuffles & gRPC/Flight Wire Engine",
      focus: "dist",
      hours: "8–10 hrs",
      goal: "Understand how DistributedQueryPlanner turns any vanilla ExecutionPlan into stages without breaking single-node invariants, plus Two-Phase salted shuffles and Flight backpressure.",
      modules: ["m7", "m8", "m9", "m10"],
      milestones: [
        {
          id: "ms-3-1",
          title: "Read Module 7 + Datadog Engineering Blogs & Apache Donation Discussion (#784)",
          desc: "Internalize the library-not-engine philosophy, symmetric nodes, and interactive streaming vs Ballista/Spark batch trade-offs.",
          time: "60m",
          link: "#module/m7"
        },
        {
          id: "ms-3-2",
          title: "Read Module 8 + Run the TaskCountAnnotation & Hare Apportionment Lab",
          desc: "Trace normalize_collect_joins -> insert_broadcast_execs -> insert_children_isolator_unions -> 3-phase inject_network_boundaries -> prepare_network_boundaries.",
          time: "90m",
          link: "#module/m8"
        },
        {
          id: "ms-3-3",
          title: "Read Module 9 + Run the Shuffle Topology Simulator",
          desc: "Compare Direct vs TwoPhase salted shuffle (PRODUCER_SALT_DEFAULT, threshold 128), StreamingMerge ordering preservation, NetworkCoalesceExec N->M TaskGroups, and BroadcastQueue.",
          time: "75m",
          link: "#module/m9"
        },
        {
          id: "ms-3-4",
          title: "Read Module 10 & inspect worker_client.rs + worker_service.rs",
          desc: "Trace CoordinatorChannel bidi lifecycle, ExecuteTask Arrow Flight streaming, garbage_collect_arrays before IPC, SingleWriteMultiRead, and 64 MiB global byte-budget demux.",
          time: "90m",
          link: "#module/m10"
        }
      ]
    },
    {
      id: "w4",
      week: "Week 4",
      theme: "DataFusion Distributed: AQE, Dynamic Filters, Production Hardening & Capstone",
      focus: "dist",
      hours: "6–8 hrs",
      goal: "Master progressive AQE sampling, dial failover, cross-stage dynamic filtering, WorkUnitFeeds, DDSketch metrics, and pass the Principal Engineer Capstone Review.",
      modules: ["m11", "m12"],
      milestones: [
        {
          id: "ms-4-1",
          title: "Read Module 11 + Run the AQE SamplerExec Extrapolation Simulator",
          desc: "Trace SamplerGate/KickOffSampling, apply_driver_path (skipping HashJoin build side), LoadInfo 20% threshold, RetryOutcome failover, and the 3 in-process dynamic-filter aliasing bugs.",
          time: "90m",
          link: "#module/m11"
        },
        {
          id: "ms-4-2",
          title: "Read Module 12 + docs/source/user-guide/04-distribute-custom-plan.md",
          desc: "Master custom leaf 3-step distribution, WorkUnitFeed<P>, WorkerPlanRewriteHandler invariants, header vs config-extension propagation, and metrics display ordering.",
          time: "75m",
          link: "#module/m12"
        },
        {
          id: "ms-4-3",
          title: "Spaced-Repetition Drill: Clear All Missed & Calibration-Alert Questions",
          desc: "Use Quiz Arena filters ('Calibration Alerts' & 'Missed Only') until every misconception is resolved.",
          time: "45m",
          link: "#quiz-arena"
        },
        {
          id: "ms-4-4",
          title: "Pass the 12-Question Principal Review Capstone Exam (>= 90%)",
          desc: "Mixed architectural defense spanning DataFusion Core internals, distributed planning, Flight backpressure, AQE, and real codebase traps.",
          time: "45m",
          link: "#capstone"
        }
      ]
    }
  ],
  readings: [
    {
      cat: "Paper",
      title: "Apache Arrow DataFusion: A Fast, Embeddable, Modular Analytic Query Engine (SIGMOD 2024)",
      authors: "Andrew Lamb et al.",
      takeaway: "The foundational paper explaining DataFusion's LLVM-for-databases thesis, extension-over-forking philosophy, and pull-based Tokio execution trade-offs."
    },
    {
      cat: "Official Docs",
      title: "Apache DataFusion Architecture & Formal Invariants Guide",
      authors: "Apache DataFusion Contributors (docs/source/contributor-guide/)",
      takeaway: "Authoritative reference for workspace layering, Tokio runtime isolation, formal logical/physical schema invariants, and optimizer rule contracts."
    },
    {
      cat: "Apache Blog",
      title: "Aggregating Millions of Groups Fast in Apache Arrow DataFusion",
      authors: "Andrew Lamb, Daniël Heres, Raphael Taylor-Davies",
      takeaway: "Why per-group Box<dyn Accumulator> bottlenecks high-cardinality GROUP BY and how arrow-row + columnar GroupsAccumulator delivered 2–3x speedups."
    },
    {
      cat: "Apache Blog",
      title: "Dynamic Filter Pushdown (Sep 2025) & Late Materialization in arrow-rs Parquet Reads (Dec 2025)",
      authors: "Adrian Garcia Badaracco, Qiwei Huang, Andrew Lamb",
      takeaway: "How runtime TopK/HashJoin bounds + sparse RowSelection masks yield >10x speedups on ClickBench-style queries; paired with July 2026 Sort Pushdown post."
    },
    {
      cat: "Datadog Blog",
      title: "How we extended Apache DataFusion to execute one query across many machines (Oct 2026)",
      authors: "Gabriel Musat Mestre (Datadog Engineering)",
      takeaway: "Origin story of datafusion-distributed: Arrow + Substrait + DataFusion composable stack, physical-plan-only stage splitting, and TPC-H/TPC-DS benchmarks."
    },
    {
      cat: "Datadog Blog",
      title: "Scaling metrics queries for AI workloads with Distributed DataFusion (Nov 2026)",
      authors: "Jayant Shrivastava et al. (Datadog Engineering)",
      takeaway: "Production metrics workloads scanning TB-scale timeseries: distributed dynamic filtering, custom optimizer rules, and 10x latency drop (420ms -> 42.2ms)."
    },
    {
      cat: "GitHub RFC",
      title: "datafusion-distributed #784 (ASF Donation) & apache/datafusion #8139 (Distributed RFC)",
      authors: "Apache DataFusion & datafusion-distributed communities",
      takeaway: "Why interactive streaming (datafusion-distributed) and batch disk-shuffle (Ballista) coexist, plus upstream shared abstractions (range partitioning, dynamic filters, Flight IPC)."
    },
    {
      cat: "GitHub Discussions",
      title: "apache/datafusion: WindowAggExec Streaming, ExecutionPlan Reuse, and libcudf/Velox Integration",
      authors: "Apache DataFusion maintainers",
      takeaway: "Live architectural frontiers: moving metrics from ExecutionPlan into TaskContext, proportional Arrow slice memory accounting, and GPU/external kernel delegation."
    }
  ]
};
