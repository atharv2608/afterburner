import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { NOISE_GLSL, useTextures } from './assets.ts'

export type Mat = 'concrete' | 'slab' | 'metal' | 'white' | 'steel' | 'dark' | 'glass' | 'warm' | 'cool' | 'solar' | 'earth' | 'yellow' | 'red'
type V3 = [number, number, number]

/** Collects simple solids and merges them by material, so a whole building costs a handful of draw calls. */
export class Kit {
  parts = new Map<Mat, THREE.BufferGeometry[]>()

  add(mat: Mat, src: THREE.BufferGeometry, pos: V3, rot: V3 = [0, 0, 0]) {
    const g = src.index ? src.toNonIndexed() : src
    // UVs in metres, projected along each vertex normal, so textures keep a constant real-world scale
    const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2)
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i))
      const top = ay > ax && ay > az
      uv[i * 2] = top || az >= ax ? p.getX(i) : p.getZ(i)
      uv[i * 2 + 1] = top ? p.getZ(i) : p.getY(i) + pos[1]
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1)))
    this.parts.set(mat, [...(this.parts.get(mat) ?? []), g])
    return this
  }
  /** Box standing on `y`. */
  box(mat: Mat, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0) {
    return this.add(mat, new THREE.BoxGeometry(w, h, d), [x, y + h / 2, z], [0, ry, 0])
  }
  cyl(mat: Mat, r0: number, r1: number, h: number, x: number, y: number, z: number, seg = 32) {
    return this.add(mat, new THREE.CylinderGeometry(r1, r0, h, seg), [x, y + h / 2, z])
  }
  /** Beam between two points. */
  beam(mat: Mat, r: number, a: V3, b: V3) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), d = vb.clone().sub(va)
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()))
    return this.add(mat, new THREE.CylinderGeometry(r, r, d.length(), 6), va.add(vb).multiplyScalar(0.5).toArray() as V3, [e.x, e.y, e.z])
  }
  /** Barrel vault running along z: outer skin plus an inner lining, open at both ends. */
  vault(mat: Mat, lining: Mat, w: number, h: number, d: number, x: number, z: number, wall = 0.6) {
    const s = new THREE.Shape()
    s.absellipse(0, 0, w / 2, h, 0, Math.PI, false)
    s.absellipse(0, 0, w / 2 - wall, h - wall, Math.PI, 0, true)
    this.add(mat, new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 40 }), [x, 0, z - d / 2])
    const i = new THREE.CylinderGeometry(1, 1, d - 0.2, 40, 1, true, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).rotateZ(0).scale(-(w / 2 - wall - 0.05), h - wall - 0.05, 1)
    i.computeVertexNormals()
    return this.add(lining, i, [x, 0, z])
  }
  /** Flat polygon wall with an outline given in x/y, `t` thick. */
  wall(mat: Mat, pts: [number, number][], t: number, x: number, z: number, ry = 0) {
    const s = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b)))
    return this.add(mat, new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 40 }), [x, 0, z], [0, ry, 0])
  }
}

let shared: Record<Mat, THREE.Material> | null = null
const useMaterials = () => {
  const t = useTextures(['concrete_wall_008_diff', 'concrete_wall_008_nor_gl', 'concrete_floor_worn_001_diff', 'concrete_floor_worn_001_nor_gl', 'corrugated_iron_02_diff', 'corrugated_iron_02_nor_gl', 'dirt_aerial_03_diff'])
  return (shared ??= (() => {
    const [cw, cwN, cf, cfN, ci, ciN, dirt] = t
    const std = (p: THREE.MeshStandardMaterialParameters, scale = 1, weather = true) => {
      const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, ...p })
      m.onBeforeCompile = (s) => {
        s.vertexShader = s.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vM; varying float vH;')
          .replace('#include <uv_vertex>', `#include <uv_vertex>\nvM = uv; vH = position.y;\n#ifdef USE_MAP\nvMapUv = uv / ${scale.toFixed(2)};\n#endif\n#ifdef USE_NORMALMAP\nvNormalMapUv = uv / ${scale.toFixed(2)};\n#endif`)
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying vec2 vM; varying float vH;\n${NOISE_GLSL}`)
          .replace('#include <map_fragment>', `#include <map_fragment>
            ${weather ? 'diffuseColor.rgb *= (0.72 + 0.5 * fbm2(vec2(vM.x * 0.9, vM.y * 0.12))) * mix(0.62, 1.0, smoothstep(-0.2, 2.6, vH));' : ''}`)
      }
      m.customProgramCacheKey = () => `kit${scale}${weather}`
      return m
    }
    const glass = new THREE.MeshStandardMaterial({ color: '#0c1116', metalness: 0.85, roughness: 0.1, envMapIntensity: 1.5, side: THREE.DoubleSide })
    glass.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vM;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvM = uv;')
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec2 vM;\n${NOISE_GLSL}`)
        .replace('#include <emissivemap_fragment>', `
          vec2 cell = vM / vec2(1.9, 3.4), id = floor(cell), f = fract(cell);
          float w = fwidth(cell.x) + 0.03;
          float pane = smoothstep(0.02, 0.02 + w, f.x) * smoothstep(0.02, 0.02 + w, 1.0 - f.x) * smoothstep(0.03, 0.06, f.y) * smoothstep(0.03, 0.06, 1.0 - f.y);
          float room = h21(floor(id / vec2(3.0, 1.0)) + 3.0);
          float lit = step(0.42, room) * (0.45 + 0.55 * h21(id + 9.0));
          float depth = 0.45 + 0.55 * smoothstep(0.15, 0.95, f.y) + 0.25 * vnoise(vM * 2.3);
          totalEmissiveRadiance += vec3(1.0, 0.56, 0.24) * lit * depth * pane * 0.6;
          diffuseColor.rgb = mix(vec3(0.03), diffuseColor.rgb, pane);
          metalnessFactor *= pane;`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>')
      // emissivemap runs after metalness is set, so darkened mullions stay matte
    }
    const lamp = (color: string, k: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide })
    const nv = new THREE.Vector2(0.8, 0.8)
    return {
      concrete: std({ map: cw, normalMap: cwN, normalScale: nv, roughness: 0.9, color: '#8f979e' }, 5),
      slab: std({ map: cf, normalMap: cfN, normalScale: nv, roughness: 0.82, color: '#d2cec8', polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -12 }, 6, false),
      metal: std({ map: ci, normalMap: ciN, roughness: 0.55, metalness: 0.45, color: '#a9adb0' }, 3.2),
      white: std({ color: '#c9c7c1', roughness: 0.55 }),
      steel: std({ color: '#5a5f64', roughness: 0.45, metalness: 0.75 }),
      dark: std({ color: '#1d2023', roughness: 0.7, metalness: 0.2 }),
      earth: std({ map: dirt, color: '#b89b7c', roughness: 1 }, 9),
      yellow: std({ color: '#b8862c', roughness: 0.6 }),
      solar: std({ color: '#0d1626', roughness: 0.16, metalness: 0.65 }, 1, false),
      glass,
      warm: lamp('#ffb063', 2.6),
      cool: lamp('#d6e6ff', 2.2),
      red: lamp('#ff2a18', 5),
    }
  })())
}

/** Never drawn; lets the loading step compile materials that only distant sites use. */
export const Swatches = () => {
  const mats = useMaterials()
  return <group visible={false}>{Object.entries(mats).map(([k, m]) => <mesh key={k} material={m}><boxGeometry /></mesh>)}</group>
}

export const Build = ({ kit }: { kit: (k: Kit) => void }) => {
  const mats = useMaterials()
  const merged = useMemo(() => {
    const k = new Kit()
    kit(k)
    return [...k.parts].map(([mat, list]) => {
      const g = mergeGeometries(list)
      list.forEach((x) => x.dispose())
      return [mat, g] as const
    })
  }, [kit])
  useEffect(() => () => merged.forEach(([, g]) => g.dispose()), [merged])
  return merged.map(([mat, g]) => {
    const flat = mat === 'slab', light = mat === 'warm' || mat === 'cool' || mat === 'red'
    return <mesh key={mat} geometry={g} material={mats[mat]} castShadow={!flat && !light} receiveShadow={!light} />
  })
}
