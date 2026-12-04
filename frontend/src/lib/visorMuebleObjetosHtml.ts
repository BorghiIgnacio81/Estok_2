// =============================================================================
// LISTADO INTERIOR DE OBJETOS DEL MUEBLE (Visor Contenedor Grande)
// -----------------------------------------------------------------------------
// Bloque «📦 Objetos guardados» de la ficha de un mueble/contenedor subdividido:
//
//   · lista el SUBÁRBOL COMPLETO del mueble activo (los objetos sueltos en el
//     cuerpo + los de cada estante/cajón, incluso anidados),
//   · los muestra como TABLA de dos columnas —«Objeto» y «División /
//     compartimento»— con la ruta exacta de cada compartimento,
//   · ofrece el filtro por división (lib/visorMuebleDivisionFiltro.ts).
//
// Se extrajo de `visorContenedorGrandeHtml.ts` para respetar el límite de
// modularidad del proyecto (< 400 líneas por archivo de UI). Aquel módulo
// reexporta el bloque; este archivo es la fuente ÚNICA de su markup.
// =============================================================================

import { escapeHtml } from './mapaJerarquico';
import { indicadorTransitoHtml } from './indicadorTransito';
// MINIFOTO del objeto (foto real o ícono canónico): fuente ÚNICA de las listas.
import { minifotoObjetoHtml } from './objetos/minifotoObjeto';
// FILTRO POR DIVISIÓN: fuente ÚNICA del filtrado (selector + estado).
import { opcionesDivisionHtml } from './visorMuebleDivisionFiltro';
import type { DivisionConObjetos } from './visorMuebleDivisionFiltro';
// Tipos del visor: import SÓLO de tipos (se borra en runtime, sin ciclo real).
import type { MuebleVisor, SubContVisor, SubObjVisor } from './visorContenedorGrandeHtml';

/** Etiqueta roja del flag «En Tránsito Interno» (dentro del mueble, sin estante fino). */
export function etiquetaTransitoHtml(): string {
  return indicadorTransitoHtml('interno');
}

/** Fila del listado interior: objeto + división exacta donde vive. */
interface FilaObjetoMueble {
  objeto: SubObjVisor;
  /** Ruta legible del compartimento ('' = suelto en el cuerpo del mueble). */
  division: string;
  /** Contenedor directo que lo aloja (id del mueble si está suelto). */
  divisionId: string;
  /** Cadena de divisiones desde el mueble hasta su contenedor (para filtrar). */
  ancestros: string[];
}

/** Ruta de un contenedor del subárbol + la cadena de IDs que la compone. */
interface RutaContenedor {
  nombres: string[];
  ancestros: string[];
}

/**
 * OBJETOS DEL MUEBLE — SUBÁRBOL COMPLETO con su división de origen.
 *
 * Devuelve dos cosas:
 *   · `filas`      → cada objeto guardado en el mueble MÁS los que viven dentro
 *                    de sus divisiones internas (estantes, cajones, sub-estantes),
 *                    anotando el compartimento exacto («Estante 1»,
 *                    «Estante 2 › Cajón Superior») y la cadena de ancestros que
 *                    usa el filtro.
 *   · `divisiones` → TODAS las divisiones del subárbol (aunque estén vacías) con
 *                    la cantidad de objetos que muestran, para el selector.
 *
 * El recorrido usa los sub-contenedores ya cargados del cuarto: sin fetch extra.
 */
function objetosDelMueble(
  m: MuebleVisor,
  objs: SubObjVisor[],
  conts: SubContVisor[],
): { filas: FilaObjetoMueble[]; divisiones: DivisionConObjetos[] } {
  const hijosPorPadre = new Map<string, SubContVisor[]>();
  conts.forEach((c) => {
    const padre = c.parent_contenedor;
    if (!padre) return;
    const lista = hijosPorPadre.get(padre) ?? [];
    lista.push(c);
    hijosPorPadre.set(padre, lista);
  });
  // Ruta de cada contenedor del subárbol ([] = el propio mueble).
  const rutaPorContenedor = new Map<string, RutaContenedor>([
    [m.id, { nombres: [], ancestros: [] }],
  ]);
  const recorrer = (padreId: string, base: RutaContenedor): void => {
    (hijosPorPadre.get(padreId) ?? []).forEach((hijo) => {
      if (rutaPorContenedor.has(hijo.id)) return;
      const ruta: RutaContenedor = {
        nombres: [...base.nombres, hijo.nombre],
        ancestros: [...base.ancestros, hijo.id],
      };
      rutaPorContenedor.set(hijo.id, ruta);
      recorrer(hijo.id, ruta);
    });
  };
  recorrer(m.id, { nombres: [], ancestros: [] });

  const filas: FilaObjetoMueble[] = objs
    .filter((o) => o.contenedor != null && rutaPorContenedor.has(String(o.contenedor)))
    .map((o) => {
      const ruta = rutaPorContenedor.get(String(o.contenedor)) as RutaContenedor;
      return {
        objeto: o,
        division: ruta.nombres.join(' › '),
        divisionId: String(o.contenedor),
        ancestros: ruta.ancestros,
      };
    })
    // AGRUPADO POR DIVISIÓN: la tabla se lee de arriba a abajo por compartimento.
    .sort(
      (a, b) =>
        a.division.localeCompare(b.division, 'es') ||
        String(a.objeto.nombre).localeCompare(String(b.objeto.nombre), 'es'),
    );

  const divisiones: DivisionConObjetos[] = [];
  rutaPorContenedor.forEach((ruta, id) => {
    if (id === m.id) return;
    divisiones.push({
      id,
      ruta: ruta.nombres.join(' › '),
      objetos: filas.filter((fila) => fila.ancestros.includes(id)).length,
    });
  });
  divisiones.sort((a, b) => a.ruta.localeCompare(b.ruta, 'es'));

  return { filas, divisiones };
}

/**
 * OBJETOS GUARDADOS EN EL MUEBLE · TABLA DE DOS COLUMNAS + FILTRO POR DIVISIÓN
 * -----------------------------------------------------------------------------
 * El selector de la barra filtra el listado por división y queda SINCRONIZADO
 * con el clic sobre una división del lienzo (el «panel izquierdo» de la ficha):
 * la autoridad del filtrado vive en lib/visorMuebleDivisionFiltro.ts.
 *
 * Cada fila conserva la interactividad anterior: la MINIFOTO abre el modal de
 * edición del objeto (datos · ubicación · eliminar) y el chip sigue siendo
 * arrastrable hacia la canasta (`draggable` + `data-mueble-obj-dnd`).
 */
export function muebleObjetosHtml(
  m: MuebleVisor,
  objs: SubObjVisor[],
  conts: SubContVisor[] = [],
): string {
  const { filas, divisiones } = objetosDelMueble(m, objs, conts);
  if (!filas.length) return '';

  const filasHtml = filas
    .map(({ objeto: o, division, divisionId, ancestros }) => {
      // La división suelta (sin estante) se declara explícitamente: es un dato,
      // no un hueco vacío en la columna.
      const celdaDivision = division
        ? `<span class="mueble-objetos-division" title="División exacta: ${escapeHtml(division)}">🗄️ <span class="mueble-objetos-division-texto">${escapeHtml(division)}</span></span>`
        : '<span class="mueble-objetos-division mueble-objetos-division-vacia" title="Guardado directamente en el cuerpo del mueble, sin estante ni cajón">📦 Cuerpo del mueble</span>';
      return `<div class="mueble-objetos-fila" role="row" data-division-id="${escapeHtml(divisionId)}" data-division-ancestros="${escapeHtml(ancestros.join(' '))}">
        <span class="mueble-objetos-celda mueble-objetos-celda-objeto" role="cell">
          <span class="mueble-item mueble-item-objeto${o.en_transito_interno ? ' mueble-item-transito-fila' : ''}" draggable="true" data-mueble-obj-dnd="${o.id}" title="Tocá «${escapeHtml(o.nombre)}» para editarlo · arrastralo para reacomodarlo o extraerlo a la bandeja">
            <button type="button" class="mueble-item-abrir" data-objeto-editar="${o.id}" title="Editar «${escapeHtml(o.nombre)}» (datos, ubicación o eliminar)">
              ${minifotoObjetoHtml(o, {
                clases: 'mueble-item-img mueble-item-img-objeto',
                alt: String(o.nombre ?? ''),
                atributos: 'draggable="false"',
              })}
            </button>
            <span class="mueble-item-nombre">${escapeHtml(o.nombre)}</span>
          </span>
          ${o.en_transito_interno ? etiquetaTransitoHtml() : ''}
        </span>
        <span class="mueble-objetos-celda mueble-objetos-celda-division" role="cell">${celdaDivision}</span>
      </div>`;
    })
    .join('');

  return `<div class="mueble-objetos-sueltos mueble-objetos-panel">
    <div class="mueble-objetos-barra">
      <span class="mueble-objetos-titulo">📦 Objetos guardados</span>
      <span class="mueble-objetos-conteo" data-mueble-objetos-conteo title="Objetos visibles según el filtro de división">${filas.length}</span>
      <label class="mueble-objetos-filtro" title="Filtrar el listado por división del mueble">
        <span class="mueble-objetos-filtro-texto">División</span>
        <select class="mueble-objetos-select" data-mueble-filtro-division>${opcionesDivisionHtml(
          divisiones,
          filas.length,
        )}</select>
      </label>
    </div>
    <div class="mueble-objetos-tabla" role="table" aria-label="Objetos guardados en ${escapeHtml(
      m.nombre,
    )} por división" data-mueble-objetos-lista>
      <div class="mueble-objetos-fila mueble-objetos-fila-cab" role="row">
        <span class="mueble-objetos-celda mueble-objetos-celda-objeto" role="columnheader">Objeto</span>
        <span class="mueble-objetos-celda mueble-objetos-celda-division" role="columnheader">División / compartimento</span>
      </div>
      ${filasHtml}
    </div>
  </div>`;
}
