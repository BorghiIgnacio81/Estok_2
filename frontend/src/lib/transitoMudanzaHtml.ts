// =============================================================================
// «📦 EN TRÁNSITO» · RENDER DEL CARRITO (módulo PURO de presentación)
// -----------------------------------------------------------------------------
// Devuelve HTML, no toca el DOM ni hace fetch. Es la ÚNICA fuente del markup de
// la zona, así que el panel lateral de escritorio y la canasta del pie en
// celulares pintan exactamente la misma tarjeta (sin duplicar plantillas).
//
// ESTRUCTURA
//
//   <section class="carrito-transito">
//     cabecera  → «📦 En tránsito» + badge «(3)» + botón «Vaciar»
//     dropzone  → borde punteado: recibe cualquier objeto o caja
//                  (data-transito-dropzone)
//     chips     → arrastrables hacia el lienzo/división (data-transito-chip)
//                 con su botón «×» para sacarlos del carrito
//
// Las clases `.carrito-transito*` viven en styles/almacenamiento-transito.css.
// =============================================================================

import { escapeHtml } from './escapeHtml';
import type { ItemTransito } from './transitoMudanza';

/** Ícono del rótulo según la naturaleza del bulto. */
function iconoDe(item: ItemTransito): string {
  return item.tipoEntidad === 'caja' ? '📦' : '🧸';
}

/** Ayuda accesible del chip (qué es y qué se puede hacer con él). */
function ayudaDe(item: ItemTransito): string {
  const desde = item.detalle ? ` Procede ${item.detalle}.` : '';
  return (
    `«${item.nombre}» está en tránsito (sin destino asignado).${desde} ` +
    'Arrastralo al lienzo, a una división, a un mueble o a una caja para concretar la reubicación.'
  );
}

/** Chip arrastrable de un bulto del carrito. */
function chipHtml(item: ItemTransito): string {
  return `<span class="carrito-transito-chip" draggable="true"
    data-transito-chip="${escapeHtml(item.id)}"
    data-transito-tipo="${item.tipoEntidad}"
    role="listitem"
    title="${escapeHtml(ayudaDe(item))}">
    <img src="${escapeHtml(item.img)}" alt="" class="carrito-transito-chip-img" draggable="false" />
    <span class="carrito-transito-chip-nombre">${iconoDe(item)} ${escapeHtml(item.nombre)}</span>
    <button type="button" class="carrito-transito-chip-quitar"
      data-transito-quitar="${escapeHtml(item.id)}"
      title="Sacar «${escapeHtml(item.nombre)}» de «En tránsito» (no cambia su ubicación)"
      aria-label="Sacar «${escapeHtml(item.nombre)}» de En tránsito">×</button>
  </span>`;
}

/**
 * Tarjeta completa «📦 En tránsito» con su dropzone y sus chips.
 * `items` vacío = dropzone con la pista de cómo usarla.
 */
export function zonaTransitoHtml(items: ItemTransito[]): string {
  const total = items.length;
  const vacio = total
    ? ''
    : `<p class="carrito-transito-vacio">Arrastrá acá un objeto o una caja para apartarlo mientras te mudás entre habitaciones, muebles y estantes.</p>`;
  return `<section class="carrito-transito" data-transito-zona aria-label="En tránsito: carrito de mudanza temporal">
    <header class="carrito-transito-cab">
      <span class="carrito-transito-titulo">📦 En tránsito</span>
      <span class="carrito-transito-badge" data-transito-contador title="Bultos esperando destino">(${total})</span>
      ${
        total
          ? '<button type="button" class="carrito-transito-vaciar" data-transito-vaciar title="Sacar todos los bultos del carrito sin cambiar sus ubicaciones">Vaciar</button>'
          : ''
      }
    </header>
    <div class="carrito-transito-drop" data-transito-dropzone
      title="Zona de suelta: soltá acá cualquier objeto o caja para dejarlo «En tránsito» mientras navegás hacia el destino.">
      ${
        total
          ? `<div class="carrito-transito-chips" role="list" aria-label="Bultos en tránsito">${items.map(chipHtml).join('')}</div>`
          : vacio
      }
    </div>
    ${
      total
        ? '<p class="carrito-transito-pie">↪ Arrastrá cada bulto al lienzo, a una división, a un mueble o a una caja del destino: se reubica en la API y sale solo de la lista.</p>'
        : ''
    }
  </section>`;
}
