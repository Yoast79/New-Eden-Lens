export function computeSystemJumps(
  originSystemId: number | null,
  edges: Array<[number, number]>
): Map<number, number> {
  const dist = new Map<number, number>();
  if (originSystemId === null || !Number.isFinite(originSystemId)) return dist;

  const adj = new Map<number, number[]>();
  for (const [a, b] of edges) {
    let listA = adj.get(a);
    if (!listA) {
      listA = [];
      adj.set(a, listA);
    }
    listA.push(b);
    let listB = adj.get(b);
    if (!listB) {
      listB = [];
      adj.set(b, listB);
    }
    listB.push(a);
  }

  dist.set(originSystemId, 0);
  const queue: number[] = [originSystemId];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const curDist = dist.get(cur) ?? 0;
    const neighbors = adj.get(cur);
    if (!neighbors) continue;
    for (const next of neighbors) {
      if (!dist.has(next)) {
        dist.set(next, curDist + 1);
        queue.push(next);
      }
    }
  }

  return dist;
}

export function sortStationsByJumps<T extends { solarSystemId: number; stationName: string }>(
  stations: T[],
  jumpMap: Map<number, number>,
  sortByDist: boolean
): Array<T & { jumps: number | null }> {
  const enriched = stations.map((st) => ({
    ...st,
    jumps: jumpMap.get(st.solarSystemId) ?? null
  }));
  if (!sortByDist) return enriched;

  return [...enriched].sort((a, b) => {
    if (a.jumps === null && b.jumps === null) return a.stationName.localeCompare(b.stationName);
    if (a.jumps === null) return 1;
    if (b.jumps === null) return -1;
    if (a.jumps !== b.jumps) return a.jumps - b.jumps;
    return a.stationName.localeCompare(b.stationName);
  });
}
