export interface FeedGroupNode {
  key: string;
  depth: number;
}

/**
 * Keys of the groups hidden because one of their ancestors is collapsed.
 *
 * The all-feeds list is a flat array in tree order (a parent always precedes
 * its descendants), so `depth` is enough to reconstruct the ancestor chain.
 * A collapsed group hides its whole subtree, not just its own feeds: otherwise
 * collapsing a category that only holds subcategories would appear to do
 * nothing.
 */
export function hiddenByCollapsedAncestor(
  groups: readonly FeedGroupNode[],
  collapsed: ReadonlySet<string>,
): Set<string> {
  const hidden = new Set<string>();
  const ancestors: { depth: number; hidden: boolean }[] = [];

  for (const group of groups) {
    let top = ancestors.at(-1);

    while (top !== undefined && top.depth >= group.depth) {
      ancestors.pop();
      top = ancestors.at(-1);
    }

    const parentHidden = top?.hidden === true;
    if (parentHidden) hidden.add(group.key);

    ancestors.push({
      depth: group.depth,
      hidden: parentHidden || collapsed.has(group.key),
    });
  }

  return hidden;
}
