// =============================================================================
// CORTINA DE CARGA GLOBAL (arranque de TODAS las páginas del shell)
// -----------------------------------------------------------------------------
// La cortina (#cortinaCargaGlobal, components/CortinaCarga.astro) es markup
// estático del layout para pintarse en el PRIMER frame, sin esperar JavaScript.
// Este módulo sólo la retira; no toca lógica de negocio, API ni el lienzo:
//
//   1. Cierre por carga de página: `window.load` (o inmediato si el documento ya
//      terminó de cargar cuando corre el módulo). En /almacenamiento además se
//      respeta la señal real del tablero: se espera a que #loadingState reciba
//      `hidden` (mismo contrato que tenía la cortina exclusiva de esa pantalla).
//   2. FALLBACK OBLIGATORIO (2500 ms): se elimina la cortina y se fuerza
//      `document.body.style.overflow = 'visible'` (el viewport es el único
//      scroller; ver styles/global.css) sin importar el estado de la página,
//      para garantizar que el usuario JAMÁS quede bloqueado.
//
//   REMOCIÓN DEL DOM (causa raíz del scroll trabado en móvil): un overlay
//   `position: fixed; inset: 0; z-index: 9999` con `opacity: 0` que permanece
//   en el DOM sigue capturando `touchstart`/`touchmove` en TWA/PWA y bloquea el
//   desplazamiento de la página. Por eso al cerrar se aplica la clase
//   `cortina-carga-oculta` (display:none !important + pointer-events:none
//   !important) y el nodo se REMUEVE del DOM con `.remove()`.
// =============================================================================

/** Id del overlay estático (components/CortinaCarga.astro). */
const ID_CORTINA = 'cortinaCargaGlobal';

/** Id del estado de carga que ya existía en las páginas (LoadingState.astro). */
const ID_LOADING = 'loadingState';

/** Ancla de /almacenamiento: habilita la espera de su señal real de tablero. */
const ID_ANCLA_ALMACENAMIENTO = 'seccionCascada';

/** Clase CSS que aplica `display: none !important; pointer-events: none !important;`. */
const CLASE_OCULTA = 'cortina-carga-oculta';

/** Tiempo máximo de vida de la cortina (ms). */
const MS_FALLBACK = 2500;

/** Margen antes de la remoción física del nodo (ms). */
const MS_TRANSICION = 320;

/**
 * Arranca la cortina de carga global.
 * Idempotente por diseño: si la cortina no está en el DOM, no hace nada.
 */
export function iniciarCortinaCarga(): void {
  const cortina = document.getElementById(ID_CORTINA);
  if (!cortina) return;

  let cerrada = false;
  let observador: MutationObserver | null = null;
  let fallback = 0;

  /**
   * Cierra la cortina. `inmediato` (fallback) la elimina en el acto.
   * En ambos caminos el overlay queda inerte al instante (display:none +
   * pointer-events:none vía clase) y se REMUEVE del DOM: nunca queda un
   * `fixed inset:0` fantasma capturando los toques en móvil.
   */
  const cerrar = (inmediato = false): void => {
    if (cerrada) return;
    cerrada = true;
    window.clearTimeout(fallback);
    observador?.disconnect();
    observador = null;
    window.removeEventListener('load', cerrarAlCargar);
    cortina.classList.add(CLASE_OCULTA);
    if (inmediato) {
      cortina.remove();
    } else {
      window.setTimeout(() => cortina.remove(), MS_TRANSICION);
    }
    // RED DE SEGURIDAD: pase lo que pase, el scroll del documento queda libre.
    // `body` vuelve a `visible`: el único contenedor de scroll del flujo normal
    // es el viewport (ver styles/global.css, «SCROLL TÁCTIL GLOBAL»).
    if (document.body) document.body.style.overflow = 'visible';
  };

  const cerrarAlCargar = (): void => cerrar();

  // 1) /almacenamiento: señal real del tablero (#loadingState visible → hidden).
  //    El ancla #seccionCascada evita engancharse con loadingState de otras
  //    pantallas (Dashboard también tiene un bloque con ese id).
  const loading = document.getElementById(ID_ANCLA_ALMACENAMIENTO)
    ? document.getElementById(ID_LOADING)
    : null;

  if (loading && !loading.classList.contains('hidden')) {
    observador = new MutationObserver(() => {
      if (loading.classList.contains('hidden')) cerrar();
    });
    observador.observe(loading, { attributes: true, attributeFilter: ['class'] });
  } else if (document.readyState === 'complete') {
    // Documento ya cargado cuando corre el módulo: cierre inmediato.
    cerrar();
  } else {
    // 2) Resto de las páginas: fin de la carga del documento.
    window.addEventListener('load', cerrarAlCargar, { once: true });
  }

  // 3) FALLBACK OBLIGATORIO (2500 ms): elimina la cortina pase lo que pase.
  fallback = window.setTimeout(() => cerrar(true), MS_FALLBACK);
}
