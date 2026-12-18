export type Role = 'admin' | 'barber' | 'client';
export type AppRole = Role | 'anon';

export type AuthContext = {
  userId: string | null;
  role: AppRole;
};

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: Role;
};

export type AuthState = AuthContext & {
  sessionId: string | null;
  user: SessionUser | null;
};

export type AppointmentStatus =
  | 'scheduled'
  | 'confirmed'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export type PaymentMethod = 'pix' | 'cash' | 'credit_card' | 'debit_card' | 'other';

export type Service = {
  id: string;
  name: string;
  slug: string;
  description: string;
  category: string;
  priceCents: number;
  durationMin: number;
  imageUrl: string | null;
  active: boolean;
  sortOrder: number;
  isDemo: boolean;
};

export type PublicBarberOffer = {
  serviceId: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  imageUrl: string | null;
  priceCents: number;
  effectivePriceCents: number;
  promoActive: boolean;
  promoLabel: string | null;
  durationMin: number;
};

export type Barber = {
  id: string;
  userId: string | null;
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
  sortOrder: number;
  isDemo: boolean;
  serviceIds?: string[];
  offers?: PublicBarberOffer[];
};

export type BusinessHour = {
  weekday: number;
  closed: boolean;
  openTime: string | null;
  closeTime: string | null;
  breakStart: string | null;
  breakEnd: string | null;
};

export type BarberSchedule = {
  weekday: number;
  isDayOff: boolean;
  startTime: string | null;
  endTime: string | null;
  breakStart: string | null;
  breakEnd: string | null;
};

export type Establishment = {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  logoUrl: string | null;
  coverUrl: string | null;
  colorPrimary: string;
  colorSecondary: string;
  colorDeep: string;
  addressStreet: string;
  addressNumber: string;
  addressComplement: string;
  addressNeighborhood: string;
  addressCity: string;
  addressState: string;
  addressPostalCode: string;
  phone: string;
  whatsapp: string;
  email: string;
  instagram: string;
  facebook: string;
  tiktok: string;
  publicPageEnabled: boolean;
  showAbout: boolean;
  showServices: boolean;
  showGallery: boolean;
  showTeam: boolean;
  showReviews: boolean;
  showContact: boolean;
  active: boolean;
};

export type Settings = {
  establishmentId: string;
  slug: string;
  businessName: string;
  tagline: string;
  description: string;
  logoUrl: string | null;
  coverUrl: string | null;
  colorPrimary: string;
  colorSecondary: string;
  colorDeep: string;
  publicPageEnabled: boolean;
  showAbout: boolean;
  showServices: boolean;
  showGallery: boolean;
  showTeam: boolean;
  showReviews: boolean;
  showContact: boolean;
  addressStreet: string;
  addressNumber: string;
  addressComplement: string;
  addressNeighborhood: string;
  addressCity: string;
  addressState: string;
  addressPostalCode: string;
  phone: string;
  whatsapp: string;
  email: string;
  instagram: string;
  facebook: string;
  tiktok: string;
  timezone: string;
  cancellationHours: number;
  rescheduleHours: number;
  minLeadMinutes: number;
  slotIntervalMin: number;
  maxAdvanceDays: number;
  autoConfirm: boolean;
  demoMode: boolean;
  loyaltyEnabled: boolean;
  loyaltyPointsPerReal: number;
  loyaltyExpiryDays: number;
  tierSilverMinCents: number;
  tierGoldMinCents: number;
  tierBronzeBenefits: string;
  tierSilverBenefits: string;
  tierGoldBenefits: string;
  defaultCommissionPercent: number;
};

export type Review = {
  id: string;
  clientName: string;
  rating: number;
  comment: string;
  serviceId: string | null;
  serviceName?: string | null;
  approved: boolean;
  featured: boolean;
  isDemo: boolean;
  createdAt: string;
};

export type GalleryItem = {
  id: string;
  imageUrl: string;
  title: string;
  caption: string;
  sortOrder: number;
  active: boolean;
  isDemo: boolean;
};

export type PublicBooking = {
  id: string;
  code: string;
  clientId: string;
  clientName: string;
  clientEmail: string | null;
  clientPhone: string | null;
  barberId: string;
  barberName: string;
  barberPhotoUrl: string | null;
  serviceId: string;
  serviceName: string;
  serviceDurationMin: number;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  priceCents: number;
  notes: string | null;
  source: string;
  rescheduleCount: number;
  createdAt: string;
};

export type AvailabilitySlot = {
  time: string;
  startsAt: string;
  period: 'morning' | 'afternoon' | 'evening';
};

export type AvailabilityResult = {
  date: string;
  weekday: number;
  closed: boolean;
  reason: string | null;
  slots: AvailabilitySlot[];
};
