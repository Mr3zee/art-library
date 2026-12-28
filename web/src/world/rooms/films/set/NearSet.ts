import { createElement } from 'react'
import { useLateScript } from '../../../lateScript.ts'
import type { FriendsPapersProps } from '../../../friends/FriendsDescription.ts'
import { setScript } from './setScript.ts'

/** The near view of the television set. It has its own script, and the friends open only when it is there. */
export function NearSet(props: FriendsPapersProps) {
  const script = useLateScript(setScript)
  return script.phase === 'ready' ? createElement(script.module.SetPapers, props) : null
}
