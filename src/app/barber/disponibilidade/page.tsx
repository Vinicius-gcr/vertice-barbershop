import type { Metadata } from 'next';
import { BarberAvailability } from '@/components/barber/BarberAvailability';

export const metadata: Metadata = { title: 'Disponibilidade' };

export default function BarberAvailabilityPage() {
  return <BarberAvailability />;
}
