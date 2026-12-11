// Busy tracking for the top load bar (ported from main.ts).
import { store as S } from "./state";

export function busyCount(): number {
  let n = S.busy.size + (S.loading ? 1 : 0) + (S.searching ? 1 : 0) + (S.opening ? 1 : 0);
  for (const v of S.arcStates.values()) if (v.loading || v.innerLoading) { n++; break; }
  for (const v of S.binStates.values()) if (v.loading) { n++; break; }
  return n;
}
export async function withBusy<T>(label: string, fn: Promise<T> | (() => Promise<T>)): Promise<T> {
  S.busy.add(label);
  try { return await (typeof fn === "function" ? fn() : fn); }
  finally { S.busy.delete(label); }
}
