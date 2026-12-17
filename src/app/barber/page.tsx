import type { Metadata } from 'next';
import { BarberDashboard } from '@/components/barber/BarberDashboard';

export const metadata: Metadata = { title: 'Minha agenda' };

export default function BarberHomePage() {
  return <BarberDashboard />;
}
