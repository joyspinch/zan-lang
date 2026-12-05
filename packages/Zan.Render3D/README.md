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

iOS, WASM and headless targets currently get `FallbackGlContext` (no GL), and so does any CPU surface. On these:

- CAD 3D (solids, sharp edges, clip planes, selection highlight, X-ray) and 3D picking go through `SoftRaster3D`. Its lighting matches the GPU shader `FsSolid3D` (three-point lighting with a half-Lambert wrap term). 2D picking uses geometric hit tests on lines, arcs and fills. 2D drawing still uses the GuiRuntime CPU line and circle routines (no fills or line types).
- Game: `SoftRenderer3D` covers depth, Lambert vertex lighting (ambient plus up to 3 directional lights), albedo and vertex colors, culling modes, and blending for the transparent layer. Textures, shadows, point and spot lights, PBR / material effects and skinning still need the GPU pipeline.

## Feasibility of iOS (GLES / Metal) and WASM (WebGL2)

All GL shaders already switch to `#version 300 es` via `GuiRuntime.GpuIsGles()` / `GlslHeader`. Both GLES 3.0 and WebGL2 can use them directly. The real work is creating the context and the function table:

- **iOS + ANGLE (Metal backend). Recommended first.** ANGLE provides `libEGL` / `libGLESv2` (GLES 3.0 on Metal). The existing `Gui.Platform.Gles.EglGlContext` / `GlesGlBindings` can be reused almost unchanged: dlopen the two libraries and give the EGL surface the `CAMetalLayer` pointer. Cost: ship about 10 MB of dylibs. Benefit: no deprecated API and no second shading language.
- **iOS + EAGL (system GLES 3.0).** Zero dependencies. Create the `EAGLContext` (kEAGLRenderingAPIOpenGLES3) and the `CAEAGLLayer` renderbuffer through the ObjC runtime (the same `objc_msgSend` path the macOS platform layer uses), and present with `presentRenderbuffer:`. GLES has been deprecated since iOS 12 but still works and is accepted by the App Store. Use this as the zero-dependency fallback.
- **Native iOS Metal.** This needs a second shader set in MSL. The current `GuiGlSlot` function-table contract is GL-shaped throughout (VAO / FBO / uniform location), so Metal requires a backend abstraction layer above `IGpuViewport` first. The cost is high, so treat it as a long-term direction.
- **WASM + WebGL2. Feasible, but the main loop must change.** WebGL2 has GLES 3.0 semantics (MSAA renderbuffers, `BlitFramebuffer` and small-window `ReadPixels` picking are all available). A WASM `IGlBindingsPlatform` must fill the `GuiGlSlot` table with JS imports, because WASM has no dlsym. The biggest structural change is that the GUI main loop has to become event-driven and yield to `requestAnimationFrame` instead of blocking in a loop. The vertex uniform minimum is 256 vec4, which the adaptive bone count below already handles. Until then, WASM uses the pure-Zan soft rasterizer.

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
