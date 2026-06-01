import { Suspense } from 'react';
import TasksCalculator from './TasksCalculator';

export const metadata = {
  title: 'Task Time Reduction Calculator · Pro Plan',
};

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0a0c0f]" />}>
      <TasksCalculator />
    </Suspense>
  );
}
