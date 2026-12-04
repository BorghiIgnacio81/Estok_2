// =============================================================================
// FORMATEO DE FECHAS — helper ÚNICO del frontend
// -----------------------------------------------------------------------------
// Las fechas del backend llegan como ISO 8601 («2026-04-12T15:04:05Z»). Todas
// las pantallas mostraban su propio `toLocaleDateString(...)` con opciones
// distintas (y en `tablaObjetosRender` un troceado manual del string), así que
// el MISMO dato se veía con formatos diferentes (auditoría §2.5).
//
// Módulo 100% puro y sin dependencias (mismo criterio que lib/formatoMoneda.ts):
// sirve en cliente y en frontmatter SSR.
//
// DOS SEMÁNTICAS, A PROPÓSITO:
// - `fechaCorta`/`fechaLarga`/`fechaHoraCorta` convierten con `new Date(...)` y
//   muestran la fecha en la zona horaria del navegador (lo que hacía la mayoría
//   de las pantallas).
// - `fechaCortaSinZona` toma los 10 primeros caracteres del ISO (aaaa-mm-dd tal
//   como lo guarda el backend) y NO convierte: es lo que hacía la tabla de
//   /objetos, que así evitaba el corrimiento de un día en los registros creados
//   cerca de la medianoche UTC. Se conserva ese comportamiento por separado en
//   lugar de unificarlo a ciegas.
// =============================================================================

/** Texto por defecto cuando no hay fecha válida. */
export const SIN_FECHA = '—';

type ValorFecha = string | number | Date | null | undefined;

/** Convierte el valor a Date, o `null` si es nulo, vacío o inválido. */
function aFecha(valor: ValorFecha): Date | null {
  if (valor === null || valor === undefined || valor === '') return null;
  const fecha = valor instanceof Date ? valor : new Date(valor);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

/** Fecha corta es-AR con 2 dígitos: «04/12/2026». */
export function fechaCorta(valor: ValorFecha, vacio: string = SIN_FECHA): string {
  const fecha = aFecha(valor);
  if (!fecha) return vacio;
  return fecha.toLocaleDateString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

/** Fecha larga es-AR: «4 de diciembre de 2026». */
export function fechaLarga(valor: ValorFecha, vacio: string = SIN_FECHA): string {
  const fecha = aFecha(valor);
  if (!fecha) return vacio;
  return fecha.toLocaleDateString('es-AR', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

/** Fecha + hora corta es-AR: «4 dic, 14:30». */
export function fechaHoraCorta(valor: ValorFecha, vacio: string = SIN_FECHA): string {
  const fecha = aFecha(valor);
  if (!fecha) return vacio;
  return fecha.toLocaleDateString('es-AR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Fecha corta «dd/mm/aaaa» tomada del PREFIJO del ISO (sin conversión de zona
 * horaria). Devuelve `vacio` si el string no tiene la forma aaaa-mm-dd.
 */
export function fechaCortaSinZona(valor: ValorFecha, vacio: string = SIN_FECHA): string {
  const iso = String(valor ?? '').trim();
  const partes = iso.slice(0, 10).split('-');
  if (partes.length !== 3 || partes.some((parte) => !parte)) return vacio;
  return `${partes[2]}/${partes[1]}/${partes[0]}`;
}
