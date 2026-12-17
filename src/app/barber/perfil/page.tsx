import type { Metadata } from 'next';
import { BarberProfile } from '@/components/barber/BarberProfile';

export const metadata: Metadata = { title: 'Meu perfil' };

export default function BarberProfilePage() {
  return <BarberProfile />;
}
