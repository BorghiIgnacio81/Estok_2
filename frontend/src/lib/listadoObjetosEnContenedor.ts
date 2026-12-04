// =============================================================================
// SECCIÓN «📦 OBJETOS EN CONTENEDOR» DEL LISTADO DE OBJETOS (/objetos)
// -----------------------------------------------------------------------------
// Los objetos guardados DENTRO de una caja, de un mueble o de un espacio lógico
// sólo se veían como viñetas plegadas dentro de la tarjeta de su contenedor: al
// quitar los filtros —o al filtrar por categoría («Coleccionables»,
// «Artesanías»)— el ítem quedaba oculto y el inventario parecía incompleto.
//
// Esta capa (100% PURA, sin estado ni DOM) pinta UNA TARJETA POR ÍTEM con la
// insignia de su ubicación («📦 En Caja 02») y la RUTA JERÁRQUICA COMPLETA de la
// caja que lo contiene (Planta > Habitación > Mueble > Caja), con el despliegue
// de minimapas y el botón «🗺️ Ver en el mapa» hacia /almacenamiento. El payload
// lo entrega el backend en `objetos_en_contenedor`
// (arbol_inventario_objetos_en_contenedor.py), que ya resuelve
// `contenedor_tipo` y `contenedor_etiqueta` en memoria (cero N+1).
//
// Los chips y helpers visuales se reutilizan de listadoObjetosPiezas.ts: acá no
// se duplica ninguna regla de presentación del inventario.
// =============================================================================

import {
  chipCategoria,
  chipDecision,
  chipEstado,
  chipPublicado,
  esc,
  fotoDe,
} from './listadoObjetosPiezas';
// RUTA JERÁRQUICA COMPLETA de la tarjeta: MISMO widget que la sección de cajas
// (texto con flechas + despliegue de minimapas + acceso directo al mapa de
// /almacenamiento). No se duplica ninguna regla de presentación.
import { rutaGeograficaCardHtml } from './rutaCajaMinimapas';

/** Objeto almacenado dentro de un contenedor (contrato del backend). */
export interface ObjetoEnContenedor {
  [key: string]: any;
  id?: string;
  nombre?: string;
  /** 'caja' | 'mueble' | 'espacio' — naturaleza física del contenedor. */
  contenedor_tipo?: string | null;
  /** Nombre legible del contenedor que lo aloja («Caja 02»). */
  contenedor_etiqueta?: string | null;
}

/**
 * Insignia por naturaleza del contenedor (espejo del backend).
 *
 * Se exporta como fuente ÚNICA: la usan las tarjetas de la sección «Objetos en
 * Contenedor» y los renglones de la lista móvil de /objetos.
 */
export const ICONO_CONTENEDOR: Record<string, string> = {
  caja: '📦',
  mueble: '🗄️',
  espacio: '🧩',
};

/**
 * Insignia visual de la ubicación del ítem: «📦 En Caja 02».
 *
 * Sin nombre de contenedor devuelve cadena vacía: la tarjeta no muestra una
 * insignia vacía ni un texto inventado.
 */
export function badgeContenedorHtml(obj: ObjetoEnContenedor): string {
  const nombre = String(obj.contenedor_etiqueta || '').trim();
  if (!nombre) return '';
  const icono = ICONO_CONTENEDOR[String(obj.contenedor_tipo || '')] || '📦';
  return '<span class="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-900 '
    + 'border border-amber-200 px-2 py-0.5 text-xs font-semibold max-w-full">'
    + '<span class="shrink-0">' + icono + '</span>'
    + '<span class="truncate" title="' + esc(nombre) + '">En ' + esc(nombre) + '</span>'
    + '</span>';
}

/**
 * Tarjeta individual de un objeto almacenado dentro de un contenedor.
 *
 * La FOTO y el NOMBRE son disparadores de edición directa: llevan el atributo
 * `data-objeto-editar="<id>"` que consume la delegación global de
 * lib/objetos/modalEditarObjeto.ts, así un clic en la tarjeta de una
 * coincidencia abre el modal de edición/borrado SIN salir del listado. El
 * nombre va envuelto en un enlace al editor completo para conservar la
 * navegación por teclado y el fallback sin JavaScript (la delegación intercepta
 * el clic y abre el modal).
 */
function tarjetaHtml(obj: ObjetoEnContenedor): string {
  const nombre = esc(obj.nombre);
  const badge = badgeContenedorHtml(obj);
  // Atributos del disparador del modal (id escapado, un solo lugar).
  const disparador = 'data-objeto-editar="' + esc(obj.id) + '" ';
  const tituloEditar = 'title="Editar «' + nombre + '» sin salir del listado" ';
  // RUTA JERÁRQUICA COMPLETA (Planta > Habitación > Mueble > Caja): el mismo
  // widget interactivo de la Sección 1 —texto con flechas que despliega los
  // minimapas— más el botón «🗺️ Ver en el mapa», que abre la POSICIÓN de la caja
  // que lo contiene en /almacenamiento (`mapaId = obj.contenedor`).
  const rutaWidget = rutaGeograficaCardHtml(
    {
      id: obj.id,
      ubicacion: obj.ubicacion ?? null,
      contenedor: obj.contenedor ?? null,
    },
    { mapaId: obj.contenedor ?? null },
  );
  // Sin ruta resoluble se conserva el texto plano histórico de la API
  // (`ubicacion_display`): la tarjeta nunca queda muda ni inventa un plano.
  const rutaTexto = String(obj.ubicacion_display || obj.ubicacion_nombre || '').trim();
  const rutaHtml = rutaWidget
    ? '<div class="min-w-0">' + rutaWidget + '</div>'
    : (rutaTexto
      ? '<p class="text-[11px] text-gray-400 truncate" title="' + esc(rutaTexto) + '">📍 ' + esc(rutaTexto) + '</p>'
      : '');
  return '<article class="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden hover:shadow-md transition-base flex flex-col">'
    + '<div class="foto-objeto-card relative h-32 bg-slate-100 flex items-center justify-center overflow-hidden cursor-pointer" '
    + disparador + tituloEditar + '>'
    + '<img src="' + fotoDe(obj) + '" alt="' + nombre + '" class="h-full w-full object-cover" loading="lazy" />'
    + '<div class="absolute top-2 left-2 flex flex-wrap gap-1">' + chipCategoria(obj) + chipPublicado(obj) + '</div>'
    + '</div>'
    + '<div class="p-3 flex-1 flex flex-col gap-1.5">'
    + '<a href="/objetos/' + esc(obj.id) + '/editar" ' + disparador
    + 'class="block text-left"><h3 class="font-semibold text-gray-900 text-sm leading-snug line-clamp-2 hover:text-blue-700" title="' + nombre + '">' + nombre + '</h3></a>'
    + '<div class="flex flex-wrap items-center gap-1">' + badge + chipEstado(obj) + chipDecision(obj) + '</div>'
    + rutaHtml
    + '<div class="mt-auto flex items-center justify-between gap-1 pt-2 border-t border-gray-100">'
    + '<a href="/objetos/' + esc(obj.id) + '" class="text-xs font-semibold text-blue-700 hover:underline">Ver</a>'
    + '<div class="flex items-center gap-2">'
    + '<a href="/objetos/' + esc(obj.id) + '/editar" class="text-xs text-gray-500 hover:text-blue-700 hover:underline">Editar</a>'
    + '<button type="button" class="js-eliminar-objeto text-xs text-gray-400 hover:text-red-600 cursor-pointer" data-id="' + esc(obj.id) + '" data-nombre="' + nombre + '">Eliminar</button>'
    + '</div></div>'
    + '</div></article>';
}

/**
 * Grilla completa de la sección. Devuelve cadena vacía si no hay ítems: el
 * controlador esconde la sección en vez de dejar un bloque huérfano.
 *
 * DEVUELVE SÓLO LAS TARJETAS (sin `<div>` contenedor): la grilla la aporta el
 * host `#objetosEnContenedorGrid` de /objetos.astro con
 * `grid-template-columns: repeat(auto-fill, minmax(240px, 1fr))`, el MISMO
 * tamaño de tarjeta que el inventario general. Antes esta función emitía una
 * grilla propia DENTRO de la grilla del host: el bloque interno ocupaba una
 * sola columna de la externa y cada tarjeta quedaba comprimida a ~1/4 de su
 * ancho, con los títulos y las insignias («📦 En Caja 02») ilegibles.
 */
export function seccionObjetosEnContenedorHtml(items: ObjetoEnContenedor[]): string {
  const lista = (items || []).filter((obj) => obj && obj.id);
  if (lista.length === 0) return '';
  return lista.map(tarjetaHtml).join('');
}

