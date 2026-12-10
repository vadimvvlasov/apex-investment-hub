import type { DecisionId, SignalVerdict } from "./types";

export function unknownVerdict(...decisionIds: DecisionId[]): SignalVerdict {
  const ids = decisionIds.length > 2 ? `${decisionIds[0]}…${decisionIds.at(-1)}` : decisionIds.join(", ");
  return { status: "unknown", decisionIds, label: `UNKNOWN — rule pending decision (${ids})` };
}

/** Phase labels (Phase 1–4, breakout stages) are undecided: D-001…D-004. */
export const PHASE_VERDICT: SignalVerdict = unknownVerdict("D-001", "D-002", "D-003", "D-004");
export const SHORT_SIDE_LABEL = "Short side — not approved (D-013)";
export const SHORT_SIDE_ENABLED = false;
