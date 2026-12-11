import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, ShieldCheck, Stethoscope } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  QueryErrorState,
  Select,
  SkeletonCard,
} from '../../components/ui';
import { doctorsApi } from '../../lib/api/endpoints';

const SPECIALTY_OPTIONS = [
  { value: '', label: 'All specialties' },
  { value: 'Cardiology', label: 'Cardiology' },
  { value: 'General Medicine', label: 'General Medicine' },
  { value: 'Dermatology', label: 'Dermatology' },
  { value: 'Pediatrics', label: 'Pediatrics' },
  { value: 'Orthopedics', label: 'Orthopedics' },
];

export function FindDoctorPage() {
  const [searchInput, setSearchInput] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [page, setPage] = useState(1);

  const doctorsQuery = useQuery({
    queryKey: ['doctors', { search: searchInput.trim(), specialty, page }],
    queryFn: () =>
      doctorsApi.list({
        search: searchInput.trim() || undefined,
        specialty: specialty || undefined,
        page,
        limit: 6,
      }),
  });

  const doctors = doctorsQuery.data?.doctors ?? [];
  const pagination = doctorsQuery.data?.pagination;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-caption font-medium text-action">Clinic Directory</p>
        <h1 className="text-display-section font-semibold text-ink-primary">Find a doctor</h1>
        <p className="mt-1 text-body-sm text-ink-secondary">
          Browse verified physicians and pick an open IST consultation slot.
        </p>
      </div>

      <Card>
        <CardContent className="p-5 grid gap-4 sm:grid-cols-12 items-end">
          <div className="sm:col-span-7">
            <Input
              label="Search doctors"
              placeholder="Search by doctor name, specialty, or qualification"
              leftAddon={<Search className="h-4 w-4" />}
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="sm:col-span-5">
            <Select
              label="Specialty"
              options={SPECIALTY_OPTIONS}
              value={specialty}
              onChange={(e) => {
                setSpecialty(e.target.value);
                setPage(1);
              }}
            />
          </div>
        </CardContent>
      </Card>

      {doctorsQuery.isLoading ? (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : doctorsQuery.isError ? (
        <QueryErrorState
          title="Could not load verified doctors"
          error={doctorsQuery.error}
          onRetry={() => void doctorsQuery.refetch()}
          isRetrying={doctorsQuery.isFetching}
        />
      ) : doctors.length === 0 ? (
        <EmptyState
          icon={<Stethoscope className="h-6 w-6" />}
          title="No matching doctors found"
          description="Clear the search filter or choose another specialty to view all verified doctors."
          actionLabel="Reset filters"
          onAction={() => {
            setSearchInput('');
            setSpecialty('');
            setPage(1);
          }}
        />
      ) : (
        <>
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3 items-stretch">
            {doctors.map((doc) => (
              <Card key={doc.id} className="flex flex-col justify-between">
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle>{doc.fullName}</CardTitle>
                      <CardDescription>
                        {doc.specialty} • {doc.qualifications}
                      </CardDescription>
                    </div>
                    {doc.isVerified && (
                      <Badge tone="pine">
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                        Verified
                      </Badge>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-body-sm">
                  {doc.bio && <p className="text-ink-secondary line-clamp-3">{doc.bio}</p>}
                  <div className="flex flex-wrap gap-1.5">
                    {doc.languages.map((lang) => (
                      <Badge key={lang} tone="neutral">
                        {lang}
                      </Badge>
                    ))}
                  </div>
                </CardContent>
                <CardFooter className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-caption text-ink-secondary">
                      {doc.experienceYears} yrs exp.
                    </p>
                    <p className="font-mono text-body-md font-semibold text-ink-primary tabular-nums">
                      &#8377;{doc.consultationFeeInr}
                    </p>
                  </div>
                  <Link to={`/patient/doctors/${doc.id}`}>
                    <Button variant="primary" size="sm">
                      View slots
                    </Button>
                  </Link>
                </CardFooter>
              </Card>
            ))}
          </div>

          {pagination && pagination.totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <p className="text-caption text-ink-secondary font-mono">
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} doctors)
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
