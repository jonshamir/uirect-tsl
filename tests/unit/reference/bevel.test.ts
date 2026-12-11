import { describe, expect, test } from 'vitest'
import { BEVEL_DEPTH, bevel, bevelParallax } from '../../../src/reference/bevel.ts'
import { sdgRoundedBox, type Vec2, type Vec3, type Vec4 } from '../../../src/reference/sdf.ts'

/** Seeded PRNG (mulberry32) so the samples are the same on every run. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const normalize = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2])
  return [v[0] / l, v[1] / l, v[2] / l]
}
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const saturate = (v: number) => Math.min(Math.max(v, 0), 1)
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = saturate((x - e0) / (e1 - e0))
  return t * t * (3 - 2 * t)
}

/**
 * UIRect.shader lines 233–266, transliterated: Unity's frame (local +Z away from the viewer),
 * pos-space units (`pos = (uv * 2 − 1) * size`, twice local), UV-space parallax.
 */
function unityBevel(
  color: Vec3,
  uv: Vec2,
  size: Vec2,
  radii: Vec4,
  outerDist: number,
  bevelWidth: number,
  bevelStrength: number,
  objViewDir: Vec3,
  lightDir: Vec3,
): Vec3 {
  const viewDir = normalize(objViewDir)
  const h = 0.0005 * bevelWidth
  const newUV = [uv[0] - (viewDir[0] / viewDir[2]) * h, uv[1] - (viewDir[1] / viewDir[2]) * h]
  const newPos: Vec2 = [(newUV[0]! * 2 - 1) * size[0], (newUV[1]! * 2 - 1) * size[1]]
  const sdg = sdgRoundedBox(newPos, size, radii)
  const bevelDist = smoothstep(outerDist - bevelWidth, outerDist, sdg[0])
  const normal = normalize([
    sdg[1] * bevelStrength * bevelDist,
    sdg[2] * bevelStrength * bevelDist,
    1,
  ])
  const nl = dot(normal, lightDir)
  const reflection: Vec3 = [
    lightDir[0] - 2 * nl * normal[0],
    lightDir[1] - 2 * nl * normal[1],
    lightDir[2] - 2 * nl * normal[2],
  ]
  const specular = Math.pow(Math.max(dot(viewDir, reflection), 0), 10)
  let shading = nl - lightDir[2]
  shading = shading < 0 ? shading * 0.6 : shading
  shading = Math.abs(shading) * 0.1 + 0.5
  shading += specular * 0.2 * bevelDist
  return color.map((c) => saturate((shading * 2 - 1) * bevelStrength + c)) as unknown as Vec3
}

const LIGHT: Vec3 = [0, Math.SQRT1_2, Math.SQRT1_2]
const close = (a: Vec3, b: Vec3, tol = 1e-4) =>
  a.forEach((v, i) => expect(Math.abs(v - b[i]!)).toBeLessThanOrEqual(tol))

describe('bevel twin', () => {
  test("equals Unity's bevel on a 200 × 200 rect, with the view mirrored to Unity's frame", () => {
    const rnd = random(7)
    const half: Vec2 = [100, 100]
    const radii: Vec4 = [24, 24, 24, 24]
    for (let i = 0; i < 200; i++) {
      const p: Vec2 = [(rnd() * 2 - 1) * 108, (rnd() * 2 - 1) * 108]
      const view = normalize([rnd() * 2 - 1, rnd() * 2 - 1, 0.2 + rnd() * 0.8])
      const width = 1 + rnd() * 19
      const strength = rnd() * 2
      const color: Vec3 = [rnd(), rnd(), rnd()]
      const outer = i % 2 === 0 ? 0 : 3
      const ours = bevel(color, p, half, radii, outer, width, strength, view, LIGHT)
      const unity = unityBevel(
        color,
        [p[0] / 200 + 0.5, p[1] / 200 + 0.5],
        [200, 200],
        [48, 48, 48, 48],
        2 * outer,
        2 * width,
        strength,
        [view[0], view[1], -view[2]],
        LIGHT,
      )
      close(ours, unity)
    }
  })

  test('the parallax shift is BEVEL_DEPTH × width in local units, whatever the rect size', () => {
    expect(BEVEL_DEPTH).toBe(0.2)
    const view = normalize([-1, 0.5, 1])
    for (const x of [50, 200]) {
      const [qx, qy] = bevelParallax([x, 0], view, 10)
      expect(qx).toBeCloseTo(x - 2, 6) // 0.2 × 10 × view.x / view.z
      expect(qy).toBeCloseTo(1, 6)
    }
  })

  test('the light sets which edge is which: flipping its y swaps the top and bottom edges', () => {
    const half: Vec2 = [50, 20]
    const radii: Vec4 = [20, 20, 20, 20]
    const grey: Vec3 = [0.5, 0.5, 0.5]
    const flipped: Vec3 = [0, -Math.SQRT1_2, Math.SQRT1_2]
    const top = bevel(grey, [0, 19], half, radii, 0, 8, 1, [0, 0, 1], LIGHT)
    const bottom = bevel(grey, [0, -19], half, radii, 0, 8, 1, [0, 0, 1], LIGHT)
    expect(top[0]).not.toBeCloseTo(bottom[0], 3)
    close(bevel(grey, [0, 19], half, radii, 0, 8, 1, [0, 0, 1], flipped), bottom, 1e-9)
    close(bevel(grey, [0, -19], half, radii, 0, 8, 1, [0, 0, 1], flipped), top, 1e-9)
  })

  test('no width or no strength leaves the colour untouched', () => {
    const c: Vec3 = [0.2, 0.4, 0.6]
    const args = [[10, 0], [50, 20], [8, 8, 8, 8], 0] as const
    expect(bevel(c, ...args, 0, 1, [0, 0, 1], LIGHT)).toEqual(c)
    expect(bevel(c, ...args, 8, 0, [0.3, 0.2, 0.9], LIGHT)).toEqual(c)
  })

  test('edge-on and back-side views, huge widths and sharp corners stay finite', () => {
    const views: Vec3[] = [[1, 0, 0], normalize([0, 1, 1e-7]), normalize([0.3, 0.2, -0.9])]
    for (const view of views)
      for (const [width, r] of [
        [8, 8],
        [1000, 0],
      ] as const)
        for (let i = 0; i <= 40; i++)
          for (let j = 0; j <= 40; j++) {
            const out = bevel(
              [0.5, 0.5, 0.5],
              [-55 + i * 2.75, -25 + j * 1.25],
              [50, 20],
              [r, r, r, r],
              0,
              width,
              10,
              view,
              LIGHT,
            )
            expect(out.every(Number.isFinite)).toBe(true)
          }
  })
})
