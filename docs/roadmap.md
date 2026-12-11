# uirect-tsl roadmap

Source design: [spec.md](spec.md). Detailed plans live in [plans/](plans/).

## Decisions (confirmed 2026-12-11)

1. **Prop names:** CSS and uikit names (`backgroundColor`, `borderRadius`, `boxShadow`).
2. **Shadow spread:** CSS semantics. A spread of 10 grows the shadow by 10 on each side (Unity grew it by 5).
3. **Renderer scope:** `WebGPURenderer` only, on its WebGPU and WebGL2 backends.
4. **Compositing space:** border over fill is composited in sRGB inside the shader, using three's exact sRGB transfer functions rather than Unity's `pow 2.2`.
5. **Repository:** a separate MIT repo, cross-linked with UIRect.

## Refinement found while planning

In three r187, `NodeMaterial.setupPosition` applies the `InstancedMesh` instance transform and then assigns `positionNode`, which overwrites it. Quad growth for borders and shadows needs `positionNode`, so the batch is a plain `Mesh` with an `InstancedBufferGeometry` rather than an `InstancedMesh`. The rect matrix is carried as four instanced vec4 attributes (`m0..m3`, columns) and applied by the material. The attribute budget is unchanged (10 of 16 slots). Every per-instance slot is read by attribute name, so one material serves every batch with the same feature key.

## Milestones

Detailed plans for M2 onward are written after M0's `docs/renderer-notes.md` answers the renderer questions.

### What M0 changed for later milestones

See [renderer-notes.md](renderer-notes.md) for evidence.

- **Pixel width (M1 onward):** compute `pw = (|dFdx(p)·g| + |dFdy(p)·g|) · 1.1` from the SDF gradient `g`, not `fwidth(d) · 1.1`. The two agree where the SDF is smooth, but `fwidth(d)` doubles on the medial axis and made the backends disagree.
- **Derivatives (all milestones):** hoisting is mandatory. three disables WGSL's derivative-uniformity check except in Firefox, where a derivative inside a branch fails validation.
- **Style slots (M1, M2):** pass them as flat varyings (`setInterpolation(InterpolationSamplingType.FLAT)`), which works on both backends. All nine slots live in **one interleaved buffer** (stride 36): WebGPU allows only 8 vertex buffers per pipeline, and one buffer per slot needed 10 (found in M1). M2's update ranges apply to that buffer.
- **Mask table (M5):** a per-batch `uniformArray` works, and mutating its `Vector4`s uploads on the next render.
- **Tone mapping (M4 docs):** `toneMapped = false` is ignored, so the README tells users to render UI with `NoToneMapping`. M7 may add a two-pass helper.
- **Blend space (M3, M4):** the framebuffer blends in linear space, so edge and shadow tails read lighter than in Unity and CSS. M3's shadow-gallery comparison accounts for this before treating a difference as a bug.
- **Test infrastructure:** GPU tests run in full headless Chromium on both backends locally and in CI (software WebGPU on Linux). Draw counts are taken into a render target, because the canvas adds an output-pass draw.

### M0: Spike and scaffold — plan: [2026-12-11-m0-m1](plans/2026-12-11-m0-m1.md)

- [x] Scaffold: pnpm, TypeScript, three-entry build, vitest (node + browser), `examples/` app on R3F v10 beta
- [x] 1,000 instanced SDF rects on WebGPU and WebGL2
- [x] Interleaved instanced buffer probe
- [x] `fwidth` inside `If` probe
- [x] Per-object `uniformArray` and flat varyings probe
- [x] Tone mapping and framebuffer blend space on canvas
- [ ] Blend space in XR (Quest check by Jon, `#/colour-card`)
- [x] Pin the minimum three.js version; CI against the latest release

### M1: Fill and border nodes — plan: [2026-12-11-m0-m1](plans/2026-12-11-m0-m1.md)

- [x] `smoothRamp`, `edgeCoverage`, `sdgRoundedBox`, `border`, `over` with CPU twins
- [x] Node-versus-reference GPU harness
- [x] `createUIRectMaterial`, fill mode
- [x] Demos: style grid, hairline at distance, grazing-angle orbit
- [ ] Style grid compared by eye with a Unity capture (Jon)
- [ ] No shimmer on the 0.5-unit border while orbiting (Jon, eye check)

### M2: Batch and instance store (plan: docs/plans/2026-12-11-m2.md)

- [x] `UIRectBatch` (Mesh + InstancedBufferGeometry, one interleaved instance buffer): capacity growth, update ranges, rebuild on topology change
- [x] `UIRect` proxy: style state, `setStyle`, matrix dirty tracking through `updateMatrixWorld`
- [x] Paint order: `zIndex`, insertion order, per-rect instance run
- [x] Bounding sphere for frustum culling
- [x] `raycast` with the CPU SDF hit test
- [x] Port `mergeStyle` and the `UIRectStyleTests` cases

Exit: 10,000 rects draw in one call, and changing one rect's colour uploads only that rect's range. **Met** (`tests/gpu/batch.test.ts`: 1 draw call; 144 bytes uploaded, both backends).

What M2 changed for later milestones:

- The instance buffer is `StaticDrawUsage`: three r187 re-uploads `DynamicDrawUsage` buffers every render. Writes use update ranges.
- The material sets `forceSinglePass`: three drew it twice (transparent and double-sided).
- Shadow instances (modes 1 and 2) are packed in paint order now; the material zeroes their opacity until M3 replaces that guard with the shadow branches.
- `lerpStyle` is in core (its tests are `UIRectStyleTests`), so M4 only binds it.
- Restyling all 10,000 rects in a frame costs 3.6 ms of JS on an Apple-silicon Mac; one rect 0.1 ms.

### M3: Shadows

Detailed plan: [`plans/2026-12-11-m3.md`](plans/2026-12-11-m3.md).

- [x] `erf`, `roundedBoxShadow`, `blurredRoundedBoxCoverage` with reference twins
- [x] Shadow reference vs brute-force Gaussian convolution
- [x] Drop-shadow instances: vertex growth, offset in the matrix, spread clamps (CSS spread)
- [x] Inset-shadow instances with Z parallax, signs re-derived for three's axes
- [x] Port `lerpStyle` with index-matched shadows and the `UIRectShadowTests` cases (done in M2; the other `UIRectShadowTests` cases are Unity serialisation migrations)

Exit: the shadow gallery matches Unity, with no banding at corners under small blur and no seams where corner radii differ. **No banding or seams: met** (`tests/unit/reference/shadow.test.ts` against brute-force convolution, including radius 40 under σ 1 and a 10-unit bar with corners 0/40, which clamp to 0/5; `tests/gpu/shadows.test.ts` checks every pixel against the twin on both backends). **Unity comparison: pending Jon** (`examples/#/shadows`).

What M3 changed for later milestones:

- Unity's four strata are a coarse quadrature: up to about 8.5/255 from a true Gaussian, peaking near σ/radius ≈ 0.12 (radius 20, blur 5) as a small bump along each edge just past the corner. At that ratio six strata give 4.3/255 and eight 2.7/255; none meets the spec's 2/255. Kept at four for parity and cost, pending Jon; the brute-force test allows 9/255.
- Shadow `offset[2]` (depth) uses three's axes: negative is behind the surface. Unity values flip sign.
- Parallax uses the view direction in view space, so orthographic cameras show none (Unity's position-based view direction parallaxes under an orthographic camera).
- The fragment branches on mode (`If`/`ElseIf`/`Else`) after the hoisted pixel width; bevel and map (0.2) slot into the fill branch.

### M4: React bindings and 0.1.0

- [ ] `<UIRectBatch>` context and `<UIRect>`, prop changes mapped to `setStyle`
- [ ] Private-batch fallback for a `<UIRect>` outside a batch
- [ ] Pointer events and refs through the proxy
- [ ] R3F v9 with an async `gl` factory
- [ ] README and live examples: card, spring hover button, shadow gallery, SphereMenu port
- [x] Golden-image CI for both backends; publish 0.1.0 (npm, tag v0.1.0)

### M5: Rounded masking — plan: [2026-12-11-m5](plans/2026-12-11-m5.md)

- [x] Mask table uniform and `UIRectMask`
- [x] `roundedClipCoverage` and the masked material variant
- [x] `applyRoundedClip(material, mask)` for third-party NodeMaterials
- [x] Nested masks through the parent index, up to four deep
- [x] Hit tests respect masks; React `<UIRectMask>` and `useRoundedClip`; `#/masking` demo; `rotated-mask` golden

### M6: Bevels, texture fill and 0.2.0 — plan: [2026-12-11-m6](plans/2026-12-11-m6.md)

- [x] `bevel` node with light direction as a uniform
- [x] `map` variant and a video-texture demo
- [ ] Publish 0.2.0

### M7: Hardening, XR and upstream

- [ ] Quest Browser pass: stereo, foveation, frame time with large blurs
- [ ] Depth-sorted batch mode
- [ ] Per-side border widths
- [ ] Side-by-side demo against a uikit panel; discussion on pmndrs/uikit
