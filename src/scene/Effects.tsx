import { useFrame, useThree } from '@react-three/fiber'
import { Bloom, EffectComposer, N8AO, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing'
import { BlendFunction, Effect, EffectAttribute, ToneMappingMode } from 'postprocessing'
import { useMemo } from 'react'
import * as THREE from 'three'
import { sim } from '../sim/sim.ts'
import type { Quality } from '../store.ts'
import { NOISE_GLSL } from './assets.ts'

/** Refracts the picture along the exhaust stream, and only what is actually behind it. */
class HeatHaze extends Effect {
  constructor() {
    super('HeatHaze', /* glsl */ `
      uniform vec2 uA, uB; uniform float uRa, uRb, uAmp, uTime, uDepth, uAspect;
      ${NOISE_GLSL}
      void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
        vec2 k = vec2(uAspect, 1.0), p = uv * k, a = uA * k, b = uB * k;
        float t = clamp(dot(p - a, b - a) / max(dot(b - a, b - a), 1e-6), 0.0, 1.0);
        float r = mix(uRa, uRb, t);
        float m = (1.0 - smoothstep(0.25, 1.0, length(p - mix(a, b, t)) / r)) * (1.0 - t * 0.7) * uAmp * step(uDepth, depth);
        if (m < 0.002) { outputColor = inputColor; return; }
        vec2 q = p / max(uRa, 0.004);
        vec2 w = vec2(vnoise(q * 1.7 + vec2(0.0, -uTime * 7.0)), vnoise(q * 1.7 + vec2(31.0, -uTime * 6.1))) - 0.5;
        w += 0.5 * (vec2(vnoise(q * 4.1 + uTime * 9.0), vnoise(q * 4.1 + 17.0 - uTime * 8.0)) - 0.5);
        outputColor = texture2D(inputBuffer, uv + w * m * r * 0.05 / k);
      }`, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.DEPTH | EffectAttribute.CONVOLUTION,
      uniforms: new Map<string, THREE.Uniform>([
        ['uA', new THREE.Uniform(new THREE.Vector2())], ['uB', new THREE.Uniform(new THREE.Vector2())],
        ['uRa', new THREE.Uniform(0)], ['uRb', new THREE.Uniform(0)], ['uAmp', new THREE.Uniform(0)],
        ['uTime', new THREE.Uniform(0)], ['uDepth', new THREE.Uniform(0)], ['uAspect', new THREE.Uniform(1)],
      ]),
    })
  }
}

const Haze = () => {
  const { camera, size } = useThree()
  const effect = useMemo(() => new HeatHaze(), [])
  const v = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), q: new THREE.Quaternion(), e: new THREE.Euler(), n: new THREE.Vector3() }), [])
  useFrame(() => {
    const s = sim, u = (k: string) => effect.uniforms.get(k)!
    v.q.setFromEuler(v.e.set(s.pitch, -s.hdg, -s.bank, 'YXZ'))
    const world = (p: THREE.Vector3, z: number, rise: number) => p.set(0, 1.9 + rise, z).applyQuaternion(v.q).add(v.n.set(s.x, s.y, s.z))
    world(v.a, 6.6, 0)
    world(v.b, 6.6 + 6 + 5 * s.spool, s.grounded ? 0.9 : 0)
    const scale = 1 / Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360) / 2
    const da = v.a.clone().sub(camera.position).dot(camera.getWorldDirection(v.n)), db = v.b.clone().sub(camera.position).dot(v.n)
    const ok = da > 1 && db > 1
    v.a.project(camera)
    v.b.project(camera)
    u('uA').value.set(v.a.x * 0.5 + 0.5, v.a.y * 0.5 + 0.5)
    u('uB').value.set(v.b.x * 0.5 + 0.5, v.b.y * 0.5 + 0.5)
    u('uRa').value = (1.5 * scale) / da
    u('uRb').value = (1.9 * scale) / db
    u('uDepth').value = Math.min(v.a.z, v.b.z) * 0.5 + 0.5
    u('uAmp').value = ok ? 0.35 + 0.65 * s.spool : 0
    u('uTime').value = s.time
    u('uAspect').value = size.width / size.height
  })
  return <primitive object={effect} />
}

/** By default N8AO redraws every cloud and particle each frame just to mask them; at this radius nobody can tell. */
const opaqueOnly = (pass: { autoDetectTransparency: boolean } | null) => { if (pass) pass.autoDetectTransparency = false }

export const Effects = ({ quality, still, ao }: { quality: Quality; still: boolean; ao: boolean }) =>
  quality === 'low' ? (
    <EffectComposer multisampling={0} stencilBuffer={false}>
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <SMAA />
    </EffectComposer>
  ) : (
    <EffectComposer multisampling={4} stencilBuffer={false}>
      {ao ? <N8AO ref={opaqueOnly} aoRadius={2.2} distanceFalloff={0.6} intensity={2.2} halfRes quality="performance" color="#05060a" /> : <></>}
      {still ? <></> : <Haze />}
      <Bloom intensity={0.55} luminanceThreshold={1.15} luminanceSmoothing={0.35} mipmapBlur radius={0.72} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.28} darkness={0.55} />
    </EffectComposer>
  )
