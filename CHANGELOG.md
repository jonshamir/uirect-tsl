# Changelog

## Unreleased

### Masking

- `UIRectMask`: clips the rects below it to a rounded rect, antialiased, at any rotation and scale. It takes a source rect's shape, inset by its border, or a size and radii of its own. Nested masks intersect, up to four deep. Masked batches still draw in one call.
- Hit tests skip clipped-off parts of rects.
- `applyRoundedClip(material, mask)` clips any `NodeMaterial` (third-party text, images) the same way.
- React: `<UIRectMask>`, `useRoundedClip`, `useUIRectMask`.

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

### Known differences from Unity UIRect

See [docs/unity-issues.md](docs/unity-issues.md) for places where this port deliberately differs from the Unity original.
