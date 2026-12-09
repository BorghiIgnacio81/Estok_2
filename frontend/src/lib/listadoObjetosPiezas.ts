// =============================================================================
// PIEZAS HTML REUTILIZABLES DEL LISTADO DE OBJETOS
// -----------------------------------------------------------------------------
// Tipos del payload + micro-componentes de la cascada (escapado, chips, chevron
// y viñetas recursivas de sub-contenedores/objetos). Extraído del render para
// mantener cada archivo por debajo de las 400 líneas (disciplina de modularidad).
// =============================================================================

import type { NodoCaja } from './rutaCajaMinimapas';
// IMAGEN DEL OBJETO (foto real o ícono de respaldo): fuente ÚNICA compartida con
// las tarjetas, la tabla, el visor de Almacenamiento y el Espacio Final. La
// resolución foto ⇄ ícono por categoría vive en lib/objetos/minifotoObjeto.ts
// (que a su vez delega el ícono en lib/iconoObjeto.ts).
import { urlImagenObjeto } from './objetos/minifotoObjeto';
// ESCAPADO HTML: helper ÚNICO del frontend (lib/escapeHtml). Se re-exporta con el
// nombre histórico (`esc`) porque categoriasGestion y el render lo importan acá.
import { escapeHtml as esc } from './escapeHtml';

export { esc };


export interface ObjetoArbol {
  [key: string]: any;
}

export interface NodoContenedor {
  [key: string]: any;
  id: string;
  nombre: string;
  contenido: Array<NodoContenedor | ObjetoArbol>;
  /**
   * DECLARACIÓN EXPLÍCITA DE MOVILIDAD (Lote 22): `false` = arquitectura fija
   * del espacio (ej. «Ropero Empotrado»), expulsada de la vista de objetos.
   */
  declarado_movible?: boolean | null;
  /**
   * BÚSQUEDA INCLUSIVA: `true` cuando el contenedor entró al resultado por su
   * PROPIA etiqueta (nombre, descripción, código QR/etiqueta u objeto espejo) y
   * no por su contenido. La tarjeta muestra el badge de coincidencia en vez del
   * estado «Sin contenido»; el inventario real se ve al abrir /contenedores/<id>.
   */
  coincide_por_etiqueta?: boolean | null;
}

export interface GrupoEstructura {
  ubicacion_id: string | null;
  ubicacion_nombre: string;
  contenedores: NodoContenedor[];
}

export interface PayloadArbol {
  estructuras: GrupoEstructura[];
  cajas: NodoCaja[];
  sueltos: ObjetoArbol[];
  /**
   * SECCIÓN «📦 Objetos en Contenedor»: lista PLANA de los objetos que viven
   * dentro de una caja/mueble/espacio, ya con `contenedor_tipo` y
   * `contenedor_etiqueta` resueltos por el backend (cero N+1).
   */
  objetos_en_contenedor?: ObjetoArbol[];
  /**
   * SECCIÓN «🗄 Muebles y Estructuras Móviles»: OBJETOS de categoría «Muebles»
   * (o «Muebles y Estructuras Móviles») que NO son cajas (`es_contenedor`
   * False). El backend los separa de `sueltos`; se pintan junto a los muebles.
   */
  muebles_objetos?: ObjetoArbol[];
  filtros_activos: boolean;
  resumen?: { contenedores: number; objetos_ubicados: number; objetos_sueltos: number };
}

const MAX_OBJETOS_POR_NIVEL = 60;

/**
 * Opciones de la TARJETA de contenedor (caja / mueble) del listado en cascada.
 *
 * Vive acá (y no en listadoObjetosRender.ts) porque este módulo es el hogar de
 * los tipos y micro-piezas compartidas del listado, y así la capa de render se
 * mantiene por debajo del límite de 400 líneas por archivo de UI.
 */
export interface OpcionesTarjetaContenedor {
  /** Etiqueta de tipo mostrada en el subtítulo de la tarjeta. */
  tipoLabel?: string;
  /** WIDGET de ruta geográfica (texto con flechas que despliega los minimapas). */
  ruta?: string;
  /** Alineación vertical del lateral: 'start' cuando hay ruta, si no 'center'. */
  alinear?: 'start' | 'center';
  /** Inyecta el sumario dinámico por categoría bajo los minimapas (Sección 1). */
  sumario?: boolean;
  /** Inyecta la fila de acciones Mover/Editar/Eliminar al pie, fuera del <details>. */
  acciones?: boolean;
  /** Oculta el botón «Mover» en la fila de acciones (muebles de la Sección 3). */
  mostrarMover?: boolean;
  /**
   * Destino del enlace «Abrir ↗». Por defecto es el visor del Contenedor; los
   * nodos de la Sección 1 con `origen='objeto'` apuntan a /objetos/{id}.
   */
  href?: string;
  /**
   * Nace DESPLEGADA (acordeón abierto): con una BÚSQUEDA activa el contenido
   * interno coincidente queda a la vista sin un clic adicional.
   */
  expandida?: boolean;
}

/**
 * Etiquetas visibles de la DECISIÓN del dueño (`owner_action`).
 * Se exporta como fuente ÚNICA: la consumen los chips del listado y las
 * opciones de la barra de filtros en cascada de la vista móvil.
 */
export const ETIQUETA_DECISION: Record<string, { texto: string; clase: string }> = {
  vender: { texto: 'Vender', clase: 'bg-green-100 text-green-800' },
  conservar: { texto: 'Conservar', clase: 'bg-blue-100 text-blue-800' },
  tirar: { texto: 'Tirar', clase: 'bg-red-100 text-red-800' },
  donar: { texto: 'Donar', clase: 'bg-pink-100 text-pink-800' },
  mudar: { texto: 'Mudar', clase: 'bg-purple-100 text-purple-800' },
};

/** Etiquetas visibles del ESTADO DE CONSERVACIÓN (fuente única, ver arriba). */
export const ETIQUETA_ESTADO: Record<string, { texto: string; clase: string }> = {
  excelente: { texto: 'Excelente', clase: 'bg-emerald-100 text-emerald-800' },
  bueno: { texto: 'Bueno', clase: 'bg-blue-100 text-blue-800' },
  regular: { texto: 'Regular', clase: 'bg-amber-100 text-amber-800' },
  malo: { texto: 'Malo', clase: 'bg-orange-100 text-orange-800' },
  muy_malo: { texto: 'Muy malo', clase: 'bg-red-100 text-red-800' },
};

// ---------------------------------------------------------------------------
// Helpers puros
// ---------------------------------------------------------------------------

export function numerico(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function esInmueble(nodo: NodoContenedor): boolean {
  return Boolean(nodo.es_inmueble);
}

/** Chevron SVG que rota 90° cuando su <details class="group"> ancestro está abierto. */
export function chevronSvg(tamano: string): string {
  return '<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" class="' + tamano
    + ' text-slate-400 transition-transform duration-200 group-open:rotate-90">'
    + '<path fill-rule="evenodd" d="M7.21 14.77a.75.75 0 010-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z" clip-rule="evenodd" />'
    + '</svg>';
}

export function chipDecision(obj: ObjetoArbol): string {
  const cfg = ETIQUETA_DECISION[String(obj.owner_action || '')];
  if (!cfg) return '';
  return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ' + cfg.clase + '">' + cfg.texto + '</span>';
}

export function chipEstado(obj: ObjetoArbol): string {
  const cfg = ETIQUETA_ESTADO[String(obj.estado_conservacion || '')];
  if (!cfg) return '';
  return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ' + cfg.clase + '">' + cfg.texto + '</span>';
}

export function chipCategoria(obj: ObjetoArbol): string {
  const nombre = String(obj.categoria_nombre || '');
  if (!nombre) return '';
  return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-semibold">' + esc(nombre) + '</span>';
}

export function chipPublicado(obj: ObjetoArbol): string {
  const pubs: unknown[] = Array.isArray(obj.plataformas_publicadas) ? obj.plataformas_publicadas : [];
  if (!pubs.some((p) => String(p) === 'mercadolibre')) return '';
  return '<span class="inline-flex items-center px-2 py-0.5 rounded-full bg-yellow-100 text-yellow-800 text-[10px] font-bold">MercadoLibre</span>';
}

/**
 * Foto real del objeto o su ICONO CANÓNICO según la categoría:
 *   · «Muebles» → /mueble.webp
 *   · resto     → /fluffy-objeto.webp
 *
 * Devuelve la URL YA ESCAPADA (los consumidores la interpolan directo en
 * `src="..."`). Acepta las tres claves posibles de la API (`foto_principal`,
 * `foto`, `imagen_url`) gracias a la fuente única lib/objetos/minifotoObjeto.ts.
 */
export function fotoDe(obj: ObjetoArbol): string {
  return esc(urlImagenObjeto(obj));
}

// ---------------------------------------------------------------------------
// Viñetas recursivas (cascada de sub-contenedores + objetos)
// ---------------------------------------------------------------------------

function bulletContenedorHtml(nodo: NodoContenedor, profundidad: number): string {
  const contenido = nodo.contenido || [];
  const fijo = esInmueble(nodo) ? '<span class="shrink-0 text-[10px] font-bold text-gray-400">📌 FIJO</span>' : '';
  const nombreLink = '<a href="/contenedores/' + esc(nodo.id) + '" class="font-semibold text-gray-800 hover:text-blue-700 hover:underline truncate">' + esc(nodo.nombre) + '</a>';

  // Sub-caja vacía: fila simple, sin acordeón (no hay nada que expandir).
  if (contenido.length === 0) {
    return '<li class="py-0.5"><div class="flex items-center gap-1.5 min-w-0">'
      + '<span class="shrink-0">📦</span>' + nombreLink + fijo + '</div></li>';
  }

  const chip = '<span class="shrink-0 text-[10px] font-semibold text-gray-400">(' + contenido.length + ')</span>';
  return '<li class="py-0.5">'
    + '<details class="group cursor-pointer">'
    + '<summary class="flex items-center gap-1.5 min-w-0 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden rounded-lg px-1 py-0.5 hover:bg-slate-50 transition-colors duration-150">'
    + '<span class="shrink-0">📦</span>'
    + nombreLink
    + chip
    + fijo
    + chevronSvg('h-3.5 w-3.5 ml-auto shrink-0')
    + '</summary>'
    + '<ul class="estok-cuerpo-detalle mt-1 ml-4 pl-2.5 border-l-2 border-amber-100 space-y-px">'
    + contenidoBulletsHtml(contenido, profundidad + 1)
    + '</ul>'
    + '</details></li>';
}

function bulletObjetoHtml(obj: ObjetoArbol): string {
  const nombre = esc(obj.nombre);
  return '<li class="py-px"><div class="flex items-center gap-2 min-w-0 py-0.5">'
    + '<span class="shrink-0 text-amber-400">•</span>'
    + '<img src="' + fotoDe(obj) + '" alt="" class="h-6 w-6 rounded-md object-cover shrink-0 bg-slate-100" loading="lazy" />'
    + '<a href="/objetos/' + esc(obj.id) + '" class="text-sm text-gray-700 hover:text-blue-700 hover:underline truncate" title="' + nombre + '">' + nombre + '</a>'
    + '<span class="shrink-0 flex items-center gap-1 ml-auto">' + chipCategoria(obj) + chipDecision(obj) + '</span>'
    + '<a href="/objetos/' + esc(obj.id) + '/editar" title="Editar ' + nombre + '" class="shrink-0 text-gray-400 hover:text-blue-600">✏️</a>'
    + '<button type="button" class="js-eliminar-objeto shrink-0 text-gray-400 hover:text-red-600 cursor-pointer" data-id="' + esc(obj.id) + '" data-nombre="' + nombre + '" title="Eliminar ' + nombre + '">🗑️</button>'
    + '</div></li>';
}

/** Renderiza una lista de contenido (sub-contenedores + objetos) en viñetas. */
export function contenidoBulletsHtml(items: Array<NodoContenedor | ObjetoArbol>, profundidad: number): string {
  const contenedores = items.filter((x) => x && x.tipo === 'contenedor') as NodoContenedor[];
  const objetos = items.filter((x) => x && x.tipo === 'objeto') as ObjetoArbol[];
  const visibles = objetos.slice(0, MAX_OBJETOS_POR_NIVEL);
  const ocultos = objetos.length - visibles.length;
  let html = contenedores.map((n) => bulletContenedorHtml(n, profundidad)).join('');
  html += visibles.map((o) => bulletObjetoHtml(o)).join('');
  if (ocultos > 0) {
    html += '<li class="text-xs text-gray-400 italic">… +' + ocultos + ' objeto(s) más (ver contenedor)</li>';
  }
  return html;
}

