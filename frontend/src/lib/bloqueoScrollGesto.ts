// =============================================================================
// BLOQUEO TOTAL DEL SCROLL DURANTE UNA REDIMENSIÓN (móvil / iOS Safari)
// -----------------------------------------------------------------------------
// Mientras el dedo está sobre un tirador de tamaño la página debe quedar 100%
// inmóvil: ni scroll, ni rebote elástico, ni pinch-to-zoom. Este módulo expone:
//
//   - `iniciarBloqueoResize()` → activa la bandera `isResizing` y agrega la
//     clase `estok-resize-lock` en <html> (overflow:hidden + overscroll:none,
//     ver styles/global.css). Devuelve la liberación idempotente que cada motor
//     llama en pointerup / pointercancel.
//   - `estaRedimensionando()` → estado consultable por cualquier consumidor
//     (equivalente a `hayGestoActivo()` para el arrastre).
//
// El bloqueo es REENTRANTE (contador): si dos tiradores conviven en una misma
// ráfaga, la clase recién se retira al soltar el último. NO se usa
// `position: fixed` en el body: recolocar el documento al iniciar el gesto
// produciría justamente el salto visual que se intenta eliminar.
// =============================================================================

/** Clase que congela el documento (declarada en styles/global.css). */
const CLASE_BLOQUEO = 'estok-resize-lock';

/** Cantidad de gestos de redimensión activos (bandera `isResizing`). */
let gestosActivos = 0;

/** Posición del documento al iniciar el gesto (se restaura al soltar). */
let scrollX = 0;
let scrollY = 0;

/** ¿Hay una redimensión en curso AHORA MISMO? (bandera tipo `isResizing`). */
export function estaRedimensionando(): boolean {
  return gestosActivos > 0;
}

/**
 * RED DE SEGURIDAD · libera el bloqueo AHORA, sin esperar al gesto.
 *
 * Si el `pointerup` del gesto nunca llega (el WebView toma el gesto, la pieza
 * se re-renderiza y el nodo con el listener desaparece, cambio de app o
 * rotación en pleno arrastre) la clase `estok-resize-lock` quedaría PEGADA en
 * <html> y —con `overflow: hidden !important` (styles/global.css)— el documento
 * dejaría de scrollear hasta recargar. Esta liberación deja el contador en cero
 * y retira la clase: el scroll vertical táctil vuelve solo.
 */
function liberarForzado(): void {
  if (gestosActivos === 0 && !document.documentElement.classList.contains(CLASE_BLOQUEO)) return;
  gestosActivos = 0;
  document.documentElement.classList.remove(CLASE_BLOQUEO);
  document.body?.classList.remove(CLASE_BLOQUEO);
  restaurarScroll();
}

/** Restaura la posición exacta del documento sin animación (`scroll-behavior`). */
function restaurarScroll(): void {
  if (window.scrollX === scrollX && window.scrollY === scrollY) return;
  // global.css declara `scroll-behavior: smooth` en <html>: se anula un instante
  // para que la restauración sea instantánea (nunca se ve un desplazamiento).
  const raiz = document.documentElement;
  const previo = raiz.style.scrollBehavior;
  raiz.style.scrollBehavior = 'auto';
  window.scrollTo(scrollX, scrollY);
  raiz.style.scrollBehavior = previo;
}

/**
 * Congela el documento durante un gesto de redimensión.
 * Debe llamarse en el `pointerdown` del tirador (después de validar el gesto)
 * y liberarse SIEMPRE en `pointerup` / `pointercancel`.
 */
export function iniciarBloqueoResize(): () => void {
  if (gestosActivos === 0) {
    scrollX = window.scrollX;
    scrollY = window.scrollY;
    document.documentElement.classList.add(CLASE_BLOQUEO);
    document.body?.classList.add(CLASE_BLOQUEO);
  }
  gestosActivos += 1;
  let liberado = false;
  return (): void => {
    if (liberado) return;
    liberado = true;
    gestosActivos = Math.max(0, gestosActivos - 1);
    if (gestosActivos > 0) return;
    document.documentElement.classList.remove(CLASE_BLOQUEO);
    document.body?.classList.remove(CLASE_BLOQUEO);
    // iOS puede colapsar el offset al aplicar overflow:hidden: se repone la
    // posición original (sin esto la pantalla "saltaría" al soltar).
    restaurarScroll();
  };
}

// =============================================================================
// RED DE SEGURIDAD GLOBAL (anti «scroll bloqueado» en móvil)
// -----------------------------------------------------------------------------
// Los tiradores escuchan `pointerup` / `pointercancel` SOBRE SU PROPIA PIEZA.
// Si esa pieza desaparece del DOM durante el gesto (re-render del panel), si el
// WebView/TWA se queda con el gesto o si la app pierde el foco o cambia de
// orientación, ese evento jamás llega y la clase `estok-resize-lock` quedaría
// pegada en <html>. Estos listeners de `window` la retiran SIEMPRE al terminar
// el puntero o al perder el foco/visibilidad/orientación. Son `passive`: sólo
// observan, nunca llaman a `preventDefault`.
// =============================================================================
if (typeof window !== 'undefined') {
  const CAPTURA: AddEventListenerOptions = { capture: true, passive: true };
  window.addEventListener('pointerup', liberarForzado, CAPTURA);
  window.addEventListener('pointercancel', liberarForzado, CAPTURA);
  window.addEventListener('blur', liberarForzado);
  window.addEventListener('pagehide', liberarForzado);
  window.addEventListener('orientationchange', liberarForzado);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) liberarForzado();
  });
}
