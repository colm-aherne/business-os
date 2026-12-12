// Sentry (sentry.io) error alerts. Off unless NEXT_PUBLIC_SENTRY_DSN is set, so local runs send nothing.
export const sentryOptions = {
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  enabled: Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN),
  environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
  // Errors only: no performance tracing, session replay or personal data, which keeps it on the free plan.
  tracesSampleRate: 0,
  sendDefaultPii: false,
};
