import type { RowView } from 'art-library-client'
import type { ReactNode, RefObject } from 'react'
import { motion } from 'motion/react'
import { tokens } from '../design/design.ts'
import { spring } from '../design/motion.ts'
import { MAX_CART_BOARDS, type Geometry } from '../scene/geometry.ts'
import { cartBoardsTop, cartUndercarriage } from '../scene/rows.ts'
import './cart.css'

interface CartProps {
  row: RowView
  geometry: Geometry
  /** The text on the back of the sign, or `null`. The sign turns when there is a text. */
  refusal: string | null
  scroller: RefObject<HTMLDivElement | null>
  onScroll: () => void
  children: ReactNode
}

/** The library cart with the wishlist. It gets a second board when the first one is full. */
export function Cart({ row, geometry, refusal, scroller, onScroll, children }: CartProps) {
  const { cart, camera, mm, rowHeight } = geometry
  const top = cartBoardsTop(geometry, row.boards, tokens)
  const boardsHeight = Math.min(MAX_CART_BOARDS, row.boards) * rowHeight
  const under = cartUndercarriage(row.boards, tokens) * mm
  const post = tokens['size.cart-post'] * mm
  return (
    <div className="cart" style={{ left: cart.left, top, width: cart.width, height: boardsHeight + under }}>
      <div className="cart-ground" />
      <div className="cart-caster" data-side="left" />
      <div className="cart-caster" data-side="right" />
      {row.boards === 1 && <div className="cart-deck" />}
      <div
        ref={scroller}
        className="cart-boards"
        onScroll={onScroll}
        style={{
          left: post,
          right: post,
          height: boardsHeight,
          overflowY: row.boards > MAX_CART_BOARDS ? 'auto' : 'hidden',
          perspective: camera.distance,
          perspectiveOrigin: `${String(camera.x - cart.boardLeft)}px ${String(camera.y - top)}px`,
        }}
      >
        {children}
      </div>
      <div className="cart-post" data-side="left" />
      <div className="cart-post" data-side="right" />
      <div className="cart-rail" />
      <div className="cart-sign-hanger">
        <motion.div
          className="cart-sign"
          initial={false}
          animate={{ rotateY: refusal ? 180 : 0 }}
          transition={spring('motion.swing')}
        >
          <div className="cart-sign-face">
            <span className="cart-sign-name">Wishlist</span>
          </div>
          <div className="cart-sign-face" data-side="back">
            <span className="cart-sign-text">{refusal}</span>
          </div>
        </motion.div>
      </div>
    </div>
  )
}
