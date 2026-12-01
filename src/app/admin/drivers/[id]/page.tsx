import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth/session';
import { DriverDetailView } from '@/components/admin/DriverDetailView';

export const dynamic = 'force-dynamic';

export default async function DriverDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const ctx = await getSessionContext();
  if (!ctx) {
    redirect('/login?tab=admin');
  }
  if (!ctx.profile.is_active || ctx.profile.role !== 'admin') {
    redirect('/drive');
  }

  return (
    <DriverDetailView
      driverUuid={params.id}
      companyName={ctx.company.name}
    />
  );
}
