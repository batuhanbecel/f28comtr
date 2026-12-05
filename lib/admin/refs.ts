/**
 * Pure reference walker shared by the trash and the publish snapshots
 * (re-exported from trashCore.ts per the contract). Client-safe.
 */

/** Every `_ref` in `value`, split into document references and asset references (`image-…` / `file-…`), deduped in order. */
export function collectRefs(value: unknown): { refIds: string[]; assetRefs: string[] } {
  const refIds = new Set<string>();
  const assetRefs = new Set<string>();
  const stack: unknown[] = [value];
  let guard = 0;
  while (stack.length > 0 && guard++ < 200_000) {
    const node = stack.pop();
    if (node === null || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
      continue;
    }
    const obj = node as Record<string, unknown>;
    const ref = obj._ref;
    if (typeof ref === 'string' && ref) {
      if (ref.startsWith('image-') || ref.startsWith('file-')) assetRefs.add(ref);
      else refIds.add(ref);
    }
    const values = Object.values(obj);
    for (let i = values.length - 1; i >= 0; i--) stack.push(values[i]);
  }
  return { refIds: [...refIds], assetRefs: [...assetRefs] };
}
