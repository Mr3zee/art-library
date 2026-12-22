import { Canvas, useThree } from '@react-three/fiber'
import { createBookcaseViewModel, createOpenBookViewModel, type BookView } from 'art-library-client'
import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { NeutralToneMapping, PCFShadowMap } from 'three'
import { tokens } from '../design/design.ts'
import { gateway } from '../gateway.ts'
import { useLatest } from '../useLatest.ts'
import { useViewModel } from '../useViewModel.ts'
import { spreadOf } from './books/PulledBook.ts'
import { Engine } from './Engine.ts'
import { composeRoom } from './layout.ts'
import { Page } from './Page.tsx'
import { MAX_PIXEL_RATIO, useQuality } from './quality.ts'
import { RoomScene } from './RoomScene.tsx'
import { exposeForTests } from './testHook.ts'
import { usePointer } from './usePointer.ts'
import { useScreen } from './useScreen.ts'
import './world.css'

const createBookcase = () => createBookcaseViewModel(gateway)
const createOpenBook = () => createOpenBookViewModel(gateway)

/** The boards have at least this height, so a library of small books doesn't have large books. */
const MIN_TALLEST_MM = 230

export default function World() {
  const screen = useScreen()
  const [view, model] = useViewModel(createBookcase)
  const [openView, openModel] = useViewModel(createOpenBook)
  const [engine, setEngine] = useState<Engine | null>(null)
  const [isLost, setIsLost] = useState(false)
  const quality = useQuality(engine)

  const tallest = Math.max(MIN_TALLEST_MM, view.tallestMm)
  const shelves = view.shelves.length
  const shelfWidths = useMemo(
    () => view.shelves.map((row) => row.books.reduce((sum, { book }) => sum + book.thicknessMm + 1, 0)),
    // A book that goes to another shelf must not change the size of the room.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shelves],
  )
  const layout = useMemo(
    () => composeRoom(screen.width, screen.height, tallest, shelfWidths, tokens),
    [screen.width, screen.height, tallest, shelfWidths],
  )
  useEffect(() => {
    model.resize(layout.bayWidth, layout.cart.boardWidth)
  }, [model, layout])

  const isLit = view.isLoaded && !view.failure
  useEffect(() => {
    engine?.setLit(isLit)
  }, [engine, isLit])

  // The text of the last book stays until the book is back on its board.
  const [shown, setShown] = useState<BookView | null>(null)
  const [isReading, setIsReading] = useState(false)
  const { book } = openView
  if (book && book !== shown) setShown(book)
  useEffect(() => {
    if (!engine) return
    if (book) engine.open(book)
    else engine.pulled.close()
  }, [engine, book])
  useEffect(() => {
    engine?.setReader(setIsReading, () => {
      setShown(null)
    })
  }, [engine])

  const close = () => {
    openModel.putBack()
  }
  const { onKeyDown } = useLatest({
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === 'Escape' && book) close()
    },
  })
  useEffect(() => {
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onKeyDown])

  const pointer = usePointer({
    engine,
    layout,
    isReading: shown !== null,
    onOpen: (itemId) => {
      openModel.pullOut(itemId)
    },
    onClose: close,
  })

  const ratio = Math.min(MAX_PIXEL_RATIO, screen.ratio, quality.pixelRatio)
  return (
    <main className="world" ref={pointer}>
      <Canvas
        frameloop="demand"
        dpr={ratio}
        shadows={{ type: PCFShadowMap, autoUpdate: false }}
        gl={{ antialias: true, alpha: false, stencil: false, powerPreference: 'default', toneMapping: NeutralToneMapping, toneMappingExposure: tokens['light.exposure'] }}
        fallback={<p className="world-message">This browser has no WebGL, so it can’t show the room.</p>}
      >
        <EngineOwner onEngine={setEngine} onLost={setIsLost} />
        {engine && view.isLoaded && (
          <RoomScene
            engine={engine}
            layout={layout}
            view={view}
            pixelRatio={ratio}
            shadowSize={quality.shadowSize}
            onReload={() => {
              model.reload()
            }}
          />
        )}
      </Canvas>
      {shown && <Page book={shown} spread={spreadOf(shown, layout)} isReading={isReading} onClose={close} />}
      {isLost && <p className="world-message">The graphics card stopped. The room comes back in a moment.</p>}
      {view.failure && (
        <p className="world-message" role="status">
          {view.failure} Pull the lamp cord to try again.
        </p>
      )}
    </main>
  )
}

/** Creates the engine for the renderer, and a new one after the graphics card lost its data. */
function EngineOwner({ onEngine, onLost }: { onEngine: (engine: Engine | null) => void; onLost: (isLost: boolean) => void }) {
  const renderer = useThree((state) => state.gl)
  const invalidate = useThree((state) => state.invalidate)
  const [hasContext, setHasContext] = useState(true)
  useLayoutEffect(() => {
    if (!hasContext) return
    const engine = new Engine(renderer, 1)
    exposeForTests(engine)
    onEngine(engine)
    const onFonts = () => {
      engine.fontsChanged()
    }
    document.fonts.addEventListener('loadingdone', onFonts)
    return () => {
      document.fonts.removeEventListener('loadingdone', onFonts)
      onEngine(null)
      engine.dispose()
    }
  }, [renderer, hasContext, onEngine])
  useEffect(() => {
    const canvas = renderer.domElement
    const lose = () => {
      // All data on the graphics card is gone, so the next context needs a new engine.
      setHasContext(false)
      onLost(true)
    }
    const restore = () => {
      onLost(false)
      setHasContext(true)
      invalidate()
    }
    canvas.addEventListener('webglcontextlost', lose)
    canvas.addEventListener('webglcontextrestored', restore)
    return () => {
      canvas.removeEventListener('webglcontextlost', lose)
      canvas.removeEventListener('webglcontextrestored', restore)
    }
  }, [renderer, invalidate, onLost])
  return null
}
