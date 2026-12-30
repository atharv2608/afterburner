import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import * as THREE from 'three'
import { sim } from '../sim/sim.ts'
import { noise } from '../sim/world.ts'
import { canvasTexture } from './assets.ts'
import { ATMOS_GLSL } from './atmosphere.ts'

const puffTexture = () =>
  canvasTexture(256, 256, (g) => {
    const img = g.createImageData(256, 256)
    for (let y = 0, i = 0; y < 256; y++)
      for (let x = 0; x < 256; x++, i += 4) {
        const dx = x / 128 - 1, dy = y / 128 - 1, r = Math.hypot(dx, dy)
        let n = 0, a = 0.5
        for (let o = 0, f = 3; o < 5; o++, f *= 2.1, a *= 0.5) n += a * noise(x / 256 * f + o * 9, y / 256 * f + 4)
        const d = Math.max(0, Math.min(1, (1 - r) * 1.9 + (n - 0.52) * 2.6 - 0.35)) * Math.max(0, Math.min(1, (1 - r) * 5))
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 255 * (0.55 + 0.45 * n - dy * 0.12)
        img.data[i + 3] = 255 * d
      }
    g.putImageData(img, 0, 0)
  }, false)

/** Drifting cumulus built from soft, sun-shaded billboards that fade out as the jet passes through them. */
export const Clouds = ({ low }: { low: boolean }) => {
  const mesh = useMemo(() => {
    const count = low ? 16 : 30, puffs = low ? 7 : 12
    const quad = new THREE.PlaneGeometry(1, 1)
    const g = new THREE.InstancedBufferGeometry()
    g.index = quad.index
    g.setAttribute('position', quad.attributes.position)
    const at: number[] = [], info: number[] = []
    let seed = 5
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    for (let c = 0; c < count; c++) {
      const a = rnd() * 6.283, r = 700 + Math.sqrt(rnd()) * 5600, y = 620 + rnd() * 420, size = 170 + rnd() * 260
      for (let p = 0; p < puffs; p++) {
        const t = p / puffs, b = rnd() * 6.283, s = Math.sqrt(rnd())
        at.push(Math.cos(a) * r + Math.cos(b) * s * size * 1.5, y + (rnd() - 0.3) * size * 0.32 * (1.2 - s), Math.sin(a) * r + Math.sin(b) * s * size * 0.9)
        info.push(size * (1.15 - s * 0.5) * (0.7 + rnd() * 0.5), rnd() * 6.283, 0.5 + t * 0.3)
      }
    }
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(at), 3))
    g.setAttribute('aInfo', new THREE.InstancedBufferAttribute(new Float32Array(info), 3))
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { map: { value: puffTexture() }, uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec3 aAt, aInfo; uniform float uTime; varying vec2 vUv; varying vec3 vRay; varying float vA; varying float vTop;
        void main() {
          vec3 w = aAt; w.x = mod(w.x + uTime * 7.0 + 7000.0, 14000.0) - 7000.0;
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          float c = cos(aInfo.y), s = sin(aInfo.y);
          vec2 q = position.xy;
          vUv = mat2(c, -s, s, c) * q + 0.5;
          w += (right * q.x * 1.35 + up * q.y) * aInfo.x;
          vRay = w - cameraPosition; vTop = q.y;
          float d = length(vRay), edge = max(abs(w.x), 1.0);
          vA = aInfo.z * smoothstep(60.0, 420.0, d) * (1.0 - smoothstep(5600.0, 6900.0, edge));
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map; varying vec2 vUv; varying vec3 vRay; varying float vA; varying float vTop;
        ${ATMOS_GLSL}
        void main() {
          vec4 t = texture2D(map, clamp(vUv, 0.0, 1.0));
          float a = t.a * vA; if (a < 0.004) discard;
          vec3 d = normalize(vRay);
          float s = max(dot(d, SUN_DIR), 0.0);
          vec3 shade = mix(vec3(0.24, 0.26, 0.34), vec3(0.98, 0.74, 0.54), clamp(t.r * 1.25 - 0.35 + vTop * 0.7, 0.0, 1.0));
          shade += vec3(1.0, 0.6, 0.3) * pow(s, 6.0) * 0.9 * (1.0 - t.a * 0.6);
          gl_FragColor = vec4(mix(shade, horizonColor(d), hazeAmount(cameraPosition, vRay)), a);
        }`,
    })
    const mesh = new THREE.Mesh(g, m)
    mesh.frustumCulled = false
    mesh.renderOrder = 4
    return mesh
  }, [low])
  useFrame(() => { (mesh.material as THREE.ShaderMaterial).uniforms.uTime.value = sim.time })
  return <primitive object={mesh} />
}
