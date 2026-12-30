import { Canvas } from '@react-three/fiber'
import { Component, type ReactNode, useEffect, useState } from 'react'
import { bindInput } from './actions.ts'
import { World } from './scene/World.tsx'
import { TIERS, useStore } from './store.ts'
import { Dossier, Lite } from './ui/Dossier.tsx'
import { Hud } from './ui/Hud.tsx'

const webgl = (() => {
  try {
    return !!document.createElement('canvas').getContext('webgl2')
  } catch {
    return false
  }
})()

/** If the scene fails to load or crashes, the portfolio itself must still be readable. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError = () => ({ failed: true })
  render = () => (this.state.failed ? <Lite reason="The flight experience could not load, so here is everything as a page." /> : this.props.children)
}

const Stage = () => {
  const loaded = useStore((s) => s.loaded)
  const tier = useStore((s) => s.tier)
  const [lost, setLost] = useState(false)
  useEffect(bindInput, [])
  if (lost) throw new Error('WebGL context lost')
  return (
    <>
      <div className={loaded ? 'poster gone' : 'poster'} aria-hidden={loaded}><p role="status">Preparing the runway</p></div>
      <Canvas
        className="stage" shadows="percentage" dpr={Math.min(devicePixelRatio, TIERS[tier].dpr)}
        gl={{ antialias: false, powerPreference: 'high-performance' }} camera={{ fov: 38, near: 0.5, far: 24000 }}
        onCreated={({ gl }) => gl.domElement.addEventListener('webglcontextlost', () => setLost(true))}
      >
        <World />
      </Canvas>
      <Hud />
      <Dossier />
    </>
  )
}

export const App = () => {
  const lite = useStore((s) => s.lite)
  if (!webgl) return <Lite reason="This browser can't run the 3D flight, so here is everything as a page." />
  return <Guard>{lite ? <Lite /> : <Stage />}</Guard>
}
