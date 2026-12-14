import { ApiClientError } from '../../lib/api/types';

export function isForbiddenError(err: unknown): boolean {
  if (err instanceof ApiClientError && err.status === 403) return true;
  if (err && typeof err === 'object' && 'status' in err && (err as { status: number }).status === 403) {
    return true;
  }
  return false;
}
