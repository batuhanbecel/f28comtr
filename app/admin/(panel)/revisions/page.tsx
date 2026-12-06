import { redirect } from 'next/navigation';

/** History lives per document (/admin/revisions/[id], opened from an editor's "Geçmiş"); the bare path goes to the activity log. */
export default function RevisionsIndexPage() {
  redirect('/admin/activity');
}
