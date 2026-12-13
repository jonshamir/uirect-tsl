// The JSON that scripts/unity-scenes.ts writes for each Unity scene, in three's axes and the
// canvas's units. Read by UnityScene.tsx.
import type { CurveKey, Quat, V2, V3 } from './layout.ts'

export type RGBA = [number, number, number, number]

export interface SceneShadow {
  inset?: boolean
  color: RGBA
  blur: number
  spread: number
  offset: V3
}

export interface SceneStyle {
  backgroundColor: RGBA
  opacity?: number
  borderRadius: [number, number, number, number]
  borderWidth?: number
  borderColor?: RGBA
  borderAlign?: 'inside' | 'middle' | 'outside'
  boxShadow?: SceneShadow[]
  bevelWidth?: number
  bevelStrength?: number
}

export interface SceneText {
  text: string
  fontSize: number
  color: RGBA
  bold: boolean
  /** 0 left, 0.5 centre, 1 right. */
  alignX: number
  /** 0 top, 0.5 middle, 1 bottom. */
  alignY: number
  /** Inner margins: left, top, right, bottom. */
  margin: [number, number, number, number]
}

/** One node of the canvas tree: a RectTransform, placed by its rect's centre. */
export interface SceneNode {
  name: string
  /** Rect centre in the parent's rect-centre frame. */
  position: V3
  quaternion?: Quat
  scale?: V3
  size: V2
  /** A UIRectImage on this node. */
  style?: SceneStyle
  /** A UIRectMask: the node's own rect when `source`, otherwise an explicit shape. */
  mask?: { source: true } | { size: V2; borderRadius: [number, number, number, number] }
  text?: SceneText
  /** Rotato.cs: a sine wobble around the start rotation, in degrees, Unity axes. */
  rotato?: { x: number; y: number; speed: number; start: Quat }
  /** Timeline curves on radius corners (0 tl, 1 tr, 2 br, 3 bl). */
  radiusCurves?: { corner: number; keys: CurveKey[] }[]
  children?: SceneNode[]
}

export interface UnityScene {
  name: string
  camera: {
    position: V3
    quaternion: Quat
    fov: number
    near: number
    far: number
    background: RGBA
  }
  root: SceneNode
  /** Features of the Unity scene the web version leaves out. */
  unsupported: string[]
}
