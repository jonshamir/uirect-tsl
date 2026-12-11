import { Matrix4, Mesh, OrthographicCamera, Scene, type Material } from 'three/webgpu'
import { createInstanceGeometry, writeInstance } from '../../../src/core/instanceGeometry.ts'

/** Pixel-space ortho camera: one unit is one pixel, origin bottom-left. */
export function pixelCamera(width: number, height: number): OrthographicCamera {
  const camera = new OrthographicCamera(0, width, height, 0, -100, 100)
  camera.position.z = 10
  camera.updateMatrixWorld()
  return camera
}

export const GRID = { cols: 32, cell: 8, rect: 6, count: 1000, size: 256 }

export function gridColour(i: number): [number, number, number] {
  return [(i % 10) / 9, (Math.floor(i / 10) % 10) / 9, (Math.floor(i / 100) % 10) / 9]
}

export function gridCentre(i: number): [number, number] {
  const col = i % GRID.cols
  const row = Math.floor(i / GRID.cols)
  return [col * GRID.cell + GRID.cell / 2, row * GRID.cell + GRID.cell / 2]
}

/** 1,000 rects on a 32-column grid of 8 px cells, each 6×6 px with mixed colours and radii. */
export function makeGridScene(material: Material): { scene: Scene; mesh: Mesh } {
  const geometry = createInstanceGeometry(GRID.count)
  const matrix = new Matrix4()
  for (let i = 0; i < GRID.count; i++) {
    const [x, y] = gridCentre(i)
    matrix.makeTranslation(x, y, 0)
    writeInstance(geometry, i, {
      matrix,
      a0: [GRID.rect, GRID.rect, 0, 0],
      a1: [(i % 4) * 0.75, 0, 0, 0],
      a2: [...gridColour(i), 1],
      a3: [0, 0, 0, 0],
      a4: [0, 0, 0, -1],
    })
  }
  geometry.instanceCount = GRID.count
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  const scene = new Scene()
  scene.add(mesh)
  return { scene, mesh }
}

/** RGBA at pixel (x, y), y measured from the bottom row. */
export function pixelAt(data: ArrayLike<number>, width: number, x: number, y: number): number[] {
  const o = (y * width + x) * 4
  return [data[o]!, data[o + 1]!, data[o + 2]!, data[o + 3]!]
}
