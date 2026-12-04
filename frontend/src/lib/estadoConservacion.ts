// =============================================================================
// BADGE DEL ESTADO DE CONSERVACIÓN — PRESENTACIÓN ÚNICA
// -----------------------------------------------------------------------------
// El enum `EstadoConservacion` es único en el backend, pero el rótulo + las
// clases Tailwind se reimplementaban con paletas divergentes en 5 lugares
// (`green-700`, `emerald-800`, `yellow-700` y hasta el slug crudo `muy_malo`),
// así que el MISMO objeto se veía distinto en /objetos, /objetos/<id> y
// /contenedores/<id> (auditoría §2.4).
//
// Acá vive la ÚNICA derivación posible: `ETIQUETA_ESTADO`
// (lib/listadoObjetosPiezas.ts) sigue siendo la fuente de verdad del texto y
// del color; este módulo sólo la expone con una API estable para que ninguna
// pantalla vuelva a declarar su propio mapa.
// =============================================================================

import { ETIQUETA_ESTADO } from './listadoObjetosPiezas';
import { escapeHtml } from './escapeHtml';

/** Clases del chip de estado REUTILIZABLES (las pinta la paleta compartida). */
const CLASES_BADGE = 'text-xs px-2 py-0.5 rounded-full font-medium';
/** Presentación por defecto de un valor desconocido (nunca se pierde el dato). */
const ESTADO_DESCONOCIDO: { texto: string; clase: string } = {
  texto: '—',
  clase: 'bg-gray-100 text-gray-700',
};

/**
 * Rótulo + clase de color de un estado de conservación.
 * Delega SIEMPRE en `ETIQUETA_ESTADO`; un valor fuera del enum cae en un chip
 * gris con el texto crudo recibido (comportamiento anterior de /objetos/<id>).
 */
export function etiquetaEstado(estado: string | null | undefined): { texto: string; clase: string } {
  const clave = String(estado ?? '').trim();
  const configurada = ETIQUETA_ESTADO[clave];
  if (configurada) return configurada;
  if (!clave) return ESTADO_DESCONOCIDO;
  return { texto: clave, clase: ESTADO_DESCONOCIDO.clase };
}

/** Sólo las clases de color (para pintar un nodo propio sin duplicar el chip). */
export function claseEstado(estado: string | null | undefined): string {
  return etiquetaEstado(estado).clase;
}

/** HTML del chip de estado, idéntico en todas las pantallas. */
export function badgeEstadoHtml(estado: string | null | undefined): string {
  const { texto, clase } = etiquetaEstado(estado);
  return `<span class="${CLASES_BADGE} ${clase}">${escapeHtml(texto)}</span>`;
}
