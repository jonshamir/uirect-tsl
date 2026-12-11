import { NoToneMapping } from 'three/webgpu'

/** `?webgl` in the URL forces WebGPURenderer's WebGL2 backend. */
export const forceWebGL = new URLSearchParams(location.search).has('webgl')

/**
 * Renderer settings for every demo. R3F v10 defaults to ACES tone mapping, and
 * WebGPURenderer ignores a material's `toneMapped = false` (docs/renderer-notes.md), so UI
 * demos turn tone mapping off for the whole canvas.
 */
export const rendererProps = { forceWebGL, toneMapping: NoToneMapping }
