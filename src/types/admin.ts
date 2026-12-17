import type {
  AppointmentStatus, Barber, BarberSchedule, BusinessHour, PaymentMethod, Settings,
} from './index';
import type { GalleryItem, Review, Service } from './index';

export type AdminAppointment = {
  id: string;
  code: string;
  clientId: string;
  barberId: string;
  serviceId: string;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  priceCents: number;
  durationMin: number;
  notes: string | null;
  internalNotes: string | null;
  source: string;
  cancellationReason: string | null;
  rescheduleCount: number;
  createdAt: string;
  clientName: string;
  clientPhone: string | null;
  clientEmail: string | null;
  barberName: string;
  serviceName: string;
  paymentId: string | null;
  paymentStatus: 'paid' | 'refunded' | null;
  paymentAmountCents: number | null;
  paymentMethod: PaymentMethod | null;
  paymentPaidAt: string | null;
};

export type AdminClient = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  isDemo: boolean;
  createdAt: string;
  appointmentsCount: number;
  lastVisitAt: string | null;
  totalSpentCents: number;
  upcomingCount: number;
  points: number;
  tier: 'bronze' | 'silver' | 'gold';
};

export type AdminClientHistoryItem = {
  id: string;
  code: string;
  startsAt: string;
  status: AppointmentStatus;
  priceCents: number;
  serviceName: string;
  barberName: string;
  paymentStatus: 'paid' | 'refunded' | null;
  paymentAmountCents: number | null;
  paymentMethod: PaymentMethod | null;
};

export type AdminClientDetail = AdminClient & { history: AdminClientHistoryItem[] };

export type AdminService = Service & {
  upcomingCount: number;
  barbersCount: number;
};

export type AdminBarberStats = {
  appointmentsMonth: number;
  completedMonth: number;
  revenueMonthCents: number;
  upcomingCount: number;
};

export type AdminBlock = {
  id: string;
  barberId: string;
  barberName: string;
  startAt: string;
  endAt: string;
  type: 'day_off' | 'vacation' | 'block';
  reason: string | null;
  createdAt: string;
};

export type AdminBarber = Barber & {
  email: string | null;
  phone: string | null;
  hasLogin: boolean;
  userActive: boolean;
  nameLocked: boolean;
  permissions: import('./barber-management').BarberPermissions;
  schedule: BarberSchedule[];
  stats: AdminBarberStats;
  upcomingBlocks: AdminBlock[];
};

export type AdminReview = Review;

export type AdminGalleryItem = GalleryItem;

export type AdminFinancePayment = {
  id: string;
  appointmentId: string;
  appointmentCode: string;
  appointmentStartsAt: string;
  appointmentStatus: AppointmentStatus;
  clientName: string;
  barberId: string;
  barberName: string;
  serviceName: string;
  amountCents: number;
  method: PaymentMethod;
  status: 'paid' | 'refunded';
  paidAt: string;
  notes: string | null;
  refundedAt: string | null;
  isDemo: boolean;
};

export type AdminFinanceUnpaid = {
  appointmentId: string;
  code: string;
  startsAt: string;
  priceCents: number;
  clientName: string;
  barberName: string;
  serviceName: string;
};

export type AdminFinanceResponse = {
  period: { from: string; to: string; timezone: string };
  summary: {
    paidRevenueCents: number;
    paidCount: number;
    refundedCents: number;
    refundedCount: number;
    averageTicketCents: number;
    byMethod: Array<{ method: PaymentMethod; revenueCents: number; count: number }>;
    byBarber: Array<{ barberId: string; barberName: string; revenueCents: number; count: number }>;
  };
  series: Array<{ date: string; revenueCents: number; count: number }>;
  payments: AdminFinancePayment[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
  unpaid: AdminFinanceUnpaid[];
  unpaidCount: number;
  unpaidTotalCents: number;
};

export type AdminDashboardData = {
  generatedAt: string;
  timezone: string;
  todayStr: string;
  monthLabel: string;
  today: {
    revenueCents: number;
    paidCount: number;
    appointmentsTotal: number;
    appointmentsActive: number;
    byStatus: Record<string, number>;
  };
  month: {
    revenueCents: number;
    paidCount: number;
    refundedCents: number;
    refundedCount: number;
    appointmentsCount: number;
    completedCount: number;
    cancelledCount: number;
    averageTicketCents: number;
  };
  pending: {
    unpaidCompletedCount: number;
    unpaidCompletedCents: number;
    expectedNext7DaysCents: number;
    expectedNext7DaysCount: number;
  };
  topServices: Array<{ name: string; paidCount: number; revenueCents: number }>;
  barbers: Array<{
    id: string; name: string; photoUrl: string | null; appointmentsCount: number; completedCount: number; revenueCents: number; paidCount: number;
  }>;
  series: Array<{ date: string; revenueCents: number; paidCount: number; appointments: number; completed: number }>;
  upcoming: Array<{
    id: string; code: string; startsAt: string; endsAt: string; status: AppointmentStatus; priceCents: number;
    clientName: string; clientPhone: string | null; barberName: string; serviceName: string; paymentStatus: 'paid' | 'refunded' | null;
  }>;
  activity: Array<{
    id: string; action: string; entityType: string | null; entityId: string | null; actorRole: string; metadata: Record<string, unknown>; createdAt: string;
  }>;
};

export type AppointmentsResponse = {
  items: AdminAppointment[];
  summary: {
    total: number;
    scheduled: number;
    confirmed: number;
    inProgress: number;
    completed: number;
    cancelled: number;
    noShow: number;
    completedValueCents: number;
    activeValueCents: number;
  };
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
};

export type AdminSettingsBundle = {
  settings: Settings;
  businessHours: BusinessHour[];
};

export type BarberDashboardData =
  | { linked: false }
  | {
      linked: true;
      todayStr: string;
      timezone: string;
      settings: { businessName: string; cancellationHours: number; rescheduleHours: number };
      barber: {
        id: string;
        name: string;
        photoUrl: string | null;
        bio: string;
        specialties: string[];
        active: boolean;
        serviceNames: string[];
        schedule: BarberSchedule[];
      };
      stats: {
        todayCount: number;
        todayDone: number;
        upcomingCount: number;
        monthCompletedCount: number;
        monthRevenueCents: number;
        monthPaidCount: number;
      };
      items: AdminAppointment[];
    };

export type AdminListResponse<T> = {
  items: T[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
};
