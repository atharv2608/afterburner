import { useLoader } from '@react-three/fiber'
import * as THREE from 'three'

const url = (f: string) => `${import.meta.env.BASE_URL}assets/${f}`
export const JET_URL = url('jet.glb')

export const useTextures = (names: string[], tuned = true) => {
  const maps = useLoader(THREE.TextureLoader, names.map((n) => url(`${n}.webp`)))
  if (tuned)
    maps.forEach((t, i) => {
      if (t.userData.tuned) return
      t.userData.tuned = true
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.anisotropy = 12
      t.colorSpace = names[i].endsWith('_diff') ? THREE.SRGBColorSpace : THREE.NoColorSpace
      t.needsUpdate = true
    })
  return maps
}

export const canvasTexture = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) => {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.anisotropy = 12
  return t
}

export const NOISE_GLSL = /* glsl */ `
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm2(vec2 p) { return 0.55 * vnoise(p) + 0.29 * vnoise(p * 2.13 + 7.1) + 0.16 * vnoise(p * 4.37 + 3.7); }
`

let soft: THREE.Texture | null = null
/** Round soft falloff, shared by glows, dust, smoke and contact shadows. */
export const softTexture = () =>
  (soft ??= canvasTexture(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    for (let i = 0; i <= 8; i++) r.addColorStop(i / 8, `rgba(255,255,255,${(1 - i / 8) ** 2.2})`)
    g.fillStyle = r
    g.fillRect(0, 0, 128, 128)
  }))
