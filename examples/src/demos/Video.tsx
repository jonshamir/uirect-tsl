// Texture fill from a video: `clip.webm` (examples/README.md has the ffmpeg command) plays on
// a rounded, bordered, beveled card, and on three thumbnails in a strip that clips them as
// they scroll past. Bevel, map and mask together. `?orbit` views it in perspective.
import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { SRGBColorSpace, VideoTexture, type Group } from 'three/webgpu'
import { UIRect, UIRectBatch, UIRectMask } from 'uirect-tsl/react'
import { rendererProps } from '../backend.ts'
import { FitZoom } from '../fit.tsx'
import { Orbit, orbit } from '../orbit.tsx'

const STRIP: [number, number] = [400, 96]
const THUMB: [number, number] = [128, 72]
const STEP = THUMB[0] + 16

function useVideo() {
  const video = useMemo(() => {
    const v = document.createElement('video')
    v.src = `${import.meta.env.BASE_URL}clip.webm`
    v.loop = v.muted = v.playsInline = true
    v.crossOrigin = 'anonymous'
    return v
  }, [])
  const texture = useMemo(() => {
    const t = new VideoTexture(video)
    t.colorSpace = SRGBColorSpace
    return t
  }, [video])
  useEffect(() => {
    void video.play()
    return () => {
      video.pause()
      texture.dispose()
    }
  }, [video, texture])
  return texture
}

function Thumbnails({ map }: { map: VideoTexture }) {
  const row = useRef<Group>(null)
  useFrame(({ elapsed }) => {
    // Scroll right to left forever; five thumbnails cover the strip and its wrap.
    if (row.current) row.current.position.x = -((elapsed * 40) % STEP)
  })
  return (
    // One batch for every thumbnail: they share the video texture, so they draw in one call.
    <UIRectBatch map={map}>
      <group ref={row}>
        {[-2, -1, 0, 1, 2, 3].map((i) => (
          <UIRect
            key={i}
            size={THUMB}
            borderRadius={12}
            map={map}
            bevelWidth={4}
            position={[i * STEP, 0, 1]}
          />
        ))}
      </group>
    </UIRectBatch>
  )
}

function Scene() {
  const map = useVideo()
  return (
    <group>
      <UIRect
        size={[400, 225]}
        borderRadius={24}
        map={map}
        borderWidth={4}
        borderColor="#f2efe8"
        bevelWidth={10}
        boxShadow={[{ color: 'rgba(0, 0, 0, 0.4)', blur: 30, offset: [0, -10, 0] }]}
        position={[0, 70, 0]}
      />
      <UIRect
        size={STRIP}
        borderRadius={20}
        backgroundColor="#2a2d36"
        bevelWidth={3}
        position={[0, -110, 0]}
      >
        <UIRectMask>
          <Thumbnails map={map} />
        </UIRectMask>
      </UIRect>
    </group>
  )
}

export function Video() {
  return (
    <>
      <p
        style={{
          position: 'absolute',
          bottom: 8,
          left: 12,
          zIndex: 1,
          margin: 0,
          color: '#c8ccd6',
        }}
      >
        A video texture on a bordered, beveled card, and on thumbnails clipped by their strip.{' '}
        {orbit ? <a href={location.hash}>flat</a> : <a href={`?orbit${location.hash}`}>orbit</a>}
      </p>
      {orbit ? (
        <Canvas
          renderer={rendererProps}
          camera={{ position: [0, 0, 720], fov: 45, near: 1, far: 5000 }}
          background="#15171c"
        >
          <Orbit />
          <Scene />
        </Canvas>
      ) : (
        <Canvas
          renderer={rendererProps}
          orthographic
          camera={{ position: [0, 0, 10] }}
          background="#15171c"
        >
          <FitZoom width={480} height={440} />
          <Scene />
        </Canvas>
      )}
    </>
  )
}
