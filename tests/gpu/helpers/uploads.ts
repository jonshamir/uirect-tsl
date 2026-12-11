import type { InterleavedBuffer, WebGPURenderer } from 'three/webgpu'

/* eslint-disable @typescript-eslint/no-explicit-any -- reaches into backend internals */

const bytesOf = (data: ArrayBufferView | ArrayBuffer, offset = 0, size?: number) => {
  const per = ArrayBuffer.isView(data)
    ? ((data as unknown as { BYTES_PER_ELEMENT?: number }).BYTES_PER_ELEMENT ?? 1)
    : 1
  if (size !== undefined) return size * per
  return data.byteLength - offset * per
}

/**
 * Counts the bytes uploaded into `buffer`'s GPU copy while `fn` runs, on either backend:
 * `queue.writeBuffer` on WebGPU, `bufferSubData`/`bufferData` on WebGL2 while that buffer is
 * bound. Other uploads (uniforms, other geometry) are ignored. `buffer` must already exist on
 * the GPU, so render once before measuring.
 */
export async function countUploadBytes(
  renderer: WebGPURenderer,
  buffer: InterleavedBuffer,
  fn: () => unknown,
): Promise<number> {
  const backend = renderer.backend as any
  const gpu = backend.get(buffer)
  let bytes = 0
  if (backend.isWebGPUBackend) {
    if (!gpu.buffer) throw new Error('countUploadBytes: buffer not on the GPU yet')
    const queue = backend.device.queue as GPUQueue
    const original = queue.writeBuffer
    queue.writeBuffer = function (
      this: GPUQueue,
      target: GPUBuffer,
      offset: number,
      data: any,
      dataOffset?: number,
      size?: number,
    ) {
      if (target === gpu.buffer) bytes += bytesOf(data, dataOffset, size)
      return (original as any).call(this, target, offset, data, dataOffset, size)
    } as GPUQueue['writeBuffer']
    try {
      await fn()
    } finally {
      queue.writeBuffer = original
    }
  } else {
    if (!gpu.bufferGPU) throw new Error('countUploadBytes: buffer not on the GPU yet')
    const gl = backend.gl as WebGL2RenderingContext
    const bound = (target: number) =>
      gl.getParameter(
        target === gl.ARRAY_BUFFER ? gl.ARRAY_BUFFER_BINDING : gl.COPY_WRITE_BUFFER_BINDING,
      ) === gpu.bufferGPU
    const sub = gl.bufferSubData
    const full = gl.bufferData
    gl.bufferSubData = function (
      this: WebGL2RenderingContext,
      target: number,
      dst: number,
      data: any,
      srcOffset?: number,
      length?: number,
    ) {
      if (bound(target)) bytes += bytesOf(data, srcOffset, length || undefined)
      return (sub as any).apply(this, arguments)
    } as typeof gl.bufferSubData
    gl.bufferData = function (this: WebGL2RenderingContext, target: number, data: any) {
      if (bound(target) && typeof data !== 'number') bytes += bytesOf(data)
      return (full as any).apply(this, arguments)
    } as typeof gl.bufferData
    try {
      await fn()
    } finally {
      gl.bufferSubData = sub
      gl.bufferData = full
    }
  }
  return bytes
}
