import { getAuth } from '@/lib/auth';
import { getSettings, getSiteData } from '@/lib/data';
import { brandThemeStyle } from '@/lib/theme';
import { Header } from '@/components/site/Header';
import { Footer } from '@/components/site/Footer';
import { WhatsAppButton } from '@/components/site/WhatsAppButton';

export const dynamic = 'force-dynamic';

async function SiteFooter() {
  const data = await getSiteData();
  return <Footer settings={data.settings} services={data.services} hours={data.hours} />;
}

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const [auth, settings] = await Promise.all([getAuth(), getSettings()]);
  return (
    <div className="flex min-h-screen flex-col" style={brandThemeStyle(settings)}>
      <Header
        businessName={settings.businessName}
        logoUrl={settings.logoUrl}
        user={auth.user ? { name: auth.user.name, role: auth.user.role } : null}
      />
      <main className="flex-1">{children}</main>
      <SiteFooter />
      <WhatsAppButton phone={settings.whatsapp} />
    </div>
  );
}
