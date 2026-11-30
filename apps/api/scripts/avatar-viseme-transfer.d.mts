import type { Buffer } from 'node:buffer'

export interface AvatarGlbPrimitive {
  attributes: Record<string, number>
  indices: number
  targets?: Array<Record<string, number>>
  mode?: number
}

export interface AvatarGlbMesh {
  name: string
  primitives: AvatarGlbPrimitive[]
  extras?: { targetNames?: string[] }
  weights?: number[]
}

export interface AvatarGlbDocument {
  json: {
    meshes: AvatarGlbMesh[]
    nodes: Array<{
      name?: string
      mesh?: number
      skin?: number
      weights?: number[]
    }>
    accessors: Array<{
      bufferView?: number
      byteOffset?: number
      componentType: number
      count: number
      type: string
    }>
    bufferViews: Array<{
      buffer: number
      byteOffset?: number
      byteLength: number
    }>
  }
  binary: Buffer
}

export interface AvatarVisemeMetric {
  mesh: string
  viseme: string
  movedVertices: number
  maximumDisplacement: number
}

export const AVATAR_OCULUS_VISEME_NAMES: string[]
export const AVATAR_VISEME_SOURCE_DIRECTORY: URL
export const AVATAR_VISEME_OUTPUT_DIRECTORY: URL
export const AVATAR_VISEME_REPORT_PATH: URL
export function decodeAvatarGlb(bytes: Buffer): AvatarGlbDocument
export function readAvatarAccessor(
  document: AvatarGlbDocument,
  index: number,
): Float64Array
export function fitAvatarFaceDeformationTransform(
  sourcePositions: Float64Array,
  targetPositions: Float64Array,
): {
  linear: number[][]
  translation: number[]
  alignmentRootMeanSquare: number
  determinant: number
}
export function transformAvatarVisemeDeltas(
  deltas: Float64Array,
  linear: number[][],
): Float32Array
export function transferAvatarOculusVisemes(
  sourceBytes: Buffer,
  donorBytes: Buffer,
): {
  bytes: Buffer
  meshes: Array<{
    mesh: string
    skin: number
    vertices: number
    alignmentRootMeanSquare: number
    linearTransform: number[][]
  }>
}
export function validateAvatarVisemeTransfer(
  originalBytes: Buffer,
  outputBytes: Buffer,
  donorBytes: Buffer,
): AvatarVisemeMetric[]
export function generateAvatarVisemeAssets(options?: {
  check?: boolean
}): Promise<unknown>
