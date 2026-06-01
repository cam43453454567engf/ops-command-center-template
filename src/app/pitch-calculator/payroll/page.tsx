import { Suspense } from 'react';
import PayrollCalculator from './PayrollCalculator';

export const metadata = {
  title: 'Time & Payroll Cost Calculator · Pro Plan',
};

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0a0c0f]" />}>
      <PayrollCalculator />
    </Suspense>
  );
}
