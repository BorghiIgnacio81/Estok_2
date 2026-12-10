// =============================================================================
// RENDER DE LAS PESTAÑAS Y DE LOS CHIPS DE LA CANASTA «🧺 ELEMENTOS POR UBICAR»
// -----------------------------------------------------------------------------
// Módulo PURO de presentación (devuelve HTML, no toca el DOM ni hace fetch) con
// la barra de las CUATRO PESTAÑAS de la canasta, el panel de la pestaña activa y
// los chips de cada bulto.
//
// DOS CARAS, UN SOLO CONTENIDO:
//   · ESCRITORIO (`pestanasHtml` + `grupoHtml`) → solapas 2×2 + el panel de la
//     categoría elegida (panel flotante, cuadrante derecho del visor, caja).
//   · CELULARES  (`acordeonHtml`) → acordeón vertical: cada categoría es una fila
//     plegable y su lista se despliega HACIA ABAJO, sin scroll horizontal.
// El cuerpo de cada categoría sale de la MISMA función (`cuerpoGrupoHtml`), así
// que las dos caras nunca listan bultos distintos.
//
// Se extrajo de bandejaSinUbicar.ts para sostener el límite de 400 líneas por
// archivo cuando se sumó el rótulo «· En tránsito» de los objetos registrados en
// el limbo de mudanza (los que NO tienen espacio físico fijo).
// =============================================================================

import { escapeHtml } from './mapaJerarquico';

/** Chip de la canasta: un bulto arrastrable (caja o objeto). */
export interface ChipBandeja {
  id: string;
  nombre: string;
  tipo: 'contenedor' | 'objeto';
  img: string;
  /**
   * ÍCONO DEL RÓTULO (📦 caja de cartón · 🧸 objeto). Se deriva de `tipo` cuando
   * no viaja explícito, pero un OBJETO declarado CAJA/CONTENEDOR —incluidas las
   * cajas LLENAS (`esta_llena`, con o sin fotos)— conserva `tipo='objeto'` por el
   * contrato de arrastre y AUN ASÍ debe rotularse con el ícono de caja: lo fija
   * `bandejaPestanas.ts` (`chipObjetoContenedor`).
   */
  icono?: string;
  /**
   * 🧳 EN TRÁNSITO: el bulto está registrado en la zona VIRTUAL «En Tránsito»
   * (limbo de mudanza) o sin espacio físico asignado. El chip lo rotula para
   * que el operador sepa POR QUÉ aparece en la pestaña y pueda arrastrarlo.
   */
  enTransito?: boolean;
}

/** Pestaña de la canasta (orden secuencial EXACTO 1 → 4). */
export interface GrupoChips {
  clave: string;
  /** Rótulo visible de la pestaña («1 · Objetos sueltos»). */
  titulo: string;
  /** Regla de la pestaña, expuesta como tooltip de la solapa. */
  descripcion: string;
  chips: ChipBandeja[];
}

/** Ficha de detalle del bulto (objeto → /objetos/:id · caja → /contenedores/:id). */
function fichaDe(chip: ChipBandeja): string {
  return chip.tipo === 'contenedor'
    ? `/contenedores/${encodeURIComponent(chip.id)}`
    : `/objetos/${encodeURIComponent(chip.id)}`;
}

export function chipHtml(chip: ChipBandeja): string {
  const claseImg =
    chip.tipo === 'objeto' ? 'bandeja-chip-img bandeja-chip-img-objeto' : 'bandeja-chip-img';
  // ÍCONO DEL RÓTULO: manda el explícito del chip (una caja llena declarada como
  // Objeto se rotula 📦, no 🧸) y, si no viene, el de su naturaleza física.
  const eco = chip.icono || (chip.tipo === 'contenedor' ? '📦' : '🧸');
  // 🧳 RÓTULO «EN TRÁNSITO»: el bulto registrado en la zona virtual «En Tránsito»
  // no tiene espacio físico; el chip lo dice para que se entienda que está acá
  // para ser asignado a un espacio o a una caja.
  const transito = chip.enTransito ? ' · En tránsito' : '';
  const ayudaBase = chip.enTransito
    ? `«${chip.nombre}» está EN TRÁNSITO (no tiene espacio físico fijo): arrastralo a una caja, a un espacio o al bloque de la izquierda para asignarlo.`
    : `Arrastrá «${chip.nombre}» hacia un contenedor, un casillero o el bloque de la izquierda para ubicarlo.`;
  // CLIC EN EL CHIP: abre la ficha de detalle del bulto (la de la caja lleva a
  // su inventario interno completo). El arrastre sigue intacto: el handler de
  // clic ignora el gesto cuando hubo dragstart (ver bandejaSinUbicar.ts).
  const ayuda = `${ayudaBase} Clic para abrir su ficha de detalle.`;
  return `<span class="bandeja-chip" draggable="true" data-bandeja-dnd="${chip.id}" data-bandeja-tipo="${chip.tipo}" data-bandeja-abrir="${escapeHtml(fichaDe(chip))}" role="link" tabindex="0" title="${escapeHtml(ayuda)}">
    <img src="${chip.img}" alt="" class="${claseImg}" draggable="false" />
    <span class="bandeja-chip-nombre">${eco} ${escapeHtml(chip.nombre)}${escapeHtml(transito)}</span>
  </span>`;
}

/**
 * Cuerpo de UNA pestaña: sus chips en grilla o el aviso de pestaña vacía.
 *
 * FUENTE ÚNICA del contenido de la categoría: lo consumen el panel del escritorio
 * (`grupoHtml`) y el acordeón de la barra de celulares (`acordeonHtml`), de modo
 * que las dos caras de la canasta listan exactamente los mismos bultos.
 */
function cuerpoGrupoHtml(grupo: GrupoChips, claseChips: string): string {
  return grupo.chips.length
    ? `<div class="${claseChips}">${grupo.chips.map(chipHtml).join('')}</div>`
    : '<span class="bandeja-grupo-vacio">Sin elementos en esta pestaña.</span>';
}

/** Clave de la pestaña activa (la primera si `activa` no existe). */
function claveVigente(grupos: GrupoChips[], activa: string): string {
  return grupos.some((g) => g.clave === activa) ? activa : grupos[0]?.clave ?? '';
}

/**
 * BARRA DE LAS CUATRO PESTAÑAS (solapas con contador por pestaña).
 *
 * `activa` es la clave de la pestaña seleccionada; si no existe en `grupos` la
 * primera pasa a serlo (la canasta nunca queda sin contenido visible).
 */
export function pestanasHtml(grupos: GrupoChips[], activa: string): string {
  const claveActiva = claveVigente(grupos, activa);
  const botones = grupos
    .map((grupo) => {
      const seleccionada = grupo.clave === claveActiva;
      const clases = seleccionada ? 'bandeja-pestana bandeja-pestana-activa' : 'bandeja-pestana';
      return `<button type="button" role="tab" class="${clases}" data-bandeja-pestana="${grupo.clave}" aria-selected="${seleccionada ? 'true' : 'false'}" title="${escapeHtml(grupo.descripcion)}">
        <span class="bandeja-pestana-titulo">${escapeHtml(grupo.titulo)}</span>
        <span class="bandeja-pestana-num">${grupo.chips.length}</span>
      </button>`;
    })
    .join('');
  return `<div class="bandeja-pestanas" role="tablist" aria-label="Pestañas de Elementos por ubicar">${botones}</div>`;
}

/** Panel de UNA pestaña (sus chips en grilla o el aviso de pestaña vacía). */
export function grupoHtml(grupo: GrupoChips): string {
  return `<section class="bandeja-grupo" data-bandeja-grupo="${grupo.clave}" role="tabpanel" aria-label="${escapeHtml(grupo.titulo)}">
    ${cuerpoGrupoHtml(grupo, 'bandeja-grupo-chips')}
  </section>`;
}

/**
 * ACORDEÓN VERTICAL DE LA CANASTA (barra de CELULARES).
 *
 * En pantallas chicas la canasta deja de ser una fila con scroll horizontal: cada
 * categoría es una FILA PLEGABLE y, al tocarla, su lista de objetos se DESPLIEGA
 * HACIA ABAJO debajo de la fila (una sola categoría abierta a la vez). La flecha
 * de la fila indica el estado (▸ cerrada · ▾ abierta) y el cuerpo recién abierto
 * entra con una transición suave (styles/portales-recursivos.css §1.c).
 *
 * Mismo contrato de datos que el panel de escritorio: la clave viaja en
 * `data-bandeja-pestana` (lo enlaza bandejaSinUbicar.ts) y los chips conservan
 * `data-bandeja-dnd`, así que el Drag & Drop es idéntico en las dos caras.
 */
export function acordeonHtml(grupos: GrupoChips[], activa: string, plegado: boolean): string {
  const claveActiva = claveVigente(grupos, activa);
  const filas = grupos
    .map((grupo) => {
      const abierta = grupo.clave === claveActiva && !plegado;
      const clases = abierta
        ? 'bandeja-acordeon-item bandeja-acordeon-item-abierto'
        : 'bandeja-acordeon-item';
      const cuerpo = abierta
        ? `<div class="bandeja-acordeon-cuerpo" data-bandeja-grupo="${grupo.clave}" role="region" aria-label="${escapeHtml(grupo.titulo)}">
            ${cuerpoGrupoHtml(grupo, 'bandeja-grupo-chips')}
          </div>`
        : '';
      return `<section class="${clases}">
        <button type="button" class="bandeja-acordeon-cab" data-bandeja-pestana="${grupo.clave}"
          aria-expanded="${abierta ? 'true' : 'false'}"
          title="${escapeHtml(grupo.descripcion)}">
          <span class="bandeja-pestana-titulo">${escapeHtml(grupo.titulo)}</span>
          <span class="bandeja-pestana-num">${grupo.chips.length}</span>
          <span class="bandeja-acordeon-flecha" aria-hidden="true">${abierta ? '▾' : '▸'}</span>
        </button>
        ${cuerpo}
      </section>`;
    })
    .join('');
  return `<div class="bandeja-acordeon" aria-label="Categorías de Elementos por ubicar">${filas}</div>`;
}
