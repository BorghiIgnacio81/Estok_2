// =============================================================================
// FILTRO POR DIVISIÓN · LISTADO DE OBJETOS DEL INTERIOR DE UN MUEBLE
// -----------------------------------------------------------------------------
// El panel «📦 Objetos guardados» del Visor Contenedor Grande lista TODO el
// subárbol del mueble activo (los objetos sueltos en el cuerpo + los de cada
// estante/cajón, incluso anidados) con una COLUMNA que declara el compartimento
// exacto donde vive cada uno.
//
// Este módulo es la ÚNICA autoridad del filtrado:
//   · `opcionesDivisionHtml()`  → arma las opciones del selector (puro, SSR-safe).
//   · `conectarFiltroDivision()` → conecta el selector, el clic sobre una
//     división del lienzo (el «panel izquierdo» de la ficha) y aplica el filtro
//     sobre las filas ya renderizadas.
//
// SINCRONIZACIÓN DE ESTADO: la división elegida se recuerda mientras el MISMO
// mueble siga abierto (los repintados por innerHTML la conservan) y se descarta
// automáticamente al conmutar de mueble, para no abrir la ficha nueva filtrada
// por una división que pertenece a otro espacio.
// =============================================================================

import { escapeHtml } from './escapeHtml';

/** Valor del selector que representa «todas las divisiones». */
export const TODAS_LAS_DIVISIONES = '';

/** División navegable del mueble con la cantidad de objetos de su subárbol. */
export interface DivisionConObjetos {
  /** ID del contenedor de la división (estante / cajón / sub-estante). */
  id: string;
  /** Ruta legible: «Estante 1» o «Estante 1 › Cajón Superior». */
  ruta: string;
  /** Objetos que se ven al elegirla (ella + sus sub-divisiones). */
  objetos: number;
}

/** Filtro vigente por mueble (se reinicia al cambiar de espacio). */
let muebleDelFiltro: string | null = null;
let divisionElegida: string = TODAS_LAS_DIVISIONES;

/**
 * Opciones del selector de división. La primera es siempre «Todas» con el total.
 * Markup puro: lo consume `visorContenedorGrandeHtml.muebleObjetosHtml`.
 */
export function opcionesDivisionHtml(
  divisiones: DivisionConObjetos[],
  totalObjetos: number,
  seleccionada: string = divisionElegida,
): string {
  const todas = `<option value="${TODAS_LAS_DIVISIONES}"${
    seleccionada ? '' : ' selected'
  }>Todas las divisiones (${totalObjetos})</option>`;
  const resto = divisiones
    .map(
      (d) =>
        `<option value="${escapeHtml(d.id)}"${d.id === seleccionada ? ' selected' : ''}>${escapeHtml(
          d.ruta,
        )} (${d.objetos})</option>`,
    )
    .join('');
  return todas + resto;
}

/** `true` si el identificador corresponde a alguna opción del selector. */
function opcionExistente(select: HTMLSelectElement, id: string): boolean {
  return Array.from(select.options).some((opcion) => opcion.value === id);
}

/**
 * Conecta el filtro del listado de objetos del mueble activo.
 *
 * - `[data-mueble-filtro-division]` → selector del panel (fuente primaria).
 * - División del LIENZO del mueble (`[data-inplace-card][data-id]` dentro de
 *   `.mueble-grilla`) → al tocarla se filtra su contenido; volver a tocarla
 *   restablece «Todas». No interfiere con el renombrado in-place ni con los
 *   botones de la tarjeta.
 * - Las filas se ocultan por `[data-division-ancestros]`, que contiene la
 *   cadena de divisiones del objeto: así una sub-división (Cajón dentro de un
 *   Estante) también aparece al elegir su división padre.
 */
export function conectarFiltroDivision(scope: ParentNode, muebleId: string): void {
  const select = scope.querySelector<HTMLSelectElement>('[data-mueble-filtro-division]');
  const lista = scope.querySelector<HTMLElement>('[data-mueble-objetos-lista]');
  if (!select || !lista) return;

  const filas = Array.from(lista.querySelectorAll<HTMLElement>('[data-division-ancestros]'));
  const conteo = scope.querySelector<HTMLElement>('[data-mueble-objetos-conteo]');

  // Cambió el mueble inspeccionado → el filtro anterior no aplica.
  if (muebleDelFiltro !== muebleId) {
    muebleDelFiltro = muebleId;
    divisionElegida = TODAS_LAS_DIVISIONES;
  }

  const aplicar = (id: string): void => {
    const elegida = id && opcionExistente(select, id) ? id : TODAS_LAS_DIVISIONES;
    divisionElegida = elegida;
    select.value = elegida;
    let visibles = 0;
    filas.forEach((fila) => {
      const ancestros = String(fila.dataset.divisionAncestros || '')
        .split(' ')
        .filter(Boolean);
      const mostrar = !elegida || ancestros.includes(elegida);
      fila.hidden = !mostrar;
      if (mostrar) visibles += 1;
    });
    if (conteo) {
      conteo.textContent = elegida ? `${visibles} de ${filas.length}` : String(filas.length);
    }
  };

  select.addEventListener('change', () => aplicar(select.value));

  // PANEL IZQUIERDO (lienzo del mueble): clic en una división → su contenido.
  scope.querySelectorAll<HTMLElement>('.mueble-grilla [data-inplace-card][data-id]').forEach(
    (celda) => {
      celda.addEventListener('click', (evento) => {
        const objetivo = evento.target as HTMLElement | null;
        // Renombrado in-place, botones (🗑️ / duplicar / +) y campos: no filtran.
        if (!objetivo || objetivo.closest('[data-inplace-renombrar], button, input, select, textarea')) {
          return;
        }
        const id = String(celda.dataset.id || '');
        if (!id) return;
        // Segundo clic sobre la MISMA división → vuelve a «Todas».
        aplicar(divisionElegida === id ? TODAS_LAS_DIVISIONES : id);
      });
    },
  );

  // Estado inicial: repone la división que había elegido el operador.
  aplicar(divisionElegida);
}
