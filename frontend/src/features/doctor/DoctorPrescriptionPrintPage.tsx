import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { QueryErrorState, SkeletonCard } from '../../components/ui';
import { PrescriptionSheet } from '../../components/shared/PrescriptionSheet';
import { doctorApi } from '../../lib/api/endpoints';

export function DoctorPrescriptionPrintPage() {
  const { id = '' } = useParams();

  const rxQuery = useQuery({
    queryKey: ['doctor', 'prescription', id],
    queryFn: () => doctorApi.getPrescription(id),
    enabled: Boolean(id),
  });

  if (rxQuery.isLoading) return <SkeletonCard />;
  if (rxQuery.isError) {
    return (
      <QueryErrorState
        title="Could not load prescription"
        error={rxQuery.error}
        onRetry={() => void rxQuery.refetch()}
      />
    );
  }

  const rx = rxQuery.data?.prescription;
  if (!rx) return null;

  return <PrescriptionSheet prescription={rx} backTo="/doctor/prescriptions" />;
}
