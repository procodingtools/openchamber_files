// Folder tree + favorites (data side; the TreeDrawer component renders it).
import { uList, storeSet } from "./api";
import { norm } from "./paths";
import { store as S, folderCacheSet, treeLoading } from "./state";
import { navTo } from "./nav";
import { openFile } from "./tabs";

export async function ensureTreeKids(dir: string) {
  if (S.treeCache.has(dir) || treeLoading.has(dir)) return;
  treeLoading.add(dir);
  try { const all = await uList(dir); S.treeCache.set(dir, all.filter(e => e.kind === "directory")); folderCacheSet(norm(dir), all.slice()); }
  catch { S.treeCache.set(dir, []); }
  finally { treeLoading.delete(dir); }
  // reactivity repaints once the load lands
}
export function removeFav(f: string) { S.favorites = S.favorites.filter(x => x !== f); storeSet("favorites", S.favorites); }
export function openTreePath(p: string) { void navTo(p); }
export function openRecent(p: string) { S.drawer = false; void openFile(p); }
export function openFavorite(f: string) {
  S.rootSel = f.startsWith("~") ? "home" : "project";
  S.drawer = false;
  void navTo(f);
}
