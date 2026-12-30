import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { SITES } from '../data/destinations.ts'
import { forward, noise, terrainHeight } from '../sim/world.ts'
import { NOISE_GLSL, useTextures } from './assets.ts'

const HALF = 9200
/** Grid lines are packed toward the centre, where the visitor actually is. */
const warp = (u: number) => Math.sign(u) * Math.abs(u) ** 1.45 * HALF

const buildTerrain = (n: number) => {
  const pos = new Float32Array((n + 1) ** 2 * 3)
  const index = new Uint32Array(n * n * 6)
  for (let j = 0, p = 0; j <= n; j++)
    for (let i = 0; i <= n; i++, p += 3) {
      const x = warp((i / n) * 2 - 1), z = warp((j / n) * 2 - 1)
      pos[p] = x
      pos[p + 1] = terrainHeight(x, z) - 0.3
      pos[p + 2] = z
    }
  for (let j = 0, k = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1
      index.set((i + j) % 2 ? [a, c, b, b, c, d] : [a, c, d, a, d, b], k)
      k += 6
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setIndex(new THREE.BufferAttribute(index, 1))
  g.computeVertexNormals()
  return g
}

export const Terrain = ({ low }: { low: boolean }) => {
  const [dirt, dirtN, grass, rock, rockN] = useTextures(['dirt_aerial_03_diff', 'dirt_aerial_03_nor_gl', 'aerial_grass_rock_diff', 'aerial_rocks_02_diff', 'aerial_rocks_02_nor_gl'])
  const geometry = useMemo(() => buildTerrain(low ? 240 : 420), [low])
  const material = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.96, envMapIntensity: 0.75 })
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { tDirt: { value: dirt }, tDirtN: { value: dirtN }, tGrass: { value: grass }, tRock: { value: rock }, tRockN: { value: rockN } })
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position; vWN = normal;')
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vW; varying vec3 vWN;
          uniform sampler2D tDirt, tDirtN, tGrass, tRock, tRockN;
          ${NOISE_GLSL}
          // Blend two rotated samples by noise so no tile ever repeats visibly, then add a large-scale variation.
          vec3 detiled(sampler2D t, vec2 p, float s, float k) {
            vec3 a = texture2D(t, p / s).rgb;
            vec3 b = texture2D(t, mat2(0.6, -0.8, 0.8, 0.6) * p / (s * 1.37) + 0.37).rgb;
            vec3 c = texture2D(t, mat2(0.8, 0.6, -0.6, 0.8) * p / (s * 11.0)).rgb;
            vec3 near = mix(a, b, smoothstep(0.38, 0.62, k)) * (0.55 + 0.55 * c.g / 0.35);
            // From the air the fine tiles would read as a grid, so hand over to their average (level 10 of 1024 px) plus noise
            vec3 flatC = textureLod(t, p / s, 10.0).rgb * (0.55 + 0.5 * c.g / 0.35) * (0.8 + 0.45 * vnoise(p / 31.0) * vnoise(p / 83.0 + 3.0) * 1.6);
            return mix(near, flatC, smoothstep(70.0, 420.0, length(vViewPosition)) * 0.92);
          }
          vec4 gW;`)
        .replace('#include <map_fragment>', `
          vec2 p = vW.xz;
          float macro = fbm2(p / 420.0), mid = fbm2(p / 46.0 + 9.0);
          float pick = vnoise(p / 7.0) * 0.6 + vnoise(p / 19.0) * 0.4;
          float slope = 1.0 - normalize(vWN).y;
          float rocky = smoothstep(0.10, 0.30, slope + (mid - 0.5) * 0.16);
          float green = smoothstep(0.42, 0.68, macro * 0.6 + mid * 0.45) * (1.0 - smoothstep(170.0, 420.0, vW.y));
          vec3 cd = detiled(tDirt, p, 11.0, pick) * vec3(0.98, 0.93, 0.84);
          vec3 cg = detiled(tGrass, p, 15.0, pick) * vec3(1.0, 1.0, 0.72);
          vec3 cr = detiled(tRock, vec2(p.x + p.y * 0.4, vW.y * 1.4 + p.y * 0.5), 34.0, pick) * vec3(0.95, 0.80, 0.70);
          vec3 col = mix(mix(cd, cg, green), cr, rocky);
          col *= 0.72 + 0.62 * macro;
          col = mix(col, vec3(0.62, 0.60, 0.62), smoothstep(620.0, 900.0, vW.y + mid * 260.0) * (1.0 - smoothstep(0.25, 0.5, slope)) * 0.75);
          diffuseColor.rgb = mix(vec3(dot(col, vec3(0.33))), col, 0.62) * vec3(1.04, 1.0, 0.94);
          gW = vec4(rocky, green, mid, macro);`)
        .replace('#include <normal_fragment_maps>', `
          {
            float near = 1.0 - smoothstep(50.0, 320.0, length(vViewPosition)); // this map repeats, so it must be gone before the repeat shows
            vec3 nd = texture2D(tDirtN, vW.xz / 9.0).xyz * 2.0 - 1.0;
            vec3 nr = texture2D(tRockN, vec2(vW.x + vW.z * 0.4, vW.y * 1.4 + vW.z * 0.5) / 34.0).xyz * 2.0 - 1.0;
            vec2 b = mix(nd.xy * near, nr.xy * 1.6, gW.x);
            normal = normalize(normal + (viewMatrix * vec4(b.x, 0.0, -b.y, 0.0)).xyz * 0.8);
          }`)
    }
    return m
  }, [dirt, dirtN, grass, rock, rockN])
  return <mesh geometry={geometry} material={material} receiveShadow frustumCulled={false} />
}

const onPavement = (x: number, z: number) =>
  SITES.some((s) => {
    const [fx, fz] = forward(s.hdg), dx = x - s.x, dz = z - s.z
    const along = dx * fx + dz * fz, right = -dx * fz + dz * fx
    return along > -s.back - 20 && along < s.ahead + 20 && right > -30 && right < 190
  })

/** Boulders and dry scrub: cheap instances that give the ground a sense of scale and speed. */
export const Scatter = ({ low }: { low: boolean }) => {
  const { rocks, bushes } = useMemo(() => {
    const ico = new THREE.IcosahedronGeometry(1, 2)
    ico.deleteAttribute('normal')
    ico.deleteAttribute('uv')
    const rock = mergeVertices(ico)
    const p = rock.attributes.position as THREE.BufferAttribute
    const v = new THREE.Vector3()
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize()
      const d = 0.55 + 0.75 * noise(v.x * 2.1 + 5, v.y * 2.1 + v.z * 1.7 + 5) + 0.18 * noise(v.x * 7 + 3, v.z * 7 + v.y * 5)
      p.setXYZ(i, v.x * d, v.y * d * 0.72, v.z * d)
    }
    rock.computeVertexNormals()
    const place = (count: number, seed: number, clear: number, geo: THREE.BufferGeometry, mat: THREE.Material, size: (r: number) => number) => {
      const mesh = new THREE.InstancedMesh(geo, mat, count)
      const o = new THREE.Object3D(), c = new THREE.Color()
      const rnd = (k: number) => { const s = Math.sin(k * 127.1 + seed * 311.7) * 43758.5453; return s - Math.floor(s) }
      for (let i = 0, k = 0; i < count; k += 5) {
        const a = rnd(k) * Math.PI * 2, r = 34 + rnd(k + 1) ** 1.7 * 3600
        const x = Math.cos(a) * r, z = Math.sin(a) * r
        if (Math.abs(x) < clear || onPavement(x, z)) continue
        const s = size(rnd(k + 2))
        o.position.set(x, terrainHeight(x, z) - 0.32, z)
        o.rotation.set((rnd(k + 3) - 0.5) * 0.4, rnd(k + 4) * 6.28, 0)
        o.scale.set(s, s * (0.7 + 0.5 * rnd(k + 3)), s)
        o.updateMatrix()
        mesh.setMatrixAt(i, o.matrix)
        mesh.setColorAt(i, c.setScalar(0.7 + 0.5 * rnd(k + 4)))
        i++
      }
      mesh.frustumCulled = false
      return mesh
    }
    // Scrub is a clump of thin upward blades rather than flat cards, so it holds up at runway level.
    const blades: number[] = []
    for (let i = 0; i < 26; i++) {
      const a = i * 2.4, r = 0.32 * Math.sqrt(i / 26), lean = 0.35 + r * 1.5, h = 0.55 + ((i * 7) % 5) * 0.09
      const bx = Math.cos(a) * r, bz = Math.sin(a) * r, wx = -Math.sin(a) * 0.022, wz = Math.cos(a) * 0.022
      blades.push(bx - wx, 0, bz - wz, bx + wx, 0, bz + wz, bx + Math.cos(a) * lean * h, h, bz + Math.sin(a) * lean * h)
    }
    const bush = new THREE.BufferGeometry()
    bush.setAttribute('position', new THREE.Float32BufferAttribute(blades, 3))
    bush.setAttribute('normal', new THREE.Float32BufferAttribute(blades.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
    return {
      rocks: place(low ? 350 : 800, 1, 90, rock, new THREE.MeshStandardMaterial({ color: '#6f5d4e', roughness: 0.95 }), (r) => 0.2 + r ** 6 * 2.4),
      bushes: place(low ? 1500 : 6500, 2, 35, bush, new THREE.MeshStandardMaterial({ color: '#8d7a4c', roughness: 1, side: THREE.DoubleSide }), (r) => 0.45 + r * 0.9),
    }
  }, [low])
  return (
    <>
      <primitive object={rocks} />
      <primitive object={bushes} />
    </>
  )
}
