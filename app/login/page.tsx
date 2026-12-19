'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import Image from 'next/image';
import Link from 'next/link';
import { useAuth, notifyAuthChange } from '@/lib/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from '@/components/ui/use-toast';
import { Eye, EyeOff, Loader2, ShieldCheck } from 'lucide-react';

// ─── Validation Schema ────────────────────────────────────────────────────────
const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(1, 'Please enter your password'),
});
type LoginFormData = z.infer<typeof loginSchema>;

// ─── Gowtham Enterprises Official Logo Mark ───────────────────────────────────
function GowthamLogoMark({
  size = 48,
  dark = true,
}: {
  size?: number;
  dark?: boolean;
}) {
  const aspectW = Math.round(size * 1.23);
  return (
    <div
      style={{
        height: `${size}px`,
        width: `${aspectW}px`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: '10px',
        background: dark ? 'rgba(255, 255, 255, 0.96)' : 'transparent',
        padding: dark ? '3px' : '0px',
        flexShrink: 0,
        boxShadow: dark ? '0 2px 8px rgba(0, 0, 0, 0.18)' : 'none',
      }}
    >
      <img
        src="/gowtham-ge-logo.png"
        alt="Gowtham Enterprises"
        style={{
          height: '100%',
          width: '100%',
          objectFit: 'contain',
          display: 'block',
        }}
      />
    </div>
  );
}

// ─── Wordmark ─────────────────────────────────────────────────────────────────
function GowthamWordmark({ light = false }: { light?: boolean }) {
  return (
    <div className="flex flex-col leading-tight">
      <span
        style={{
          fontFamily: "'Manrope', 'Inter', sans-serif",
          fontWeight: 700,
          fontSize: '14px',
          letterSpacing: '0.03em',
          color: light ? '#FFFFFF' : '#14263F',
          lineHeight: 1.2,
        }}
      >
        Gowtham Enterprises
      </span>
      <span
        style={{
          fontFamily: "'Manrope', 'Inter', sans-serif",
          fontWeight: 500,
          fontSize: '10.5px',
          letterSpacing: '0.12em',
          textTransform: 'uppercase' as const,
          color: '#C5A46D',
          lineHeight: 1.4,
          marginTop: '1px',
        }}
      >
        Payroll ERP
      </span>
    </div>
  );
}

// ─── Main Page Component ──────────────────────────────────────────────────────
export default function LoginPage() {
  const router = useRouter();
  const { user, refreshSession } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Redirect if already authenticated
  useEffect(() => {
    if (user) router.replace('/dashboard');
  }, [user, router]);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  // Hydrate remembered email
  useEffect(() => {
    try {
      const saved = localStorage.getItem('gowtham_erp_remembered_email');
      if (saved) {
        setValue('email', saved);
        setRememberMe(true);
      }
    } catch {
      // fail-safe
    }
  }, [setValue]);

  // ─── Submit Handler ──────────────────────────────────────────────────────
  const onSubmit = async (data: LoginFormData) => {
    setIsLoading(true);
    setAuthError(null);

    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: data.email, password: data.password }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !json.token) {
        throw new Error(json?.error || 'Unable to sign in to the local ERP database.');
      }

      // Remember me
      try {
        if (rememberMe) {
          localStorage.setItem('gowtham_erp_remembered_email', data.email);
        } else {
          localStorage.removeItem('gowtham_erp_remembered_email');
        }
      } catch {
        // fail-safe
      }

      // HttpOnly __session cookie is set by the server Set-Cookie header
      if (refreshSession) await refreshSession();
      notifyAuthChange();

      // Clear any legacy client-side storage to ensure clean fresh restart
      try {
        localStorage.removeItem('gowtham_payroll_erp_store_v1');
        localStorage.removeItem('gowtham_payroll_erp_store_v2');
        localStorage.removeItem('gowtham_payroll_erp_store_v3');
        if (json.user?.id) {
          localStorage.removeItem(`gowtham_dashboard_layout_${json.user.id}`);
        }
      } catch {
        // ignore
      }

      toast({
        title: 'Authentication successful',
        description: 'Redirecting to your workspace…',
      });

      router.replace('/dashboard');
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : 'An unexpected error occurred. Please try again.';
      setAuthError(message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
      {/* ── Google Fonts: Manrope ── */}
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&family=Inter:wght@400;500;600&display=swap');

        .ge-login-root * {
          font-family: 'Manrope', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          box-sizing: border-box;
        }

        /* Input focus ring override */
        .ge-input:focus-within {
          border-color: #14263F !important;
          box-shadow: 0 0 0 3px rgba(20, 38, 63, 0.08) !important;
        }

        /* Button hover */
        .ge-btn-primary:hover:not(:disabled) {
          background: #1a3252 !important;
          transform: translateY(-1px);
          box-shadow: 0 6px 20px rgba(20, 38, 63, 0.22) !important;
        }
        .ge-btn-primary:active:not(:disabled) {
          transform: translateY(0px);
          box-shadow: 0 2px 8px rgba(20, 38, 63, 0.14) !important;
        }
        .ge-btn-primary {
          transition: background 0.18s ease, transform 0.14s ease, box-shadow 0.18s ease !important;
        }

        /* Stat card hover */
        .ge-stat-card {
          transition: background 0.2s ease;
        }
        .ge-stat-card:hover {
          background: rgba(197, 164, 109, 0.12) !important;
        }

        /* Password toggle hover */
        .ge-pw-toggle {
          transition: color 0.15s ease;
        }
        .ge-pw-toggle:hover {
          color: #14263F !important;
        }

        /* Forgot password link hover */
        .ge-forgot-link {
          transition: color 0.15s ease;
        }
        .ge-forgot-link:hover {
          color: #14263F !important;
        }

        /* Error shake */
        @keyframes ge-shake {
          0%, 100% { transform: translateX(0); }
          20%, 60% { transform: translateX(-4px); }
          40%, 80% { transform: translateX(4px); }
        }
        .ge-error-shake {
          animation: ge-shake 0.4s ease;
        }

        /* Responsive: hide left panel on mobile */
        @media (max-width: 1023px) {
          .ge-left-panel { display: none !important; }
          .ge-right-panel { min-height: 100vh !important; }
        }
      `}</style>

      <div
        className="ge-login-root"
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'row',
          background: '#F5F7FA',
        }}
      >
        {/* ════════════════════════════════════════════════════════════════════
            LEFT PANEL — Brand Experience
            ════════════════════════════════════════════════════════════════════ */}
        <section
          className="ge-left-panel"
          aria-label="Gowtham Enterprises Brand Panel"
          style={{
            display: 'flex',
            flexDirection: 'column',
            width: '50%',
            minHeight: '100vh',
            background: '#14263F',
            position: 'relative',
            overflow: 'hidden',
            padding: '48px 56px',
          }}
        >
          {/* Background image with overlay */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 0,
            }}
          >
            <Image
              src="/hero-bg.png"
              alt=""
              fill
              style={{ objectFit: 'cover', objectPosition: 'center' }}
              priority
              aria-hidden="true"
            />
            {/* Deep navy overlay for readability */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: 'linear-gradient(135deg, rgba(20,38,63,0.93) 0%, rgba(20,38,63,0.78) 60%, rgba(20,38,63,0.88) 100%)',
              }}
            />
          </div>

          {/* Subtle dot-grid texture */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 1,
              backgroundImage: 'radial-gradient(rgba(255,255,255,0.045) 1px, transparent 1px)',
              backgroundSize: '28px 28px',
            }}
          />

          {/* Gold accent line — top */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              height: '3px',
              background: 'linear-gradient(90deg, #C5A46D 0%, rgba(197,164,109,0.3) 100%)',
              zIndex: 2,
            }}
          />

          {/* ── Logo ── */}
          <header
            style={{
              position: 'relative',
              zIndex: 3,
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
            }}
          >
            <GowthamLogoMark size={48} dark={true} />
            <GowthamWordmark light={true} />
          </header>

          {/* ── Main Copy ── */}
          <div
            style={{
              position: 'relative',
              zIndex: 3,
              marginTop: 'auto',
              marginBottom: 'auto',
              paddingTop: '48px',
              paddingBottom: '48px',
            }}
          >
            {/* Headline */}
            <h1
              style={{
                fontSize: 'clamp(32px, 3.2vw, 46px)',
                fontWeight: 800,
                color: '#FFFFFF',
                lineHeight: 1.1,
                letterSpacing: '-0.02em',
                maxWidth: '440px',
                marginBottom: '20px',
              }}
            >
              Payroll
              <br />
              Management,
              <br />
              <span style={{ color: '#C5A46D' }}>Simplified.</span>
            </h1>

            {/* Supporting text */}
            <p
              style={{
                fontSize: '15px',
                fontWeight: 400,
                color: 'rgba(255,255,255,0.72)',
                lineHeight: 1.65,
                maxWidth: '420px',
                marginBottom: '32px',
              }}
            >
              A centralized platform to manage client payroll, employee records, attendance, and statutory salary processing — built for Gowtham Enterprises.
            </p>
          </div>

          {/* ── Left Footer ── */}
          <footer
            style={{
              position: 'relative',
              zIndex: 3,
              paddingTop: '20px',
              borderTop: '1px solid rgba(255,255,255,0.08)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span
              style={{
                fontSize: '11px',
                fontWeight: 500,
                color: 'rgba(255,255,255,0.35)',
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
              }}
            >
              Enterprise Payroll Platform
            </span>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              <ShieldCheck
                size={12}
                style={{ color: 'rgba(197,164,109,0.7)' }}
              />
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 500,
                  color: 'rgba(197,164,109,0.7)',
                  letterSpacing: '0.06em',
                }}
              >
                Secure
              </span>
            </div>
          </footer>
        </section>

        {/* ════════════════════════════════════════════════════════════════════
            RIGHT PANEL — Authentication
            ════════════════════════════════════════════════════════════════════ */}
        <section
          className="ge-right-panel"
          aria-label="Authentication"
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            background: '#F5F7FA',
            minHeight: '100vh',
          }}
        >
          {/* ── Mobile header (shown below lg breakpoint) ── */}
          <header
            className="lg:hidden"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '20px 24px',
              background: '#FFFFFF',
              borderBottom: '1px solid #E8EBF0',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <GowthamLogoMark size={36} dark={false} />
              <GowthamWordmark light={false} />
            </div>
          </header>

          {/* ── Form container ── */}
          <div
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 'clamp(32px, 5vw, 64px) clamp(20px, 4vw, 48px)',
            }}
          >
            <div style={{ width: '100%', maxWidth: '420px' }}>

              {/* Official GE Logo + Company Name above login form */}
              <div className="flex items-center gap-3 mb-6">
                <GowthamLogoMark size={42} dark={false} />
                <GowthamWordmark light={false} />
              </div>

              {/* ── Form heading ── */}
              <div style={{ marginBottom: '32px' }}>
                <span
                  style={{
                    display: 'inline-block',
                    fontSize: '11px',
                    fontWeight: 700,
                    letterSpacing: '0.16em',
                    textTransform: 'uppercase',
                    color: '#C5A46D',
                    marginBottom: '8px',
                  }}
                >
                  SECURE SIGN IN
                </span>
                <h2
                  style={{
                    fontSize: 'clamp(26px, 3vw, 32px)',
                    fontWeight: 800,
                    color: '#14263F',
                    letterSpacing: '-0.02em',
                    lineHeight: 1.15,
                    marginBottom: '8px',
                    fontFamily: "'Manrope', 'Inter', sans-serif",
                  }}
                >
                  Welcome Back
                </h2>
                <p
                  style={{
                    fontSize: '14.5px',
                    fontWeight: 400,
                    color: '#64748B',
                    lineHeight: 1.5,
                  }}
                >
                  Sign in to manage your payroll operations.
                </p>
              </div>

              {/* ── Auth error banner ── */}
              {authError && (
                <div
                  className="ge-error-shake"
                  role="alert"
                  aria-live="assertive"
                  style={{
                    background: 'rgba(220, 38, 38, 0.06)',
                    border: '1px solid rgba(220, 38, 38, 0.2)',
                    borderRadius: '12px',
                    padding: '12px 16px',
                    marginBottom: '20px',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '10px',
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0, marginTop: '1px' }}>
                    <circle cx="8" cy="8" r="7" stroke="#DC2626" strokeWidth="1.5" />
                    <line x1="8" y1="5" x2="8" y2="8.5" stroke="#DC2626" strokeWidth="1.5" strokeLinecap="round" />
                    <circle cx="8" cy="11" r="0.75" fill="#DC2626" />
                  </svg>
                  <p style={{ fontSize: '13px', color: '#B91C1C', fontWeight: 500, lineHeight: 1.4 }}>
                    {authError}
                  </p>
                </div>
              )}

              {/* ── Login form ── */}
              <form
                onSubmit={handleSubmit(onSubmit)}
                noValidate
                style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}
              >
                {/* Email field */}
                <div>
                  <Label
                    htmlFor="login-email"
                    style={{
                      display: 'block',
                      fontSize: '12px',
                      fontWeight: 600,
                      color: '#253247',
                      letterSpacing: '0.04em',
                      marginBottom: '7px',
                    }}
                  >
                    Email Address
                  </Label>
                  <Input
                    id="login-email"
                    type="email"
                    placeholder="you@gowthamenterprises.com"
                    autoComplete="email"
                    autoFocus
                    disabled={isLoading}
                    aria-invalid={!!errors.email}
                    aria-describedby={errors.email ? 'email-error' : undefined}
                    className="ge-input"
                    style={{
                      width: '100%',
                      height: '52px',
                      padding: '0 16px',
                      fontSize: '14.5px',
                      fontWeight: 400,
                      color: '#14263F',
                      background: '#FFFFFF',
                      border: `1.5px solid ${errors.email ? '#DC2626' : '#E2E6EC'}`,
                      borderRadius: '12px',
                      outline: 'none',
                      transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
                      fontFamily: "'Manrope', 'Inter', sans-serif",
                    }}
                    {...register('email')}
                  />
                  {errors.email && (
                    <p
                      id="email-error"
                      role="alert"
                      style={{
                        fontSize: '12px',
                        color: '#DC2626',
                        fontWeight: 500,
                        marginTop: '6px',
                        paddingLeft: '2px',
                      }}
                    >
                      {errors.email.message}
                    </p>
                  )}
                </div>

                {/* Password field */}
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: '7px',
                    }}
                  >
                    <Label
                      htmlFor="login-password"
                      style={{
                        fontSize: '12px',
                        fontWeight: 600,
                        color: '#253247',
                        letterSpacing: '0.04em',
                      }}
                    >
                      Password
                    </Label>
                    <Link
                      href="/forgot-password"
                      className="ge-forgot-link"
                      style={{
                        fontSize: '12px',
                        fontWeight: 500,
                        color: '#758196',
                        textDecoration: 'none',
                      }}
                    >
                      Forgot password?
                    </Link>
                  </div>
                  <div style={{ position: 'relative' }}>
                    <Input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Enter your password"
                      autoComplete="current-password"
                      disabled={isLoading}
                      aria-invalid={!!errors.password}
                      aria-describedby={errors.password ? 'password-error' : undefined}
                      className="ge-input"
                      style={{
                        width: '100%',
                        height: '52px',
                        padding: '0 48px 0 16px',
                        fontSize: '14.5px',
                        fontWeight: 400,
                        color: '#14263F',
                        background: '#FFFFFF',
                        border: `1.5px solid ${errors.password ? '#DC2626' : '#E2E6EC'}`,
                        borderRadius: '12px',
                        outline: 'none',
                        transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
                        fontFamily: "'Manrope', 'Inter', sans-serif",
                      }}
                      {...register('password')}
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="ge-pw-toggle"
                      onClick={() => setShowPassword(!showPassword)}
                      style={{
                        position: 'absolute',
                        right: '14px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'none',
                        border: 'none',
                        padding: '4px',
                        cursor: 'pointer',
                        color: '#9DAABB',
                        display: 'flex',
                        alignItems: 'center',
                      }}
                    >
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                  {errors.password && (
                    <p
                      id="password-error"
                      role="alert"
                      style={{
                        fontSize: '12px',
                        color: '#DC2626',
                        fontWeight: 500,
                        marginTop: '6px',
                        paddingLeft: '2px',
                      }}
                    >
                      {errors.password.message}
                    </p>
                  )}
                </div>

                {/* Remember me */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Checkbox
                    id="remember-me"
                    checked={rememberMe}
                    onCheckedChange={(checked) => setRememberMe(checked === true)}
                    disabled={isLoading}
                    style={{
                      width: '17px',
                      height: '17px',
                      borderRadius: '5px',
                      flexShrink: 0,
                    }}
                    className="data-[state=checked]:bg-[#14263F] data-[state=checked]:border-[#14263F] border-slate-300"
                  />
                  <label
                    htmlFor="remember-me"
                    style={{
                      fontSize: '13.5px',
                      fontWeight: 400,
                      color: '#758196',
                      cursor: 'pointer',
                      userSelect: 'none',
                    }}
                  >
                    Remember me on this device
                  </label>
                </div>

                {/* Submit button */}
                <div style={{ paddingTop: '4px' }}>
                  <Button
                    id="login-submit-btn"
                    type="submit"
                    disabled={isLoading}
                    className="ge-btn-primary"
                    style={{
                      width: '100%',
                      height: '52px',
                      background: '#14263F',
                      color: '#FFFFFF',
                      fontSize: '15px',
                      fontWeight: 700,
                      borderRadius: '12px',
                      border: 'none',
                      cursor: isLoading ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      letterSpacing: '0.01em',
                      boxShadow: '0 4px 14px rgba(20,38,63,0.18)',
                      fontFamily: "'Manrope', 'Inter', sans-serif",
                    }}
                  >
                    {isLoading ? (
                      <>
                        <Loader2 size={17} style={{ animation: 'spin 1s linear infinite' }} />
                        <span>Signing in…</span>
                      </>
                    ) : (
                      'Sign In'
                    )}
                  </Button>
                </div>
              </form>

              {/* ── Security badge ── */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  marginTop: '24px',
                }}
              >
                <ShieldCheck size={13.5} style={{ color: '#C5A46D' }} />
                <span
                  style={{
                    fontSize: '12px',
                    color: '#64748B',
                    fontWeight: 500,
                    letterSpacing: '0.01em',
                  }}
                >
                  Your payroll workspace, securely accessible.
                </span>
              </div>
            </div>
          </div>

          {/* ── Right panel footer ── */}
          <footer
            style={{
              padding: '16px 32px',
              borderTop: '1px solid #E2E8F0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
              background: '#F8FAFC',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <span style={{ fontSize: '12px', color: '#475569', fontWeight: 500, letterSpacing: '0.01em' }}>
                © 2026 Gowtham Enterprises. All rights reserved.
              </span>
              <span style={{ fontSize: '11px', color: '#94A3B8', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                Facility Payroll ERP
              </span>
            </div>
            <div>
              <span
                style={{
                  fontSize: '11.5px',
                  color: '#64748B',
                  fontWeight: 500,
                  letterSpacing: '0.02em',
                }}
              >
                Designed &amp; Developed by Qelanto Technologies
              </span>
            </div>
          </footer>
        </section>
      </div>
    </>
  );
}
