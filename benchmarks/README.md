# Zan Commercial Redline Benchmarks

Cross-platform benchmark suite tracking Zan binary size (`--publish --no-icon`) and runtime hotpath performance (`-O2`) against commercial redlines on Windows, macOS, and Linux.

## Usage

```bash
# Run all size and performance benchmarks (auto-detects build/zanc[.exe])
python benchmarks/run_benchmarks.py

# Run only binary size or only performance benchmarks
python benchmarks/run_benchmarks.py --mode size
python benchmarks/run_benchmarks.py --mode perf

# Specify compiler path and emit JSON report
python benchmarks/run_benchmarks.py --zanc build/zanc.exe --out _scratch/bench.json

# Fail with non-zero exit code if any redline fails
python benchmarks/run_benchmarks.py --strict
```

## Commercial Redlines

| Category | Target | Redline | Benchmark |
|---|---|---|---|
| CLI Binary Size | Minimal `Console.WriteLine` (`--publish --no-icon`) | `<= 20 KB` (`20,480 B`) | `benchmarks/size/cli_min.zan` |
| HTTP Binary Size | Minimal `HttpServer` + `HttpRouter` (`--publish --no-icon`) | `<= 500 KB` (`512,000 B`) | `benchmarks/size/http_min.zan` |
| GUI Binary Size | Minimal GUI application (`--publish --no-icon`) | `<= 1.5 MB` (`1,572,864 B`) | Tracked target (not yet wired in `size/`) |
| HTTP/1.1 Hotpath | `HttpRequest.ParseViewInto` + `HttpRouter.Match` + `HttpResponse.WriteTo` | Baseline throughput & alloc tracking | `benchmarks/perf/http_hotpath.zan` |
| 2D UI Layout (1k nodes) | Style + measure + arrange + dirty-pass over 200 frames | `< 4.0 ms/frame`, `0 glReadPixels` | `benchmarks/perf/ui_layout_1k.zan` |
| 3D Scene Loop (1k objs) | Transform + frustum cull + sort key + 64 KB UBO pack | `0 B` managed alloc/frame | `benchmarks/perf/scene3d_1k.zan` |

Note: `ui_layout_1k.zan` runs headlessly across Windows/macOS/Linux without requiring an OpenGL window or `Gui.App` runtime, allowing deterministic cross-platform CI measurement with zero `glReadPixels`.

## Measured Baseline

Measured on `Windows 10 AMD64` with `zanc 0.2.22 (gen0)`:

### Binary Size (`--publish --no-icon --auto-stdlib`)

| Benchmark | Status | File Size | `.text` Size | Redline | Delta |
|---|---|---:|---:|---:|---:|
| `cli_min` | FAIL | `45,568 B` (`44.5 KB`) | `27,296 B` | `20,480 B` (`20.0 KB`) | `+25,088 B` (`+24.5 KB`) |
| `http_min` | FAIL | `583,168 B` (`569.5 KB`) | `470,320 B` | `512,000 B` (`500.0 KB`) | `+71,168 B` (`+69.5 KB`) |

### Performance (`-O2 --auto-stdlib`)

| Benchmark | Status | Measured Result | Redline |
|---|---|---|---|
| `http_hotpath` | BASELINE | `2,398,438.14 ops/s`, `0.42 us` avg (`0.40 us` P50, `0.50 us` P99), `307 B/op` | Throughput & alloc baseline |
| `ui_layout_1k` | PASS | `0.025 ms` avg (`0.024 ms` P50, `0.038 ms` P99, `0.038 ms` max), `0 B/frame`, `0 glReadPixels` | `< 4.000 ms/frame`, `0 glReadPixels` |
| `scene3d_1k` | PASS | `0.019 ms` avg (`0.018 ms` P50, `0.026 ms` P99, `0.111 ms` max), `0 B/frame` | `0 B` managed alloc/frame |
