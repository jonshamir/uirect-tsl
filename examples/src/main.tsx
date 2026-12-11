import { StrictMode, useEffect, useState, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { Spike } from './demos/Spike.tsx'
import { ColourCard } from './demos/ColourCard.tsx'
import { GrazingOrbit } from './demos/GrazingOrbit.tsx'
import { HairlineDistance } from './demos/HairlineDistance.tsx'
import { StyleGrid } from './demos/StyleGrid.tsx'
import { forceWebGL } from './backend.ts'

const demos: Record<string, { title: string; component: ComponentType }> = {
  spike: { title: 'M0 spike: 1,000 instanced rects', component: Spike },
  'colour-card': { title: 'Colour card', component: ColourCard },
  grid: { title: 'Style grid', component: StyleGrid },
  hairline: { title: 'Hairline at distance', component: HairlineDistance },
  orbit: { title: 'Grazing orbit', component: GrazingOrbit },
}

function route(): string {
  return location.hash.replace(/^#\/?/, '') || 'spike'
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
          backend: {forceWebGL ? 'WebGL2 (switch to WebGPU)' : 'WebGPU (switch to WebGL2)'}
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
