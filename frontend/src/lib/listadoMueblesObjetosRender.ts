// =============================================================================
// SECCIÓN «🗄 MUEBLES Y ESTRUCTURAS MÓVILES» · OBJETOS DE CATEGORÍA «MUEBLES»
// -----------------------------------------------------------------------------
// Pinta el bloque `muebles_objetos` del payload de GET /api/contenedores/arbol/:
// Objetos cuya categoría es «Muebles» / «Muebles y Estructuras Móviles» y que
// NO son cajas (`es_contenedor=False`). Una mesa o un sillón registrado como
// Objeto es mobiliario del Estok: se muestra DENTRO de la sección de muebles y
// NUNCA en «🧸 Objetos Sueltos o sin Caja».
//
// Capa 100% PURA (sin estado ni acceso al DOM). Vive aparte de
// listadoObjetosRender.ts para respetar la disciplina de modularidad (<400
// líneas por archivo de UI) y reutiliza la tarjeta de objeto de esa capa
// (Ver/Editar/Eliminar + ruta geográfica intactas).
// =============================================================================

import { objetoSueltoTarjetaHtml } from './listadoObjetosRender';
import type { ObjetoArbol } from './listadoObjetosPiezas';
// MODO DE VISTA: en «📄 Tabla / Compacta» este bloque de objetos se pinta como
// tabla ordenable (misma capa pura que las secciones de sueltos y en contenedor).
import { tablaObjetosHtml } from './objetos/tablaObjetosRender';
import type { ModoVistaObjetos } from './objetos/vistaObjetosModo';

/**
 * Bloque de OBJETOS de categoría «Muebles» sin caja, dentro de la sección de
 * muebles. Devuelve '' cuando la lista viene vacía (la sección se oculta sola).
 *
 * `modoVista` decide el formato: la grilla de tarjetas de siempre
 * (`.grilla-muebles-objetos`, que el modo «🖼️ Tarjetas Grandes» ensancha desde
 * styles/vista-objetos-modos.css) o la tabla de información ordenable.
 */
export function seccionMueblesObjetosHtml(
  objetos: ObjetoArbol[],
  modoVista: ModoVistaObjetos = 'normal',
): string {
  if (!objetos || objetos.length === 0) return '';
  const contenido = modoVista === 'tabla'
    ? tablaObjetosHtml(objetos, {
      tablaId: 'tablaMueblesObjetos',
      titulo: 'Muebles registrados como objeto',
    })
    : '<div class="grilla-muebles-objetos grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start">'
      + objetos.map((obj) => objetoSueltoTarjetaHtml(obj)).join('')
      + '</div>';
  return '<section class="bg-gradient-to-b from-slate-50 to-white border border-gray-200 rounded-2xl p-4 sm:p-5">'
    + '<div class="flex items-center justify-between gap-3 mb-4">'
    + '<h3 class="text-base sm:text-lg font-bold text-gray-800 flex items-center gap-2"><span class="text-xl">🪑</span> Muebles registrados como objeto</h3>'
    + '<span class="text-xs font-semibold text-gray-400 bg-white border border-gray-200 px-2.5 py-1 rounded-full">' + objetos.length + ' objeto(s)</span>'
    + '</div>'
    + contenido
    + '</section>';
}

