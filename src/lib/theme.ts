import type { CSSProperties } from 'react';
import type { Establishment } from '@/types';

// As utilities do Tailwind leem var(--color-copper*) em tempo de uso, então
// sobrescrever os tokens no wrapper do estabelecimento aplica a paleta salva
// no banco sem duplicar CSS. Valores padrão coincidem com @theme no globals.css.
export function brandThemeStyle(
  establishment: Pick<Establishment, 'colorPrimary' | 'colorSecondary' | 'colorDeep'>,
): CSSProperties {
  return {
    '--color-copper': establishment.colorPrimary,
    '--color-copper-soft': establishment.colorSecondary,
    '--color-copper-deep': establishment.colorDeep,
  } as CSSProperties;
}
