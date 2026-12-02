// =============================================================================
// TABLA DE INFORMACIÓN DE OBJETOS (/objetos · modo «📄 Tabla / Compacta»)
// -----------------------------------------------------------------------------
// Capa 100% PURA (sin estado ni acceso al DOM): compone la tabla compacta con
// MINIFOTO por fila y ENCABEZADOS ORDENABLES, uno de los tres modos de vista
// del selector que vive debajo de la barra de filtros
// (lib/objetos/vistaObjetosModo.ts).
//
// Columnas (clic en el título → orden ascendente/descendente, con ▲ / ▼ en la
// columna activa):
//   Nombre · Ubicación / Caja · Categoría · Estado · Fecha
//
// La celda «Ubicación / Caja» es INTERACTIVA (🗺️): emite un <button> con los IDs
// reales y el casillero F·C del objeto que abre el modal con el minimapa 2D de
// la habitación/mueble (lib/objetos/minimapaUbicacionModal.ts).
//
// El ordenamiento real lo aplica lib/objetos/tablaObjetosOrden.ts sobre los
// `data-orden-*` de cada <tr>: acá sólo se normalizan los valores para que
// comparar sea trivial (minúsculas, sin tildes e ISO para las fechas).
// Los chips de estado y la foto canónica se reutilizan de listadoObjetosPiezas
// (fuente única del inventario): no se duplica ninguna regla de presentación.
// =============================================================================

import { escapeHtml as esc } from '../escapeHtml';
import { chipEstado, ETIQUETA_ESTADO, fotoDe } from '../listadoObjetosPiezas';
import type { ObjetoArbol } from '../listadoObjetosPiezas';

/** Columnas ordenables de la tabla (mismo orden que la cabecera). */
export type CriterioOrdenObjetos = 'nombre' | 'ubicacion' | 'categoria' | 'estado' | 'fecha';

/** Criterios válidos en el orden en que se pintan las columnas. */
export const CRITERIOS_ORDEN_OBJETOS: CriterioOrdenObjetos[] = [
  'nombre',
  'ubicacion',
  'categoria',
  'estado',
  'fecha',
];

/** Definición de cada encabezado interactivo. */
const COLUMNAS: Array<{ clave: CriterioOrdenObjetos; etiqueta: string }> = [
  { clave: 'nombre', etiqueta: 'Nombre' },
  { clave: 'ubicacion', etiqueta: 'Ubicación / Caja' },
  { clave: 'categoria', etiqueta: 'Categoría' },
  { clave: 'estado', etiqueta: 'Estado' },
  { clave: 'fecha', etiqueta: 'Fecha' },
];

/**
 * Texto comparable: minúsculas, sin tildes y con espacios colapsados. Se usa
 * para los `data-orden-*` de cada fila y para el orden alfabético en español.
 */
export function normalizarOrden(valor: unknown): string {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .join(' ');
}

/** Ubicación legible: ruta completa, habitación o el contenedor que lo aloja. */
function ubicacionTexto(obj: ObjetoArbol): string {
  return String(obj.ubicacion_display || obj.ubicacion_nombre || obj.contenedor_etiqueta || '').trim();
}

/** Fecha de registro en formato dd/mm/aaaa ('' si el payload no la trae). */
function fechaTexto(obj: ObjetoArbol): string {
  const iso = String(obj.fecha_registro || '').trim();
  const partes = iso.slice(0, 10).split('-');
  if (partes.length !== 3 || partes.some((parte) => !parte)) return '';
  return partes[2] + '/' + partes[1] + '/' + partes[0];
}

/** Texto visible del estado de conservación ('' si no tiene estado cargado). */
function estadoTexto(obj: ObjetoArbol): string {
  const clave = String(obj.estado_conservacion || '');
  if (!clave) return '';
  return ETIQUETA_ESTADO[clave]?.texto || clave;
}

/**
 * CELDA «UBICACIÓN» INTERACTIVA (🗺️): botón que abre el modal con el minimapa
 * 2D de la habitación/mueble donde vive el objeto y resalta la subdivisión,
 * estante o casillero exacto (lib/objetos/minimapaUbicacionModal.ts).
 *
 * El payload viaja en `data-*` (IDs reales + casillero F·C + texto de respaldo):
 * la delegación global lee de ahí, así el re-render de la tabla (filtros, orden,
 * cambio de modo) no necesita re-enlazar nada.
 */
function ubicacionCeldaHtml(obj: ObjetoArbol, ubicacion: string): string {
  const fila = Math.floor(Number(obj.parent_grid_row) || 0);
  const columna = Math.floor(Number(obj.parent_grid_col) || 0);
  return '<button type="button" class="tabla-objetos-ubicacion" data-minimapa-ubicacion'
    + ' data-objeto-id="' + esc(obj.id) + '"'
    + ' data-objeto-nombre="' + esc(obj.nombre || '') + '"'
    + ' data-ubicacion-id="' + esc(obj.ubicacion ?? '') + '"'
    + ' data-contenedor-id="' + esc(obj.contenedor ?? '') + '"'
    + ' data-grid-fila="' + (fila > 0 ? fila : '') + '"'
    + ' data-grid-columna="' + (columna > 0 ? columna : '') + '"'
    + ' data-ubicacion-texto="' + esc(ubicacion) + '"'
    + ' title="Ver el minimapa 2D de «' + esc(ubicacion) + '»">'
    + '<span class="tabla-objetos-ubicacion__icono" aria-hidden="true">🗺️</span>'
    + '<span class="tabla-objetos-ubicacion__texto">' + esc(ubicacion) + '</span>'
    + '</button>';
}

/** Valor «sin dato» de una celda: guion tenue, nunca una celda muda. */
function vacioHtml(texto = '—'): string {
  return '<span class="tabla-objetos-vacio">' + esc(texto) + '</span>';
}

/** Cabecera con los encabezados interactivos (botón real dentro del <th>). */
function cabeceraHtml(): string {
  const celdas = COLUMNAS.map(
    (columna) =>
      '<th scope="col" aria-sort="none">'
      + '<button type="button" class="tabla-objetos-orden" data-ordenar="' + columna.clave + '"'
      + ' title="Ordenar por ' + esc(columna.etiqueta) + '">'
      + '<span>' + esc(columna.etiqueta) + '</span>'
      + '<span class="tabla-objetos-flecha" aria-hidden="true"></span>'
      + '</button></th>',
  ).join('');
  return '<tr>' + celdas + '<th scope="col" class="tabla-objetos-th-acciones">Acciones</th></tr>';
}

/** Fila de detalle: minifoto + nombre, ubicación/caja, categoría, estado, fecha. */
function filaHtml(obj: ObjetoArbol): string {
  const id = esc(obj.id);
  const nombre = esc(obj.nombre || 'Sin nombre');
  const ubicacion = ubicacionTexto(obj);
  const contenedor = String(obj.contenedor_etiqueta || '').trim();
  const categoria = String(obj.categoria_nombre || '').trim();
  const estado = estadoTexto(obj);
  const fecha = fechaTexto(obj);

  const insignia = contenedor
    ? '<span class="tabla-objetos-contenedor" title="' + esc(contenedor) + '">'
      + '📦 En ' + esc(contenedor) + '</span>'
    : '';

  return '<tr'
    + ' data-orden-nombre="' + esc(normalizarOrden(obj.nombre)) + '"'
    + ' data-orden-ubicacion="' + esc(normalizarOrden(ubicacion)) + '"'
    + ' data-orden-categoria="' + esc(normalizarOrden(categoria)) + '"'
    + ' data-orden-estado="' + esc(normalizarOrden(estado)) + '"'
    + ' data-orden-fecha="' + esc(String(obj.fecha_registro || '')) + '">'
    + '<td>'
    + '<div class="tabla-objetos-fila-nombre">'
    + '<img class="tabla-objetos-minifoto" src="' + fotoDe(obj) + '" alt="" loading="lazy" />'
    + '<a class="tabla-objetos-nombre" href="/objetos/' + id + '" title="' + nombre + '">'
    + nombre + '</a>'
    + '</div>'
    + '</td>'
    + '<td>'
    + '<div class="tabla-objetos-celda">'
    + (ubicacion
      ? ubicacionCeldaHtml(obj, ubicacion)
      : vacioHtml('Sin ubicación'))
    + insignia
    + '</div>'
    + '</td>'
    + '<td>' + (categoria ? esc(categoria) : vacioHtml('Sin categoría')) + '</td>'
    + '<td>' + (chipEstado(obj) || vacioHtml()) + '</td>'
    + '<td>' + (fecha ? esc(fecha) : vacioHtml()) + '</td>'
    + '<td>'
    + '<div class="tabla-objetos-acciones">'
    + '<a href="/objetos/' + id + '" class="tabla-objetos-accion">Ver</a>'
    + '<a href="/objetos/' + id + '/editar" class="tabla-objetos-accion"'
    + ' title="Editar ' + nombre + '">✏️</a>'
    // La clase `js-eliminar-objeto` la captura la delegación global del
    // controlador (soft delete + confirmación): misma puerta que las tarjetas.
    + '<button type="button" class="js-eliminar-objeto tabla-objetos-accion tabla-objetos-accion--eliminar"'
    + ' data-id="' + id + '" data-nombre="' + nombre + '"'
    + ' title="Eliminar ' + nombre + '">🗑️</button>'
    + '</div>'
    + '</td>'
    + '</tr>';
}

/** Opciones de la tabla (identidad para el ordenamiento y título accesible). */
export interface OpcionesTablaObjetos {
  /** id lógico de la tabla: conserva el orden elegido entre re-render. */
  tablaId: string;
  /** Título accesible (caption) de la tabla. */
  titulo: string;
}

/**
 * Tabla completa de objetos. Devuelve cadena vacía si no hay filas: el
 * controlador esconde la sección en vez de dejar una tabla huérfana.
 *
 * El wrapper `col-span-full` permite inyectarla dentro de los hosts que en el
 * modo normal son grillas de tarjetas (`#objetosGrid`,
 * `#objetosEnContenedorGrid`): la tabla ocupa todo el ancho sin necesidad de
 * quitar ni reemplazar las clases de la grilla.
 */
export function tablaObjetosHtml(
  objetos: ObjetoArbol[],
  opciones: OpcionesTablaObjetos,
): string {
  const filas = (objetos || []).filter((obj) => obj && obj.id);
  if (filas.length === 0) return '';
  return '<div class="vista-tabla-objetos col-span-full">'
    + '<div class="vista-tabla-objetos__scroll">'
    + '<table class="tabla-objetos" data-tabla-id="' + esc(opciones.tablaId) + '">'
    + '<caption class="tabla-objetos-caption">' + esc(opciones.titulo) + '</caption>'
    + '<thead>' + cabeceraHtml() + '</thead>'
    + '<tbody>' + filas.map(filaHtml).join('') + '</tbody>'
    + '</table>'
    + '</div></div>';
}
