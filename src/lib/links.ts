import { onlyDigits } from './format';
import type { Settings } from '@/types';

export function whatsappHref(phone: string, message?: string) {
  let digits = onlyDigits(phone);
  if (!digits) return '';
  if (digits.length <= 11 && !digits.startsWith('55')) digits = `55${digits}`;
  const query = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${digits}${query}`;
}

export function instagramHref(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://instagram.com/${trimmed.replace(/^@/, '')}`;
}

export function socialHref(value: string, base: string) {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${base}${trimmed.replace(/^@/, '')}`;
}

export function fullAddress(settings: Settings) {
  const street = [settings.addressStreet, settings.addressNumber].filter(Boolean).join(', ');
  const parts = [
    street,
    settings.addressComplement,
    settings.addressNeighborhood,
    [settings.addressCity, settings.addressState].filter(Boolean).join(' - '),
    settings.addressPostalCode,
  ].filter(Boolean);
  return parts.join(', ');
}

export function shortAddress(settings: Settings) {
  return [settings.addressStreet, settings.addressNumber].filter(Boolean).join(', ');
}

export function mapsEmbedUrl(settings: Settings) {
  return `https://www.google.com/maps?q=${encodeURIComponent(fullAddress(settings))}&output=embed`;
}

export function mapsDirectionsUrl(settings: Settings) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(fullAddress(settings))}`;
}
