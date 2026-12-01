import { LoginForm } from '@/components/auth/LoginForm';

export default function LoginPage({
  searchParams,
}: {
  searchParams?: { tab?: string };
}) {
  const initialTab = searchParams?.tab === 'admin' ? 'admin' : 'driver';
  return <LoginForm initialTab={initialTab} />;
}
