import { AlertCircle, RefreshCw } from 'lucide-react';
import { ApiClientError } from '../../lib/api/types';
import { Button, Card, CardContent } from './index';

export interface QueryErrorStateProps {
  title?: string;
  error: unknown;
  onRetry?: () => void;
  isRetrying?: boolean;
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    return error.message;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Could not reach the clinic service. Check your connection and try again.';
}

export function QueryErrorState({
  title = 'Unable to load this information',
  error,
  onRetry,
  isRetrying = false,
}: QueryErrorStateProps) {
  return (
    <Card className="border-status-danger/30 bg-status-danger-bg/30">
      <CardContent className="p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3">
          <AlertCircle className="h-5 w-5 text-status-danger shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h3 className="text-body-md font-semibold text-ink-primary">{title}</h3>
            <p className="text-body-sm text-ink-secondary">{getErrorMessage(error)}</p>
          </div>
        </div>
        {onRetry && (
          <Button
            variant="secondary"
            size="sm"
            onClick={onRetry}
            loading={isRetrying}
            className="shrink-0"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
