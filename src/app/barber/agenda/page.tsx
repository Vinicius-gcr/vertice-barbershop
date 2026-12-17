import type { Metadata } from 'next';
import { BarberAgenda } from '@/components/barber/BarberAgenda';

export const metadata: Metadata = { title: 'Minha agenda' };

export default function BarberAgendaPage() {
  return <BarberAgenda />;
}
