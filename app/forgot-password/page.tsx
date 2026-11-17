'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { getSupabaseBrowserClient, isSupabaseConfigured } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/use-toast';
import { Loader2, ArrowLeft, CheckCircle2 } from 'lucide-react';
import Link from 'next/link';

const schema = z.object({
  email: z.string().email('Please enter a valid email address'),
});

type FormData = z.infer<typeof schema>;

/* Gowtham Enterprises Logo Mark */
function GowthamLogoMark({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 44 44"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Gowtham Enterprises"
    >
      <rect width="44" height="44" rx="10" fill="#14263F" />
      {/* G letterform */}
      <path
        d="M22 11C16.477 11 12 15.477 12 21C12 26.523 16.477 31 22 31C27.523 31 32 26.523 32 21V20H22V23H28.5C27.6 25.9 25.1 28 22 28C18.14 28 15 24.86 15 21C15 17.14 18.14 14 22 14C23.9 14 25.6 14.76 26.9 16L29.1 13.8C27.3 12.1 24.8 11 22 11Z"
        fill="#C5A46D"
      />
      {/* Accent line */}
      <line x1="22" y1="21" x2="32" y2="21" stroke="#C5A46D" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [submitted, setSubmitted] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
  });

  const onSubmit = async (data: FormData) => {
    setIsLoading(true);
    try {
      if (isSupabaseConfigured()) {
        const supabase = getSupabaseBrowserClient();
        const { error } = await supabase.auth.resetPasswordForEmail(data.email, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
      }
      // Always show success for security (don't reveal if email exists)
      setSubmitted(true);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Failed to send reset email. Please try again.';
      toast({
        variant: 'destructive',
        title: 'Request failed',
        description: message,
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F5F7FA] px-4">
      <div className="w-full max-w-[420px]">
        {/* Logo */}
        <div className="flex flex-col items-center mb-8">
          <GowthamLogoMark className="h-12 w-12 mb-4" />
          <span className="text-xs font-semibold tracking-[0.18em] uppercase text-[#758196]">
            Gowtham Enterprises
          </span>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-8">
          {submitted ? (
            <div className="text-center space-y-4">
              <div className="flex justify-center">
                <CheckCircle2 className="h-12 w-12 text-[#C5A46D]" />
              </div>
              <h2 className="text-xl font-semibold text-[#14263F]">Check your email</h2>
              <p className="text-sm text-[#758196] leading-relaxed">
                If an account exists for that email, we&apos;ve sent password reset instructions. Please check your inbox.
              </p>
              <Button
                onClick={() => router.push('/login')}
                className="w-full h-11 mt-4 bg-[#14263F] hover:bg-[#1a3252] text-white font-medium rounded-xl"
              >
                Return to Sign In
              </Button>
            </div>
          ) : (
            <>
              <div className="mb-6">
                <h2 className="text-xl font-semibold text-[#14263F]">Reset your password</h2>
                <p className="text-sm text-[#758196] mt-1">
                  Enter your email and we&apos;ll send reset instructions.
                </p>
              </div>

              <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
                <div className="space-y-1.5">
                  <Label htmlFor="reset-email" className="text-xs font-medium text-[#253247] tracking-wide">
                    Email address
                  </Label>
                  <Input
                    id="reset-email"
                    type="email"
                    placeholder="Enter your email address"
                    autoComplete="email"
                    disabled={isLoading}
                    className="h-11 px-4 text-sm bg-[#F5F7FA] border-slate-200 text-[#253247] placeholder:text-[#758196] rounded-xl focus-visible:border-[#14263F] focus-visible:ring-1 focus-visible:ring-[#14263F]"
                    {...register('email')}
                  />
                  {errors.email && (
                    <p className="text-red-600 text-xs mt-1">{errors.email.message}</p>
                  )}
                </div>

                <Button
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-11 bg-[#14263F] hover:bg-[#1a3252] text-white font-medium rounded-xl transition-colors"
                >
                  {isLoading ? (
                    <span className="flex items-center justify-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Sending…
                    </span>
                  ) : (
                    'Send Reset Instructions'
                  )}
                </Button>
              </form>
            </>
          )}
        </div>

        <div className="mt-6 text-center">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-sm text-[#758196] hover:text-[#253247] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Sign In
          </Link>
        </div>

        <p className="text-center text-[11px] text-[#758196] mt-8">
          Developed by Qelanto Technologies
        </p>
      </div>
    </div>
  );
}
