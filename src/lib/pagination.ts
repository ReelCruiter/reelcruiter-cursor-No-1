export const PAGE_SIZE = 50;
export const hasMorePages = (fetched: number, pageSize = PAGE_SIZE) => fetched >= pageSize;
export const mergeUniqueById = <T extends { id: string }>(existing: T[], incoming: T[]): T[] => {
  const seen = new Set(existing.map((x) => x.id));
  return [...existing, ...incoming.filter((x) => !seen.has(x.id))];
};
