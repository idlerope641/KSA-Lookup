# Statewide search performance benchmarks

## Current run — 2026-12-31 UTC (Beta build, new-user General Law Enforcement default)

Environment: local static Beta build served on 127.0.0.1, Chromium 1260 headless, 1280×950, fresh browser context per run, Service Worker allowed, no network latency (local only). Harness: `selftest/embed/bench-search-v2.cjs`. Raw runs: `benchmarks/after-general-*.json`, `benchmarks/after-patrol-*.json`, `benchmarks/after-all-*.json`; each configuration was run three times and values below are medians. Cold startup is `goto waitUntil=load` until the search input is available and includes first-run Welcome dismissal; natural search is the first Smart Lookup response for “driver was under the influence of alcohol while driving” after KSA/KAR searches.

| Metric | General Law Enforcement (new-user default) | Patrol Officer | All Kansas Laws |
|---|---:|---:|---:|
| Enabled K.S.A. chapters / K.A.R. agencies | 14 / 7 | 11 / 5 | 89 / 117 |
| Cold application startup | 226 ms | 221 ms | 228 ms |
| Exact KSA citation (`K.S.A. 75-2125`) | 408 ms | 409 ms | 410 ms |
| First KSA full-text search | **923 ms** | **923 ms** | 1,440 ms |
| Subsequent KSA full-text search | 567 ms | 562 ms | 564 ms |
| Exact K.A.R. citation (`K.A.R. 68-1-1b`) | 409 ms | 408 ms | 409 ms |
| First K.A.R. full-text search | **1,035 ms** | **1,034 ms** | 2,051 ms |
| Subsequent K.A.R. full-text search | 83 ms | 83 ms | 84 ms |
| First natural-language Smart Lookup | 1,903 ms | 1,869 ms | 1,998 ms |
| JS heap after searches (`performance.memory`) | 70 MB | 71 MB | 87 MB |
| Browser storage usage | **39 MB** | **39 MB** | 56 MB |
| KSA chapter files cached after searches | **17** | **14** | 91 |
| KAR agency files cached after searches | **10** | **8** | 119 |
| Service-worker shell cache files (`kslaw-beta-v8`) | 27 | 27 | 27 |

### Interpretation (observations vs. inferences)

- **Observed:** the default General profile (14 chapters / 7 agencies) matches Patrol-level first-search latency: KSA first full-text **923 ms** vs. **1,440 ms** for all laws (about 36% faster), KAR first full-text **1,035 ms** vs. **2,051 ms** (about 50% faster), cached files **17/10** vs. **91/119**, and storage **39 MB** vs. **56 MB**. Heap is **70 MB** vs. **87 MB**.
- **Observed:** exact citations remain fast and global in every profile because the lightweight metadata index resolves the single chapter/agency on demand; disabling a chapter or agency does not break exact citation lookup.
- **Observed:** subsequent searches are warm-index operations and remain ~562–567 ms KSA and ~83–84 ms KAR across profiles.
- **Inference:** selective/lazy loading, not the specific preset label, drives the storage/latency improvement. General Law Enforcement gives a broader field default than Patrol while retaining the same selective-loading gains.
- **Not measured here:** cellular/PWA cold-start latency, physical iPhone/Android hardware, Safari/WebKit JS engine timings. Functional/storage WebKit iPhone checks are recorded separately; local loopback timings overstate field performance.

## Prior baseline comparison — commit `4d01987` vs. selective-loading build (2026-12-30)

Environment: local static build served on 127.0.0.1, Chromium 1260 headless, 1280×950, fresh browser context per run, Service Worker allowed. Baseline is commit `4d01987` (pre-Legal-Database selective indexing, loaded all 89 KSA chapters / all 117 KAR agencies for full-text search). Raw runs: `benchmarks/before-*.json`, `benchmarks/after-all-*.json`, `benchmarks/after-patrol-*.json` (older harness runs retained for history).

| Metric | Before — All laws | After — All laws | After — Patrol Officer profile |
|---|---:|---:|---:|
| Cold application startup | 349 ms | 241 ms | 256 ms |
| Exact KSA citation (`K.S.A. 75-2125`) | 411 ms | 427 ms | 408 ms |
| First KSA full-text search | 1,443 ms | 1,437 ms | **923 ms** |
| Subsequent KSA full-text search | 572 ms | 567 ms | 572 ms |
| Exact K.A.R. citation (`K.A.R. 68-1-1b`) | 410 ms | 411 ms | 408 ms |
| First K.A.R. full-text search | 2,040 ms | 2,047 ms | **1,043 ms** |
| Subsequent K.A.R. full-text search | 83 ms | 83 ms | 83 ms |
| Heap after searches | 49 MB | 56 MB | 47 MB |
| Browser storage usage | 55 MB | 56 MB | **38 MB** |
| KSA cached files after searches | 91 | 91 | **14** |
| KAR cached files after searches | 119 | 119 | **8** |

### Prior interpretation

- All-laws mode preserved first-search latency while using independently loadable workers; exact citations remained fast and loaded only the needed chapter/agency.
- Selective profiles improved first KSA full-text search from 1,443 ms to 923 ms and first KAR full-text search from 2,040 ms to 1,043 ms.
- These historical runs are superseded for current release reporting by the 2026-12-31 Beta table above, which adds the new-user General Law Enforcement default and natural-language Smart Lookup latency.
