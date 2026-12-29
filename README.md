# Apache DataFusion & DataFusion Distributed — Senior Systems Mastery Course

Interactive, mobile-friendly web course and diagnostic quiz suite for **Apache DataFusion** (v53.1+) and **`datafusion-distributed`** (v4.0 / pre-5.0 `main`).

## Live Site (GitHub Pages)

- **URL:** `https://pabadrubio.github.io/datafusion-course/`
- Tip on iPhone / Android: open in Safari/Chrome and tap **Add to Home Screen** for a full-screen app experience with local progress persistence (`localStorage`) and JSON Export/Import sync across devices.

## What's Inside

- **4-Week Structured Study Plan** with checkable milestones, source-code reading tours, and curated primary literature (SIGMOD 2024 paper, Apache DataFusion & Datadog engineering blogs, GitHub Discussions & RFCs).
- **12 Visual Systems Modules**:
  - **Part I — DataFusion Core (M01–M06):** 6-layer crate topology, async/sync query lifecycle, `SessionContext`/`SessionState`/`TaskContext`/`RuntimeEnv` ownership, `PlanProperties` & `EquivalenceProperties` + unified `EnsureRequirements`, Tokio runtime isolation & deadlock-free `distributor_channels`, `MemoryPool`/`DiskManager`/`SpillManager` + `GroupsAccumulator`/hash-seed isolation, 5-layer Parquet pruning + dynamic filters, and formal schema invariants.
  - **Part II — DataFusion Distributed (M07–M12):** Core tenets vs. Ballista/Spark, `DistributedQueryPlanner` invariants + fractional `TaskCountAnnotation(f64)` & Hare union apportionment, Direct vs. Two-Phase salted `NetworkShuffleExec`, dual-plane gRPC/Arrow Flight streaming & 64 MiB demux backpressure, progressive AQE `SamplerExec` & driver-path extrapolation + dial failover + distributed dynamic filtering, and custom leaf codecs/`WorkUnitFeed`/DDSketch observability.
- **72 Confidence-Calibrated Diagnostic Questions** across 5 formats (Architectural MCQ, Multi-Select, Spot the Production Bug, Plan/Math Trace, Sequence Pipeline), plus a **12-Question Principal Review Capstone Exam** and **Calibration Alerts** for high-confidence misses.
- **4 Interactive Visual Simulators:** Parquet 5-Layer Pruning Funnel, `TaskCountAnnotation(f64)` & Hare Union Apportionment, Direct vs. Two-Phase Salted Shuffle Topology, and AQE `SamplerExec` Extrapolation.
