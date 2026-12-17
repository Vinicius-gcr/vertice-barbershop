import type { Metadata } from 'next';
import { BarberPromotions } from '@/components/barber/BarberPromotions';

export const metadata: Metadata = { title: 'Preços e promoções' };

export default function BarberPromotionsPage() {
  return <BarberPromotions />;
}
