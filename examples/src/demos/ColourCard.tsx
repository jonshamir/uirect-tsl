// Manual check of blend space, on screen and in an XR headset: a 50% white quad over black,
// beside opaque swatches at sRGB 128 (what an sRGB-space blend gives) and 188 (linear blend).
import { useMemo } from 'react'
import { Canvas } from '@react-three/fiber'
import { Color, Mesh, MeshBasicNodeMaterial, NoToneMapping, PlaneGeometry } from 'three/webgpu'
import { VRButton } from 'three/addons/webxr/VRButton.js'
import { forceWebGL } from '../backend.ts'

function swatch(srgb: number | null, x: number): Mesh {
  const material = new MeshBasicNodeMaterial(
    srgb === null
      ? { color: new Color(1, 1, 1), transparent: true, opacity: 0.5, depthWrite: false }
      : { color: new Color().setRGB(srgb / 255, srgb / 255, srgb / 255, 'srgb') },
  )
  const mesh = new Mesh(new PlaneGeometry(0.3, 0.3), material)
  mesh.position.set(x, 1.4, -1)
  return mesh
}

export function ColourCard() {
  const meshes = useMemo(() => [swatch(128, -0.35), swatch(null, 0), swatch(188, 0.35)], [])
  const backdrop = useMemo(() => {
    const m = new Mesh(new PlaneGeometry(1.2, 0.5), new MeshBasicNodeMaterial({ color: 0x000000 }))
    m.position.set(0, 1.4, -1.01)
    return m
  }, [])
  return (
    <>
      <p style={{ position: 'absolute', top: 40, left: 12, zIndex: 1, maxWidth: 560 }}>
        Middle: 50% white over black. Left: sRGB 128 (sRGB-space blend). Right: sRGB 188 (linear
        blend). The middle patch should match whichever space the framebuffer blends in. In XR,
        enter the session from a WebXR-capable browser.
      </p>
      <Canvas
        renderer={{ forceWebGL, toneMapping: NoToneMapping }}
        camera={{ position: [0, 1.4, 0.2], rotation: [0, 0, 0], fov: 50 }}
        background="#333"
        onCreated={({ renderer }) => {
          renderer.xr.enabled = true
          const button = VRButton.createButton(renderer as never)
          button.dataset.uirect = 'vr'
          document.querySelectorAll('[data-uirect="vr"]').forEach((b) => b.remove())
          document.body.appendChild(button)
        }}
      >
        <primitive object={backdrop} />
        {meshes.map((m) => (
          <primitive key={m.uuid} object={m} />
        ))}
      </Canvas>
    </>
  )
}
