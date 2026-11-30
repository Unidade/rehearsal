import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

export const AVATAR_OCULUS_VISEME_NAMES = [
  'viseme_sil',
  'viseme_PP',
  'viseme_FF',
  'viseme_TH',
  'viseme_DD',
  'viseme_kk',
  'viseme_CH',
  'viseme_SS',
  'viseme_nn',
  'viseme_RR',
  'viseme_aa',
  'viseme_E',
  'viseme_I',
  'viseme_O',
  'viseme_U',
]
const AVATAR_COMPONENT_WIDTHS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }
const AVATAR_COMPONENT_READERS = {
  5121: ['readUInt8', 1],
  5123: ['readUInt16LE', 2],
  5125: ['readUInt32LE', 4],
  5126: ['readFloatLE', 4],
}
export const AVATAR_VISEME_SOURCE_DIRECTORY = new URL(
  '../asset-sources/avatars/',
  import.meta.url,
)
export const AVATAR_VISEME_OUTPUT_DIRECTORY = new URL(
  '../public/rehearsal/avatars/',
  import.meta.url,
)
export const AVATAR_VISEME_REPORT_PATH = new URL(
  '../../../docs/research/avatar-viseme-transfer/transfer-report.json',
  import.meta.url,
)

export function decodeAvatarGlb(bytes) {
  assert.equal(bytes.readUInt32LE(0), 0x46546c67, 'Expected GLB magic')
  assert.equal(bytes.readUInt32LE(4), 2, 'Expected GLB v2')
  assert.equal(bytes.readUInt32LE(8), bytes.length, 'Invalid GLB length')
  const jsonLength = bytes.readUInt32LE(12)
  assert.equal(bytes.readUInt32LE(16), 0x4e4f534a)
  const json = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8'))
  const binaryOffset = 20 + jsonLength
  assert.equal(bytes.readUInt32LE(binaryOffset + 4), 0x004e4942)
  assert.equal(
    binaryOffset + 8 + bytes.readUInt32LE(binaryOffset),
    bytes.length,
  )
  assert.equal(json.buffers.length, 1, 'Only self-contained GLBs are supported')
  assert.equal(json.buffers[0].uri, undefined)
  return {
    json,
    binary: bytes.subarray(
      binaryOffset + 8,
      binaryOffset + 8 + json.buffers[0].byteLength,
    ),
  }
}

export function readAvatarAccessor(document, index) {
  const accessor = document.json.accessors[index]
  const width = AVATAR_COMPONENT_WIDTHS[accessor.type]
  const [reader, componentBytes] =
    AVATAR_COMPONENT_READERS[accessor.componentType] ?? []
  assert.ok(width && reader, 'Unsupported avatar accessor format')
  assert.ok(
    !accessor.normalized,
    'Normalized topology accessors are unsupported',
  )
  const values = new Float64Array(accessor.count * width)
  function copyAvatarAccessorValues(viewIndex, byteOffset, count, indices) {
    const view = document.json.bufferViews[viewIndex]
    assert.equal(view.buffer, 0)
    const stride = view.byteStride ?? width * componentBytes
    for (let row = 0; row < count; row++) {
      const target = indices ? indices[row] : row
      for (let column = 0; column < width; column++) {
        const offset =
          (view.byteOffset ?? 0) +
          byteOffset +
          row * stride +
          column * componentBytes
        assert.ok(
          offset + componentBytes <= (view.byteOffset ?? 0) + view.byteLength,
          'Accessor exceeds buffer view',
        )
        const value = document.binary[reader](offset)
        assert.ok(Number.isFinite(value), 'Non-finite avatar attribute')
        values[target * width + column] = value
      }
    }
  }
  if (accessor.bufferView !== undefined)
    copyAvatarAccessorValues(
      accessor.bufferView,
      accessor.byteOffset ?? 0,
      accessor.count,
    )
  if (accessor.sparse) {
    const sparse = accessor.sparse
    const view = document.json.bufferViews[sparse.indices.bufferView]
    const [indexReader, indexBytes] =
      AVATAR_COMPONENT_READERS[sparse.indices.componentType]
    const indices = Array.from({ length: sparse.count }, (_, row) =>
      document.binary[indexReader](
        (view.byteOffset ?? 0) +
          (sparse.indices.byteOffset ?? 0) +
          row * indexBytes,
      ),
    )
    assert.ok(
      indices.every(
        (value, row) =>
          value < accessor.count && (row === 0 || value > indices[row - 1]),
      ),
    )
    copyAvatarAccessorValues(
      sparse.values.bufferView,
      sparse.values.byteOffset ?? 0,
      sparse.count,
      indices,
    )
  }
  return values
}

function assertAvatarTopologyCorrespondence(
  source,
  sourcePrimitive,
  target,
  targetPrimitive,
) {
  assert.equal(targetPrimitive.mode ?? 4, 4)
  assert.equal(sourcePrimitive.mode ?? 4, 4)
  assert.deepEqual(
    readAvatarAccessor(target, targetPrimitive.indices),
    readAvatarAccessor(source, sourcePrimitive.indices),
    'Avatar triangle ordering differs',
  )
  assert.deepEqual(
    readAvatarAccessor(target, targetPrimitive.attributes.TEXCOORD_0),
    readAvatarAccessor(source, sourcePrimitive.attributes.TEXCOORD_0),
    'Avatar UV vertex correspondence differs',
  )
  assert.equal(
    target.json.accessors[targetPrimitive.attributes.POSITION].count,
    source.json.accessors[sourcePrimitive.attributes.POSITION].count,
  )
}

function solveAvatarFaceLinearSystem(matrix, vector) {
  const rows = matrix.map((row, index) => [...row, vector[index]])
  for (let column = 0; column < 3; column++) {
    let pivot = column
    for (let row = column + 1; row < 3; row++)
      if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column]))
        pivot = row
    ;[rows[column], rows[pivot]] = [rows[pivot], rows[column]]
    assert.ok(
      Math.abs(rows[column][column]) > 1e-10,
      'Degenerate avatar face alignment',
    )
    const divisor = rows[column][column]
    for (let index = column; index < 4; index++) rows[column][index] /= divisor
    for (let row = 0; row < 3; row++) {
      if (row === column) continue
      const factor = rows[row][column]
      for (let index = column; index < 4; index++)
        rows[row][index] -= factor * rows[column][index]
    }
  }
  return rows.map((row) => row[3])
}

/** Fit neutral corresponding vertices; translation must never enter morph deltas. */
export function fitAvatarFaceDeformationTransform(
  sourcePositions,
  targetPositions,
) {
  assert.equal(sourcePositions.length, targetPositions.length)
  const count = sourcePositions.length / 3
  const sourceMean = [0, 0, 0]
  const targetMean = [0, 0, 0]
  for (let index = 0; index < sourcePositions.length; index++) {
    sourceMean[index % 3] += sourcePositions[index] / count
    targetMean[index % 3] += targetPositions[index] / count
  }
  const covariance = Array.from({ length: 3 }, () => [0, 0, 0])
  const crossCovariance = Array.from({ length: 3 }, () => [0, 0, 0])
  for (let vertex = 0; vertex < count; vertex++) {
    for (let row = 0; row < 3; row++) {
      for (let column = 0; column < 3; column++) {
        covariance[row][column] +=
          (sourcePositions[vertex * 3 + row] - sourceMean[row]) *
          (sourcePositions[vertex * 3 + column] - sourceMean[column])
        crossCovariance[row][column] +=
          (sourcePositions[vertex * 3 + column] - sourceMean[column]) *
          (targetPositions[vertex * 3 + row] - targetMean[row])
      }
    }
  }
  const linear = crossCovariance.map((row) =>
    solveAvatarFaceLinearSystem(covariance, row),
  )
  const translation = targetMean.map(
    (value, row) =>
      value -
      linear[row].reduce(
        (sum, scale, column) => sum + scale * sourceMean[column],
        0,
      ),
  )
  const determinant =
    linear[0][0] * (linear[1][1] * linear[2][2] - linear[1][2] * linear[2][1]) -
    linear[0][1] * (linear[1][0] * linear[2][2] - linear[1][2] * linear[2][0]) +
    linear[0][2] * (linear[1][0] * linear[2][1] - linear[1][1] * linear[2][0])
  assert.ok(
    determinant > 0.4 && determinant < 2,
    'Unsafe face scale or reflection',
  )
  let squaredError = 0
  for (let vertex = 0; vertex < count; vertex++) {
    for (let row = 0; row < 3; row++) {
      const fitted =
        translation[row] +
        linear[row].reduce(
          (sum, scale, column) =>
            sum + scale * sourcePositions[vertex * 3 + column],
          0,
        )
      squaredError += (fitted - targetPositions[vertex * 3 + row]) ** 2
    }
  }
  const alignmentRootMeanSquare = Math.sqrt(squaredError / count)
  assert.ok(
    alignmentRootMeanSquare < 0.02,
    'Face alignment residual exceeds 20 mm',
  )
  return { linear, translation, alignmentRootMeanSquare, determinant }
}

export function transformAvatarVisemeDeltas(deltas, linear) {
  const output = new Float32Array(deltas.length)
  for (let vertex = 0; vertex < deltas.length / 3; vertex++) {
    for (let row = 0; row < 3; row++)
      output[vertex * 3 + row] = linear[row].reduce(
        (sum, scale, column) => sum + scale * deltas[vertex * 3 + column],
        0,
      )
  }
  return output
}

function calculateAvatarGeometryNormals(positions, indices) {
  const normals = new Float64Array(positions.length)
  for (let triangle = 0; triangle < indices.length; triangle += 3) {
    const a = indices[triangle] * 3
    const b = indices[triangle + 1] * 3
    const c = indices[triangle + 2] * 3
    const ab = [0, 1, 2].map(
      (axis) => positions[b + axis] - positions[a + axis],
    )
    const ac = [0, 1, 2].map(
      (axis) => positions[c + axis] - positions[a + axis],
    )
    const cross = [
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0],
    ]
    for (const vertex of [a, b, c])
      for (let axis = 0; axis < 3; axis++) normals[vertex + axis] += cross[axis]
  }
  for (let vertex = 0; vertex < normals.length; vertex += 3) {
    const length = Math.hypot(...normals.subarray(vertex, vertex + 3))
    if (length > 0)
      for (let axis = 0; axis < 3; axis++) normals[vertex + axis] /= length
  }
  return normals
}

/** Preserve authored neutral normals, adding only the change caused by deformation. */
function calculateAvatarMorphNormalDeltas(
  positions,
  authoredNormals,
  indices,
  positionDeltas,
) {
  const originalNormals = calculateAvatarGeometryNormals(positions, indices)
  const morphedPositions = positions.map(
    (value, index) => value + positionDeltas[index],
  )
  const morphedNormals = calculateAvatarGeometryNormals(
    morphedPositions,
    indices,
  )
  const deltas = new Float32Array(positions.length)
  for (let vertex = 0; vertex < positions.length; vertex += 3) {
    const normal = [0, 1, 2].map(
      (axis) =>
        authoredNormals[vertex + axis] +
        morphedNormals[vertex + axis] -
        originalNormals[vertex + axis],
    )
    const length = Math.hypot(...normal)
    assert.ok(length > 1e-8)
    for (let axis = 0; axis < 3; axis++)
      deltas[vertex + axis] =
        normal[axis] / length - authoredNormals[vertex + axis]
  }
  // A zero position morph must preserve the neutral shading exactly.
  if (positionDeltas.every((value) => value === 0)) deltas.fill(0)
  return deltas
}

function appendAvatarMorphAccessor(document, chunks, values) {
  const bytes = Buffer.alloc(values.length * 4)
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let index = 0; index < values.length; index++) {
    assert.ok(Number.isFinite(values[index]))
    bytes.writeFloatLE(values[index], index * 4)
    min[index % 3] = Math.min(min[index % 3], values[index])
    max[index % 3] = Math.max(max[index % 3], values[index])
  }
  const bufferView = document.json.bufferViews.length
  document.json.bufferViews.push({
    buffer: 0,
    byteOffset: document.json.buffers[0].byteLength,
    byteLength: bytes.length,
    target: 34962,
  })
  document.json.buffers[0].byteLength += bytes.length
  chunks.push(bytes)
  const accessor = document.json.accessors.length
  document.json.accessors.push({
    bufferView,
    componentType: 5126,
    count: values.length / 3,
    type: 'VEC3',
    min,
    max,
  })
  return accessor
}

function encodeAvatarGlb(document, chunks) {
  const unpaddedJson = Buffer.from(JSON.stringify(document.json))
  const json = Buffer.concat([
    unpaddedJson,
    Buffer.alloc((4 - (unpaddedJson.length % 4)) % 4, 0x20),
  ])
  const binary = Buffer.concat(chunks)
  const header = Buffer.alloc(20)
  header.writeUInt32LE(0x46546c67, 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(28 + json.length + binary.length, 8)
  header.writeUInt32LE(json.length, 12)
  header.writeUInt32LE(0x4e4f534a, 16)
  const binaryHeader = Buffer.alloc(8)
  binaryHeader.writeUInt32LE(binary.length, 0)
  binaryHeader.writeUInt32LE(0x004e4942, 4)
  return Buffer.concat([header, json, binaryHeader, binary])
}

export function transferAvatarOculusVisemes(sourceBytes, donorBytes) {
  const original = decodeAvatarGlb(sourceBytes)
  const donor = decodeAvatarGlb(donorBytes)
  const output = {
    json: structuredClone(original.json),
    binary: original.binary,
  }
  assert.ok(
    !original.json.animations?.some((animation) =>
      animation.channels.some((channel) => channel.target.path === 'weights'),
    ),
    'Existing morph animations need their output accessor widths migrated',
  )
  assert.ok(
    !original.json.meshes.some((mesh) =>
      mesh.extras?.targetNames?.some((name) => name.startsWith('viseme_')),
    ),
    'Source already contains visemes',
  )
  const chunks = [
    original.binary,
    Buffer.alloc((4 - (original.binary.length % 4)) % 4),
  ]
  output.json.buffers[0].byteLength = chunks.reduce(
    (sum, chunk) => sum + chunk.length,
    0,
  )
  const donorMeshes = new Map(
    donor.json.meshes.map((mesh) => [mesh.name, mesh]),
  )
  const headTransforms = new Map()
  for (const node of original.json.nodes) {
    const mesh = original.json.meshes[node.mesh]
    if (!mesh || !/^Wolf3D_Head(?:\.\d+)?$/.test(mesh.name)) continue
    assert.equal(mesh.primitives.length, 1)
    assert.ok(node.skin !== undefined)
    const donorPrimitive = donorMeshes.get('Wolf3D_Head').primitives[0]
    assertAvatarTopologyCorrespondence(
      donor,
      donorPrimitive,
      original,
      mesh.primitives[0],
    )
    headTransforms.set(
      node.skin,
      fitAvatarFaceDeformationTransform(
        readAvatarAccessor(donor, donorPrimitive.attributes.POSITION),
        readAvatarAccessor(original, mesh.primitives[0].attributes.POSITION),
      ),
    )
  }
  assert.equal(
    headTransforms.size,
    original.json.skins.length,
    'Each avatar skeleton must have one corresponding head',
  )
  const transferredMeshes = []
  for (const [meshIndex, mesh] of output.json.meshes.entries()) {
    const baseName = mesh.name.replace(/\.\d+$/, '')
    if (
      !['Wolf3D_Head', 'Wolf3D_Teeth', 'EyeLeft', 'EyeRight'].includes(baseName)
    )
      continue
    const nodes = original.json.nodes.filter((node) => node.mesh === meshIndex)
    assert.equal(
      nodes.length,
      1,
      'Shared face meshes need explicit per-instance alignment',
    )
    const transform = headTransforms.get(nodes[0].skin)
    assert.ok(transform)
    const donorMesh = donorMeshes.get(baseName)
    assert.deepEqual(donorMesh.extras.targetNames, AVATAR_OCULUS_VISEME_NAMES)
    assert.equal(mesh.primitives.length, 1)
    const primitive = mesh.primitives[0]
    const donorPrimitive = donorMesh.primitives[0]
    assertAvatarTopologyCorrespondence(
      donor,
      donorPrimitive,
      original,
      primitive,
    )
    assert.equal(mesh.extras.targetNames.length, primitive.targets.length)
    const positions = readAvatarAccessor(
      original,
      primitive.attributes.POSITION,
    )
    const normals = readAvatarAccessor(original, primitive.attributes.NORMAL)
    const indices = readAvatarAccessor(original, primitive.indices)
    for (const donorTarget of donorPrimitive.targets) {
      const deltas = transformAvatarVisemeDeltas(
        readAvatarAccessor(donor, donorTarget.POSITION),
        transform.linear,
      )
      primitive.targets.push({
        POSITION: appendAvatarMorphAccessor(output, chunks, deltas),
        NORMAL: appendAvatarMorphAccessor(
          output,
          chunks,
          calculateAvatarMorphNormalDeltas(positions, normals, indices, deltas),
        ),
      })
    }
    mesh.extras.targetNames.push(...AVATAR_OCULUS_VISEME_NAMES)
    mesh.weights = [
      ...(mesh.weights ??
        Array(
          primitive.targets.length - AVATAR_OCULUS_VISEME_NAMES.length,
        ).fill(0)),
      ...Array(AVATAR_OCULUS_VISEME_NAMES.length).fill(0),
    ]
    for (const node of output.json.nodes.filter(
      (node) => node.mesh === meshIndex && node.weights,
    ))
      node.weights.push(...Array(AVATAR_OCULUS_VISEME_NAMES.length).fill(0))
    transferredMeshes.push({
      mesh: mesh.name,
      skin: nodes[0].skin,
      vertices: positions.length / 3,
      alignmentRootMeanSquare: transform.alignmentRootMeanSquare,
      linearTransform: transform.linear,
    })
  }
  assert.equal(
    transferredMeshes.length,
    headTransforms.size * 4,
    'Missing face component',
  )
  return { bytes: encodeAvatarGlb(output, chunks), meshes: transferredMeshes }
}

export function validateAvatarVisemeTransfer(
  originalBytes,
  outputBytes,
  donorBytes,
) {
  const original = decodeAvatarGlb(originalBytes)
  const output = decodeAvatarGlb(outputBytes)
  const donor = decodeAvatarGlb(donorBytes)
  assert.deepEqual(
    output.binary.subarray(0, original.binary.length),
    original.binary,
    'Original geometry, textures and skin data changed',
  )
  assert.deepEqual(
    output.json.nodes.map((node) => ({ ...node, weights: undefined })),
    original.json.nodes.map((node) => ({ ...node, weights: undefined })),
  )
  for (const key of [
    'skins',
    'images',
    'textures',
    'materials',
    'scenes',
    'scene',
    'animations',
  ])
    assert.deepEqual(output.json[key], original.json[key], `${key} changed`)
  assert.deepEqual(
    output.json.bufferViews.slice(0, original.json.bufferViews.length),
    original.json.bufferViews,
  )
  assert.deepEqual(
    output.json.accessors.slice(0, original.json.accessors.length),
    original.json.accessors,
  )
  const metrics = []
  for (const [index, mesh] of output.json.meshes.entries()) {
    const originalMesh = original.json.meshes[index]
    if (
      mesh.primitives[0].targets?.length ===
      originalMesh.primitives[0].targets?.length
    ) {
      assert.deepEqual(mesh, originalMesh)
      continue
    }
    const originalTargetCount = originalMesh.extras.targetNames.length
    assert.deepEqual(mesh.extras.targetNames, [
      ...originalMesh.extras.targetNames,
      ...AVATAR_OCULUS_VISEME_NAMES,
    ])
    assert.deepEqual(
      mesh.primitives[0].targets.slice(0, originalTargetCount),
      originalMesh.primitives[0].targets,
    )
    assert.deepEqual(
      mesh.primitives[0].attributes,
      originalMesh.primitives[0].attributes,
    )
    assert.ok(mesh.weights.every((weight) => weight === 0))
    assert.equal(mesh.weights.length, mesh.extras.targetNames.length)
    const baseName = mesh.name.replace(/\.\d+$/, '')
    const skin = output.json.nodes.find((node) => node.mesh === index).skin
    const headNode = output.json.nodes.find(
      (node) =>
        node.skin === skin &&
        /^Wolf3D_Head(?:\.\d+)?$/.test(output.json.meshes[node.mesh]?.name),
    )
    const head = output.json.meshes[headNode.mesh].primitives[0]
    const donorHead = donor.json.meshes.find(
      (candidate) => candidate.name === 'Wolf3D_Head',
    ).primitives[0]
    const linear = fitAvatarFaceDeformationTransform(
      readAvatarAccessor(donor, donorHead.attributes.POSITION),
      readAvatarAccessor(output, head.attributes.POSITION),
    ).linear
    const donorPrimitive = donor.json.meshes.find(
      (candidate) => candidate.name === baseName,
    ).primitives[0]
    for (const [visemeIndex, name] of AVATAR_OCULUS_VISEME_NAMES.entries()) {
      const target =
        mesh.primitives[0].targets[originalTargetCount + visemeIndex]
      const deltas = readAvatarAccessor(output, target.POSITION)
      const expected = transformAvatarVisemeDeltas(
        readAvatarAccessor(donor, donorPrimitive.targets[visemeIndex].POSITION),
        linear,
      )
      assert.deepEqual(
        deltas,
        Float64Array.from(expected),
        'Transferred delta differs from aligned donor',
      )
      const normals = readAvatarAccessor(output, target.NORMAL)
      assert.equal(normals.length, deltas.length)
      let movedVertices = 0
      let maximumDisplacement = 0
      for (let vertex = 0; vertex < deltas.length; vertex += 3) {
        const displacement = Math.hypot(...deltas.subarray(vertex, vertex + 3))
        if (displacement > 1e-8) movedVertices++
        maximumDisplacement = Math.max(maximumDisplacement, displacement)
      }
      if (name === 'viseme_sil')
        assert.equal(maximumDisplacement, 0, 'Silence deforms the face')
      if (baseName === 'Wolf3D_Head' && name !== 'viseme_sil')
        assert.ok(movedVertices > 0, `${name} has no head movement`)
      assert.ok(maximumDisplacement < 0.1, 'Viseme displacement exceeds 100 mm')
      metrics.push({
        mesh: mesh.name,
        viseme: name,
        movedVertices,
        maximumDisplacement,
      })
    }
  }
  return metrics
}

export async function generateAvatarVisemeAssets({ check = false } = {}) {
  const donorBytes = await readFile(
    new URL('avatar1.glb', AVATAR_VISEME_OUTPUT_DIRECTORY),
  )
  const files = (await readdir(AVATAR_VISEME_SOURCE_DIRECTORY))
    .filter((name) => name.endsWith('.glb'))
    .sort()
  await mkdir(AVATAR_VISEME_OUTPUT_DIRECTORY, { recursive: true })
  const assets = []
  for (const file of files) {
    const originalBytes = await readFile(
      new URL(file, AVATAR_VISEME_SOURCE_DIRECTORY),
    )
    const generated = transferAvatarOculusVisemes(originalBytes, donorBytes)
    const outputName = file.replace(/\.glb$/, '-visemes.glb')
    const outputPath = new URL(outputName, AVATAR_VISEME_OUTPUT_DIRECTORY)
    if (check)
      assert.deepEqual(
        await readFile(outputPath),
        generated.bytes,
        `${outputName} is not reproducible`,
      )
    else await writeFile(outputPath, generated.bytes)
    const metrics = validateAvatarVisemeTransfer(
      originalBytes,
      generated.bytes,
      donorBytes,
    )
    assets.push({
      source: `apps/api/asset-sources/avatars/${file}`,
      output: `apps/api/public/rehearsal/avatars/${outputName}`,
      sourceSha256: createHash('sha256').update(originalBytes).digest('hex'),
      outputSha256: createHash('sha256').update(generated.bytes).digest('hex'),
      skeletons: decodeAvatarGlb(originalBytes).json.skins.length,
      originalBytes: originalBytes.length,
      outputBytes: generated.bytes.length,
      originalBinaryPreserved: true,
      completeVisemeSet: true,
      meshes: generated.meshes,
      visemes: metrics,
    })
  }
  const report = {
    donor: 'apps/api/public/rehearsal/avatars/avatar1.glb',
    donorSha256: createHash('sha256').update(donorBytes).digest('hex'),
    units: 'meters',
    assets,
  }
  if (check)
    assert.deepEqual(
      JSON.parse(await readFile(AVATAR_VISEME_REPORT_PATH, 'utf8')),
      report,
      'Transfer report is stale',
    )
  else {
    await mkdir(new URL('./', AVATAR_VISEME_REPORT_PATH), { recursive: true })
    await writeFile(
      AVATAR_VISEME_REPORT_PATH,
      `${JSON.stringify(report, null, 2)}\n`,
    )
  }
  console.log(
    `${check ? 'Verified' : 'Transferred'} ${assets.length} GLBs; all original binary data preserved; all 15 visemes validated.`,
  )
  return report
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  assert.ok(
    process.argv.slice(2).every((argument) => argument === '--check'),
    'Usage: avatar-viseme-transfer.mjs [--check]',
  )
  await generateAvatarVisemeAssets({ check: process.argv.includes('--check') })
}
