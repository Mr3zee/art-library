import { CatmullRomCurve3, LatheGeometry, Vector2, Vector3 } from 'three'

/** Two parts of a profile that meet at a sharper angle than this have an edge between them. It is a cosine. */
const EDGE = 0.45

/**
 * A round piece from the lathe. The profile goes through all points with a smooth curve, so the outline has no straight
 * parts. A sharp corner of the profile stays an edge.
 *
 * @param profile points of [radius, height]. The side to the left of the way through them is the inner one.
 * @param steps the parts between two points
 */
export function turned(profile: readonly (readonly [number, number])[], segments: number, steps = 3): LatheGeometry {
  const corners = profile.map(([x, y]) => new Vector3(x, y, 0))
  const path: Vector2[] = []
  let run: Vector3[] = []
  const finish = () => {
    const smooth = run.length > 2 ? new CatmullRomCurve3(run, false, 'centripetal').getPoints((run.length - 1) * steps) : run
    // The last point of a run is the first one of the next run.
    for (const { x, y } of path.length > 0 ? smooth.slice(1) : smooth) path.push(new Vector2(Math.max(0, x), y))
  }
  corners.forEach((corner, index) => {
    run.push(corner)
    const [before, after] = [corners[index - 1], corners[index + 1]]
    if (!before || !after) return
    const turn = corner.clone().sub(before).normalize().dot(after.clone().sub(corner).normalize())
    if (turn > EDGE) return
    finish()
    run = [corner]
  })
  finish()
  return new LatheGeometry(path, segments)
}
