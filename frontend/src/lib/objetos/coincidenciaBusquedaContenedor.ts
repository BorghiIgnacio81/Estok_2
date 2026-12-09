// =============================================================================
// BÚSQUEDA INCLUSIVA · PRESENTACIÓN DE UN CONTENEDOR QUE COINCIDE POR ETIQUETA
// -----------------------------------------------------------------------------
// El backend (`inventario/services/arbol_inventario_busqueda.py`) devuelve
// también las cajas y muebles cuyo NOMBRE, descripción, código QR/etiqueta u
// objeto espejo coincide con el término buscado, aunque ninguno de sus objetos
// internos coincida. Esos nodos viajan con `coincide_por_etiqueta = true` y con
// `contenido`/`objetos_count` recortados por el filtro.
//
// Consecuencia de presentación (única fuente de la regla en el cliente): no se
// puede rotular el estado real de la caja («Contenedor vacío») ni mostrar el
// conteo de objetos, porque ambos describen el recorte del filtro, no el
// inventario. La tarjeta muestra el badge de coincidencia y conserva el enlace
// «Abrir ↗» hacia /contenedores/<id>, donde se ve el inventario completo.
//
// Extraído de listadoObjetosRender.ts (disciplina de modularidad: ningún archivo
// de UI supera las 400 líneas). Capa 100% PURA.
// =============================================================================

import {
  badgeCoincidenciaBusquedaHtml,
  mensajeCajaVaciaHtml,
  mensajeCoincidenciaBusquedaHtml,
  sumarioCajaHtml,
  textoLoteEstimado,
} from '../cajaEstadoBadge';
import { esc, numerico } from '../listadoObjetosPiezas';
import type { NodoContenedor } from '../listadoObjetosPiezas';

/** ¿El contenedor entró al resultado por su PROPIA etiqueta y no por su contenido? */
export function coincidePorBusqueda(nodo: NodoContenedor): boolean {
  return nodo.coincide_por_etiqueta === true;
}

/**
 * Subtítulo de la tarjeta (tipo · material · lote · conteos).
 *
 * Con la coincidencia por etiqueta se OMITEN los conteos: serían «0 sub-caja(s)
 * · 0 objeto(s)» y describirían el recorte del filtro, no el contenido real.
 */
export function subtituloContenedor(
  nodo: NodoContenedor,
  tipoLabel: string,
  coincide: boolean,
): string {
  const lote = textoLoteEstimado(nodo);
  return [
    tipoLabel,
    nodo.material ? esc(nodo.material) : '',
    // FICHA DESCRIPTIVA: cantidad estimada del lote fotografiado (si existe).
    lote ? '📸 Lote: ' + lote : '',
    coincide
      ? ''
      : numerico(nodo.subcontenedores_count) + ' sub-caja(s) · ' + numerico(nodo.objetos_count) + ' objeto(s)',
  ].filter(Boolean).join(' · ');
}

/**
 * Sumario bajo el título: badge de estado de la caja (llena / con espacio /
 * vacía) o, si la coincidencia fue por etiqueta, el badge que la rotula.
 */
export function sumarioContenedorHtml(nodo: NodoContenedor, coincide: boolean): string {
  if (!coincide) return sumarioCajaHtml(nodo);
  return '<span class="mt-1 flex flex-wrap items-center gap-1.5">'
    + badgeCoincidenciaBusquedaHtml() + '</span>';
}

/** Mensaje del cuerpo de la tarjeta sin contenido desglosado. */
export function mensajeContenedorVacioHtml(nodo: NodoContenedor, coincide: boolean): string {
  return coincide ? mensajeCoincidenciaBusquedaHtml() : mensajeCajaVaciaHtml(nodo);
}
