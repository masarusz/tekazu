import { createHash } from "node:crypto";
import { availableParallelism } from "node:os";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import {
  LEVELS,
  MOVES,
  ROTATIONS,
  SOLVED,
  applyMove,
  applyMoves,
  faceletGeometry,
  inverse,
  isSolved,
  matchingFacelets,
  optimalDistance,
  optimalSolutions,
  rotateState,
} from "../js/cube-core.js";
import { solveAll } from "./solve-all.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const NOTES = resolve(HERE, "../../notes");
const WEB_ROOT = resolve(HERE, "..");
const LAYERS = ["U", "D", "R", "L", "F", "B", "M", "E", "S"];
const AXIS = { U:"y", D:"y", E:"y", R:"x", L:"x", M:"x", F:"z", B:"z", S:"z" };
const VISIBLE = new Set(["U", "F", "R", "M", "E", "S"]);
const keyOf = (state) => state.join("");
const seqKey = (moves) => moves.join(" ");
const printable = (moves) => moves.map((move) => move.replace("'", "′")).join(" ");

function mulberry32(seed) {
  return () => {
    let value = seed += 0x6D2B79F5;
    value = Math.imul(value ^ value >>> 15, value | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

function combinations(items, size, start = 0, chosen = [], result = []) {
  if (chosen.length === size) { result.push([...chosen]); return result; }
  for (let index = start; index <= items.length - (size - chosen.length); index += 1) {
    chosen.push(items[index]);
    combinations(items, size, index + 1, chosen, result);
    chosen.pop();
  }
  return result;
}

const geometry = Array.from({ length:54 }, (_, index) => faceletGeometry(index));
const geometryIndex = new Map(geometry.map(({ position, normal }, index) => [
  `${position.join(",")}|${normal.join(",")}`, index,
]));
const mirrorPermutation = geometry.map(({ position, normal }) => geometryIndex.get(
  `${[-position[0], position[1], position[2]].join(",")}|${[-normal[0], normal[1], normal[2]].join(",")}`,
));

function mirrorState(state) {
  const result = Array(54);
  mirrorPermutation.forEach((destination, source) => { result[destination] = state[source]; });
  return result;
}

function normalizeColours(states) {
  const names = new Map();
  let next = 0;
  return states.flatMap((state) => state.map((colour) => {
    if (!names.has(colour)) names.set(colour, String.fromCharCode(65 + next++));
    return names.get(colour);
  })).join("");
}

function canonicalPuzzle(start, target) {
  const keys = [];
  for (const reflected of [false, true]) {
    const a = reflected ? mirrorState(start) : start;
    const b = reflected ? mirrorState(target) : target;
    for (const rotation of ROTATIONS) keys.push(normalizeColours([
      rotateState(a, rotation), rotateState(b, rotation),
    ]));
  }
  return keys.sort()[0];
}

function symmetry(state) {
  const original = normalizeColours([state]);
  let count = 0;
  for (const reflected of [false, true]) {
    const source = reflected ? mirrorState(state) : state;
    for (const rotation of ROTATIONS) {
      if (normalizeColours([rotateState(source, rotation)]) === original) count += 1;
    }
  }
  return count;
}

function coloursPerFace(state) {
  return Array.from({ length:6 }, (_, face) => new Set(state.slice(face * 9, face * 9 + 9)).size);
}

function allFacesAlike(state) {
  const faceShapes = Array.from({ length:6 }, (_, face) => normalizeColours([state.slice(face * 9, face * 9 + 9)]));
  return faceShapes.every((shape) => shape === faceShapes[0]);
}

function net(state) {
  const face = (name) => {
    const index = "URFDLB".indexOf(name);
    return Array.from({ length:3 }, (_, row) => state.slice(index * 9 + row * 3, index * 9 + row * 3 + 3).join(" "));
  };
  const u=face("U"), r=face("R"), f=face("F"), d=face("D"), l=face("L"), b=face("B");
  return [
    ...u.map((row) => `      ${row}`),
    ...[0,1,2].map((row) => `${l[row]}   ${f[row]}   ${r[row]}   ${b[row]}`),
    ...d.map((row) => `      ${row}`),
  ].join("\n");
}

function candidate(type, start, target, sequence, clue = null, extra = {}) {
  return { type, start, target, sequence, clue, ...extra };
}

function workerLayerPools(index, count) {
  const sets = [2,3,4].flatMap((size) => combinations(LAYERS, size))
    .filter((set) => new Set(set.map((layer) => AXIS[layer])).size > 1)
    .filter((_, setIndex) => setIndex % count === index);
  const random = mulberry32(0xBADC0DE + index * 7919);
  const records = [];
  for (const clue of sets) {
    for (const length of [3,4,5]) {
      if (clue.length > length) continue;
      const choices = clue.flatMap((layer) => [layer, `${layer}'`]);
      const seen = new Set();
      for (let attempt = 0; attempt < 160 && seen.size < 36; attempt += 1) {
        const moves = [];
        while (moves.length < length) {
          const options = choices.filter((move) => !moves.length || move !== inverse(moves.at(-1)));
          moves.push(options[Math.floor(random() * options.length)]);
        }
        if (!clue.every((layer) => moves.some((move) => move[0] === layer))) continue;
        const key = seqKey(moves);
        if (seen.has(key)) continue;
        seen.add(key);
        records.push({ clue, length, sequence:moves, start:applyMoves(SOLVED, moves) });
      }
    }
  }
  return records;
}

const patternActions = [
  ...["M","E","S"].flatMap((layer) => [
    { layer, cost:1, moves:[layer] }, { layer, cost:1, moves:[`${layer}'`] }, { layer, cost:2, moves:[layer,layer] },
  ]),
  ...["U","D","R","L","F","B"].map((layer) => ({ layer, cost:2, moves:[layer,layer] })),
];

function workerPatterns() {
  const best = new Map([[keyOf(SOLVED), { state:[...SOLVED], sequence:[], last:null, cost:0 }]]);
  let frontier = [{ state:[...SOLVED], sequence:[], last:null, cost:0 }];
  const output = [];
  for (let cursor = 0; cursor < frontier.length; cursor += 1) {
    const record = frontier[cursor];
    for (const action of patternActions) {
      if (record.last === action.layer) continue;
      const cost = record.cost + action.cost;
      if (cost > 6) continue;
      const state = applyMoves(record.state, action.moves);
      const key = keyOf(state);
      if (best.has(key) && best.get(key).cost <= cost) continue;
      const next = { state, sequence:[...record.sequence, ...action.moves], last:action.layer, cost };
      best.set(key, next);
      frontier.push(next);
      if (cost >= 2) output.push(next);
    }
  }
  return output;
}

async function workerMain() {
  const result = workerData.kind === "patterns"
    ? workerPatterns()
    : workerLayerPools(workerData.index, workerData.count);
  parentPort.postMessage(result);
}

function runWorker(data) {
  return new Promise((accept, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData:data });
    worker.once("message", accept);
    worker.once("error", reject);
    worker.once("exit", (code) => { if (code) reject(new Error(`worker exited ${code}`)); });
  });
}

function bestReachableMatch(state, target, moves, depth, last, memo, matchMemo) {
  const key = `${keyOf(state)}|${depth}|${last || ""}`;
  if (memo.has(key)) return memo.get(key);
  const stateKey = keyOf(state);
  let best = matchMemo.get(stateKey);
  if (best === undefined) {
    best = matchingFacelets(state, target);
    matchMemo.set(stateKey, best);
  }
  if (depth > 0) for (const move of moves) {
    if (last && move === inverse(last)) continue;
    best = Math.max(best, bestReachableMatch(applyMove(state, move), target, moves, depth - 1, move, memo, matchMemo));
  }
  memo.set(key, best);
  return best;
}

function botLookahead(start, target, clue) {
  const moves = (clue || LAYERS).flatMap((layer) => [layer, `${layer}'`]);
  for (let lookahead = 1; lookahead <= 4; lookahead += 1) {
    let state = [...start];
    const memo = new Map(), matchMemo = new Map();
    for (let turn = 0; turn <= 12; turn += 1) {
      if (isSolved(state, target)) return lookahead;
      if (turn === 12) break;
      let choice = moves[0], score = -1;
      for (const move of moves) {
        const next = applyMove(state, move);
        const value = bestReachableMatch(next, target, moves, lookahead - 1, move, memo, matchMemo);
        if (value > score) { score = value; choice = move; }
      }
      state = applyMove(state, choice);
    }
  }
  return "no";
}

function measure(item, knownDistance = null, includeBot = false) {
  const turns = knownDistance ?? optimalDistance(item.start, item.target, 6);
  if (turns === null) return null;
  const answers = solveAll(item.start, item.target, turns);
  const choices = item.clue ? item.clue.length * 2 : 18;
  const progressive = answers.some((answer) => {
    let state = [...item.start], previous = matchingFacelets(state, item.target);
    for (const move of answer) {
      state = applyMove(state, move);
      const current = matchingFacelets(state, item.target);
      if (current <= previous) return false;
      previous = current;
    }
    return true;
  });
  const result = {
    ...item,
    id:createHash("sha1").update(canonicalPuzzle(item.start, item.target)).digest("hex").slice(0,10),
    turns,
    optimalSolutions:answers.length,
    answers:answers.slice(0,8).map(printable),
    differentFirstTurns:new Set(answers.map((answer) => answer[0])).size,
    choices,
    paths:choices ** turns / answers.length,
    matchingAtStart:matchingFacelets(item.start, item.target),
    progressive,
    visibleClueLayers:item.clue ? item.clue.filter((layer) => VISIBLE.has(layer)) : [],
    botLookahead:includeBot ? botLookahead(item.start, item.target, item.clue) : null,
  };
  if (["C","D","E"].includes(item.type)) {
    result.startNet = net(item.start);
    result.goalNet = net(item.target);
  }
  return result;
}

function serializable(item) {
  const copy = { ...item };
  delete copy.start;
  delete copy.target;
  copy.sequence = printable(copy.sequence || []);
  copy.paths = Number(copy.paths.toFixed(2));
  return copy;
}

function addUnique(list, item, used, limit = 15) {
  if (!item || list.length >= limit) return false;
  const key = canonicalPuzzle(item.start, item.target);
  if (used.has(key)) return false;
  used.add(key);
  list.push(item);
  return true;
}

function proof() {
  let existing = 0;
  for (const level of LEVELS.filter(({ id }) => id <= 9)) {
    const fast = solveAll(level.start, level.target, level.par).map(seqKey).sort();
    const slow = optimalSolutions(level.start, level.target, level.par).map(seqKey).sort();
    if (JSON.stringify(fast) !== JSON.stringify(slow)) throw new Error(`solver proof failed for L${level.id}`);
    existing += 1;
  }
  const random = mulberry32(0x50300F);
  for (let sample = 0; sample < 50; sample += 1) {
    const length = 1 + Math.floor(random() * 4);
    const sequence = [];
    while (sequence.length < length) {
      const move = MOVES[Math.floor(random() * MOVES.length)];
      if (!sequence.length || move !== inverse(sequence.at(-1))) sequence.push(move);
    }
    const start = applyMoves(SOLVED, sequence);
    const distance = optimalDistance(start, SOLVED, 4);
    const fast = solveAll(start, SOLVED, distance).map(seqKey).sort();
    const slow = optimalSolutions(start, SOLVED, distance).map(seqKey).sort();
    if (JSON.stringify(fast) !== JSON.stringify(slow)) throw new Error(`solver proof failed for random sample ${sample + 1}`);
  }
  const level10 = LEVELS.find(({ id }) => id === 10);
  const l10 = solveAll(level10.start, level10.target, level10.par).length;
  if (l10 !== 120) throw new Error(`L10 has ${l10} answers, expected 120`);
  return { existingLevels:`${existing}/9 equal count and set`, randomPuzzles:"50/50 equal count and set", level10:l10 };
}

function markdown(report) {
  const lines = [
    "# Tekazu v0.3 candidate levels", "",
    `Generated in ${(report.runTimeMs / 1000).toFixed(1)} s with seed ${report.seed}.`, "",
    "## Solver proof", "",
    `- L1–L9: ${report.proof.existingLevels}`,
    `- Random 1–4 turn puzzles: ${report.proof.randomPuzzles}`,
    `- L10: ${report.proof.level10} shortest answers`, "",
  ];
  for (const [chapter, items] of Object.entries(report.chapters)) {
    lines.push(`## ${chapter} (${items.length})`, "");
    for (const item of items) {
      const clue = item.clue?.length ? `; clue ${item.clue.join(" ")}` : "";
      lines.push(`### ${item.id} — ${item.type}, ${item.turns} turns${clue}`, "");
      lines.push(`Sequence: ${item.sequence || "—"}`);
      lines.push(`Answers: ${item.optimalSolutions}; first turns: ${item.differentFirstTurns}; choices: ${item.choices}; paths: ${item.paths}`);
      lines.push(`Start matches: ${item.matchingAtStart}; progressive: ${item.progressive ? "yes" : "no"}; bot look-ahead: ${item.botLookahead}`);
      if (item.symmetry !== undefined) lines.push(`Symmetry: ${item.symmetry}/48; colours/face: ${item.coloursPerFace.join(", ")}; all faces alike: ${item.allFacesAlike ? "yes" : "no"}`);
      if (item.inverseAlsoPresent) lines.push("Inverse scramble is also present in the candidate set.");
      lines.push(`Shortest answers (up to 8): ${item.answers.join(" / ")}`);
      if (item.startNet) lines.push("", "Start:", "```text", item.startNet, "```", "", "Goal:", "```text", item.goalNet, "```");
      lines.push("");
    }
  }
  lines.push("## Notes", "", ...report.notes.map((note) => `- ${note}`), "");
  return lines.join("\n");
}

async function main() {
  const began = performance.now();
  const includeV03 = process.argv.includes("--include-v03");
  const outputArgument = process.argv.slice(2).find((argument) => !argument.startsWith("--"));
  const jsonPath = resolve(outputArgument || resolve(NOTES, "v0.3-candidates.json"));
  const mdPath = extname(jsonPath).toLowerCase() === ".json" ? `${jsonPath.slice(0,-5)}.md` : `${jsonPath}.md`;
  const allowedOutput = (path) => path.startsWith(`${NOTES}/`) || path.startsWith(`${WEB_ROOT}/`);
  if (!allowedOutput(jsonPath) || !allowedOutput(mdPath)) {
    throw new Error(`output must be inside ${NOTES} or ${WEB_ROOT}`);
  }

  const proofResult = proof();
  console.log("Solver proof passed; generating seeded pools...");
  const workerCount = Math.max(1, Math.min(4, availableParallelism()));
  const layerWorkers = Math.max(1, workerCount - 1);
  const tasks = Array.from({ length:layerWorkers }, (_, index) => runWorker({ kind:"layers", index, count:layerWorkers }));
  tasks.push(runWorker({ kind:"patterns" }));
  const workerResults = await Promise.all(tasks);
  const rawLayers = workerResults.slice(0,-1).flat();
  const rawPatterns = workerResults.at(-1);
  console.log(`Generated ${rawLayers.length} clue scrambles and ${rawPatterns.length} pattern records; verifying shortlist...`);

  const existingLevels = includeV03 ? LEVELS : LEVELS.filter(({ id }) => id <= 10);
  const existing = new Set(existingLevels.map((level) => canonicalPuzzle(level.start, level.target)));
  const seenA = new Set(existing), a = [];
  for (const first of MOVES) for (const second of [null, ...MOVES]) {
    if (second && second === inverse(first)) continue;
    const sequence = second ? [first,second] : [first];
    const start = applyMoves(SOLVED, sequence);
    if (optimalDistance(start, SOLVED, sequence.length) !== sequence.length) continue;
    const item = candidate("A", start, [...SOLVED], sequence);
    const key = canonicalPuzzle(item.start, item.target);
    if (seenA.has(key)) continue;
    seenA.add(key); a.push(item);
  }

  const layerPool = [];
  const seenB = new Set(existing);
  for (const raw of rawLayers) {
    const item = candidate("B", raw.start, [...SOLVED], raw.sequence, raw.clue);
    const key = canonicalPuzzle(item.start, item.target);
    if (seenB.has(key)) continue;
    seenB.add(key); layerPool.push(item);
  }

  // Verify a bounded, deterministic slice from every useful clue/length bucket.
  const verifiedB = [];
  const buckets = new Map();
  for (const item of layerPool) {
    const middle = item.clue.some((layer) => "MES".includes(layer));
    const key = `${item.sequence.length}|${item.clue.length}|${middle}`;
    const bucket = buckets.get(key) || [];
    if (bucket.length < 8) bucket.push(item);
    buckets.set(key, bucket);
  }
  for (const bucket of buckets.values()) for (const item of bucket) {
    const distance = optimalDistance(item.start, item.target, item.sequence.length);
    if (distance !== item.sequence.length) continue;
    const measured = measure(item, distance);
    if (measured && measured.answers.every((answer) => answer.split(" ").every((move) => item.clue.includes(move.replace("′", "").replace("'", ""))))) {
      // The displayed answer list is capped, so check the complete set as well.
      const complete = solveAll(item.start, item.target, distance);
      if (complete.every((answer) => answer.every((move) => item.clue.includes(move[0])))) verifiedB.push(measured);
    }
  }

  const rawPatternMap = new Map();
  for (const record of rawPatterns) {
    const item = candidate("C", [...SOLVED], record.state, record.sequence, null, {
      symmetry:symmetry(record.state), coloursPerFace:coloursPerFace(record.state), allFacesAlike:allFacesAlike(record.state),
    });
    const key = canonicalPuzzle(item.start, item.target);
    if (!existing.has(key) && !rawPatternMap.has(key)) rawPatternMap.set(key, item);
  }
  const patternRanked = [...rawPatternMap.values()].sort((x,y) => y.symmetry - x.symmetry || x.sequence.length - y.sequence.length || seqKey(x.sequence).localeCompare(seqKey(y.sequence)));
  const bestC = [];
  for (const item of patternRanked.slice(0,40)) {
    const distance = optimalDistance(item.start, item.target, Math.min(6, item.sequence.length));
    if (distance === null || distance < 2 || distance > 6) continue;
    const measured = measure(item, distance);
    if (measured.optimalSolutions >= 2) bestC.push(measured);
    if (bestC.length >= 12) break;
  }

  const todayPatterns = existingLevels.filter((level) => level.kind === "pattern").map((level) => ({
    name:`today-L${level.id}`, state:[...level.target], sequence:[...level.goalSequence], symmetry:symmetry(level.target),
    coloursPerFace:coloursPerFace(level.target), allFacesAlike:allFacesAlike(level.target),
  }));
  const patternGoals = [
    ...todayPatterns,
    ...bestC.map((item) => ({ name:`C-${item.id}`, state:item.target, sequence:item.sequence, symmetry:item.symmetry, coloursPerFace:item.coloursPerFace, allFacesAlike:item.allFacesAlike })),
  ];
  const dPool = patternGoals.map((pattern) => measure(candidate("D", pattern.state, [...SOLVED], [...pattern.sequence].reverse().map(inverse), null, {
    source:pattern.name, symmetry:pattern.symmetry, coloursPerFace:pattern.coloursPerFace, allFacesAlike:pattern.allFacesAlike,
  }), optimalDistance(pattern.state, SOLVED, 6))).filter(Boolean);

  const eRaw = [];
  for (const from of patternGoals) for (const to of patternGoals) {
    if (from === to) continue;
    const distance = optimalDistance(from.state, to.state, 6);
    if (distance >= 2 && distance <= 6) eRaw.push({ distance, item:candidate("E", from.state, to.state, [], null, { from:from.name, to:to.name }) });
  }
  eRaw.sort((x,y) => x.distance-y.distance || `${x.item.from}|${x.item.to}`.localeCompare(`${y.item.from}|${y.item.to}`));
  const ePool = eRaw.slice(0,25).map(({ item, distance }) => measure(item, distance));

  const measuredA = a.map((item) => measure(item, item.sequence.length));
  const chapters = { Ch1:[], Ch2:[], Ch3:[], Ch4:[], Ch5:[] };
  const used = new Set(existing);
  measuredA.filter((item) => item.turns <= 2 && item.paths <= 324).sort((x,y) => x.paths-y.paths).forEach((item) => addUnique(chapters.Ch1,item,used));
  measuredA.filter((item) => item.sequence.some((move) => "MES".includes(move[0])) && item.paths <= 324).forEach((item) => addUnique(chapters.Ch2,item,used));
  verifiedB.filter((item) => item.turns === 3 && item.clue.some((layer) => "MES".includes(layer)) && item.paths <= 512).sort((x,y) => x.paths-y.paths).forEach((item) => addUnique(chapters.Ch2,item,used));
  [...bestC.filter((item) => item.turns <= 4).sort((x,y) => y.symmetry-x.symmetry || x.paths-y.paths), ...dPool.filter((item) => item.turns <= 4), ...ePool.filter((item) => item.turns <= 4)].forEach((item) => addUnique(chapters.Ch3,item,used));
  verifiedB.filter((item) => item.turns === 3 && item.clue.some((layer) => "URFDLB".includes(layer))).sort((x,y) => Math.min(...[64,216,512].map((goal) => Math.abs(x.paths-goal))) - Math.min(...[64,216,512].map((goal) => Math.abs(y.paths-goal)))).forEach((item) => addUnique(chapters.Ch4,item,used));
  [...verifiedB.filter((item) => item.turns >= 4 && item.paths >= 256 && item.paths <= 1296), ...ePool.filter((item) => item.turns >= 4)].sort((x,y) => x.paths-y.paths).forEach((item) => addUnique(chapters.Ch5,item,used));

  const allChosen = Object.values(chapters).flat();
  console.log(`Selected ${allChosen.length} candidates; running look-ahead bot measurements...`);
  for (const item of allChosen) item.botLookahead = botLookahead(item.start, item.target, item.clue);
  const keys = new Set(allChosen.map((item) => canonicalPuzzle(item.start, item.target)));
  for (const item of allChosen) {
    if (!item.sequence?.length) continue;
    const inverseStart = applyMoves(SOLVED, [...item.sequence].reverse().map(inverse));
    item.inverseAlsoPresent = keys.has(canonicalPuzzle(inverseStart, SOLVED));
  }

  const runTimeMs = performance.now() - began;
  const report = {
    generatedAt:new Date().toISOString(), seed:"0xBADC0DE / 0x50300F", workers:workerCount,
    runTimeMs, proof:proofResult,
    generationCounts:{ A:a.length, BRaw:layerPool.length, BVerified:verifiedB.length, CRaw:rawPatternMap.size, CBest:bestC.length, D:dPool.length, ERaw:eRaw.length, EMeasured:ePool.length },
    chapterCounts:Object.fromEntries(Object.entries(chapters).map(([name,items]) => [name,items.length])),
    chapters:Object.fromEntries(Object.entries(chapters).map(([name,items]) => [name,items.map(serializable)])),
    notes:[
      "Whole-cube rotations, one reflection, and colour renaming are canonicalized together for deduplication.",
      "B generation is seeded and capped; exact distance and the complete shortest-answer set are verified for every listed clue puzzle.",
      "Pattern clarity still needs a person's judgement; symmetry and unfolded nets are aids, not a substitute.",
    ],
  };
  mkdirSync(dirname(jsonPath), { recursive:true });
  writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(mdPath, markdown(report));
  console.log(`Wrote ${jsonPath}`);
  console.log(`Wrote ${mdPath}`);
  console.log(`Runtime ${(runTimeMs/1000).toFixed(1)} s; chapters ${Object.entries(report.chapterCounts).map(([k,v]) => `${k}=${v}`).join(", ")}`);
  console.log(`Proof: L1–L9 and 50 random puzzles match; L10=${proofResult.level10}`);
}

if (isMainThread) main().catch((error) => { console.error(error.stack || error); process.exitCode = 1; });
else workerMain();
