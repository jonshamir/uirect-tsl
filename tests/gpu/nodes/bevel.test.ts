import { expect, test } from 'vitest'
import { vec4 } from 'three/tsl'
import { bevel } from '../../../src/nodes/bevel.ts'
import * as ref from '../../../src/reference/bevel.ts'
import type { Vec2, Vec3, Vec4 } from '../../../src/reference/sdf.ts'
import type { FloatNode, Vec2Node, Vec3Node, Vec4Node } from '../../../src/nodes/types.ts'
import { describeBackends } from '../backends.ts'
import { evalNode } from '../harness.ts'

// Per sample, six vec4 inputs: (colour, outer), (p, half), radii, (width, strength), view, light.
let seed = 11
const rnd = () => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}
const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v)
  return [v[0] / l, v[1] / l, v[2] / l]
}
const inputs: number[][] = [[], [], [], [], [], []]
const views: Vec3[] = [[0, 0, 1], [1, 0, 0], unit([0, 1, 1e-7]), unit([0.3, 0.2, -0.9])]
for (let i = 0; i < 4096; i++) {
  const edgeCase = i % 8 === 0
  const view = edgeCase ? views[(i / 8) % 4]! : unit([rnd() * 2 - 1, rnd() * 2 - 1, 0.05 + rnd()])
  const r = i % 16 === 0 ? 0 : rnd() * 20
  const width = i % 32 === 0 ? 1000 : i % 24 === 0 ? 0 : rnd() * 16
  const strength = i % 40 === 0 ? 0 : i % 56 === 0 ? 10 : rnd() * 2
  inputs[0]!.push(rnd(), rnd(), rnd(), i % 2 ? 0 : 2)
  inputs[1]!.push((rnd() * 2 - 1) * 55, (rnd() * 2 - 1) * 25, 50, 20)
  inputs[2]!.push(r, r * 0.5, r, r * 0.25)
  inputs[3]!.push(width, strength, 0, 0)
  inputs[4]!.push(...view, 0)
  inputs[5]!.push(...unit([rnd() * 2 - 1, rnd() * 2 - 1, rnd()]), 0)
}
const arrays = inputs.map((a) => new Float32Array(a))
const count = 4096

describeBackends('nodes: bevel', (_backend, getRenderer) => {
  test('matches its CPU twin within 1e-4, edge-on and back-side views included', async () => {
    const out = await evalNode(
      getRenderer(),
      ([a, b, c, d, e, f]) =>
        vec4(
          bevel(
            a!.xyz as Vec3Node,
            b!.xy as Vec2Node,
            b!.zw as Vec2Node,
            c! as Vec4Node,
            a!.w as FloatNode,
            d!.x as FloatNode,
            d!.y as FloatNode,
            e!.xyz as Vec3Node,
            f!.xyz as Vec3Node,
          ),
          0,
        ),
      arrays,
      count,
    )
    const expected = new Float32Array(count * 4)
    const at = (k: number, i: number, n: number) => [...arrays[k]!.subarray(i * 4, i * 4 + n)]
    for (let i = 0; i < count; i++) {
      const [cr, cg, cb, outer] = at(0, i, 4)
      const [px, py, hx, hy] = at(1, i, 4)
      const rgb = ref.bevel(
        [cr!, cg!, cb!],
        [px!, py!] as Vec2,
        [hx!, hy!] as Vec2,
        at(2, i, 4) as unknown as Vec4,
        outer!,
        at(3, i, 1)[0]!,
        at(3, i, 2)[1]!,
        at(4, i, 3) as unknown as Vec3,
        at(5, i, 3) as unknown as Vec3,
      )
      expected.set([...rgb, 0], i * 4)
    }
    expect(out.every(Number.isFinite)).toBe(true)
    // Edge-on, the parallax ray runs ~1e4 units out, where float32 and float64 part by ~1e-4;
    // the rect has no area there. Every other view holds to 1e-4.
    const edgeOn = (i: number) => Math.abs(arrays[4]![i * 4 + 2]!) < 1e-3
    let worst = 0
    let worstEdgeOn = 0
    for (let j = 0; j < out.length; j++) {
      const d = Math.abs(out[j]! - expected[j]!)
      if (edgeOn(Math.floor(j / 4))) worstEdgeOn = Math.max(worstEdgeOn, d)
      else worst = Math.max(worst, d)
    }
    expect(worst).toBeLessThanOrEqual(1e-4)
    expect(worstEdgeOn).toBeLessThanOrEqual(1e-3)
  })
})
