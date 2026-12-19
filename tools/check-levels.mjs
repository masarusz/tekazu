import { createHash } from "node:crypto";
import {
  LEVELS, MOVES, ROTATIONS, SOLVED, VERSION, answerVisible, applyMove, applyMoves, createGame,
  hintFor, inverse, isSameState, isSolved, judgeHintedMove, matchingFacelets, optimalDistance,
  optimalSolutions, prepareHintTarget, rotateMove, rotateState, solutionFor, starsFor, variantOf,
} from "../js/cube-core.js";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };
const label = (move) => move.replace("'", "′");
const sequenceLabel = (moves) => moves.map(label).join(" ");
const stateKey = (state) => state.join("");
const FACE_MOVES = MOVES.filter((move) => "URFDLB".includes(move[0]));
const OLD_SPECS = [
  { id: 1, kind: "solve", scramble: ["U"] },
  { id: 2, kind: "solve", scramble: ["R'"] },
  { id: 3, kind: "solve", scramble: ["U", "R"] },
  { id: 4, kind: "solve", scramble: ["F'", "D"] },
  { id: 5, kind: "solve", scramble: ["U", "R'", "F"] },
  { id: 6, kind: "solve", scramble: ["D'", "L", "B'"] },
  { id: 7, kind: "pattern", scramble: ["U", "D'"] },
  { id: 8, kind: "solve", scramble: ["U", "R'", "F", "D'", "L"] },
];

function distanceWithMoves(start, target, moves, maxDepth = 7) {
  if (isSolved(start, target)) return 0;
  let frontier = [[...start]];
  const seen = new Set([stateKey(start)]);
  for (let depth = 1; depth <= maxDepth; depth += 1) {
    const nextFrontier = [];
    for (const state of frontier) {
      for (const move of moves) {
        const next = applyMove(state, move);
        const key = stateKey(next);
        if (seen.has(key)) continue;
        if (isSolved(next, target)) return depth;
        seen.add(key);
        nextFrontier.push(next);
      }
    }
    frontier = nextFrontier;
  }
  return null;
}

console.log(`Tekazu v${VERSION} release checker\n`);
console.log("MOVE SANITY");
for (const move of MOVES) {
  check(isSameState(applyMoves(SOLVED, [move, move, move, move]), SOLVED), `${move} four-turn identity failed`);
  check(isSameState(applyMoves(SOLVED, [move, inverse(move)]), SOLVED), `${move} inverse failed`);
}
const labelled = Array.from({ length: 54 }, (_, index) => String.fromCodePoint(0x100 + index));
const middleTurn = applyMove(labelled, "M");
const outerPair = applyMoves(labelled, ["R", "L'"]);
const mRotation = ROTATIONS.find((rotation) => isSameState(rotateState(outerPair, rotation), middleTurn));
check(Boolean(mRotation), "M direction is not equivalent to R L′ plus a whole-cube rotation");
check(isSolved(SOLVED), "SOLVED is not solved");
console.log(`  ${MOVES.length} moves: four turns and inverse pairs checked`);
console.log(`  M direction: R L′ plus whole-cube rotation V${mRotation?.index ?? "?"}`);
console.log("  Orientation-independent solved check: checked\n");

console.log("OLD VS NEW LEVELS");
console.log("  ID  Old par  New par  Old sequence       New sequence");
const oldResults = [];
for (let index = 0; index < LEVELS.length; index += 1) {
  const old = OLD_SPECS[index];
  const level = LEVELS[index];
  const oldStart = old?.kind === "solve" ? applyMoves(SOLVED, old.scramble) : [...SOLVED];
  const oldTarget = old?.kind === "solve" ? [...SOLVED] : old ? applyMoves(SOLVED, old.scramble) : [...SOLVED];
  const oldPar = old ? distanceWithMoves(oldStart, oldTarget, FACE_MOVES, 7) : null;
  oldResults.push({ old, oldPar });
  console.log(`  L${level.id}  ${String(oldPar ?? "—").padStart(7)}  ${String(level.par).padStart(7)}  ${(old ? sequenceLabel(old.scramble) : "—").padEnd(17)}  ${sequenceLabel(level.scramble)}`);
}

console.log("\nDEPTH-4 BACKWARD TABLES");
let tableBuilds=0,totalTableMs=0;
for(const level of LEVELS){
  const info=prepareHintTarget(level.target,{timeBudgetMs:5000});
  check(!info.timedOut,`L${level.id} depth-4 table timed out`);
  if(!info.cached){tableBuilds+=1;totalTableMs+=info.buildMs;console.log(`  L${level.id} target: ${info.states} states in ${info.buildMs.toFixed(1)} ms`)}
}
console.log(`  ${tableBuilds} target tables built in ${totalTableMs.toFixed(1)} ms total`);

console.log("\nLEVEL OPTIMALITY (18-turn metric, orientation-independent targets)");
console.log("  ID  Kind     Old  New  Optimal solutions  New optimal solution(s)");
const levelResults = [];
for (let index = 0; index < LEVELS.length; index += 1) {
  const level = LEVELS[index];
  const reference = solutionFor(level);
  check(isSolved(applyMoves(level.start, reference), level.target), `L${level.id} reference does not reach target`);
  const distance = optimalDistance(level.start, level.target, 7);
  const solutions = distance === null ? [] : optimalSolutions(level.start, level.target, distance);
  check(distance === level.par, `L${level.id} par ${level.par}, optimal ${distance}`);
  levelResults.push({ level, reference, distance, solutions });
  const solutionText = solutions.slice(0, 8).map(sequenceLabel).join(" / ") + (solutions.length > 8 ? " / …" : "");
  console.log(`  L${level.id}  ${level.kind.padEnd(7)}  ${String(oldResults[index].oldPar ?? "—").padStart(3)}  ${String(distance).padStart(3)}  ${String(solutions.length).padStart(17)}  ${solutionText}`);
}

console.log("\nTRIVIALLY EASY FIRST-MOVE CHECK");
console.log("  ID  Optimal first moves  Chance   Result");
for (const { level, solutions } of levelResults) {
  const firstMoves = new Set(solutions.map((solution) => solution[0]));
  const chance = firstMoves.size / MOVES.length * 100;
  const flagged = chance >= 50;
  check(!flagged, `L${level.id} is trivially easy: ${firstMoves.size}/18 first moves are optimal`);
  console.log(`  L${level.id}  ${`${firstMoves.size}/18`.padStart(19)}  ${`${chance.toFixed(1)}%`.padStart(6)}   ${flagged ? "FLAG" : "ok"}`);
}

console.log("\nSTAR RULE AND UNDO COST");
for (const { level, reference } of levelResults) {
  check(starsFor(level.par, level.par) === 3, `L${level.id} par score is not 3 stars`);
  const game = createGame(level);
  const wrong = MOVES.find((move) => move !== reference[0] && inverse(move) !== reference[0]);
  game.turn(wrong);
  game.undo();
  reference.forEach((move) => game.turn(move));
  check(game.isSolved(), `L${level.id} wrong+undo+solution did not solve`);
  check(game.movesUsed === level.par + 2, `L${level.id} undo count was ${game.movesUsed}`);
  check(starsFor(game.movesUsed, level.par) === 2, `L${level.id} undo play was not 2 stars`);
  check(game.undoCount === 1, `L${level.id} undoCount was ${game.undoCount}`);
  const hintedUndoGame=createGame(level); hintedUndoGame.turn(wrong); hintedUndoGame.undo(); hintedUndoGame.useHint(1); reference.forEach((move)=>hintedUndoGame.turn(move));
  check(starsFor(hintedUndoGame.movesUsed,level.par,hintedUndoGame.starCap)===2,`L${level.id} hinted undo play was not 2 stars`);
  console.log(`  L${level.id}: ${game.movesUsed} turns, ${starsFor(game.movesUsed, level.par)} stars`);
}

console.log("\nHINT CAPS AND ANSWER REVEAL");
for(const level of LEVELS){
  check(starsFor(level.par,level.par,createGame(level).starCap)===3,`L${level.id} no-hint cap failed`);
  for(const [tier,expected] of [[1,2],[2,2],[3,1]]){const game=createGame(level);game.useHint(tier);check(starsFor(level.par,level.par,game.starCap)===expected,`L${level.id} tier ${tier} cap failed`)}
  const combined=createGame(level);combined.useHint(1);combined.useHint(3);check(combined.starCap===1,`L${level.id} tier 1 then 3 cap failed`);
  check(createGame(level).starCap===3,`L${level.id} restart cap did not reset`);
}
check(!answerVisible(0)&&!answerVisible(1)&&!answerVisible(2)&&answerVisible(3),"Answer visibility must start at best 3★");
console.log("  Tiers 0/1/2/3, tier escalation, restart reset, hinted undo, and 3★ reveal checked");

console.log("\n24 ORIENTATION VARIANTS");
check(ROTATIONS.length === 24, `Expected 24 rotations, found ${ROTATIONS.length}`);
let variantChecks = 0;
for (const baseLevel of LEVELS) {
  for (let k = 0; k < ROTATIONS.length; k += 1) {
    const variant = variantOf(baseLevel, k);
    const reference = solutionFor(variant);
    const distance = optimalDistance(variant.start, variant.target, 7);
    check(distance === variant.par, `L${variant.id} V${k} par ${variant.par}, optimal ${distance}`);
    check(isSolved(applyMoves(variant.start, reference), variant.target), `L${variant.id} V${k} reference does not reach target`);
    const game = createGame(variant);
    const wrong = MOVES.find((move) => move !== reference[0] && inverse(move) !== reference[0]);
    game.turn(wrong);
    game.undo();
    reference.forEach((move) => game.turn(move));
    check(game.isSolved(), `L${variant.id} V${k} wrong+undo+solution did not solve`);
    check(game.movesUsed === variant.par + 2, `L${variant.id} V${k} undo count was ${game.movesUsed}`);
    check(starsFor(game.movesUsed, variant.par) === 2, `L${variant.id} V${k} wrong+undo run was not 2 stars`);
    variantChecks += 1;
  }
  console.log(`  L${baseLevel.id}: ${ROTATIONS.length} variants checked`);
}
console.log(`  ${variantChecks} total variants: optimality, reference, and par+2 / 2★ undo checked`);

const distanceSamples=new Map();
function stateAtDistance(level,distance){
  const cacheKey=`${level.id}:${distance}`;
  if(distanceSamples.has(cacheKey))return distanceSamples.get(cacheKey);
  const random=mulberry32(0xD157A9+level.id*701+distance*37);
  for(let attempt=0;attempt<200;attempt+=1){
    const moves=[];
    while(moves.length<distance){
      const move=MOVES[Math.floor(random()*MOVES.length)],previous=moves.at(-1);
      if(previous&&(move===inverse(previous)||move===previous))continue;
      moves.push(move);
    }
    const state=applyMoves(level.target,moves);
    if(optimalDistance(state,level.target,8)===distance){const sample={state,moves};distanceSamples.set(cacheKey,sample);return sample}
  }
  throw new Error(`Could not find L${level.id} state at distance ${distance}`);
}

console.log("\nHINTS FROM RANDOM MID-STATES");
let hintChecks=0,exactHints=0,fallbackHints=0,totalHintMs=0,maxHintMs=0;
const hintResults=[];
for(const baseLevel of LEVELS){
  let levelExact=0,levelFallback=0,levelMaxMs=0;
  const random=mulberry32(0x71A2E0+baseLevel.id*4099);
  const walks=[];
  for(let sample=0;sample<20;sample+=1){
    const length=sample%9,history=[];let state=[...baseLevel.start];
    for(let step=0;step<length;step+=1){const move=MOVES[Math.floor(random()*MOVES.length)];history.push(move);state=applyMove(state,move)}
    walks.push({length,history,state});
  }
  for(const distance of [5,6]){const sample=stateAtDistance(baseLevel,distance);walks.push({length:distance,history:[],state:sample.state,requiredDistance:distance})}
  if(baseLevel.id===10){
    const optimalFirstMoves=[...new Set(levelResults.find(({level})=>level.id===10).solutions.map((solution)=>solution[0]))];
    for(const move of optimalFirstMoves)walks.push({length:1,history:[move],state:applyMove(baseLevel.start,move),l10After:move});
  }
  for(let k=0;k<ROTATIONS.length;k+=1){
    const variant=variantOf(baseLevel,k),rotation=ROTATIONS[k];
    for(const walk of walks){
      const state=rotateState(walk.state,rotation),history=walk.history.map((move)=>rotateMove(move,rotation));
      const began=performance.now(),hint=hintFor(state,variant,{history}),elapsed=performance.now()-began;
      totalHintMs+=elapsed;maxHintMs=Math.max(maxHintMs,elapsed);levelMaxMs=Math.max(levelMaxMs,elapsed);hintChecks+=1;
      if(hint.exact){exactHints+=1;levelExact+=1}else{fallbackHints+=1;levelFallback+=1}
      check(isSolved(applyMoves(state,hint.path),variant.target),`L${baseLevel.id} V${k} walk ${walk.length} hint misses target`);
      if(hint.exact){
        check(hint.distance===hint.path.length,`L${baseLevel.id} V${k} exact distance mismatch`);
        if(walk.length<=6){const optimal=optimalDistance(state,variant.target,8);check(hint.path.length===optimal,`L${baseLevel.id} V${k} walk ${walk.length} hint ${hint.path.length}, optimal ${optimal}`)}
      }
      if(walk.requiredDistance)check(hint.exact&&hint.distance===walk.requiredDistance,`L${baseLevel.id} V${k} required distance-${walk.requiredDistance} hint was ${hint.exact?hint.distance:"fallback"}`);
      if(walk.l10After)check(hint.exact&&hint.distance===baseLevel.par-1,`L10 V${k} after ${walk.l10After} was not exact distance ${baseLevel.par-1}`);
      if(hint.path.length){check(MOVES.includes(hint.move),`L${baseLevel.id} V${k} invalid first hint move`);check(hint.layer===hint.move[0],`L${baseLevel.id} V${k} hint layer mismatch`)}
    }
  }
  hintResults.push({level:baseLevel,exact:levelExact,fallback:levelFallback,maxMs:levelMaxMs});
  console.log(`  L${baseLevel.id}: ${ROTATIONS.length*walks.length} hints; ${levelExact} exact, ${levelFallback} fallback; max ${levelMaxMs.toFixed(1)} ms`);
}
console.log(`  ${hintChecks} hints: ${exactHints} exact, ${fallbackHints} fallback; search max ${maxHintMs.toFixed(1)} ms, mean ${(totalHintMs/hintChecks).toFixed(2)} ms`);

console.log("\nHINTED-MOVE JUDGEMENT");
for(const level of LEVELS){
  let right=0,wrong=0;
  for(const beforeDistance of [5,6]){
    const before=stateAtDistance(level,beforeDistance).state,beforeStateKey=stateKey(before);
    for(const move of MOVES){
      const after=applyMove(before,move),afterDistance=optimalDistance(after,level.target,8);
      const expected=afterDistance!==null&&afterDistance<beforeDistance?"right":"wrong";
      const actual=judgeHintedMove(before,after,level,{beforeDistance,beforeStateKey,timeBudgetMs:5000});
      check(actual===expected,`L${level.id} d${beforeDistance} ${move} judgement ${actual}, expected ${expected} (${beforeDistance}→${afterDistance})`);
      if(expected==="right")right+=1;else wrong+=1;
    }
    const lowering=MOVES.find((move)=>optimalDistance(applyMove(before,move),level.target,8)<beforeDistance);
    const tiny=judgeHintedMove(before,applyMove(before,lowering),level,{beforeDistance,beforeStateKey,timeBudgetMs:1});
    check(tiny==="unknown",`L${level.id} distance-${beforeDistance} tiny-budget judgement was ${tiny}`);
    const staleBefore=applyMove(before,MOVES.find((move)=>move!==lowering));
    const staleAfter=applyMove(staleBefore,MOVES.find((move)=>optimalDistance(applyMove(staleBefore,move),level.target,8)>=optimalDistance(staleBefore,level.target,8))||MOVES[0]);
    const stale=judgeHintedMove(staleBefore,staleAfter,level,{beforeDistance,beforeStateKey,timeBudgetMs:5000});
    check(stale==="unknown",`L${level.id} distance-${beforeDistance} stale beforeDistance returned ${stale}`);
  }
  const distanceFour=stateAtDistance(level,4).state;
  const worsening=MOVES.find((move)=>optimalDistance(applyMove(distanceFour,move),level.target,8)===5);
  check(Boolean(worsening),`L${level.id} distance-4 sample has no worsening move to distance 5`);
  if(worsening){
    const inflated=judgeHintedMove(distanceFour,applyMove(distanceFour,worsening),level,{beforeDistance:6,beforeStateKey:stateKey(distanceFour),timeBudgetMs:5000});
    check(inflated==="wrong",`L${level.id} inflated beforeDistance judged worsening move ${inflated}, expected wrong`);
  }
  console.log(`  L${level.id}: distances 5/6; ${right} lowering moves right, ${wrong} other moves wrong; tiny and stale unknown`);
}

console.log("\nTIME-BUDGET FALLBACK");
{
  const level=LEVELS.at(-1),history=["U","R","M","F'","E","L'","S","D","R'","U","M'","B"];
  const state=applyMoves(level.start,history),hint=hintFor(state,level,{history,timeBudgetMs:1});
  check(!hint.exact,"1 ms hint unexpectedly did not use fallback");
  check(isSolved(applyMoves(state,hint.path),level.target),"1 ms fallback hint misses target");
  const game=createGame(level);game.useHint(1);
  check(starsFor(level.par,level.par,game.starCap)===2,"Fallback tier-1 hint cap was not 2 stars");
  game.useHint(3);
  check(starsFor(level.par,level.par,game.starCap)===1,"Fallback tier-3 hint cap was not 1 star");
  console.log(`  1 ms fallback path: ${hint.path.length} moves; tier caps 2★ / 1★ checked`);
}

console.log("\nFAR-OFF FALLBACK");
let farFallbacks=0;
for(const baseLevel of LEVELS.slice(-3)){
  const random=mulberry32(0xFA4011+baseLevel.id),variant=variantOf(baseLevel,baseLevel.id%24);let found=null;
  for(let attempt=0;attempt<8&&!found;attempt+=1){let state=[...variant.start],history=[];for(let step=0;step<14+attempt;step+=1){const move=MOVES[Math.floor(random()*MOVES.length)];history.push(move);state=applyMove(state,move)}const hint=hintFor(state,variant,{history});if(!hint.exact)found={state,hint}}
  check(Boolean(found),`L${baseLevel.id} did not produce a far-off fallback sample`);
  if(found){check(isSolved(applyMoves(found.state,found.hint.path),variant.target),`L${baseLevel.id} fallback misses target`);farFallbacks+=1}
}
console.log(`  ${farFallbacks} far-off fallback paths checked`);

function greedy(level) {
  let state = [...level.start];
  let previous = null;
  for (let step = 1; step <= 20; step += 1) {
    let best = null;
    for (const move of MOVES) {
      if (previous && move === inverse(previous)) continue;
      const next = applyMove(state, move);
      const score = matchingFacelets(next, level.target);
      if (!best || score > best.score) best = { move, next, score };
    }
    state = best.next;
    previous = best.move;
    if (isSolved(state, level.target)) return step;
  }
  return null;
}

function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = seed + 0x6D2B79F5 | 0;
    let value = Math.imul(seed ^ seed >>> 15, 1 | seed);
    value = value + Math.imul(value ^ value >>> 7, 61 | value) ^ value;
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

function randomWithUndo(level, seed) {
  const random = mulberry32(seed);
  let solved = 0;
  let starTotal = 0;
  for (let run = 0; run < 1000; run += 1) {
    const game = createGame(level);
    while (game.movesUsed < 60 && !game.isSolved()) {
      const before = matchingFacelets(game.state, level.target);
      const move = MOVES[Math.floor(random() * MOVES.length)];
      game.turn(move);
      if (matchingFacelets(game.state, level.target) <= before && game.movesUsed < 60) game.undo();
    }
    if (game.isSolved()) {
      solved += 1;
      starTotal += starsFor(game.movesUsed, level.par);
    }
  }
  return { rate: solved / 10, meanStars: solved ? starTotal / solved : 0 };
}

console.log("\nSIMPLE BOTS (18 moves; matching is best of 24 target orientations)");
console.log("  Random bot: 1,000 seeded runs, undo enabled, 60-turn limit");
console.log("  ID  Greedy       Random solve  Mean stars");
const botResults = LEVELS.map((level) => {
  const greedyMoves = greedy(level);
  const random = randomWithUndo(level, 0x51F01D + level.id * 997);
  console.log(`  L${level.id}  ${(greedyMoves ? `${greedyMoves} turns` : "not solved").padEnd(12)}  ${random.rate.toFixed(1).padStart(10)}%  ${random.meanStars.toFixed(2).padStart(10)}`);
  return { level, greedyMoves, ...random };
});

const solveLevels = LEVELS.filter((level) => level.kind === "solve");
for (let index = 1; index < solveLevels.length; index += 1) {
  check(solveLevels[index].par >= solveLevels[index - 1].par, `Par decreases from L${solveLevels[index - 1].id} to L${solveLevels[index].id}`);
}
console.log("\nDIFFICULTY CURVE (warnings do not fail)");
console.log(`  ${botResults.map(({level,rate})=>`L${level.id} ${rate.toFixed(1)}%`).join(" → ")}`);
for (let index = 1; index < botResults.length; index += 1) {
  const previous=botResults[index-1],current=botResults[index];
  const increase=current.rate-previous.rate;
  if(current.level.kind!=="pattern"&&increase>10)console.log(`  WARNING: L${current.level.id} is ${increase.toFixed(1)} points easier for the random bot than L${previous.level.id}`);
}

console.log("\nPER-LEVEL RELEASE TABLE");
console.log("  ID  Kind     Par  Optimal  First moves       Random   Greedy       Hints exact/fallback  Max hint");
for(const result of levelResults){
  const first=[...new Set(result.solutions.map((solution)=>solution[0]))].map(label).join(" ");
  const bot=botResults.find(({level})=>level.id===result.level.id),hints=hintResults.find(({level})=>level.id===result.level.id);
  const greedyText=bot.greedyMoves?`${bot.greedyMoves} turns`:"not solved";
  console.log(`  L${String(result.level.id).padEnd(2)} ${result.level.kind.padEnd(8)} ${String(result.level.par).padStart(3)}  ${String(result.solutions.length).padStart(7)}  ${first.padEnd(16)}  ${`${bot.rate.toFixed(1)}%`.padStart(7)}  ${greedyText.padEnd(12)}  ${`${hints.exact}/${hints.fallback}`.padStart(20)}  ${`${hints.maxMs.toFixed(1)} ms`.padStart(8)}`);
}

console.log("\nSTATIC RELEASE CHECKS");
const WEB_ROOT=resolve(dirname(fileURLToPath(import.meta.url)),"..");
function filesBelow(directory){
  return readdirSync(directory).filter((name)=>name!==".git").flatMap((name)=>{const path=join(directory,name);return statSync(path).isDirectory()?filesBelow(path):[path]});
}
const textFiles=filesBelow(WEB_ROOT).filter((path)=>!path.endsWith(".png"));
const brandPattern=new RegExp(["Ru","bik"].join(""),"i");
const japaneseBrand=["ルー","ビック"].join("");
const networkNeedles=[["cd","n."].join(""),["jsdel","ivr"].join(""),["http:","//"].join(""),["https:","//"].join("")];
for(const path of textFiles){
  const content=readFileSync(path,"utf8"),name=relative(WEB_ROOT,path);
  check(!brandPattern.test(content)&&!content.includes(japaneseBrand),`${name} contains a forbidden brand name`);
  if(name!=="README.md"&&!name.startsWith("vendor/"))for(const needle of networkNeedles)check(!content.toLowerCase().includes(needle),`${name} contains external reference ${needle}`);
}
const versionFiles=[join(WEB_ROOT,"index.html"),join(WEB_ROOT,"sw.js"),...filesBelow(join(WEB_ROOT,"js")).filter((path)=>path.endsWith(".js"))];
let versionCount=0;
for(const path of versionFiles){
  const content=readFileSync(path,"utf8");
  for(const match of content.matchAll(/\?v=([^"'`\s),}]+)/g)){versionCount+=1;check(match[1]===VERSION,`${relative(WEB_ROOT,path)} has ?v=${match[1]}, expected ${VERSION}`)}
}
check(versionCount>0,"No versioned asset URLs found");
const sw=readFileSync(join(WEB_ROOT,"sw.js"),"utf8"),index=readFileSync(join(WEB_ROOT,"index.html"),"utf8");
check(sw.includes(`tekazu-v${VERSION}`),"Service-worker cache version does not match VERSION");
check(index.includes(`Tekazu v${VERSION}`),"UI version label does not match VERSION");
const assetsBlock=sw.match(/const ASSETS = \[([\s\S]*?)\];/)?.[1]||"";
const assets=[...assetsBlock.matchAll(/['"](.+?)['"]/g)].map((match)=>match[1]);
check(assets.length>0,"Service-worker asset list could not be read");
for(const asset of assets){
  const clean=asset.split("?")[0].replace(/^\.\//,"");
  check(existsSync(join(WEB_ROOT,clean)),`Service-worker asset is missing: ${asset}`);
}
function localAsset(reference,baseDirectory){
  if(!reference||reference.startsWith("#")||reference.startsWith("data:")||/^[a-z]+:/i.test(reference))return null;
  const queryIndex=reference.indexOf("?"),pathname=queryIndex<0?reference:reference.slice(0,queryIndex),query=queryIndex<0?"":reference.slice(queryIndex);
  const absolute=resolve(baseDirectory,pathname),relativePath=relative(WEB_ROOT,absolute).replaceAll("\\","/");
  if(relativePath.startsWith(".."))return null;
  return `./${relativePath}${query}`;
}
const referencedAssets=new Set();
for(const match of index.matchAll(/(?:href|src)=["']([^"']+)["']/g)){const asset=localAsset(match[1],WEB_ROOT);if(asset)referencedAssets.add(asset)}
for(const match of index.matchAll(/<script type="importmap">\s*([\s\S]*?)\s*<\/script>/g)){
  const map=JSON.parse(match[1]);for(const reference of Object.values(map.imports||{})){const asset=localAsset(reference,WEB_ROOT);if(asset)referencedAssets.add(asset)}
}
const moduleSources=[{path:join(WEB_ROOT,"index.html"),content:index},...filesBelow(join(WEB_ROOT,"js")).filter((path)=>path.endsWith(".js")).map((path)=>({path,content:readFileSync(path,"utf8")}))];
for(const {path,content} of moduleSources){
  for(const match of content.matchAll(/\bfrom\s*["']([^"']+)["']/g)){if(!match[1].startsWith("."))continue;const asset=localAsset(match[1],dirname(path));if(asset)referencedAssets.add(asset)}
  for(const match of content.matchAll(/new Worker\(\s*["']([^"']+)["']/g)){const asset=localAsset(match[1],dirname(path));if(asset)referencedAssets.add(asset)}
}
const manifest=JSON.parse(readFileSync(join(WEB_ROOT,"manifest.webmanifest"),"utf8"));
for(const reference of [manifest.start_url,...manifest.icons.map(({src})=>src)]){const asset=localAsset(reference,WEB_ROOT);if(asset)referencedAssets.add(asset)}
for(const asset of referencedAssets)check(assets.includes(asset),`Referenced local asset is not precached exactly: ${asset}`);
check(/serviceWorker\.register\(\s*["']\.\/sw\.js["']/.test(index),"sw.js is not registered without a query string");
check(!assets.some((asset)=>asset.includes("icon-1024.png")),"Unused icon-1024.png is still precached");
check(sw.includes("await caches.open(CACHE)"),"Fetch handler does not open only the current cache");
check(!sw.includes("caches.match("),"Fetch handler searches caches outside the current version");
check(!sw.includes("cache.put("),"Fetch handler background-refreshes the current cache");
check(/cache\.addAll\(ASSETS\.map\(\(url\) => new Request\(url, \{ cache: ["']reload["'] \}\)\)\)/.test(sw),"Service-worker install does not bypass the HTTP cache");
// vendor/ is upstream three.js, kept byte-identical: pin its hash instead of scanning it
const THREE_SHA256="08fd7545d13d2c7fb65ab691530a802dafefd638596501854f267d0fb13c39e7";
check(createHash("sha256").update(readFileSync(join(WEB_ROOT,"vendor","three.module.min.js"))).digest("hex")===THREE_SHA256,"vendor/three.module.min.js is not the pinned three.js 0.170.0 file");
console.log(`  ${textFiles.length} text files: naming and external-request rules checked`);
console.log(`  ${versionCount} versioned URLs match ${VERSION}`);
console.log(`  ${assets.length} service-worker assets exist`);
console.log(`  ${referencedAssets.size} referenced local assets are precached exactly; bare sw.js registration checked`);

console.log("");
if (failures.length) {
  console.log("CHECKS FAILED");
  failures.forEach((failure) => console.log(`  - ${failure}`));
  process.exitCode = 1;
} else {
  console.log("ALL CHECKS PASSED");
}
