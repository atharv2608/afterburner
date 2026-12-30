import { useMemo } from 'react'
import * as THREE from 'three'
import type { Site } from '../data/destinations.ts'
import { RAD } from '../sim/math.ts'
import { canvasTexture, NOISE_GLSL, softTexture, useTextures } from './assets.ts'

const SHOULDER = 9

/** One quad per runway. Markings, joints, tyre marks and wear are all computed in metres in the shader. */
export const Runway = ({ site }: { site: Site }) => {
  const [diff, nor, rough] = useTextures(['asphalt_02_diff', 'asphalt_02_nor_gl', 'asphalt_02_rough'])
  const len = site.back + site.ahead
  const { geometry, material, numbers, lights, fixtures } = useMemo(() => {
    const W = site.width + SHOULDER * 2
    const geometry = new THREE.PlaneGeometry(W, len, 1, 1).rotateX(-Math.PI / 2).translate(0, 0, (site.back - site.ahead) / 2)
    const uv = geometry.attributes.uv as THREE.BufferAttribute
    for (let i = 0; i < 4; i++) uv.setXY(i, (uv.getX(i) - 0.5) * W, uv.getY(i) * len)

    const material = new THREE.MeshStandardMaterial({ map: diff, normalMap: nor, roughnessMap: rough, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -30 })
    material.normalScale.set(0.7, 0.7)
    material.onBeforeCompile = (s) => {
      s.uniforms.uSize = { value: new THREE.Vector2(len, site.width / 2) }
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vM;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          vM = uv; vMapUv = uv / 4.5; vNormalMapUv = uv / 4.5; vRoughnessMapUv = uv / 4.5;`)
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec2 vM; uniform vec2 uSize; float gRough;
          ${NOISE_GLSL}
          float band(float v, float a, float b, float w) { return smoothstep(a - w, a + w, v) * (1.0 - smoothstep(b - w, b + w, v)); }`)
        .replace('#include <map_fragment>', `
          float c = vM.x, ac = abs(c), a = vM.y, H = uSize.y;
          float e = min(a, uSize.x - a);
          float wa = fwidth(a) * 0.7 + 0.015, wc = fwidth(c) * 0.7 + 0.015;
          vec3 near = texture2D(map, vMapUv).rgb, far = texture2D(map, vMapUv * 0.137 + 0.3, 5.0).rgb;
          float macro = fbm2(vM * vec2(0.09, 0.018)), fine = fbm2(vM * 1.9);
          vec3 col = near * (0.55 + 0.9 * far.r / 0.35 * 0.5) * mix(0.62, 1.05, macro);
          // Paving lanes and expansion joints
          float jl = abs(fract(c / 7.5 + 0.5) - 0.5) * 7.5, ja = abs(fract(a / 7.5 + 0.5) - 0.5) * 7.5;
          float lane = h21(vec2(floor(c / 7.5 + 0.5), floor(a / 60.0)));
          col *= 0.9 + 0.2 * lane;
          float joint = max(1.0 - smoothstep(0.02, 0.05 + wc, jl), (1.0 - smoothstep(0.015, 0.04 + wa, ja)) * 0.7);
          col *= 1.0 - 0.45 * joint;
          // Rubber laid down in the touchdown zones and along the wheel tracks
          float zone = exp(-pow((e - 330.0) / 190.0, 2.0));
          float streak = fbm2(vec2(c * 3.1, a * 0.012)) * (0.55 + 0.45 * vnoise(vec2(c * 11.0, a * 0.05)));
          float tracks = exp(-pow((ac - 2.4) / 2.3, 2.0));
          float skid = smoothstep(0.30, 0.62, streak * (0.55 + zone)) * tracks * (0.25 + zone * 0.75);
          col *= 1.0 - 0.68 * skid;
          // Paint
          float paint = 0.0;
          float inEdge = 1.0 - smoothstep(H - 0.2, H, ac);
          paint = max(paint, band(ac, H - 2.0, H - 1.1, wc));
          paint = max(paint, (1.0 - smoothstep(0.45 - wc, 0.45 + wc, ac)) * band(fract(a / 50.0) * 50.0, 8.0, 38.0, wa) * step(96.0, e));
          paint = max(paint, band(e, 8.0, 40.0, wa) * step(ac, H - 3.0) * band(fract(ac / 3.6) * 3.6, 0.9, 2.7, wc));
          paint = max(paint, band(e, 300.0, 346.0, wa) * band(ac, H * 0.28, H * 0.28 + 5.4, wc));
          for (int i = 0; i < 3; i++) {
            float z = 150.0 + 75.0 * float(i) + (i > 1 ? 150.0 : 0.0);
            paint = max(paint, band(e, z, z + 22.0, wa) * band(fract((ac - H * 0.28) / 2.7) * 2.7, 0.0, 1.8, wc) * band(ac, H * 0.28, H * 0.28 + 2.7 * float(3 - i) - 0.9, wc));
          }
          float wear = smoothstep(0.16, 0.42, near.r + fine * 0.18);
          paint *= mix(0.5, 0.9, wear) * (1.0 - 0.7 * skid);
          vec3 white = vec3(0.60, 0.59, 0.55) * (0.86 + 0.2 * fine);
          col = mix(col, white, paint * inEdge);
          // Dusty shoulders that break up into the desert
          float out1 = smoothstep(H + 0.1, H + 0.5, ac);
          vec3 dust = vec3(0.185, 0.145, 0.105) * (0.75 + 0.5 * fine);
          col = mix(col, mix(col * 0.8, dust, smoothstep(0.35, 0.75, fbm2(vM * 0.35) + (ac - H) * 0.07)), out1);
          col = mix(col, dust, smoothstep(0.62, 0.95, fbm2(vM * vec2(0.5, 0.06) + 20.0)) * 0.35);
          diffuseColor.rgb = col;
          float rim = (ac - H) / ${SHOULDER.toFixed(1)} + (fbm2(vM * vec2(0.5, 0.16)) - 0.5) * 0.7;
          diffuseColor.a = (1.0 - smoothstep(0.15, 0.95, rim)) * smoothstep(0.0, 3.0, e + fine * 3.0);
          // Worn, polished asphalt catches the low sun in patches
          gRough = mix(0.62, 1.0, smoothstep(0.32, 0.62, macro)) - 0.16 * skid + 0.12 * out1 - 0.1 * paint;`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * gRough, 0.60, 1.0);')
    }

    // Runway designators, painted at both ends
    const label = (h: number) => String(Math.round((((h % 360) + 360) % 360) / 10) || 36).padStart(2, '0')
    const numbers = [0, 180].map((flip) => {
      const map = canvasTexture(256, 256, (g) => {
        g.fillStyle = '#fff'
        g.font = '700 210px "Archivo Variable", Arial Narrow, sans-serif'
        g.textAlign = 'center'
        g.textBaseline = 'middle'
        g.translate(128, 138)
        g.scale(0.72, 1.1)
        g.fillText(label(site.hdg + flip), 0, 0)
        g.setTransform(1, 0, 0, 1, 0, 0)
        g.globalCompositeOperation = 'destination-out'
        for (let i = 0; i < 2600; i++) {
          g.globalAlpha = Math.random() * 0.4
          g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 3, 1 + Math.random() * 7)
        }
      })
      return { map, flip, z: flip ? -site.ahead + 60 : site.back - 60 }
    })

    // Edge lighting: small fixtures up close, soft points of light from the air
    const spots: number[] = [], colors: number[] = []
    const add = (x: number, z: number, c: [number, number, number]) => { spots.push(x, 0.35, z); colors.push(...c) }
    for (let z = -site.ahead; z <= site.back; z += 60) for (const s of [-1, 1]) add(s * (site.width / 2 + 1.6), z, [1, 0.78, 0.45])
    for (let i = -5; i <= 5; i++) {
      add((i * site.width) / 11, site.back + 3, [0.25, 1, 0.45])
      add((i * site.width) / 11, -site.ahead - 3, [1, 0.16, 0.08])
    }
    const lg = new THREE.BufferGeometry()
    lg.setAttribute('position', new THREE.Float32BufferAttribute(spots, 3))
    lg.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    const lights = new THREE.Points(lg, glowPoints(3.2))
    const fixtures = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.15, 0.34, 10), new THREE.MeshStandardMaterial({ color: '#b98a2f', roughness: 0.6 }), spots.length / 3)
    const m = new THREE.Matrix4()
    for (let i = 0; i < spots.length / 3; i++) fixtures.setMatrixAt(i, m.makeTranslation(spots[i * 3], 0.12, spots[i * 3 + 2]))
    fixtures.computeBoundingSphere()
    return { geometry, material, numbers, lights, fixtures }
  }, [site, len, diff, nor, rough])

  return (
    <group position={[site.x, site.elev, site.z]} rotation-y={-site.hdg * RAD}>
      <mesh geometry={geometry} material={material} receiveShadow renderOrder={1} />
      {numbers.map((n) => (
        <mesh key={n.flip} position={[0, 0.01, n.z]} rotation={[-Math.PI / 2, 0, n.flip * RAD]} renderOrder={2}>
          <planeGeometry args={[13, 18]} />
          <meshStandardMaterial map={n.map} transparent opacity={0.8} color="#b5b1a6" roughness={0.8} depthWrite={false} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-60} />
        </mesh>
      ))}
      <primitive object={fixtures} />
      <primitive object={lights} />
    </group>
  )
}

/** Additive light points that keep a minimum size, so runway lights still read from kilometres away. */
export const glowPoints = (size: number) =>
  new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { map: { value: softTexture() }, uSize: { value: size } },
    vertexShader: /* glsl */ `
      attribute vec3 color; varying vec3 vC; uniform float uSize;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        vC = color * clamp(1.0 - (-p.z) / 6500.0, 0.0, 1.0);
        gl_Position = projectionMatrix * p;
        gl_PointSize = clamp(uSize * 620.0 / -p.z, 3.0, 64.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map; varying vec3 vC;
      void main() { float a = texture2D(map, gl_PointCoord).a; gl_FragColor = vec4(vC * (a * 0.9 + pow(a, 6.0) * 5.0), a); }`,
  })
