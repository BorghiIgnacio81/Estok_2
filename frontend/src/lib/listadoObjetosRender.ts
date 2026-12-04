// =============================================================================
// RENDER DE LAS TRES SECCIONES DEL LISTADO JERÁRQUICO DE OBJETOS
// -----------------------------------------------------------------------------
// Capa 100% PURA (sin estado ni acceso al DOM) extraída del controlador
// listadoJerarquicoObjetos.ts para cumplir la disciplina de modularidad
// (<400 líneas por archivo). Las micro-piezas (tipos, chips, viñetas) viven en
// listadoObjetosPiezas.ts. Expone:
//   1. Helpers de clasificación taxonómica en el cliente (defensa en profundidad
//      sobre el filtro ORM del backend):
//        · esCajaMovilEnBloqueCajas → SECCIÓN 1: SOLO `tipo='CAJA'` y
//          `es_inmueble=false`. El Armario Empotrado / Setup PC (inmuebles
//          fijos) quedan FUERA de la cima del inventario.
//        · esMuebleMovil           → SECCIÓN 3: SOLO `tipo='MUEBLE'` mudable.
//   2. Constructores de tarjeta y de cada sección completa.
// Auth/acciones operativas viven en cajaOperativa.ts y rutaCajaMinimapas.ts.
// =============================================================================

import {
  chipCategoria,
  chipDecision,
  chipEstado,
  chipPublicado,
  chevronSvg,
  contenidoBulletsHtml,
  esInmueble,
  esc,
  fotoDe,
  numerico,
} from './listadoObjetosPiezas';
import type { GrupoEstructura, NodoContenedor, ObjetoArbol, OpcionesTarjetaContenedor } from './listadoObjetosPiezas';
import {
  filaAccionesCajaHtml,
} from './cajaOperativa';
// Badge de estado («Caja llena (~40 objetos)», «Con espacio (N)», «Contenedor
// vacío») + desglose por categoría: fuente ÚNICA compartida con Almacenamiento.
import { mensajeCajaVaciaHtml, sumarioCajaHtml, textoLoteEstimado } from './cajaEstadoBadge';
import { rutaGeograficaCardHtml } from './rutaCajaMinimapas';
import type { NodoCaja } from './rutaCajaMinimapas';
// Limbo de mudanza (Lote 28): única fuente del concepto en el cliente.
import { esCajaEnLimbo } from './taxonomiaContenedor';
// Iconografía de interfaz: rutas canónicas (WebP optimizados) en UN solo módulo.
import { ASSET_CAJA, ASSET_MUEBLE } from './assetsUi';

// Re-export del contrato del payload y del escapador para los consumidores.
export type { GrupoEstructura, NodoContenedor, ObjetoArbol, PayloadArbol } from './listadoObjetosPiezas';
export { esc };

// ---------------------------------------------------------------------------
// Constantes visuales
// ---------------------------------------------------------------------------

const IMG_ARMARIO = ASSET_MUEBLE;
const IMG_CAJA = ASSET_CAJA;

// ---------------------------------------------------------------------------
// Helpers puros
// ---------------------------------------------------------------------------

function tieneSubContenedores(nodo: NodoContenedor): boolean {
  // La API aplica la TAXONOMÍA ESTRICTA de la pestaña de Objetos y YA NO anida
  // sub-contenedores (estanterías) en `contenido`. El conteo real de
  // sub-divisiones internas del mueble viaja como metadato en
  // `subcontenedores_count`, para conservar el icono/etiqueta correctos.
  if ((nodo.contenido || []).some((x) => x && x.tipo === 'contenedor')) return true;
  return numerico(nodo.subcontenedores_count) > 0;
}

function imagenContenedor(nodo: NodoContenedor): string {
  // La foto física subida por el operador (modal «Editar») tiene prioridad.
  if (nodo.foto) return esc(nodo.foto);
  return esInmueble(nodo) || tieneSubContenedores(nodo) ? IMG_ARMARIO : IMG_CAJA;
}

/**
 * DECLARACIÓN EXPLÍCITA DE MOVILIDAD (Lotes 22/25): SOLO `declarado_movible
 * === true` habilita la pieza. Cualquier otro valor (`false`/null/undefined)
 * marca la pieza como ARQUITECTURA del espacio (ej. «Ropero Empotrado», «PC
 * Setup», «Escritorio Pintura») y la expulsa DE RAÍZ de la pantalla de
 * objetos, aunque su tipo sea CAJA o MUEBLE_MOVIL. Espejo del filtro ORM del
 * backend (inventario/services/arbol_inventario_datos.py).
 */
export function declaradoNoMovible(nodo: NodoContenedor): boolean {
  return nodo.declarado_movible !== true;
}

/**
 * SECCIÓN 1 · Caja móvil menor admisible en la cima del inventario.
 * Regla de descarte ABSOLUTA: SOLO `tipo_contenedor === 'CAJA'` con
 * `es_inmueble = false` y SIN sub-divisiones propias (una caja con hijos es una
 * ESTRUCTURA y vive en la SECCIÓN 3, no acá).
 *
 * MOVILIDAD: la sección lista TODAS las cajas del Estok
 * (`arbol_inventario_datos.cajas_del_estok`), que ya descarta en el ORM la
 * ARQUITECTURA del espacio (raíz no declarada movible). Por eso una caja
 * ANIDADA (dentro de un espacio, un mueble o un estante) se muestra SIEMPRE,
 * esté o no declarada movible: es el stock interno del Estok (ej. «Caja 01» …
 * «Caja 05» guardadas dentro de un estante) y antes desaparecía de la sección
 * porque el flag de la pieza viajaba en `false`. La re-verificación en el
 * cliente queda reservada para las cajas RAÍZ, donde el flag sí decide si la
 * pieza es mobiliario del cuarto o un bulto del inventario.
 */
export function esCajaMovilEnBloqueCajas(nodo: NodoContenedor): boolean {
  const cajaMovil = nodo.tipo_contenedor === 'CAJA' && !esInmueble(nodo);
  if (!cajaMovil) return false;
  // 🔓 RESCATE DE EMERGENCIA (Lote 28): una caja RAÍZ suelta y TERMINAL en el
  // limbo de mudanza se lista SIEMPRE, aunque el flag `declarado_movible` haya
  // quedado en False por una mudanza vieja. Es la ÚNICA vía para que el operador
  // la vea, abra su modal de edición y le devuelva el flag de forma voluntaria.
  // Espejo del canal de rescate del backend (`cajas_del_estok`); las piezas CON
  // sub-divisiones se rescatan en la SECCIÓN 3 (`esMuebleMovil`), así que las
  // dos secciones nunca muestran la misma pieza dos veces.
  if (!nodo.parent_contenedor && esCajaEnLimbo(nodo)) {
    return numerico(nodo.subcontenedores_count) === 0;
  }
  // CAJA ANIDADA (espacio/mueble/estante): stock interno, siempre listada.
  if (nodo.parent_contenedor) return numerico(nodo.subcontenedores_count) === 0;
  // CAJA RAÍZ: sólo si el operador la declaró movible (el ORM ya la filtró).
  return !declaradoNoMovible(nodo) && numerico(nodo.subcontenedores_count) === 0;
}

/**
 * Mueble móvil de la SECCIÓN 3 (defensa en profundidad sobre el filtro ORM del
 * backend): `tipo_contenedor === 'MUEBLE_MOVIL'` O ESPACIO CONTENEDOR
 * INTERMEDIO que actúa como mueble (pieza RAÍZ con sub-divisiones propias, ej.
 * «Baúl»/«Cama Cucheta») y NUNCA un mueble inmueble fijo (`es_inmueble = true`)
 * ni una pieza con el checkbox «Declarar como Mueble Móvil / Objeto» destildado.
 * Los `tipo='CONJUNTO'` (estructura interna) jamás entran acá.
 */
export function esMuebleMovil(nodo: NodoContenedor): boolean {
  const esTipoMueble = String(nodo.tipo_contenedor || '').toUpperCase() === 'MUEBLE_MOVIL';
  const esEstructuraIntermedia = numerico(nodo.subcontenedores_count) > 0;
  if ((!esTipoMueble && !esEstructuraIntermedia) || esInmueble(nodo)) return false;
  // 🔓 RESCATE DE EMERGENCIA (Lote 28): estructura RAÍZ suelta en el limbo de
  // mudanza —la contraparte NO terminal del rescate de la SECCIÓN 1— se lista
  // aunque no esté declarada movible, para que el operador pueda verla,
  // editarla y devolverle el flag. Espejo de `muebles_raiz_del_estok`.
  if (!nodo.parent_contenedor && esCajaEnLimbo(nodo)) return true;
  return !declaradoNoMovible(nodo);
}

// ---------------------------------------------------------------------------
// Tarjetas de contenedor (cajas y muebles)
// ---------------------------------------------------------------------------

/**
 * Opciones de render de las secciones de CONTENEDORES (cajas y muebles).
 * Con `expandirContenedores` (BÚSQUEDA vigente) las tarjetas nacen DESPLEGADAS y
 * dejan a la vista las minifotos y nombres de los objetos internos que hicieron
 * match con el término, sin exigir un clic extra al operador.
 */
export interface OpcionesSeccionContenedores {
  expandirContenedores?: boolean;
}

/** Tarjeta de contenedor (caja / mueble) colapsada por defecto. */
function contenedorTarjetaHtml(nodo: NodoContenedor, opts: OpcionesTarjetaContenedor = {}): string {
  const contenido = nodo.contenido || [];
  const tieneContenido = contenido.length > 0;
  const tipoLabel = opts.tipoLabel ?? (esInmueble(nodo)
    ? '📌 Mueble fijo (inmueble)'
    : (tieneSubContenedores(nodo) ? '🗄️ Mueble con sub-contenedores' : '📦 Caja/Contenedor'));
  const lote = textoLoteEstimado(nodo);
  const subtitulo = [
    tipoLabel,
    nodo.material ? esc(nodo.material) : '',
    // FICHA DESCRIPTIVA: cantidad estimada del lote fotografiado (si existe).
    lote ? '📸 Lote: ' + lote : '',
    numerico(nodo.subcontenedores_count) + ' sub-caja(s) · ' + numerico(nodo.objetos_count) + ' objeto(s)',
  ].filter(Boolean).join(' · ');

  // Con ruta/sumario (Sección 1) el ícono va arriba; el resto conserva el
  // centrado original. La ruta geográfica y su sumario se anclan en la LÍNEA
  // INFERIOR INMEDIATA del título (bloque compacto de coordenadas + stock fino),
  // NUNCA en el lateral. El sumario solo se inyecta cuando la sección lo pide.
  const conDetalle = Boolean(opts.ruta || opts.sumario);
  const alineacionIdentidad = conDetalle ? 'items-start' : 'items-center';

  const identidad = '<span class="flex ' + alineacionIdentidad + ' gap-3 min-w-0">'
    + '<img src="' + imagenContenedor(nodo) + '" alt="" class="h-12 w-12 rounded-xl object-cover shrink-0 bg-slate-50 border border-gray-100" />'
    + '<span class="min-w-0 flex-1">'
    + '<h3 class="text-xl font-extrabold text-gray-900 leading-tight truncate" title="' + esc(nodo.nombre) + '">' + esc(nodo.nombre) + '</h3>'
    + (opts.ruta ? '<div class="mt-1.5 min-w-0">' + opts.ruta + '</div>' : '')
    + (opts.sumario ? sumarioCajaHtml(nodo) : '')
    + '<span class="block text-[11px] text-gray-500 mt-0.5 truncate">' + subtitulo + '</span>'
    + '</span></span>';

  // Bloque lateral: SOLO la acción "Abrir" (el minimapa se movió bajo el título).
  const destino = opts.href || ('/contenedores/' + nodo.id);
  const accion = '<a href="' + esc(destino) + '" class="inline-flex items-center px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-base">Abrir ↗</a>';
  const lateral = '<span class="flex shrink-0 flex-col items-end gap-2">'
    + '<span class="flex items-center gap-1.5">' + accion
    + (tieneContenido ? chevronSvg('h-4 w-4') : '')
    + '</span></span>';

  // Fila de acciones operativas (Mover/Editar/Eliminar) fuera del <details>.
  const acciones = opts.acciones
    ? filaAccionesCajaHtml(nodo, { mostrarMover: opts.mostrarMover !== false })
    : '';

  const alineacion = opts.alinear === 'start' ? 'items-start' : 'items-center';

  // Contenedor VACÍO: tarjeta compacta estática (no hay nada que expandir).
  if (!tieneContenido) {
    return '<article class="relative bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden hover:shadow-md transition-base flex flex-col">'
      + '<div class="flex ' + alineacion + ' justify-between gap-3 p-4">'
      + '<span class="min-w-0 flex-1">' + identidad + '</span>'
      + lateral
      + '</div>'
      + '<div class="px-4 pb-4"><p class="text-sm text-gray-400 italic">' + mensajeCajaVaciaHtml(nodo) + '</p></div>'
      + acciones
      + '</article>';
  }

  // Acordeón nativo HTML5: nace CERRADO (sin atributo open) para máxima densidad.
  // Con una BÚSQUEDA activa nace ABIERTO (`expandida`): las minifotos y nombres
  // de los objetos internos que coinciden quedan a la vista sin clics extra.
  return '<article class="relative bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden hover:shadow-md transition-base flex flex-col">'
    + '<details class="group cursor-pointer"' + (opts.expandida ? ' open' : '') + '>'
    + '<summary class="flex ' + alineacion + ' justify-between gap-3 p-4 list-none font-bold text-slate-800 cursor-pointer select-none [&::-webkit-details-marker]:hidden hover:bg-slate-50 transition-colors duration-150">'
    + '<span class="min-w-0 flex-1">' + identidad + '</span>'
    + lateral
    + '</summary>'
    + '<div class="estok-cuerpo-detalle px-4 pb-4 pt-1">'
    + '<p class="text-[11px] uppercase tracking-wider text-gray-400 font-bold mb-2">Contenido</p>'
    + '<ul class="space-y-px">' + contenidoBulletsHtml(contenido, 0) + '</ul>'
    + '</div>'
    + '</details>'
    + acciones
    + '</article>';
}

// ---------------------------------------------------------------------------
// Secciones completas (devuelven '' si la sección queda vacía)
// ---------------------------------------------------------------------------

/**
 * Grupo de contenedores de una misma Ubicación (espacio de la casa), filtrado
 * por sección. Devuelve '' cuando la ubicación no aporta tarjetas a esa sección
 * (así no se renderizan cabeceras vacías).
 */
function grupoEstructurasHtml(
  grupo: GrupoEstructura,
  filtrar: (nodo: NodoContenedor) => boolean,
  tarjeta: (nodo: NodoContenedor) => string,
): string {
  const contenedores = (grupo.contenedores || []).filter(filtrar);
  if (contenedores.length === 0) return '';
  const contenedoresHtml = contenedores.map(tarjeta).join('');
  return '<section class="bg-gradient-to-b from-slate-50 to-white border border-gray-200 rounded-2xl p-4 sm:p-5">'
    + '<div class="flex items-center justify-between gap-3 mb-4">'
    + '<h3 class="text-base sm:text-lg font-bold text-gray-800 flex items-center gap-2"><span class="text-xl">📍</span> ' + esc(grupo.ubicacion_nombre) + '</h3>'
    + '<span class="text-xs font-semibold text-gray-400 bg-white border border-gray-200 px-2.5 py-1 rounded-full">' + contenedores.length + ' elemento(s)</span>'
    + '</div>'
    + '<div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start">' + contenedoresHtml + '</div>'
    + '</section>';
}

/** Tarjeta de objeto individual suelto (sección inferior). */
/** Tarjeta de un OBJETO suelto (reutilizada por la sección de muebles-objeto). */
export function objetoSueltoTarjetaHtml(obj: ObjetoArbol): string {
  const tieneAusencia = Boolean(obj.contenedor_ausente);
  // `ubicacion_display` es la RUTA COMPLETA que devuelve ObjetoSerializer
  // (Habitación · Mueble · Caja): si por algún motivo falta `ubicacion_nombre`,
  // la tarjeta igual muestra dónde está el objeto en vez de «Sin ubicación».
  const ubicacion = esc(obj.ubicacion_display || obj.ubicacion_nombre || 'Sin ubicación');
  const nombre = esc(obj.nombre);
  // SECCIÓN 2 · RUTA GEOGRÁFICA del objeto: texto con flechas (Piso -> Habitación
  // -> Mueble -> Caja) que despliega los minimapas analíticos al hacer clic. Sin
  // ruta real se conserva el estado textual de siempre (nunca un plano falso).
  const ruta = rutaGeograficaCardHtml({
    id: obj.id,
    ubicacion: obj.ubicacion ?? null,
    contenedor: obj.contenedor ?? null,
  });
  const ubicacionHtml = ruta
    ? '<div class="min-w-0">' + ruta + '</div>'
    : '<p class="text-xs text-gray-400 flex items-center gap-1">📍 ' + ubicacion + '</p>';
  const avisoAusencia = tieneAusencia
    ? '<p class="text-[11px] font-semibold text-amber-600">⚠️ contenedor ausente</p>'
    : '';
  return '<article class="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden hover:shadow-md transition-base flex flex-col">'
    + '<div class="foto-objeto-card relative h-32 bg-slate-100 flex items-center justify-center overflow-hidden">'
    + '<img src="' + fotoDe(obj) + '" alt="' + nombre + '" class="h-full w-full object-cover" loading="lazy" />'
    + '<div class="absolute top-2 left-2 flex flex-wrap gap-1">' + chipCategoria(obj) + chipPublicado(obj) + '</div>'
    + '</div>'
    + '<div class="p-3 flex-1 flex flex-col gap-1.5">'
    + '<h3 class="font-semibold text-gray-900 text-sm leading-snug line-clamp-2" title="' + nombre + '">' + nombre + '</h3>'
    + '<div class="flex flex-wrap items-center gap-1">' + chipEstado(obj) + chipDecision(obj) + '</div>'
    + ubicacionHtml
    + avisoAusencia
    + '<div class="mt-auto flex items-center justify-between gap-1 pt-2 border-t border-gray-100">'
    + '<a href="/objetos/' + esc(obj.id) + '" class="text-xs font-semibold text-blue-700 hover:underline">Ver</a>'
    + '<div class="flex items-center gap-2">'
    + '<a href="/objetos/' + esc(obj.id) + '/editar" class="text-xs text-gray-500 hover:text-blue-700 hover:underline">Editar</a>'
    + '<button type="button" class="js-eliminar-objeto text-xs text-gray-400 hover:text-red-600 cursor-pointer" data-id="' + esc(obj.id) + '" data-nombre="' + nombre + '">Eliminar</button>'
    + '</div></div>'
    + '</div></article>';
}

/**
 * SECCIÓN 1 · 📦 Cajas e Inventario Interno.
 * Filtro de descarte ABSOLUTO en el cliente: SOLO cajas móviles
 * (`tipo_contenedor='CAJA'` y `es_inmueble=false`). El Armario Empotrado y el
 * Setup PC (inmuebles fijos) quedan removidos de este bloque superior.
 *
 * OBJETOS CONTENEDOR (`origen='objeto'`): los Objetos declarados como caja o
 * categorizados como «Cajas y Contenedores» llegan en el MISMO listado `cajas`
 * del backend y se pintan acá con enlace al Objeto (/objetos/{id}), nunca en
 * «🧸 Objetos Sueltos o sin Caja».
 */
export function seccionCajasHtml(
  cajas: NodoCaja[],
  opciones: OpcionesSeccionContenedores = {},
): string {
  const moviles = (cajas || []).filter(
    (caja) => caja.origen !== 'objeto' && esCajaMovilEnBloqueCajas(caja),
  );
  const objetosContenedor = (cajas || []).filter((caja) => caja.origen === 'objeto');
  if (moviles.length === 0 && objetosContenedor.length === 0) return '';
  const expandida = opciones.expandirContenedores === true;
  const tarjetas = moviles.map((caja) => contenedorTarjetaHtml(caja, {
    tipoLabel: '📦 Caja / Contenedor pequeño',
    // RUTA JERÁRQUICA COMPLETA del ESPACIO que la contiene (Piso > Habitación >
    // Mueble/Espacio, ej. «Planta de Arriba > Habitación Frente > Ropero
    // Empotrado»): la tarjeta YA se titula con el nombre de la caja, así que la
    // ruta describe dónde está y no repite su propio nombre. Al hacer clic
    // despliega la fila de minimapas analíticos; `mapaId` agrega el acceso
    // directo «🗺️ Ver en el mapa» a la posición real en /almacenamiento.
    ruta: rutaGeograficaCardHtml(
      { id: caja.id, ubicacion: caja.ubicacion, contenedor: caja.parent_contenedor ?? null },
      { mapaId: caja.id },
    ),
    alinear: 'start',
    sumario: true,
    acciones: true,
    expandida,
  })).concat(objetosContenedor.map((caja) => contenedorTarjetaHtml(caja, {
    tipoLabel: '📦 Caja / Contenedor',
    // El Objeto contenedor no vive en el árbol de Contenedores: la ruta se
    // resuelve por su habitación y el botón «Abrir» va a su ficha de objeto.
    ruta: rutaGeograficaCardHtml({ id: caja.id, ubicacion: caja.ubicacion, contenedor: null }),
    alinear: 'start',
    sumario: true,
    acciones: false,
    href: '/objetos/' + caja.id,
    expandida,
  })));
  return '<div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start">'
    + tarjetas.join('')
    + '</div>';
}

/**
 * SECCIÓN 3 · 🗄 Muebles y Estructuras Móviles. `esMuebleMovil` es la red de
 * seguridad que excluye cualquier estantería o mueble inmueble fijo. Cada
 * tarjeta expone Editar/Eliminar (sin «Mover»: la reubicación de un mueble se
 * gestiona en el Visor de Habitación / Mapa Estok).
 *
 * `opciones.expandirContenedores` (BÚSQUEDA activa) despliega la tarjeta para
 * dejar a la vista los objetos internos que coinciden con el término.
 */
export function seccionMueblesHtml(
  estructuras: GrupoEstructura[],
  opciones: OpcionesSeccionContenedores = {},
): string {
  return (estructuras || []).map((grupo) => grupoEstructurasHtml(
    grupo,
    esMuebleMovil,
    (nodo) => contenedorTarjetaHtml(nodo, {
      tipoLabel: '🗄️ Mueble con sub-contenedores',
      acciones: true,
      mostrarMover: false,
      expandida: opciones.expandirContenedores === true,
    }),
  )).join('');
}

/** SECCIÓN 2 · 🧸 Objetos Sueltos o sin Caja (cuadrícula independiente). */
export function seccionSueltosHtml(sueltos: ObjetoArbol[]): string {
  return (sueltos || []).map((obj) => objetoSueltoTarjetaHtml(obj)).join('');
}

/** Encabezado-resumen del inventario (contadores globales del Estok activo). */
export function resumenInventarioHtml(
  resumen: { contenedores: number; objetos_ubicados: number; objetos_sueltos: number },
  filtrosActivos: boolean,
): string {
  const titulo = filtrosActivos ? '🔍 Resultados filtrados' : '🧺 Vista de inventario en cascada';
  return '<div class="flex flex-wrap items-center gap-x-5 gap-y-1 bg-white border border-gray-200 rounded-xl px-4 py-3 text-sm">'
    + '<span class="font-semibold text-gray-700">' + titulo + '</span>'
    + '<span class="text-gray-500">🗄️ <b>' + numerico(resumen.contenedores) + '</b> estructura(s)</span>'
    + '<span class="text-gray-500">📦 <b>' + numerico(resumen.objetos_ubicados) + '</b> objeto(s) guardados</span>'
    + '<span class="text-gray-500">🧺 <b>' + numerico(resumen.objetos_sueltos) + '</b> suelto(s)</span>'
    + '</div>';
}


