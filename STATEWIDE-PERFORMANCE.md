# Statewide search performance benchmarks

Date: 2026-12-31 UTC  
Environment: local static build served on 127.0.0.1, Chromium 1260 headless, 1280×950, fresh browser context per run, Service Worker allowed, no network latency (local only). Baseline is commit `4d01987` (pre-Legal-Database selective indexing, loaded all 89 KSA chapters / all 117 KAR agencies for full-text search). After builds include independently loadable chapter/agency datasets, lazy loading, reusable workers, cached decompression, scoped Smart lookup and the Legal Database preferences.

Raw runs: `benchmarks/*.json`. Each configuration was run three times; table values are medians. Cold startup is `goto waitUntil=load` until the search input is available, and varies with OS/browser process warm-up.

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

## Interpretation (observations)

- **All-laws mode** preserves baseline first-search latency and accuracy while using the new independently loadable workers; median KSA first full-text is essentially unchanged (1,443 → 1,437 ms) and KAR first full-text is within run noise (2,040 → 2,047 ms). Exact citations remain fast and load only the single needed chapter/agency from the global metadata index.
- **Patrol Officer profile** loads only its enabled chapters and agencies: KSA first full-text improves **1,443 → 923 ms (about 36% faster)**, KAR first full-text **2,040 → 1,043 ms (about 49% faster)**, cached files drop from 91→14 KSA chapters and 119→8 KAR agencies, and storage drops 55→38 MB. Subsequent searches are already index-warm and remain ~570 ms KSA / ~83 ms KAR.
- Exact citation searches remain global in both profiles (same chapter/agency fetched on demand), so disabling a chapter or agency does not break citation lookup.
- Benchmark source and raw files are in `benchmarks/`; results are actual measurements from this machine, not projected figures. Local loopback timings will differ from cellular/PWA cold-start conditions on physical devices; WebKit iPhone functional/storage tests are recorded separately in the compliance matrix.
