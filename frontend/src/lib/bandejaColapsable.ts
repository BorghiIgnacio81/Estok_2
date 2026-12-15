// =============================================================================
// BOTÓN PARA MINIMIZAR / DESPLEGAR LA BARRA LATERAL DE ALMACENAMIENTO (MÓVIL)
// -----------------------------------------------------------------------------
// Un único estado —la clase `bandeja-colapsada` en <html>— gobierna los DOS
// hosts de la canasta «🧺 Elementos por ubicar» que se ven en el teléfono:
//
//   · ≥768px (tablet o teléfono en horizontal) → panel lateral flotante
//     `#bandejaSinUbicar` (`.bandeja-lateral`): se desliza fuera de pantalla
//     por la derecha y el contenedor principal recupera el ancho reservado
//     (`md:pr-96` / `17rem` en landscape) → el lienzo usa el 100% del ancho.
//   · <768px (teléfono en vertical) → canasta del pie `#bandejaSinUbicarMovil`
//     (`.bandeja-movil`): se pliega y el documento queda sólo con el lienzo.
//
// El botón de alternancia vive en la cabecera de cada host y, cuando el panel
// está colapsado, aparece un botón flotante fijo en el borde derecho para
// volver a desplegarlo (vertical y landscape).
//
// CONTRATO ANTI-REGRESIÓN: este módulo SÓLO alterna una clase CSS. No recarga,
// no re-renderiza el lienzo, no toca `scrollTop`/`scrollLeft`, ni el zoom, ni
// ningún estado del tablero. Las reglas visuales viven en
// styles/almacenamiento-bandeja-colapsable.css.
// =============================================================================

/** Clase que aplica el estado colapsado sobre <html>. */
const CLASE_COLAPSADA = 'bandeja-colapsada';

/** Selector único de todos los disparadores (cabeceras + botón flotante). */
const SELECTOR_BOTONES = '[data-bandeja-toggle]';

const ETIQUETA_COLAPSAR = 'Minimizar la bandeja de elementos por ubicar';
const ETIQUETA_MOSTRAR = 'Mostrar la bandeja de elementos por ubicar';

function estaColapsada(): boolean {
  return document.documentElement.classList.contains(CLASE_COLAPSADA);
}

/** Aplica el estado y sincroniza la accesibilidad (aria-expanded / title). */
function aplicarEstado(colapsada: boolean): void {
  document.documentElement.classList.toggle(CLASE_COLAPSADA, colapsada);
  const etiqueta = colapsada ? ETIQUETA_MOSTRAR : ETIQUETA_COLAPSAR;
  document.querySelectorAll<HTMLElement>(SELECTOR_BOTONES).forEach((boton) => {
    boton.setAttribute('aria-expanded', String(!colapsada));
    boton.setAttribute('aria-label', etiqueta);
    boton.title = etiqueta;
  });
}

export function initBandejaColapsable(): void {
  const botones = document.querySelectorAll<HTMLElement>(SELECTOR_BOTONES);
  if (!botones.length) return;

  botones.forEach((boton) => {
    boton.addEventListener('click', (evento) => {
      evento.preventDefault();
      aplicarEstado(!estaColapsada());
    });
  });

  // Arranca SIEMPRE desplegada: el estado no se persiste entre recargas para
  // que nadie quede con la bandeja oculta al volver a entrar.
  aplicarEstado(false);
}
