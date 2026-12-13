# Renderer notes

Answers to the M0 questions in [spec.md](spec.md) §M0, measured with three r187 in Chromium on macOS (Apple silicon, Metal). Each answer points at the test that checks it, so a three.js upgrade that changes the answer fails CI.

| Question                                                 | WebGPU                                                                                                              | WebGL2        | Consequence                                                                                                                                                                    |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1,000 instanced rects with per-instance attributes       | One draw call; correct colours                                                                                      | Same          | Batch design stands.                                                                                                                                                           |
| Images agree across backends                             | Yes, exactly (0 difference) once pixel width is computed as below                                                   |               | Exit criterion met.                                                                                                                                                            |
| Vertex buffers per pipeline                              | `maxVertexBuffers` is 8                                                                                             | No such limit | One buffer per slot plus `position` needs 10, which fails pipeline creation on WebGPU. **All nine slots share one interleaved buffer** (stride 36 floats): 2 buffers in total. |
| One interleaved instanced buffer, read by attribute name | Works, identical to per-slot                                                                                        | Works         | This is the default layout (see the row above).                                                                                                                                |
| `fwidth` inside `If` on a varying                        | Compiles; value correct when the whole 2×2 quad takes the branch                                                    | Same          | Undefined by spec, and fails validation in Firefox (see below). Hoist anyway.                                                                                                  |
| Per-object `uniformArray`                                | Each material has its own array; mutating a `Vector4` uploads on the next render                                    | Same          | Mask table can be per batch.                                                                                                                                                   |
| Flat varyings                                            | `varying(n).setInterpolation(InterpolationSamplingType.FLAT)` works                                                 | Same          | Use for style slots.                                                                                                                                                           |
| `toneMapped = false` with `renderer.toneMapping` set     | **Ignored**: tone mapping runs in the output pass over the whole frame (linear 0.5 reads 197 under ACES either way) | Same          | Render UI with `NoToneMapping` (R3F v10: `renderer={{ toneMapping: NoToneMapping }}`; v9: `<Canvas flat>`).                                                                    |
| Canvas blend space                                       | **Linear**: 50 % white over black reads 188, not 128                                                                | Same          | Soft shadow tails and thin edges read lighter than CSS and Unity's gamma UI. See below.                                                                                        |
| Blend space in XR                                        | Pending: Quest check by Jon with `#/colour-card`                                                                    |               |                                                                                                                                                                                |
| `DynamicDrawUsage` instance buffer                       | **Re-uploaded whole on every render**, changed or not (144 KB per frame at 1,000 instances)                         | Same          | Use `StaticDrawUsage` and update ranges (`writeInstance`, `UIRectBatch`): one colour change uploads 144 bytes.                                                                 |
| Transparent, double-sided material                       | **Drawn in two passes** (back faces, then front faces): 2 draw calls per batch                                      | Same          | `forceSinglePass = true` on the UIRect material.                                                                                                                               |

Tests: `tests/gpu/spike/instanced.test.ts`, `tests/gpu/spike/probes.test.ts`, `tests/gpu/spike/colour.test.ts`.

## Details

### Pixel width: do not use `fwidth(d)` directly

The spec ports Unity's `pixelWidth = fwidth(dist) * 1.1`. On the medial axis of a rounded box, where the SDF gradient changes direction, `fwidth(d)` is about 2 instead of 1. In small rects this dims interior pixels. Worse, `fwidth` may use fine or coarse derivatives, and the backends choose differently, so the 1,000-rect image differed by up to 0.62 between WebGPU and WebGL2.

uirect-tsl computes the same quantity from the derivatives of the rect-local position, projected onto the unit SDF gradient `g`, which `sdgRoundedBox` already returns:

```
pw = (|dFdx(p) · g| + |dFdy(p) · g|) * 1.1
```

Where `d` is smooth this equals `fwidth(d)`. Because `p` is affine across a triangle, its derivatives do not depend on fine or coarse evaluation, and the backends then agree exactly. The two derivative calls are hoisted above every branch.

### Derivatives in branches

three's WGSL builder prepends `diagnostic(off, derivative_uniformity);` to every shader, except in Firefox and Deno, which do not support that directive. So `fwidth` inside an `If` compiles in Chrome but would fail WGSL validation in Firefox. Rule 1 (hoist derivatives above any branch) is required, not just tidy.

### Readback orientation

`readRenderTargetPixelsAsync` returns rows top-first on WebGPU and bottom-first on WebGL2. The test helper `renderToFloat` normalises to bottom-first.

### Draw calls and the output pass

Rendering to the canvas costs one extra draw call: `WebGPURenderer` renders the scene into an intermediate target, then runs an output pass (colour-space conversion and tone mapping) to the canvas. Draw counts are therefore measured into a render target. Per-frame counters in `renderer.info` are reset by three's internal animation loop, so they must be read synchronously after `render`.

### Instancing and `positionNode`

`NodeMaterial.setupPosition` applies the `InstancedMesh` transform first and then assigns `positionNode`, which overwrites it. The batch is a `Mesh` with an `InstancedBufferGeometry`, and the rect matrix travels as attributes `m0..m3`. See [roadmap.md](roadmap.md).

### TSL variable names

`.toVar(name)` names are emitted verbatim. A GLSL reserved word such as `out` breaks the WebGL2 backend with a syntax error while WebGPU compiles. Prefix shader variable names (`uirect…`).

### Headless browsers

`chrome-headless-shell` (Playwright's default headless Chromium) cannot present a WebGPU canvas: texture creation fails with "Invalid Texture". Render targets work. The GPU tests run Playwright's full Chromium (`channel: 'chromium'`, new headless mode), which can present one.

On GitHub's Linux runners, Chromium exposes a software WebGPU adapter (SwiftShader). Every render-target test passes on it. Presenting a WebGPU _canvas_, however, reads back zeros or drops the GPU instance, and the next WebGL2 context then fails to create. The canvas tests in `colour.test.ts` detect the software adapter (`isFallbackAdapter`, or SwiftShader in the adapter info) and skip on it. CI covers the canvas measurements on WebGL2 only; local runs on macOS cover both backends.

### Tone mapping

`WebGPURenderer` applies `renderer.toneMapping` and the output colour-space conversion in an output pass after the scene has been drawn into a linear half-float target. Per-material `toneMapped` flags therefore have no effect: under ACES, linear 0.5 reads 197 with `toneMapped` true or false. This confirms what the third-party uikit TSL port reported. The docs will recommend `NoToneMapping` for scenes with UI. A scene that needs tone-mapped 3D content next to untouched UI needs a two-pass setup (for example, UI composited after a tone-mapped scene pass); M7 can look at a helper for that.

`colour.test.ts` pins this behaviour, so a three release that starts honouring `toneMapped` fails the test and prompts an update here.

### Blend space

Both backends blend in linear space, because the scene is drawn into a linear intermediate target before the output pass encodes to sRGB. Unity's UIRect, in a gamma-space UI, and CSS both blend in sRGB. The results:

- Border over fill is composited in sRGB inside the shader (decision 4), so a translucent border over its own fill matches Unity and CSS.
- Everything blended by the framebuffer (rect edges and shadows over the scene) is linear. Anti-aliased edges and shadow tails will look lighter than in Unity. M3's shadow gallery comparison should account for this before treating a difference as a bug.

The `#/colour-card` demo shows a 50 % white-over-black patch beside sRGB 128 and 188 swatches. On screen it matches 188 on both backends. In XR the same card answers the question for the headset's framebuffer. Check it on both backends (`#/colour-card` and `?webgl#/colour-card`), since r187 has XR paths for each.

### Minimum three.js version

The floor is **0.185.0**, the same as R3F v10's. The whole GPU suite passes on 0.185.0 and on 0.187.0, and CI runs it against the floor and the latest release.

- On three < 0.187, `readRenderTargetPixelsAsync` on WebGPU returns rows padded to the 256-byte `bytesPerRow` alignment. The test helper strips the padding. The library doesn't read pixels back, so this doesn't affect it.
- `tsc` (TypeScript 7.0.2) against `@types/three` 0.185.0 did not finish in four minutes and grew past 9 GB of memory. The project therefore typechecks only against the latest `@types/three`, and the floor job in CI swaps only the `three` runtime package.

### Vertex buffer limit

The spec started from one `InstancedBufferAttribute` per slot. On WebGPU each of those is a separate vertex buffer, and devices guarantee only 8 (`maxVertexBuffers`; Chrome on Apple silicon reports exactly 8). The M0 spike read 7 slots plus `position`, exactly 8, and passed. The full material reads all 9 slots, and its pipeline was rejected ("Invalid RenderPipeline"); WebGL2 has no such limit and rendered fine. `createInstanceGeometry` therefore puts all nine slots in one `InstancedInterleavedBuffer` (stride 36 floats) and exposes each as an `InterleavedBufferAttribute` view named `m0..a4`. A style write uploads a range of that buffer. If later features need more per-instance data, the data-texture fallback in the spec still applies, and it does not cost vertex buffers.

### Uploads and update ranges

`Attributes.update` calls the backend's `updateAttribute` whenever an attribute's version has changed **or its usage is `DynamicDrawUsage`**. Both backends then upload the buffer's `updateRanges` if any, otherwise the whole buffer, and clear the ranges. So a `DynamicDrawUsage` buffer is re-uploaded every frame. The instance buffer is `StaticDrawUsage`; a write adds an update range and bumps the version. Ranges queued before the buffer's first upload are not cleared by its creation, so bulk writes should upload whole (no ranges). The reverse also bites: ranges added after a whole upload is queued but before it happens (the batch was culled, or a later flush in the same frame) replace it, because the backends then upload only the ranges. `UIRectBatch` therefore adds no ranges while a whole upload is pending, and clears that state in `onAfterRender`. Measured with `tests/gpu/helpers/uploads.ts`, which counts bytes passed to `queue.writeBuffer` (WebGPU) or `bufferSubData` (WebGL2) for one buffer.

### When the batch syncs

`renderer.render` runs `scene.updateMatrixWorld()`, then `scene.onBeforeRender`, then culling, then each object's `onBeforeRender` just before its draw. A batch that synced only in `onBeforeRender` would never update its bounds once culled. `UIRectBatch` syncs at the end of its own `updateMatrixWorld` (before culling) and again in `onBeforeRender`, which catches rects elsewhere in the graph that update after the batch. For those rects, culling uses bounds one frame old.

### Inset shadow parallax

An inset shadow with a depth offset `oz` is a box in the plane `z = oz` of the rect's frame, seen through the rect. The rect faces +z, toward the viewer, so negative `oz` is behind the surface (Unity's local +z faces into the screen, so Unity values flip sign).

Let `V` be the vector from the fragment toward the eye, in rect-local units. The ray from the eye through surface point `p` reaches `z = oz` at `p + V.xy · oz / V.z`. Coverage is therefore sampled at `p − offset.xy − parallax`, with `parallax = −V.xy / V.z · oz`. This is Unity's formula, because both `V.z` and `oz` change sign between the two conventions. `V.z` is pushed off zero on its own side (±1e-4), so an edge-on view stays finite and a view from behind mirrors the parallax.

`V` is computed in the vertex stage. In view space it is `−position` for a perspective camera and `+z` for an orthographic one: `P[3][3]` is 1 for orthographic and 0 for perspective, and the two are mixed on it. It is brought into the rect's frame by projecting on the columns `Cᵢ` of `modelView · instance`, as `V·Cᵢ / Cᵢ·Cᵢ`. That needs no inverse and is exact for rotation and scale; shear is ignored. Unity uses the camera position in both cases, so in an orthographic view the parallax grows with the rect's distance from the camera axis; here it does not.

### Bevel parallax

The bevel is shaded as a raised height field whose slope is the shading normal's: `strength × smoothRamp`, steepest at the rim and flat where the band meets the plateau. With `u = outer − d` the depth inside the outer edge and `x = clamp(u / width, 0, 1)`, the slope is `strength · (1 − x)²(1 + 2x)`, which integrates to

```
h(u) = strength · width · (x − x³ + x⁴/2)
```

That is 0 at the rim and outside, and `H = strength · width / 2` on the plateau. Lighting and parallax therefore describe one surface, and a stronger bevel is also a deeper one.

The ray toward the eye from base-plane point `p` is at height `z` over `q(z) = p + V.xy · z / |V.z|`, with `|V.z|` held at 1e-4 or more. Using `|V.z|` means a view from behind sees the front mirrored. `bevelParallax` returns the first point, seen from the eye, where the ray is under the surface (`h(q(z)) ≥ z`):

1. A linear search walks from `z = H` down to `0` in 8 steps. The last step always hits, because `h(p) ≥ 0`.
2. Three false-position steps refine the bracket between the last miss and the first hit, and a final interpolation without a further evaluation gives `z*`.

A plateau fragment hits on the first step and shifts by exactly `V.xy / V.z · H`. On the side facing the eye, the rim's ray rises outward through `h = 0`, so the rim stays on the silhouette. On the far side the band foreshortens, and where `strength · slope · tanθ > 1` the rim is hidden behind the plateau. Distances only (no derivatives) are taken, so the search runs inside the fill branch. It costs about 11 SDF evaluations per bevelled fill fragment, in the bevel material variant only.

Unity offsets the whole band by one UV shift, `0.0005 × bevelWidth`, so its rim slides against the alpha edge and its depth ignores the strength (see [unity-issues.md](unity-issues.md) #12 and #14). Head-on, the two are identical, and the reference test checks that.
