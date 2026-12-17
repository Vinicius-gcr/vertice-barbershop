import type { Metadata } from 'next';
import { BarberHistory } from '@/components/barber/BarberHistory';

export const metadata: Metadata = { title: 'Histórico de alterações' };

export default function BarberHistoryPage() {
  return <BarberHistory />;
}
