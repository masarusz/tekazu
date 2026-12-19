import { hintFor, judgeHintedMove } from "./cube-core.js?v=0.2.0";

self.addEventListener("message", (event) => {
  const { id, session, stateKey, type = "hint", state, before, after, beforeDistance, beforeStateKey, level, history, timeBudgetMs } = event.data;
  try {
    if (type === "judge") {
      const judgement = judgeHintedMove(before, after, level, { beforeDistance, beforeStateKey, timeBudgetMs });
      self.postMessage({ id, session, stateKey, judgement });
      return;
    }
    const hint = hintFor(state, level, { history, timeBudgetMs });
    self.postMessage({ id, session, stateKey, hint });
  } catch (error) {
    self.postMessage({ id, session, stateKey, error:error instanceof Error ? error.message : String(error) });
  }
});
