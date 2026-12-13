import { StrictMode, useEffect, useState, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { Spike } from './demos/Spike.tsx'
import { ColourCard } from './demos/ColourCard.tsx'
import { GrazingOrbit } from './demos/GrazingOrbit.tsx'
import { HairlineDistance } from './demos/HairlineDistance.tsx'
import { StyleGrid } from './demos/StyleGrid.tsx'
import { Bench } from './demos/Bench.tsx'
import { Hover } from './demos/Hover.tsx'
import { Shadows } from './demos/Shadows.tsx'
import { Card } from './demos/Card.tsx'
import { SphereMenu } from './demos/SphereMenu.tsx'
import { Masking } from './demos/Masking.tsx'
import { Bevels } from './demos/Bevels.tsx'
import { Video } from './demos/Video.tsx'
import { UnityScene } from './unity/UnityScene.tsx'
import { forceWebGL } from './backend.ts'

const demos: Record<string, { title: string; component: ComponentType }> = {
  spike: { title: 'Spike', component: Spike },
  'colour-card': { title: 'Colour card', component: ColourCard },
  grid: { title: 'Style grid', component: StyleGrid },
  hairline: { title: 'Hairline', component: HairlineDistance },
  orbit: { title: 'Orbit', component: GrazingOrbit },
  bench: { title: 'Bench', component: Bench },
  hover: { title: 'Hover', component: Hover },
  shadows: { title: 'Shadows', component: Shadows },
  card: { title: 'Card', component: Card },
  'sphere-menu': { title: 'Sphere menu', component: SphereMenu },
  masking: { title: 'Masking', component: Masking },
  bevels: { title: 'Bevels', component: Bevels },
  video: { title: 'Video', component: Video },
  unity: { title: 'Unity scenes', component: UnityScene },
}

/** The demo is the first path segment: `#/unity/Comp3` is the `unity` demo. */
function route(): string {
  return location.hash.replace(/^#\/?/, '').split('/')[0] || 'spike'
}

function App() {
  const [name, setName] = useState(route)
  useEffect(() => {
    const onHash = () => setName(route())
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])
  const Demo = demos[name]?.component
  return (
    <>
      <nav>
        {Object.entries(demos).map(([key, d]) => (
          <a key={key} href={`#/${key}`}>
            {d.title}
          </a>
        ))}
        <a href={forceWebGL ? location.pathname + location.hash : `?webgl${location.hash}`}>
          {forceWebGL ? 'WebGL2 · switch to WebGPU' : 'WebGPU · switch to WebGL2'}
        </a>
      </nav>
      <div className="stage">{Demo ? <Demo /> : <p>Unknown demo: {name}</p>}</div>
    </>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
