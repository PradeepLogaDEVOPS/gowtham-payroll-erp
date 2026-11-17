import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { AuthProvider } from '@/lib/hooks/useAuth';
import { Toaster } from '@/components/ui/toaster';

export const metadata: Metadata = {
  title: 'Qelanto Payroll ERP | Gowtham Enterprises',
  description:
    'Multi-client facility management and manpower payroll ERP built by Qelanto Technologies for Gowtham Enterprises.',
  robots: 'noindex, nofollow', // Internal enterprise app
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen bg-slate-50 font-sans antialiased">
        <AuthProvider>{children}</AuthProvider>
        <Toaster />
      </body>
    </html>
  );
}
