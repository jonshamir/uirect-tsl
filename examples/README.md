# uirect-tsl examples

```sh
pnpm install
pnpm --filter examples dev
```

Every demo runs on `WebGPURenderer`. Add `?webgl` to the URL (before the `#`) to force its WebGL2 backend, for example `http://localhost:5173/?webgl#/grid`.

| Route           | What to look for                                                                                                                                                                              |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `#/spike`       | M0 spike: 1,000 instanced rects in one draw call.                                                                                                                                             |
| `#/colour-card` | Blend space: does the 50 % white patch match the 128 or the 188 swatch? Has a VR button for the XR check.                                                                                     |
| `#/grid`        | Radius × border width × alignment on light and dark panels. Compare with the UIRect sample scene in Unity.                                                                                    |
| `#/hairline`    | Borders of 0.25–2 units as the camera dollies out to 50×. Thin borders should fade smoothly, not break up.                                                                                    |
| `#/orbit`       | A horizontal panel from an orbiting camera down to 85° incidence. Add `?polar=80` to freeze the angle.                                                                                        |
| `#/bench`       | 10,000 rects in one batch. Animate one rect or all of them; reads frame time and restyle + flush time.                                                                                        |
| `#/hover`       | `<UIRect>` pointer events: exact hit tests (cut corners miss) and spring-driven `lerpStyle`.                                                                                                  |
| `#/shadows`     | Shadow gallery: drop blur × spread, mixed radii, thin bar, small blur under a large radius, inset spread, offset and depth. Orthographic for Unity comparison; `?orbit` shows inset parallax. |
| `#/card`        | A card from declarative `<UIRect>`s; the button's hover and press are springs applied through its ref (no React renders).                                                                     |
| `#/sphere-menu` | Port of UIRect's SphereMenu sample: 42 items on an icosphere, drag to spin, hover border, press push, click ripple.                                                                           |
| `#/masking`     | A rotated panel clips a scrolling list inside its border; each card clips its circle, and a text mesh clips through `useRoundedClip`. Drag or scroll; `?orbit` for perspective.               |
| `#/bevels`      | Five nested beveled pills after UIRect's `bevels.gif`, rocking. Compare side by side with the GIF; `?orbit` shows the bevel parallax.                                                         |
| `#/video`       | `clip.webm` on a bordered, beveled card, and on thumbnails clipped by a scrolling strip: bevel, map and mask together.                                                                        |
| `#/unity/Comp3` | UIRect's Unity demo scenes, one per entry in the picker, seen from each scene's camera. Compare with the scene open in Unity; `?orbit` adds drag-to-orbit.                                    |

Every demo except `#/spike` (the M0 spike material) draws through `UIRectBatch`.

### Unity scenes

`src/unity/scenes/*.json` are generated from UIRect's `Assets/Scenes/*.unity`. Re-run the converter after changing a scene:

```sh
node examples/scripts/unity-scenes.ts /path/to/UIRect
```

It prints each scene's rect count, and anything it could not port. Driven RectTransforms are saved zeroed in Unity scenes, so the converter re-runs GridLayoutGroup and HorizontalLayoutGroup (`src/unity/layout.ts`, tested in `tests/unit/unity-scenes.test.ts`). Test.cs, a play-mode restyle loop left on most rects, is ignored. A subtree with more than 16 masks (Grid2, Grid6) is split across extra batches, since a batch holds 16.

`examples/public/clip.webm` is generated (a Mandelbrot zoom, no third-party footage):

```sh
ffmpeg -f lavfi -i "mandelbrot=size=640x360:rate=30" -t 6 -c:v libvpx-vp9 -b:v 600k -pix_fmt yuv420p -an examples/public/clip.webm
```
