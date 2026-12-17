import type { Metadata } from 'next';
import { BarberPerformance } from '@/components/barber/BarberPerformance';

export const metadata: Metadata = { title: 'Meu desempenho' };

export default function BarberPerformancePage() {
  return <BarberPerformance />;
}
