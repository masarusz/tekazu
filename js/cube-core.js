const FACE_NAMES = ["U", "R", "F", "D", "L", "B"];
const SLICE_NAMES = ["M", "E", "S"];

export const MOVES = [...FACE_NAMES, ...SLICE_NAMES].flatMap((face) => [face, `${face}'`]);
export const SOLVED = Object.freeze(FACE_NAMES.flatMap((face) => Array(9).fill(face)));

const FACE_FRAME = {
  U: { n: [0, 1, 0], r: [1, 0, 0], d: [0, 0, 1] },
  R: { n: [1, 0, 0], r: [0, 0, -1], d: [0, -1, 0] },
  F: { n: [0, 0, 1], r: [1, 0, 0], d: [0, -1, 0] },
  D: { n: [0, -1, 0], r: [1, 0, 0], d: [0, 0, -1] },
  L: { n: [-1, 0, 0], r: [0, 0, 1], d: [0, -1, 0] },
  B: { n: [0, 0, -1], r: [-1, 0, 0], d: [0, -1, 0] },
};

const add = (a, b) => a.map((value, index) => value + b[index]);
const scale = (a, amount) => a.map((value) => value * amount);
const dot = (a, b) => a.reduce((sum, value, index) => sum + value * b[index], 0);
const key = (position, normal) => `${position.join(",")}|${normal.join(",")}`;
const vectorKey = (vector) => vector.join(",");

const FACELETS = [];
const INDEX_BY_GEOMETRY = new Map();
for (const face of FACE_NAMES) {
  const { n, r, d } = FACE_FRAME[face];
  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < 3; column += 1) {
      const position = add(add(n, scale(r, column - 1)), scale(d, row - 1));
      const facelet = { face, row, column, position, normal: n };
      INDEX_BY_GEOMETRY.set(key(position, n), FACELETS.length);
      FACELETS.push(facelet);
    }
  }
}

function rotateQuarter(vector, axis, direction) {
  // Rodrigues' formula simplified for a signed 90-degree turn.
  const parallel = scale(axis, dot(axis, vector));
  const cross = [
    axis[1] * vector[2] - axis[2] * vector[1],
    axis[2] * vector[0] - axis[0] * vector[2],
    axis[0] * vector[1] - axis[1] * vector[0],
  ];
  return add(parallel, scale(cross, direction));
}

const MOVE_FRAME = {
  ...Object.fromEntries(FACE_NAMES.map((face) => [face, { axis: FACE_FRAME[face].n, layer: 1 }])),
  M: { axis: FACE_FRAME.L.n, layer: 0 },
  E: { axis: FACE_FRAME.D.n, layer: 0 },
  S: { axis: FACE_FRAME.F.n, layer: 0 },
};

const PERMUTATIONS = new Map();
for (const move of MOVES) {
  const { axis, layer } = MOVE_FRAME[move[0]];
  const direction = move.endsWith("'") ? 1 : -1;
  const permutation = FACELETS.map((facelet, sourceIndex) => {
    if (dot(facelet.position, axis) !== layer) return sourceIndex;
    const position = rotateQuarter(facelet.position, axis, direction);
    const normal = rotateQuarter(facelet.normal, axis, direction);
    return INDEX_BY_GEOMETRY.get(key(position, normal));
  });
  PERMUTATIONS.set(move, permutation);
}

const ROTATION_GENERATORS = [
  { axis: [1, 0, 0], direction: 1 },
  { axis: [0, 1, 0], direction: 1 },
  { axis: [0, 0, 1], direction: 1 },
];

function rotateBasis(basis, axis, direction) {
  return basis.map((column) => rotateQuarter(column, axis, direction));
}

function transformByBasis(vector, basis) {
  return [0, 1, 2].map((row) => (
    vector[0] * basis[0][row] + vector[1] * basis[1][row] + vector[2] * basis[2][row]
  ));
}

const rotationBases = [];
const pendingBases = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]]];
const seenBases = new Set();
while (pendingBases.length) {
  const basis = pendingBases.shift();
  const basisKey = basis.flat().join(",");
  if (seenBases.has(basisKey)) continue;
  seenBases.add(basisKey);
  rotationBases.push(basis);
  for (const generator of ROTATION_GENERATORS) {
    pendingBases.push(rotateBasis(basis, generator.axis, generator.direction));
  }
}

export const ROTATIONS = Object.freeze(rotationBases.map((basis, index) => {
  const permutation = FACELETS.map((facelet) => INDEX_BY_GEOMETRY.get(key(
    transformByBasis(facelet.position, basis),
    transformByBasis(facelet.normal, basis),
  )));
  const faceMap = Object.fromEntries(FACE_NAMES.map((face) => {
    const rotatedNormal = transformByBasis(FACE_FRAME[face].n, basis);
    const destination = FACE_NAMES.find((candidate) => vectorKey(FACE_FRAME[candidate].n) === vectorKey(rotatedNormal));
    return [face, destination];
  }));
  return Object.freeze({
    index,
    basis: Object.freeze(basis.map((column) => Object.freeze([...column]))),
    permutation: Object.freeze(permutation),
    faceMap: Object.freeze(faceMap),
  });
}));

export function rotateState(state, rotation) {
  const rotated = Array(54);
  rotation.permutation.forEach((destination, source) => { rotated[destination] = state[source]; });
  return rotated;
}

export function rotateMove(move, rotation) {
  const name = move[0];
  if (FACE_NAMES.includes(name)) return `${rotation.faceMap[name]}${move.endsWith("'") ? "'" : ""}`;
  const rotatedAxis = transformByBasis(MOVE_FRAME[name].axis, rotation.basis);
  const destination = SLICE_NAMES.find((candidate) => Math.abs(dot(rotatedAxis, MOVE_FRAME[candidate].axis)) === 1);
  const axisSign = dot(rotatedAxis, MOVE_FRAME[destination].axis);
  const sourceDirection = move.endsWith("'") ? 1 : -1;
  const destinationDirection = sourceDirection * axisSign;
  return `${destination}${destinationDirection === 1 ? "'" : ""}`;
}

export function applyMove(state, move) {
  const permutation = PERMUTATIONS.get(move);
  if (!permutation) throw new Error(`Unknown move: ${move}`);
  if (!state || state.length !== 54) throw new Error("State must contain 54 facelets");
  const next = Array(54);
  permutation.forEach((destination, source) => { next[destination] = state[source]; });
  return next;
}

export function applyMoves(state, moves) {
  return moves.reduce((current, move) => applyMove(current, move), [...state]);
}

export function inverse(move) {
  if (!MOVES.includes(move)) throw new Error(`Unknown move: ${move}`);
  return move.endsWith("'") ? move[0] : `${move}'`;
}

export function isSameState(a, b) {
  return a?.length === b?.length && a.every((value, index) => value === b[index]);
}

function orientationKeys(target) {
  return new Set(ROTATIONS.map((rotation) => stateKey(rotateState(target, rotation))));
}

export function isSolved(state, target = SOLVED) {
  if (!state || state.length !== 54 || !target || target.length !== 54) return false;
  const key = stateKey(state);
  return orientationKeys(target).has(key);
}

export function matchingFacelets(state, target) {
  return Math.max(...ROTATIONS.map((rotation) => {
    const oriented = rotateState(target, rotation);
    let matches = 0;
    for (let index = 0; index < 54; index += 1) matches += state[index] === oriented[index] ? 1 : 0;
    return matches;
  }));
}

export function starsFor(movesUsed, par, cap = 3) {
  const earned = movesUsed === par ? 3 : movesUsed <= par + 2 ? 2 : 1;
  return Math.min(earned, cap);
}

function savedStars(best, id) {
  const value = best && typeof best === "object" ? best[id] : 0;
  return Number.isInteger(value) && value >= 1 && value <= 3 ? value : 0;
}

export function nextLevelId(best) {
  const unplayed = LEVELS.find(({ id }) => savedStars(best, id) === 0);
  if (unplayed) return unplayed.id;
  return LEVELS.find(({ id }) => savedStars(best, id) < 3)?.id ?? null;
}

export function continueAfterLast(best) {
  return LEVELS.find(({ id }) => savedStars(best, id) < 3)?.id ?? null;
}

export function nextAfterLevel(id, best) {
  const index = LEVELS.findIndex((level) => level.id === id);
  if (index < 0) return nextLevelId(best);
  const unplayed = LEVELS.slice(index + 1).find((level) => savedStars(best, level.id) === 0);
  return unplayed?.id ?? LEVELS[(index + 1) % LEVELS.length].id;
}

export function starReason(movesUsed, par, hintTier) {
  const extra = movesUsed > par;
  if (hintTier >= 3) return extra ? "answerExtra" : "answer";
  if (hintTier >= 1) return extra ? "hintExtra" : "hint";
  return extra ? "extra" : "perfect";
}

export function totalStars(best) {
  return LEVELS.reduce((sum, { id }) => sum + savedStars(best, id), 0);
}

export function answerVisible(best) {
  return best >= 3;
}

export const VERSION = "0.3.0";

const levelSpecs = [
  { id:1, chapter:1, kind:"solve", scramble:["U"] },
  { id:2, chapter:1, kind:"solve", scramble:["R'"] },
  { id:11, chapter:1, kind:"solve", scramble:["U","D"] },
  { id:3, chapter:1, kind:"solve", scramble:["U","R"] },
  { id:12, chapter:1, kind:"solve", scramble:["U","R'"] },
  { id:13, chapter:2, kind:"solve", scramble:["M"] },
  { id:14, chapter:2, kind:"solve", scramble:["U","E"] },
  { id:5, chapter:2, kind:"solve", scramble:["M","U"] },
  { id:15, chapter:2, kind:"solve", clue:["U","R","M"], scramble:["R'","M'","U"] },
  { id:16, chapter:2, kind:"solve", clue:["U","R","M"], scramble:["M'","U'","R'"] },
  { id:4, chapter:3, kind:"pattern", patternName:{en:"Stripe",ja:"しま"}, goalSequence:["M","M"], answer:["M","M"] },
  { id:17, chapter:3, kind:"pattern", patternName:{en:"Three-colour Stripes",ja:"三色のしま"}, goalSequence:["L'","R'"], answer:["L'","R'"] },
  { id:18, chapter:3, kind:"pattern", patternName:{en:"Stripes & Checks",ja:"しまと\u200Bチェック"}, startSequence:["M","M"], goalSequence:["M","M","E","E"], answer:["E","E"] },
  { id:8, chapter:3, kind:"pattern", patternName:{en:"Stripes & Checks",ja:"しまと\u200Bチェック"}, goalSequence:["M","M","E","E"], answer:["M","M","E","E"] },
  { id:19, chapter:3, kind:"solve", startSequence:["M","M","E","E"], goalSequence:[], answer:["E'","E'","M'","M'"] },
  { id:20, chapter:4, kind:"solve", clue:["U","R"], scramble:["R'","U","R'"] },
  { id:21, chapter:4, kind:"solve", clue:["U","D","R"], scramble:["R","U","D"] },
  { id:22, chapter:4, kind:"solve", clue:["U","R","F"], scramble:["U","R'","F'"] },
  { id:6, chapter:4, kind:"solve", challenge:true, scramble:["U","R'","F"] },
  { id:7, chapter:4, kind:"solve", challenge:true, scramble:["M","E","R"] },
  { id:23, chapter:5, kind:"solve", clue:["U","D","R"], scramble:["R","R","U'","D'"] },
  { id:24, chapter:5, kind:"solve", clue:["U","R"], scramble:["R'","U","R","U"] },
  { id:25, chapter:5, kind:"pattern", patternName:{en:"Checkerboard",ja:"チェック"}, startSequence:["M","M"], goalSequence:["M","M","E","E","S","S"], answer:["E","E","S","S"] },
  { id:9, chapter:5, kind:"solve", challenge:true, scramble:["M","U","S'","R","E"] },
  { id:10, chapter:5, kind:"pattern", patternName:{en:"Checkerboard",ja:"チェック"}, bonus:true, goalSequence:["M","M","E","E","S","S"], answer:["M","M","E","E","S","S"] },
];

export const LEVELS = Object.freeze(levelSpecs.map((spec) => {
  const startSequence = spec.startSequence || (spec.kind === "solve" ? spec.scramble : []);
  const goalSequence = spec.goalSequence || [];
  const answer = spec.answer || [...spec.scramble].reverse().map(inverse);
  const scramble = spec.scramble || (spec.kind === "pattern" && startSequence.length === 0 ? goalSequence : startSequence);
  const start = applyMoves(SOLVED, startSequence);
  const target = applyMoves(SOLVED, goalSequence);
  return Object.freeze({
    ...spec,
    scramble:Object.freeze([...scramble]),
    startSequence:Object.freeze([...startSequence]),
    goalSequence:Object.freeze([...goalSequence]),
    answer:Object.freeze([...answer]),
    clue:spec.clue ? Object.freeze([...spec.clue]) : undefined,
    par:answer.length,
    start:Object.freeze(start),
    target:Object.freeze(target),
  });
}));

export function levelNumber(id) {
  const index = LEVELS.findIndex((level) => level.id === id);
  return index < 0 ? null : index + 1;
}

export const FREE_MIXES = Object.freeze([
  { key: "easy", turns: 3, hints: true },
  { key: "normal", turns: 5, hints: true },
  { key: "hard", turns: 8, hints: true },
  { key: "full", turns: 40, hints: false },
].map((mix) => Object.freeze(mix)));

const FREE_AXIS = Object.freeze({ U:"y", D:"y", E:"y", R:"x", L:"x", M:"x", F:"z", B:"z", S:"z" });
export const FREE_FALLBACKS = Object.freeze({
  normal: Object.freeze(["F", "E", "R'", "F'", "M'"]),
  hard: Object.freeze(["E", "F'", "U", "R", "D", "B", "R'", "E"]),
  full: Object.freeze(["S'", "R", "U", "S", "D", "F", "M'", "S'", "U'", "R'", "E'", "S'", "R'", "U", "R", "S'", "M'", "F'", "E'", "F", "U", "L'", "D'", "R", "S", "U'", "R", "F", "M'", "E", "M'", "F'", "D'", "M'", "E", "F", "U'", "F'", "E", "L"]),
});

function freeScramble(turns, random) {
  const scramble = [];
  while (scramble.length < turns) {
    const previousAxis = FREE_AXIS[scramble.at(-1)?.[0]];
    const choices = previousAxis ? MOVES.filter((move) => FREE_AXIS[move[0]] !== previousAxis) : MOVES;
    scramble.push(choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))]);
  }
  return scramble;
}

export function createFreePuzzle(key, random = Math.random) {
  const mix = FREE_MIXES.find((item) => item.key === key);
  if (!mix) throw new Error(`Unknown free mix: ${key}`);
  if (typeof random !== "function") throw new Error("random must be a function");

  let scramble = null;
  for (let attempt = 0; attempt < 160; attempt += 1) {
    const candidate = freeScramble(mix.turns, random);
    const start = applyMoves(SOLVED, candidate);
    if (mix.turns === 3 || (mix.turns < 40 && optimalDistance(start, SOLVED, 8) === mix.turns) || (mix.turns === 40 && optimalDistance(start, SOLVED, 8) === null)) {
      scramble = candidate;
      break;
    }
  }
  if (!scramble) scramble = [...FREE_FALLBACKS[key]];
  const start = Object.freeze(applyMoves(SOLVED, scramble));
  return Object.freeze({
    id: `free-${key}`,
    mode: "free",
    mix: key,
    hints: mix.hints,
    kind: "solve",
    scramble: Object.freeze([...scramble]),
    par: null,
    start,
    target: SOLVED,
  });
}

export function variantOf(level, k) {
  if (!Number.isInteger(k) || k < 0 || k >= ROTATIONS.length) throw new Error("Variant index must be from 0 to 23");
  const rotation = ROTATIONS[k];
  const scramble = level.scramble.map((move) => rotateMove(move, rotation));
  const startSequence = level.startSequence?.map((move) => rotateMove(move, rotation));
  const goalSequence = level.goalSequence?.map((move) => rotateMove(move, rotation));
  const answer = solutionFor(level).map((move) => rotateMove(move, rotation));
  const clue = level.clue?.map((layer) => rotateMove(layer, rotation)[0]);
  return Object.freeze({
    ...level,
    variant: k,
    scramble: Object.freeze(scramble),
    startSequence: startSequence ? Object.freeze(startSequence) : undefined,
    goalSequence: goalSequence ? Object.freeze(goalSequence) : undefined,
    answer: Object.freeze(answer),
    clue: clue ? Object.freeze(clue) : undefined,
    start: Object.freeze(rotateState(level.start, rotation)),
    target: Object.freeze(rotateState(level.target, rotation)),
  });
}

export function solutionFor(level) {
  if (level.answer) return [...level.answer];
  return level.kind === "solve"
    ? [...level.scramble].reverse().map(inverse)
    : [...level.scramble];
}

export function createGame(level) {
  let state = [...level.start];
  let movesUsed = 0;
  let undoCount = 0;
  let hintTier = 0;
  const undoStack = [];
  const history = [];
  return {
    get state() { return [...state]; },
    get movesUsed() { return movesUsed; },
    get history() { return [...history]; },
    get undoCount() { return undoCount; },
    get hintTier() { return hintTier; },
    get starCap() { return hintTier >= 3 ? 1 : hintTier > 0 ? 2 : 3; },
    get canUndo() { return undoStack.length > 0; },
    get undoMove() { return undoStack.length ? inverse(undoStack[undoStack.length - 1]) : null; },
    get hasUnmarkedTurn() {
      return Boolean(level.clue?.length) && reduceTurnHistory(undoStack).some((move) => !level.clue.includes(move[0]));
    },
    turn(move) {
      state = applyMove(state, move);
      undoStack.push(move);
      history.push(move);
      movesUsed += 1;
      return [...state];
    },
    undo() {
      const previous = undoStack.pop();
      if (!previous) return false;
      const undoMove = inverse(previous);
      state = applyMove(state, undoMove);
      history.push(undoMove);
      movesUsed += 1;
      undoCount += 1;
      return undoMove;
    },
    useHint(tier) {
      if (![1, 2, 3].includes(tier)) throw new Error("Hint tier must be 1, 2, or 3");
      hintTier = Math.max(hintTier, tier);
      return hintTier;
    },
    isSolved() { return isSolved(state, level.target); },
  };
}

const TURN_AXIS = Object.freeze({ U:"y", D:"y", E:"y", R:"x", L:"x", M:"x", F:"z", B:"z", S:"z" });

export function reduceTurnHistory(history) {
  let reduced = [...history];
  while (true) {
    const next = [];
    for (let start = 0; start < reduced.length;) {
      const axis = TURN_AXIS[reduced[start][0]];
      let end = start;
      const totals = new Map();
      const order = [];
      while (end < reduced.length && TURN_AXIS[reduced[end][0]] === axis) {
        const layer = reduced[end][0];
        if (!totals.has(layer)) order.push(layer);
        totals.set(layer, (totals.get(layer) || 0) + (reduced[end].endsWith("'") ? -1 : 1));
        end += 1;
      }
      for (const layer of order) {
        const turns = ((totals.get(layer) % 4) + 4) % 4;
        if (turns === 1) next.push(layer);
        if (turns === 2) next.push(layer, layer);
        if (turns === 3) next.push(`${layer}'`);
      }
      start = end;
    }
    if (next.length === reduced.length && next.every((move, index) => move === reduced[index])) return next;
    reduced = next;
  }
}

function stateKey(state) {
  return state.join("");
}

const CENTER_INDICES = FACE_NAMES.map((_, index) => index * 9 + 4);
const canonicalRotationByCenters = new Map();
for (const oriented of ROTATIONS.map((rotation) => rotateState(SOLVED, rotation))) {
  const centerKey = CENTER_INDICES.map((index) => oriented[index]).join("");
  const rotation = ROTATIONS.find((candidate) => {
    const restored = rotateState(oriented, candidate);
    return CENTER_INDICES.every((index) => restored[index] === SOLVED[index]);
  });
  canonicalRotationByCenters.set(centerKey, rotation);
}

function canonicalState(state) {
  const centerKey = CENTER_INDICES.map((index) => state[index]).join("");
  const rotation = canonicalRotationByCenters.get(centerKey);
  if (!rotation) throw new Error("State has an invalid centre orientation");
  const canonical = rotateState(state, rotation);
  return { state: canonical, key: stateKey(canonical), rotation };
}

const inverseMoveRotation = ROTATIONS.map((rotation) => Object.fromEntries(
  MOVES.map((move) => [rotateMove(move, rotation), move]),
));

const NORMALIZATION_ROTATION = new Map(MOVES.map((move) => [move, canonicalState(applyMove(SOLVED, move)).rotation]));
const CANONICAL_MOVE_PERMUTATIONS = new Map(MOVES.map((move) => {
  const movePermutation = PERMUTATIONS.get(move);
  const normalization = NORMALIZATION_ROTATION.get(move).permutation;
  const combined = movePermutation.map((middle) => normalization[middle]);
  return [move, combined];
}));

function applyCanonicalMove(state, move) {
  const next = Array(54);
  const permutation = CANONICAL_MOVE_PERMUTATIONS.get(move);
  for (let source = 0; source < 54; source += 1) next[permutation[source]] = state[source];
  return next;
}

const rotationByPermutation = new Map(ROTATIONS.map((rotation) => [rotation.permutation.join(","), rotation]));
const ROTATION_COMPOSITION = ROTATIONS.map((first) => ROTATIONS.map((second) => {
  const combined = first.permutation.map((middle) => second.permutation[middle]);
  return rotationByPermutation.get(combined.join(","));
}));
const IDENTITY_ROTATION = ROTATIONS.find((rotation) => rotation.permutation.every((destination, source) => destination === source));

function materializeCanonicalPath(path) {
  let frame = IDENTITY_ROTATION;
  return path.map((canonicalMove) => {
    const physicalMove = inverseMoveRotation[frame.index][canonicalMove];
    frame = ROTATION_COMPOSITION[frame.index][NORMALIZATION_ROTATION.get(canonicalMove).index];
    return physicalMove;
  });
}

const backwardHintCache = new Map();
const exactHintCache = new Map();

const PARALLEL_LAYER_ORDER = Object.freeze({ U:0, D:1, E:2, R:0, L:1, M:2, F:0, B:1, S:2 });
const PARALLEL_LAYER_GROUP = Object.freeze({ U:"y", D:"y", E:"y", R:"x", L:"x", M:"x", F:"z", B:"z", S:"z" });

function prunesMoveOrder(last, move) {
  if (!last || last[0] === move[0]) return false;
  return PARALLEL_LAYER_GROUP[last[0]] === PARALLEL_LAYER_GROUP[move[0]]
    && PARALLEL_LAYER_ORDER[last[0]] > PARALLEL_LAYER_ORDER[move[0]];
}

function outOfTime(deadline) {
  return performance.now() >= deadline;
}

function backwardDistances(target, deadline = Infinity) {
  const targetCanonical = canonicalState(target);
  if (backwardHintCache.has(targetCanonical.key)) return backwardHintCache.get(targetCanonical.key);
  const began = performance.now();
  const distances = new Map([[targetCanonical.key, 0]]);
  let frontier = [{ state: targetCanonical.state, last: null, run: 0 }];
  for (let depth = 1; depth <= 4; depth += 1) {
    const nextFrontier = [];
    for (const record of frontier) {
      for (const move of MOVES) {
        if (outOfTime(deadline)) return null;
        if (record.last && move === inverse(record.last)) continue;
        if (record.run >= 2 && move === record.last) continue;
        if (prunesMoveOrder(record.last, move)) continue;
        const nextState = applyCanonicalMove(record.state, move);
        const nextKey = stateKey(nextState);
        if (distances.has(nextKey)) continue;
        distances.set(nextKey, depth);
        nextFrontier.push({ state: nextState, last: move, run: move === record.last ? record.run + 1 : 1 });
      }
    }
    frontier = nextFrontier;
  }
  const result = { distances, targetKey: targetCanonical.key, buildMs: performance.now() - began };
  backwardHintCache.set(targetCanonical.key, result);
  return result;
}

function shortestPathWithinEight(start, target, deadline = Infinity) {
  if (outOfTime(deadline)) return { path: null, timedOut: true };
  const canonicalStart = canonicalState(start);
  const backward = backwardDistances(target, deadline);
  if (!backward) return { path: null, timedOut: true };
  if (outOfTime(deadline)) return { path: null, timedOut: true };
  const cacheKey = `${canonicalStart.key}|${backward.targetKey}`;
  if (exactHintCache.has(cacheKey)) {
    const canonicalPath = exactHintCache.get(cacheKey);
    if (canonicalPath === null) return { path: null, timedOut: false };
    const unrotate = inverseMoveRotation[canonicalStart.rotation.index];
    return { path: canonicalPath.map((move) => unrotate[move]), timedOut: false };
  }

  const records = new Map([[canonicalStart.key, { parent: null, move: null, depth: 0, last: null, run: 0 }]]);
  let frontier = [{ key:canonicalStart.key, state:canonicalStart.state }];
  let best = null;
  for (let depth = 0; depth <= 4 && frontier.length; depth += 1) {
    for (const { key:keyValue } of frontier) {
      const back = backward.distances.get(keyValue);
      if (back !== undefined && (!best || depth + back < best.total)) best = { key: keyValue, total: depth + back };
    }
    if (best && depth + 1 >= best.total) break;
    if (depth === 4) break;
    const nextFrontier = [];
    for (const { key:keyValue, state:recordState } of frontier) {
      const record = records.get(keyValue);
      for (const move of MOVES) {
        if (outOfTime(deadline)) return { path: null, timedOut: true };
        if (record.last && move === inverse(record.last)) continue;
        if (record.run >= 2 && move === record.last) continue;
        if (prunesMoveOrder(record.last, move)) continue;
        const nextState = applyCanonicalMove(recordState, move);
        const nextKey = stateKey(nextState);
        if (records.has(nextKey)) continue;
        records.set(nextKey, { parent: keyValue, move, depth: depth + 1, last: move, run: move === record.last ? record.run + 1 : 1 });
        nextFrontier.push({ key:nextKey, state:nextState });
      }
    }
    frontier = nextFrontier;
  }
  if (!best || best.total > 8) {
    exactHintCache.set(cacheKey, null);
    return { path: null, timedOut: false };
  }

  const firstHalf = [];
  let cursor = best.key;
  while (records.get(cursor).parent !== null) {
    const record = records.get(cursor);
    firstHalf.push(record.move);
    cursor = record.parent;
  }
  firstHalf.reverse();
  const secondHalf = [];
  let state = firstHalf.reduce((current, move) => applyCanonicalMove(current, move), canonicalStart.state);
  let remaining = backward.distances.get(best.key);
  while (remaining > 0) {
    if (outOfTime(deadline)) return { path: null, timedOut: true };
    let found = false;
    for (const move of MOVES) {
      const nextState = applyCanonicalMove(state, move);
      const nextKey = stateKey(nextState);
      if (backward.distances.get(nextKey) !== remaining - 1) continue;
      secondHalf.push(move);
      state = nextState;
      remaining -= 1;
      found = true;
      break;
    }
    if (!found) throw new Error("Could not reconstruct hint path");
  }
  const canonicalPath = materializeCanonicalPath([...firstHalf, ...secondHalf]);
  exactHintCache.set(cacheKey, canonicalPath);
  const unrotate = inverseMoveRotation[canonicalStart.rotation.index];
  return { path: canonicalPath.map((move) => unrotate[move]), timedOut: false };
}

export function prepareHintTarget(target, options = {}) {
  const budget = Number.isFinite(options.timeBudgetMs) ? Math.max(0, options.timeBudgetMs) : Infinity;
  const canonical = canonicalState(target);
  const cached = backwardHintCache.has(canonical.key);
  const table = backwardDistances(target, performance.now() + budget);
  return table
    ? { cached, timedOut: false, states: table.distances.size, buildMs: cached ? 0 : table.buildMs }
    : { cached: false, timedOut: true, states: 0, buildMs: null };
}

function simplifyMoves(moves) {
  let result = [...moves];
  let changed = true;
  while (changed) {
    changed = false;
    const next = [];
    for (let index = 0; index < result.length;) {
      if (index + 1 < result.length && result[index + 1] === inverse(result[index])) {
        index += 2;
        changed = true;
      } else if (index + 3 < result.length && result.slice(index, index + 4).every((move) => move === result[index])) {
        index += 4;
        changed = true;
      } else {
        next.push(result[index]);
        index += 1;
      }
    }
    result = next;
  }
  return result;
}

export function hintFor(state, level, options = {}) {
  const sourceKey = stateKey(state);
  if (isSolved(state, level.target)) return { path: [], move: null, layer: null, distance: 0, exact: true, stateKey: sourceKey };
  const budget = Number.isFinite(options.timeBudgetMs) ? Math.max(0, options.timeBudgetMs) : 1500;
  const deadline = performance.now() + budget;
  const exactPath = shortestPathWithinEight(state, level.target, deadline).path;
  const exact = exactPath !== null;
  const history = options.history || [];
  const path = exact ? exactPath : simplifyMoves([
    ...[...history].reverse().map(inverse),
    ...solutionFor(level),
  ]);
  return {
    path,
    move: path[0] || null,
    layer: path[0]?.[0] || null,
    distance: path.length,
    exact,
    stateKey: sourceKey,
  };
}

export function judgeHintedMove(before, after, level, options = {}) {
  if (!before || !after || !level?.target) return "unknown";
  const budget = Number.isFinite(options.timeBudgetMs) ? Math.max(0, options.timeBudgetMs) : 1500;
  if (budget <= 1) return "unknown";
  const deadline = performance.now() + budget;
  if (options.beforeStateKey !== undefined && options.beforeStateKey !== stateKey(before)) return "unknown";
  const beforeResult = shortestPathWithinEight(before, level.target, deadline);
  if (beforeResult.timedOut) return "unknown";
  if (beforeResult.path === null) {
    if (level.mode !== "free") return "unknown";
    const afterResult = shortestPathWithinEight(after, level.target, deadline);
    return !afterResult.timedOut && afterResult.path !== null ? "right" : "unknown";
  }
  const beforeDistance = beforeResult.path.length;
  if (beforeDistance <= 0 || beforeDistance > 8) return "unknown";
  const afterResult = shortestPathWithinEight(after, level.target, deadline);
  if (afterResult.timedOut) return "unknown";
  if (afterResult.path === null) return "wrong";
  return afterResult.path.length < beforeDistance ? "right" : "wrong";
}

const distanceCache = new Map();

export function optimalDistance(start, target, maxDepth = 7) {
  const canonicalStart = ROTATIONS.map((rotation) => stateKey(rotateState(start, rotation))).sort()[0];
  const canonicalTarget = ROTATIONS.map((rotation) => stateKey(rotateState(target, rotation))).sort()[0];
  const cacheKey = `${canonicalStart}|${canonicalTarget}|${maxDepth}`;
  if (distanceCache.has(cacheKey)) return distanceCache.get(cacheKey);
  if (maxDepth <= 8) {
    const result = shortestPathWithinEight(start, target);
    const distance = result.path !== null && result.path.length <= maxDepth ? result.path.length : null;
    distanceCache.set(cacheKey, distance);
    return distance;
  }
  const targets = orientationKeys(target);
  if (targets.has(stateKey(start))) {
    distanceCache.set(cacheKey, 0);
    return 0;
  }
  let frontier = [[...start]];
  const seen = new Set([stateKey(start)]);
  for (let depth = 1; depth <= maxDepth; depth += 1) {
    const nextFrontier = [];
    for (const state of frontier) {
      for (const move of MOVES) {
        const next = applyMove(state, move);
        const nextKey = stateKey(next);
        if (seen.has(nextKey)) continue;
        if (targets.has(nextKey)) {
          distanceCache.set(cacheKey, depth);
          return depth;
        }
        seen.add(nextKey);
        nextFrontier.push(next);
      }
    }
    frontier = nextFrontier;
  }
  distanceCache.set(cacheKey, null);
  return null;
}

export function optimalSolutions(start, target, distance) {
  const targets = orientationKeys(target);
  if (distance === 0) return targets.has(stateKey(start)) ? [[]] : [];
  const solutions = [];
  function visit(state, depth, lastMove, path) {
    if (depth === distance) {
      if (targets.has(stateKey(state))) solutions.push([...path]);
      return;
    }
    for (const move of MOVES) {
      if (lastMove && move === inverse(lastMove)) continue;
      path.push(move);
      visit(applyMove(state, move), depth + 1, move, path);
      path.pop();
    }
  }
  visit([...start], 0, null, []);
  return solutions;
}

export function countOptimalSolutions(start, target, distance) {
  return optimalSolutions(start, target, distance).length;
}

export function faceletGeometry(index) {
  const facelet = FACELETS[index];
  return facelet ? { ...facelet, position: [...facelet.position], normal: [...facelet.normal] } : null;
}
