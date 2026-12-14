// =============================================================================
// CATÁLOGO DE MONEDAS — FUENTE ÚNICA (módulo PURO, sin dependencias)
// -----------------------------------------------------------------------------
// Los valores patrimoniales del inventario se guardan SIEMPRE en pesos
// argentinos (ARS). Este módulo define cómo se presentan cuando el usuario
// elige otra moneda preferida en su perfil:
//   · símbolo, etiqueta y formato regional (locale / decimales),
//   · tasa de referencia ARS por 1 unidad de cada moneda.
//
// Las tasas son de REFERENCIA y viven acá en un único lugar: si cambian, se
// actualiza esta tabla y toda la app (dashboard, objetos, tarjetas) las toma.
// Sirve en cliente y en frontmatter SSR (ej. opciones del selector de Perfil).
// =============================================================================

export type CodigoMoneda = 'ARS' | 'USD' | 'EUR' | 'BRL' | 'CLP';

export interface MonedaInfo {
  /** Código ISO de 3 letras (se persiste en CustomUser.moneda_preferida). */
  codigo: CodigoMoneda;
  /** Nombre legible para el selector de Perfil. */
  etiqueta: string;
  /** Símbolo que precede a los importes formateados. */
  simbolo: string;
  /** Configuración regional para separadores de miles y decimales. */
  locale: string;
  /** Cantidad fija de decimales a mostrar (CLP no usa decimales). */
  decimales: number;
  /** Cuántas unidades de ARS equivalen a 1 unidad de esta moneda. */
  arsPorUnidad: number;
}

export const MONEDA_POR_DEFECTO: CodigoMoneda = 'ARS';

// Tasas de referencia (1 unidad de la moneda = X ARS). Actualizar acá.
export const MONEDAS: readonly MonedaInfo[] = [
  { codigo: 'ARS', etiqueta: 'Peso argentino', simbolo: '$', locale: 'es-AR', decimales: 2, arsPorUnidad: 1 },
  { codigo: 'USD', etiqueta: 'Dólar estadounidense', simbolo: 'US$', locale: 'es-AR', decimales: 2, arsPorUnidad: 1200 },
  { codigo: 'EUR', etiqueta: 'Euro', simbolo: '€', locale: 'es-AR', decimales: 2, arsPorUnidad: 1300 },
  { codigo: 'BRL', etiqueta: 'Real brasileño', simbolo: 'R$', locale: 'pt-BR', decimales: 2, arsPorUnidad: 210 },
  { codigo: 'CLP', etiqueta: 'Peso chileno', simbolo: '$', locale: 'es-AR', decimales: 0, arsPorUnidad: 1.25 },
];

/** ¿El valor es un código de moneda soportado? (acepta minúsculas). */
export function esCodigoMoneda(valor: unknown): valor is CodigoMoneda {
  if (typeof valor !== 'string') return false;
  const codigo = valor.trim().toUpperCase();
  return MONEDAS.some((m) => m.codigo === codigo);
}

/** Info de una moneda; ante un código desconocido cae a la moneda por defecto. */
export function infoMoneda(codigo: string | null | undefined): MonedaInfo {
  const normalizado = String(codigo ?? '').trim().toUpperCase();
  return (
    MONEDAS.find((m) => m.codigo === normalizado)
    || MONEDAS.find((m) => m.codigo === MONEDA_POR_DEFECTO)!
  );
}

/** Convierte un importe en ARS a la moneda indicada (sin redondear). */
export function convertirDesdeARS(montoARS: number, codigo: string | null | undefined): number {
  const info = infoMoneda(codigo);
  return montoARS / info.arsPorUnidad;
}
