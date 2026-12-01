import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth/session';
import { AdminDashboard } from '@/components/admin/AdminDashboard';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  const ctx = await getSessionContext();
  if (!ctx) {
    redirect('/login?tab=admin');
  }

  if (!ctx.profile.is_active) {
    redirect('/login?tab=admin');
  }

  if (ctx.profile.role !== 'admin') {
    redirect('/drive');
  }

  return (
    <AdminDashboard
      adminProfile={ctx.profile}
      initialCompany={ctx.company}
      initialSettings={ctx.settings}
    />
  );
}
