/** The brass holder with the paper label of a shelf. */
export function BrassLabel({ text }: { text: string }) {
  return (
    <div className="brass-label" aria-hidden>
      <i className="screw" />
      <div className="brass-label-paper">
        <span style={{ '--letters': Math.max(13, text.length) } as React.CSSProperties}>{text}</span>
      </div>
      <i className="screw" />
    </div>
  )
}
