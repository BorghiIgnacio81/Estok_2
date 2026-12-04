// =============================================================================
// CONTENIDO INTERNO DEL NODO ACTIVO · «Ver contenido interno»
// -----------------------------------------------------------------------------
// Panel derecho de la cascada de Almacenamiento: al abrir una CAJA / CONTENEDOR
// (ej. «Caja 01») el operador necesita ver QUÉ HAY ADENTRO, no sólo las
// sub-divisiones geométricas del lienzo elástico.
//
// Este bloque agrega, debajo del editor, un acordeón «📋 Ver contenido
// interno» con la lista de los OBJETOS guardados directamente en el nodo
// (nombre + casillero F·C + marca «En tránsito interno») y el acceso a la ficha
// completa del contenedor (/contenedores/:id), que lista todo el inventario
// interno incluidos los sub-contenedores.
//
// Módulo PURO (devuelve string HTML): no toca el DOM ni hace fetch. Los datos ya
// vienen resueltos en el `InteriorNodo` del nivel activo.
// =============================================================================

import { escapeHtml } from '../../mapaJerarquico';
import { indicadorTransitoHtml } from '../../indicadorTransito';
// MINIFOTO DEL OBJETO (foto real o ícono canónico de su categoría): fuente
// ÚNICA compartida con las tarjetas, la tabla y los visores de Almacenamiento.
import { minifotoObjetoHtml } from '../../objetos/minifotoObjeto';
// TIPO DE ENTIDAD REAL del arrastre (caja vs espacio): fuente ÚNICA del contrato.
import { tipoEntidadDeContenedor } from '../../arrastreEntidad';
import type { NodoPortal } from './estadoPortales';
import type { ObjetoDto } from './datosNodosPortales';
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

/**
 * Fila de la lista: objeto real del nodo, TOTALMENTE interactiva.
 *
 * Es un botón (no un enlace) que abre el MODAL DE EDICIÓN del objeto —datos,
 * ubicación o eliminación— sin salir de Almacenamiento
 * (lib/objetos/modalEditarObjeto.ts, delegación global `[data-objeto-editar]`).
 * La MINIFOTO muestra la foto real cuando existe y, si no, el ícono canónico de
 * su categoría; a la derecha van el casillero y la marca de tránsito interno.
 */
function objetoFilaHtml(objeto: ObjetoDto): string {
  const transito = objeto.en_transito_interno
    ? ` ${indicadorTransitoHtml('interno', '🔴 pendiente de estante')}`
    : '';
  return `<li>
      <button type="button" data-objeto-editar="${escapeHtml(objeto.id)}"
         class="flex w-full items-center justify-between gap-2 px-2 py-1.5 rounded-md bg-white border border-gray-200 hover:border-amber-300 hover:bg-amber-50 transition-base cursor-pointer text-left"
         title="Editar «${escapeHtml(objeto.nombre)}» (datos, ubicación o eliminar)">
        <span class="flex items-center gap-1.5 min-w-0">
          ${minifotoObjetoHtml(objeto, {
            clases: 'h-6 w-6 rounded-md object-cover shrink-0 bg-slate-100',
            alt: String(objeto.nombre ?? ''),
          })}
          <span class="text-xs text-gray-800 truncate">${escapeHtml(objeto.nombre)}</span>
        </span>
        <span class="text-[11px] text-gray-400 whitespace-nowrap">${escapeHtml(casilleroDe(objeto))}${transito}</span>
      </button>
    </li>`;
}

/**
 * Acordeón «Ver contenido interno» del nodo activo.
 *
 * Se abre por defecto cuando hay objetos guardados (el inventario de la caja es
 * lo primero que se quiere ver) y queda cerrado, con el conteo «0», cuando el
 * nodo está vacío. Incluye el acceso a la ficha completa del contenedor.
 */
export function contenidoInternoHtml(nodo: NodoPortal, objetos: ObjetoDto[]): string {
  const total = objetos.length;
  const cuerpo = total
    ? `<ul class="mt-2 space-y-1">${objetos.map(objetoFilaHtml).join('')}</ul>`
    : '<p class="mt-2 text-xs text-gray-500">Este espacio todavía no tiene objetos guardados directamente. Arrastrá uno desde la canasta inferior para asignarlo.</p>';
  const ficha =
    nodo.tipo === 'contenedor'
      ? `<a href="/contenedores/${escapeHtml(nodo.id)}"
            class="inline-flex items-center gap-1 mt-2 text-xs font-medium text-amber-700 hover:text-amber-900 underline"
            title="Ver la ficha completa del contenedor con TODO su inventario interno">
            🔎 Abrir ficha completa de «${escapeHtml(nodo.nombre)}»
          </a>`
      : '';
  return `
    <details class="portal-contenido-interno mt-3 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2"${total ? ' open' : ''}>
      <summary class="cursor-pointer select-none text-sm font-semibold text-gray-800">
        📋 Ver contenido interno de «${escapeHtml(nodo.nombre)}» · ${total} objeto(s)
      </summary>
      ${cuerpo}
      ${ficha}
    </details>`;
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

