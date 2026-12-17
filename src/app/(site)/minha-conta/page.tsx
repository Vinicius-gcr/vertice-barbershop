import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AccountDashboard } from '@/components/account/AccountDashboard';
import { getAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { fetchSettings, mapBarber } from '@/lib/data';
import { evaluateBookingPolicy, mapPublicBooking } from '@/lib/bookings';
import { addDaysToDateStr, dateStrInTz } from '@/lib/format';
import { fetchClientLoyalty } from '@/lib/loyalty';
import { fetchClientReviews } from '@/lib/reviews';

export const metadata: Metadata = {
  title: 'Minha conta',
  description: 'Veja seus agendamentos, reagende ou cancele reservas e mantenha seus dados em dia.',
  robots: { index: false, follow: false },
};

export default async function AccountPage() {
  const auth = await getAuth();
  if (!auth.user || !auth.userId) redirect('/entrar?next=/minha-conta');
  if (auth.user.role !== 'client') redirect(auth.user.role === 'admin' ? '/admin' : '/barber');
  const user = auth.user;

  const ctx = { userId: auth.userId, role: auth.role };

  const data = await withContext(ctx, async (client) => {
    const settings = await fetchSettings(client);
    const [apptRes, barberRes, linkRes, prefRes] = await Promise.all([
      client.query(
        `select a.*, c.name as client_name, c.email as client_email, c.phone as client_phone,
                coalesce(b.name, 'Profissional') as barber_name, b.photo_url as barber_photo_url,
                coalesce(s.name, 'Serviço') as service_name, coalesce(s.duration_min, a.duration_min) as service_duration_min
         from appointments a
         join clients c on c.id = a.client_id
         left join barbers b on b.id = a.barber_id
         left join services s on s.id = a.service_id
         where a.client_id = app_client_id()
         order by a.starts_at desc
         limit 80`,
      ),
      client.query('select * from barbers where active = true order by sort_order asc, name asc'),
      client.query('select barber_id, service_id from barber_services'),
      client.query('select pref_email_reminders, pref_whatsapp_reminders, pref_promotions, pref_public_reviews from users where id = $1', [user.id]),
    ]);

    const links = new Map<string, string[]>();
    for (const row of linkRes.rows) {
      const current = links.get(row.barber_id) ?? [];
      current.push(row.service_id);
      links.set(row.barber_id, current);
    }
    const barbers = barberRes.rows.map((row) => mapBarber(row, links.get(row.id) ?? []));
    const items = apptRes.rows.map((row) => {
      const booking = mapPublicBooking(row);
      return { booking, policy: evaluateBookingPolicy(booking, settings) };
    });
    const todayStr = dateStrInTz(new Date(), settings.timezone);

    const clientIdRes = await client.query<{ id: string | null }>('select app_client_id() as id');
    const [loyalty, reviewData] = await Promise.all([
      fetchClientLoyalty(client, settings, clientIdRes.rows[0]?.id ?? ''),
      fetchClientReviews(client),
    ]);

    const prefRow = prefRes.rows[0] as {
      pref_email_reminders?: boolean;
      pref_whatsapp_reminders?: boolean;
      pref_promotions?: boolean;
      pref_public_reviews?: boolean;
    } | undefined;

    return {
      settings,
      items,
      barbers,
      todayStr,
      maxDateStr: addDaysToDateStr(todayStr, settings.maxAdvanceDays),
      loyalty,
      reviewData,
      prefs: {
        emailReminders: prefRow?.pref_email_reminders ?? true,
        whatsappReminders: prefRow?.pref_whatsapp_reminders ?? true,
        promotions: prefRow?.pref_promotions ?? true,
        publicReviews: prefRow?.pref_public_reviews ?? true,
      },
    };
  });

  return (
    <AccountDashboard
      user={{ id: user.id, name: user.name, email: user.email, phone: user.phone, prefs: data.prefs }}
      items={data.items}
      settings={data.settings}
      barbers={data.barbers}
      todayStr={data.todayStr}
      maxDateStr={data.maxDateStr}
      loyalty={data.loyalty}
      initialReviews={data.reviewData.reviews}
      initialReviewable={data.reviewData.reviewable}
    />
  );
}
