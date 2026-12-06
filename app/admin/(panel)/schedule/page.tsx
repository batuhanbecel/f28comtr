import type { Metadata } from 'next';

import { requireCapability } from '@/lib/admin/auth';
import { getCronTimes, listSchedules } from '@/lib/admin/schedule';
import { isScheduleView, istanbulMonth, parseMonth } from '@/lib/admin/schedule.shared';

import { PageHeader } from '../../_ui/PageHeader';
import { ScheduleCalendar } from './ScheduleCalendar';
import { ScheduleList } from './ScheduleList';
import { ScheduleViewToggle } from './ScheduleViewToggle';
import './schedule.css';

export const metadata: Metadata = { title: 'Planlı Yayınlar' };

export default async function SchedulePage({ searchParams }: { searchParams: Promise<{ view?: string; month?: string }> }) {
  await requireCapability('schedule.view');
  const sp = await searchParams;
  const view = isScheduleView(sp.view) ? sp.view : 'list';
  const now = new Date();
  const month = parseMonth(sp.month) ?? istanbulMonth(now);
  const [rows, cron] = await Promise.all([listSchedules(), getCronTimes()]);
  return (
    <div className="a-page">
      <PageHeader
        index="12"
        title="Planlı yayınlar"
        intro="İçeriklerin yayına girme ve yayından kalkma zamanlarını buradan yönetin."
        actions={<ScheduleViewToggle view={view} month={month} />}
      />
      {view === 'calendar' ? (
        <ScheduleCalendar rows={rows} month={month} now={now} />
      ) : (
        <ScheduleList rows={rows} lastCronAt={cron.lastCronAt} lastSweepAt={cron.lastSweepAt} />
      )}
    </div>
  );
}
