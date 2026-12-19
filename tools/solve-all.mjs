import {
  MOVES,
  ROTATIONS,
  applyMove,
  inverse,
  rotateState,
} from "../js/cube-core.js";

const keyOf = (state) => state.join("");
const pathKey = (path) => path.join(" ");

function uniqueGoalStates(target) {
  const goals = new Map();
  for (const rotation of ROTATIONS) {
    const state = rotateState(target, rotation);
    goals.set(keyOf(state), state);
  }
  return [...goals.values()];
}

function walkExact(state, depth, visit, path = [], last = null) {
  if (depth === 0) {
    visit(state, path);
    return;
  }
  for (const move of MOVES) {
    // An inverse pair can never occur in a shortest answer. Do not otherwise
    // merge equal-looking states: slice moves relocate centres, and distinct
    // physical paths are distinct answers even when sticker colours coincide.
    if (last && move === inverse(last)) continue;
    path.push(move);
    walkExact(applyMove(state, move), depth - 1, visit, path, move);
    path.pop();
  }
}

/**
 * Return the exact set of shortest answers at a supplied, already-proved
 * distance. The meet-in-the-middle split never exceeds four turns on either
 * side. Goals are accepted in any of the cube's 24 orientations.
 */
export function solveAll(start, target, distance) {
  if (!Number.isInteger(distance) || distance < 0 || distance > 8) {
    throw new RangeError("distance must be an integer from 0 through 8");
  }

  const backwardDepth = Math.min(4, Math.ceil(distance / 2));
  const forwardDepth = distance - backwardDepth;
  const forward = new Map();
  walkExact([...start], forwardDepth, (state, path) => {
    const key = keyOf(state);
    const paths = forward.get(key) || [];
    paths.push([...path]);
    forward.set(key, paths);
  });

  const answers = new Map();
  for (const goal of uniqueGoalStates(target)) {
    walkExact(goal, backwardDepth, (state, outward) => {
      const firstHalves = forward.get(keyOf(state));
      if (!firstHalves) return;
      const secondHalf = [...outward].reverse().map(inverse);
      for (const firstHalf of firstHalves) {
        if (firstHalf.length && secondHalf.length
          && secondHalf[0] === inverse(firstHalf.at(-1))) continue;
        const answer = [...firstHalf, ...secondHalf];
        answers.set(pathKey(answer), answer);
      }
    });
  }

  return [...answers.values()].sort((a, b) => pathKey(a).localeCompare(pathKey(b)));
}

export function countAll(start, target, distance) {
  return solveAll(start, target, distance).length;
}
