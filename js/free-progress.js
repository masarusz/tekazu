import { FREE_MIXES } from "./cube-core.js?v=0.4.0";

export const FREE_STORAGE_KEY = "tekazu-free-v1";
export const FREE_HINTS_STORAGE_KEY = "tekazu-free-hints-v1";

const MIXES = FREE_MIXES.map(({ key }) => key);
const HINTED_MIXES = FREE_MIXES.filter(({ hints }) => hints).map(({ key }) => key);
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function readSlot(storage, key, mixes) {
  try {
    const record = JSON.parse(storage?.getItem(key));
    const best = {};
    if (!isRecord(record) || !isRecord(record.best)) return best;
    for (const mix of mixes) {
      const item = record.best[mix];
      if (!isRecord(item)) continue;
      const result = {};
      if (Number.isInteger(item.time) && item.time >= 0) result.time = item.time;
      if (Number.isInteger(item.turns) && item.turns >= 1) result.turns = item.turns;
      if (Object.keys(result).length) best[mix] = result;
    }
    return best;
  } catch {
    return {};
  }
}

function mergeBests(best, incoming) {
  for (const [mix, result] of Object.entries(incoming)) {
    const prior = best[mix] ?? {};
    best[mix] = { ...prior };
    for (const [field, value] of Object.entries(result)) {
      best[mix][field] = Math.min(prior[field] ?? Infinity, value);
    }
  }
}

export function isFreeProgressStorageEvent(key) {
  return key === null || key === FREE_STORAGE_KEY || key === FREE_HINTS_STORAGE_KEY;
}

export function createFreeProgressStore(storage) {
  const unhinted = {};
  const hinted = {};

  function writeSlot(key, best) {
    try { storage?.setItem(key, JSON.stringify({ best })); } catch { /* Keep the in-memory bests. */ }
  }

  function refreshSlot(key, best, mixes) {
    const incoming = readSlot(storage, key, mixes);
    mergeBests(best, incoming);
    const missingBetterScore = Object.entries(best).some(([mix, result]) =>
      Object.entries(result).some(([field, value]) => value < (incoming[mix]?.[field] ?? Infinity))
    );
    if (missingBetterScore) writeSlot(key, best);
  }

  function refresh() {
    refreshSlot(FREE_STORAGE_KEY, unhinted, MIXES);
    refreshSlot(FREE_HINTS_STORAGE_KEY, hinted, HINTED_MIXES);
  }

  function save(mix, usedHints, { time, turns }) {
    const mixes = usedHints ? HINTED_MIXES : MIXES;
    if (!mixes.includes(mix) || !Number.isInteger(time) || time < 0 || !Number.isInteger(turns) || turns < 1) return false;

    refresh();
    const best = usedHints ? hinted : unhinted;
    const prior = best[mix];
    const improved = Math.floor(time / 1000) < Math.floor((prior?.time ?? Infinity) / 1000)
      || turns < (prior?.turns ?? Infinity);
    if (!(time < (prior?.time ?? Infinity) || improved)) return false;
    mergeBests(best, { [mix]: { time, turns } });
    const key = usedHints ? FREE_HINTS_STORAGE_KEY : FREE_STORAGE_KEY;
    writeSlot(key, best);
    return improved;
  }

  refresh();
  return { unhinted, hinted, refresh, save };
}
