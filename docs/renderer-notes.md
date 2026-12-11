# Renderer notes

Answers to the M0 questions in [spec.md](spec.md) §M0, measured with three r187 in Chromium on macOS (Apple silicon, Metal). Each answer points at the test that checks it, so a three.js upgrade that changes the answer fails CI.

| Question                                                 | WebGPU                                                                           | WebGL2 | Consequence                                                                   |
| -------------------------------------------------------- | -------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------- |
| 1,000 instanced rects with per-instance attributes       | One draw call; correct colours                                                   | Same   | Batch design stands.                                                          |
| Images agree across backends                             | Yes, exactly (0 difference) once pixel width is computed as below                |        | Exit criterion met.                                                           |
| One interleaved instanced buffer, read by attribute name | Works                                                                            | Works  | Kept as an optimisation; per-slot attributes stay the default.                |
| `fwidth` inside `If` on a varying                        | Compiles; value correct when the whole 2×2 quad takes the branch                 | Same   | Undefined by spec, and fails validation in Firefox (see below). Hoist anyway. |
| Per-object `uniformArray`                                | Each material has its own array; mutating a `Vector4` uploads on the next render | Same   | Mask table can be per batch.                                                  |
| Flat varyings                                            | `varying(n).setInterpolation(InterpolationSamplingType.FLAT)` works              | Same   | Use for style slots.                                                          |

Tests: `tests/gpu/spike/instanced.test.ts`, `tests/gpu/spike/probes.test.ts`.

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
