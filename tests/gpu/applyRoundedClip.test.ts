// applyRoundedClip on a plain three.js mesh: the same clip as a UIRect child gets. Same setup as
// masking.test.ts: 128×128, ortho, 1 unit = 1 px, origin at the centre, on black.
import { expect, test } from 'vitest'
import {
  Color,
  Mesh,
  MeshBasicNodeMaterial,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  Vector3,
  type Object3D,
} from 'three/webgpu'
import { applyRoundedClip } from '../../src/core/applyRoundedClip.ts'
import { UIRectBatch } from '../../src/core/UIRectBatch.ts'
import { UIRectMask } from '../../src/core/UIRectMask.ts'
import { describeBackends, maxAbsDiff, renderToFloat } from './backends.ts'

const S = 128

function camera() {
  const c = new OrthographicCamera(-S / 2, S / 2, S / 2, -S / 2, -100, 100)
  c.position.z = 10
  c.updateMatrixWorld()
  return c
}

const reader = (pixels: Float32Array) => (x: number, y: number) =>
  pixels[(Math.floor(y + S / 2) * S + Math.floor(x + S / 2)) * 4]!

const redPlane = (size = 100, material = new MeshBasicNodeMaterial({ color: '#ff0000' })) =>
  new Mesh(new PlaneGeometry(size, size), material)

describeBackends(
  'applyRoundedClip',
  (_backend, getRenderer) => {
    const render = (scene: Object3D) => {
      const renderer = getRenderer()
      renderer.setClearColor(new Color(0, 0, 0), 1)
      return renderToFloat(renderer, scene, camera(), S, S)
    }

    test('clips a mesh exactly as a UIRect child is clipped', async () => {
      const build = (child: (mask: UIRectMask) => Object3D) => {
        const scene = new Scene()
        const mask = new UIRectMask({ size: [64, 64], borderRadius: 12 })
        mask.rotation.z = Math.PI / 6
        scene.add(mask)
        const object = child(mask)
        object.rotation.z = Math.PI / 12
        mask.add(object)
        return scene
      }
      const withMesh = build((mask) => {
        const mesh = redPlane()
        applyRoundedClip(mesh.material, mask)
        return mesh
      })
      const batch = new UIRectBatch()
      const withRect = build(() =>
        batch.createRect({ size: [100, 100], backgroundColor: '#ff0000' }),
      )
      withRect.add(batch)
      const a = await render(withMesh)
      const b = await render(withRect)
      expect(reader(a)(0, 0)).toBeCloseTo(1, 3)
      expect(reader(a)(40, 40)).toBe(0)
      expect(maxAbsDiff(a, b)).toBeLessThanOrEqual(2 / 255)
    })

    test("keeps the material's own opacity", async () => {
      const scene = new Scene()
      const mask = new UIRectMask({ size: [64, 64] })
      scene.add(mask)
      const material = new MeshBasicNodeMaterial({
        color: '#ff0000',
        opacity: 0.5,
        transparent: true,
      })
      mask.add(redPlane(100, material))
      applyRoundedClip(material, mask)
      const at = reader(await render(scene))
      expect(at(0, 0)).toBeCloseTo(0.5, 3)
      expect(at(40, 0)).toBe(0)
    })

    test('the returned function undoes the clip', async () => {
      const scene = new Scene()
      const mask = new UIRectMask({ size: [64, 64] })
      scene.add(mask)
      const mesh = redPlane()
      mask.add(mesh)
      const before = mesh.material.opacityNode
      const undo = applyRoundedClip(mesh.material, mask)
      expect(reader(await render(scene))(40, 0)).toBe(0)
      undo()
      expect(mesh.material.opacityNode).toBe(before)
      expect(reader(await render(scene))(40, 0)).toBeCloseTo(1, 3)
    })

    test('applying again replaces the earlier clip', async () => {
      const scene = new Scene()
      const left = new UIRectMask({ size: [30, 30] })
      const right = new UIRectMask({ size: [30, 30] })
      left.position.x = -20
      right.position.x = 20
      scene.add(left, right)
      const mesh = redPlane()
      scene.add(mesh)
      applyRoundedClip(mesh.material, left)
      applyRoundedClip(mesh.material, right)
      const at = reader(await render(scene))
      expect(at(20, 0)).toBeCloseTo(1, 3)
      expect(at(-20, 0)).toBe(0)
    })

    test('follows the mask when it moves, with no further call', async () => {
      const scene = new Scene()
      const mask = new UIRectMask({ size: [64, 64] })
      scene.add(mask)
      const mesh = redPlane()
      scene.add(mesh)
      applyRoundedClip(mesh.material, mask)
      expect(reader(await render(scene))(36, 0)).toBe(0)
      mask.position.x = 10
      expect(reader(await render(scene))(36, 0)).toBeCloseTo(1, 3)
    })

    test('nested masks intersect', async () => {
      const scene = new Scene()
      const a = new UIRectMask({ size: [64, 64] })
      const b = new UIRectMask({ size: [64, 64] })
      a.position.x = -10
      b.position.x = 20
      scene.add(a)
      a.add(b)
      const mesh = redPlane()
      b.add(mesh)
      applyRoundedClip(mesh.material, b)
      const at = reader(await render(scene))
      expect(at(0, 0)).toBeCloseTo(1, 3)
      expect(at(-36, 0)).toBe(0)
      expect(at(36, 0)).toBe(0)
    })

    test('the first frame is already clipped', async () => {
      const scene = new Scene()
      const mask = new UIRectMask({ size: [64, 64] })
      mask.position.set(-20, 0, 0)
      scene.add(mask)
      const mesh = redPlane()
      scene.add(mesh)
      applyRoundedClip(mesh.material, mask)
      const at = reader(await render(scene))
      expect(at(16, 0)).toBe(0)
      expect(at(-20, 0)).toBeCloseTo(1, 3)
    })
  },
  { width: S, height: S },
)

test('the mask world point helper is in step with the scene', () => {
  // Guards the tests above: a rotated mask's local (28, 0) is inside, (36, 0) outside.
  const mask = new UIRectMask({ size: [64, 64] })
  mask.rotation.z = Math.PI / 6
  mask.updateMatrixWorld()
  expect(mask.localToWorld(new Vector3(28, 0, 0)).length()).toBeCloseTo(28, 6)
})
