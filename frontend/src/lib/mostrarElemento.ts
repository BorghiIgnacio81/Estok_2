// =============================================================================
// MOSTRAR / OCULTAR UN ELEMENTO POR LA CLASE `hidden`
// -----------------------------------------------------------------------------
// Primitiva DOM ÚNICA del frontend: la usan la capa de vista del inventario
// jerárquico (listadoJerarquicoVista.ts, que la re-exporta para no tocar a sus
// consumidores) y el montaje del slider «🎠 Carrusel XL» de /objetos
// (lib/objetos/carruselObjetosVista.ts). Se extrajo para que el visor del
// carrusel no tenga que importar la capa de vista completa (evita un ciclo de
// imports) ni reimplementar el toggle.
// =============================================================================

/** Muestra u oculta un elemento por la clase `hidden` (idempotente). */
export function mostrar(el: HTMLElement | null, visible: boolean): void {
  if (!el) return;
  el.classList.toggle('hidden', !visible);
}
