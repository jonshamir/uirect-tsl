# uirect-tsl implementation plan

Dec 11, 2026 · @Jon

uirect-tsl ports the UIRect shader to three.js as a set of TSL nodes, an instanced batch renderer and a thin React Three Fiber component, running on WebGPURenderer's WebGPU and WebGL2 backends. The first release (fill, borders, shadows, React bindings) lands at milestone 4; masking, bevels and textures follow.

## Scope and targets

Release 0.1 covers the rendering core: fill, per-corner radii, borders with inside, middle and outside alignment, hairline coverage fading, any number of drop and inset shadows, instanced batching and R3F bindings. Rounded masking, bevels and texture fill follow in 0.2.

| Area | Decision |
| --- | --- |
| Renderer | three.js `WebGPURenderer` only, on both of its backends (WebGPU, and WebGL2 via `forceWebGL`). No `WebGLRenderer` or GLSL build in 0.x. |
| three.js version | 0.185 or later, the floor R3F v10 sets. Pin the exact minimum in M0. |
| React | R3F v10 (beta) with React 19 and the default `<Canvas>`. R3F v9 with an async `gl` factory that returns a `WebGPURenderer` should also work; tested in M4. |
| Units | Every length is in the rect's local units. Antialiasing is derivative-based, so scale is free: put rects under a scaled group to author in pixels. |
| Out of scope | Layout, text, an animation scheduler, per-side border widths, lit or PBR panels. |
| Package | One npm package, `uirect-tsl`, with three entry points. |

The three entry points:

- `uirect-tsl/nodes`: pure TSL functions with no scene objects. This is the part any NodeMaterial, or uikit 2.0, can reuse.
- `uirect-tsl`: `UIRectBatch`, `UIRect`, the material factory and the style helpers.
- `uirect-tsl/react`: `<UIRectBatch>`, `<UIRect>` and `<UIRectMask>`.

## Architecture

The library has three layers: React bindings, a CPU core that keeps instance data in paint order, and one NodeMaterial built from the nodes package. Only the bottom layer is shader code.

&#91;embedded content: uirect-tsl architecture · three layers, seven parts\]

A style change is a float write into the batch's instance attributes, and nothing else runs on the CPU. The nodes package supplies the functions both shader stages are built from, and it is the piece designed for reuse outside this library.

## Port map

The maths ports one to one; the packing, quad building and gamma code do not port at all. Each node gets a plain TypeScript twin so it can be tested on the CPU.

| Unity source | uirect-tsl | Port notes |
| --- | --- | --- |
| `sdgRoundedBox` (SDF.cginc) | `sdgRoundedBox(p, halfSize, radii)` | Work in true local units. The Unity shader runs in a doubled "pos-space" (`pos = (uv*2-1)*size`), so every `* 2` disappears. Guard `q / l` with `max(l, 1e-6)`. |
| `erf`, three overloads (BlurredRect.cginc) | `erf(x)` | One TSL function covers float, vec2 and vec4. |
| `roundedBoxShadowX`, `roundedBoxShadow` | `roundedBoxShadow(p, halfSize, sigma, radii)` | The four-sample loop unrolls in JavaScript when the graph is built. Keep radii at full float precision. |
| `blurredRoundedBoxCoverage` | `blurredRoundedBoxCoverage(p, halfSize, sigma, radii)` | Keep the 3 sigma early-out and the SDF-erf hybrid as real `If` branches. Nothing inside uses derivatives, so branching is safe. |
| Edge antialiasing in `frag` | `edgeCoverage(dist, outerDist, pixelWidth)` | `pixelWidth = fwidth(dist) * 1.1`, evaluated before any branch. |
| Border block in `frag` | `border(dist, pixelWidth, width, align)` | Returns the outer iso-line and the border alpha, including the hairline clamp and `thinBorderRatio` fade. |
| `overlayColors` (Utils.cginc) | `over(base, top)` | Guard the divide by alpha. |
| Bevel block and `parallaxMapping` | `bevel(...)`, in 0.2 | Re-derive signs for three's convention (plane faces +Z, toward the viewer). The light direction becomes a uniform. |
| `roundedClipCoverage` (RoundedClip.cginc) | `roundedClipCoverage(worldPos, mask)`, in 0.2 | World to mask-local through two matrix rows from the mask table. |
| `unpack2floats`, `unpackColor`, ShaderPacker.cs | Dropped | Plain float attributes replace bit packing. |
| `UIRectRenderer.Populate` and `BuildQuad` | `UIRectBatch` writer plus the vertex stage | Quad growth for shadows and outside borders moves from the CPU to the vertex stage. |
| `UIRectStyle`, `UIRectShadowStyle`, `Lerp` | `mergeStyle`, `lerpStyle` | Keep the nullable-partial semantics and the index-matched shadow lerp with alpha fade on count changes. |
| `UIRectAnimator`, `UIRectAnimationTicker` | Not ported | Any tween library drives `setStyle`. |
| `UIRectMask`, `UIRectMaskMaterials` | `UIRectMask` plus the mask table, in 0.2 | No per-mask materials; masked children keep batching. |
| Gamma `pow` in `frag` | Dropped | three's colour management replaces it; see Render pipeline. |

Three rules apply to every node:

1. **Hoist derivatives.** `fwidth` and implicit-LOD texture samples run before the first branch on `mode`. WGSL requires derivatives in uniform control flow; where the check is switched off, the values inside a branch are undefined.
2. **Feature flags are JavaScript conditionals.** Bevel, texture and mask code is added while the graph is built, which replaces the `_USE_BEVELS` and `_ROUNDED_CLIP` keywords. Materials are cached by feature key.
3. **Use `select`, never `mix`, to choose between branches,** and guard every division. Both sides are evaluated, and a NaN on the unused side survives a `mix`.

## Instance data

Every quad the Unity renderer emits becomes one instance. A rect with two drop shadows and one inset shadow is four instances, written in paint order, and all of them share one material and one draw call.

| Slot | x | y | z | w |
| --- | --- | --- | --- | --- |
| `instanceMatrix` (4 slots) | Rect transform relative to the batch. A drop-shadow instance adds its offset here. |  |  |  |
| `a0` | width | height | mode: 0 fill, 1 drop shadow, 2 inset shadow | effect: border width, or shadow blur |
| `a1` | radius top-left | top-right | bottom-right | bottom-left |
| `a2` | red | green | blue | alpha. Fill colour times opacity, or shadow colour; stored linear. |
| `a3`, fill | border red | green | blue | alpha |
| `a3`, drop shadow | spread | unused | unused | unused |
| `a3`, inset shadow | offset x | offset y | offset z | spread |
| `a4` | border align: 0 inside, 0.5 middle, 1 outside | bevel width | bevel strength | mask index, -1 for none |

That is 36 floats, or 144 bytes, per instance: 10,000 instances take 1.44 MB. It uses 10 of the 16 vertex attribute slots (position, four for the matrix, five for style), leaving six spare. UVs are derived from position.

**Buffers.** Start with one `InstancedBufferAttribute` per slot, the path known to work in TSL. M0 tests a single interleaved buffer as an optimisation. If slots run out later (per-side borders, a UV rect), move style into a float data texture read by `instanceIndex`, which works on both backends.

**Writes.** A style change writes its floats in place and marks an update range. A topology change (rect added or removed, shadow count changed, reorder) rebuilds the arrays once, on the next frame.

**Mask table (0.2).** Masks are few and their children are many, so mask data lives in one uniform array rather than on every instance. Each mask takes four vec4: two rows of the world-to-mask-local matrix, then half size plus parent mask index, then the four inner radii. The table holds 16 masks and is refreshed on the CPU when a mask moves.

## Render pipeline

One material draws all three modes, as in Unity, because paint order inside a rect (drop shadows, fill, inset shadows) and between overlapping rects must survive in a single draw.

### Vertex stage

1. Take the unit-quad corner `c` in \[-0.5, 0.5\].
2. Compute the per-side growth `pad` from the mode: fill grows by `align * borderWidth`, a drop shadow by `3 * sigma + spread`, an inset shadow by nothing. There is no antialiasing margin, because the edge ramp sits inside the shape as it does in Unity.
3. Set `p = c * (size + 2 * pad)`, the position in rect-local units, and transform it by the instance matrix.
4. Pass `p` as a varying and the style slots as flat varyings.
5. Bevel and inset-parallax variants also pass the view direction in rect space. It comes from the matrix columns, `v.x = dot(V, Mx) / dot(Mx, Mx)`, so no matrix inverse runs on the GPU.

### Fragment stage

1. Before any branch: `d = sdgRoundedBox(p, size / 2, radii)` and `pw = fwidth(d.x) * 1.1`. The masked variant also computes the mask distance and its `fwidth` here; the textured variant samples here.
2. Inset shadow (mode 2): shift `p` by the offset plus the Z parallax, shrink the box by `spread`, clamp the radii, then multiply alpha by `(1 - coverage)` and by the inside-shape ramp.
3. Drop shadow (mode 1): `sigma = max(blur / 2, pw / 3)`, grow the box by `spread - pw`, clamp the radii to `[0, min(halfSize)]`, multiply alpha by the coverage.
4. Fill (mode 0): composite the border over the fill with `over`, apply the bevel if the variant has one, multiply alpha by `edgeCoverage`.
5. Multiply alpha by the mask coverage and output straight-alpha colour.

### Blending and colour

- Material state: `transparent`, normal blending, `depthWrite` off, `depthTest` on, double-sided. This matches the Unity pass.
- Colours are stored linear. The border-over-fill composite runs in sRGB inside the shader, then converts back, so a translucent border looks as it does in Unity and in CSS.
- Blending against the scene happens in whatever space the renderer's framebuffer uses. M0 measures this on canvas and in XR, because it changes how soft shadows and thin edges read.
- UI should not be tone mapped. Whether `WebGPURenderer` honours `toneMapped = false` is unverified (a third-party uikit port reports that it does not), so M0 checks it. Until then the docs recommend `<Canvas flat>`.

### Draw order

- Inside a batch, instance order is paint order. Rects sort by `zIndex`, then insertion order. Each rect writes its drop shadows last to first, then the fill, then its inset shadows last to first, which keeps the CSS rule that index 0 is topmost.
- Between batches and other transparent objects, three's transparent sort and `renderOrder` decide. Coplanar rects belong in one batch, which removes the tie-breaking problem uikit solves with a custom sort.
- A batch whose rects sit at different depths needs a per-frame depth sort. That is an M7 item.

## Public API

A `UIRect` is an invisible `Object3D` that owns a style and registers with a batch; the batch does the drawing. The same object serves vanilla three.js and React.

```ts
import { UIRectBatch } from 'uirect-tsl'

const batch = new UIRectBatch({ capacity: 256 })
scene.add(batch)

const card = batch.createRect({
  size: [320, 200],
  borderRadius: 16,
  backgroundColor: '#ffffff',
  borderWidth: 1,
  borderColor: 'rgba(0, 0, 0, 0.12)',
  borderAlign: 'inside',
  boxShadow: [{ offset: [0, -8, 0], blur: 24, color: 'rgba(0, 0, 0, 0.25)' }],
})
panel.add(card) // place it anywhere in the scene graph

// Partial update: unset props keep their value, as with UIRectStyle
card.setStyle({ boxShadow: [{ blur: 40 }] })
```

```tsx
import { UIRectBatch, UIRect } from 'uirect-tsl/react'
import { lerpStyle } from 'uirect-tsl'

<UIRectBatch>
  <group scale={0.001}>
    <UIRect
      ref={ref}
      size={[320, 200]}
      borderRadius={16}
      backgroundColor="#fff"
      boxShadow={[{ offset: [0, -8, 0], blur: 24, color: '#0004' }]}
      onPointerOver={() => hover.set(1)}
      onPointerOut={() => hover.set(0)}
    />
  </group>
</UIRectBatch>

// Animation: any tween value, no React re-render
useFrame(() => ref.current.setStyle(lerpStyle(rest, hovered, hover.get())))
```

| Prop | Type | Unity equivalent |
| --- | --- | --- |
| `size` | `[width, height]` | RectTransform size |
| `backgroundColor`, `opacity` | colour, number | `fillColor`, graphic tint alpha |
| `borderRadius` | number or `[tl, tr, br, bl]` | `radius` |
| `borderWidth`, `borderColor`, `borderAlign` | number, colour, `'inside'`, `'middle'` or `'outside'` | same names |
| `boxShadow` | array of `{ inset?, color, blur, spread, offset: [x, y, z] }`; index 0 is topmost | `shadows` (`isInner`, `size`, `spread`, `offset`) |
| `zIndex` | number, paint order inside the batch | hierarchy order |
| `bevelWidth`, `bevelStrength` (0.2) | number | same names |
| `map` (0.2) | `Texture` | RawImage texture |

Behaviour worth fixing in the design now:

- **Transforms and events.** Because a `UIRect` is a real `Object3D`, parenting, refs and R3F pointer events work unchanged. The batch reads its `matrixWorld` only when it changes.
- **No batch, no problem.** A `<UIRect>` with no `<UIRectBatch>` ancestor creates a private batch: one draw call for the rect and all its shadows.
- **Exact hit testing.** `raycast` intersects the rect's plane, then evaluates the rounded-box SDF on the CPU, so rounded corners and outside borders hit-test correctly.
- **Textures split batches.** A rect with `map` renders through its own batch, keyed by texture.
- **Animation.** `lerpStyle` is ported, including index-matched shadows. The scheduler is not: springs, tweens or `useFrame` call `setStyle`.

## Milestones

M0 to M4 reach a published 0.1.0 in roughly 11 to 15 focused days; M5 and M6 add about 5 to 6 more for 0.2.0. The day counts are rough estimates, not commitments.

### M0: Spike and scaffold (1 to 2 days)

- [ ] Scaffold the repo: pnpm, TypeScript, a build with three entry points, vitest, Playwright, and an `examples/` Vite app on R3F v10 beta.
- [ ] Render a hard-coded SDF rect, instanced 1,000 times with per-instance attributes, on WebGPU and with `forceWebGL: true`.
- [ ] Test a single interleaved instanced buffer read from TSL.
- [ ] Test `fwidth` inside an `If` on a varying: does it compile, and is the value right, on both backends?
- [ ] Test a per-object `uniformArray` (for the mask table) and flat varyings.
- [ ] Measure tone mapping (`toneMapped = false`) and the framebuffer blend space, on canvas and in an XR session.
- [ ] Pin the minimum three.js version and add a CI job against the latest release.

Exit: both backends produce the same image within 1/255, and each question above has a written answer in `docs/renderer-notes.md`.

### M1: Fill and border nodes (2 to 3 days)

- [ ] Write `sdgRoundedBox`, `edgeCoverage`, `border` and `over` in `nodes/`, each with a TypeScript twin in `reference/`.
- [ ] Build the node-versus-reference harness: render a node to a float target, read it back, compare.
- [ ] Write `createUIRectMaterial({ bevel, map, mask })` with fill mode only.
- [ ] Build three demos: a radius, border and alignment grid; a hairline border at distance; a grazing-angle orbit.

Exit: nodes agree with their references within 1e-4, the grid matches a Unity capture by eye, and a 0.5 px border does not shimmer while orbiting.

### M2: Batch and instance store (3 to 4 days)

- [ ] Write `UIRectBatch` on `InstancedMesh`: capacity growth, the five style attributes, update ranges, rebuild on topology change.
- [ ] Write the `UIRect` proxy: style state, `setStyle`, and matrix dirty tracking through an `updateMatrixWorld` override.
- [ ] Implement paint order: `zIndex`, insertion order, and the per-rect instance run.
- [ ] Compute a bounding sphere for frustum culling.
- [ ] Implement `raycast` with the CPU SDF hit test.
- [ ] Port `mergeStyle` and the cases from `UIRectStyleTests`.

Exit: 10,000 rects draw in one call, and changing one rect's colour uploads only that rect's range.

### M3: Shadows (3 days)

- [ ] Write `erf`, `roundedBoxShadow` and `blurredRoundedBoxCoverage` with reference twins.
- [ ] Test the shadow reference against a brute-force Gaussian convolution: uniform and mixed corner radii, thin boxes, small and large sigma.
- [ ] Add drop-shadow instances: vertex growth, offset in the matrix, spread clamps.
- [ ] Add inset-shadow instances with Z parallax, re-deriving the signs for three's axes.
- [ ] Port `lerpStyle` with index-matched shadows and the cases from `UIRectShadowTests`.

Exit: the shadow gallery matches Unity, with no banding at corners under small blur and no seams where corner radii differ.

### M4: React bindings and 0.1.0 (2 to 3 days)

- [ ] Write the `<UIRectBatch>` context and `<UIRect>`, mapping prop changes to `setStyle` without recreating objects.
- [ ] Add the private-batch fallback for a `<UIRect>` outside a batch.
- [ ] Verify pointer events and refs through the proxy.
- [ ] Verify R3F v9 with an async `gl` factory.
- [ ] Write the README and live examples: a card, a hover button driven by a spring, the shadow gallery, a port of the SphereMenu sample.
- [ ] Turn on golden-image CI for both backends and publish 0.1.0.

Exit: 0.1.0 is on npm with a public sandbox link.

### M5: Rounded masking (3 days)

- [ ] Write the mask table uniform and the `UIRectMask` object, porting the inner-radius inset from `UIRectMask.ComputeClip`.
- [ ] Write `roundedClipCoverage` and the masked material variant with a world-position varying and hoisted `fwidth`.
- [ ] Export `applyRoundedClip(material, mask)` so third-party NodeMaterials, text included, clip to the same shape.
- [ ] Intersect nested masks through the parent index, up to four deep. The Unity version clips to the nearest mask only.

Exit: a rotated mask clips rotated children with antialiased edges, and a text mesh clips through the same function.

### M6: Bevels, texture fill and 0.2.0 (2 to 3 days)

- [ ] Write the `bevel` node: SDF-gradient normal, parallax, specular, with the light direction as a uniform.
- [ ] Add the `map` variant, scaling UVs with quad growth, and a video-texture demo.
- [ ] Publish 0.2.0.

Exit: the bevel demo matches the Unity bevel capture from the README.

### M7: Hardening, XR and upstream (open-ended)

- [ ] Run a Quest Browser pass: stereo, foveation, and frame time with large blurs.
- [ ] Add the depth-sorted batch mode.
- [ ] Add per-side border widths, which uikit parity needs.
- [ ] Build a side-by-side demo against a uikit panel and open a discussion on pmndrs/uikit that points at `uirect-tsl/nodes`.

## Testing

The shader is tested at four levels, and the first two run without a GPU-specific setup.

| Level | What it proves | How |
| --- | --- | --- |
| Reference maths | The TypeScript twins are correct | vitest. The shadow twin is compared with a brute-force 2D Gaussian convolution of a rasterised rounded rect, tolerance 2/255. |
| Node versus reference | The TSL transliteration is correct | Render each node to a float target in headless Chromium through Playwright, read back, compare within 1e-4. Runs on the WebGL2 backend everywhere; on WebGPU where the runner supports it. |
| Golden images | Nothing regresses, and the backends agree | Fixed scenes (style grid, shadow gallery, grazing angle, hairline border, rotated mask) rendered on both backends. WebGPU and WebGL2 output must match each other within 1/255. |
| Unity parity | The port looks like the original | Reference PNGs exported from the Unity sample scenes with a fixed orthographic camera, compared by eye and by diff. Differences from the blend space are expected and noted. |

Style logic (`mergeStyle`, `lerpStyle`, shadow visibility) reuses the cases from the Unity test suite: `UIRectStyleTests`, `UIRectShadowTests` and `UIRectAnimatorTests`.

A benchmark scene tracks frame time and upload size at 1,000 and 10,000 rects, with and without large-blur shadows.

## Risks

The two risks most likely to cost time are API churn in R3F v10 and TSL, and colour differences from the Unity version. M0 exists to retire the rest early.

| Risk | Effect | Mitigation |
| --- | --- | --- |
| R3F v10 is in beta and TSL changes between three.js releases | Breakage on upgrade | Keep the core vanilla and the React layer thin. Declare peer ranges, and run CI against both the pinned and the latest three.js. |
| Framebuffer blending and tone mapping differ from Unity and CSS | Shadows and thin edges look lighter or heavier than the original | Measure in M0, composite border over fill in sRGB in the shader, and document the renderer settings. |
| Derivatives inside branches | Wrong edge width or a WGSL validation error | Rule 1 in the port map, plus the cross-backend golden test. |
| NaN from both-sides evaluation of `select` | Blank or black fragments | Rule 3 in the port map, plus degenerate cases in the node tests: zero size, zero radius, zero sigma. |
| Sign conventions: Unity UI's local +Z points away from the viewer, three's plane faces the viewer | Parallax and bevel lighting come out inverted | Re-derive rather than transliterate, and check against Unity captures in M3 and M6. |
| Vertex attribute budget | No room for later per-instance features | 10 of 16 slots are used; the data-texture fallback is designed in. |
| Per-frame matrix sync for thousands of proxies | CPU cost in large scenes | Dirty tracking in `updateMatrixWorld`; the benchmark in Testing watches it. |
| Overdraw from large blurs, and inset shadows that cover the whole fill | Fill-rate cost on Quest | Keep the 3 sigma early-out, and measure in the M7 XR pass. |
| Transparent sorting between batches | Popping when batches overlap at similar depth | Document one batch per coplanar surface, and export a stable comparator if M7 shows the need. |

## Decisions to confirm

Five choices shape the API and should be settled before M1. Each has a recommendation.

1. **Prop names.** Recommended: CSS and uikit names (`backgroundColor`, `borderRadius`, `boxShadow`), because the long-term audience is uikit users and a later upstream proposal reads more naturally. The alternative keeps the Unity names (`fillColor`, `radius`, `shadows`).
2. **Shadow spread.** Recommended: CSS semantics, where a spread of 10 grows the shadow by 10 on each side. As the Unity shader reads, spread is applied in the doubled pos-space, so 10 grows it by 5 per side. Blur already matches CSS: `size` is the blur radius and sigma is half of it. Confirm whether the Unity behaviour is intended.
3. **Renderer scope.** Recommended: `WebGPURenderer` only, which still covers WebGL2 browsers through its fallback backend. A GLSL build for `WebGLRenderer` would double the shader surface for R3F v9 apps that have not moved.
4. **Compositing space.** Recommended: composite border over fill in sRGB inside the shader, matching the Unity result and CSS. The alternative composites in linear, which is simpler and slightly cheaper but looks different for translucent borders.
5. **Repository.** Recommended: a separate `uirect-tsl` repo, MIT, cross-linked with UIRect. The Unity repo is installed by git URL with the package at its root, so adding a JavaScript workspace there would complicate that install.

## Sources

- [UIRect README](https://github.com/jonshamir/UIRect) and the attached Unity source: `UIRect.shader`, `SDF.cginc`, `BlurredRect.cginc`, `RoundedClip.cginc`, `UIRectRenderer.cs`, `UIRectStyle.cs`, `UIRectShadow.cs`.
- [R3F v10 WebGPU overview](https://r3f.docs.pmnd.rs/next/webgpu/overview) and [v10 migration guide](https://r3f.docs.pmnd.rs/next/migration/v10): the default `<Canvas>` renders with `WebGPURenderer` and falls back to WebGL2.
- [R3F v10.0.0-alpha.4 release notes](https://github.com/pmndrs/react-three-fiber/releases/tag/v10.0.0-alpha.4): three.js 0.185 as the minimum.
- [Fast Rounded Rectangle Shadows](https://madebyevan.com/shaders/fast-rounded-rectangle-shadows/) by Evan Wallace: the basis of the shadow integral.
- From the earlier research report, not re-opened for this plan: [uikit issue 221](https://github.com/pmndrs/uikit/issues/221) on the 2.0 renderer, and [wonglok/uikit-vite-tsl](https://github.com/wonglok/uikit-vite-tsl), the port that reports `toneMapped` and `select` pitfalls under TSL.
