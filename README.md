# uirect-tsl

A port of [UIRect](https://github.com/jonshamir/UIRect) to three.js: rounded rects with per-corner radii, borders and drop and inset shadows, as TSL nodes, an instanced batch renderer and a thin React Three Fiber component. It runs on `WebGPURenderer`'s WebGPU and WebGL2 backends.

Status: pre-release, under construction. See [docs/roadmap.md](docs/roadmap.md) for progress and [docs/spec.md](docs/spec.md) for the design.

## Entry points

- `uirect-tsl/nodes`: pure TSL functions with no scene objects, reusable from any NodeMaterial.
- `uirect-tsl`: the batch, the rect object, the material factory and the style helpers.
- `uirect-tsl/react`: React Three Fiber bindings.

## Usage

```ts
import { UIRectBatch } from 'uirect-tsl'
import { NoToneMapping, WebGPURenderer } from 'three/webgpu'

const renderer = new WebGPURenderer()
renderer.toneMapping = NoToneMapping // UI should not be tone mapped

const batch = new UIRectBatch()
scene.add(batch)

const card = batch.createRect({
  size: [320, 200],
  borderRadius: 16,
  backgroundColor: '#ffffff',
  borderWidth: 1,
  borderColor: 'rgba(0, 0, 0, 0.12)',
})
panel.add(card) // a rect is an Object3D: place it anywhere in the scene graph

card.setStyle({ backgroundColor: '#f5f7fa' }) // partial: unset props keep their value
```

All rects in a batch draw in one call, in `zIndex` then insertion order. A style change
uploads only that rect's instances. Rects hit-test exactly with three's `Raycaster`, so cut
corners miss and outside borders hit.

`boxShadow` takes a list, as CSS does: drop shadows (`blur`, CSS `spread`, `offset`) and inset
shadows (`inset: true`). An inset shadow's `offset[2]` sets its depth (negative is behind the
surface), which parallaxes with the view under a perspective camera.

## Development

```sh
pnpm install
pnpm test        # unit tests (node) and GPU tests (headless Chromium, WebGPU + WebGL2)
pnpm build
```

## License

MIT
