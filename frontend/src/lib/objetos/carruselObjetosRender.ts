// =============================================================================
// VISTA CARRUSEL XL DE OBJETOS (/objetos · modo «🎠 Carrusel XL»)
// -----------------------------------------------------------------------------
// Capa 100% PURA (sin estado ni acceso al DOM): compone el slider horizontal y
// la TARJETA XL de exhibición («showcase») de cada objeto. Es el CUARTO modo de
// vista del selector que vive debajo de la barra de filtros
// (lib/objetos/vistaObjetosModo.ts); el comportamiento —flechas, contador,
// teclado y swipe— vive en lib/objetos/carruselObjetos.ts y los estilos en
// styles/carrusel-objetos.css.
//
// QUÉ MUESTRA LA TARJETA XL
//   · Encabezado + FOTO GRANDE (o el ícono canónico de la categoría como
//     placeholder: `fotoDe` nunca devuelve una URL vacía).
//   · Nombre, Precio (`valor_estimado`) y Categoría.
//   · Badge UNIFICADO de estado de conservación (`chipEstado`, fuente única).
//   · CADENA DE UBICACIÓN completa con flechas: «Habitación ➔ Mueble ➔ Caja»,
//     armada con la ruta `ubicacion_display` que ya resuelve el backend.
//   · Acciones directas: Ver ficha · Editar/Eliminar (modal de edición
//     `data-objeto-editar` + soft delete `js-eliminar-objeto`, ambos con la
//     delegación global ya existente) y «🗺️ Ver en el mapa», que abre la
//     POSICIÓN del contenedor en /almacenamiento (mismo contrato de URL que el
//     resto de las tarjetas: `urlMapaContenedor`).
//
// No se duplica ninguna regla de presentación del inventario: los chips y la
// foto canónica se reutilizan de listadoObjetosPiezas.ts, la insignia del
// contenedor de listadoObjetosEnContenedor.ts y el formato de moneda de
// lib/formatoMoneda.ts.
// =============================================================================

import { escapeHtml as esc } from '../escapeHtml';
// Chips, foto canónica y helpers visuales del inventario (fuente única).
import {
  chipCategoria,
  chipEstado,
  chipPublicado,
  fotoDe,
} from '../listadoObjetosPiezas';
import type { ObjetoArbol, PayloadArbol } from '../listadoObjetosPiezas';
// Insignia «📦 En Caja 02» del contenedor que aloja el objeto.
import { badgeContenedorHtml } from '../listadoObjetosEnContenedor';
// Importes: helper ÚNICO del frontend («$1.234,56»).
import { formatearMoneda } from '../formatoMoneda';
// Enlace profundo al mapa espacial: contrato ÚNICO de la URL.
import { urlMapaContenedor } from '../mapa/rutaMapaAlmacenamiento';
// Pin rojo de ubicación: ancla visual de TODA cadena geográfica del inventario.
import { PIN_UBICACION_HTML } from '../rutaGeograficaWidget';

/** Aviso final del backend cuando el objeto no tiene ninguna referencia física. */
const TEXTO_CONTENEDOR_AUSENTE = 'Contenedor ausente';

/** Texto de la tarjeta cuando no hay ruta jerárquica que mostrar. */
const TEXTO_SIN_UBICACION = 'Sin ubicación registrada';

/**
 * LISTA PLANA de objetos que alimenta el carrusel: sueltos + objetos en
 * contenedor + objetos de categoría «Muebles» (las cajas y los muebles son
 * CONTENEDORES, no se exhiben como objeto). Sin duplicados por `id`.
 */
export function listaObjetosCarrusel(payload: PayloadArbol): ObjetoArbol[] {
  const vistos = new Set<string>();
  const lista: ObjetoArbol[] = [];
  const agregar = (obj: ObjetoArbol | null | undefined): void => {
    const id = String(obj?.id ?? '').trim();
    if (!id || vistos.has(id)) return;
    vistos.add(id);
    lista.push(obj as ObjetoArbol);
  };
  for (const obj of payload.sueltos || []) agregar(obj);
  for (const obj of payload.objetos_en_contenedor || []) agregar(obj);
  for (const obj of payload.muebles_objetos || []) agregar(obj);
  return lista;
}

/**
 * Niveles REALES de la ruta del objeto («Habitación · Espacio · Mueble · Caja»).
 *
 * El backend los entrega separados por «·» en `ubicacion_display`; se aceptan
 * también los separadores de flecha por si el contrato cambia. Sin ruta (o con
 * el aviso «Contenedor ausente») devuelve una lista vacía: la tarjeta muestra
 * «Sin ubicación registrada» en vez de inventar un nivel.
 */
function nivelesUbicacion(obj: ObjetoArbol): string[] {
  const ruta = String(
    obj.ubicacion_display || obj.ubicacion_nombre || obj.contenedor_etiqueta || '',
  ).trim();
  if (!ruta || ruta === TEXTO_CONTENEDOR_AUSENTE) return [];
  return ruta
    .split(/\s*(?:·|>|→|➔)\s*/)
    .map((nivel) => nivel.trim())
    .filter((nivel) => nivel !== '' && nivel !== TEXTO_CONTENEDOR_AUSENTE);
}

/** CADENA DE UBICACIÓN con flechas («Habitación ➔ Mueble ➔ Caja»). */
function cadenaUbicacionHtml(obj: ObjetoArbol): string {
  const niveles = nivelesUbicacion(obj);
  const contenido = niveles.length === 0
    ? '<p class="carrusel-xl__sin-ubicacion">' + esc(TEXTO_SIN_UBICACION) + '</p>'
    : '<div class="carrusel-xl__ruta-cadena">'
      + niveles
        .map((nivel) => '<span class="carrusel-xl__nivel" title="' + esc(nivel) + '">'
          + esc(nivel) + '</span>')
        .join('<span class="carrusel-xl__flecha-nivel" aria-hidden="true">➔</span>')
      + '</div>';
  return '<div class="carrusel-xl__ruta">'
    + '<span class="carrusel-xl__ruta-etiqueta">' + PIN_UBICACION_HTML + 'Ubicación</span>'
    + contenido
    + '</div>';
}

/**
 * TARJETA XL de un objeto.
 *
 * La FOTO y la acción «Editar» llevan `data-objeto-editar="<id>"`: la
 * delegación global de lib/objetos/modalEditarObjeto.ts intercepta el clic y
 * abre el modal de edición/borrado sin salir del listado (el enlace a
 * `/objetos/{id}/editar` queda como navegación de respaldo sin JavaScript).
 * El botón Eliminar usa `js-eliminar-objeto`, la MISMA puerta de soft delete
 * que las tarjetas y la tabla compacta.
 */
function tarjetaObjetoHtml(obj: ObjetoArbol, indice: number, total: number): string {
  const id = esc(obj.id);
  const nombre = esc(obj.nombre || 'Sin nombre');
  const precio = esc(formatearMoneda(obj.valor_estimado));
  const disparador = 'data-objeto-editar="' + id + '" '
    + 'title="Editar «' + nombre + '» (datos, ubicación o eliminar)"';
  const mapaUrl = esc(urlMapaContenedor(obj.contenedor));

  return '<article class="carrusel-xl" data-carrusel-slide role="group"'
    + ' aria-roledescription="objeto" aria-label="' + (indice + 1) + ' de ' + total
    + ': ' + nombre + '">'
    // 1) FOTO GRANDE (o ícono canónico de la categoría como placeholder).
    + '<div class="carrusel-xl__foto" ' + disparador + '>'
    + '<img class="carrusel-xl__imagen" src="' + fotoDe(obj) + '" alt="' + nombre + '"'
    + ' loading="lazy" draggable="false" />'
    + '<div class="carrusel-xl__foto-chips">' + chipCategoria(obj) + chipPublicado(obj) + '</div>'
    + '</div>'
    // 2) CUERPO: nombre + precio · badges · cadena de ubicación · acciones.
    + '<div class="carrusel-xl__cuerpo">'
    + '<div class="carrusel-xl__encabezado">'
    + '<h3 class="carrusel-xl__nombre"><a href="/objetos/' + id + '">' + nombre + '</a></h3>'
    + '<span class="carrusel-xl__precio" title="Valor estimado">' + precio + '</span>'
    + '</div>'
    + '<div class="carrusel-xl__meta">' + chipEstado(obj) + badgeContenedorHtml(obj) + '</div>'
    + cadenaUbicacionHtml(obj)
    + '<footer class="carrusel-xl__acciones">'
    + '<a class="carrusel-xl__accion carrusel-xl__accion--principal" '
    + 'href="/objetos/' + id + '">👁 Ver ficha</a>'
    + '<a class="carrusel-xl__accion" href="/objetos/' + id + '/editar" '
    + disparador + '>✏️ Editar</a>'
    + '<a class="carrusel-xl__accion" href="' + mapaUrl + '"'
    + ' title="Abrir la posición de este objeto en el mapa de Almacenamiento">'
    + '<span aria-hidden="true">🗺️</span> Ver en el mapa</a>'
    + '<button type="button" class="carrusel-xl__accion carrusel-xl__accion--eliminar js-eliminar-objeto"'
    + ' data-id="' + id + '" data-nombre="' + nombre + '"'
    + ' title="Eliminar «' + nombre + '»">🗑️ Eliminar</button>'
    + '</footer>'
    + '</div>'
    + '</article>';
}

/**
 * SLIDER COMPLETO. Devuelve cadena vacía si no hay objetos: el controlador
 * esconde el alojamiento en vez de dejar un carrusel huérfano.
 *
 * El indicador de posición («3 de 15») y las flechas se actualizan desde
 * lib/objetos/carruselObjetos.ts; acá sólo se emite el estado inicial.
 */
export function carruselObjetosHtml(objetos: ObjetoArbol[]): string {
  const lista = (objetos || []).filter((obj) => obj && obj.id);
  if (lista.length === 0) return '';
  const total = lista.length;
  const slides = lista
    .map((obj, indice) => '<div class="carrusel-objetos__slide">'
      + tarjetaObjetoHtml(obj, indice, total) + '</div>')
    .join('');

  return '<div class="carrusel-objetos__cabecera">'
    + '<p class="carrusel-objetos__titulo">🎠 Carrusel XL ·'
    + ' <span class="carrusel-objetos__contador" data-carrusel-contador'
    + ' aria-live="polite">1 de ' + total + '</span></p>'
    + '<p class="carrusel-objetos__ayuda">Deslizá con el dedo o usá las flechas ← →</p>'
    + '</div>'
    + '<div class="carrusel-objetos__lienzo">'
    + '<button type="button" class="carrusel-objetos__flecha carrusel-objetos__flecha--anterior"'
    + ' data-carrusel-anterior aria-label="Objeto anterior" title="Anterior" disabled>‹</button>'
    + '<div class="carrusel-objetos__pista" data-carrusel-pista tabindex="0"'
    + ' role="region" aria-roledescription="carrusel"'
    + ' aria-label="Objetos del Estok activo">' + slides + '</div>'
    + '<button type="button" class="carrusel-objetos__flecha carrusel-objetos__flecha--siguiente"'
    + ' data-carrusel-siguiente aria-label="Objeto siguiente" title="Siguiente">›</button>'
    + '</div>';
}
