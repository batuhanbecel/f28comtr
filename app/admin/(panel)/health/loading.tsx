import { PageHeader } from '../../_ui/PageHeader';
import { HealthChecksSkeleton } from './HealthChecks';
import './health.css';

export default function Loading() {
  return (
    <div className="a-page">
      <PageHeader index="17" title="Site Sağlığı" />
      <HealthChecksSkeleton />
    </div>
  );
}
