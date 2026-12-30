import { PerformanceMonitor } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { Suspense, useRef } from 'react'
import * as THREE from 'three'
import { prepareAudio } from '../audio.ts'
import { ready, sim } from '../sim/sim.ts'
import { TIERS, useStore } from '../store.ts'
import { Clouds } from './Clouds.tsx'
import { Crew } from './Crew.tsx'
import { Effects } from './Effects.tsx'
import { RacingLine, SkySigns } from './Guide.tsx'
import { Jet } from './Jet.tsx'
import { Particles, Vapour } from './Particles.tsx'
import { Rig } from './Rig.tsx'
import { Structures } from './Structures.tsx'
import { Sky } from './Sky.tsx'
import { Scatter, Terrain } from './Terrain.tsx'

type Saved = [object: THREE.Object3D, visible: boolean, culled: boolean]
/**
 * While the poster is still up: compile every shader in parallel, then draw every object once, even those not visible yet
 * (exhaust, smoke, other sites). Drivers finish shaders on first draw, which would otherwise freeze the flight for ~300 ms each.
 */
const Ready = () => {
  const run = useRef<{ frame: number; compiled: boolean; shown: Saved[] | null }>({ frame: 0, compiled: false, shown: null }).current
  // Priority 0.5: after everything has moved, before the composer (1) draws
  useFrame(({ gl, scene, camera }) => {
    if (run.frame < 0) return
    if (++run.frame === 3) {
      prepareAudio()
      const done = () => { run.compiled = true }
      const before = gl.getRenderTarget(), offscreen = new THREE.WebGLRenderTarget(1, 1)
      gl.setRenderTarget(offscreen) // shaders differ between screen and post-processing targets
      gl.compileAsync(scene, camera).then(done, done).finally(() => offscreen.dispose())
      gl.setRenderTarget(before)
    }
    if (run.shown) {
      for (const [o, visible, culled] of run.shown) Object.assign(o, { visible, frustumCulled: culled })
      run.frame = -1
      ready(sim)
      useStore.setState({ loaded: true })
    } else if (run.compiled) {
      const shown: Saved[] = []
      scene.traverse((o) => {
        if ((o as THREE.Light).isLight) return
        shown.push([o, o.visible, o.frustumCulled])
        o.visible = true
        o.frustumCulled = false
      })
      run.shown = shown
    }
  }, 0.5)
  return null
}

/**
 * Steps resolution, then ambient occlusion, down until the frame rate holds.
 * If the last step gained nothing, the browser itself is capping frames (battery saver), so full quality comes back.
 * ponytail: never steps up again, so it cannot oscillate; toggling High quality in the menu starts over.
 */
const Adapt = () => {
  const run = useRef({ from: useStore.getState().tier, fps: 0, done: false }).current
  const ease = ({ fps }: { fps: number }) => {
    const { tier } = useStore.getState()
    if (run.done) return
    if (tier === run.from) run.fps = fps
    if (tier < TIERS.length - 1) return useStore.setState({ tier: tier + 1 })
    run.done = true
    if (fps < run.fps * 1.15) useStore.setState({ tier: run.from })
  }
  return <PerformanceMonitor iterations={5} threshold={0.7} bounds={() => [50, Infinity]} onDecline={ease} />
}

const fog = new THREE.FogExp2('#ffffff', 0.0001)

export const World = () => {
  const quality = useStore((s) => s.quality)
  const loaded = useStore((s) => s.loaded)
  const calm = useStore((s) => s.calm)
  const tier = useStore((s) => s.tier)
  const low = quality === 'low'
  return (
    <Suspense fallback={null}>
      <primitive object={fog} attach="fog" />
      <Rig />
      <Sky shadows={!low} />
      <Terrain low={low} />
      <Scatter low={low} />
      <Structures />
      <Crew />
      <Jet />
      <Clouds low={low} />
      <Particles />
      <Vapour />
      <RacingLine />
      <SkySigns />
      <Effects quality={quality} still={calm} ao={TIERS[tier].ao} />
      <Ready />
      {loaded && <Adapt key={quality} />}
    </Suspense>
  )
}
