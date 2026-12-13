import { describe, expect, test } from 'vitest'
import { bevel, bevelHeight, bevelParallax } from '../../../src/reference/bevel.ts'
import { smoothRamp } from '../../../src/reference/ramp.ts'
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
 * pos-space units (`pos = (uv * 2 − 1) * size`, twice local), UV-space parallax. With
 * `signed`, the diffuse keeps its sign: the fix suggested in docs/unity-issues.md #13.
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
  signed = false,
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
  shading = (signed ? shading : Math.abs(shading)) * 0.1 + 0.5
  shading += specular * 0.2 * bevelDist
  return color.map((c) => saturate((shading * 2 - 1) * bevelStrength + c)) as unknown as Vec3
}

const LIGHT: Vec3 = [0, Math.SQRT1_2, Math.SQRT1_2]
const close = (a: Vec3, b: Vec3, tol = 1e-4) =>
  a.forEach((v, i) => expect(Math.abs(v - b[i]!)).toBeLessThanOrEqual(tol))

describe('bevel twin', () => {
  const HALF: Vec2 = [50, 20]
  const SQUARE: Vec4 = [0, 0, 0, 0]

  test("equals Unity's bevel head-on from the front (no parallax in either), with #13's signed diffuse", () => {
    const rnd = random(7)
    const half: Vec2 = [100, 100]
    const radii: Vec4 = [24, 24, 24, 24]
    for (let i = 0; i < 200; i++) {
      const p: Vec2 = [(rnd() * 2 - 1) * 108, (rnd() * 2 - 1) * 108]
      const view: Vec3 = [0, 0, 1]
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
        true,
      )
      close(ours, unity)
    }
  })

  test('head-on, the edge facing the light brightens and the edge facing away darkens', () => {
    const grey: Vec3 = [0.5, 0.5, 0.5]
    const shade = (p: Vec2) => bevel(grey, p, HALF, SQUARE, 0, 8, 1, [0, 0, 1], LIGHT)[0]
    expect(shade([0, 0])).toBeCloseTo(0.5, 9) // the plateau is untouched
    expect(shade([0, 19.5])).toBeGreaterThan(0.53) // top, toward the light
    expect(shade([0, -19.5])).toBeLessThan(0.45) // bottom, away from it
    expect(shade([49.5, 0])).toBeLessThan(0.5) // sides tilt away from a light above
  })

  test("the highlight peaks where the eye sits on the light's mirror direction", () => {
    // Top rim of a 100 × 40 box: with the eye above, the rim stays put, its normal is
    // (0, 1, 1) / √2 and the light (0, 1, 1) / √2 mirrors onto itself, so the peak is at 45°.
    const grey: Vec3 = [0.5, 0.5, 0.5]
    const at = (deg: number) => {
      const a = (deg * Math.PI) / 180
      return bevel(grey, [0, 20], HALF, SQUARE, 0, 8, 1, [0, Math.sin(a), Math.cos(a)], LIGHT)[0]
    }
    const angles = Array.from({ length: 17 }, (_, i) => i * 5)
    const peak = angles.reduce((best, a) => (at(a) > at(best) ? a : best), 0)
    expect(peak).toBe(45)
    expect(at(45) - at(0)).toBeGreaterThan(0.05)
  })

  test('a view from behind shades as its mirror from the front', () => {
    const rnd = random(5)
    for (let i = 0; i < 200; i++) {
      const v = normalize([rnd() * 2 - 1, rnd() * 2 - 1, 0.2 + rnd()])
      const p: Vec2 = [(rnd() * 2 - 1) * 50, (rnd() * 2 - 1) * 20]
      const args = [[0.4, 0.5, 0.6], p, HALF, [12, 6, 12, 3], 0, 8, 1.2] as const
      close(bevel(...args, [v[0], v[1], -v[2]], LIGHT), bevel(...args, v, LIGHT), 1e-12)
    }
  })

  test("the height's slope is the shading normal's, strength × the fade ramp", () => {
    const [w, s, e] = [8, 1.5, 1e-4]
    expect(bevelHeight(0, w, s)).toBe(0)
    expect(bevelHeight(-3, w, s)).toBe(0)
    expect(bevelHeight(w, w, s)).toBeCloseTo((s * w) / 2, 12)
    expect(bevelHeight(3 * w, w, s)).toBeCloseTo((s * w) / 2, 12)
    for (let u = 0.25; u < w; u += 0.5) {
      const slope = (bevelHeight(u + e, w, s) - bevelHeight(u - e, w, s)) / (2 * e)
      expect(slope).toBeCloseTo(s * smoothRamp(-w, 0, -u), 6)
    }
  })

  const tanOf = (v: Vec3): Vec2 => [v[0] / Math.abs(v[2]), v[1] / Math.abs(v[2])]

  test('the plateau shifts by its height, strength × width / 2, on any rect size', () => {
    const view = normalize([0.3, -0.2, 1])
    const [tx, ty] = tanOf(view)
    for (const half of [HALF, [400, 300] as Vec2]) {
      const [qx, qy] = bevelParallax([3, -2], view, half, [10, 10, 10, 10], 0, 8, 1.5)
      expect(qx).toBeCloseTo(3 + tx * 6, 9)
      expect(qy).toBeCloseTo(-2 + ty * 6, 9)
    }
  })

  test('the rim stays on the edge where the slope faces the eye', () => {
    for (const view of [normalize([0.5, 0, 1]), normalize([2, 0.3, 1]), normalize([1, 0, -1])])
      for (const outer of [0, 2]) {
        const p: Vec2 = [50 + outer, 0]
        const [qx, qy] = bevelParallax(p, view, HALF, SQUARE, outer, 8, 1)
        expect(qx).toBeCloseTo(p[0], 9)
        expect(qy).toBeCloseTo(p[1], 9)
      }
  })

  test('the shaded point lies on the height field, where the view ray meets it', () => {
    const rnd = random(3)
    for (let i = 0; i < 2000; i++) {
      const view = normalize([rnd() * 2 - 1, rnd() * 2 - 1, 0.5 + rnd()])
      const [tx, ty] = tanOf(view)
      const width = 1 + rnd() * 15
      const strength = rnd() * 2
      const r = rnd() * 20
      const radii: Vec4 = [r, r * 0.5, r, r * 0.25]
      const p: Vec2 = [(rnd() * 2 - 1) * 50, (rnd() * 2 - 1) * 20]
      const [qx, qy] = bevelParallax(p, view, HALF, radii, 0, width, strength)
      const z = Math.abs(tx) > Math.abs(ty) ? (qx - p[0]) / tx : (qy - p[1]) / ty
      expect(qx - p[0]).toBeCloseTo(tx * z, 9)
      expect(qy - p[1]).toBeCloseTo(ty * z, 9)
      const h = bevelHeight(-sdgRoundedBox([qx, qy], HALF, radii)[0], width, strength)
      expect(Math.abs(h - z)).toBeLessThanOrEqual(1e-3 * Math.max(strength * width, 1))
    }
  })

  test('the band widens on the side facing the eye and narrows on the far side', () => {
    const view = normalize([0.5, 0, 1]) // eye to the right: the right rim faces it
    const shaded = (x: number) => {
      const q = bevelParallax([x, 0], view, HALF, SQUARE, 0, 8, 1)
      return sdgRoundedBox(q, HALF, SQUARE)[0] > -8 // inside the band, not on the plateau
    }
    let right = 0
    let left = 0
    for (let x = -50; x <= 50; x += 0.01) if (shaded(x)) x > 0 ? right++ : left++
    // Plateau edge at height 4 seen through tan 0.5: 8 + 2 on the near side, 8 − 2 on the far.
    expect(right / 100).toBeCloseTo(10, 1)
    expect(left / 100).toBeCloseTo(6, 1)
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
