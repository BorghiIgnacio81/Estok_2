// =============================================================================
// NAVEGACIÓN «VOLVER ATRÁS» REUTILIZABLE (historial primero, fallback después)
// -----------------------------------------------------------------------------
// Los botones de «Volver» de las fichas de detalle y las cabeceras tenían el
// destino HARDCODEADO (p. ej. `/dashboard`, `/objetos`, `/almacenamiento`). Eso
// rompe el flujo real del operador: si llegó a la ficha desde el buscador, desde
// el minimapa de Almacenamiento o desde una tarjeta del listado, el botón lo
// devolvía siempre al mismo lugar en vez de al paso anterior.
//
// REGLA ÚNICA (este módulo, sin duplicar la lógica en cada página):
//
//   1. `puedeVolverAtras()` → hay historial propio cuando el navegador ya
//      registró una entrada previa (`window.history.length > 1`) Y el
//      `document.referrer` pertenece al MISMO ORIGEN (ingresar por un enlace
//      externo, pegar la URL o abrir la PWA desde cero no cuenta como «volver»).
//   2. `volverAtras(fallback)` → `window.history.back()` en ese caso; si no hay
//      historial (ingreso por enlace directo, pestaña nueva, bookmark) navega al
//      FALLBACK, por defecto `/dashboard`.
//
// Uso en el marcado (los enlaces conservan su `href` real, así funcionan también
// sin JavaScript, con clic del medio o «abrir en pestaña nueva»):
//
//   <a href="/objetos" data-volver data-volver-fallback="/objetos">Volver…</a>
//
// `inicializarNavegacionVolver()` monta UNA delegación global e idempotente
// sobre `[data-volver]`; se llama una sola vez desde `layouts/BaseLayout.astro`.
// =============================================================================

/** Destino secundario cuando el navegador no tiene historial propio. */
export const RUTA_FALLBACK_VOLVER = '/dashboard';

/** Atributo que marca los enlaces/botones «Volver». */
export const SELECTOR_VOLVER = '[data-volver]';

/**
 * ¿El navegador puede retroceder a una página REAL del propio sitio?
 *
 * Se exige historial previo (`history.length > 1`) **y** un `referrer` del
 * mismo origen: el simple `history.length` no distingue una entrada propia de
 * la página en blanco con la que arranca una pestaña nueva.
 */
export function puedeVolverAtras(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (window.history.length <= 1) return false;

  const referrer = document.referrer || '';
  if (!referrer) return false;

  try {
    return new URL(referrer).origin === window.location.origin;
  } catch {
    // Referrer ilegible (about:blank, esquemas raros): no es historial propio.
    return false;
  }
}

/**
 * Retrocede a la página anterior cuando el historial es del propio sitio; si no
 * hay historial utilizable navega al `fallback` indicado (por defecto el
 * Dashboard). `replace` evita ensuciar el historial al caer al fallback.
 */
export function volverAtras(fallback: string = RUTA_FALLBACK_VOLVER): void {
  if (typeof window === 'undefined') return;

  if (puedeVolverAtras()) {
    window.history.back();
    return;
  }
  window.location.assign(fallback || RUTA_FALLBACK_VOLVER);
}

/** Fallback declarado en el propio enlace (`data-volver-fallback`). */
function fallbackDelElemento(elemento: Element): string {
  const declarado = elemento.getAttribute('data-volver-fallback');
  const destino = String(declarado || '').trim();
  if (destino) return destino;
  // Sin atributo se respeta el `href` del enlace (destino natural del botón).
  const href = elemento.getAttribute('href') || '';
  return href.trim() || RUTA_FALLBACK_VOLVER;
}

// Bandera de módulo: la delegación se monta UNA sola vez por documento.
let delegacionMontada = false;

/**
 * Conecta la navegación inteligente a TODOS los `[data-volver]` del documento.
 *
 * Delegación global e idempotente (sobrevive a los re-render y a los enlaces
 * inyectados en caliente). Respeta los gestos del navegador: con Ctrl/Cmd/Shift/
 * Alt o con el botón secundario se deja actuar al navegador (abrir en pestaña
 * nueva sigue apuntando al `href` real).
 */
export function inicializarNavegacionVolver(): void {
  if (typeof document === 'undefined' || delegacionMontada) return;
  delegacionMontada = true;

  document.addEventListener('click', (evento) => {
    const click = evento as MouseEvent;
    if (click.defaultPrevented || click.button !== 0) return;
    if (click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return;

    const objetivo = click.target as Element | null;
    const enlace = objetivo && typeof objetivo.closest === 'function'
      ? objetivo.closest(SELECTOR_VOLVER)
      : null;
    if (!enlace) return;

    click.preventDefault();
    volverAtras(fallbackDelElemento(enlace));
  });
}
