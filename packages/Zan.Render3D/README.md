# Zan.Render3D

The 3D foundation layer shared by Zan.Game and Zan.Gui.Cad. It has no dependencies and does not touch the GUI or the window. It is split into four sub-namespaces, and you `using` only the ones you need (rule 18):

| Namespace | Contents |
|---|---|
| `Render3D.Abstractions` | `IGpuViewport` (unified 3D viewport host: get / release a GL frame, present the software fallback) and `GpuViewportFrame` |
| `Render3D.Embedding` | `Viewport3DHost` and `IViewportScene3D`: embed any 3D scene into a rectangle on a GUI surface. GPU first, with an automatic fall back to the CPU soft rasterizer when GL is unavailable |
| `Render3D.Software` | `SoftRaster3D`: CPU soft rasterizer with a depth buffer, homogeneous near-plane clipping plus 6 clip planes, Unlit / Flat / Lambert shading, culling, wireframe, ID picking, and a native bitmap header for `GuiRuntime.BlitPixels` |
| `Render3D.Quality` | `RenderDeviceTier3D` / `GpuBackendKind3D` / `RenderQualityBudget3D` / `RenderQualityProfile3D` (quality tiers, DRS feedback loop, capability negotiation) and `SkinningLimits3D` (bone uniform budget) |

Implementations: `Game.Graphics.Gpu.GameGpuViewport` and `Gui.Cad.Gpu.CadGpuViewport`. Game's CPU path for simple scenes is `Game.Render3D.Software.SoftRenderer3D`. CAD's CPU path is `Gui.Cad.Gpu.CadSoftEngine`, which `CadViewport.Begin3D/DrawMesh3D/Pick*` route to automatically.

## Platforms without a GPU and the CPU fallback

iOS now gets `Gui.Platform.Ios.IosGlContext`: EAGL (system GLES 3.0, falling back to 2.0) rendering into an IOSurface-backed FBO that the view's CALayer shows directly, with no `CAEAGLLayer` and no readback. It has not yet been verified on a device.

WASM now gets `Gui.Platform.Wasm.WebGlContext` (WebGL2, see below) when the browser offers WebGL2 on an `OffscreenCanvas` in the worker; without it, or with `?webgl=0`, WASM falls back to the CPU like headless targets. Headless targets get `FallbackGlContext` (no GL), and so does any CPU surface. On these:

- CAD 3D (solids, sharp edges, clip planes, selection highlight, X-ray) and 3D picking go through `SoftRaster3D`. Its lighting matches the GPU shader `FsSolid3D` (three-point lighting with a half-Lambert wrap term). 2D picking uses geometric hit tests on lines, arcs and fills. 2D drawing still uses the GuiRuntime CPU line and circle routines (no fills or line types).
- Game: `SoftRenderer3D` covers depth, Lambert vertex lighting (ambient plus up to 3 directional lights), albedo and vertex colors, culling modes, and blending for the transparent layer. Textures, shadows, point and spot lights, PBR / material effects and skinning still need the GPU pipeline.

## Feasibility of iOS (GLES / Metal) and WASM (WebGL2)

All GL shaders already switch to `#version 300 es` via `GuiRuntime.GpuIsGles()` / `GlslHeader`. Both GLES 3.0 and WebGL2 can use them directly. The real work is creating the context and the function table:

- **iOS + ANGLE (Metal backend). Recommended first.** ANGLE provides `libEGL` / `libGLESv2` (GLES 3.0 on Metal). The existing `Gui.Platform.Gles.EglGlContext` / `GlesGlBindings` can be reused almost unchanged: dlopen the two libraries and give the EGL surface the `CAMetalLayer` pointer. Cost: ship about 10 MB of dylibs. Benefit: no deprecated API and no second shading language.
- **iOS + EAGL (system GLES 3.0).** Zero dependencies. Create the `EAGLContext` (kEAGLRenderingAPIOpenGLES3) and the `CAEAGLLayer` renderbuffer through the ObjC runtime (the same `objc_msgSend` path the macOS platform layer uses), and present with `presentRenderbuffer:`. GLES has been deprecated since iOS 12 but still works and is accepted by the App Store. Use this as the zero-dependency fallback.
- **Native iOS Metal.** This needs a second shader set in MSL. The current `GuiGlSlot` function-table contract is GL-shaped throughout (VAO / FBO / uniform location), so Metal requires a backend abstraction layer above `IGpuViewport` first. The cost is high, so treat it as a long-term direction.
- **WASM + WebGL2. Implemented** (`packages/Zan.Gui/src/Gui/Platform/Wasm/WebGl*.zan` plus `ZanWebGl` in `toolchain/wasm32/web/zan-gui-worker.js`). WASM has no dlsym and the module may import nothing beyond WASI, so `WebGlProcs.GetProc` hands out `[UnmanagedCallersOnly]` stubs for every GL entry that `GuiGlBindings`, Zan.Game `GlApi` and `CadGlBridge` use. Each stub appends int32 words `[op | argc << 8, args...]` to a 256 KiB command buffer in linear memory. The buffer reaches the worker in batches through the `/dev/zan-gui` `fd_write` (`OpGlBatch`), and the worker replays them on its own `OffscreenCanvas` WebGL2 context. Object names are allocated on the Zan side and small uniform or buffer uploads are inlined, so a frame crosses the boundary only at present or at a sync point (a call with a return value, or one that reads or writes caller memory). The blocking main loop did not have to change. Present calls `transferToImageBitmap()`, the bitmap goes to the page in one message (`present_bitmap`), and the page draws it with `drawImage`. This replaces the `putImageData` copy of the CPU path and its extra frame of latency. The worker emulates `TEXTURE_SWIZZLE` and BGRA uploads by swapping bytes, maps unsized formats, and drops caps that WebGL2 lacks. Node tests (`tests/wasm32/gui_webgl_smoke.mjs`, against a WebGL2 mock) cover the protocol, the GPU-or-CPU decision and batching. Pixels, real driver behaviour, Safari and Firefox `OffscreenCanvas` support, and latency need a real browser.

## Skinning bone uniform limit (Apple GL 4.1 check)

`uniform mat4 uBones[64]` uses 256 vec4. Adding the other uniforms of the skinned vertex shader brings the total to 270 vec4.

- Apple GL 4.1 (Intel / AMD / Apple Silicon) reports `GL_MAX_VERTEX_UNIFORM_COMPONENTS = 4096` (1024 vec4), so 64 bones are **safe**.
- The spec minimums for GL 3.3 core (1024 components), GLES 3.0 and WebGL2 (256 vec4) **cannot hold** 64 bones. Some Adreno drivers report exactly 256.
- Mitigation is in place: `GameGpuState.ResolveSkinBoneLimit` queries `GL_MAX_VERTEX_UNIFORM_VECTORS` (falling back to `COMPONENTS/4`) once per context epoch. `SkinningLimits3D` converts that to a bone count, clamped to [16, 64]; at 256 vec4 it gives 58. The skinned and shadow-skinned shaders are generated with that array length, and uploads are clamped to the same number.

## Evaluation of the 3D classes deleted in 0ee2b5af9

| Class | Decision |
|---|---|
| `Render3D/Platform/*`, `GpuFeatureTier3D`, `ShaderFeatureMatrix3D`, `RenderQualityBudget3D`, `RenderDeviceTier3D`, `CrossPlatformQualityProfile3D` | **Merged and restored** as `Render3D.Quality` (tiers + backend + budget + DRS + negotiation), connected to `Renderer3D.ApplyQuality`: shadows, light cap, post-processing, LOD bias, auxiliary texture decode cap |
| `FrustumLodSelector3D` / `LodTierSpec3D` / `LodActorState3D` | Hysteresis LOD already existed as `LodGroup3D`. Its missing piece was the quality bias, which is **now connected**: `SceneNode.Lod` lets `RenderPlan` pick a mesh each frame by `distance × LodBias`, and anything beyond the cull distance is culled |
| `CameraJuice3D` / `CameraShakeImpulse3D` | **Merged and restored** as `Game.Render3D.CameraJuice3D` (Trauma² shake, roll, HitStop, FOV kick, shake scaling for accessibility) |
| `GpuTextureStreamingBudget3D` / `StreamingTextureSlot3D` | The old class only simulated mip residency and nothing ever uploaded textures from it, so it is not restored. It is replaced by `RenderQualityBudget3D.MaxTextureDim` driving `GameGpuResources.AuxTexMaxDim` (downsampled decode through `ImageCodec.ViewMax`) |
| `OcclusionQueryBudget3D` / `OcclusionActorRecord3D` | Not restored: the current GL function table has no query objects (GenQueries / BeginQuery), so the budget class would have no producer. Culling is already covered by the frustum, `OctreeIndex3D` and the LOD cull distance |
| `RagdollBlendState3D` / `LocomotionBlend2D3D` | Not restored: these belong to animation, not rendering. There is no ragdoll physics solver to consume the weights, and 2D blending belongs in `Game.Animation` (`LayeredAnimator3D` / `AnimationStateMachine`). They are left for animation work |

## Frame pacing and dynamic resolution

Use `ApplyQuality` to choose shadow, texture, light and pixel budgets. Then call
`EnableDynamicResolution(tier, refreshHz)` when the display rate changes. The
`fps-3d` template selects DesktopBalanced on desktop GPUs and the platform
preset on mobile. The stage draws the HUD at the window resolution.

The shared scale controller counts explicit work samples from `SampleFrameMs`
once. The next `TickFrame` skips the automatic interval sample in that case.
When only display intervals are available, sustained on-time presentation
permits a trial quality increase after three recovery windows. This lets a
VSync-paced scene recover after temporary overload. An interval of at least
250 ms resets the consecutive-frame counters, as after a pause.

## Performance benchmark

`tests/conformance/render3d_perf_bench.zan`: under ctest it runs a small-scale smoke test, and stdout prints only the PASS line. Set `ZAN_BENCH3D=1` to run the full set at 1920×1080 and 3840×2160 (the physical framebuffer of a 1080p logical window at Retina 2×) with 20 frames after warm-up; the timing table goes to stderr, with the internal scale and ok/MISS against the 120 Hz (8.33 ms) and 144 Hz (6.94 ms) budgets:

```
build/zanc tests/conformance/render3d_perf_bench.zan --auto-stdlib -o _scratch/bench && ZAN_BENCH3D=1 _scratch/bench
```

Columns: build = `RenderPlan.Build` (traversal + culling + LOD + sorting); draw = `Renderer3D.Draw` (CPU submission + uniforms + instance upload); gpu = the wait on the following `GameGpuFrameStats.FinishGpu` (glFinish, no pixel readback); allocB = bytes allocated per frame; draws/inst/prog/tex/state = actual GL draw calls / instances / program, texture and render-state switches (`Game.Graphics.Gpu.GameGpuFrameStats`); matAp/matUp/vfxUp = material applies and uniform-group re-uploads.

For CPU comparisons, `ZAN_BENCH3D=cpu` adds `blit-only` rows for copying an
opaque framebuffer into a CPU surface. Window presentation is outside that timer.
For picking, compare the `cad-gpu` and `cad-cpu` pick rows at a fixed object count.
They include the synchronous ID lookup. GPU readback time is part of `draw` here.
Both paths cache face bounds until the mesh changes and reject boxes outside the
pick window before rasterization. The GPU reuses a 33×33 color and depth target
for radii up to 16 pixels, with the original viewport shifted to the cursor.

Round one was at 1280×720. Measured on an Apple M-series machine with GL 4.1 on Metal, as the median of 3 interleaved runs ("before" = HEAD with the four 3D commits starting at 2abe8892f reverted; total in ms):

| Scene | Before | Now | Main reason |
|---|---|---|---|
| 20k items + shadows | 17.9 (80 draws, 1152 B/frame) | 7.3 (12 draws, 0 B) | 64-bit sort keys, identity-parent fast path, CPU shading skipped under GPU lighting, batches at least one instancing chunk |
| 20k items, no shadows | 13.2 | 5.3 | Same |
| 5k items + shadows | 8.5 | 2.9 | Same |
| 50 skinned characters | 2.7 | 1.7 | Zero per-frame allocation |
| CAD GPU 2000 solids, orbit | 3.6 | 3.0 | Within noise (path unchanged) |
| CAD CPU 300 solids, orbit | 21.1 (first version) | 13.3 | Early rejection, row span narrowing, constant-color fast path |
| SoftRenderer3D 1000 items | 20.5 (first version) | 16.0 | Same |

Known remaining bottleneck: on the CPU backend, `GuiRuntime.BlitPixels` copies a native bitmap into a new `GuiBitmap` every time the serial changes (3.6 MB per frame at 1280×720). Fixing that requires a direct native-pixel path in the Gui Graphics layer.

### 4K / high refresh rate

Apple M4 Pro, GL 4.1 on Metal, median of 4–5 interleaved runs. total = build + draw + gpu (serial upper bound; in a real pipelined frame CPU and GPU overlap, so the frame time is close to max(CPU, GPU)). "Before" is the same baseline as above.

| Scene @ 3840×2160 | Before | Now | Internal scale | 120 / 144 Hz |
|---|---|---|---|---|
| 1k items + shadows | 2.72 | 2.21 | 1.0 | ok / ok |
| 5k items + shadows | 6.16 | 4.65 | 1.0 | ok / ok |
| 5k + LOD, Balanced tier (auto pixel budget) | — | 2.46 | 0.67 | ok / ok |
| 20k items + shadows, native | 18.35 | 9.70 | 1.0 | MISS / MISS |
| 20k + LOD, fixed 0.5 | — | 6.27 | 0.5 | ok / ok |
| 20k + LOD, dynamic resolution at 120 Hz | — | 6.17 | settles at 0.53–0.67 | ok / ok |
| 50 skinned characters | 2.08 | 2.20 | 1.0 | ok / ok |
| CAD GPU 2000 solids, orbit | 3.32 | 2.62 | MSAA 2× | ok / ok |
| CAD GPU 2000 solids, pan | 3.45 | 2.61 | MSAA 2× | ok / ok |
| CAD CPU 300 solids, orbit | — | 84.7 | — | MISS (CPU fallback) |
| SoftRenderer3D 1000 items | — | 68.4 | — | MISS (CPU fallback) |

At 1920×1080 everything except 20k items + shadows (8.62) fits 120 Hz. The 20k row was 18.49 before.

Mechanisms:
- **Resolution scaling tied to quality tiers.** `RenderQualityBudget3D.MaxPixels` sets each tier's internal pixel budget: DesktopHigh ≈ 2880×1620, Balanced ≈ 2560×1440, LaptopIntegrated 1080p, mobile lower. At 4K that is an internal scale of 0.75 / 0.67 / 0.5; at 1080p it stays native. `Renderer3D.ApplyQuality` writes `RenderScale` / `MaxRenderPixels`. `Draw` draws the whole 3D frame into a reduced target, then a linear upscale brings it back to the canvas, while the 2D HUD stays at native resolution.
- **Dynamic resolution.** `Renderer3D.EnableDynamicResolution(tier, refreshHz)`: the frame-time target comes from the refresh rate. Under sustained overload it lowers resolution first (a relative factor between [MinRenderScale, 1]); once at the floor it adds LOD bias (capped at base × `LodBoostMax`). With headroom it gives back LOD first, then raises resolution. Repeated oscillation doubles the up-step wait (`AdaptiveBackoff`).
- **Only the 3D viewport is resampled.** The background copy into the reduced target and the upscale both touch only the current clip region, so 2D content outside the viewport is unchanged pixel for pixel (`tests/conformance/game_3d_render_scale.zan`). If the caller has already opened a reduced or offscreen target for post-processing, `Draw` reuses it. With `KeepScaledTarget`, `PostProcess3D` does the upscale as part of post-processing.
- **CAD MSAA.** Above 2560×1440, CAD caps the 3D FBO's MSAA at 2×. At 4K, 4× doubles fill and resolve bandwidth while the pixels are already fine; GPU time dropped from 3.6–5.2 ms to about 1.1 ms.
- **No CPU round trip.** Game 3D and CAD draw straight into the surface FBO. On macOS the display-link vsync plus IOSurface blit path (f16066c5e) presents it with zero `glReadPixels`. The only readback is CAD picking, which reads only the pick region.

Measured conclusions:
- On M-series machines the item fields are mainly limited by vertex and instancing work. The reduced path also has a fixed 4K overhead of about 0.2–0.5 ms (the background copy plus the upscale blit), so a fixed 0.75 scale gives little gain when the scene is not fill-bound. Dynamic resolution plus LOD is the real lever for 20k.
- The CPU fallbacks were 68–85 ms at 4K before the next section (now 13–17 ms).

### CPU fallback: parallel raster + internal resolution

`ZAN_BENCH3D=cpu` runs only the CPU fallback (1080p / 4K, median of 3; the first row of each resolution is a 1:1 `BlitPixels` blit for reference; that is the Gui layer's cost and is included in every total).

| Scene | Before | Now | Internal scale | 60 Hz |
|---|---|---|---|---|
| CAD 300 solids orbit @1080p | 26.7 | 5.8 | 1.0 | ok |
| SoftRenderer3D 1000 items @1080p | 26.0 | 11.4 (serial 24.3) | 1.0 | ok |
| SoftRenderer3D 1000 items @1080p, dynamic resolution at 60 Hz | — | 8.4 | 1.0 + LOD | ok |
| CAD 300 solids orbit @4K | 89.1 | 13.4 | 0.5 (default budget) | ok |
| SoftRenderer3D 1000 items @4K | 69.2 | 16.5 | 0.5 (default budget) | ok |
| SoftRenderer3D 1000 items @4K, dynamic resolution at 60 Hz | — | 13.5 | 0.5 + LOD | ok |

The before column was measured on the Gui of the time; its 1:1 blit took 3.2 / 14.4 ms. Today's Gui blit takes 1.2 / 4.5 ms (that change came from the 2D session). Raster-only time (total minus blit): CAD 1080p 23.5 → 4.6, CAD 4K 74.7 → about 9.

- **Parallel rasterisation (SoftRaster3D).** Triangles and lines are clipped, projected and shaded, then recorded as fixed-length commands in native memory. `Flush` hands the commands to the `Parallel.ForRange` worker pool in row bands; each band runs all commands in submission order, so blend and depth order is unchanged. Per-pixel results depend only on pixel coordinates, so parallel and serial output are bit-identical: colour, depth, IDs and pixel counts (`tests/conformance/render3d_softraster_parallel.zan`, including the mid-frame flush when the 16384-command buffer overflows). Buffer reads, clears, bitmap fetches and resizes flush automatically. Clears and upscaling are also parallel by rows. `ParallelRaster = false` falls back to serial, and single-core / WASM machines are serial automatically.
- **Internal resolution.** `Render3D.Quality.RenderScaleController3D` is the same set of rules as the GPU `Renderer3D` (fixed scale / pixel budget / dynamic resolution that lowers scale first, then raises LOD bias). `SoftRenderer3D.Scale` and `CadViewport.SoftwareRenderScale()` default to a 1920×1080 pixel budget, so a 4K target automatically rasterises at 0.5. `SoftRaster3D.PresentScaled(w, h)` upscales bilinearly in parallel inside its own output buffer and the caller still blits 1:1, so nothing depends on the Gui layer's scaled blit. `SoftRenderer3D.EnableDynamicResolution(hz)` writes LOD bias into `plan.LodBias` (effective from the next frame's Build). CAD meshes have no LOD, so dynamic resolution there only adjusts scale. Picking always runs at native resolution.
- **Parallel geometry front end (deferred geometry).** With `SoftRaster3D.DeferGeometry = true`, `DrawTriangles` / `DrawLines` only record a 432-byte state snapshot (matrices, clip planes, lights, shading / blend / scissor state) plus the mesh pointers. At `Flush`, draws are split into jobs of at most 512 primitives. Each job gets its own slice of one shared command arena, sized by a prefix sum of estimates (one command per primitive plus 1/8 for clip fan-out). `Parallel.ForRange` runs transform / clip / cull / shade for all jobs on the worker pool, with one `SoftGeometry3D` front end per chunk. A job whose clip fan-out outgrows its estimate is redone on the calling thread into an overflow region sized for the worst case. Rasterisation then runs in row bands over the jobs in submission order, so output, `TrianglesDrawn` / `LinesDrawn` / `DrawsWithOutput` and pixel counts are bit-identical to the immediate serial path. That includes the overflow redo, clip planes and jobs that split a large indexed mesh (`render3d_softraster_parallel`). The caller guarantees the mesh memory stays unchanged until `Flush`. `SoftRenderer3D.RenderInto` turns it on and flushes before returning. The CAD view turns it on in `Begin3D`, and the CAD mesh upload / destroy paths call `CadSoftEngine.FlushPending()` first. Picking stays immediate. In immediate mode, `Draw*` runs the same front end on the calling thread.
