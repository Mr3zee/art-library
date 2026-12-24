import { createFriendsViewModel } from 'art-library-client'
import { useEffect, useState } from 'react'
import { gateway, isDemo } from '../../gateway.ts'
import { useLatest } from '../../useLatest.ts'
import { useViewModel } from '../../useViewModel.ts'

declare global {
  interface Window {
    /** For the tests and the demo: goes to a friend by the address or by the first part of it. */
    visitFriend?: (name: string) => void
  }
}

const createFriends = () => createFriendsViewModel(gateway)

/**
 * The entrance of the demo: `?visit=kim@b.example` or `?visit=kim` goes to a friend when the room is open, and `visitFriend('kim')` does it later.
 *
 * It is the only part that knows how a visit begins. The address book will call the same `start` with the ID of a card.
 */
export function useEntrance(isRoomOpen: boolean, start: (friendId: string) => void) {
  const [friends] = useViewModel(createFriends)
  const [wanted, setWanted] = useState(() => (isDemo ? new URLSearchParams(window.location.search).get('visit') : null))
  const isKnown = friends.isLoaded || !!friends.failure
  const { go } = useLatest({
    go: (name: string) => {
      const card = friends.cards.find(({ address }) => address === name || address.split('@')[0] === name)
      // Nobody has this ID, so the door says that the library doesn't know the reader.
      start(card?.id ?? name)
    },
  })
  useEffect(() => {
    if (wanted === null || !isRoomOpen || !isKnown) return
    const request = requestAnimationFrame(() => {
      setWanted(null)
      go(wanted)
    })
    return () => {
      cancelAnimationFrame(request)
    }
  }, [wanted, isRoomOpen, isKnown, go])
  useEffect(() => {
    if (!isDemo) return
    window.visitFriend = setWanted
    return () => {
      delete window.visitFriend
    }
  }, [])
}
