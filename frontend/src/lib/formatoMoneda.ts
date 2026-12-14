// =============================================================================
// FORMATEO DE MONEDA — helper ÚNICO del frontend
// -----------------------------------------------------------------------------
// Los importes del backend llegan como decimales en string («1234.56») o como
// number, SIEMPRE en pesos argentinos (ARS). Todas las pantallas los muestran
// en la MONEDA PREFERIDA del usuario (CustomUser.moneda_preferida, guardada en
// la caché de sesión): símbolo, decimales y conversión salen de lib/monedas.ts.
//
// Antes cada módulo (tarjetas de Decisiones, escáner QR, modal de publicación)
// repetía su propio formateador con pequeñas variantes. Ahora viven acá y los
// módulos importan (re-exportando con su nombre histórico cuando lo exponían).
//
// Seguro en SSR: sin usuario cacheado (o en el servidor) usa ARS.
// =============================================================================

import { getCachedUser } from '../services/auth/session';
import {
  MONEDA_POR_DEFECTO,
  convertirDesdeARS,
  esCodigoMoneda,
  infoMoneda,
  type CodigoMoneda,
} from './monedas';

/** Valor sin importe (nulo, vacío o no numérico) que muestran las tarjetas. */
export const SIN_VALOR_MONETARIO = '—';

/** Moneda elegida por el usuario logueado (ARS si no hay preferencia válida). */
export function monedaPreferidaActual(): CodigoMoneda {
  try {
    const preferida = getCachedUser()?.moneda_preferida;
    return esCodigoMoneda(preferida) ? preferida : MONEDA_POR_DEFECTO;
  } catch {
    return MONEDA_POR_DEFECTO;
  }
}

/**
 * Formatea un importe que YA está expresado en `moneda` (no convierte).
 * Se usa para valores externos al inventario ARS, como ventas históricas que
 * conservan su propia moneda (VentaObjeto.moneda).
 */
export function formatearMontoEnMoneda(
  valor: string | number | null | undefined,
  moneda?: string | null,
): string {
  if (valor === null || valor === undefined || valor === '') return SIN_VALOR_MONETARIO;
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return SIN_VALOR_MONETARIO;
  const info = infoMoneda(moneda);
  const abs = Math.abs(numero).toLocaleString(info.locale, {
    minimumFractionDigits: info.decimales,
    maximumFractionDigits: info.decimales,
  });
  const signo = numero < 0 ? '-' : '';
  return `${signo}${info.simbolo}${abs}`;
}

/**
 * Importe del inventario (en ARS) convertido y formateado en la moneda elegida
 * (o en la moneda explícita si se pasa como segundo argumento). Devuelve «—»
 * ante valores vacíos o no numéricos.
 */
export function formatearMoneda(
  valor: string | number | null | undefined,
  moneda?: string | null,
): string {
  if (valor === null || valor === undefined || valor === '') return SIN_VALOR_MONETARIO;
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return SIN_VALOR_MONETARIO;
  const codigo = esCodigoMoneda(moneda) ? moneda : monedaPreferidaActual();
  return formatearMontoEnMoneda(convertirDesdeARS(numero, codigo), codigo);
}
