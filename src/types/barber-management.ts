import type { BarberSchedule, PublicBarberOffer } from './index';
import type { RequestStatus } from './expansion';

export type PromoType = 'percent' | 'fixed' | 'price';

export type BarberPermissions = {
  editServices: boolean;
  editPrices: boolean;
  createDiscounts: boolean;
  addPhotos: boolean;
  editPublicProfile: boolean;
  manageGallery: boolean;
  manageAvailability: boolean;
};

export type BarberPermissionKey = keyof BarberPermissions;

export type BarberPromoConfig = {
  enabled: boolean;
  type: PromoType | null;
  value: number | null;
  startsAt: string | null;
  endsAt: string | null;
};

export type BarberServiceItem = {
  serviceId: string;
  slug: string;
  name: string;
  catalogName: string;
  description: string;
  category: string;
  imageUrl: string | null;
  priceCents: number;
  catalogPriceCents: number;
  durationMin: number;
  catalogDurationMin: number;
  visible: boolean;
  active: boolean;
  catalogActive: boolean;
  createdByBarber: boolean;
  ownedByBarber: boolean;
  promo: BarberPromoConfig & {
    activeNow: boolean;
    priceCents: number | null;
  };
  effectivePriceCents: number;
  discountPercent: number;
  upcomingCount: number;
  canDelete: boolean;
  updatedAt: string;
};

export type BarberGalleryItem = {
  id: string;
  barberId: string;
  imageUrl: string;
  description: string;
  category: string;
  featured: boolean;
  visible: boolean;
  isProfilePhoto: boolean;
  sortOrder: number;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
};

export type BarberChangeHistoryItem = {
  id: number;
  barberId: string;
  barberName: string | null;
  actorUserId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorRole: string;
  category: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  serviceId: string | null;
  serviceName: string | null;
  field: string | null;
  oldValue: unknown;
  newValue: unknown;
  description: string;
  createdAt: string;
};

export type ScheduleChangeRequest = {
  id: string;
  barberId: string;
  barberName?: string | null;
  changes: BarberSchedule[];
  reason: string;
  status: RequestStatus;
  reviewNote: string | null;
  reviewedAt: string | null;
  isDemo: boolean;
  createdAt: string;
};

export type PublicBarberGalleryItem = {
  id: string;
  imageUrl: string;
  description: string;
  category: string;
  featured: boolean;
  isProfilePhoto: boolean;
};

export type BarberPublicProfile = {
  barber: {
    id: string;
    name: string;
    slug: string;
    bio: string;
    experience: string;
    photoUrl: string | null;
    specialties: string[];
    instagram: string | null;
    facebook: string | null;
    tiktok: string | null;
    website: string | null;
    active: boolean;
  };
  offers: PublicBarberOffer[];
  gallery: PublicBarberGalleryItem[];
  rating: { avgRating: number; avgBarberRating: number; total: number };
  schedule: BarberSchedule[];
};

export type BarberSelfProfile = {
  id: string;
  userId: string | null;
  name: string;
  slug: string;
  email: string | null;
  phone: string | null;
  photoUrl: string | null;
  bio: string;
  experience: string;
  specialties: string[];
  instagram: string | null;
  facebook: string | null;
  tiktok: string | null;
  website: string | null;
  nameLocked: boolean;
  active: boolean;
  commissionPercent: number | null;
  permissions: BarberPermissions;
};
