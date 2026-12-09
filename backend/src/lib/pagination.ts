export interface PaginationParams {
  page: number;
  limit: number;
  offset: number;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export function normalizePagination(
  page?: number,
  limit?: number,
  defaultLimit = 20,
  maxLimit = 100,
): PaginationParams {
  const safePage = Math.max(1, Math.floor(page ?? 1));
  const safeLimit = Math.min(maxLimit, Math.max(1, Math.floor(limit ?? defaultLimit)));
  return {
    page: safePage,
    limit: safeLimit,
    offset: (safePage - 1) * safeLimit,
  };
}

export function buildPaginationMeta(page: number, limit: number, total: number): PaginationMeta {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}
