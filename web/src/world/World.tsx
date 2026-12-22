import { Canvas, useFrame, useThree } from '@react-three/fiber'
import {
  createBookcaseViewModel,
  createOpenBookViewModel,
  createSettingsViewModel,
  type BookView,
} from 'art-library-client'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { NeutralToneMapping, PCFShadowMap } from 'three'
import { loadFonts, tokens } from '../design/design.ts'
import { gateway } from '../gateway.ts'
import { playSound, setSoundOn, startAudio } from '../sound/player.ts'
import { useLatest } from '../useLatest.ts'
import { useViewModel } from '../useViewModel.ts'
import { AREAS } from './books/BookField.ts'
import { spreadOf } from './books/spread.ts'
import { Engine } from './Engine.ts'
import { frameRoom } from './framing.ts'
import { hasWebGl } from './hasWebGl.ts'
import { findBook, findNeighbor } from './library.ts'
import { Mirror, type LeverProps } from './Mirror.tsx'
import { SORTS } from './objects/DusterObject.ts'
import type { ObjectName } from './objects/Hotspot.ts'
import { Page } from './Page.tsx'
import { PointerControl } from './PointerControl.ts'
import { MAX_PIXEL_RATIO } from './quality.ts'
import { createRoom, type Room } from './room.ts'
import { exposeForTests } from './testHook.ts'
import { planShelving } from './sections.ts'
import { useAnnouncements } from './useAnnouncements.ts'
import { useQuality } from './useQuality.ts'
import { useScreen, useSettledRatio } from './useScreen.ts'
import './world.css'

/** The fonts load at the same time as the first picture of the room. */
const fonts = loadFonts()

const createBookcase = () => createBookcaseViewModel(gateway)
const createOpenBook = () => createOpenBookViewModel(gateway)

/** React Three Fiber looks for objects under the pointer. The room does this itself, one time for each frame. */
const noEvents = () => ({ enabled: false, priority: 0 })

export default function World() {
  const screen = useScreen()
  const [view, model] = useViewModel(createBookcase)
  const [openView, openModel] = useViewModel(createOpenBook)
  const [settings, settingsModel] = useViewModel(createSettingsViewModel)
  const [engine, setEngine] = useState<Engine | null>(null)
  const [canDraw] = useState(hasWebGl)
  const [isLost, setIsLost] = useState(false)
  const quality = useQuality(engine)
  const ratio = Math.min(MAX_PIXEL_RATIO, screen.ratio, quality.pixelRatio)
  const settledRatio = useSettledRatio(Math.min(MAX_PIXEL_RATIO, screen.ratio))
  const { announcement, announce } = useAnnouncements(view)

  const { bays, boardMm, visibleBoards, spaceMm, cartBoardMm } = view.shape
  const room = useMemo(
    () => createRoom({ bays, boardMm, visibleBoards, spaceMm, cartBoardMm }, tokens),
    [bays, boardMm, visibleBoards, spaceMm, cartBoardMm],
  )

  // A changed library, and a new pixel density. The empty room is there before the fonts and the library.
  const [hasFonts, setHasFonts] = useState(false)
  useEffect(() => {
    void fonts.then(() => {
      setHasFonts(true)
    })
  }, [])
  /** The 3D room is on the screen, over the picture of the dark room from `index.html`. */
  const [isShown, setIsShown] = useState(false)
  const hidesNight = isShown || !canDraw
  useEffect(() => {
    if (!hidesNight) return
    // The picture from `index.html` has an endless animation, which costs power also under the room.
    const timer = setTimeout(() => {
      for (const night of document.querySelectorAll<SVGElement>('.night')) night.style.display = 'none'
    }, tokens['motion.light'])
    return () => {
      clearTimeout(timer)
    }
  }, [hidesNight])
  const { shadowSize } = quality
  useLayoutEffect(() => {
    engine?.lamp.setShadowSize(shadowSize)
  }, [engine, shadowSize])
  const isReady = hasFonts && isShown && view.isLoaded
  useLayoutEffect(() => {
    if (hasFonts) engine?.setPixelRatio(settledRatio)
  }, [engine, hasFonts, settledRatio])
  useLayoutEffect(() => {
    if (isReady) engine?.arrange(view)
  }, [engine, isReady, view])

  // The open book stays on the screen until it is back on its board.
  const { book } = openView
  const [pulled, setPulled] = useState<BookView | null>(null)
  const [isReading, setIsReading] = useState(false)
  if (book && book !== pulled) setPulled(book)
  // Without the 3D scene, a book has no way to go back.
  const shown = book ?? (engine ? pulled : null)
  const close = () => {
    openModel.putBack()
  }
  const isBusy = shown !== null || view.isDusterInHand || !!view.heldItemId

  // The focus.
  const world = useRef<HTMLElement>(null)
  const [tabStops, setTabStops] = useState<Record<string, string>>({})
  const lastFocused = useRef<string | null>(null)
  /** A book that landed takes the focus only when no other element has it. */
  const focusBook = (itemId: string, isForced: boolean) => {
    const isElsewhere = document.activeElement !== document.body && document.activeElement !== world.current
    if (!isForced && isElsewhere) return
    world.current?.querySelector<HTMLElement>(`[data-item="${CSS.escape(itemId)}"]`)?.focus({ preventScroll: true })
  }
  const focusObject = (name: string) => {
    world.current?.querySelector<HTMLElement>(`[data-object="${name}"]`)?.focus({ preventScroll: true })
  }

  useEffect(() => {
    if (!engine) return
    if (book) engine.open(book)
    else engine.pulled.close()
  }, [engine, book])
  const { onReturned, onLanded } = useLatest({
    onReturned: (itemId: string) => {
      setPulled(null)
      // The mirror is active again after the next render.
      requestAnimationFrame(() => {
        focusBook(itemId, true)
      })
    },
    onLanded: (itemId: string) => {
      focusBook(itemId, false)
    },
  })
  useEffect(() => {
    engine?.listen({
      onRead: setIsReading,
      onReturned,
      onLanded,
      onShown: () => {
        setIsShown(true)
      },
    })
  }, [engine, onReturned, onLanded])

  // The lamp. To turn it on is also the way to load the library again.
  const isLit = settings.isLampOn && isReady && !view.failure
  useEffect(() => {
    engine?.lamp.setOn(isLit)
  }, [engine, isLit])
  const pullCord = () => {
    engine?.lamp.pullCord()
    if (isLit) {
      settingsModel.setLampOn(false)
      announce('The lamp is off.')
      return
    }
    settingsModel.setLampOn(true)
    announce('The lamp is on.')
    model.reload()
  }

  // The bell and the sounds.
  useEffect(startAudio, [])
  useEffect(() => {
    void setSoundOn(settings.isSoundOn)
    engine?.bell.setOn(settings.isSoundOn)
  }, [engine, settings.isSoundOn])
  const ringBell = () => {
    settingsModel.toggleSound()
    if (!settings.isSoundOn) void setSoundOn(true).then(() => {
      playSound('cord')
    })
    engine?.bell.ring()
  }

  // The messages.
  const isCartNotice = view.notice?.isFromCart === true
  useEffect(() => {
    if (!isCartNotice) return
    const timer = setTimeout(() => {
      model.dismissNotice()
    }, tokens['motion.sign'])
    return () => {
      clearTimeout(timer)
    }
  }, [isCartNotice, model])
  const isRefused = view.isRefused
  useEffect(() => {
    engine?.sign.refuse(isRefused || isCartNotice)
  }, [engine, isRefused, isCartNotice])
  useEffect(() => {
    if (!isRefused) return
    playSound('refusal')
    engine?.field.refuse()
  }, [engine, isRefused])
  const note = view.failure ? `${view.failure} Pull the lamp cord to try again.` : view.notice && !isCartNotice ? view.notice.text : null
  useEffect(() => {
    engine?.showNote(note)
  }, [engine, note, settledRatio])

  // The levers. The shelves move without React, and only a new stop renders their values.
  const [shelves, setShelves] = useState({ bookcase: 0, cart: 0 })
  useEffect(() => {
    if (!engine) return
    for (const area of AREAS) engine.listenToShelf(area, (shelf) => {
      setShelves((last) => ({ ...last, [area]: shelf }))
    })
  }, [engine])
  const plan = useMemo(() => planShelving(view, room), [view, room])
  const levers = AREAS.map((area): LeverProps => {
    const isCart = area === 'cart'
    const shelf = shelves[area]
    const lastShelf = isCart ? Math.max(0, view.cart.boards - room.cart.rows) : plan.rows - room.visibleRows
    const names = plan.sections
      .filter(({ row, start }) => start < shelf + room.visibleRows && start + row.boards > shelf)
      .map(({ row }) => row.name)
    return {
      name: isCart ? 'cart-lever' : 'lever',
      label: isCart ? 'Lever of the cart' : 'Lever of the bookcase',
      shelf,
      lastShelf,
      text: isCart ? '' : names.join(', '),
      onMove: (next) => {
        engine?.travels[area].goTo(next)
      },
    }
  })

  // The duster.
  const dustedShelfId = view.dustedShelfId ?? null
  const isDusterInHand = view.isDusterInHand
  useEffect(() => {
    if (!engine) return
    if (dustedShelfId !== null) {
      const box = engine.revealShelf(dustedShelfId)
      if (box) engine.duster.lay(box)
    } else if (isDusterInHand) engine.duster.take()
    else engine.duster.hang()
  }, [engine, dustedShelfId, isDusterInHand])
  const takeDuster = () => {
    model.takeDuster()
  }
  /** Without a pointer, the duster goes to a shelf at once: the one with the last focus. */
  const takeDusterWithKeys = () => {
    model.takeDuster()
    const recent = lastFocused.current && findBook(view, lastFocused.current)?.row.id
    const shelf = view.shelves.find((row) => row.id === recent) ?? view.shelves[0]
    if (shelf) model.aimDuster(shelf.id)
  }
  const hangDuster = () => {
    model.hangDuster()
    focusObject('duster')
  }
  const aimNextShelf = (step: 1 | -1) => {
    const next = view.shelves[view.shelves.findIndex((row) => row.id === dustedShelfId) + step]
    if (next) model.aimDuster(next.id)
  }
  const sortShelf = (index: number) => {
    const sort = SORTS[index]?.sort
    if (!sort || dustedShelfId === null) return
    const box = engine?.revealShelf(dustedShelfId)
    if (box) engine?.duster.sweep(box)
    model.tidyUp(sort)
    focusObject('duster')
  }

  const [openDrawer, setOpenDrawer] = useState<number | null>(null)
  const toggleDrawer = (index: number) => {
    engine?.drawers.toggle(index)
    playSound('slide-out', { weight: 0.6 })
    setOpenDrawer(engine?.drawers.isOpen(index) ? index : null)
  }

  const useObject = (name: ObjectName) => {
    if (name === 'lamp') pullCord()
    else if (name === 'bell') ringBell()
    else if (name === 'note') model.dismissNotice()
    else if (name.startsWith('tag-')) sortShelf(Number(name.slice(4)))
    else if (name.startsWith('drawer-')) toggleDrawer(Number(name.slice(7)))
  }

  const lift = (itemId: string) => {
    model.pickUp(itemId)
    world.current?.focus({ preventScroll: true })
  }

  // The pointer.
  const pointerActions = useLatest({
    open: (itemId: string) => {
      openModel.pullOut(itemId)
    },
    closeBook: close,
    pickUp: (itemId: string) => {
      model.pickUp(itemId)
    },
    carryOver: (rowId: string, board: number, offsetMm: number) => {
      model.carryOver(rowId, board, offsetMm)
    },
    carryAway: () => {
      model.carryAway()
    },
    drop: () => {
      model.drop()
    },
    putBack: () => {
      model.putBack()
    },
    useObject,
    takeDuster,
    aimDuster: (rowId: string) => {
      model.aimDuster(rowId)
    },
    hangDuster,
  })
  const state = useRef({ isReading: false, isDusterInHand: false, isHeld: false })
  useLayoutEffect(() => {
    state.current = { isReading: shown !== null, isDusterInHand, isHeld: !!view.heldItemId }
  })
  const [pointer, setPointer] = useState<PointerControl | null>(null)
  useEffect(() => {
    if (!engine || !world.current) return
    const control = new PointerControl(engine, {
      ...pointerActions,
      isReading: () => state.current.isReading,
      isDusterInHand: () => state.current.isDusterInHand,
      isHeld: () => state.current.isHeld,
    })
    setPointer(control)
    return control.attach(world.current)
  }, [engine, pointerActions])
  const hasShown = shown !== null
  useEffect(() => {
    if (hasShown) pointer?.onLeave()
  }, [hasShown, pointer])

  // A book in the hand of the keyboard waits in front of its place.
  useEffect(() => {
    if (!pointer?.isDragging) engine?.holdInFront(view.heldItemId ?? null)
  }, [engine, pointer, view])

  // The keys that work in the whole room. The focus is on the body when the element with the focus goes away.
  const { onKeyDown } = useLatest({
    onKeyDown: (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      const isHandled = event.key === 'Escape' ? escape() : carry(event.key) || turnPage(event.key)
      if (isHandled) event.preventDefault()
    },
  })
  const escape = (): boolean => {
    if (shown) close()
    else if (view.heldItemId) {
      pointer?.cancel()
      model.putBack()
    } else if (isDusterInHand) hangDuster()
    else return false
    return true
  }
  const carry = (key: string): boolean => {
    if (!view.heldItemId || pointer?.isDragging) return false
    if (key === 'ArrowLeft') model.carryLeft()
    else if (key === 'ArrowRight') model.carryRight()
    else if (key === 'ArrowUp') model.carryUp()
    else if (key === 'ArrowDown') model.carryDown()
    else if (key === 'Enter' || key === ' ') model.drop()
    // The focus stays in the room until the book has a place.
    else return key === 'Tab'
    return true
  }
  /** Page Up and Page Down pull the lever, wherever the focus is. */
  const turnPage = (key: string): boolean => {
    if (shown || (key !== 'PageDown' && key !== 'PageUp')) return false
    engine?.travels.bookcase.stepBy(key === 'PageDown' ? room.visibleRows : -room.visibleRows)
    return true
  }
  useEffect(() => {
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onKeyDown])

  const setInk = useCallback((canvas: HTMLCanvasElement) => engine?.pulled.setInk(canvas), [engine])
  const hideInk = useCallback(() => engine?.pulled.showInk(false), [engine])
  const hasScene = canDraw && !isLost
  return (
    <main className="world" ref={world} tabIndex={-1}>
      <h1 className="visually-hidden">Art Library</h1>
      <p className="visually-hidden" aria-live="polite">
        <span key={announcement.number}>{announcement.text}</span>
      </p>
      {canDraw && (
        <Canvas
          aria-hidden
          className="room"
          data-shown={isShown}
          frameloop="demand"
          dpr={ratio}
          events={noEvents}
          resize={{ scroll: false, debounce: 0 }}
          shadows={{ type: PCFShadowMap, autoUpdate: false }}
          gl={{ antialias: true, alpha: false, stencil: false, powerPreference: 'default', toneMapping: NeutralToneMapping, toneMappingExposure: tokens['light.exposure'] }}
        >
          <EngineOwner room={room} onEngine={setEngine} onLost={setIsLost} />
          {engine && <Stage engine={engine} room={room} />}
        </Canvas>
      )}
      <Mirror
        view={view}
        tabStops={tabStops}
        isSoundOn={settings.isSoundOn}
        isLampOn={isLit}
        isInert={shown !== null}
        isVisible={!hasScene}
        drawers={engine?.drawers.count ?? 0}
        levers={levers}
        openDrawer={openDrawer}
        awayId={shown?.itemId ?? null}
        onOpen={(itemId) => {
          if (!isBusy) openModel.pullOut(itemId)
        }}
        onLift={(itemId) => {
          if (!isBusy) lift(itemId)
        }}
        onStep={(itemId, step) => {
          const next = findNeighbor(view, itemId, step)
          if (!isBusy && next !== null) focusBook(next, true)
        }}
        onFocusBook={(itemId, isKeyboard) => {
          engine?.field.focus(isKeyboard ? itemId : null)
          if (itemId === null) return
          lastFocused.current = itemId
          const row = findBook(view, itemId)?.row.id
          if (row !== undefined && tabStops[row] !== itemId) setTabStops({ ...tabStops, [row]: itemId })
          if (isKeyboard) engine?.reveal(itemId)
        }}
        onFocusObject={(name) => {
          engine?.focusObject(name)
        }}
        onUse={useObject}
        onTakeDuster={takeDusterWithKeys}
        onHangDuster={hangDuster}
        onNextShelf={aimNextShelf}
      />
      {shown && (
        <Page
          key={shown.itemId}
          book={shown}
          spread={hasScene ? spreadOf(shown, screen.width, screen.height) : null}
          pixelRatio={settledRatio}
          isReading={isReading}
          onInk={setInk}
          onSettled={hideInk}
          onClose={close}
        />
      )}
    </main>
  )
}

interface EngineOwnerProps {
  room: Room
  onEngine: (engine: Engine | null) => void
  onLost: (isLost: boolean) => void
}

/** Creates the engine for the renderer, and a new one after the graphics card lost its data. */
function EngineOwner({ room, onEngine, onLost }: EngineOwnerProps) {
  const renderer = useThree((state) => state.gl)
  const [hasContext, setHasContext] = useState(true)
  useLayoutEffect(() => {
    if (!hasContext) return
    const engine = new Engine(renderer, room)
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
  }, [renderer, hasContext, room, onEngine])
  useEffect(() => {
    const canvas = renderer.domElement
    const change = (event: Event) => {
      // All data on the graphics card is gone, so the next context needs a new engine.
      const isRestored = event.type === 'webglcontextrestored'
      setHasContext(isRestored)
      onLost(!isRestored)
    }
    canvas.addEventListener('webglcontextlost', change)
    canvas.addEventListener('webglcontextrestored', change)
    return () => {
      canvas.removeEventListener('webglcontextlost', change)
      canvas.removeEventListener('webglcontextrestored', change)
    }
  }, [renderer, onLost])
  return null
}

/** Connects the engine to the canvas: its frames, its camera, and its size. */
function Stage({ engine, room }: { engine: Engine; room: Room }) {
  const scene = useThree((state) => state.scene)
  const set = useThree((state) => state.set)
  const invalidate = useThree((state) => state.invalidate)
  const { width, height } = useThree((state) => state.size)
  const ratio = useThree((state) => state.viewport.dpr)
  useLayoutEffect(() => {
    set({ camera: engine.rig.camera })
    return engine.attach(scene, invalidate)
  }, [engine, scene, set, invalidate])
  useLayoutEffect(() => {
    engine.frame(frameRoom(width, height, room, tokens))
    // The canvas is empty after a change of its size. Without a frame at once, the window flickers during the resize.
    engine.renderNow(scene)
  }, [engine, scene, room, width, height, ratio])
  useFrame((_, seconds) => {
    engine.tick(seconds)
  })
  return null
}
