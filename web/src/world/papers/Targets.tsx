import { useEffect, useRef } from 'react'

interface TargetsProps {
  label: string
  names: { id: string; name: string }[]
  leaveText: string
  onChoose: (id: string) => void
  onCancel: () => void
}

/** The names of shelves on a paper. The user picks one. */
export function Targets({ label, names, leaveText, onChoose, onCancel }: TargetsProps) {
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    list.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [])
  return (
    <>
      <ul ref={list} className="targets" aria-label={label}>
        {names.map(({ id, name }) => (
          <li key={id}>
            <button type="button" className="paper-word" dir="auto" onClick={() => { onChoose(id) }}>
              {name}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="paper-word" data-quiet onClick={onCancel}>
        {leaveText}
      </button>
    </>
  )
}
