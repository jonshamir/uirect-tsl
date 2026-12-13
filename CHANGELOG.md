# Changelog

## Unreleased

### Changed

- Bevels parallax as a height field: the view ray is intersected with the surface the bevel's own normal describes. The rim stays on the rect's edge, the plateau shifts by its height (`bevelStrength × bevelWidth / 2`), and the rim on the side away from the camera foreshortens, then hides behind the plateau. Previously the whole band shifted as if 0.2 × `bevelWidth` deep, which slid the rim against the edge. Head-on views are unchanged. See [docs/unity-issues.md](docs/unity-issues.md) #14.
- The bevel's highlight follows the camera correctly: it sits on the rim that mirrors the light toward the eye and moves with the view. UIRect's mirrored the view sideways ([docs/unity-issues.md](docs/unity-issues.md) #15). Head-on views are unchanged; from behind, a bevel now shades as its front.
- Bevels are shaded with a signed diffuse term: the edge facing the light brightens and the edge facing away darkens. UIRect brightens both ([docs/unity-issues.md](docs/unity-issues.md) #13). This changes head-on renders too.
- The bevel light is fixed in the world by default, so a turning panel catches it on different edges. `setBevelLight(x, y, z, 'rect')` reads it in each rect's frame as before (and as UIRect does); `bevelLightInWorld` holds the choice. Rotated bevelled rects that relied on the old default need `'rect'`.
- `uirect-tsl/nodes`: `bevelParallax(p, view, half, radii, outer, width, strength)` takes the shape and strength; `BEVEL_DEPTH` is removed. New: `bevelHeight`, `BEVEL_SEARCH_STEPS`, `BEVEL_REFINE_STEPS`.

### Examples

- `#/unity/<Scene>`: UIRect's 22 Unity demo scenes (Comp1–11, Grid0–6, 3DGrid1, Anim1, GridTransition, LineupFeatures), drawn from JSON that `examples/scripts/unity-scenes.ts` converts from the `.unity` files. It re-runs Unity's GridLayoutGroup and HorizontalLayoutGroup, converts to three's axes, and carries over masks, bevels, shadows, TextMeshPro text, Comp4's `Rotato` wobble and Anim1's Timeline. Comp8's backdrop blur, which UIRect no longer has, is left out.

## 0.2.0

### Bevels

- `bevelWidth` and `bevelStrength` styles: a lit, rounded-over band inside the edge with a specular highlight, ported from UIRect and checked against a transliteration of its shader.
- One directional light for every bevel, read in each rect's frame: `bevelLight` (a TSL uniform) and `setBevelLight(x, y, z)`. Changing it recompiles nothing.
- The bevel parallaxes as if 0.2 × `bevelWidth` deep, the same on every rect size and in both axes (UIRect scales it with the rect; see [docs/unity-issues.md](docs/unity-issues.md) #12).
- `uirect-tsl/nodes`: `bevel` and `bevelParallax`.

### Textures

- `map` style and `UIRectBatch({ map })` / `batch.map`: a texture fill tinted by `backgroundColor`, with borders, shadows, bevels and masks. One texture per batch; a rect with another texture draws untextured, with a warning.
- React: `<UIRect map>` draws through a private batch for its texture, shared untextured by its nested rects; `<UIRectBatch map>`; the bevel props.
- Demos: `#/bevels` and `#/video`.

### Fixed

- `batch.dispose()` and unmounting a `<UIRectBatch>` or `<UIRect>` now release the batch's render objects, which three's renderer otherwise kept reachable from the shared material along with the batch (three 0.186 or later; three 0.185 has no hook for it). Disposing a texture disposes the materials built for it.

### Changed

- `createUIRectMaterial({ map })` takes the texture rather than `true`; `bevel` no longer throws. Each bevel × texture × mask combination is its own cached material, and a batch picks the one its drawn rects need.

## 0.1.0

First release.

### Rendering

- Rounded rects with per-corner radii, borders (inside, middle, outside; hairlines below a pixel stay antialiased), and CSS-style drop and inset shadows (blur, spread, offset), drawn by an instanced batch in one call.
- Inset shadow depth (`offset[2]`) parallaxes under perspective and orthographic cameras.
- Runs on `WebGPURenderer`, on both its WebGPU and WebGL2 backends, three 0.185 or later.
- The border is composited over the fill in sRGB with the exact transfer curve, as browsers do.

### API

- `uirect-tsl`: `UIRectBatch` and `UIRect` (an `Object3D` that can live anywhere in the scene graph), with partial `setStyle` that uploads only the rect's own instances. Exact raycasting (rounded corners miss, outside borders hit). Paint order by `zIndex`, then insertion or scene-graph order (`order: 'tree'`).
- Style helpers: `lerpStyle`, `mergeStyle`, `resolveStyle`, `parseColor` (CSS colour strings, hex numbers, three `Color`s, tuples).
- `uirect-tsl/react`: `<UIRectBatch>` and `<UIRect>` for React Three Fiber 9 and 10. Style props diff by value; everything else passes to the object. A `<UIRect>` outside a batch gets a private one.
- `uirect-tsl/nodes`: the TSL functions behind the material (`sdgRoundedBox`, `border`, `over`, `blurredRoundedBoxCoverage`, ...).

### Masking

- `UIRectMask`: clips the rects below it to a rounded rect, antialiased, at any rotation and scale. It takes a source rect's shape, inset by its border, or a size and radii of its own. Nested masks intersect, up to four deep. Masked batches still draw in one call.
- Hit tests skip clipped-off parts of rects.
- `applyRoundedClip(material, mask)` clips any `NodeMaterial` (third-party text, images) the same way.
- React: `<UIRectMask>`, `useRoundedClip`, `useUIRectMask`.

### Known differences from Unity UIRect

See [docs/unity-issues.md](docs/unity-issues.md) for places where this port deliberately differs from the Unity original.
