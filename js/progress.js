export const OLD_PROGRESS_KEY = "tekazu-v1";
export const PROGRESS_KEY = "tekazu-v2";

function readSlot(storage, key) {
  try {
    const raw = storage?.getItem?.(key);
    if (raw === null || raw === undefined) return { exists:false, value:null };
    try {
      const value = JSON.parse(raw);
      return { exists:true, value:value && typeof value === "object" && !Array.isArray(value) ? value : null };
    } catch { return { exists:true, value:null }; }
  } catch { return { exists:false, value:null }; }
}

function validBest(value) {
  const best = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return best;
  for (const [id, stars] of Object.entries(value)) {
    if (/^(0|[1-9]\d*)$/.test(id) && Number.isInteger(stars) && stars >= 1 && stars <= 3) best[id] = stars;
  }
  return best;
}

export function mergeProgress(...records) {
  const merged = {};
  const best = {};
  for (const record of records) {
    if (!record || typeof record !== "object" || Array.isArray(record)) continue;
    Object.assign(merged, record);
    for (const [id, stars] of Object.entries(validBest(record.best))) best[id] = Math.max(best[id] || 0, stars);
  }
  merged.best = best;
  return merged;
}

export function safeLocalStorage(source = globalThis) {
  try { return source.localStorage; } catch { return null; }
}

export function isProgressStorageEvent(key) {
  return key === null || key === OLD_PROGRESS_KEY || key === PROGRESS_KEY;
}

export function createProgressStore(storage) {
  const oldAtLoad = readSlot(storage, OLD_PROGRESS_KEY);
  const currentAtLoad = readSlot(storage, PROGRESS_KEY);
  let memory = mergeProgress(oldAtLoad.value, currentAtLoad.value);
  let returningNotice = !currentAtLoad.exists && Object.keys(validBest(oldAtLoad.value?.best)).length > 0;

  function reread() {
    const oldSlot = readSlot(storage, OLD_PROGRESS_KEY);
    const currentSlot = readSlot(storage, PROGRESS_KEY);
    return mergeProgress(oldSlot.value, currentSlot.value);
  }

  function save(next = memory) {
    memory = mergeProgress(reread(), memory, next);
    try { storage?.setItem?.(PROGRESS_KEY, JSON.stringify(memory)); } catch { /* Memory remains authoritative. */ }
    return memory;
  }

  return {
    get value() { return memory; },
    get shouldShowReturningNotice() { return returningNotice; },
    save,
    refresh() { memory = mergeProgress(reread(), memory); return memory; },
    markReturningNoticeSeen() { returningNotice = false; return save(memory); },
  };
}
