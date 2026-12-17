export type BarberOption = {
  id: string;
  name: string;
  photoUrl: string | null;
  active: boolean;
  serviceIds: string[];
};

export type ServiceOption = {
  id: string;
  name: string;
  active: boolean;
  priceCents: number;
  durationMin: number;
};

export function activeBarbersForService(barbers: BarberOption[], serviceId: string): BarberOption[] {
  if (!serviceId) return barbers.filter((barber) => barber.active);
  return barbers.filter((barber) => barber.active && barber.serviceIds.includes(serviceId));
}

export const CLOSED_REASON_MESSAGES: Record<string, string> = {
  closed: 'A barbearia não atende neste dia.',
  schedule: 'O profissional não atende neste dia.',
  past: 'Este dia já passou.',
  advance: 'Data além do limite de agendamento.',
  service: 'Serviço indisponível ou não realizado por este profissional.',
  barber: 'Profissional indisponível.',
};
