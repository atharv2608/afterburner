import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { clamp, damp, smooth } from '../sim/math.ts'
import { input, isManual, isMoving, sim } from '../sim/sim.ts'
import { useStore } from '../store.ts'
import { anchors, type PartGroup, stage } from './stage.ts'
import { canvasTexture, JET_URL, NOISE_GLSL, softTexture } from './assets.ts'

/** Hinge points in jet space (metres; nose toward -z, wheels at y = 0). */
const PIVOTS: Record<string, [number, number, number]> = {
  aileronL: [-5.392, 1.791, 3.394],
  aileronR: [5.391, 1.791, 3.396],
  doorAL: [-2.615, 1.881, 1.131],
  doorAR: [2.615, 1.881, 1.131],
  doorNL: [-0.298, 1.206, -5.455],
  doorNR: [0.3, 1.206, -5.455],
  flapL: [-3.345, 1.841, 3.394],
  flapR: [3.345, 1.841, 3.395],
  gearL: [-1.876, 1.923, 1.214],
  gearN: [0, 1.393, -5.269],
  gearR: [1.877, 1.923, 1.216],
  nozBL: [-0.697, 1.537, 5.034],
  nozBR: [0.696, 1.537, 5.034],
  nozTL: [-0.697, 2.103, 5.034],
  nozTR: [0.696, 2.103, 5.034],
  rudderL: [-2.388, 3.613, 4.438],
  rudderR: [2.387, 3.613, 4.439],
  stabL: [-3.268, 1.863, 6.425],
  stabR: [3.267, 1.863, 6.426],
  wheelL: [-1.688, 0.421, 1.199],
  wheelN: [0, 0.296, -4.931],
  wheelR: [1.688, 0.421, 1.2]

}
/** Which way each part comes off, in metres. The landing gear stays on the ground while the airframe rises. */
const RISE = 2.4
const OFF: Record<string, [PartGroup, number, number, number]> = {
  canopy: ['canopy', 0, 2.3, -0.5], hudglass: ['hud', 0, 1.3, -1.5],
  aileronL: ['controls', -1.7, 0, 1.5], aileronR: ['controls', 1.7, 0, 1.5], flapL: ['controls', -0.6, 0, 1.9], flapR: ['controls', 0.6, 0, 1.9],
  stabL: ['controls', -2.4, 0, 1.3], stabR: ['controls', 2.4, 0, 1.3],
  rudderL: ['tail', -0.9, 1.2, 1.3], rudderR: ['tail', 0.9, 1.2, 1.3],
  nozTL: ['engines', -0.45, 0.4, 2.7], nozTR: ['engines', 0.45, 0.4, 2.7], nozBL: ['engines', -0.45, -0.4, 2.7], nozBR: ['engines', 0.45, -0.4, 2.7],
  gearN: ['gear', 0, -RISE, 0], gearL: ['gear', 0, -RISE, 0], gearR: ['gear', 0, -RISE, 0],
  doorAL: ['gear', -0.5, -RISE / 2, 0], doorAR: ['gear', 0.5, -RISE / 2, 0], doorNL: ['gear', -0.4, -RISE / 2, 0], doorNR: ['gear', 0.4, -RISE / 2, 0],
}
/** The part a group's label points at. */
const LABEL: Record<PartGroup, string> = { body: 'body', canopy: 'canopy', hud: 'hudglass', controls: 'stabR', tail: 'rudderR', engines: 'nozTR', gear: 'gearN' }
const NOZZLES = [-0.697, 0.697]
const SPAN = 19.2 // metres covered by one livery texture

/** Panel lines, access hatches and tape seams, drawn once at high resolution and projected from above and the side. */
const livery = (side: boolean) =>
  canvasTexture(2048, 2048, (g) => {
    const S = 2048 / SPAN
    g.fillStyle = 'rgb(0,128,128)'
    g.fillRect(0, 0, 2048, 2048)
    let seed = side ? 7 : 3
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const X = (v: number) => (v + (side ? 10.8 : SPAN / 2)) * S
    const Y = (v: number) => (side ? 2048 - v * S : (v + 10.8) * S)
    const path = (pts: number[][], width: number, close = false, tone = 0) => {
      for (const m of side ? [1] : [1, -1]) {
        g.beginPath()
        pts.forEach(([a, b], i) => (i ? g.lineTo(X(a * m), Y(b)) : g.moveTo(X(a * m), Y(b))))
        if (close) g.closePath()
        if (tone) { g.fillStyle = `rgba(0,${128 + tone},${128 - tone},1)`; g.fill() }
        g.lineWidth = width * S
        g.strokeStyle = 'rgba(255,110,170,0.9)'
        g.stroke()
      }
    }
    const saw = (x0: number, z0: number, x1: number, z1: number, n: number, d: number) => {
      const pts = [[x0, z0]]
      const L = Math.hypot(x1 - x0, z1 - z0), nx = -(z1 - z0) / L, nz = (x1 - x0) / L
      for (let i = 1; i < n * 2; i++) { const t = i / (n * 2), o = i % 2 ? d : 0; pts.push([x0 + (x1 - x0) * t + nx * o, z0 + (z1 - z0) * t + nz * o]) }
      pts.push([x1, z1])
      return pts
    }
    // Subtle tone patches: radar-absorbent panels never match perfectly
    for (let i = 0; i < 90; i++) {
      const a = side ? rnd() * SPAN - 10.8 : rnd() * 7, b = side ? rnd() * 5 : rnd() * SPAN - 10.8
      const w = 0.4 + rnd() * 1.6, h = 0.3 + rnd() * 0.9, t = Math.round((rnd() - 0.5) * 34)
      path([[a, b], [a + w, b + (side ? 0 : w * 0.9)], [a + w, b + h + (side ? 0 : w * 0.9)], [a, b + h]], 0.004, true, t || 1)
    }
    if (!side) {
      const L = 0.009
      // Nose, forebody and spine frames
      for (const z of [-9.2, -8.5, -4.6, -3.7, -2.6, -1.4, -0.2, 1.1, 2.3, 3.4, 4.4]) path(saw(0, z, 2.0, z + 0.25, 4, 0.05), L)
      path([[0, -10.6], [0.05, -4.9]], L * 0.7)
      path([[0.62, -8.2], [0.7, -5], [0.95, -3], [1.02, 1.8], [1.2, 5]], L)
      path([[1.55, -3.6], [1.6, 0], [1.75, 3.4]], L)
      // Wing: spars parallel to the leading edge, ribs parallel to the trailing edge
      for (const o of [0.55, 1.25, 2.1, 3.0]) path([[1.9, -2.6 + o + 0.4], [6.9, 2.0 + o * 0.62]], L)
      for (const x of [2.7, 3.5, 4.3, 5.1, 5.9]) path([[x, -2.2 + (x - 1.9) * 0.92 + 0.4], [x + 0.12, 3.35]], L * 0.85)
      path(saw(2.05, 3.3, 6.2, 3.3, 7, 0.1), L)
      // Weapons bay and gear door outlines read on the underside; hatches read on top
      path(saw(0.06, -3.3, 0.06, 1.2, 6, 0.09), L)
      path(saw(1.02, -3.3, 1.02, 1.2, 6, -0.09), L)
      for (const [x, z, w, h] of [[0.32, -4.2, 0.4, 0.5], [0.3, -1.9, 0.5, 0.7], [0.35, 0.4, 0.45, 0.6], [1.25, 0.6, 0.4, 0.55], [2.4, 1.2, 0.5, 0.35], [3.9, 2.4, 0.45, 0.3], [1.3, 3.6, 0.45, 0.6], [2.6, 5.4, 0.9, 0.7], [3.4, 6.2, 0.7, 0.5]]) {
        path([[x, z], [x + w / 2, z - 0.09], [x + w, z], [x + w, z + h], [x + w / 2, z + h + 0.09], [x, z + h]], L, true, Math.round((rnd() - 0.5) * 40) || 6)
      }
    } else {
      const L = 0.008
      for (const z of [-9.2, -8.4, -4.8, -3.9, -2.9, -1.7, -0.4, 0.9, 2.2, 3.5, 4.6]) path(saw(z, 1.0, z + 0.25, 3.2, 4, 0.04), L)
      path([[-10.4, 2.05], [-5, 2.12], [-3.2, 2.2], [5, 2.1]], L)
      path([[-8.2, 2.52], [-4.9, 2.62]], L)
      for (const [a, b, w, h] of [[-9.0, 1.7, 0.5, 0.25], [-7.9, 1.75, 0.65, 0.35], [-6.4, 1.6, 0.55, 0.4], [-4.4, 1.7, 0.5, 0.35], [-2.3, 1.3, 0.6, 0.4], [0.3, 1.3, 0.6, 0.35]]) path([[a, b], [a + w, b], [a + w + 0.06, b + h], [a + 0.06, b + h]], L, true, Math.round((rnd() - 0.5) * 40) || 6)
      // Tail ribs and spars
      for (const o of [0, 0.7, 1.4]) path([[3.4 + o, 2.2], [4.75 + o * 0.75, 4.9]], L)
      for (const y of [2.8, 3.5, 4.2]) path([[2.6 + y * 0.35, y], [6.6, y + 0.1]], L * 0.8)
    }
    // Fasteners along seams
    g.fillStyle = 'rgba(150,120,150,0.5)'
    for (let i = 0; i < 5200; i++) g.fillRect(((rnd() * 97) | 0) * 21.1 + (i % 2) * 1.5, rnd() * 2048, 1.4, 1.4)
  }, false)

const useJet = () => {
  const { nodes } = useGLTF(JET_URL, false, true)
  return useMemo(() => {
    const scene = Object.values(nodes)[0]
    let root: THREE.Object3D = scene
    while (root.parent) root = root.parent
    root.updateMatrixWorld(true)

    const top = { value: livery(false) }, sideMap = { value: livery(true) }
    const heat = { value: 0 }
    const skin = (map: THREE.Texture | null, burnt: boolean) => {
      const m = new THREE.MeshStandardMaterial({ map, metalness: burnt ? 0.85 : 0.42, roughness: burnt ? 0.42 : 0.5, side: THREE.DoubleSide, envMapIntensity: 1.7 })
      if (map) map.anisotropy = 12
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, { uTop: top, uSide: sideMap, uHeat: heat })
        s.vertexShader = s.vertexShader
          .replace('#include <common>', '#include <common>\nattribute vec3 jpos; varying vec3 vJ; varying vec3 vJN;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvJ = jpos; vJN = normal;')
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', `#include <common>
            varying vec3 vJ; varying vec3 vJN; uniform sampler2D uTop, uSide; uniform float uHeat; vec3 gPanel;
            ${NOISE_GLSL}`)
          .replace('#include <map_fragment>', `#include <map_fragment>
            vec3 tp = texture2D(uTop, vec2(vJ.x / ${SPAN} + 0.5, 1.0 - (vJ.z + 10.8) / ${SPAN})).rgb;
            vec3 sp = texture2D(uSide, vec2((vJ.z + 10.8) / ${SPAN}, vJ.y / ${SPAN})).rgb;
            gPanel = mix(sp, tp, smoothstep(0.45, 0.7, abs(normalize(vJN).y)));
            float lum = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15));
            float grime = fbm2(vec2(vJ.x * 2.2 + vJ.y * 1.7, vJ.z * 0.55));
            float fineG = vnoise(vJ.xz * 14.0 + vJ.y * 9.0);
            vec3 coat = ${burnt ? 'vec3(0.20, 0.185, 0.175)' : 'mix(vec3(0.105, 0.115, 0.13), vec3(0.30, 0.315, 0.335), smoothstep(0.12, 0.75, lum))'};
            coat *= 0.86 + 0.28 * grime + (gPanel.g - 0.5) * 0.75 + (fineG - 0.5) * 0.05;
            coat *= 1.0 - 0.5 * gPanel.r;
            // Soot around the exhausts, scuffs on the wing roots
            coat *= 1.0 - 0.45 * smoothstep(3.6, 6.4, vJ.z) * (1.0 - smoothstep(1.0, 2.0, abs(vJ.x))) * (0.5 + grime * 0.6);
            diffuseColor.rgb = coat;`)
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (gPanel.b - 0.5) * 0.7 + (vnoise(vJ.xz * 1.3) - 0.5) * 0.22 + gPanel.r * 0.2, 0.2, 1.0);')
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            ${burnt ? 'totalEmissiveRadiance += vec3(1.0, 0.22, 0.04) * uHeat * smoothstep(6.4, 5.0, vJ.z) * 1.6;' : ''}`)
      }
      return m
    }
    const rubber = new THREE.MeshStandardMaterial({ color: '#17171a', roughness: 0.86 })
    const plain = new THREE.MeshStandardMaterial({ vertexColors: true, color: '#8d9096', roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide })
    const glass = new THREE.MeshPhysicalMaterial({ color: '#5a3f16', metalness: 0.55, roughness: 0.05, transparent: true, opacity: 0.6, envMapIntensity: 2.1, clearcoat: 1, clearcoatRoughness: 0.03, side: THREE.DoubleSide, depthWrite: false })
    const hud = new THREE.MeshStandardMaterial({ color: '#1c3a22', emissive: '#4dff7c', emissiveIntensity: 0, transparent: true, opacity: 0.35, roughness: 0.1, side: THREE.DoubleSide, depthWrite: false })
    const cache = new Map<string, THREE.Material>()

    const parts: Record<string, THREE.Group> = {}
    root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      const names: string[] = []
      for (let q: THREE.Object3D | null = mesh; q; q = q.parent) names.push(q.name.replace(/_\d+$/, ''))
      const name = names.find((n) => n in PIVOTS) ?? names.find((n) => n === 'canopy' || n === 'hudglass') ?? 'body'
      // Undo compression transforms, then re-seat every part on its real hinge.
      const src = mesh.geometry
      const geo = new THREE.BufferGeometry()
      for (const [key, attr] of Object.entries(src.attributes)) {
        const size = attr.itemSize, out = new Float32Array(attr.count * size)
        for (let i = 0; i < attr.count; i++) for (let k = 0; k < size; k++) out[i * size + k] = attr.getComponent(i, k)
        geo.setAttribute(key, new THREE.BufferAttribute(out, size))
      }
      geo.setIndex(src.index)
      geo.applyMatrix4(mesh.matrixWorld)
      geo.setAttribute('jpos', geo.attributes.position.clone())
      const pivot = PIVOTS[name] ?? [0, 0, 0]
      geo.translate(-pivot[0], -pivot[1], -pivot[2])

      const srcMat = mesh.material as THREE.MeshStandardMaterial
      const burnt = name.startsWith('noz') || /Turbina|Nozzle/.test(srcMat.name)
      const key = `${srcMat.uuid}${burnt}`
      const mat =
        name === 'canopy' ? glass : name === 'hudglass' ? hud : srcMat.name === 'rubber' ? rubber
        : srcMat.map || burnt ? (cache.get(key) ?? cache.set(key, skin(srcMat.map, burnt)).get(key)!)
        : plain
      const m = new THREE.Mesh(geo, mat)
      m.castShadow = name !== 'canopy' && name !== 'hudglass'
      m.receiveShadow = m.castShadow
      if (name === 'canopy') m.renderOrder = 5
      const g = (parts[name] ??= new THREE.Group())
      g.position.set(...pivot)
      g.add(m)
    })
    for (const [group, name] of Object.entries(LABEL)) anchors[group as PartGroup] = parts[name].children[0]
    return { parts, heat, hud, plain }
  }, [nodes])
}

const plumeMaterial = (core: boolean) =>
  new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uPower: { value: 0 } },
    vertexShader: /* glsl */ `
      varying float vT; varying vec3 vN; varying vec3 vV; uniform float uPower; uniform float uTime;
      void main() {
        vT = position.z;
        float swell = ${core ? '0.62 * (1.0 - vT * 0.75)' : '(1.0 + 0.35 * sin(min(vT * 5.0, 3.14)) - vT * 0.62)'};
        vec3 p = vec3(position.x * 0.44 * swell, position.y * mix(0.24, 0.40, min(vT * 3.0, 1.0)) * swell, vT);
        p.xy *= 1.0 + 0.05 * sin(vT * 30.0 - uTime * 60.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * vec3(position.xy, 0.25)); vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vT; varying vec3 vN; varying vec3 vV; uniform float uPower; uniform float uTime;
      ${NOISE_GLSL}
      void main() {
        float t = clamp(vT, 0.0, 1.0); // interpolation can overshoot 1, and pow() of a negative is NaN
        float facing = pow(abs(dot(normalize(vN), normalize(vV))), ${core ? '1.4' : '2.2'});
        float n = vnoise(vec2(t * 9.0 - uTime * 26.0, vN.x * 2.0));
        ${core
          ? `float d = pow(0.5 + 0.5 * cos(t * 34.0), 3.0);
             vec3 c = mix(vec3(1.0, 0.62, 0.34), vec3(0.62, 0.66, 1.0), smoothstep(0.0, 0.6, t)) * (0.75 + 2.6 * d * (1.0 - t));
             float a = facing * pow(1.0 - t, 1.5) * (0.85 + 0.3 * n);`
          : `vec3 c = mix(vec3(1.0, 0.46, 0.16), vec3(0.42, 0.24, 0.62), smoothstep(0.05, 0.75, t));
             float a = facing * pow(1.0 - t, 2.0) * (0.45 + 0.35 * n);`}
        gl_FragColor = vec4(c * a * uPower * ${core ? '3.0' : '1.5'}, 1.0);
      }`,
  })

const glowSprite = (color: string) => new THREE.SpriteMaterial({ map: softTexture(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })

export const Jet = () => {
  const { parts, heat, hud } = useJet()
  const root = useRef<THREE.Group>(null!)
  const chassis = useRef<THREE.Group>(null!)
  const contact = useRef<THREE.Mesh>(null!)
  const cockpit = useRef<THREE.PointLight>(null!)
  const fire = useRef<THREE.PointLight>(null!)
  const cockpitView = useStore((s) => s.cockpit)

  const fx = useMemo(() => {
    const cone = new THREE.CylinderGeometry(1, 1, 1, 28, 24, true).rotateX(Math.PI / 2).translate(0, 0, 0.5)
    const plumes = NOZZLES.flatMap((x) => [false, true].map((core) => {
      const m = new THREE.Mesh(cone, plumeMaterial(core))
      m.position.set(x, 1.82, 6.0)
      m.renderOrder = 6
      m.frustumCulled = false
      return m
    }))
    const throats = NOZZLES.map((x) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.5), new THREE.MeshBasicMaterial({ color: '#000', side: THREE.DoubleSide }))
      m.position.set(x, 1.82, 4.95)
      return m
    })
    const lamp = (color: string, pos: [number, number, number], size: number) => {
      const s = new THREE.Sprite(glowSprite(color))
      s.position.set(...pos)
      s.scale.setScalar(size)
      s.renderOrder = 7
      return s
    }
    return {
      plumes, throats,
      nav: [lamp('#ff2a1a', [-6.93, 1.76, 2.3], 0.6), lamp('#2bff6a', [6.93, 1.76, 2.3], 0.6)],
      strobe: [lamp('#ffffff', [-2.95, 4.7, 5.0], 1), lamp('#ffffff', [2.95, 4.7, 5.0], 1)],
      taxi: lamp('#ffe9c4', [0, 1.02, -5.15], 1.5),
      blaze: lamp('#ff9a55', [0, 1.82, 6.5], 4),
    }
  }, [])

  const shadowMat = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -90,
    uniforms: { uA: { value: 1 } },
    vertexShader: 'varying vec2 v; void main(){ v = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    // Ambient occlusion baked as an analytic silhouette: fuselage, wings, tail and three tyres
    fragmentShader: /* glsl */ `
      varying vec2 v; uniform float uA;
      float blob(vec2 p, vec2 r) { return exp(-dot(p / r, p / r)); }
      void main() {
        vec2 p = vec2(abs(v.x), v.y);
        float body = blob(p - vec2(0.0, -1.2), vec2(1.5, 6.6));
        float wing = blob(p - vec2(2.6, 1.6), vec2(2.8, 2.2)) * 0.75;
        float tail = blob(p - vec2(2.4, 6.0), vec2(1.7, 1.6)) * 0.55;
        float tyre = blob(p - vec2(1.69, 1.2), vec2(0.30, 0.55)) + blob(p - vec2(0.0, -4.93), vec2(0.24, 0.42));
        float a = 1.0 - (1.0 - 0.62 * body) * (1.0 - 0.6 * wing) * (1.0 - 0.6 * tail) * (1.0 - 0.85 * min(tyre, 1.0));
        gl_FragColor = vec4(0.012, 0.012, 0.02, a * uA);
      }`,
  }), [])

  const surf = useRef({ pitch: 0, roll: 0, vec: 0 }).current
  const apart = useRef({ ...stage.apart }).current

  useFrame((_, dt) => {
    const s = sim, t = s.time
    const r = root.current
    const shake = (0.0011 * smooth(0.05, 0.5, s.spool) + 0.0016 * s.burner) * (s.grounded ? 1 : 0.45) + (s.grounded ? Math.min(s.speed, 90) * 0.000022 : 0)
    r.position.set(s.x, s.y, s.z)
    r.scale.setScalar(s.phase === 'CRASHED' ? 0.0001 : 1) // hiding it would also remove its lights and recompile every shader
    r.rotation.set(s.pitch, -s.hdg, -s.bank, 'YXZ')

    // Exhibits pull the parked jet apart; it is always whole again before it moves
    for (const k of Object.keys(apart) as PartGroup[]) apart[k] = damp(apart[k], s.phase === 'DESTINATION_CONTENT' ? stage.apart[k] : 0, 3.2, dt)
    for (const [name, [group, x, y, z]] of Object.entries(OFF)) {
      const a = apart[group], p = PIVOTS[name] ?? [0, 0, 0]
      parts[name].position.set(p[0] + x * a, p[1] + y * a, p[2] + z * a)
    }
    const rise = RISE * apart.gear

    // Weight transfer: the nose dips under brakes and squats back under power
    const dive = s.grounded ? clamp(s.accel * 0.0006, -0.012, 0.012) - (s.phase === 'ENGINE_RUNNING' ? 0.007 * smooth(0, 1, s.t) : 0) : 0
    chassis.current.position.y = rise - s.squat + Math.sin(t * 91) * shake + Math.sin(t * 57) * shake * 0.6
    chassis.current.rotation.set(dive + Math.sin(t * 73) * shake * 0.12, 0, Math.sin(t * 67) * shake * 0.2)

    // Gear retraction: main legs fold inboard, nose leg folds forward, doors follow
    const g = smooth(0.12, 1, s.gear), up = 1 - g, door = smooth(0, 0.35, s.gear)
    parts.gearN.rotation.x = up * 1.65
    parts.gearL.rotation.z = up * 1.5
    parts.gearR.rotation.z = -up * 1.5
    for (const [w, leg] of [['wheelN', 'gearN'], ['wheelL', 'gearL'], ['wheelR', 'gearR']] as const) {
      const p = PIVOTS[w], h = PIVOTS[leg], o = parts[w]
      o.position.set(p[0] - h[0], p[1] - h[1], p[2] - h[2]).applyEuler(parts[leg].rotation).add(parts[leg].position)
      o.rotation.copy(parts[leg].rotation)
      o.children.forEach((c) => (c.rotation.x = -s.wheelSpin))
      o.visible = parts[leg].visible = s.gear > 0.1
      o.position.y += rise + (s.grounded ? s.squat : 0)
    }
    parts.doorAL.rotation.z = (1 - door) * 1.45
    parts.doorAR.rotation.z = -(1 - door) * 1.45
    parts.doorNL.rotation.z = (1 - door) * 1.35
    parts.doorNR.rotation.z = -(1 - door) * 1.35

    // Control surfaces answer whatever is really steering: the visitor's stick or the autopilot
    const manual = isManual(s.phase)
    surf.pitch = damp(surf.pitch, clamp((manual ? input.pitch * 0.7 : 0) + s.pitchRate * 1.4, -1, 1), 9, dt)
    surf.roll = damp(surf.roll, clamp((manual ? input.roll * 0.5 : 0) + s.bankRate * 0.8, -1, 1), 9, dt)
    const flaps = s.grounded || s.gear > 0.5 ? smooth(0.5, 1, s.gear) * 0.24 : 0
    parts.stabL.rotation.x = surf.pitch * 0.3 + surf.roll * 0.16
    parts.stabR.rotation.x = surf.pitch * 0.3 - surf.roll * 0.16
    parts.aileronL.rotation.x = -surf.roll * 0.4
    parts.aileronR.rotation.x = surf.roll * 0.4
    const brake = s.grounded && s.speed > 6 ? s.brake : 0
    parts.flapL.rotation.x = flaps - surf.roll * 0.2 + brake * 0.18
    parts.flapR.rotation.x = flaps + surf.roll * 0.2 + brake * 0.18
    parts.rudderL.rotation.y = -s.hdgRate * 0.3 + brake * 0.2
    parts.rudderR.rotation.y = -s.hdgRate * 0.3 - brake * 0.2
    surf.vec = damp(surf.vec, surf.pitch * 0.32, 7, dt)
    const open = 0.05 + s.burner * 0.13 - s.spool * 0.05
    for (const k of ['L', 'R']) {
      parts[`nozT${k}`].rotation.x = surf.vec + open
      parts[`nozB${k}`].rotation.x = surf.vec - open
    }

    // Heat and light
    const flick = 0.92 + 0.08 * Math.sin(t * 47) * Math.sin(t * 31)
    const hot = smooth(0.1, 1, s.spool)
    heat.value = damp(heat.value, hot * 0.5 + s.burner * 1.4, 2, dt)
    fx.throats.forEach((m) => (m.material as THREE.MeshBasicMaterial).color.setRGB(1, 0.36, 0.1).multiplyScalar((0.05 + hot * 2.2 + s.burner * 7) * flick))
    fx.plumes.forEach((m, i) => {
      const u = (m.material as THREE.ShaderMaterial).uniforms
      const power = s.burner * flick + hot * 0.05
      u.uTime.value = t
      u.uPower.value = power
      m.scale.z = (i % 2 ? 4.6 : 6.6) * (0.25 + 0.75 * s.burner) * (0.97 + 0.03 * Math.sin(t * 80 + i))
      m.rotation.x = surf.vec * 0.7
      m.visible = power > 0.015
    })
    fire.current.intensity = s.phase === 'CRASHED' ? (500 + 5000 * Math.exp(-s.t * 2.5)) * flick : (s.burner * 260 + hot * 14) * flick
    fx.blaze.material.opacity = s.burner * 0.42 * flick
    const lit = smooth(0.1, 0.5, s.phase === 'ENGINE_STARTING' ? s.hold + 0.1 : s.spool > 0.15 ? 1 : 0)
    const blink = t % 1.3 < 0.09 || (t % 1.3 > 0.2 && t % 1.3 < 0.27) ? 1 : 0
    fx.nav.forEach((n) => (n.material.opacity = 0.45 + 0.55 * lit))
    fx.strobe.forEach((n) => (n.material.opacity = blink * (0.35 + 0.65 * lit)))
    fx.taxi.material.opacity = lit * smooth(0.5, 1, s.gear) * 0.9
    // Seen from inside, the same lamp and glass would swamp the view
    const inside = cockpitView && isMoving(s.phase)
    cockpit.current.intensity = inside ? 0.3 : 0.35 + lit * 2.6
    hud.emissiveIntensity = inside ? 0.12 : 0.1 + lit * 0.9
    hud.opacity = inside ? 0.12 : 0.35

    // Contact shadow stays on the ground and fades as the jet climbs away
    const lift = s.grounded ? 0 : s.y - s.site.elev
    contact.current.visible = lift < 9 && s.phase !== 'CRASHED'
    contact.current.position.set(s.x, s.site.elev + 0.02, s.z)
    contact.current.rotation.y = -s.hdg
    shadowMat.uniforms.uA.value = 1 - smooth(0, 9, lift)
  })

  return (
    <>
      <mesh ref={contact} material={shadowMat} renderOrder={3}>
        <primitive object={useMemo(() => new THREE.PlaneGeometry(20, 26).rotateX(-Math.PI / 2), [])} attach="geometry" />
      </mesh>
      <group ref={root}>
        {['wheelN', 'wheelL', 'wheelR'].map((k) => <primitive key={k} object={parts[k]} />)}
        <group ref={chassis}>
          {Object.entries(parts).filter(([k]) => !k.startsWith('wheel')).map(([k, o]) => <primitive key={k} object={o} visible={!(cockpitView && k === 'canopy')} />)}
          {[...fx.plumes, ...fx.throats, ...fx.nav, ...fx.strobe, fx.taxi, fx.blaze].map((o) => <primitive key={o.uuid} object={o} />)}
          <pointLight ref={cockpit} position={[0, 2.95, -6.9]} color="#7dffa8" distance={3} decay={2} />
          <pointLight ref={fire} position={[0, 1.9, 8.2]} color="#ff8a40" distance={60} decay={1.8} />
        </group>
      </group>
    </>
  )
}
