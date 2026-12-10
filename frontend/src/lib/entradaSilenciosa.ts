// =============================================================================
// ENTRADA SILENCIOSA DE TEXTO (Enter sin submit nativo y sin saltos)
// -----------------------------------------------------------------------------
// Contrato ÚNICO de la tecla «Enter» en los campos donde el operador escribe el
// NOMBRE de un espacio, mueble, estante o caja del módulo de Almacenamiento:
//
//   1. `preventDefault()` SIEMPRE: si el campo vive dentro de un `<form>` (el
//      modal técnico de edición/alta), la tecla Enter dispara el SUBMIT NATIVO
//      del navegador —recarga, navegación y salto de scroll—. Acá queda anulado.
//   2. `stopPropagation()`: ningún atajo global del documento (Esc/Enter del
//      modal, delegación del tablero) se entera de la tecla.
//   3. `blur()` SUAVE: los editores in-place (`lib/lienzoInteractivo.ts`) y los
//      modales confirman en el `blur` del campo, así que desenfocar equivale a
//      «guardar y cerrar la edición» sin re-render ni desplazamiento de página.
//
// Módulo de DOM puro: no hace fetch, no conoce el backend ni el estado de ningún
// lienzo. Lo consumen lib/lienzoInteractivo.ts (renombrado in-place de los dos
// visores) y components/GeneradorVisualEspacial.tsx (modal «Crear Espacio»).
// =============================================================================

/** Marca que impide enlazar la MISMA tecla dos veces sobre un mismo campo. */
const MARCA_ENTER = 'enterSilencioso';

/**
 * ¿La tecla es un «Enter» que cierra la edición?
 *
 * Se excluyen Shift+Enter (salto de línea deliberado en un `<textarea>`) y la
 * composición IME (`isComposing`): en teclados asiáticos el Enter confirma el
 * candidato y NO debe cerrar el campo.
 */
function esEnterDeCierre(ev: KeyboardEvent): boolean {
  return ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing;
}

/** Manejador compartido: anula el submit nativo y desenfoca sin mover la vista. */
function manejarEnter(ev: KeyboardEvent): void {
  if (!esEnterDeCierre(ev)) return;
  // 1) BLOQUEO DEL SUBMIT NATIVO (y de cualquier acción por defecto del form).
  ev.preventDefault();
  // 2) La tecla no se propaga a los atajos globales del documento.
  ev.stopPropagation();
  // 3) CIERRE SUAVE: el `blur` dispara el guardado en segundo plano.
  const campo = ev.currentTarget;
  if (campo instanceof HTMLElement) campo.blur();
}

/**
 * Conecta la tecla «Enter» silenciosa en TODOS los campos de texto que matcheen
 * `selector` dentro de `scope`.
 *
 * Idempotente: cada campo queda marcado en su `dataset`, así el llamado repetido
 * (los paneles y el modal se repintan por `innerHTML` varias veces por sesión)
 * nunca registra dos listeners sobre el mismo nodo vivo.
 */
export function conectarEnterSilencioso(scope: ParentNode, selector: string): void {
  scope.querySelectorAll<HTMLInputElement>(selector).forEach((campo) => {
    if (campo.dataset[MARCA_ENTER] === '1') return;
    campo.dataset[MARCA_ENTER] = '1';
    // Teclado virtual móvil: la tecla de acción se rotula «Listo», no «Enter».
    if (!campo.hasAttribute('enterkeyhint')) campo.setAttribute('enterkeyhint', 'done');
    campo.addEventListener('keydown', manejarEnter);
  });
}
