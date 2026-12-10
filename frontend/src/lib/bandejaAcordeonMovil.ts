// =============================================================================
// ACORDEÓN DE LA CANASTA EN CELULARES (estado plegado + foco suave)
// -----------------------------------------------------------------------------
// La barra «🧺 Elementos por ubicar» del pie de página (`#bandejaSinUbicarMovil`)
// NO usa solapas: usa un ACORDEÓN VERTICAL (render en lib/bandejaChipHtml.ts →
// acordeonHtml). Este módulo es la ÚNICA autoridad de su estado y de la reacción
// visual al desplegar, para que bandejaSinUbicar.ts no siga creciendo por encima
// del límite de 400 líneas por archivo.
//
// Reglas:
//   · Una sola categoría abierta a la vez (la pestaña activa compartida con el
//     panel de escritorio: `pestanaActiva` sigue viviendo en bandejaSinUbicar.ts).
//   · Tocar la categoría YA abierta la PLIEGA (flecha ▸); tocar otra la despliega
//     (flecha ▾) — es lo que comunica el indicador de estado.
//   · El panel de ESCRITORIO nunca se pliega: este módulo sólo se consulta para
//     el host de la canasta del pie.
//   · La canasta del pie vive en FLUJO RELATIVO (no es una capa fija): al
//     desplegar, el cuerpo EMPUJA la página y el contenido de arriba nunca queda
//     tapado. Además recibe un FOCO SUAVE (destello ámbar de una pasada +
//     desplazamiento suave) para que el operador vea de inmediato qué pasó.
// =============================================================================

/** Clave del host de la barra inferior (contenedor del acordeón). */
const HOST_ACORDEON = 'bandejaContenidoMovil';
/** Contenedor del `<aside>` de la barra inferior (respaldo de detección). */
const ASIDE_ACORDEON = 'bandejaSinUbicarMovil';

/**
 * ¿El host es la barra de celulares (acordeón vertical)?
 *
 * El host NO es el `<aside>` sino su contenedor interno (`#bandejaContenidoMovil`,
 * ver pages/almacenamiento.astro), así que se comprueba el id y, por las dudas, la
 * pertenencia al aside `#bandejaSinUbicarMovil`.
 */
export function esHostAcordeon(host: HTMLElement): boolean {
  return host.id === HOST_ACORDEON || Boolean(host.closest(`#${ASIDE_ACORDEON}`));
}

/** ¿La categoría activa está PLEGADA? (sólo tiene sentido en la barra móvil). */
let plegado = false;

/** Estado actual del acordeón (el render decide si dibuja el cuerpo). */
export function estaPlegado(): boolean {
  return plegado;
}

/** ABRE la categoría elegida (cambio de categoría o reapertura manual). */
export function abrirAcordeon(): void {
  plegado = false;
}

/** ALTERNA el acordeón (tocar la categoría que ya está abierta la pliega). */
export function alternarAcordeon(): void {
  plegado = !plegado;
}

/**
 * FOCO SUAVE DEL CONTENIDO RECIÉN DESPLEGADO.
 *
 * El cuerpo entra con una transición corta (CSS) y acá se le suma un destello
 * ámbar de 0.7 s + un desplazamiento suave DENTRO de la barra (`block:nearest`
 * nunca mueve la página cuando el bloque ya está a la vista).
 */
export function enfocarDesplegado(host: HTMLElement): void {
  const cuerpo = host.querySelector<HTMLElement>('[data-bandeja-grupo]');
  if (!cuerpo) return;
  cuerpo.classList.add('bandeja-grupo-destacado');
  window.setTimeout(() => cuerpo.classList.remove('bandeja-grupo-destacado'), 700);
  try {
    cuerpo.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
  } catch {
    // Navegadores sin `scrollIntoView` con opciones: el destello alcanza.
  }
}
