import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { sim } from '../sim/sim.ts'
import { useTextures } from './assets.ts'
import { SUN_COLOR, SUN_DIR, skyMaterial } from './atmosphere.ts'

export const Sky = ({ shadows }: { shadows: boolean }) => {
  const { gl, scene } = useThree()
  const [map] = useTextures(['sky'], false)
  const light = useRef<THREE.DirectionalLight>(null!)
  const geometry = useMemo(() => new THREE.SphereGeometry(1, 48, 32), [])
  const material = useMemo(() => {
    map.colorSpace = THREE.SRGBColorSpace
    map.wrapS = THREE.RepeatWrapping
    map.generateMipmaps = false
    map.minFilter = THREE.LinearFilter
    map.needsUpdate = true
    return skyMaterial(map)
  }, [map])

  // Reflections come from the same sky, with sunlit ground below the horizon.
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl)
    const env = new THREE.Scene()
    const mat = skyMaterial(map, true)
    env.add(new THREE.Mesh(geometry, mat))
    const rt = pmrem.fromScene(env, 0.01, 0.1, 10)
    scene.environment = rt.texture
    pmrem.dispose()
    mat.dispose()
    return () => {
      scene.environment = null
      rt.dispose()
    }
  }, [gl, scene, map, geometry])

  // The shadow frustum travels with the jet; it is tight on the runway and wide once other buildings matter.
  useFrame(() => {
    const l = light.current
    const r = sim.site.id === 'base' && sim.grounded ? 34 : 130
    const c = l.shadow.camera
    if (c.right !== r) {
      Object.assign(c, { left: -r, right: r, top: r, bottom: -r })
      c.updateProjectionMatrix()
    }
    const texel = (2 * r) / l.shadow.mapSize.x
    const snap = (v: number) => Math.round(v / texel) * texel
    l.target.position.set(snap(sim.x), snap(sim.y), snap(sim.z))
    l.position.copy(l.target.position).addScaledVector(SUN_DIR, 400)
    l.target.updateMatrixWorld()
  })

  return (
    <>
      {/* Drawn after the solid world, so only visible sky is ever shaded */}
      <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={10} />
      <directionalLight
        ref={light} color={SUN_COLOR} intensity={5.2} castShadow={shadows}
        shadow-mapSize={[2048, 2048]} shadow-camera-near={50} shadow-camera-far={800} shadow-bias={-0.0002} shadow-normalBias={0.03}
      />
    </>
  )
}
