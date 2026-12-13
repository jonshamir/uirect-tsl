# Unity UIRect: issues found while porting

A running list of problems found in the Unity implementation (`com.jonshamir.uirect`) while porting it, kept so the Unity package can be improved later. Each entry says where the problem is, what a user sees, how uirect-tsl handles it, and a suggested fix. New entries are added as later milestones find them.

Paths are relative to `Packages/com.jonshamir.uirect/Scripts/Runtime/`. Line numbers are as of the port's reference copy.

| #   | Issue                                                 | Severity               | Found in    |
| --- | ----------------------------------------------------- | ---------------------- | ----------- |
| 1   | Coloured shadows skip the gamma-to-linear conversion  | High (linear projects) | M3 review   |
| 2   | `fwidth(dist)` doubles on the medial axis             | Medium                 | M0          |
| 3   | `smoothstep` with reversed or equal edges             | Medium (portability)   | M1          |
| 4   | Inset depth parallax under orthographic cameras       | Medium                 | M3          |
| 5   | Four-stratum shadow quadrature error                  | Low                    | M3          |
| 6   | Zero-blur spread rings are thinner than CSS           | Low                    | M3 review   |
| 7   | Negative spread unsupported                           | Feature gap            | M3 review   |
| 8   | Spread grows half as much as CSS                      | Design note            | M0 planning |
| 9   | `pow(2.2)` instead of the exact sRGB transfer         | Low                    | M0 planning |
| 10  | Nested masks: only the nearest one clips              | Feature gap            | M5          |
| 11  | `fwidth` in `roundedClipCoverage`                     | Medium                 | M5          |
| 12  | Bevel parallax scales with rect size, anisotropic     | Medium                 | M6          |
| 13  | Bevel's unlit edge brightens more (to check)          | Design note            | M6          |
| 14  | Bevel parallax slides the rim; depth ignores strength | Medium                 | Post-0.2    |
| 15  | Bevel highlight moves against the view                | Medium                 | Post-0.2    |

## 1. Coloured shadows skip the gamma-to-linear conversion

**Where:** `UIRect.shader`, the drop-shadow and inset-shadow branches of `frag` (around lines 196–210 and 284–298) `return color` before the final `#if !defined(UNITY_COLORSPACE_GAMMA) color.rgb = pow(color.rgb, 2.2)` at the end of the fill path.

**What a user sees:** in a linear-colour-space project, shadow colours are written as gamma values into a linear target, so coloured shadows and glows come out lighter and less saturated than authored. Black shadows are unaffected, which is why it is easy to miss.

**uirect-tsl:** shadow colours are converted to linear on the CPU like every other colour.

**Fix:** apply the same conversion before each early `return` (or restructure so all modes share the final conversion).

## 2. `fwidth(dist)` doubles on the medial axis

**Where:** `UIRect.shader`, `float pixelWidth = fwidth(dist) * 1.1;`.

**What a user sees:** along the medial axis of a rounded box (the diagonals and centre line, where the SDF gradient turns), `fwidth(dist)` is about 2 pixels instead of 1. Small rects and thin bars get dimmed or softened interior pixels. `fwidth` may also use coarse or fine derivatives, which differ between GPUs and APIs, so the same rect renders differently across platforms (uirect-tsl measured up to 0.62 between two backends with the plain port).

**uirect-tsl:** `pixelWidth = (|ddx(pos) · g| + |ddy(pos) · g|) · 1.1`, with `g` the SDF's unit gradient from `sdgRoundedBox`. It equals `fwidth(dist)` where the SDF is smooth, stays 1 pixel on the medial axis, and does not depend on derivative precision because `pos` is affine across the triangle. See `src/nodes/pixelWidth.ts` and `docs/renderer-notes.md`.

**Fix:** the same formula in HLSL, computed before any branch.

## 3. `smoothstep` with reversed or equal edges

**Where:** `UIRect.shader`: `smoothstep(outerDist, outerDist - pixelWidth, dist)` (fill edge), `smoothstep(borderInnerDist, borderInnerDist - pixelWidth, dist)` (border), `smoothstep(0, -pixelWidth, dist)` (inset mask).

**What a user sees:** usually nothing, because D3D and most drivers evaluate the textbook formula. But GLSL, SPIR-V (Vulkan, so Quest and Android) and Metal all define `smoothstep` as undefined when `edge0 >= edge1`, so a driver may legally return garbage. When `pixelWidth` is 0 (a constant input, or a degenerate transform), the edges are equal and the formula divides by zero.

**uirect-tsl:** an explicit Hermite ramp, `smoothRamp(e0, e1, x)`, valid for reversed edges, with the edge gap kept away from zero. See `src/nodes/ramp.ts`.

**Fix:** a small `smoothRamp` helper in `Utils.cginc` used for all three edges.

## 4. Inset depth parallax under orthographic cameras

**Where:** `UIRect.shader`, `OUT.objViewDir = ObjSpaceViewDir(v.vertex)`, used by the inset shadow's depth offset (and the bevel parallax).

**What a user sees:** `ObjSpaceViewDir` is the direction to the camera's position. Under an orthographic camera every view ray is parallel, so there should be no parallax, but here an inset shadow with a depth offset shifts more the further the rect is from the camera's axis. Identical cards across a 2D screen get differently shifted inner shadows.

**uirect-tsl:** the view vector is built in view space: toward the eye for a perspective camera, along +z for an orthographic one (switched on the projection matrix's `[3][3]` element). See `docs/renderer-notes.md`, "Inset shadow parallax".

**Fix:** for orthographic cameras (`unity_OrthoParams.w == 1`), use the camera's forward direction transformed to object space instead of `ObjSpaceViewDir`.

## 5. Four-stratum shadow quadrature error

**Where:** `BlurredRect.cginc`, `roundedBoxShadow` (four strata across ±3σ).

**What a user sees:** compared with a true Gaussian blur, the mask is off by up to about 8.5/255. The error depends only on σ / corner radius and peaks near 0.12 (radius 20 with blur 5, radius 40 with blur 10): a faint bump along each edge just past the corner's tangent point. Invisible on a 25 % shadow (about 2/255); visible on opaque shadows and glows (about 8/255).

**uirect-tsl:** kept at four strata for parity and cost (pending a decision); the error is measured against a brute-force convolution in `tests/unit/reference/shadow.test.ts`.

**Fix:** six strata halve it (4.3/255), eight give 2.7/255, at proportional cost in the corner band only. Sampling each stratum at its Gaussian-weighted centroid instead of its midpoint may give most of the gain without more samples (untested).

## 6. Zero-blur spread rings are thinner than CSS

**Where:** `UIRect.shader`, drop-shadow branch: `antialiasingOffset = shadowSpread - pixelWidth`, applied to both the size and every corner radius.

**What a user sees:** a CSS-style focus ring (`blur 0`, small spread on a square button) draws its 50 % line about a pixel inside where CSS puts it, so a 2-pixel ring is about 45 % thinner, and its square corners come out rounded by roughly a pixel because radius 0 grows by `spread − pixelWidth`.

**uirect-tsl:** same as Unity for now (parity), pending a decision.

**Fix:** shrink by `pixelWidth / 2`, which lines the shadow's 50 % line up with the fill's antialiased edge, and grow radii by CSS's spread rule (`r + s · (1 + (r/s − 1)³)` for `r < s`, `r + s` otherwise; a zero radius stays zero).

## 7. Negative spread unsupported

**Where:** the shadow style's `spread` is `[Min(0)]`.

**What a user sees:** CSS shadows rely on negative spread to keep a soft shadow tucked under the element (Tailwind's `shadow-lg` is `0 10px 15px -3px`). These cannot be expressed.

**uirect-tsl:** also clamped to 0 for now (pending a decision).

**Fix:** allow negative spread; the shader already handles a shrunken box, as long as the box's half size and radii are clamped at 0.

## 8. Spread grows half as much as CSS

**Where:** `UIRect.shader` works in "pos-space", twice local units, and adds `spread` to the pos-space half size, so a spread of 10 grows the shadow 5 units per side.

**What a user sees:** values copied from CSS or Figma give half the intended spread.

**uirect-tsl:** CSS semantics (a spread of 10 grows 10 per side), decision 2 in `docs/roadmap.md`.

**Fix:** multiply spread by 2 when packing, or document the convention.

## 9. `pow(2.2)` instead of the exact sRGB transfer

**Where:** `UIRect.shader`, `color.rgb = pow(color.rgb, 2.2)`, and the gamma unpacking.

**What a user sees:** small differences from CSS and design tools in dark tones, where `pow(2.2)` and the piecewise sRGB curve differ most (up to about 2 % near black).

**uirect-tsl:** uses the exact piecewise sRGB transfer functions.

**Fix:** the piecewise curve (Unity's `GammaToLinearSpaceExact` / `LinearToGammaSpaceExact`).

## 10. Nested masks: only the nearest one clips

**Where:** `Masking/UIRectMask.cs` (the limitation is noted in its doc comment; children under a nested mask are skipped by the outer one).

**What a user sees:** a scrolling list inside a card inside a rounded panel: content that the inner mask lets through can still spill past the outer panel's rounded corners.

**uirect-tsl:** each mask records its parent mask, and the shader takes the minimum coverage over up to four levels.

**Fix:** give `_ClipToLocal`/`_ClipRectHalfSize`/`_ClipRectRadii` an array form (or a small table) and walk the chain in `roundedClipCoverage`, as the parent-index table here does.

## 11. `fwidth` in `roundedClipCoverage`

**Where:** `Masking/RoundedClip.cginc`, `max(fwidth(dist), 1e-5)`.

**What a user sees:** issue 2 again, on the clip edge: `fwidth` of the SDF doubles along the diagonal of a rounded corner's medial axis and jumps across it, so the clip's antialiasing widens or steps where the distance field folds (near the corners of a mask much longer than it is wide).

**uirect-tsl:** the clip takes its pixel width from the SDF's analytic gradient and the screen-space derivatives of the local position (`sdfPixelWidth`), the same as the fill.

**Fix:** as issue 2: `length(float2(dot(grad, ddx(local)), dot(grad, ddy(local))))`.

## 12. Bevel parallax depth scales with the rect's size, differently in x and y

**Where:** `UIRect.shader`, `parallaxMapping(IN.uv, viewDir, 0.0005 * bevelWidth)`: the offset is applied in UV space.

**What a user sees:** one UV unit is the rect's full width in x and its full height in y, so the same `bevelWidth` parallaxes 4× as far on a 400-unit rect as on a 100-unit one, and on a 400 × 50 pill eight times as far horizontally as vertically. Wide pills' bevels slide off their edges at angles where small buttons barely move.

**uirect-tsl:** 0.2.0 offset the local position by `view.xy / view.z × 0.2 × bevelWidth`, the same on every rect and in both axes. Since #14 the parallax is a height-field intersection in local units, so it does not depend on the rect's size either.

**Fix:** parallax the local position (`localPos.xy + viewDir.xy / viewDir.z * depth`) and derive the UV from it, or divide the UV offset by the rect size.

## 13. The bevel's unlit edge brightens more than its lit edge (to check)

**Where:** `UIRect.shader:259–266`: `shading = dot(normal, L) - dot(neutral, L)`, `× 0.6` when negative, then `abs(shading) * 0.1 + 0.5`.

**What a user sees:** straight on, with the default light from above, both edges of a bevel brighten, and the bottom (unlit) one slightly more: tilting the normal away from the light lowers `dot(n, L)` further than tilting it toward the light raises it, and the 0.6 factor does not make up for it at full slope (top ≈ 0.535, bottom ≈ 0.542 on mid grey). `bevels.gif` reads as lit from above mostly through the specular term and the drop shadows.

**uirect-tsl:** keeps the sign, as the fix below suggests: the lit edge brightens and the unlit edge darkens. The CPU reference is checked head-on against a transliteration of Unity's bevel with that one change.

**Fix, if a lit/unlit contrast is wanted:** keep the sign, for example `shading = shading < 0 ? shading * 0.6 : shading; color.rgb += shading * 0.2 * bevelStrength`, so the unlit side darkens.

## 14. Bevel parallax slides the rim off the edge, and its depth ignores strength

**Where:** `UIRect.shader`, `parallaxMapping(IN.uv, viewDir, 0.0005 * bevelWidth)`. The whole band, rim included, is sampled at one shifted UV.

**What a user sees:** the bevel reads as a decal floating over the rect rather than as a rounded edge. As the rect tilts, the shaded band moves but the alpha edge does not. On one side the band runs off the edge and looks wider; on the other a flat lip opens between the edge and the bevel. Both sides move by the same amount, so there is none of the foreshortening a real rim shows (stretched on the side facing the camera, squashed or hidden on the far side). The depth is also fixed by `bevelWidth` alone, while the normal's slope (`bevelStrength × smoothstep`) implies a plateau `bevelStrength × bevelWidth / 2` high, so a strong bevel parallaxes too little and a weak one too much.

**uirect-tsl:** intersects the view ray with the height field the normal implies, `h = strength · width · (x − x³ + x⁴/2)` with `x` the depth into the band over its width. That is an 8-step linear search plus 3 false-position steps, with no derivatives. The rim stays on the edge, the plateau shifts by its true height, and the far rim foreshortens and then hides. See `docs/renderer-notes.md`, "Bevel parallax". Head-on, it is identical to Unity.

**Fix:** port the same search (`bevelParallax` in `src/reference/bevel.ts` is a readable CPU version) in place of `parallaxMapping`, working in local position rather than UV, which also fixes #12.

## 15. The bevel's highlight moves the wrong way as the view changes

**Where:** `UIRect.shader`, the bevel block: `specular = pow(max(dot(viewDir, reflect(lightDir, normal)), 0), 10)`.

**What a user sees:** `reflect(lightDir, normal)` treats the direction toward the light as the incoming ray. That returns the negated mirror direction, which points into the surface. Dotted with `viewDir`, whose z is also flipped in Unity's frame, the two sign errors cancel in z only. The x and y parts of the view enter mirrored. Head-on the highlight is right. Off-axis it sits on the wrong rim and moves against the camera. For a top edge lit from above, the eye 40° above should see the strongest glint (0.92) but sees the weakest (0.55); 40° below gets the reverse.

**uirect-tsl:** uses the true mirror direction, `reflect(−L, n)`, against the vertex-to-eye vector. A view from behind sees the front mirrored. It is identical to Unity head-on from the front.

**Fix:** `reflect(-lightDir, normal)` dotted with the direction toward the camera in the same frame as the normal and the light (Unity's `viewDir` with z negated).
