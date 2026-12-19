'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, ArrowLeft, CheckCircle2 } from 'lucide-react';
import Link from 'next/link';

const schema = z.object({
  email: z.string().email('Please enter a valid email address'),
});

type FormData = z.infer<typeof schema>;

/* Gowtham Enterprises Official Logo Mark */
function GowthamLogoMark({ className = 'h-12 w-auto' }: { className?: string }) {
  return (
    <img
      src="/gowtham-ge-logo.png"
      alt="Gowtham Enterprises"
      className={`${className} object-contain block`}
    />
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
    void data;
    setSubmitted(true);
    setIsLoading(false);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F5F7FA] px-4">
      <div className="w-full max-w-[420px]">
        {/* Logo */}
        <div className="flex flex-col items-center mb-8">
          <GowthamLogoMark className="h-12 w-auto mb-3" />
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
              <h2 className="text-xl font-semibold text-[#14263F]">Contact your administrator</h2>
              <p className="text-sm text-[#758196] leading-relaxed">
                This local SQLite installation does not send password reset emails. Ask your system administrator to
                reset your account password.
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
                  Password recovery for this local installation is managed by your system administrator.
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
                    'View reset guidance'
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
