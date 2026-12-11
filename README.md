# uirect-tsl

A port of [UIRect](https://github.com/jonshamir/UIRect) to three.js: rounded rects with per-corner radii, borders and drop and inset shadows, as TSL nodes, an instanced batch renderer and a thin React Three Fiber component. It runs on `WebGPURenderer`'s WebGPU and WebGL2 backends.

Status: pre-release, under construction. See [docs/roadmap.md](docs/roadmap.md) for progress and [docs/spec.md](docs/spec.md) for the design.

## Entry points

- `uirect-tsl/nodes`: pure TSL functions with no scene objects, reusable from any NodeMaterial.
- `uirect-tsl`: the batch, the rect object, the material factory and the style helpers.
- `uirect-tsl/react`: React Three Fiber bindings.

## Development

```sh
pnpm install
pnpm test        # unit tests (node) and GPU tests (headless Chromium, WebGPU + WebGL2)
pnpm build
```

## License

MIT
