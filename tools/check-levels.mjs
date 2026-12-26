import { createHash } from "node:crypto";
import { availableParallelism } from "node:os";
import { isMainThread, parentPort, workerData, Worker } from "node:worker_threads";
import {
  FREE_FALLBACKS, FREE_MIXES, LEVELS, MOVES, ROTATIONS, SOLVED, VERSION, answerVisible, applyMove, applyMoves, continueAfterLast, createFreePuzzle, createGame,
  hintFor, inverse, isSameState, isSolved, judgeHintedMove, matchingFacelets, optimalDistance,
  levelNumber, nextAfterLevel, nextLevelId, optimalSolutions, prepareHintTarget, rotateMove, rotateState, solutionFor, starReason, starsFor, totalStars, variantOf,
} from "../js/cube-core.js";
import { OLD_PROGRESS_KEY, PROGRESS_KEY, createProgressStore, isProgressStorageEvent, safeLocalStorage } from "../js/progress.js";
import { FREE_STORAGE_KEY, FREE_HINTS_STORAGE_KEY, createFreeProgressStore, isFreeProgressStorageEvent } from "../js/free-progress.js";
import { solveAll } from "./solve-all.mjs";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

let failures = [];
let checkCount = 0;
const check = (condition, message) => { checkCount += 1; if (!condition) failures.push(message); };
const label = (move) => move.replace("'", "′");
const sequenceLabel = (moves) => moves.map(label).join(" ");
const stateKey = (state) => state.join("");
const FACE_MOVES = MOVES.filter((move) => "URFDLB".includes(move[0]));
const answersUseOnlyClue=(clue,answers)=>Boolean(clue?.length)&&answers.length>0&&answers.every((answer)=>answer.every((move)=>clue.includes(move[0])));
const OLD_SPECS = [
  { id: 1, kind: "solve", scramble: ["U"] },
  { id: 2, kind: "solve", scramble: ["R'"] },
  { id: 3, kind: "solve", scramble: ["U", "R"] },
  { id: 4, kind: "pattern", scramble: ["M", "M"] },
  { id: 5, kind: "solve", scramble: ["M", "U"] },
  { id: 6, kind: "solve", scramble: ["U", "R'", "F"] },
  { id: 7, kind: "solve", scramble: ["M", "E", "R"] },
  { id: 8, kind: "pattern", scramble: ["M", "M", "E", "E"] },
  { id: 9, kind: "solve", scramble: ["M", "U", "S'", "R", "E"] },
  { id: 10, kind: "pattern", scramble: ["M", "M", "E", "E", "S", "S"] },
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

async function main() {
console.log(`Tekazu v${VERSION} release checker\n`);
const parallelResultsPromise=runTaskPool([
  ...LEVELS.map((level)=>({type:"level",id:level.id,weight:1000+level.par})),
  ...FREE_MIXES.map((mix)=>({type:"mix",key:mix.key,weight:mix.key==="hard"?950:mix.key==="normal"?900:mix.key==="easy"?850:300})),
  {type:"easy-sequences",weight:800},
]);
const fingerprint=({id,chapter,kind,start,target,par,clue,challenge,bonus})=>({id,chapter,kind,start,target,par,clue:clue||null,challenge:Boolean(challenge),bonus:Boolean(bonus)});
const OLD_LEVELS_SHA256 = "14d3fa1b77eec434fdefd8b78dab533b8f7997180eef2a4d7d7b4db61e91a02a";
const NEW_LEVELS_SHA256 = "eb9d402a50a98e11b2a3e90124c4e0626e9743b6887e6418030d60dcba5099e1";
const hashLevels=(levels)=>createHash("sha256").update(JSON.stringify(levels.map(fingerprint))).digest("hex");
const expectedOrder=[1,2,11,3,12,13,14,5,15,16,4,17,18,8,19,20,21,22,6,7,23,24,25,9,10];
check(JSON.stringify(LEVELS.map(({id})=>id))===JSON.stringify(expectedOrder),"Level screen order changed");
check(hashLevels(LEVELS.filter(({id})=>id<=10))===OLD_LEVELS_SHA256,"Puzzle data for permanent IDs 1–10 changed");
check(hashLevels(LEVELS.filter(({id})=>id>=11))===NEW_LEVELS_SHA256,"Puzzle data for permanent IDs 11–25 changed");
check(new Set(LEVELS.map(({id})=>id)).size===LEVELS.length,"Level IDs are not unique");
for(let chapter=1;chapter<=5;chapter+=1){const levels=LEVELS.filter((level)=>level.chapter===chapter);check(levels.length===5,`Chapter ${chapter} has ${levels.length} levels`);for(let index=1;index<levels.length;index+=1)check(levels[index].par>=levels[index-1].par,`Chapter ${chapter} turns decrease at position ${index+1}`)}
console.log(`LEVEL PUZZLE-DATA SHA-256\n  IDs 1–10: ${OLD_LEVELS_SHA256}\n  IDs 11–25: ${NEW_LEVELS_SHA256}\n`);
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
const parallelResults=await parallelResultsPromise;
const levelTaskResults=LEVELS.map((level)=>parallelResults.get(`level:${level.id}`));
const oldResults = levelTaskResults.map(({core})=>({old:core.old,oldPar:core.oldPar}));
for (let index = 0; index < LEVELS.length; index += 1) {
  const {old,oldPar}=oldResults[index],level=LEVELS[index];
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
  const {reference,distance,solutions}=levelTaskResults[index].core;
  mergeChecks(levelTaskResults[index].coreChecks);
  levelResults.push({ level, reference, distance, solutions });
  const solutionText = solutions.slice(0, 8).map(sequenceLabel).join(" / ") + (solutions.length > 8 ? " / …" : "");
  console.log(`  L${level.id}  ${level.kind.padEnd(7)}  ${String(oldResults[index].oldPar ?? "—").padStart(3)}  ${String(distance).padStart(3)}  ${String(solutions.length).padStart(17)}  ${solutionText}`);
}

console.log("\nPINNED LEVEL TABLE");
const expectedTable=new Map([
  [1,[1,1,18]],[2,[1,1,18]],[11,[2,2,162]],[3,[2,1,324]],[12,[2,1,324]],
  [13,[1,1,18]],[14,[2,2,162]],[5,[2,1,324]],[15,[3,2,108]],[16,[3,1,216]],
  [4,[2,2,162]],[17,[2,2,162]],[18,[2,2,162]],[8,[4,8,13122]],[19,[4,8,13122]],
  [20,[3,1,64]],[21,[3,2,108]],[22,[3,1,216]],[6,[3,1,5832]],[7,[3,1,5832]],
  [23,[4,4,324]],[24,[4,1,256]],[25,[4,8,13122]],[9,[5,1,1889568]],[10,[6,120,null]],
]);
for(const {level,distance,solutions} of levelResults){
  const [turns,answers,paths]=expectedTable.get(level.id)||[],choices=level.clue?level.clue.length*2:MOVES.length,actualPaths=choices**level.par/solutions.length;
  check(distance===turns,`L${level.id} proved turns ${distance}, expected ${turns}`);
  check(solutions.length===answers,`L${level.id} answer count ${solutions.length}, expected ${answers}`);
  if(paths!==null)check(actualPaths===paths,`L${level.id} paths ${actualPaths}, expected ${paths}`);
}
const bruteLevel=LEVELS.find(({id})=>id===8),fastAnswers=solveAll(bruteLevel.start,bruteLevel.target,bruteLevel.par).map(sequenceLabel).sort(),bruteAnswers=optimalSolutions(bruteLevel.start,bruteLevel.target,bruteLevel.par).map(sequenceLabel).sort();
check(JSON.stringify(fastAnswers)===JSON.stringify(bruteAnswers),"Meet-in-the-middle answers differ from the old brute force at four turns");
console.log(`  ${expectedTable.size} rows proved; one four-turn brute-force comparison kept`);

console.log("\nCLUE AND PATTERN ROUTES");
const clueLevels=LEVELS.filter(({clue})=>clue);
for(const {level,solutions} of levelResults.filter(({level})=>level.clue))check(answersUseOnlyClue(level.clue,solutions),`L${level.id} has a shortest answer outside its clue`);
const wrongClueLevel=LEVELS.find(({id})=>id===20),wrongClueAnswers=solveAll(wrongClueLevel.start,wrongClueLevel.target,wrongClueLevel.par);
check(!answersUseOnlyClue(wrongClueLevel.clue.slice(0,1),wrongClueAnswers),"Deliberate wrong clue was not caught");
for(const id of [18,19,25]){
  const base=LEVELS.find((level)=>level.id===id);
  check(!isSolved(base.start,base.target),`L${id} starts solved`);
  for(let k=0;k<ROTATIONS.length;k+=1){const variant=variantOf(base,k),answer=solutionFor(variant),fallback=hintFor(variant.start,variant,{history:[],timeBudgetMs:0});check(isSolved(applyMoves(variant.start,answer),variant.target),`L${id} V${k} answer misses target`);check(!fallback.exact&&isSolved(applyMoves(variant.start,fallback.path),variant.target),`L${id} V${k} fallback route misses target`)}
}
console.log(`  ${clueLevels.length} clue levels and 3 pattern transition levels checked in all orientations`);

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

console.log("\nHOME PROGRESSION HELPERS");
const allStars=(value)=>Object.fromEntries(LEVELS.map(({id})=>[id,value]));
const helperCases=[
  ["empty",{},1,1,0],
  ["mid-way",{1:3,2:2},11,2,5],
  ["gap",{1:3,11:2},2,2,5],
  ["level 10 first",{10:1},1,1,1],
  ["all played, one short",{...allStars(3),4:2},4,4,LEVELS.length*3-1],
  ["only level 10 short",{...allStars(3),10:2},10,10,LEVELS.length*3-1],
  ["all 3 stars",allStars(3),null,null,LEVELS.length*3],
  ["bad values",{1:4,2:"3",3:-1,4:null},1,1,0],
];
for(const [name,best,next,continuation,total] of helperCases){
  check(nextLevelId(best)===next,`${name}: nextLevelId was ${nextLevelId(best)}, expected ${next}`);
  check(continueAfterLast(best)===continuation,`${name}: continueAfterLast was ${continueAfterLast(best)}, expected ${continuation}`);
  check(totalStars(best)===total,`${name}: totalStars was ${totalStars(best)}, expected ${total}`);
}
check(levelNumber(6)===19&&levelNumber(10)===LEVELS.length,"Permanent IDs are not mapped to screen numbers");
for(let index=0;index<LEVELS.length-1;index+=1)check(nextAfterLevel(LEVELS[index].id)===LEVELS[index+1].id,`Next after screen position ${index+1} was not position ${index+2}`);
const walked=[LEVELS[0].id];
while(walked.length<LEVELS.length)walked.push(nextAfterLevel(walked.at(-1)));
check(walked.every((id,index)=>id===LEVELS[index].id),"Walking from level 1 did not visit all 25 levels in screen order");
check(nextAfterLevel.length===1,"nextAfterLevel still declares a stars argument");
check(nextAfterLevel(LEVELS[0].id,{[LEVELS[1].id]:3})===LEVELS[1].id,"Stars affected the next level");
check(nextAfterLevel("unknown")===LEVELS[0].id,"Unknown level ID did not return the first level");
console.log(`  ${helperCases.length} progress cases plus screen numbering and star-independent Next order checked`);

console.log("\nPROGRESS STORAGE MIGRATION");
class MemoryStorage{
  constructor(entries={}){this.values=new Map(Object.entries(entries))}
  getItem(key){return this.values.has(key)?this.values.get(key):null}
  setItem(key,value){this.values.set(key,String(value))}
}
const oldTen=Object.fromEntries(OLD_SPECS.map(({id})=>[id,3]));
check(totalStars({})===0,"Zero-star total is not zero");
check(totalStars({1:3,2:2})===5,"Partial star total is wrong");
check(totalStars(oldTen)===30&&LEVELS.length*3===75,"Returning 30/30 progress does not become 30/75");
for(const [name,oldRaw,newRaw,expected] of [
  ["v1 damaged","{",JSON.stringify({best:{2:2}}),2],
  ["v2 damaged",JSON.stringify({best:{2:3}}),"{",3],
  ["both damaged","{","[",0],
  ["v2 lower",JSON.stringify({best:{2:3}}),JSON.stringify({best:{2:1}}),3],
]){const storage=new MemoryStorage({[OLD_PROGRESS_KEY]:oldRaw,[PROGRESS_KEY]:newRaw}),store=createProgressStore(storage);check((store.value.best[2]||0)===expected,`${name}: merged stars ${(store.value.best[2]||0)}, expected ${expected}`)}
{
  const v1=JSON.stringify({best:{1:2,99:3},theme:"calm"}),storage=new MemoryStorage({[OLD_PROGRESS_KEY]:v1}),store=createProgressStore(storage);
  check(store.value.best[99]===3,"Unknown numeric ID was discarded");check(store.value.theme==="calm","Other saved fields were discarded");check(store.shouldShowReturningNotice,"Returning-player note was not offered");store.markReturningNoticeSeen();check(storage.getItem(OLD_PROGRESS_KEY)===v1,"v1 text changed during migration");check(!createProgressStore(storage).shouldShowReturningNotice,"Returning-player note was offered again");
}
{
  const storage=new MemoryStorage(),tabA=createProgressStore(storage),tabB=createProgressStore(storage);tabA.value.best[1]=2;tabA.save();tabB.value.best[11]=3;tabB.save();const merged=createProgressStore(storage).value.best;check(merged[1]===2&&merged[11]===3,"Two tabs erased one another's levels");
}
{
  const initial=JSON.stringify({best:{1:1}}),storage=new MemoryStorage({[OLD_PROGRESS_KEY]:initial,[PROGRESS_KEY]:JSON.stringify({best:{2:2}})}),modern=createProgressStore(storage);storage.setItem(OLD_PROGRESS_KEY,JSON.stringify({best:{1:3,3:2}}));modern.value.best[11]=1;modern.save();const merged=createProgressStore(storage).value.best;check(merged[1]===3&&merged[2]===2&&merged[3]===2&&merged[11]===1,"A late v0.2.2 save was lost");check(storage.getItem(OLD_PROGRESS_KEY)===JSON.stringify({best:{1:3,3:2}}),"Modern save wrote to v1");
}
{
  const throwing={getItem(){throw new Error("blocked")},setItem(){throw new Error("blocked")}},store=createProgressStore(throwing);store.value.best[1]=2;store.save();check(store.value.best[1]===2,"Throwing storage lost in-memory progress");
}
{
  const source={get localStorage(){throw new Error("blocked getter")}},store=createProgressStore(safeLocalStorage(source));store.value.best[1]=2;store.save();check(store.value.best[1]===2,"Throwing localStorage getter prevented in-memory progress");
}
for(const [key,expected] of [[null,true],[OLD_PROGRESS_KEY,true],[PROGRESS_KEY,true],["other",false]])check(isProgressStorageEvent(key)===expected,`Storage event key ${String(key)} refresh decision was wrong`);
{
  const storage=new MemoryStorage({[OLD_PROGRESS_KEY]:"[1,2]",[PROGRESS_KEY]:JSON.stringify({best:{2:2}})}),store=createProgressStore(storage);store.save();const savedRecord=JSON.parse(storage.getItem(PROGRESS_KEY));check(!("0" in savedRecord)&&!("1" in savedRecord)&&savedRecord.best[2]===2,"Array storage slot was not treated as damaged");
}
console.log("  damaged slots, max merge, unknown IDs, two tabs, late v1 writes, notice, and blocked storage checked");

console.log("\nFREE BESTS");
const freeRecord=(best)=>JSON.stringify({best});
const sameBests=(actual,expected)=>JSON.stringify(actual)===JSON.stringify(expected);
{
  const raw=' { "best": { "easy": {"time":1300,"turns":4}, "normal":{"time":0}, "hard":{"turns":9}, "full":{"time":7000,"turns":50} } } ';
  const storage=new MemoryStorage({[FREE_STORAGE_KEY]:raw}),store=createFreeProgressStore(storage);
  check(sameBests(store.unhinted,JSON.parse(raw).best),"Existing free bests, including partial records, did not load unchanged");
  check(Object.keys(store.hinted).length===0,"Existing no-hint scores appeared as hinted scores");
  check(store.save("easy",true,{time:1200,turns:3}),"First hinted best was not recognized");
  check(storage.getItem(FREE_STORAGE_KEY)===raw,"Hinted solve changed the bytes in the no-hint slot");
  const hintedRaw=storage.getItem(FREE_HINTS_STORAGE_KEY);
  check(hintedRaw===freeRecord({easy:{time:1200,turns:3}}),"Hinted solve did not persist to its own slot");
  check(store.save("easy",false,{time:1000,turns:3}),"No-hint solve did not update its best");
  check(storage.getItem(FREE_HINTS_STORAGE_KEY)===hintedRaw,"No-hint solve changed the hinted slot");
  check(sameBests(createFreeProgressStore(storage).unhinted.easy,{time:1000,turns:3}),"No-hint solve did not persist to its own slot");
}
for(const [name,raw,unhinted,hinted] of [
  ["malformed JSON","{",{},{}],
  ["array at root","[]",{},{}],
  ["array as best",freeRecord([]),{},{}],
  ["array as mix",freeRecord({easy:[0,1]}),{},{}],
  ["invalid fields",freeRecord({easy:{time:-1,turns:0},normal:{time:"1",turns:1.5},hard:{time:false,turns:null}}),{},{}],
  ["partial scores and unknown mixes",freeRecord({easy:{time:0,turns:"1"},normal:{time:0.5,turns:1},unknown:{time:0,turns:1},full:{time:4,turns:40}}),
    {easy:{time:0},normal:{turns:1},full:{time:4,turns:40}},{easy:{time:0},normal:{turns:1}}],
]){
  const store=createFreeProgressStore(new MemoryStorage({[FREE_STORAGE_KEY]:raw,[FREE_HINTS_STORAGE_KEY]:raw}));
  check(sameBests(store.unhinted,unhinted),`No-hint slot mishandled ${name}`);
  check(sameBests(store.hinted,hinted),`Hinted slot mishandled ${name}`);
}
for(const usedHints of [false,true]){
  const key=usedHints?FREE_HINTS_STORAGE_KEY:FREE_STORAGE_KEY,other=usedHints?FREE_STORAGE_KEY:FREE_HINTS_STORAGE_KEY;
  const storage=new MemoryStorage({[other]:"{"}),tabA=createFreeProgressStore(storage),tabB=createFreeProgressStore(storage);
  const scores=(store)=>usedHints?store.hinted:store.unhinted;
  check(tabA.save("easy",usedHints,{time:1000,turns:5}),`First save failed for ${key}`);
  check(tabB.save("easy",usedHints,{time:1500,turns:3}),`Turn-only improvement failed for ${key}`);
  check(tabA.save("easy",usedHints,{time:900,turns:4}),`Time-only improvement failed for ${key}`);
  check(!tabB.save("easy",usedHints,{time:900,turns:3}),`A tied result incorrectly improved ${key}`);
  check(!tabB.save("easy",usedHints,{time:1200,turns:4}),`A worse result incorrectly improved ${key}`);
  check(sameBests(scores(createFreeProgressStore(storage)),{easy:{time:900,turns:3}}),`Two tabs or a damaged neighboring slot lost a best in ${key}`);
  check(storage.getItem(other)==="{",`Saving ${key} rewrote the damaged neighboring slot`);
  check(tabA.save("normal",usedHints,{time:12900,turns:4}),`First medium best failed for ${key}`);
  check(!tabA.save("normal",usedHints,{time:12100,turns:4}),`Same displayed second incorrectly improved ${key}`);
  check(JSON.parse(storage.getItem(key)).best.normal.time===12100,`Same-second millisecond best was lost in ${key}`);

  const writes=[];
  const setItem=storage.setItem.bind(storage);
  storage.setItem=(slot,value)=>{writes.push(slot);setItem(slot,value)};
  setItem(key,freeRecord({easy:{time:1500,turns:2},normal:{turns:4}}));
  tabA.refresh();
  const repaired={easy:{time:900,turns:2},normal:{time:12100,turns:4}};
  check(sameBests(JSON.parse(storage.getItem(key)).best,repaired)&&writes.length===1&&writes[0]===key,
    `Refresh did not repair the regressed ${key} exactly once`);
  tabB.refresh();
  tabA.refresh();
  check(writes.length===1&&scores(tabB).normal?.time===12100,`Equal refreshes rewrote ${key} or lost the repaired score`);
}
{
  const storage=new MemoryStorage({
    [FREE_STORAGE_KEY]:freeRecord({easy:{time:900,turns:5}}),
    [FREE_HINTS_STORAGE_KEY]:freeRecord({hard:{time:2000,turns:10},full:{time:1,turns:1}}),
  });
  const store=createFreeProgressStore(storage);
  const hintedRaw=storage.getItem(FREE_HINTS_STORAGE_KEY);
  storage.setItem(FREE_STORAGE_KEY,freeRecord({easy:{time:1500,turns:3},normal:{time:800,turns:5}}));
  store.refresh();
  check(sameBests(store.unhinted,{easy:{time:900,turns:3},normal:{time:800,turns:5}}),"Refresh lost an in-memory best or missed a legacy write");
  check(sameBests(store.hinted,{hard:{time:2000,turns:10}}),"Refresh lost hinted bests or loaded full mix");
  storage.setItem(FREE_STORAGE_KEY,freeRecord({easy:{time:800,turns:3},normal:{time:800,turns:5}}));
  check(!store.save("full",true,{time:1,turns:1})&&storage.getItem(FREE_HINTS_STORAGE_KEY)===hintedRaw,"A hinted full-mix result was written");
  store.save("normal",true,{time:1000,turns:5});
  check(store.unhinted.easy.time===800,"Hinted save did not reread the no-hint slot");
  check(JSON.parse(storage.getItem(FREE_HINTS_STORAGE_KEY)).best.full===undefined,"A hinted save persisted an invalid full-mix record");
  storage.setItem(FREE_HINTS_STORAGE_KEY,freeRecord({hard:{time:1500,turns:9}}));
  store.save("full",false,{time:10000,turns:40});
  check(sameBests(store.hinted.hard,{time:1500,turns:9}),"No-hint save did not reread the hinted slot");
  check(sameBests(createFreeProgressStore(storage).unhinted.full,{time:10000,turns:40}),"Full mix could not save a no-hint best");
}
for(const storage of [
  {getItem(){throw new Error("blocked")},setItem(){throw new Error("blocked")}},
  safeLocalStorage({get localStorage(){throw new Error("blocked getter")}}),
]){
  const store=createFreeProgressStore(storage);
  store.save("easy",true,{time:1000,turns:4});
  store.save("easy",false,{time:1200,turns:3});
  store.refresh();
  check(sameBests(store.hinted.easy,{time:1000,turns:4})&&sameBests(store.unhinted.easy,{time:1200,turns:3}),"Blocked storage lost free bests from memory");
}
for(const [key,expected] of [[null,true],[FREE_STORAGE_KEY,true],[FREE_HINTS_STORAGE_KEY,true],[PROGRESS_KEY,false]])check(isFreeProgressStorageEvent(key)===expected,`Free storage event key ${String(key)} refresh decision was wrong`);
console.log("  Legacy bytes, both scoring paths, invalid data, full mix, two tabs, legacy overwrite, refresh and blocked storage checked");

console.log("\nCLUE TURN HISTORY");
{
  const clueLevel=LEVELS.find(({id})=>id===20);
  const run=(moves)=>{const game=createGame(clueLevel);moves.forEach((move)=>game.turn(move));return game};
  const turned=run(["F"]);check(turned.hasUnmarkedTurn,"One unmarked turn was not detected");turned.undo();check(!turned.hasUnmarkedTurn,"Undo did not remove an unmarked turn");
  check(!run(["F","F'"]).hasUnmarkedTurn,"F F′ did not cancel");
  check(!run(["F","F","F","F"]).hasUnmarkedTurn,"F×4 did not cancel");
  check(!run(["D","U","D'"]).hasUnmarkedTurn,"D U D′ did not reduce to marked U");
  check(run(["F","U","F'"]).hasUnmarkedTurn,"A real unmarked turn was reduced away across another axis");
}
console.log("  turn, undo, inverse, four-turn, parallel commute, and retained unmarked turn checked");

console.log("\nSTAR REASONS");
const expectedReason=(moves,par,tier)=>tier>=3?(moves>par?"answerExtra":"answer"):tier>=1?(moves>par?"hintExtra":"hint"):(moves>par?"extra":"perfect");
let reasonChecks=0;
for(const level of LEVELS)for(const moves of [level.par,level.par+1,level.par+2,level.par+3])for(const tier of [0,1,2,3]){
  const reason=starReason(moves,level.par,tier),cap=tier>=3?1:tier>=1?2:3,stars=starsFor(moves,level.par,cap);
  check(reason===expectedReason(moves,level.par,tier),`L${level.id} ${moves} turns tier ${tier}: reason ${reason}`);
  check((reason==="perfect")===(stars===3),`L${level.id} ${moves} turns tier ${tier}: ${reason} disagrees with ${stars} stars`);
  reasonChecks+=1;
}
console.log(`  ${reasonChecks} par through par+3 × hint tiers 0–3 cases checked`);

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
for (const [index,baseLevel] of LEVELS.entries()) {
  mergeChecks(levelTaskResults[index].variantChecks);
  variantChecks+=levelTaskResults[index].variant.count;
  console.log(`  L${baseLevel.id}: ${ROTATIONS.length} variants checked`);
}
console.log(`  ${variantChecks} total variants: optimality, reference, and par+2 / 2★ undo checked`);

console.log("\nHINTS FROM RANDOM MID-STATES");
let hintChecks=0,exactHints=0,fallbackHints=0,totalHintMs=0,maxHintMs=0;
const hintResults=[];
for(const [index,baseLevel] of LEVELS.entries()){
  const result=levelTaskResults[index].hints;
  mergeChecks(levelTaskResults[index].hintChecks);
  totalHintMs+=result.totalMs;maxHintMs=Math.max(maxHintMs,result.maxMs);hintChecks+=result.checked;exactHints+=result.exact;fallbackHints+=result.fallback;
  hintResults.push({level:baseLevel,exact:result.exact,fallback:result.fallback,maxMs:result.maxMs});
  console.log(`  L${baseLevel.id}: ${result.checked} hints; ${result.exact} exact, ${result.fallback} fallback; max ${result.maxMs.toFixed(1)} ms`);
}
console.log(`  ${hintChecks} hints: ${exactHints} exact, ${fallbackHints} fallback; search max ${maxHintMs.toFixed(1)} ms, mean ${(totalHintMs/hintChecks).toFixed(2)} ms`);

console.log("\nHINTED-MOVE JUDGEMENT");
for(const [index,level] of LEVELS.entries()){
  const result=levelTaskResults[index].judgement;
  mergeChecks(levelTaskResults[index].judgementChecks);
  console.log(`  L${level.id}: distances 5/6; ${result.right} lowering moves right, ${result.wrong} other moves wrong; tiny and stale unknown`);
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
  const random=workerMulberry32(0xFA4011+baseLevel.id),variant=variantOf(baseLevel,baseLevel.id%24);let found=null;
  for(let attempt=0;attempt<8&&!found;attempt+=1){let state=[...variant.start],history=[];for(let step=0;step<14+attempt;step+=1){const move=MOVES[Math.floor(random()*MOVES.length)];history.push(move);state=applyMove(state,move)}const hint=hintFor(state,variant,{history});if(!hint.exact)found={state,hint}}
  check(Boolean(found),`L${baseLevel.id} did not produce a far-off fallback sample`);
  if(found){check(isSolved(applyMoves(found.state,found.hint.path),variant.target),`L${baseLevel.id} fallback misses target`);farFallbacks+=1}
}
console.log(`  ${farFallbacks} far-off fallback paths checked`);

const FREE_AXIS={U:"y",D:"y",E:"y",R:"x",L:"x",M:"x",F:"z",B:"z",S:"z"};
const freeRuleKept=(scramble)=>scramble.every((move,index)=>index===0||FREE_AXIS[move[0]]!==FREE_AXIS[scramble[index-1][0]]);
function repeatingScrambleRandom(scramble){
  const values=scramble.map((move,index)=>{const previousAxis=index?FREE_AXIS[scramble[index-1][0]]:null,choices=previousAxis?MOVES.filter((candidate)=>FREE_AXIS[candidate[0]]!==previousAxis):MOVES,choice=choices.indexOf(move);check(choice>=0,`Rejecting scramble has an invalid transition: ${sequenceLabel(scramble)}`);return (choice+.5)/choices.length});
  let cursor=0;return()=>values[cursor++%values.length];
}

console.log("\nFREE MIX SCRAMBLES");
const easyTask=parallelResults.get("easy-sequences");
mergeChecks(easyTask.checks);
const easySequences=easyTask.count;
const mixTaskResults=new Map(FREE_MIXES.map((mix)=>[mix.key,parallelResults.get(`mix:${mix.key}`)]));
for(const [mixIndex,mix] of FREE_MIXES.entries()){
  const result=mixTaskResults.get(mix.key);
  mergeChecks(result.generationChecks);
  const count=result.generation.count;
  console.log(`  ${mix.key}: ${count} generated; ${mix.turns} turns; ${mix.hints?"hints":"no hints"}`);
}
check(FREE_MIXES.find(({key})=>key==="full")?.hints===false,"Full mix must have hints: false");
console.log(`  ${easySequences} possible easy scrambles are all exact distance 3`);

console.log("\nFREE BACKUP SCRAMBLES");
for(const [key,expected] of [["normal",5],["hard",8],["full",null]]){
  const scramble=FREE_FALLBACKS[key],distance=optimalDistance(applyMoves(SOLVED,scramble),SOLVED,8);
  check(Object.isFrozen(scramble),`${key} backup scramble is not frozen`);
  check(scramble.length===(key==="full"?40:expected),`${key} backup scramble has the wrong length`);
  check(freeRuleKept(scramble),`${key} backup scramble breaks the axis rule`);
  check(distance===expected,`${key} backup scramble distance is ${distance}, expected ${expected??"> 8"}`);
}
const rejectingScrambles={
  normal:["S","D","S'","E'","B"],
  hard:["R'","S","U'","M'","E","M","F'","E'"],
  full:Array.from({length:40},(_,index)=>["R","U","R'","U'"][index%4]),
};
for(const [key,rejecting] of Object.entries(rejectingScrambles)){
  const expected=key==="normal"?5:key==="hard"?8:null,distance=optimalDistance(applyMoves(SOLVED,rejecting),SOLVED,8);
  check(expected===null?distance!==null:distance!==expected,`${key} rejecting scramble unexpectedly passed validation`);
  const puzzle=createFreePuzzle(key,repeatingScrambleRandom(rejecting));
  check(puzzle.scramble.join(" ")===FREE_FALLBACKS[key].join(" "),`${key} did not use its backup after every retry failed`);
  check(!isSolved(puzzle.start,puzzle.target),`${key} backup path returned a solved puzzle`);
}
console.log("  Length, axis rule, target distance, and forced backup paths checked");

console.log("\nFREE HINTS");
for(const mix of FREE_MIXES.filter(({hints})=>hints)){
  const task=mixTaskResults.get(mix.key),result=task.hints;
  mergeChecks(task.hintChecks);
  console.log(`  ${mix.key}: ${result.checked} states; ${result.exact} exact, ${result.fallback} fallback; distance > 8 fallback checked`);
}

console.log("\nFREE ZERO-BUDGET HINTS");
let zeroBudgetChecks=0;
for(const mix of FREE_MIXES.filter(({hints})=>hints)){
  const task=mixTaskResults.get(mix.key);
  mergeChecks(task.zeroChecks);
  zeroBudgetChecks+=task.zero.count;
}
console.log(`  ${zeroBudgetChecks} starts/turn states: 0 ms always fell back and every path reached the goal`);

console.log("\nFOLLOWING FREE HINTS");
for(const mix of FREE_MIXES.filter(({hints})=>hints)){
  const task=mixTaskResults.get(mix.key);
  mergeChecks(task.followingChecks);
  console.log(`  ${mix.key}: 30 puzzles solved after 3 extra turns; max ${task.following.maxTurns} followed hints`);
}

console.log("\nFREE HINTED-MOVE BOUNDARY");
{
  const task=mixTaskResults.get("hard");
  mergeChecks(task.boundaryChecks);
  if(task.boundary.found){
    console.log("  Free 9→8 right; beyond-8 unknown; matching level inputs remain unknown");
  }
}

console.log("\nSIMPLE BOTS (18 moves; matching is best of 24 target orientations)");
console.log("  Random bot: 1,000 seeded runs, undo enabled, 60-turn limit");
console.log("  ID  Greedy       Random solve  Mean stars");
const botResults = LEVELS.map((level,index) => {
  const result={level,...levelTaskResults[index].bot};
  mergeChecks(levelTaskResults[index].botChecks);
  console.log(`  L${level.id}  ${(result.greedyMoves ? `${result.greedyMoves} turns` : "not solved").padEnd(12)}  ${result.rate.toFixed(1).padStart(10)}%  ${result.meanStars.toFixed(2).padStart(10)}`);
  return result;
});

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
check(sw.includes(`const RELEASE_LABEL = 'Tekazu v${VERSION}'`)&&sw.includes("indexResponse.clone().text()")&&sw.includes("includes(RELEASE_LABEL)"),"Service-worker install lacks the release-version index guard");
const versionLabels=[...index.matchAll(/Tekazu v([0-9]+\.[0-9]+\.[0-9]+)/g)];
check(versionLabels.length>=2,`Expected at least 2 UI version labels, found ${versionLabels.length}`);
for(const [,version] of versionLabels)check(version===VERSION,`UI version label Tekazu v${version} does not match ${VERSION}`);
const progressSource=readFileSync(join(WEB_ROOT,"js","progress.js"),"utf8");
check(progressSource.includes(`OLD_PROGRESS_KEY = "${OLD_PROGRESS_KEY}"`),"Old level storage constant is missing from progress.js");
check(progressSource.includes(`PROGRESS_KEY = "${PROGRESS_KEY}"`),"New level storage constant is missing from progress.js");
check(!progressSource.includes(`setItem?.(OLD_PROGRESS_KEY`)&&!progressSource.includes(`setItem(OLD_PROGRESS_KEY`),"progress.js writes the v1 slot");
check(FREE_STORAGE_KEY==="tekazu-free-v1"&&FREE_HINTS_STORAGE_KEY==="tekazu-free-hints-v1","Free-mode storage keys changed");
const retiredHintText=["hints","Not","Saved"].join("");
check(versionFiles.every((path)=>!readFileSync(path,"utf8").includes(retiredHintText)),"Retired hint message remains in application code");
const uiFunction=(name)=>index.match(new RegExp(`^    (?:async )?function ${name}\\([^\\n]*[\\s\\S]*?^    \\}`,"m"))?.[0]??"";
check(index.includes("createFreeProgressStore(safeLocalStorage())"),"Free-mode store does not use safe local storage access");
check(uiFunction("restartCurrent").includes("if(isFreeMode())startPuzzle(level);")&&!uiFunction("restartCurrent").includes("freeCubeHinted")&&
  !uiFunction("startPuzzle").includes("freeCubeHinted")&&uiFunction("startFree").includes("freeCubeHinted=false;startPuzzle(createFreePuzzle(key))")&&
  (index.match(/freeCubeHinted\s*=\s*false/g)||[]).length===3&&index.includes('if(isFreeMode())restartCurrent();else startLevel(levelIndex)'),
  "A same-cube restart lost its hint mark, or a new cube retained it");
check(index.includes('$("newCubeButton").addEventListener("click",()=>{if(!interactionLocked()&&isFreeMode())startFree(level.mix)})')&&
  index.includes('$("nextButton").addEventListener("click",()=>{if(isFreeMode())startFree(level.mix);else'),
  "A free-mode New cube or Next button does not start a fresh cube of the current mix");
check(uiFunction("markHintUsed").includes("if(isFreeMode())freeCubeHinted=true")&&
  [1,2,3].every((tier)=>index.includes(`markHintUsed(${tier})`)),"One or more hint tiers do not mark the free cube");
check((index.match(/freeProgressStore\.save\(/g)||[]).length===1&&/const improved=freeProgressStore\.save\(level\.mix,freeCubeHinted,\{time:timerElapsed,turns:game\.movesUsed\}\);\s*improvedHintedBest=freeCubeHinted&&improved;/.test(uiFunction("saveSolvedResult"))&&
  (index.match(/saveSolvedResult\(\)/g)||[]).length===2&&/if\(activeSession!==session\|\|solvedLock\)return;\s*stopTimer\(activeSession\);solvedLock=true;saveSolvedResult\(\)/.test(uiFunction("lockSolved")),
  "A free solve does not pass once through the guarded save with its hint mark");
check((index.match(/lockSolved\(activeSession\)/g)||[]).length===3&&
  uiFunction("animateMove").includes("if(countMove && game.isSolved())lockSolved(activeSession)")&&
  /game\.undo\(\);[^\n]*if\(game\.isSolved\(\)\)lockSolved\(activeSession\)/.test(index),
  "A completing move or undo does not reach the shared solve lock");
check(["playHintPath","replaySolution"].every((name)=>
  uiFunction(name).match(/animateMove\([^\n]*/g)?.length===1&&uiFunction(name).includes("await animateMove(move,false,")),
  "Hint playback or solution replay can count a move");
check(uiFunction("openLevels").includes("freeProgressStore.refresh();")&&/addEventListener\("storage",\(event\)=>\{\s*if\(!isFreeProgressStorageEvent\(event.key\)\)return;\s*freeProgressStore.refresh\(\);\s*if\(!\$\("levelsModal"\).hidden\)buildFreeGrid\(\);\s*if\(!\$\("winModal"\).hidden&&isFreeMode\(\)\)refreshFreeWinProgress\(\);/.test(index),
  "Opening the picker or a free storage event does not refresh the free tiles or open free win screen");
check(uiFunction("buildFreeGrid").includes('hintedBestText("hintedTile",best)')&&
  uiFunction("buildFreeGrid").includes('button.setAttribute("aria-label",label)')&&
  uiFunction("buildFreeGrid").includes('label+=`. ${text}`')&&/\.free-tile span\s*\{[^}]*\boverflow-wrap\s*:\s*anywhere\s*[;}]/.test(index)&&
  /^    #freeGrid\s*\{[^}]*\bgrid-template-columns\s*:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/m.test(index),
  "Hinted tile text cannot wrap or is missing from the spoken tile label");
check(uiFunction("showWin").includes("refreshFreeWinProgress();")&&
  uiFunction("refreshFreeWinProgress").includes('$("winReason").textContent=t("hintedBestUpdated")')&&
  uiFunction("refreshFreeWinProgress").includes('hidden=!improvedHintedBest')&&
  uiFunction("refreshFreeWinProgress").includes('freeCubeHinted&&best?hintedBestText("hintedBest",best):freeBestLine()'),
  "Free win screen does not select the appropriate best or gate its update message");
const coreSource=readFileSync(join(WEB_ROOT,"js","cube-core.js"),"utf8").replace(/export const VERSION = "[^"]+";/,'export const VERSION = "";');
check(createHash("sha256").update(coreSource).digest("hex")==="7ea5631b0259ba4ec51e724af86e77e991ad8b1cb15fc25daba6b4b234547513","Cube and level logic changed beyond the VERSION stamp");
check(createHash("sha256").update(progressSource).digest("hex")==="626f832845400427f7da438c012cfc7c87a1bc9716a7b08249f4563ab7cd8f11","Level and star storage code changed");
console.log("  Free restart, hint tiers, single save on move or undo, refresh, tile labels, win copy and unchanged level code checked");
check(/const INTRO_STORAGE_KEY = ["']tekazu-intro-v1["'];/.test(index),"Star-intro storage constant is missing from index.html");
check(!index.includes("⌂"),"index.html still contains the old house-like view-reset glyph");
const textBlocks=index.match(/const TEXT = \{\s*en: \{([\s\S]*?)\},\s*ja: \{([\s\S]*?)\},\s*\};/);
check(Boolean(textBlocks),"Bilingual TEXT blocks could not be read");
if(textBlocks){
  const keys=(block)=>new Set([...block.matchAll(/(?:^|,\s*)([A-Za-z][A-Za-z0-9]*):/g)].map((match)=>match[1]));
  const enKeys=keys(textBlocks[1]),jaKeys=keys(textBlocks[2]);
  for(const key of ["hintedBestUpdated","hintedBest","hintedTile"])check(enKeys.has(key)&&jaKeys.has(key),`Missing bilingual key ${key}`);
  for(const key of enKeys)check(jaKeys.has(key),`English text key ${key} has no Japanese text`);
  for(const key of jaKeys)check(enKeys.has(key),`Japanese text key ${key} has no English text`);
  check(enKeys.size===jaKeys.size,`TEXT key counts differ: EN ${enKeys.size}, JA ${jaKeys.size}`);
  for(const [,value] of textBlocks[2].matchAll(/(?:^|,)\s*[A-Za-z][A-Za-z0-9]*:\s*"([^"]*)"/g))check(!/[ \u3000]/.test(value),`Japanese UI string contains a space: ${value}`);
}
check(index.includes('en:["First turns","Middle layers","Patterns","Think three ahead","Longer journeys"]'),"English CHAPTER_NAMES changed or is incomplete");
check(index.includes('ja:["最初の一手","真ん中を回そう","もようを作ろう","三手先を読もう","長い道のり"]'),"Japanese CHAPTER_NAMES changed or is incomplete");
check(index.includes('clockwise:"時計回り"')&&index.includes('counterclockwise:"反時計回り"'),"Japanese turn directions are missing");
check(index.includes('watch:"お手本を\\u200B見る"'),"Japanese watch text does not break before 見る");
check(index.includes('suggested:"おすすめ"')&&index.includes('aria-current","step"'),"Suggested level is not announced");
check(/id="clueLine" aria-live="polite"/.test(index),"Clue line is not an aria-live polite region");
check(index.includes('t(move.endsWith("\'")?"counterclockwise":"clockwise")'),"Move-button aria labels do not use localized directions");
check(index.includes('#targetCard { position:absolute; left:.65rem; top:4.6rem; width:150px;'),"Tall-phone target card does not clear a two-line hint");
check(index.includes('#app:has(#movePanel.open) #gameArea:has(> #targetCard:not([hidden])) #hint { left:7rem;')&&index.includes('@media (max-height:700px) { #gameArea:has(> #targetCard:not([hidden])) #hint { left:7rem;'),"Hint offset is not limited to compact target-card layouts");
check(/@media \(max-width:759px\) \{[\s\S]*?\.move-btn \{[^}]*white-space:nowrap;[^}]*\}[\s\S]*?\.move-btn\.marked \{[^}]*inset 0 0 0 4px #fff;[^}]*\}[\s\S]*?\.move-btn \.clue-mark \{[^}]*width:\.8rem;/.test(index),"Phone move buttons lack compact one-line marked styling");
check(index.includes('function refreshWinProgress()')&&(index.match(/nextWinId=nextAfterLevel\(level\.id\)/g)||[]).length===2&&!index.includes('nextAfterLevel(level.id,saved.best)')&&index.includes('lastContinueId=continueAfterLast(saved.best)'),"Win progress targets are not recomputed together or Next still receives stars");
check(index.includes('if(!$("winModal").hidden)refreshWinProgress()'),"Storage events do not refresh an open win screen");
check(index.includes('else{saved=progressStore.refresh();refreshWinProgress();if(level.id===LEVELS.at(-1).id)'),"Next does not refresh progress before choosing its target");
const baseRows=['.topbar { grid-row:1; }','#levelGuidance { grid-row:2; }','#gameArea { grid-row:3; }','#historyStrip { grid-row:4; }','#movePanel { grid-row:5; }','.bottombar { grid-row:6; }'];
for(const rule of baseRows)check(index.split(rule).length-1>=2,`Base/landscape row rule is missing or not repeated: ${rule}`);
for(const rule of ['.topbar { grid-column:1 / -1; grid-row:1;','#levelGuidance { grid-column:1 / -1; grid-row:2;','#gameArea { grid-column:1; grid-row:3;','#historyStrip { grid-column:2; grid-row:3;','#movePanel { grid-column:1 / -1; grid-row:4;','.bottombar { grid-column:1 / -1; grid-row:5;'])check(index.includes(rule),`Wide-layout row rule is missing: ${rule}`);
for(const {patternName} of LEVELS)if(patternName?.ja)check(!/[ \u3000]/.test(patternName.ja),`Japanese pattern name contains a space: ${patternName.ja}`);
const assetsBlock=sw.match(/const ASSETS = \[([\s\S]*?)\];/)?.[1]||"";
const assets=[...assetsBlock.matchAll(/['"](.+?)['"]/g)].map((match)=>match[1]);
check(assets.length>0,"Service-worker asset list could not be read");
check(assets.includes(`./js/free-progress.js?v=${VERSION}`),"The free-progress module is missing from the release cache");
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
check((sw.match(/cache\.put\(/g)||[]).length===2&&sw.includes("cache.put('./', indexResponse.clone())")&&sw.includes("cache.put('./index.html', indexResponse)"),"Service worker does not store the validated index under both shell URLs");
check(sw.includes("ASSETS.filter((url) => url !== './' && url !== './index.html')"),"Service worker refetches an index shell through addAll");
check(/cache\.addAll\(otherAssets\.map\(\(url\) => new Request\(url, \{ cache: ["']reload["'] \}\)\)\)/.test(sw),"Service-worker install does not bypass the HTTP cache");
// vendor/ is upstream three.js, kept byte-identical: pin its hash instead of scanning it
const THREE_SHA256="08fd7545d13d2c7fb65ab691530a802dafefd638596501854f267d0fb13c39e7";
check(createHash("sha256").update(readFileSync(join(WEB_ROOT,"vendor","three.module.min.js"))).digest("hex")===THREE_SHA256,"vendor/three.module.min.js is not the pinned three.js 0.170.0 file");
console.log(`  ${textFiles.length} text files: naming and external-request rules checked`);
console.log(`  ${versionCount} versioned URLs match ${VERSION}`);
console.log(`  ${assets.length} service-worker assets exist`);
console.log(`  ${referencedAssets.size} referenced local assets are precached exactly; bare sw.js registration checked`);

console.log("");
console.log(`${checkCount} checks run`);
if (failures.length) {
  console.log("CHECKS FAILED");
  failures.forEach((failure) => console.log(`  - ${failure}`));
  process.exitCode = 1;
} else {
  console.log("ALL CHECKS PASSED");
}
}

const workerDistanceSamples=new Map();
function workerStateAtDistance(level,distance){
  const cacheKey=`${level.id}:${distance}`;
  if(workerDistanceSamples.has(cacheKey))return workerDistanceSamples.get(cacheKey);
  const random=workerMulberry32(0xD157A9+level.id*701+distance*37);
  for(let attempt=0;attempt<200;attempt+=1){
    const moves=[];
    while(moves.length<distance){const move=MOVES[Math.floor(random()*MOVES.length)],previous=moves.at(-1);if(previous&&(move===inverse(previous)||move===previous))continue;moves.push(move)}
    const state=applyMoves(level.target,moves);
    if(optimalDistance(state,level.target,8)===distance){const sample={state,moves};workerDistanceSamples.set(cacheKey,sample);return sample}
  }
  throw new Error(`Could not find L${level.id} state at distance ${distance}`);
}

const WORKER_FREE_AXIS={U:"y",D:"y",E:"y",R:"x",L:"x",M:"x",F:"z",B:"z",S:"z"};
const workerFreeRuleKept=(scramble)=>scramble.every((move,index)=>index===0||WORKER_FREE_AXIS[move[0]]!==WORKER_FREE_AXIS[scramble[index-1][0]]);

function workerGreedy(level){
  let state=[...level.start],previous=null;
  for(let step=1;step<=20;step+=1){let best=null;for(const move of MOVES){if(previous&&move===inverse(previous))continue;const next=applyMove(state,move),score=matchingFacelets(next,level.target);if(!best||score>best.score)best={move,next,score}}state=best.next;previous=best.move;if(isSolved(state,level.target))return step}
  return null;
}

function workerMulberry32(seed){
  return()=>{seed|=0;seed=seed+0x6D2B79F5|0;let value=Math.imul(seed^seed>>>15,1|seed);value=value+Math.imul(value^value>>>7,61|value)^value;return((value^value>>>14)>>>0)/4294967296};
}

function workerRandomWithUndo(level,seed){
  const random=workerMulberry32(seed);let solved=0,starTotal=0;
  for(let run=0;run<1000;run+=1){const game=createGame(level);while(game.movesUsed<60&&!game.isSolved()){const before=matchingFacelets(game.state,level.target),move=MOVES[Math.floor(random()*MOVES.length)];game.turn(move);if(matchingFacelets(game.state,level.target)<=before&&game.movesUsed<60)game.undo()}if(game.isSolved()){solved+=1;starTotal+=starsFor(game.movesUsed,level.par)}}
  return {rate:solved/10,meanStars:solved?starTotal/solved:0};
}

function mergeChecks(result){
  if(!result)throw new Error("A checker task returned no check result");
  checkCount+=result.count;
  failures.push(...result.failures);
}

function checked(run){
  failures=[];
  checkCount=0;
  const value=run();
  return {value,checks:{count:checkCount,failures}};
}

function runLevelTask(id){
  const level=LEVELS.find((candidate)=>candidate.id===id),old=OLD_SPECS.find((candidate)=>candidate.id===id);
  if(prepareHintTarget(level.target,{timeBudgetMs:5000}).timedOut)throw new Error(`L${level.id} worker warmup timed out`);
  const oldStart=old?.kind==="solve"?applyMoves(SOLVED,old.scramble):[...SOLVED];
  const oldTarget=old?.kind==="solve"?[...SOLVED]:old?applyMoves(SOLVED,old.scramble):[...SOLVED];
  const oldPar=old?.scramble.length??null;
  const coreRun=checked(()=>{
    const reference=solutionFor(level);
    check(isSolved(applyMoves(level.start,reference),level.target),`L${level.id} reference does not reach target`);
    const distance=optimalDistance(level.start,level.target,7);
    const solutions=distance===null?[]:solveAll(level.start,level.target,distance);
    check(distance===level.par,`L${level.id} par ${level.par}, optimal ${distance}`);
    return {old,oldPar,reference,distance,solutions};
  });
  const variantRun=checked(()=>{
    let count=0;
    for(let k=0;k<ROTATIONS.length;k+=1){
      const variant=variantOf(level,k),reference=solutionFor(variant),distance=optimalDistance(variant.start,variant.target,7);
      check(distance===variant.par,`L${variant.id} V${k} par ${variant.par}, optimal ${distance}`);
      check(isSolved(applyMoves(variant.start,reference),variant.target),`L${variant.id} V${k} reference does not reach target`);
      const game=createGame(variant),wrong=MOVES.find((move)=>move!==reference[0]&&inverse(move)!==reference[0]);
      game.turn(wrong);game.undo();reference.forEach((move)=>game.turn(move));
      check(game.isSolved(),`L${variant.id} V${k} wrong+undo+solution did not solve`);
      check(game.movesUsed===variant.par+2,`L${variant.id} V${k} undo count was ${game.movesUsed}`);
      check(starsFor(game.movesUsed,variant.par)===2,`L${variant.id} V${k} wrong+undo run was not 2 stars`);
      if(level.clue){
        const expectedClue=level.clue.map((layer)=>rotateMove(layer,ROTATIONS[k])[0]);
        check(JSON.stringify(variant.clue)===JSON.stringify(expectedClue),`L${variant.id} V${k} clue rotation is wrong`);
        const answers=solveAll(variant.start,variant.target,variant.par);
        check(answersUseOnlyClue(variant.clue,answers),`L${variant.id} V${k} shortest answer leaves clue`);
        let clueState=[...variant.start],clueHistory=[];
        for(let step=0;step<=Math.min(3,variant.par-1);step+=1){
          const hint=hintFor(clueState,variant,{history:clueHistory,timeBudgetMs:5000});
          check(hint.exact,`L${variant.id} V${k} clue hint at step ${step} is not exact`);
          check(variant.clue.includes(hint.layer),`L${variant.id} V${k} clue hint layer ${hint.layer} at step ${step} is unmarked`);
          check(variant.clue.includes(hint.move?.[0]),`L${variant.id} V${k} clue hint move ${hint.move} at step ${step} is unmarked`);
          check(hint.path.every((move)=>variant.clue.includes(move[0])),`L${variant.id} V${k} clue hint path at step ${step} leaves clue`);
          if(step<Math.min(3,variant.par-1)){clueHistory.push(hint.move);clueState=applyMove(clueState,hint.move)}
        }
      }
      count+=1;
    }
    return {count};
  });
  const hintRun=checked(()=>{
    let exact=0,fallback=0,totalMs=0,maxMs=0;
    const random=workerMulberry32(0x71A2E0+level.id*4099),walks=[];
    for(let sample=0;sample<20;sample+=1){
      const length=sample%9,history=[];let state=[...level.start];
      for(let step=0;step<length;step+=1){const move=MOVES[Math.floor(random()*MOVES.length)];history.push(move);state=applyMove(state,move)}
      walks.push({length,history,state});
    }
    for(const distance of [5,6]){const sample=workerStateAtDistance(level,distance);walks.push({length:distance,history:[],state:sample.state,requiredDistance:distance})}
    if(level.id===10){
      const optimalFirstMoves=[...new Set(coreRun.value.solutions.map((solution)=>solution[0]))];
      for(const move of optimalFirstMoves)walks.push({length:1,history:[move],state:applyMove(level.start,move),l10After:move});
    }
    for(let k=0;k<ROTATIONS.length;k+=1){
      const variant=variantOf(level,k),rotation=ROTATIONS[k];
      for(const walk of walks){
        const state=rotateState(walk.state,rotation),history=walk.history.map((move)=>rotateMove(move,rotation));
        const began=performance.now(),hint=hintFor(state,variant,{history}),elapsed=performance.now()-began;
        totalMs+=elapsed;maxMs=Math.max(maxMs,elapsed);if(hint.exact)exact+=1;else fallback+=1;
        check(isSolved(applyMoves(state,hint.path),variant.target),`L${level.id} V${k} walk ${walk.length} hint misses target`);
        if(hint.exact){
          check(hint.distance===hint.path.length,`L${level.id} V${k} exact distance mismatch`);
          if(walk.length<=6){const optimal=optimalDistance(state,variant.target,8);check(hint.path.length===optimal,`L${level.id} V${k} walk ${walk.length} hint ${hint.path.length}, optimal ${optimal}`)}
        }
        if(walk.requiredDistance)check(hint.exact&&hint.distance===walk.requiredDistance,`L${level.id} V${k} required distance-${walk.requiredDistance} hint was ${hint.exact?hint.distance:"fallback"}`);
        if(walk.l10After)check(hint.exact&&hint.distance===level.par-1,`L10 V${k} after ${walk.l10After} was not exact distance ${level.par-1}`);
        if(hint.path.length){check(MOVES.includes(hint.move),`L${level.id} V${k} invalid first hint move`);check(hint.layer===hint.move[0],`L${level.id} V${k} hint layer mismatch`)}
      }
    }
    return {checked:ROTATIONS.length*walks.length,exact,fallback,totalMs,maxMs};
  });
  const judgementRun=checked(()=>{
    let right=0,wrong=0;
    for(const beforeDistance of [5,6]){
      const before=workerStateAtDistance(level,beforeDistance).state,beforeStateKey=stateKey(before);
      for(const move of MOVES){
        const after=applyMove(before,move),afterDistance=optimalDistance(after,level.target,8),expected=afterDistance!==null&&afterDistance<beforeDistance?"right":"wrong";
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
    const distanceFour=workerStateAtDistance(level,4).state,worsening=MOVES.find((move)=>optimalDistance(applyMove(distanceFour,move),level.target,8)===5);
    check(Boolean(worsening),`L${level.id} distance-4 sample has no worsening move to distance 5`);
    if(worsening){const inflated=judgeHintedMove(distanceFour,applyMove(distanceFour,worsening),level,{beforeDistance:6,beforeStateKey:stateKey(distanceFour),timeBudgetMs:5000});check(inflated==="wrong",`L${level.id} inflated beforeDistance judged worsening move ${inflated}, expected wrong`)}
    return {right,wrong};
  });
  const bot={greedyMoves:workerGreedy(level),...workerRandomWithUndo(level,0x51F01D+level.id*997)};
  return {core:coreRun.value,coreChecks:coreRun.checks,variant:variantRun.value,variantChecks:variantRun.checks,hints:hintRun.value,hintChecks:hintRun.checks,judgement:judgementRun.value,judgementChecks:judgementRun.checks,bot,botChecks:{count:0,failures:[]}};
}

function runEasySequencesTask(){
  return checked(()=>{
    let count=0;
    for(const first of MOVES)for(const second of MOVES)for(const third of MOVES){const scramble=[first,second,third];if(!workerFreeRuleKept(scramble))continue;count+=1;check(optimalDistance(applyMoves(SOLVED,scramble),SOLVED,8)===3,`Easy sequence ${sequenceLabel(scramble)} is not distance 3`)}
    check(count===2592,`Expected 2,592 easy sequences, found ${count}`);
    return count;
  });
}

function runMixTask(key){
  const mix=FREE_MIXES.find((candidate)=>candidate.key===key),mixIndex=FREE_MIXES.indexOf(mix),generated=[];
  const generationRun=checked(()=>{
    const count=mix.key==="full"?1000:200,random=workerMulberry32(0xF2EE00+mixIndex*7919);
    for(let sample=0;sample<count;sample+=1){
      const puzzle=createFreePuzzle(mix.key,random);generated.push(puzzle);
      check(Object.isFrozen(puzzle)&&Object.isFrozen(puzzle.scramble)&&Object.isFrozen(puzzle.start),`${mix.key} puzzle is not frozen`);
      check(puzzle.id===`free-${mix.key}`&&puzzle.mode==="free"&&puzzle.mix===mix.key,`${mix.key} puzzle metadata is wrong`);
      check(puzzle.scramble.length===mix.turns,`${mix.key} scramble has ${puzzle.scramble.length} turns`);
      check(workerFreeRuleKept(puzzle.scramble),`${mix.key} scramble breaks the axis rule: ${sequenceLabel(puzzle.scramble)}`);
      check(!isSolved(puzzle.start,puzzle.target),`${mix.key} puzzle is solved`);
      check(isSameState(puzzle.start,applyMoves(SOLVED,puzzle.scramble)),`${mix.key} start does not match its scramble`);
      if(mix.key!=="full")check(optimalDistance(puzzle.start,puzzle.target,8)===mix.turns,`${mix.key} puzzle is not distance ${mix.turns}`);else if(sample<100)check(optimalDistance(puzzle.start,puzzle.target,8)===null,"Full puzzle is at distance 8 or less");
    }
    if(mix.key==="full")check(new Set(generated.map(({scramble})=>scramble.join(" "))).size===1000,"Full mix generation did not produce 1,000 different puzzles");
    return {count};
  });
  let hints={checked:0,exact:0,fallback:0},hintChecks={count:0,failures:[]},zero={count:0},zeroChecks={count:0,failures:[]},following={maxTurns:0},followingChecks={count:0,failures:[]};
  if(mix.hints){
    if(prepareHintTarget(generated[0].target,{timeBudgetMs:5000}).timedOut)throw new Error(`${mix.key} worker warmup timed out`);
    const hintIndex=FREE_MIXES.filter(({hints})=>hints).findIndex((candidate)=>candidate.key===key);
    const hintRun=checked(()=>{
      const random=workerMulberry32(0xF4EE11+hintIndex*1237);let checkedCount=0,exact=0,fallback=0;
      for(let sample=0;sample<60;sample+=1){const puzzle=generated[sample];for(const extra of [0,1,3,6,12]){const history=[];let state=[...puzzle.start];for(let step=0;step<extra;step+=1){const move=MOVES[Math.floor(random()*MOVES.length)];history.push(move);state=applyMove(state,move)}const hint=hintFor(state,puzzle,{history,timeBudgetMs:5000});checkedCount+=1;check(isSolved(applyMoves(state,hint.path),puzzle.target),`${mix.key} sample ${sample} +${extra} hint misses the goal`);if(hint.exact){exact+=1;check(hint.path.length===optimalDistance(state,puzzle.target,8),`${mix.key} sample ${sample} +${extra} exact hint is not shortest`)}else fallback+=1}}
      const puzzle=generated[60],history=[];let state=[...puzzle.start];for(let step=0;step<80&&optimalDistance(state,puzzle.target,8)!==null;step+=1){const move=MOVES[Math.floor(random()*MOVES.length)];history.push(move);state=applyMove(state,move)}
      check(history.length>0&&optimalDistance(state,puzzle.target,8)===null,`${mix.key} did not reach distance > 8 for the fallback check`);const distantFallback=hintFor(state,puzzle,{history,timeBudgetMs:5000});check(distantFallback.exact===false,`${mix.key} distance > 8 hint did not use fallback`);check(isSolved(applyMoves(state,distantFallback.path),puzzle.target),`${mix.key} distance > 8 fallback misses the goal`);
      return {checked:checkedCount,exact,fallback};
    });hints=hintRun.value;hintChecks=hintRun.checks;
    const zeroRun=checked(()=>{
      const random=workerMulberry32(0x0B0D60+hintIndex*2017);let count=0;
      for(let sample=0;sample<10;sample+=1){const puzzle=generated[120+sample],history=[];let state=[...puzzle.start];for(let turn=0;turn<3;turn+=1){const hint=hintFor(state,puzzle,{history,timeBudgetMs:0});check(hint.exact===false,`${mix.key} zero-budget sample ${sample} turn ${turn} was exact`);check(isSolved(applyMoves(state,hint.path),puzzle.target),`${mix.key} zero-budget sample ${sample} turn ${turn} misses the goal`);count+=1;if(turn===2)break;const choices=MOVES.filter((move)=>optimalDistance(applyMove(state,move),puzzle.target,8)!==null);check(choices.length>0,`${mix.key} zero-budget sample ${sample} has no within-8 turn`);const move=choices[Math.floor(random()*choices.length)];history.push(move);state=applyMove(state,move)}}
      return {count};
    });zero=zeroRun.value;zeroChecks=zeroRun.checks;
    const followingRun=checked(()=>{
      const random=workerMulberry32(0xF01100+hintIndex*3571);let maxTurns=0;
      for(let sample=0;sample<30;sample+=1){const puzzle=generated[90+sample],history=[];let state=[...puzzle.start];for(let wrong=0;wrong<3;wrong+=1){const move=MOVES[Math.floor(random()*MOVES.length)];history.push(move);state=applyMove(state,move)}let followed=0;while(!isSolved(state,puzzle.target)&&followed<40){const hint=hintFor(state,puzzle,{history,timeBudgetMs:5000});check(Boolean(hint.move),`${mix.key} sample ${sample} returned no move before solved`);if(!hint.move)break;history.push(hint.move);state=applyMove(state,hint.move);followed+=1}check(isSolved(state,puzzle.target),`${mix.key} sample ${sample} did not solve by following hints`);maxTurns=Math.max(maxTurns,followed)}
      return {maxTurns};
    });following=followingRun.value;followingChecks=followingRun.checks;
  }
  let boundary={found:false},boundaryChecks={count:0,failures:[]};
  if(key==="hard"){
    const boundaryRun=checked(()=>{
      let sample=null;for(const puzzle of generated){const after=puzzle.start;for(const move of MOVES){const before=applyMove(after,inverse(move));if(optimalDistance(before,puzzle.target,8)===null){sample={puzzle,before,after,move};break}}if(sample)break}
      check(Boolean(sample),"Could not find a free 9→8 boundary sample");
      if(sample){const beforeKey=stateKey(sample.before),right=judgeHintedMove(sample.before,sample.after,sample.puzzle,{beforeStateKey:beforeKey,timeBudgetMs:5000});check(right==="right",`Free 9→8 move was ${right}`);const fartherMove=MOVES.find((move)=>optimalDistance(applyMove(sample.before,move),sample.puzzle.target,8)===null);check(Boolean(fartherMove),"9-distance sample has no beyond-8 neighbour");const farther=fartherMove?applyMove(sample.before,fartherMove):sample.before;const unknown=judgeHintedMove(sample.before,farther,sample.puzzle,{beforeStateKey:beforeKey,timeBudgetMs:5000});check(unknown==="unknown",`Free beyond-8→beyond-8 move was ${unknown}`);check(judgeHintedMove(sample.before,sample.after,LEVELS[0],{beforeStateKey:beforeKey,timeBudgetMs:5000})==="unknown","Level behaviour changed for the 9→8 input");check(judgeHintedMove(sample.before,farther,LEVELS[0],{beforeStateKey:beforeKey,timeBudgetMs:5000})==="unknown","Level behaviour changed for the beyond-8 input")}
      return {found:Boolean(sample)};
    });boundary=boundaryRun.value;boundaryChecks=boundaryRun.checks;
  }
  return {generation:generationRun.value,generationChecks:generationRun.checks,hints,hintChecks,zero,zeroChecks,following,followingChecks,boundary,boundaryChecks};
}

function executeTask(task){
  if(task.type==="level")return runLevelTask(task.id);
  if(task.type==="mix")return runMixTask(task.key);
  if(task.type==="easy-sequences"){const run=runEasySequencesTask();return {count:run.value,checks:run.checks}}
  throw new Error(`Unknown checker task ${task.type}`);
}

function taskKey(task){return task.type==="level"?`level:${task.id}`:task.type==="mix"?`mix:${task.key}`:task.type}

function runTaskPool(tasks){
  const override=process.env.TEKAZU_CHECK_WORKERS;
  const workerCount=override===undefined?Math.max(1,Math.min(4,availableParallelism()-1)):Number(override);
  if(!Number.isInteger(workerCount)||workerCount<1)throw new Error("TEKAZU_CHECK_WORKERS must be a positive integer");
  const queue=[...tasks].sort((a,b)=>b.weight-a.weight),count=Math.min(workerCount,queue.length);
  return new Promise((resolve,reject)=>{
    const results=new Map(),workers=[],active=new Map();let stopping=false,exited=0,settled=false;
    const fail=(error)=>{if(settled)return;settled=true;for(const worker of workers)worker.terminate();reject(error instanceof Error?error:new Error(String(error)))};
    const dispatch=(worker)=>{const task=queue.shift();if(!task){if(active.size===0&&!stopping){stopping=true;for(const item of workers)item.postMessage({stop:true})}return}active.set(worker,task);worker.postMessage({task})};
    for(let index=0;index<count;index+=1){
      const worker=new Worker(new URL(import.meta.url),{workerData:{checkerWorker:true}});workers.push(worker);
      worker.on("message",(message)=>{if(settled)return;const task=active.get(worker);if(!task)return fail(new Error("Worker returned a result without a task"));if(message.error)return fail(new Error(`Checker worker failed in ${taskKey(task)}: ${message.error}`));if(message.result==null)return fail(new Error(`Checker task ${taskKey(task)} returned no result`));results.set(taskKey(task),message.result);active.delete(worker);dispatch(worker)});
      worker.on("error",fail);
      worker.on("exit",(code)=>{exited+=1;if(settled)return;if(code!==0)return fail(new Error(`Checker worker exited with code ${code}`));if(!stopping)return fail(new Error("Checker worker exited before all tasks completed"));if(exited===workers.length){if(results.size!==tasks.length)return fail(new Error(`Checker lost tasks: received ${results.size} of ${tasks.length} results`));settled=true;resolve(results)}});
      dispatch(worker);
    }
  });
}

if(isMainThread){
  await main();
}else{
  if(!workerData?.checkerWorker)throw new Error("Invalid checker worker startup");
  parentPort.on("message",({task,stop})=>{
    if(stop){parentPort.close();return}
    try{parentPort.postMessage({result:executeTask(task)})}catch(error){parentPort.postMessage({error:error?.stack||String(error)})}
  });
}
