import type { BarberSchedule } from './index';
import type { AdminAppointment } from './admin';

export type LoyaltyTier = 'bronze' | 'silver' | 'gold';
export type LoyaltyTxType = 'earn' | 'redeem' | 'reversal' | 'adjustment' | 'expire';
export type RedemptionStatus = 'active' | 'used' | 'expired' | 'cancelled';
export type RewardDiscountType = 'fixed' | 'percent' | 'free_service';
export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export type Reward = {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  pointsCost: number;
  discountType: RewardDiscountType;
  discountValue: number;
  serviceId: string | null;
  serviceName: string | null;
  rules: string;
  validityDays: number | null;
  availableFrom: string | null;
  availableUntil: string | null;
  active: boolean;
  sortOrder: number;
  isDemo: boolean;
  createdAt: string;
};

export type RewardWithAvailability = Reward & {
  canRedeem: boolean;
  missingPoints: number;
  unavailableReason: string | null;
};

export type RewardRedemption = {
  id: string;
  clientId: string;
  clientName?: string | null;
  rewardId: string;
  rewardName: string;
  pointsSpent: number;
  code: string;
  status: RedemptionStatus;
  expiresAt: string | null;
  usedAt: string | null;
  cancelledAt: string | null;
  discountType: RewardDiscountType;
  discountValue: number;
  serviceId: string | null;
  serviceName?: string | null;
  rules: string;
  isDemo: boolean;
  createdAt: string;
};

export type LoyaltyTransaction = {
  id: string;
  clientId: string;
  clientName?: string | null;
  type: LoyaltyTxType;
  points: number;
  description: string;
  appointmentId: string | null;
  paymentId: string | null;
  redemptionId: string | null;
  expiresAt: string | null;
  isDemo: boolean;
  createdAt: string;
};

export type LoyaltyTierInfo = {
  key: LoyaltyTier;
  label: string;
  minCents: number;
  benefits: string;
  reached: boolean;
};

export type ClientLoyaltyData = {
  enabled: boolean;
  pointsPerReal: number;
  expiryDays: number;
  balance: number;
  totalEarned: number;
  totalRedeemed: number;
  totalExpired: number;
  netSpentCents: number;
  tier: LoyaltyTier;
  tiers: LoyaltyTierInfo[];
  nextTier: { key: LoyaltyTier; label: string; minCents: number; remainingCents: number; progressPercent: number } | null;
  expiringSoon: { points: number; expiresAt: string } | null;
  transactions: LoyaltyTransaction[];
  redemptions: RewardRedemption[];
  rewards: RewardWithAvailability[];
};

export type MyReview = {
  id: string;
  appointmentId: string;
  appointmentCode: string;
  rating: number;
  barberRating: number;
  comment: string | null;
  visible: boolean;
  hiddenReason: string | null;
  reply: string | null;
  repliedAt: string | null;
  barberName: string;
  serviceName: string;
  appointmentStartsAt: string;
  createdAt: string;
  isDemo: boolean;
};

export type ReviewableAppointment = {
  id: string;
  code: string;
  startsAt: string;
  endsAt: string;
  barberName: string;
  serviceName: string;
  priceCents: number;
};

export type PublicReviewComment = {
  id: string;
  barberId: string;
  barberName: string;
  serviceName: string;
  rating: number;
  barberRating: number;
  comment: string;
  displayName: string;
  createdAt: string;
};

export type PublicBarberRating = { avgRating: number; avgBarberRating: number; total: number };

export type PublicReviewSummary = {
  avgRating: number;
  avgBarberRating: number;
  total: number;
  byBarber: Record<string, PublicBarberRating>;
  comments: PublicReviewComment[];
};

export type ReviewReportItem = {
  id: string;
  reason: string;
  details: string | null;
  status: 'open' | 'dismissed' | 'upheld';
  resolutionNote: string | null;
  resolvedAt: string | null;
  createdAt: string;
  reporterName: string | null;
};

export type AdminAppointmentReview = {
  id: string;
  appointmentId: string;
  appointmentCode: string;
  clientId: string;
  clientName: string;
  clientEmail: string | null;
  barberId: string;
  barberName: string;
  serviceId: string;
  serviceName: string;
  rating: number;
  barberRating: number;
  comment: string | null;
  visible: boolean;
  hiddenReason: string | null;
  hiddenAt: string | null;
  reply: string | null;
  repliedAt: string | null;
  reportedCount: number;
  openReports: number;
  isDemo: boolean;
  createdAt: string;
  reports: ReviewReportItem[];
};

export type BarberReviewItem = {
  id: string;
  rating: number;
  barberRating: number;
  comment: string | null;
  visible: boolean;
  reply: string | null;
  repliedAt: string | null;
  createdAt: string;
  serviceName: string;
  clientDisplay: string;
};

export type BarberCommissionItem = {
  paymentId: string;
  paidAt: string;
  appointmentCode: string;
  serviceName: string;
  amountCents: number;
  commissionPercent: number;
  commissionCents: number;
};

export type BarberPerformance = {
  todayStr: string;
  timezone: string;
  barber: {
    id: string;
    name: string;
    email: string;
    photoUrl: string | null;
    bio: string;
    specialties: string[];
    active: boolean;
    commissionPercent: number;
    services: string[];
    schedule: BarberSchedule[];
  };
  stats: {
    todayCount: number;
    todayCompleted: number;
    monthCompleted: number;
    monthRevenueCents: number;
    monthCommissionCents: number;
    monthTicketCents: number;
    monthPaidCount: number;
    weekRevenueCents: number;
    weekCommissionCents: number;
    upcomingCount: number;
  };
  rating: { avgRating: number; avgBarberRating: number; total: number };
  monthly: Array<{ month: string; label: string; revenueCents: number; commissionCents: number; completed: number }>;
  topServices: Array<{ name: string; count: number; revenueCents: number }>;
  commissions: BarberCommissionItem[];
  reviews: BarberReviewItem[];
  today: AdminAppointment[];
};

export type AvailabilityRequest = {
  id: string;
  barberId: string;
  barberName?: string | null;
  type: 'day_off' | 'vacation' | 'block';
  startAt: string;
  endAt: string;
  reason: string;
  status: RequestStatus;
  reviewNote: string | null;
  reviewedAt: string | null;
  scheduleBlockId: string | null;
  isDemo: boolean;
  createdAt: string;
};

export type AdminLoyaltyConfig = {
  loyaltyEnabled: boolean;
  pointsPerReal: number;
  expiryDays: number;
  tierSilverMinCents: number;
  tierGoldMinCents: number;
  tierBronzeBenefits: string;
  tierSilverBenefits: string;
  tierGoldBenefits: string;
  defaultCommissionPercent: number;
  barbers: Array<{ id: string; name: string; commissionPercent: number | null; effectivePercent: number }>;
};

export type AdminLoyaltyClient = {
  clientId: string;
  name: string;
  email: string | null;
  phone: string | null;
  points: number;
  totalEarned: number;
  totalSpentCents: number;
  tier: LoyaltyTier;
  lastVisitAt: string | null;
  isDemo: boolean;
};
