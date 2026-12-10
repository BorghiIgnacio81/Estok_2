// =============================================================================
// RUTA JERÁRQUICA DEL OBJETO — MIGAS DE PAN DE LA FICHA (/objetos/<id>)
// -----------------------------------------------------------------------------
// PROBLEMA QUE RESUELVE
//   La ficha del objeto mostraba sólo el nombre del CONTENEDOR PADRE DIRECTO
//   («Estante 1»), así que el operador no sabía en qué propiedad, habitación ni
//   mueble estaba guardado. Ahora dibuja la cadena ASCENDENTE COMPLETA:
//
//     🏠 Casa Federación ➔ 🚪 Habitación Frente ➔ 🗄️ Ropero Empotrado
//       ➔ 🗄️ Espacio 4 ➔ 🗄️ Estante 1
//
// FUENTE DE DATOS (única, backend)
//   `ruta_jerarquica` del payload del objeto, resuelta por
//   `inventario/services/ubicacion_objeto.ruta_jerarquica_objeto` como lista de
//   segmentos `{tipo, id, nombre}` (estok → ubicación(es) → contenedor(es)).
//   El cliente NO re-resuelve jerarquías ni consulta la API: sólo pinta.
//
// FALLBACK (payload viejo o sin ruta)
//   `ubicacion_display` («Habitación · Mueble · Caja» ya resuelto por el
//   backend) y, en último caso, `contenedor_nombre`. Nunca se inventa un nivel:
//   sin datos la ficha conserva su estado «sin ubicación».
// =============================================================================

import { escapeHtml } from '../escapeHtml';

/** Segmento de la cadena jerárquica ascendente (propiedad raíz → hoja). */
export interface SegmentoRutaJerarquica {
  /** `estok` | `ubicacion` | `contenedor` | `espacio` (o '' en el fallback). */
  tipo: string;
  /** UUID real del nodo, cuando el backend lo expone (`null` en el fallback). */
  id: string | null;
  nombre: string;
}

/** Iconografía por tipo de nodo (misma lectura que el resto de la app). */
const ICONO_POR_TIPO: Record<string, string> = {
  estok: '🏠',
  ubicacion: '🚪',
  contenedor: '🗄️',
  espacio: '📦',
};

/** Separador de las migas de pan. */
const SEPARADOR = '➔';

/** Texto del backend cuando el objeto no tiene NINGUNA referencia espacial. */
const TEXTO_SIN_RUTA = 'Contenedor ausente';

/** Nombre limpio ('' si no aporta información). */
function nombreLimpio(valor: unknown): string {
  const texto = String(valor ?? '').trim();
  return texto === TEXTO_SIN_RUTA ? '' : texto;
}

/**
 * Normaliza el payload del backend a segmentos seguros.
 *
 * Acepta tanto objetos `{tipo, id, nombre}` como cadenas sueltas (payloads
 * legacy), y descarta los segmentos sin nombre para no pintar migas vacías.
 */
export function normalizarRutaJerarquica(crudo: unknown): SegmentoRutaJerarquica[] {
  if (!Array.isArray(crudo)) return [];
  const segmentos: SegmentoRutaJerarquica[] = [];
  for (const item of crudo) {
    if (typeof item === 'string') {
      const nombre = nombreLimpio(item);
      if (nombre) segmentos.push({ tipo: '', id: null, nombre });
      continue;
    }
    const dato = item as Record<string, unknown> | null;
    const nombre = nombreLimpio(dato?.nombre);
    if (!nombre) continue;
    segmentos.push({
      tipo: String(dato?.tipo ?? '').trim(),
      id: dato?.id != null ? String(dato.id) : null,
      nombre,
    });
  }
  return segmentos;
}

/**
 * RUTA de respaldo cuando el backend aún no expone `ruta_jerarquica`.
 *
 * `ubicacion_display` viaja como «Habitación · Mueble · Caja» (fuente única del
 * servidor): se usa tal cual, sin re-resolver jerarquías en el cliente.
 */
export function rutaDesdeDisplay(
  objeto: Record<string, any> | null | undefined,
): SegmentoRutaJerarquica[] {
  const display = nombreLimpio(objeto?.ubicacion_display);
  if (display) {
    return display
      .split('·')
      .map((parte) => nombreLimpio(parte))
      .filter(Boolean)
      .map((nombre) => ({ tipo: '', id: null, nombre }));
  }
  const directo = nombreLimpio(objeto?.contenedor_nombre);
  return directo ? [{ tipo: 'contenedor', id: null, nombre: directo }] : [];
}

/**
 * RUTA JERÁRQUICA del objeto: primero la del backend y, si no vino, el respaldo
 * con `ubicacion_display`. Devuelve [] cuando no hay ninguna ruta real.
 */
export function rutaJerarquicaDeObjeto(
  objeto: Record<string, any> | null | undefined,
): SegmentoRutaJerarquica[] {
  const oficial = normalizarRutaJerarquica(objeto?.ruta_jerarquica);
  return oficial.length ? oficial : rutaDesdeDisplay(objeto);
}

/** Migas de pan en HTML (texto escapado; flechas como elementos decorativos). */
export function rutaJerarquicaHtml(segmentos: SegmentoRutaJerarquica[]): string {
  if (!segmentos.length) return '';
  const migas = segmentos.map((segmento, indice) => {
    const icono = ICONO_POR_TIPO[segmento.tipo] ?? '';
    const esUltimo = indice === segmentos.length - 1;
    // El ÚLTIMO segmento es la ubicación exacta (el estante/caja): se destaca.
    const clase = esUltimo ? 'font-semibold text-blue-700' : 'font-medium text-gray-600';
    const prefijo = icono ? `<span aria-hidden="true">${icono}</span> ` : '';
    return `<span class="inline-flex items-center gap-1 ${clase}">${prefijo}${escapeHtml(segmento.nombre)}</span>`;
  });
  return (
    '<nav class="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm" ' +
    'aria-label="Ruta jerárquica del objeto" data-ruta-jerarquica>' +
    migas.join(`<span class="text-gray-300" aria-hidden="true">${SEPARADOR}</span>`) +
    '</nav>'
  );
}

/**
 * Pinta la ruta jerárquica en el host indicado y muestra el bloque contenedor
 * (`seccionId`) cuando se pasa. Devuelve true si hubo ruta real.
 */
export function renderRutaJerarquica(
  hostId: string,
  objeto: Record<string, any> | null | undefined,
  seccionId?: string | null,
): boolean {
  const host = document.getElementById(hostId);
  const seccion = seccionId ? document.getElementById(seccionId) : null;
  const segmentos = rutaJerarquicaDeObjeto(objeto);
  const html = rutaJerarquicaHtml(segmentos);
  if (host) {
    host.innerHTML = html || '<span class="text-sm text-gray-400">Sin ubicación</span>';
  }
  seccion?.classList.remove('hidden');
  return segmentos.length > 0;
}

