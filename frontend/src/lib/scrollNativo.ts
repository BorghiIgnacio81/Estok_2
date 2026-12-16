// =============================================================================
// SCROLL NATIVO DEL DOCUMENTO · RESTAURACIÓN OBLIGATORIA AL CERRAR MODALES
// -----------------------------------------------------------------------------
// Contrato táctil del proyecto (styles/global.css → «SCROLL TÁCTIL GLOBAL»):
// `html` y `body` NUNCA pueden quedar con `overflow: hidden` ni
// `touch-action: none`; el gesto vertical de UN SOLO DEDO pertenece siempre al
// documento.
//
// Aun así, al desmontar un modal pueden quedar residuales:
//   · la utilidad de Tailwind `overflow-hidden` aplicada a <body>,
//   · la clase `gve-bloqueo-scroll` de una hoja de vista,
//   · un estilo en línea (`body.style.overflow = 'hidden'`) escrito al abrir.
//
// Esta función es la ÚNICA red de seguridad: se llama SIEMPRE en el cierre de
// cada modal y devuelve `document.body` y `document.documentElement` al scroll
// nativo de forma EXPLÍCITA (sin depender de qué clase o estilo haya quedado
// pegado). Es idempotente: llamarla de más no tiene efectos secundarios.
//
// NO se toca la clase `estok-resize-lock`: tiene su propio ciclo con contador
// (`lib/bloqueoScrollGesto.ts`) y autoliberación `:has()` en styles/global.css.
// =============================================================================

/** Clases conocidas que congelan el scroll del documento (se retiran al cerrar). */
const CLASES_BLOQUEO_DOCUMENTO = ['overflow-hidden', 'gve-bloqueo-scroll'];

/** Devuelve el scroll vertical nativo (1 dedo) a <body> y <html>. */
export function restaurarScrollNativo(): void {
  if (typeof document === 'undefined') return;

  const raiz = document.documentElement;
  const cuerpo = document.body;

  // 1) Clases residuales de bloqueo (Tailwind / hojas de vista).
  if (cuerpo) cuerpo.classList.remove(...CLASES_BLOQUEO_DOCUMENTO);
  raiz.classList.remove(...CLASES_BLOQUEO_DOCUMENTO);

  // 2) Estilos en línea: el documento vuelve al scroll vertical nativo.
  //    El `!important` de styles/global.css sigue mandando sobre estos valores
  //    (html: overflow-y auto · overflow-x clip; body: overflow visible ·
  //    touch-action: pan-y), así que estas asignaciones son la red de
  //    seguridad y nunca rompen el layout.
  if (cuerpo) {
    // `body` NO debe quedar como contenedor de scroll: el único scroller del
    // flujo normal es el viewport (ver styles/global.css, «SCROLL TÁCTIL
    // GLOBAL»). Con `overflow: auto` el hit-test del dedo se detenía en un
    // body de altura auto (scroller sin rango) y la página quedaba inmóvil.
    cuerpo.style.overflow = 'visible';
    cuerpo.style.touchAction = 'pan-y';
  }
  raiz.style.overflow = 'auto';
  raiz.style.touchAction = 'pan-y';
}
