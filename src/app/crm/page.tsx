'use client';

/**
 * /crm — direct render of <CRMTab />.
 *
 * The outer Leads/Calls 2-tab shell was removed 2026-05-18 because CRMTab
 * already exposes its own 3-tab subnav (Leads / Calls / Sales). Wrapping
 * it produced a confusing double-Calls nesting.
 */

import { Suspense } from 'react';
import CRMTab from '@/components/CRMTab';

export default function CRMPage() {
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <div className="px-6 py-6">
        <CRMTab />
      </div>
    </Suspense>
  );
}
