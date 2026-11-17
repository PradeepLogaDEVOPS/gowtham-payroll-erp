import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

export default async function Home() {
  const cookieStore = await cookies();
  const sessionToken =
    cookieStore.get('__session')?.value ||
    cookieStore.get('sb-access-token')?.value;

  if (sessionToken) {
    redirect('/dashboard');
  } else {
    redirect('/login');
  }
}
