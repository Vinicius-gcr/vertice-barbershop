import type { Metadata } from 'next';
import { ReviewsManager } from '@/components/admin/ReviewsManager';

export const metadata: Metadata = { title: 'Depoimentos' };

export default function AdminReviewsPage() {
  return <ReviewsManager />;
}
