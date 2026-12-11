// Node-versus-reference harness: evaluates a TSL expression once per sample on the GPU.
// Each sample is one fragment of a float render target; its inputs are read from RGBA32F
// textures with textureLoad, so there is no filtering, colour transform or tone mapping.
import {
  DataTexture,
  FloatType,
  NearestFilter,
  NoColorSpace,
  NodeMaterial,
  QuadMesh,
  RGBAFormat,
  RenderTarget,
  type WebGPURenderer,
} from 'three/webgpu'
import { ivec2, screenCoordinate, textureLoad, vec4 } from 'three/tsl'
import type { Node } from 'three/webgpu'
import type { Vec4Node } from '../../src/nodes/types.ts'
import { flipRows, readTarget } from './backends.ts'

const WIDTH = 64

/**
 * Evaluates `build` for `count` samples. `inputs[k]` holds 4 floats per sample; `build`
 * receives one vec4 node per input and returns a vec4. Returns 4 floats per sample.
 */
export async function evalNode(
  renderer: WebGPURenderer,
  build: (inputs: Vec4Node[]) => Node,
  inputs: Float32Array[],
  count: number,
): Promise<Float32Array> {
  const height = Math.ceil(count / WIDTH)
  const textures = inputs.map((data) => {
    if (data.length !== count * 4)
      throw new Error(`input has ${data.length} floats, want ${count * 4}`)
    const padded = new Float32Array(WIDTH * height * 4)
    padded.set(data)
    const texture = new DataTexture(padded, WIDTH, height, RGBAFormat, FloatType)
    texture.minFilter = texture.magFilter = NearestFilter
    texture.colorSpace = NoColorSpace
    texture.needsUpdate = true
    return texture
  })
  // screenCoordinate is top-left origin on both backends, matching the texture's row order.
  const texel = ivec2(screenCoordinate.xy)
  const nodes = textures.map((t) => textureLoad(t, texel))
  const material = new NodeMaterial()
  material.fragmentNode = vec4(build(nodes as Vec4Node[]) as Vec4Node)
  const quad = new QuadMesh(material)
  const target = new RenderTarget(WIDTH, height, { type: FloatType, depthBuffer: false })
  target.texture.colorSpace = NoColorSpace

  const previous = renderer.getRenderTarget()
  renderer.setRenderTarget(target)
  quad.render(renderer)
  renderer.setRenderTarget(previous)
  const pixels = await readTarget(renderer, target) // bottom row first
  flipRows(pixels, WIDTH, height) // top row first = sample order

  target.dispose()
  material.dispose()
  textures.forEach((t) => t.dispose())
  return pixels.slice(0, count * 4)
}
