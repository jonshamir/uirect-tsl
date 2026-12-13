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

## Masking

A `UIRectMask` clips the rects below it in the scene graph to a rounded rect, antialiased, at any rotation or scale. It is an `Object3D`; whatever sits below it is clipped.

```ts
import { UIRectMask } from 'uirect-tsl'

const panel = batch.createRect({ size: [300, 400], borderRadius: 24, borderWidth: 4 })
const mask = new UIRectMask({ source: panel }) // the panel's shape, inside its border
panel.add(mask)
mask.add(batch.createRect({ size: [280, 80] })) // clipped to the panel

const window = new UIRectMask({ size: [200, 120], borderRadius: 12 }) // a shape of its own
```

- **Shape.** With `source`, the mask follows that rect's frame, size and radii as they change, inset by its border (an `inside` border by its full width, `middle` by half, `outside` not at all), so the border frames the content. Without one, it takes `size` and `borderRadius` in its own frame.
- **Nesting.** Masks inside masks intersect, up to four deep. Each batch holds up to 16 masks around its drawn rects (hidden ones don't count); past that, a warning, and the innermost masks clip nothing, while their outer masks still do.
- **Cost.** A batch draws in one call whether or not its rects are masked; the masked variant compiles once per batch.
- **Hit tests** skip clipped-off parts of a rect, as they are not drawn.
- **Off the mask's plane,** content (pushed along z, say) is clipped by projecting it straight onto the mask's plane, not along the view ray.

**Other meshes** (text from another library, images) clip the same way through `applyRoundedClip`, which works on any `NodeMaterial`. It multiplies the material's opacity by the clip and follows the mask every frame; it returns a function that undoes it. The clip belongs to the material, so use one material per mask. Raycasts against those meshes are not clipped.

```ts
import { applyRoundedClip } from 'uirect-tsl'

const undo = applyRoundedClip(textMesh.material, mask)
```

In React, `<UIRectMask>` inside a `<UIRect>` takes that rect as its source; elsewhere give it `size`. `useRoundedClip(material)` clips a material to the nearest enclosing `<UIRectMask>` while the component is mounted:

```tsx
import { UIRect, UIRectMask, useRoundedClip } from 'uirect-tsl/react'

;<UIRect size={[300, 400]} borderRadius={24}>
  <UIRectMask>
    <ScrollingList />
  </UIRectMask>
</UIRect>

function Label({ material }) {
  useRoundedClip(material)
  return <mesh material={material}>...</mesh>
}
```

## Bevels

`bevelWidth` shades a band of that width inside the rect's edge as if it were rounded over, lit by one directional light, with a small specular highlight. `bevelStrength` scales the effect (default 1). Either at 0 turns it off.

```ts
batch.createRect({ size: [220, 60], borderRadius: 9999, bevelWidth: 8 })
```

The light is one direction shared by every bevel, fixed in the world, so a panel that turns catches it on different edges. The default points up and toward a camera on +z, `(0, 1, 1)` normalised. Pass `'rect'` to read it in each rect's own frame instead (+y up, +z toward the viewer), so the bevels turn with their panel, as in UIRect. Change it at any time; nothing recompiles:

```ts
import { setBevelLight } from 'uirect-tsl'

setBevelLight(0, -1, 1) // from below, in the world
setBevelLight(0, 1, 1, 'rect') // from each rect's top
```

Under a perspective camera the bevel parallaxes as a raised edge: the rim stays on the rect's edge and the inner plateau sits `bevelStrength × bevelWidth / 2` above it. A batch compiles its bevel variant the first time one of its drawn rects has a bevel.

## Textures

`map` fills a rect with a texture, multiplied by `backgroundColor` (white by default, so the image shows as is). Borders, shadows, bevels and masks work as on any fill. The image's top is at the rect's top; outside the rect (under an `outside` border) the fill is the colour alone.

```ts
import { SRGBColorSpace, TextureLoader } from 'three/webgpu'

const photo = new TextureLoader().load('photo.jpg')
photo.colorSpace = SRGBColorSpace // images and video are sRGB
const batch = new UIRectBatch({ map: photo })
batch.createRect({ size: [320, 180], borderRadius: 16, map: photo })
```

- **One texture per batch.** A rect draws its `map` only if it is the batch's `map` (`batch.map` can change). Rects with another texture draw untextured, with a warning; give each texture its own batch.
- **Colour space.** Set `colorSpace = SRGBColorSpace` on images, canvases and video, as for any three.js colour texture. Without it the texels are taken as linear and look washed out.
- **Video and canvas** textures update as usual (`VideoTexture`, or `needsUpdate = true`).
- **React:** a `<UIRect map={texture}>` draws with the enclosing batch when that batch has the same texture: put many rects that share a texture (thumbnails, an atlas) in one `<UIRectBatch map={texture}>` to draw them in one call. Otherwise it gets a private batch for its texture, which its nested `<UIRect>`s share (drawn over the image; untextured unless their `map` is the same). Changing the texture keeps the batch; adding or removing `map` moves the rect between batches and remounts its children.
- **Draw order between batches** follows three.js: transparent objects sort by distance, so rects in different batches at the same depth can swap order. Give the textured rect's batch a `renderOrder`, or keep a few units of z between layers.

## Style

| Prop                          | Type                                                                               | Default      |
| ----------------------------- | ---------------------------------------------------------------------------------- | ------------ |
| `size`                        | `[width, height]`                                                                  | `[100, 100]` |
| `backgroundColor`             | colour                                                                             | white        |
| `opacity`                     | 0 to 1; multiplies fill, border and shadows                                        | 1            |
| `borderRadius`                | number or `[topLeft, topRight, bottomRight, bottomLeft]`; clamped to half the size | 0            |
| `borderWidth`, `borderColor`  | number, colour                                                                     | 0, black     |
| `borderAlign`                 | `'inside'`, `'middle'` or `'outside'`                                              | `'inside'`   |
| `boxShadow`                   | list of `{ inset?, color, blur, spread, offset: [x, y, z] }`; index 0 is topmost   | `[]`         |
| `zIndex`                      | paint order inside the batch                                                       | 0            |
| `bevelWidth`, `bevelStrength` | width of the bevelled band; how strongly it shades                                 | 0, 1         |
| `map`                         | texture, tinted by `backgroundColor`; drawn by the batch with the same `map`       | `null`       |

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
- `#/bevels`: nested beveled pills; `?orbit` shows the parallax.
- `#/video`: a video texture with a border, a bevel and a mask.
- `#/unity/<Scene>`: UIRect's Unity demo scenes, converted from the `.unity` files.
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
