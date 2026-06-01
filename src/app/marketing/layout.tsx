'use client';

import { AdFactorySidebar } from '@/components/ad-factory/AdFactorySidebar';

/**
 * Ad Factory section layout. Renders the in-section nested sidebar
 * on the left (Generate / Library groups) with the page content
 * filling the remainder. Mobile collapses the sidebar entirely;
 * desktop shows it persistently.
 *
 * On `?team_token=...` URLs, the AppShell strips the *main* dashboard
 * sidebar — and this Ad Factory sidebar is the only nav the marketing
 * team sees. Token forwarding is handled inside AdFactorySidebar.
 */
export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen">
      <AdFactorySidebar />
      <div className="flex-1 min-w-0">
        {children}
      </div>
    </div>
  );
}
