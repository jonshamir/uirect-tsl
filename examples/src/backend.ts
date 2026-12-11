/** `?webgl` in the URL forces WebGPURenderer's WebGL2 backend. */
export const forceWebGL = new URLSearchParams(location.search).has('webgl')
