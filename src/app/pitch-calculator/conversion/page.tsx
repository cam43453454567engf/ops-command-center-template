import { Suspense } from 'react';
import ConversionCalculator from './ConversionCalculator';

export const metadata = {
  title: 'Conversion Rate Uplift Calculator · Pro Plan',
};

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0a0c0f]" />}>
      <ConversionCalculator />
    </Suspense>
  );
}
