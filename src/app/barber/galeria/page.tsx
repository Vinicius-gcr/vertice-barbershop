import type { Metadata } from 'next';
import { BarberGallery } from '@/components/barber/BarberGallery';

export const metadata: Metadata = { title: 'Minha galeria' };

export default function BarberGalleryPage() {
  return <BarberGallery />;
}
