// =============================================================================
// CONTENIDO INTERNO DEL NODO ACTIVO · «📦 Objetos guardados»
// -----------------------------------------------------------------------------
// Panel derecho de la cascada de Almacenamiento: al abrir una CAJA / CONTENEDOR
// (ej. «Caja 01») o un MUEBLE SUBDIVIDIDO (ej. «Armario Espejo» con sus
// estantes) el operador necesita ver QUÉ HAY ADENTRO, no sólo las sub-divisiones
// geométricas del lienzo elástico.
//
// Este bloque agrega, debajo del editor, un acordeón «📦 Objetos guardados» con
// el LISTADO COMPLETO del mueble: los objetos guardados en el cuerpo del espacio
// MÁS los que viven dentro de cualquiera de sus divisiones internas, con la
// columna «División» que declara el compartimento exacto de cada uno (Estante 1,
// Cajón Superior, …), el casillero F·C y la marca «En tránsito interno». Sobre
// la tabla van los chips de FILTRO POR DIVISIÓN («Todas · Estante 1 · …»), que
// ocultan/muestran filas en el acto sin perder el listado completo.
//
// Módulo PURO de render (devuelve string HTML) + el conector del filtro: no hace
// fetch. Los datos ya vienen resueltos en el `InteriorNodo` del nivel activo
// (`objetos` directos y `objetosProfundos` con su división de origen).
// =============================================================================

import { escapeHtml } from '../../mapaJerarquico';
import { indicadorTransitoHtml } from '../../indicadorTransito';
// MINIFOTO DEL OBJETO (foto real o ícono canónico de su categoría): fuente
// ÚNICA compartida con las tarjetas, la tabla y los visores de Almacenamiento.
import { minifotoObjetoHtml } from '../../objetos/minifotoObjeto';
// TIPO DE ENTIDAD REAL del arrastre (caja vs espacio): fuente ÚNICA del contrato.
import { tipoEntidadDeContenedor } from '../../arrastreEntidad';
import type { NodoPortal } from './estadoPortales';
import type { ObjetoDto, ObjetoEnDivision } from './datosNodosPortales';
// Regla ÚNICA de desvinculación (arquitectura anclada al cuarto no se desvincula).
import { puedeDesvincularse } from './desvincularSubespacio';
// TÍTULO EXACTO de las cajas del nivel: fuente ÚNICA en textosPortales.ts.
import { TITULO_CAJAS_NIVEL } from './textosPortales';

/** Casillero fino legible del objeto («F1·C2» o «sin casillero»). */
function casilleroDe(objeto: ObjetoDto): string {
  return objeto.parent_grid_row != null && objeto.parent_grid_col != null
    ? `F${objeto.parent_grid_row}·C${objeto.parent_grid_col}`
    : 'sin casillero';
}

/** Clave de filtro de un objeto: `directo` o el UUID de su división. */
function claveDivision(objeto: ObjetoEnDivision): string {
  return objeto.divisionId ? String(objeto.divisionId) : 'directo';
}

/**
 * Celda «División» de la fila: dice EXACTAMENTE en qué estante/cajón está
 * guardado el objeto. Sin división se marca «directo» (suelto en el espacio).
 */
function celdaDivisionHtml(objeto: ObjetoEnDivision): string {
  if (!objeto.divisionId) {
    return '<span class="text-[11px] text-gray-400" title="Guardado directamente en el espacio, sin división">directo</span>';
  }
  const nombre = escapeHtml(objeto.divisionNombre || 'División');
  const ruta = escapeHtml(objeto.divisionRuta || objeto.divisionNombre || '');
  return `<span class="inline-flex max-w-[150px] items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800" title="División exacta: ${ruta}">🗄️ <span class="truncate">${nombre}</span></span>`;
}

/**
 * Fila de la tabla: objeto real del mueble, TOTALMENTE interactiva.
 *
 * La fila entera lleva `data-objeto-editar`, así un clic en cualquier celda abre
 * el MODAL DE EDICIÓN del objeto —datos, ubicación o eliminación— sin salir de
 * Almacenamiento (lib/objetos/modalEditarObjeto.ts, delegación global).
 * Columnas: OBJETO (minifoto + nombre) · DIVISIÓN (estante/cajón exacto) ·
 * CASILLERO (F·C). `data-division-fila` alimenta el filtro por división.
 */
function objetoFilaHtml(objeto: ObjetoEnDivision): string {
  const transito = objeto.en_transito_interno
    ? ` ${indicadorTransitoHtml('interno', '🔴 pendiente de estante')}`
    : '';
  const nombre = escapeHtml(objeto.nombre);
  return `<tr class="border-t border-gray-200 align-middle cursor-pointer hover:bg-amber-50"
      data-objeto-editar="${escapeHtml(objeto.id)}"
      data-division-fila="${escapeHtml(claveDivision(objeto))}"
      title="Editar «${nombre}» (datos, ubicación o eliminar)">
      <td class="py-1.5 pr-2">
        <span class="flex items-center gap-1.5 min-w-0">
          ${minifotoObjetoHtml(objeto, {
            clases: 'h-6 w-6 rounded-md object-cover shrink-0 bg-slate-100',
            alt: String(objeto.nombre ?? ''),
          })}
          <span class="max-w-[150px] truncate text-xs text-gray-800">${nombre}</span>${transito}
        </span>
      </td>
      <td class="py-1.5 pr-2 whitespace-nowrap">${celdaDivisionHtml(objeto)}</td>
      <td class="py-1.5 whitespace-nowrap text-[11px] text-gray-400">${escapeHtml(casilleroDe(objeto))}</td>
    </tr>`;
}

/** Grupo de filtro del listado: una división (o «directo») con su conteo real. */
interface GrupoDivision {
  id: string;
  nombre: string;
  total: number;
}

/** Agrupa los objetos por división conservando el orden de aparición. */
function gruposDeDivision(objetos: ObjetoEnDivision[]): GrupoDivision[] {
  const grupos = new Map<string, GrupoDivision>();
  objetos.forEach((objeto) => {
    const id = claveDivision(objeto);
    const grupo = grupos.get(id) ?? {
      id,
      nombre: objeto.divisionNombre || 'Sin división',
      total: 0,
    };
    grupo.total += 1;
    grupos.set(id, grupo);
  });
  return [...grupos.values()];
}

/** Chip del filtro: `aria-pressed` marca el activo y Tailwind lo estiliza. */
function chipFiltroHtml(grupo: GrupoDivision, activo = false): string {
  return `<button type="button" data-filtro-division="${escapeHtml(grupo.id)}"
      aria-pressed="${activo ? 'true' : 'false'}"
      class="rounded-full border border-gray-300 bg-white px-2 py-0.5 text-[11px] font-medium text-gray-600 transition-base hover:border-amber-400 hover:text-amber-700 aria-pressed:border-amber-500 aria-pressed:bg-amber-500 aria-pressed:text-white"
      title="Mostrar sólo los objetos de «${escapeHtml(grupo.nombre)}»">${escapeHtml(grupo.nombre)} · ${grupo.total}</button>`;
}


/**
 * Acordeón «📦 Objetos guardados» del nodo activo — LISTADO COMPLETO.
 *
 * Enumera TODO el inventario del mueble/contenedor abierto: los objetos sueltos
 * en el espacio MÁS los guardados dentro de cualquiera de sus divisiones
 * internas (estantes, cajones, sub-estantes), con una columna «División» que
 * declara el compartimento exacto de cada uno.
 *
 * El filtro por división vive en los chips sobre la tabla y se conecta con
 * `initContenidoInterno` (sin re-render: oculta filas en el acto). Se abre por
 * defecto cuando hay objetos y queda cerrado, con el conteo «0», cuando el nodo
 * está vacío. Incluye el acceso a la ficha completa del contenedor.
 */
export function contenidoInternoHtml(
  nodo: NodoPortal,
  objetos: ObjetoDto[],
  objetosProfundos: ObjetoEnDivision[] = [],
): string {
  // FUENTE DEL LISTADO: el subárbol completo (nodo + divisiones internas). Si el
  // nivel no trae el recorrido, se degrada a los objetos directos sin división.
  const todos: ObjetoEnDivision[] = objetosProfundos.length
    ? objetosProfundos
    : objetos.map((objeto) => ({
        ...objeto,
        divisionId: null,
        divisionNombre: '',
        divisionRuta: '',
      }));
  const total = todos.length;
  const enDivisiones = todos.filter((objeto) => objeto.divisionId).length;

  // FILTRO: sólo se ofrece cuando el mueble tiene divisiones con inventario
  // (si no está subdividido, la lista ya es el inventario completo).
  const grupos = gruposDeDivision(todos);
  const filtro = grupos.some((grupo) => grupo.id !== 'directo')
    ? `<div class="mt-2 flex flex-wrap items-center gap-1.5" data-filtro-divisiones role="group" aria-label="Filtrar objetos por división">
        <span class="text-[11px] font-semibold text-gray-500">División:</span>
        ${chipFiltroHtml({ id: 'todas', nombre: 'Todas', total }, true)}
        ${grupos.map((grupo) => chipFiltroHtml(grupo)).join('')}
      </div>`
    : '';

  const cuerpo = total
    ? `<div class="mt-2 overflow-x-auto">
        <table class="w-full border-collapse text-left">
          <thead>
            <tr class="text-[10.5px] uppercase tracking-wide text-gray-400">
              <th scope="col" class="pb-1 pr-2 font-semibold">Objeto</th>
              <th scope="col" class="pb-1 pr-2 font-semibold">División</th>
              <th scope="col" class="pb-1 font-semibold">Casillero</th>
            </tr>
          </thead>
          <tbody>${todos.map(objetoFilaHtml).join('')}</tbody>
        </table>
      </div>`
    : '<p class="mt-2 text-xs text-gray-500">Este espacio todavía no tiene objetos guardados. Arrastrá uno desde la canasta inferior para asignarlo.</p>';

  const ficha =
    nodo.tipo === 'contenedor'
      ? `<a href="/contenedores/${escapeHtml(nodo.id)}"
            class="inline-flex items-center gap-1 mt-2 text-xs font-medium text-amber-700 hover:text-amber-900 underline"
            title="Ver la ficha completa del contenedor con TODO su inventario interno">
            🔎 Abrir ficha completa de «${escapeHtml(nodo.nombre)}»
          </a>`
      : '';
  const detalleDivisiones = enDivisiones ? ` · ${enDivisiones} en divisiones` : '';
  return `
    <details class="portal-contenido-interno mt-3 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2" data-contenido-interno${total ? ' open' : ''}>
      <summary class="cursor-pointer select-none text-sm font-semibold text-gray-800">
        📦 Objetos guardados en «${escapeHtml(nodo.nombre)}» · ${total}${detalleDivisiones}
      </summary>
      ${filtro}
      ${cuerpo}
      ${ficha}
    </details>`;
}

/**
 * Conecta el FILTRO POR DIVISIÓN del listado (chips «Todas · Estante 1 · …»).
 *
 * Idempotente por render: el host vuelve a llamarlo cada vez que repinta el
 * panel, así que los listeners viejos mueren con el `innerHTML` anterior. No
 * re-renderiza nada: muestra/oculta las filas de la tabla en el acto, de modo
 * que elegir una división conserva el listado completo y permite volver a
 * «Todas» sin salir de la vista.
 */
export function initContenidoInterno(scope: ParentNode): void {
  const bloque = scope.querySelector<HTMLElement>('[data-contenido-interno]');
  if (!bloque) return;
  const chips = Array.from(
    bloque.querySelectorAll<HTMLButtonElement>('[data-filtro-division]'),
  );
  if (!chips.length) return;
  const filas = Array.from(bloque.querySelectorAll<HTMLElement>('[data-division-fila]'));

  chips.forEach((chip) => {
    chip.addEventListener('click', (evento) => {
      evento.preventDefault();
      evento.stopPropagation();
      const filtro = chip.dataset.filtroDivision || 'todas';
      chips.forEach((otro) => {
        otro.setAttribute('aria-pressed', otro === chip ? 'true' : 'false');
      });
      filas.forEach((fila) => {
        const visible =
          filtro === 'todas' || (fila.dataset.divisionFila ?? '') === filtro;
        fila.style.display = visible ? '' : 'none';
      });
    });
  });
}

/**
 * SELECTOR LIMPIO DE CAJAS Y PIEZAS CONTENIDAS en el nodo activo.
 *
 * POR QUÉ EXISTE
 *   Las siluetas del lienzo elástico se posicionan con la geometría persistida
 *   (`ui_left`/`ui_top`/`ui_width`/`ui_height`). Cuando varias cajas comparten
 *   la MISMA geometría (caso real: «Caja 01», «Caja 02», «Caja 04» y «Caja 05»
 *   guardadas en el mismo casillero de un estante) caen UNA ENCIMA DE LA OTRA:
 *   sólo la de arriba recibe el clic y las demás quedan inaccesibles desde el
 *   plano.
 *
 * QUÉ HACE
 *   Lista PLANA de las piezas internas directas del nivel: cualquier caja se
 *   puede seleccionar con un clic, sin depender de su posición geométrica. Cada
 *   fila es, a la vez:
 *     · PORTAL (`data-portal-abrir`) → la delegación del Panel Derecho
 *       (portalesEnlaces.ts) desciende a la pieza: ficha interna, contenido y
 *       «⬇ Soltá acá…» de la caja abierta.
 *     · DROP ZONE (`data-caja-drop-pieza`) → soltar un objeto de la bandeja
 *       sobre la fila lo guarda DENTRO de esa caja
 *       (accionesCajaPortales.conectarDropPiezasCaja, misma persistencia).
 *
 * En el PANEL DE CONTENIDO del Espacio Final (`opciones.arrastrables`) cada
 * tarjeta es además ORIGEN de arrastre: la caja se muda tomándola con el mouse,
 * con el payload EXPLÍCITO id + tipo_entidad (lib/arrastreEntidad.ts).
 *
 * Módulo PURO (devuelve string HTML): no toca el DOM ni hace fetch.
 */
export interface OpcionesSelectorPiezas {
  /** Título del bloque (por defecto, el histórico del explorador). */
  titulo?: string;
  /** Habilita cada tarjeta como ORIGEN del arrastre (modelo híbrido). */
  arrastrables?: boolean;
  /**
   * «⛓️‍💥 Desvincular del espacio» en cada fila: saca la pieza del espacio activo
   * sin borrar su contenido (corrige asignaciones accidentales). Lo encienden los
   * paneles de un CONTENEDOR activo; el listener lo conecta
   * `desvincularSubespacio.conectarDesvinculacionTarjetas`.
   */
  permiteDesvincular?: boolean;
}

export function selectorPiezasHtml(
  piezas: NodoPortal[],
  opciones: OpcionesSelectorPiezas = {},
): string {
  const lista = (piezas || []).filter((pieza) => pieza && pieza.id);
  if (!lista.length) return '';
  // `titulo: ''` = sin rótulo interno (el encabezado del nivel ya lo muestra).
  const titulo = opciones.titulo ?? TITULO_CAJAS_NIVEL;
  const filas = lista
    .map((pieza) => {
      const objetos = pieza.objetosCount ?? 0;
      const subEspacios = pieza.subcontenedoresCount ?? 0;
      const detalle = [
        objetos > 0 ? `📦 ${objetos} objeto(s)` : '📦 vacía',
        subEspacios > 0 ? `🗂️ ${subEspacios} sub-espacio(s)` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const nombre = escapeHtml(pieza.nombre);
      // ORIGEN DEL ARRASTRE (opcional): la tarjeta se toma y se suelta en otra
      // caja, en el área general del Espacio Final o en la canasta. El payload
      // declara el ID REAL de la tarjeta y su `tipo_entidad` verdadero: una CAJA
      // del inventario viaja como `caja` (taxonomía física) y una división
      // arquitectónica como `espacio`. Nunca se publica el ID del estante padre.
      const tipoEntidad = tipoEntidadDeContenedor({
        tipo: pieza.tipoFisico,
        es_inmueble: pieza.esInmueble,
        declarado_movible: pieza.declaradoMovible,
      });
      const arrastre = opciones.arrastrables
        ? `draggable="true" data-arrastre-entidad="${escapeHtml(pieza.id)}" data-arrastre-tipo="${tipoEntidad}"`
        : '';
      // «⛓️‍💥 Desvincular del espacio»: acción EXPLÍCITA en la fila para corregir
      // una asignación accidental (la pieza deja de colgar del espacio activo y
      // queda como raíz de su misma habitación, sin perder su contenido).
      const desvinculable =
        opciones.permiteDesvincular === true &&
        puedeDesvincularse({
          tipo_contenedor: pieza.tipoFisico,
          protegido: pieza.esInmueble,
        });
      const accionDesvincular = desvinculable
        ? `<button type="button" class="portal-pieza-desvincular"
        data-desvincular-pieza="${escapeHtml(pieza.id)}"
        data-id="${escapeHtml(pieza.id)}"
        data-nombre="${nombre}"
        title="Desvincular «${nombre}» de este espacio: deja de ser sub-espacio y queda como espacio independiente de la habitación, conservando su contenido.">⛓️‍💥</button>`
        : '';
      return `<li class="portal-pieza-fila" data-pieza-id="${escapeHtml(pieza.id)}">
      <button type="button" class="portal-pieza-item" ${arrastre}
        data-portal-abrir="${escapeHtml(pieza.id)}"
        data-portal-tipo="contenedor"
        data-caja-drop-pieza="${escapeHtml(pieza.id)}"
        data-caja-drop-nombre="${nombre}"
        data-caja-drop-divisiones="${pieza.conDivisiones ? '1' : '0'}"
        title="Tocá para abrir «${nombre}» (ficha interna y contenido) · arrastrá un objeto de la bandeja y soltalo acá para guardarlo adentro">
        <span class="portal-pieza-ico" aria-hidden="true">📦</span>
        <span class="portal-pieza-txt">
          <span class="portal-pieza-nombre">${nombre}</span>
          <span class="portal-pieza-detalle">${detalle}</span>
        </span>
        <span class="portal-pieza-flecha" aria-hidden="true">▸</span>
      </button>
      ${accionDesvincular}
    </li>`;
    })
    .join('');
  return `
    <section class="portal-piezas" aria-label="Cajas y piezas contenidas">
      ${titulo.trim() ? `<p class="portal-piezas-tit">${escapeHtml(titulo)}</p>` : ''}
      <ul class="portal-piezas-lista">${filas}</ul>
    </section>`;
}

