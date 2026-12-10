// =============================================================================
// RENDER DE LAS DOS COLUMNAS Y DE LOS CHIPS DE LA CANASTA «🧺 ELEMENTOS POR UBICAR»
// -----------------------------------------------------------------------------
// Módulo PURO de presentación (devuelve HTML, no toca el DOM ni hace fetch).
//
// ESTRUCTURA ÚNICA (la misma en TODOS los hosts: panel lateral de escritorio,
// canasta al pie en celulares, cuadrante derecho del visor y panel de la caja):
//
//   <div class="bandeja-columnas">
//     <section class="bandeja-columna">   📦 Cajas y Muebles
//       cabecera  → título + contador
//       checkbox  → «Mostrar todas las cajas»   (data-bandeja-alcance="cajas")
//       chips     → arrastrables (data-bandeja-dnd)
//     <section class="bandeja-columna">   🧸 Objetos
//       cabecera  → título + contador
//       checkbox  → «Mostrar todos los objetos» (data-bandeja-alcance="objetos")
//       chips     → arrastrables (data-bandeja-dnd)
//
// Las dos columnas se ven a la vez en escritorio y se APILAN en vertical en
// pantallas chicas (styles/portales-recursivos.css §1.c), conservando visibles
// los dos checkboxes. El Drag & Drop es idéntico en todas las caras porque los
// chips comparten el atributo `data-bandeja-dnd`.
// =============================================================================

import { escapeHtml } from './mapaJerarquico';

/** Chip de la canasta: un bulto arrastrable (caja, mueble u objeto). */
export interface ChipBandeja {
  id: string;
  nombre: string;
  tipo: 'contenedor' | 'objeto';
  img: string;
  /**
   * ÍCONO DEL RÓTULO (📦 caja de cartón · 🛋️ mueble · 🧸 objeto). Se deriva de
   * `tipo` cuando no viaja explícito, pero un OBJETO declarado CAJA/CONTENEDOR
   * —incluidas las cajas LLENAS (`esta_llena`, con o sin fotos)— conserva
   * `tipo='objeto'` por el contrato de arrastre y AUN ASÍ debe rotularse con el
   * ícono de caja: lo fija `bandejaColumnas.ts` (`chipObjetoContenedor`).
   */
  icono?: string;
  /** Variante visual: `mueble` pinta el chip con `.bandeja-chip-mueble`. */
  variante?: 'mueble';
  /**
   * 🧳 EN TRÁNSITO: el bulto está registrado en la zona VIRTUAL «En Tránsito»
   * (limbo de mudanza) o sin espacio físico asignado. El chip lo rotula para
   * que el operador sepa POR QUÉ aparece en la columna y pueda arrastrarlo.
   */
  enTransito?: boolean;
  /**
   * 📦 DENTRO DE OTRA CAJA: la pieza se está viendo gracias al checkbox
   * «Mostrar todos/as»; su contenedor padre ya la aloja. Se rotula para que el
   * operador entienda que sacarla de ahí cambia su ubicación física.
   */
  anidado?: boolean;
}

/** Columnas de la canasta (orden fijo: 1 · cajas y muebles, 2 · objetos). */
export type ClaveColumna = 'cajas' | 'objetos';

/** Columna completa: cabecera con checkbox de alcance + chips. */
export interface ColumnaBandeja {
  clave: ClaveColumna;
  /** Rótulo visible («📦 Cajas y Muebles»). */
  titulo: string;
  /** Regla vigente del alcance, expuesta como tooltip del checkbox. */
  descripcion: string;
  /** Texto del checkbox de alcance («Mostrar todas las cajas»). */
  etiquetaAlcance: string;
  /** Aviso cuando la columna queda vacía con el alcance vigente. */
  vacio: string;
  /** Estado del checkbox: `true` = «Mostrar todos/as» tildado. */
  alcanceTodos: boolean;
  chips: ChipBandeja[];
}

/** Ficha de detalle del bulto (objeto → /objetos/:id · caja → /contenedores/:id). */
function fichaDe(chip: ChipBandeja): string {
  return chip.tipo === 'contenedor'
    ? `/contenedores/${encodeURIComponent(chip.id)}`
    : `/objetos/${encodeURIComponent(chip.id)}`;
}

/**
 * CHIP ARRASTRABLE de un bulto.
 *
 * Conserva el contrato histórico del Drag & Drop (`data-bandeja-dnd` con el id
 * REAL y `data-bandeja-tipo` con su naturaleza), así que las columnas nuevas
 * siguen alimentando el lienzo, los casilleros del Visor y el bloque monolítico
 * sin cambios en los receptores.
 */
export function chipHtml(chip: ChipBandeja): string {
  const clases = ['bandeja-chip'];
  if (chip.variante === 'mueble') clases.push('bandeja-chip-mueble');
  if (chip.anidado) clases.push('bandeja-chip-anidado');
  const claseImg =
    chip.tipo === 'objeto' ? 'bandeja-chip-img bandeja-chip-img-objeto' : 'bandeja-chip-img';
  // ÍCONO DEL RÓTULO: manda el explícito del chip (una caja llena declarada como
  // Objeto se rotula 📦, no 🧸) y, si no viene, el de su naturaleza física.
  const eco = chip.icono || (chip.tipo === 'contenedor' ? '📦' : '🧸');
  // 🧳 RÓTULO «EN TRÁNSITO»: el bulto registrado en la zona virtual «En Tránsito»
  // no tiene espacio físico; el chip lo dice para que se entienda que está acá
  // para ser asignado a un espacio o a una caja.
  const transito = chip.enTransito ? ' · En tránsito' : '';
  // 📦 RÓTULO «DENTRO DE CAJA»: sólo aparece con el alcance «Mostrar todos/as».
  const anidado = chip.anidado ? ' · dentro de caja' : '';
  const ayudaBase = chip.anidado
    ? `«${chip.nombre}» ya está guardado dentro de otra caja o mueble: arrastralo a otro lugar del lienzo para cambiarlo de ubicación.`
    : chip.enTransito
      ? `«${chip.nombre}» está EN TRÁNSITO (no tiene espacio físico fijo): arrastralo a una caja, a un espacio o al bloque de la izquierda para asignarlo.`
      : `Arrastrá «${chip.nombre}» hacia un contenedor, un casillero o el bloque de la izquierda para ubicarlo.`;
  // CLIC EN EL CHIP: abre la ficha de detalle del bulto (la de la caja lleva a
  // su inventario interno completo). El arrastre sigue intacto: el handler de
  // clic ignora el gesto cuando hubo dragstart (ver bandejaSinUbicar.ts).
  const ayuda = `${ayudaBase} Clic para abrir su ficha de detalle.`;
  // DESTINO DE SUELTA («guardar dentro»): sólo una caja/mueble del inventario
  // puede RECIBIR bultos arrastrados desde la propia canasta (lib/bandejaChipDestino).
  const destino =
    chip.tipo === 'contenedor'
      ? ` data-bandeja-destino="${chip.id}" data-bandeja-destino-nombre="${escapeHtml(chip.nombre)}"`
      : '';
  const ayudaReceptor =
    chip.tipo === 'contenedor'
      ? ` También RECIBE: soltá un objeto u otra caja encima para guardarlo adentro.`
      : '';
  return `<span class="${clases.join(' ')}" draggable="true" data-bandeja-dnd="${chip.id}" data-bandeja-tipo="${chip.tipo}" data-bandeja-abrir="${escapeHtml(fichaDe(chip))}"${destino} role="link" tabindex="0" title="${escapeHtml(ayuda + ayudaReceptor)}">
    <img src="${chip.img}" alt="" class="${claseImg}" draggable="false" />
    <span class="bandeja-chip-nombre">${eco} ${escapeHtml(chip.nombre)}${escapeHtml(transito)}${escapeHtml(anidado)}</span>
  </span>`;
}

/** Cuerpo de UNA columna: sus chips apilados o el aviso de columna vacía. */
function cuerpoColumnaHtml(columna: ColumnaBandeja): string {
  return columna.chips.length
    ? `<div class="bandeja-grupo-chips">${columna.chips.map(chipHtml).join('')}</div>`
    : `<span class="bandeja-grupo-vacio">${escapeHtml(columna.vacio)}</span>`;
}

/**
 * CABECERA de la columna: título + contador + checkbox de ALCANCE.
 *
 * El checkbox viaja con `data-bandeja-alcance` (`cajas` | `objetos`) y su estado
 * inicial `checked`; `bandejaSinUbicar.ts` escucha el `change`, guarda el estado
 * en memoria y re-renderiza las dos columnas sin volver a consultar la API.
 */
function cabeceraColumnaHtml(columna: ColumnaBandeja): string {
  return `<header class="bandeja-columna-cab">
      <span class="bandeja-columna-titulo">${escapeHtml(columna.titulo)}</span>
      <span class="bandeja-columna-num">${columna.chips.length}</span>
    </header>
    <label class="bandeja-scope" title="${escapeHtml(columna.descripcion)}">
      <input type="checkbox" class="bandeja-scope-check" data-bandeja-alcance="${columna.clave}"${
        columna.alcanceTodos ? ' checked' : ''
      } />
      <span class="bandeja-scope-texto">${escapeHtml(columna.etiquetaAlcance)}</span>
    </label>`;
}

/**
 * LAS DOS COLUMNAS de la canasta (📦 Cajas y Muebles · 🧸 Objetos).
 *
 * Es el ÚNICO punto de render de la canasta: lo consumen todos los hosts, así
 * que el panel lateral, la barra del pie en celulares, el cuadrante derecho del
 * visor y el panel de la caja listan SIEMPRE los mismos bultos con el mismo
 * alcance. El apilado vertical en pantallas chicas lo resuelve el CSS.
 */
export function columnasHtml(columnas: ColumnaBandeja[]): string {
  const secciones = columnas
    .map(
      (columna) => `<section class="bandeja-columna" data-bandeja-columna="${columna.clave}" aria-label="${escapeHtml(
        columna.titulo,
      )}">
      ${cabeceraColumnaHtml(columna)}
      ${cuerpoColumnaHtml(columna)}
    </section>`,
    )
    .join('');
  return `<div class="bandeja-columnas">${secciones}</div>`;
}
