import type { Engine } from '../../Engine.ts'
import type { KeeperSide } from '../KeeperSide.ts'
import { BoxPaper } from './BoxPaper.tsx'
import { placeBoxList } from './boxPapersPlace.ts'
import { blockedWord, blockSpoken, blockWord, isInList, knownHint, knownLabel, knownTexts, listProblem, listText, noKnownText, reachabilityWord } from './listWords.ts'
import type { SignalBoxControls } from './useSignalBox.ts'

/** The paper "Known libraries": if each one answers, what went wrong the last time, and a word that writes it into the list of the blocked ones. */
export function BoxKnown({ engine, side, box, screen }: { engine: Engine | null; side: KeeperSide | null; box: SignalBoxControls; screen: { width: number; height: number } }) {
  const { view: { knownInstances, blocked, lists }, paper, putBack } = box
  return (
    <BoxPaper engine={engine} side={side} isOpen={paper === 'KNOWN'} rect={placeBoxList(screen)} label={knownLabel()} onPutBack={putBack}>
      <h3>{knownLabel()}</h3>
      {knownInstances.length === 0 ? <p>{noKnownText()}</p> : <p>{listText('BLOCK')}</p>}
      <dl>
        {knownInstances.map((instance) => {
          const { domain, reachability } = instance
          const isBlocked = isInList(domain, blocked)
          return (
            <div key={domain}>
              <dt>{domain}<span>{reachabilityWord(reachability)}</span></dt>
              {knownTexts(instance).map((text) => <dd key={text}>{text}</dd>)}
              <dd className="box-known-way">
                {isBlocked
                  ? <span className="box-blocked">{blockedWord()}</span>
                  : <button type="button" className="paper-word" aria-label={blockSpoken(domain)} aria-disabled={lists.running != null} onClick={() => { box.addRule('BLOCK', domain) }}>{blockWord()}</button>}
              </dd>
            </div>
          )
        })}
      </dl>
      {lists.problem && <p role="alert">{listProblem(lists.problem)}</p>}
      <p className="box-note">{knownHint()}</p>
    </BoxPaper>
  )
}
