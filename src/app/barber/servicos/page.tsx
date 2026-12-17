import type { Metadata } from 'next';
import { BarberServices } from '@/components/barber/BarberServices';

export const metadata: Metadata = { title: 'Meus serviços' };

export default function BarberServicesPage() {
  return <BarberServices />;
}
