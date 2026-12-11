# uirect-tsl

Rounded rects for three.js: per-corner radii, borders, and CSS-style drop and inset shadows, drawn by an instanced batch in one call. A port of [UIRect](https://github.com/jonshamir/UIRect) for Unity, written in TSL for `WebGPURenderer`, on both its WebGPU and WebGL2 backends, with React Three Fiber bindings.

Status: pre-release. See [docs/roadmap.md](docs/roadmap.md) for progress and [docs/spec.md](docs/spec.md) for the design.

## Install

```sh
npm install uirect-tsl three
```

`three` 0.185 or later is required. For React, add `react` 19 and `@react-three/fiber` 9 or 10.

## Entry points

- `uirect-tsl`: `UIRectBatch`, `UIRect`, the material factory, and style helpers (`lerpStyle`, `mergeStyle`, `parseColor`).
- `uirect-tsl/react`: `<UIRectBatch>` and `<UIRect>`.
- `uirect-tsl/nodes`: the TSL functions behind the material (`sdgRoundedBox`, `border`, `blurredRoundedBoxCoverage`, ...), reusable from any `NodeMaterial`.

## Renderer settings

UI colours should come out as authored, so turn tone mapping off. `WebGPURenderer` ignores a material's `toneMapped = false`.

```ts
const renderer = new WebGPURenderer()
renderer.toneMapping = NoToneMapping
```

With R3F v10, pass `renderer={{ toneMapping: NoToneMapping }}` to `<Canvas>`. With v9, use `flat`.

## three.js

```ts
import { UIRectBatch } from 'uirect-tsl'

const batch = new UIRectBatch()
scene.add(batch)

const card = batch.createRect({
  size: [320, 200],
  borderRadius: 16,
  backgroundColor: '#ffffff',
  borderWidth: 1,
  borderColor: 'rgba(0, 0, 0, 0.12)',
  boxShadow: [{ offset: [0, -8, 0], blur: 24, color: 'rgba(0, 0, 0, 0.25)' }],
})
panel.add(card) // a rect is an Object3D: place it anywhere in the scene graph

card.setStyle({ backgroundColor: '#f5f7fa' }) // partial: unset props keep their value
```

- **One draw call per batch.** All rects in a batch draw together, in `zIndex` order, then insertion order. Pass `new UIRectBatch({ order: 'tree' })` to break ties by scene-graph order instead.
- **Cheap restyling.** A style change uploads only that rect's instances.
- **Exact hit testing.** Rects hit-test exactly with three's `Raycaster`, so rounded corners miss and outside borders hit.

## React Three Fiber

```tsx
import { UIRect, UIRectBatch } from 'uirect-tsl/react'

;<UIRectBatch>
  <UIRect
    size={[320, 200]}
    borderRadius={16}
    backgroundColor="#fff"
    boxShadow={[{ offset: [0, -8, 0], blur: 24, color: '#0004' }]}
    position={[0, 1, 0]}
    onClick={() => console.log('clicked')}
  >
    <UIRect size={[120, 40]} borderRadius={20} backgroundColor="#3b6fd8" position={[80, -60, 0]} />
  </UIRect>
</UIRectBatch>
```

- **Style props are declarative.** They are compared by value on each render, and only changes reach the GPU, so `size={[320, 200]}` rebuilt every render costs nothing. Removing a prop restores its default.
- **Everything else goes to the object.** `<UIRect>` renders a real `Object3D`, so transforms, `visible`, refs and pointer events work as on any R3F object.
- **Paint order follows the tree.** Children paint over their parent, and later siblings over earlier ones; `zIndex` overrides both.
- **No batch needed.** A `<UIRect>` outside a `<UIRectBatch>` draws through its own private batch, shared with the `<UIRect>`s nested inside it.

**Animation** runs without React renders. Set the style through the ref from `useFrame`, a spring or a tween:

```tsx
import { lerpStyle, type UIRect as UIRectObject } from 'uirect-tsl'

const ref = useRef<UIRectObject>(null)
useFrame(() => ref.current?.setStyle(lerpStyle(rest, hovered, spring.value)))
// <UIRect ref={ref} {...rest} />
```

Imperative changes stick until React changes the same prop.

**R3F v9** has no WebGPU default. Create the renderer in an async `gl` factory:

```tsx
import { WebGPURenderer } from 'three/webgpu'

<Canvas
  flat
  gl={async ({ canvas }) => {
    const renderer = new WebGPURenderer({ canvas: canvas as HTMLCanvasElement })
    await renderer.init()
    return renderer
  }}
>
```

## Style

| Prop                         | Type                                                                               | Default      |
| ---------------------------- | ---------------------------------------------------------------------------------- | ------------ |
| `size`                       | `[width, height]`                                                                  | `[100, 100]` |
| `backgroundColor`            | colour                                                                             | white        |
| `opacity`                    | 0 to 1; multiplies fill, border and shadows                                        | 1            |
| `borderRadius`               | number or `[topLeft, topRight, bottomRight, bottomLeft]`; clamped to half the size | 0            |
| `borderWidth`, `borderColor` | number, colour                                                                     | 0, black     |
| `borderAlign`                | `'inside'`, `'middle'` or `'outside'`                                              | `'inside'`   |
| `boxShadow`                  | list of `{ inset?, color, blur, spread, offset: [x, y, z] }`; index 0 is topmost   | `[]`         |
| `zIndex`                     | paint order inside the batch                                                       | 0            |

- **Colours** are CSS strings (`#rgb[a]`, `#rrggbb[aa]`, `rgb()`, `rgba()`, named colours, `transparent`), hex numbers, three `Color`s, or sRGB tuples `[r, g, b, a?]` in 0 to 1.
- **Lengths** are in the rect's local units. Under a `scale={0.001}` group, author in pixels.
- **Shadows** follow CSS. `blur` is the CSS blur radius (σ = blur / 2), and `spread` grows the shadow on every side. An inset shadow's `offset[2]` sets its depth; negative is behind the surface, and the shadow parallaxes under a perspective camera.

## Examples

Run `pnpm --filter examples dev`, then open:

- `#/card`: a card with a spring-driven button.
- `#/hover`: exact hit testing.
- `#/shadows`: the shadow gallery; `?orbit` shows parallax.
- `#/sphere-menu`: a port of UIRect's SphereMenu sample.
- `#/grid`: the style grid.
- `#/bench`: 10,000 rects.

Add `?webgl` to use the WebGL2 backend. See [examples/README.md](examples/README.md).

## Development

```sh
pnpm install
pnpm test        # unit tests (node) and GPU tests (headless Chromium, WebGPU + WebGL2)
pnpm verify      # typecheck, format, tests, build, publint
```

GPU tests compare four scenes with golden images per platform and backend in `tests/gpu/__goldens__`. A missing golden is written locally, and fails in CI, which uploads what it rendered as an artifact. `UPDATE_GOLDENS=1 pnpm test:gpu` rewrites them; review the PNGs before committing.

Problems found in the Unity original while porting are listed in [docs/unity-issues.md](docs/unity-issues.md).

## License

MIT
