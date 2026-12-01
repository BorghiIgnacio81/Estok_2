// =============================================================================
// ORDENAMIENTO DE LA TABLA DE OBJETOS (/objetos · modo «📄 Tabla / Compacta»)
// -----------------------------------------------------------------------------
// Encabezados interactivos: un clic en «Nombre», «Ubicación / Caja»,
// «Categoría», «Estado» o «Fecha» ordena la tabla de forma ASCENDENTE y un
// segundo clic la invierte (DESCENDENTE). La columna activa muestra ▲ / ▼
// (declarado en el CSS a partir de `aria-sort`) y el resto queda en `none`.
//
// La comparación usa los `data-orden-*` que ya vienen normalizados en cada
// <tr> desde lib/objetos/tablaObjetosRender.ts (minúsculas, sin tildes e ISO
// para las fechas): este módulo sólo mueve filas dentro del <tbody>, sin
// reconstruir HTML ni volver a consultar la API.
//
// El orden elegido se recuerda por `data-tabla-id` y se re-aplica después de
// cada re-render del inventario (`reaplicarOrdenTablasObjetos`), así filtrar o
// refrescar el listado no borra la elección del operador.
// =============================================================================

import { CRITERIOS_ORDEN_OBJETOS } from './tablaObjetosRender';
import type { CriterioOrdenObjetos } from './tablaObjetosRender';

interface EstadoOrden {
  criterio: CriterioOrdenObjetos;
  descendente: boolean;
}

/** Orden vigente por tabla (clave = `data-tabla-id`). */
const estadoPorTabla = new Map<string, EstadoOrden>();

/** La delegación de clics se instala una sola vez por página. */
let inicializado = false;

/** ¿El atributo `data-ordenar` es una columna ordenable? */
function esCriterioOrden(valor: string | null): valor is CriterioOrdenObjetos {
  return Boolean(valor) && (CRITERIOS_ORDEN_OBJETOS as string[]).includes(valor as string);
}

/** Valor comparable de una fila para la columna pedida. */
function valorDeFila(fila: HTMLTableRowElement, criterio: CriterioOrdenObjetos): string {
  return fila.getAttribute('data-orden-' + criterio) || '';
}

/** Refleja el orden activo en `aria-sort` (el CSS dibuja la flecha ▲ / ▼). */
function marcarCabecera(
  tabla: HTMLTableElement,
  criterio: CriterioOrdenObjetos,
  descendente: boolean,
): void {
  const cabeceras = tabla.tHead ? Array.from(tabla.tHead.querySelectorAll('th')) : [];
  for (const th of cabeceras) {
    const boton = th.querySelector<HTMLElement>('[data-ordenar]');
    const clave = boton ? boton.getAttribute('data-ordenar') : null;
    th.setAttribute(
      'aria-sort',
      clave === criterio ? (descendente ? 'descending' : 'ascending') : 'none',
    );
  }
}

/**
 * Ordena las filas del <tbody> de una tabla. Las filas SIN dato ('' en la
 * columna activa) quedan siempre al final, en ambos sentidos: es lo que el
 * operador espera al buscar por fecha o ubicación cargada.
 */
export function ordenarTablaObjetos(
  tabla: HTMLTableElement,
  criterio: CriterioOrdenObjetos,
  descendente: boolean,
): void {
  const cuerpo = tabla.tBodies.item(0);
  if (!cuerpo) return;
  const filas = Array.from(cuerpo.querySelectorAll<HTMLTableRowElement>('tr'));

  filas.sort((filaA, filaB) => {
    const valorA = valorDeFila(filaA, criterio);
    const valorB = valorDeFila(filaB, criterio);
    if (!valorA && !valorB) return 0;
    if (!valorA) return 1;
    if (!valorB) return -1;
    // La fecha viaja en ISO (aaaa-mm-ddThh:mm:ss): comparar como texto ya la
    // deja en orden cronológico. El resto se compara en español, ignorando
    // tildes y mayúsculas y reconociendo números («Caja 2» antes que «Caja 10»).
    const comparacion = criterio === 'fecha'
      ? valorA.localeCompare(valorB)
      : valorA.localeCompare(valorB, 'es', { numeric: true, sensitivity: 'base' });
    return descendente ? -comparacion : comparacion;
  });

  for (const fila of filas) cuerpo.appendChild(fila);
  marcarCabecera(tabla, criterio, descendente);
}

/** Instala (una sola vez) la delegación de clics de los encabezados. */
export function initTablaObjetosOrden(): void {
  if (inicializado) return;
  inicializado = true;

  document.addEventListener('click', (event) => {
    const objetivo = event.target as HTMLElement | null;
    const boton = objetivo && objetivo.closest ? objetivo.closest<HTMLElement>('[data-ordenar]') : null;
    if (!boton) return;
    const tabla = boton.closest('table');
    if (!tabla) return;
    const criterio = boton.getAttribute('data-ordenar');
    if (!esCriterioOrden(criterio)) return;

    const tablaId = tabla.getAttribute('data-tabla-id') || '';
    const previo = estadoPorTabla.get(tablaId);
    // Primer clic en la columna → ascendente. Segundo clic → descendente.
    const descendente = Boolean(previo && previo.criterio === criterio && !previo.descendente);
    estadoPorTabla.set(tablaId, { criterio, descendente });
    ordenarTablaObjetos(tabla as HTMLTableElement, criterio, descendente);
    event.preventDefault();
  });
}

/**
 * Re-aplica el orden recordado a las tablas presentes en el DOM. Se llama al
 * final de cada render del inventario: el HTML se reconstruye desde el payload
 * y el orden elegido por el operador se mantiene. Las tablas que ya no existen
 * (por ejemplo, al pasar al modo Normal) se descartan del estado.
 */
export function reaplicarOrdenTablasObjetos(): void {
  for (const [tablaId, estado] of Array.from(estadoPorTabla.entries())) {
    const selector = 'table.tabla-objetos[data-tabla-id="'
      + (window.CSS && window.CSS.escape ? window.CSS.escape(tablaId) : tablaId)
      + '"]';
    const tabla = document.querySelector<HTMLTableElement>(selector);
    if (!tabla) {
      estadoPorTabla.delete(tablaId);
      continue;
    }
    ordenarTablaObjetos(tabla, estado.criterio, estado.descendente);
  }
}
