// =============================================================================
// VISTA CARRUSEL XL DE OBJETOS (/objetos · modo «🎠 Carrusel XL»)
// -----------------------------------------------------------------------------
// Capa 100% PURA (sin estado ni acceso al DOM): compone el SLIDER horizontal y
// sus flechas laterales. Es el CUARTO modo de vista del selector que vive
// debajo de la barra de filtros (lib/objetos/vistaObjetosModo.ts); el
// comportamiento —flechas, contador, teclado y swipe— vive en
// lib/objetos/carruselObjetos.ts, el montaje en carruselObjetosVista.ts y los
// estilos en styles/carrusel-objetos.css.
//
// LA TARJETA no se arma acá: se delega en la capa pura hermana
// lib/objetos/carruselObjetosTarjeta.ts («Hero Card» con foto ampliada, ficha
// completa, notas, fechas, breadcrumb de ubicación con minimapa y acciones),
// para que ningún archivo de UI supere las 400 líneas.
//
// FLECHAS LATERALES «‹ / ›»: se emiten como SVG (trazo redondeado y centrado,
// nunca el glifo de texto) dentro de botones circulares amplios; su estética
// suave/afelpada y sus animaciones de escala viven en carrusel-objetos.css.
// =============================================================================

import type { ObjetoArbol, PayloadArbol } from '../listadoObjetosPiezas';
import { tarjetaObjetoHtml } from './carruselObjetosTarjeta';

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
 * Flecha lateral «peludita» (estética orgánica, estilo Ghibli): SVG centrado
 * en un botón circular amplio. Se emite como SVG y no como texto («‹ ›») para
 * que el trazo quede SIEMPRE centrado, con extremos redondeados y grosor
 * legible también en pantallas táctiles.
 */
function flechaSvg(direccion: 'anterior' | 'siguiente'): string {
  const trazo = direccion === 'anterior'
    ? 'M14.5 5.5 8 12l6.5 6.5'
    : 'M9.5 5.5 16 12l-6.5 6.5';
  return '<svg class="carrusel-objetos__flecha-icono" viewBox="0 0 24 24" fill="none"'
    + ' stroke="currentColor" stroke-width="2.4" stroke-linecap="round"'
    + ' stroke-linejoin="round" aria-hidden="true" focusable="false">'
    + '<path d="' + trazo + '" /></svg>';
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
    + ' data-carrusel-anterior aria-label="Objeto anterior" title="Anterior" disabled>'
    + flechaSvg('anterior') + '</button>'
    + '<div class="carrusel-objetos__pista" data-carrusel-pista tabindex="0"'
    + ' role="region" aria-roledescription="carrusel"'
    + ' aria-label="Objetos del Estok activo">' + slides + '</div>'
    + '<button type="button" class="carrusel-objetos__flecha carrusel-objetos__flecha--siguiente"'
    + ' data-carrusel-siguiente aria-label="Objeto siguiente" title="Siguiente">'
    + flechaSvg('siguiente') + '</button>'
    + '</div>';
}

