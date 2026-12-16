// =============================================================================
// CORTINA DE CARGA · /almacenamiento (desmontaje con fallback seguro)
// -----------------------------------------------------------------------------
// La cortina (#cortinaCargaAlmacenamiento) es markup estático de la página para
// pintarse en el PRIMER frame, sin esperar JavaScript. Este módulo sólo la
// retira; no toca lógica de negocio, API ni el lienzo:
//
//   1. Señal real de inicio: almacenamientoBoard oculta #loadingState
//      (`ocultarCargando`) cuando terminó de cargar los espacios del Estok →
//      se cierra la cortina (opacity 0 + pointer-events none) y se quita del DOM.
//   2. FALLBACK OBLIGATORIO: a los 3000 ms se elimina la cortina y se fuerza
//      `document.body.style.overflow = 'auto'` sin importar el estado del
//      lienzo, para garantizar que el usuario JAMÁS quede bloqueado.
// =============================================================================

/** Id del overlay estático (components/CortinaCargaAlmacenamiento.astro). */
const ID_CORTINA = 'cortinaCargaAlmacenamiento';

/** Id del estado de carga que ya existía en la página (LoadingState.astro). */
const ID_LOADING = 'loadingState';

/** Clase CSS que aplica `opacity: 0; pointer-events: none;`. */
const CLASE_OCULTA = 'cortina-carga-oculta';

/** Tiempo máximo de vida de la cortina (ms). */
const MS_FALLBACK = 3000;

/** Duración del fade de salida (ms) — algo mayor que la transición CSS. */
const MS_TRANSICION = 260;

/**
 * Arranca la cortina de carga de /almacenamiento.
 * Idempotente por diseño: si la cortina no está en el DOM, no hace nada.
 */
export function iniciarCortinaCargaAlmacenamiento(): void {
  const cortina = document.getElementById(ID_CORTINA);
  if (!cortina) return;

  let cerrada = false;
  let observador: MutationObserver | null = null;
  let fallback = 0;

  /**
   * Cierra la cortina. `inmediato` (fallback) la elimina sin esperar el fade.
   * Siempre deja el documento con scroll táctil disponible.
   */
  const cerrar = (inmediato = false): void => {
    if (cerrada) return;
    cerrada = true;
    window.clearTimeout(fallback);
    observador?.disconnect();
    observador = null;
    cortina.classList.add(CLASE_OCULTA);
    if (inmediato) cortina.remove();
    else window.setTimeout(() => cortina.remove(), MS_TRANSICION);
    // RED DE SEGURIDAD: pase lo que pase, el scroll del documento queda libre.
    document.body.style.overflow = 'auto';
  };

  const loading = document.getElementById(ID_LOADING);
  if (!loading || loading.classList.contains('hidden')) {
    // Sin nodo de carga o ya oculto: el arranque es inmediato.
    cerrar();
    return;
  }

  // 1) Señal real del lienzo: #loadingState recibe `hidden` al terminar la
  //    carga (éxito o error, ver almacenamientoBoard.ocultarCargando).
  observador = new MutationObserver(() => {
    if (loading.classList.contains('hidden')) cerrar();
  });
  observador.observe(loading, { attributes: true, attributeFilter: ['class'] });

  // 2) FALLBACK OBLIGATORIO (3000 ms): fuerza la eliminación y libera el body.
  fallback = window.setTimeout(() => cerrar(true), MS_FALLBACK);
}
