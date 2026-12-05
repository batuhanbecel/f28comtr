import type { Metadata } from 'next';

import { requireCapability } from '@/lib/admin/auth';
import { getCronTimes, listSchedules } from '@/lib/admin/schedule';

import { PageHeader } from '../../_ui/PageHeader';
import { ScheduleList } from './ScheduleList';
import './schedule.css';

export const metadata: Metadata = { title: 'Planlı Yayınlar' };

export default async function SchedulePage() {
  await requireCapability('schedule.view');
  const [rows, cron] = await Promise.all([listSchedules(), getCronTimes()]);
  return (
    <div className="a-page">
      <PageHeader
        index="12"
        title="Planlı yayınlar"
        intro="İçeriklerin yayına girme ve yayından kalkma zamanlarını buradan yönetin."
      />
      <ScheduleList rows={rows} lastCronAt={cron.lastCronAt} lastSweepAt={cron.lastSweepAt} />
    </div>
  );
}
