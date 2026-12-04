// =============================================================================
// VISOR CONTENEDOR GRANDE - helpers de render PUROS
// -----------------------------------------------------------------------------
// Funciones sin estado que dibujan el contenido del panel derecho de la
// ESCENA 3 (Visor Contenedor Grande): la ficha y la distribución interna del
// mueble inspeccionado con conmutador de muebles en caliente, el listado
// inicial de todos los muebles y la botonera agrupada +/− al final de cada fila
// (el «+» suma una división/columna; el «−» borra la ÚLTIMA división/columna de
// esa línea). Las celdas internas quedan limpias para el Drag & Drop: no llevan
// botones de borrado ni lápices secundarios. Consumido únicamente por
// src/lib/visorContenedorGrande.ts (persistencia y eventos viven allá).
// =============================================================================

import { escapeHtml } from './mapaJerarquico';
import type { UbicacionPlano } from './mapaJerarquico';
import { iconoContenedorVisor } from './visorHabitacionHtml';
import { renderLienzoElastico } from './mapaPlantaUnica';
import type { ItemElastico } from './lienzoElastico';
import { esCajaMovil } from './taxonomiaContenedor';
import { indicadorTransitoHtml } from './indicadorTransito';

// Iconografía local / de interfaz: rutas canónicas (WebP optimizados) en UN solo módulo.
import { ASSET_MUEBLE } from './assetsUi';
// ICONO CANÓNICO DEL OBJETO + FOTO REAL: la minifoto de los chips del visor se
// resuelve con la fuente ÚNICA de las listas (lib/objetos/minifotoObjeto.ts).
import { minifotoObjetoHtml } from './objetos/minifotoObjeto';

// Muebles / Estructuras (mueble inmueble o con sub-divisiones) → /mueble.webp.
const IMG_MUEBLE = ASSET_MUEBLE;

// =============================================================================
// TIPOS (compartidos con visorContenedorGrande.ts)
// =============================================================================

export interface MuebleVisor {
  id: string;
  nombre: string;
  /** Contenedor padre (null = raíz de la habitación): habilita la recursión por hermanas. */
  parent_contenedor?: string | null;
  es_inmueble?: boolean;
  grid_filas?: number | null;
  grid_columnas?: number | null;
  grid_filas_config?: number[] | null;
  subcontenedores_count?: number;
  objetos_count?: number;
}

export interface SubContVisor {
  id: string;
  nombre: string;
  parent_contenedor?: string | null;
  parent_grid_row?: number | null;
  parent_grid_col?: number | null;
  /**
   * Tipo taxonómico (MUEBLE / CAJA / ESTANTE): decide si la pieza es una
   * DIVISIÓN estructural de la cuadrícula del mueble o CONTENIDO guardado
   * dentro de ella (ver lib/taxonomiaContenedor.ts).
   */
  tipo?: string | null;
  es_inmueble?: boolean;
  /** Declaración de Mueble Móvil / Objeto (Lote 25): marca el icono del plano. */
  declarado_movible?: boolean | null;
  /** Marca manual de clausura: el casillero F·C del mueble está físicamente lleno. */
  espacio_lleno?: boolean;
  /** Flag del backend: soltado en el mueble sin estante concreto («En Tránsito Interno»). */
  en_transito_interno?: boolean;
  subcontenedores_count?: number;
  /** Medidas visuales + geometría elástica de la estantería/caja (rectángulo libre). */
  ui_left?: string | null;
  ui_top?: string | null;
  ui_width?: string | null;
  ui_height?: string | null;
  /** ID relacional del grupo de fusión (estantes en "L"). */
  fusion_grupo?: string | null;
}

export interface SubObjVisor {
  id: string;
  nombre: string;
  contenedor?: string | null;
  parent_grid_row?: number | null;
  parent_grid_col?: number | null;
  /** Flag del backend: objeto dentro del mueble sin casillero fino («En Tránsito Interno»). */
  en_transito_interno?: boolean;
  /** Categoría visible: «Muebles» usa /mueble.webp · el resto /fluffy-objeto.webp. */
  categoria_nombre?: string | null;
  /** Categoría normalizada por el backend (respaldo del ícono canónico). */
  categoria_slug?: string | null;
  /** FOTO REAL del objeto: alimenta la minifoto del chip ('' = ícono). */
  foto?: string | null;
}

export interface OpcionesVisorContenido {
  room: UbicacionPlano | null;
  muebles: MuebleVisor[];
  /**
   * Piezas NAVEGABLES del Nivel 3: las raíces de la habitación más cualquier
   * estructura ANIDADA con divisiones propias. Es el catálogo que resuelve el
   * detalle activo, habilitando la recursión (estante dentro de estante).
   */
  piezas: MuebleVisor[];
  subContenedores: SubContVisor[];
  subObjetos: SubObjVisor[];
  muebleActivoId: string | null;
  /** Contenedores RAÍZ de la habitación (lienzo elástico del estado vacío). */
  raices: ItemElastico[];
}

// =============================================================================
// HELPERS
// =============================================================================

/** Visual contextual de la ficha: emoji (🗄️ Ropero / 🛏️ Cama) o icono por defecto. */
function fichaVisualHtml(nombre: string, clase: string): string {
  const ico = iconoContenedorVisor(nombre);
  return ico
    ? `<span class="${clase} ${clase}-emoji" aria-hidden="true">${ico}</span>`
    : `<img src="${IMG_MUEBLE}" alt="" class="${clase}" draggable="false" />`;
}

/** Etiqueta roja del flag «En Tránsito Interno» (dentro del mueble, sin estante fino). */
function etiquetaTransitoHtml(): string {
  return indicadorTransitoHtml('interno');
}

/**
 * OBJETOS DEL MUEBLE — SUBÁRBOL COMPLETO con su división de origen.
 *
 * Devuelve cada objeto guardado en el mueble MÁS los que viven dentro de sus
 * divisiones internas (estantes, cajones, sub-estantes), anotando el nombre
 * exacto del compartimento («Estante 1», «Estante 2 › Cajón Superior»). El
 * recorrido usa los sub-contenedores ya cargados del cuarto: sin fetch extra.
 */
function objetosDelMueble(
  m: MuebleVisor,
  objs: SubObjVisor[],
  conts: SubContVisor[],
): { objeto: SubObjVisor; division: string }[] {
  const hijosPorPadre = new Map<string, SubContVisor[]>();
  conts.forEach((c) => {
    const padre = c.parent_contenedor;
    if (!padre) return;
    const lista = hijosPorPadre.get(padre) ?? [];
    lista.push(c);
    hijosPorPadre.set(padre, lista);
  });
  // División de cada contenedor del subárbol ('' = el propio mueble).
  const divisionPorContenedor = new Map<string, string>([[m.id, '']]);
  const recorrer = (padreId: string, ruta: string[]): void => {
    (hijosPorPadre.get(padreId) ?? []).forEach((hijo) => {
      if (divisionPorContenedor.has(hijo.id)) return;
      const nuevaRuta = [...ruta, hijo.nombre];
      divisionPorContenedor.set(hijo.id, nuevaRuta.join(' › '));
      recorrer(hijo.id, nuevaRuta);
    });
  };
  recorrer(m.id, []);
  return objs
    .filter((o) => o.contenedor != null && divisionPorContenedor.has(o.contenedor))
    .map((o) => ({
      objeto: o,
      division: divisionPorContenedor.get(o.contenedor as string) ?? '',
    }));
}

/**
 * Objetos guardados en el mueble (listado COMPLETO): los sueltos en el cuerpo
 * del mueble y los que están dentro de cualquiera de sus divisiones, cada uno
 * con la insignia del compartimento exacto donde vive.
 *
 * Cada ítem es un BOTÓN interactivo: abre el modal de edición del objeto
 * (datos · ubicación · eliminar) sin salir del visor. La MINIFOTO muestra la
 * foto real cuando existe y, si no, el ícono canónico de la categoría. El
 * arrastre hacia la canasta sigue intacto (`draggable` + `data-mueble-obj-dnd`).
 */
function muebleObjetosHtml(
  m: MuebleVisor,
  objs: SubObjVisor[],
  conts: SubContVisor[] = [],
): string {
  const items = objetosDelMueble(m, objs, conts);
  if (!items.length) return '';
  return `<div class="mueble-objetos-sueltos">
    <span class="mueble-objetos-titulo">📦 Objetos guardados</span>
    ${items
      .map(({ objeto: o, division }) => {
        const insignia = division
          ? `<span class="inline-flex max-w-[150px] items-center gap-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800" title="División exacta: ${escapeHtml(division)}">🗄️ <span class="truncate">${escapeHtml(division)}</span></span>`
          : '';
        return `<span class="mueble-item mueble-item-objeto${o.en_transito_interno ? ' mueble-item-transito-fila' : ''}" draggable="true" data-mueble-obj-dnd="${o.id}" title="Tocá «${escapeHtml(o.nombre)}» para editarlo · arrastralo para reacomodarlo o extraerlo a la bandeja">
        <button type="button" class="mueble-item-abrir" data-objeto-editar="${o.id}" title="Editar «${escapeHtml(o.nombre)}» (datos, ubicación o eliminar)">
          ${minifotoObjetoHtml(o, {
            clases: 'mueble-item-img mueble-item-img-objeto',
            alt: String(o.nombre ?? ''),
            atributos: 'draggable="false"',
          })}
        </button>
        <span class="mueble-item-nombre">${escapeHtml(o.nombre)}</span>
        ${insignia}
        ${o.en_transito_interno ? etiquetaTransitoHtml() : ''}
      </span>`;
      })
      .join('')}
  </div>`;
}


/** Chips de las CAJAS móviles guardadas DENTRO de una división/estante. */
function contenidoDivisionHtml(division: SubContVisor, conts: SubContVisor[]): string {
  const cajas = conts.filter((c) => esCajaMovil(c) && c.parent_contenedor === division.id);
  if (!cajas.length) return '';
  return cajas
    .map(
      (c) => `<span class="pu-contenido-item" title="📦 «${escapeHtml(c.nombre)}» es una CAJA móvil GUARDADA dentro de «${escapeHtml(division.nombre)}»: es CONTENIDO, no una división estructural del mueble.">📦 ${escapeHtml(c.nombre)}</span>`,
    )
    .join('');
}

/** CAJAS móviles que cuelgan DIRECTAMENTE del mueble (sin división intermedia). */
function muebleCajasHtml(m: MuebleVisor, conts: SubContVisor[]): string {
  const guardadas = conts.filter((c) => esCajaMovil(c) && c.parent_contenedor === m.id);
  if (!guardadas.length) return '';
  return `<div class="mueble-objetos-sueltos">
    <span class="mueble-objetos-titulo">Cajas guardadas</span>
    ${guardadas
      .map(
        // 📋 CONTENIDO INTERNO DE LA CAJA: el chip es un PORTAL. Al tocarlo se
        // abre el interior de la caja (Nivel N+1) con la lista de objetos que
        // guarda («Ver contenido interno»), sin salir de Almacenamiento.
        (c) => `<span class="mueble-item mueble-item-caja${c.en_transito_interno ? ' mueble-item-transito-fila' : ''}"
        role="button" tabindex="0"
        data-portal-abrir="${escapeHtml(c.id)}" data-portal-tipo="contenedor"
        style="cursor:pointer"
        title="📦 «${escapeHtml(c.nombre)}» es una CAJA móvil guardada en este mueble: tocá para ver su contenido interno (objetos almacenados adentro).">
        <span class="mueble-item-nombre">📦 ${escapeHtml(c.nombre)}</span>
        ${c.en_transito_interno ? etiquetaTransitoHtml() : ''}
      </span>`,
      )
      .join('')}
  </div>`;
}

/** Lienzo 2D elástico del interior del mueble (estantes/cajones como rectángulos libres). */
function muebleLienzoHtml(m: MuebleVisor, conts: SubContVisor[]): string {
  const piezas = conts.filter((x) => x.parent_contenedor === m.id);
  // EXCLUSIVIDAD DE DIVISIONES: la estructura del mueble la componen SOLO sus
  // muebles y divisiones internas (ESTANTE). Las CAJAS móviles que el mueble
  // guarda son CONTENIDO: se dibujan DENTRO de su estante (o en la franja
  // «Cajas guardadas» del mueble) y JAMÁS como un bloque divisorio extra.
  const items: ItemElastico[] = piezas
    .filter((x) => !esCajaMovil(x))
    .map((x) => ({
      id: x.id,
      nombre: x.nombre,
      // ICONO DE SUBTIPO FÍSICO del estante/división interna (🗃️ cajonera,
      // 🗄️ ropero, 📦 caja movil, etc.) según nombre + taxonomía.
      icono: iconoContenedorVisor(x.nombre, x) || null,
      ui_left: x.ui_left,
      ui_top: x.ui_top,
      ui_width: x.ui_width,
      ui_height: x.ui_height,
      fusion_grupo: x.fusion_grupo,
      // MARCADO DE MUEBLE MÓVIL (Lote 25): icono/borde según la declaración.
      declarado_movible: x.declarado_movible === true,
      // TIPO FÍSICO REAL: define el `tipo_entidad` del arrastre (CAJA → 'caja').
      tipo_contenedor: x.tipo ?? null,
      // Estante inmueble fijo: el backend rechaza su DELETE → sin botón 🗑️.
      protegido: x.es_inmueble === true,
      meta: x.es_inmueble ? '📌 fijo' : null,
      contenido: contenidoDivisionHtml(x, conts) || null,
    }));
  return renderLienzoElastico({
    items,
    etiquetaCrear: 'Estante',
    textoVacio: 'Este mueble todavía no tiene estantes/cajones. Usá «➕ Estante» para fundar el primero.',
    tip: '🧩 <strong>Interior elástico</strong> · arrastrá cada estante para reacomodarlo, estirá de la esquina, renombrá con clic y <strong>seleccioná 2+ para fusionarlos</strong> en un único espacio con geometría en «L».',
  });
}


/** Tarjeta completa de un mueble (ficha + grilla interna). */
export function muebleCardHtml(
  m: MuebleVisor,
  conts: SubContVisor[],
  objs: SubObjVisor[],
  opts: { abrible?: boolean; conControles?: boolean } = {},
): string {
  const abrirHtml = opts.abrible
    ? `<button type="button" class="cg-mueble-abrir" data-mueble-abrir="${m.id}" title="Inspeccionar la ficha y distribución interna de «${escapeHtml(m.nombre)}»">🔍 Abrir ficha</button>`
    : '';

  return `<div class="mueble-card" data-mueble-card="${m.id}">
    <div class="mueble-cabecera">
      <div class="mueble-ficha">
        ${fichaVisualHtml(m.nombre, 'mueble-ico')}
        <div class="mueble-info">
          <strong class="mueble-nombre">${escapeHtml(m.nombre)}</strong>
          <span class="mueble-meta">${m.subcontenedores_count || 0} sub-contenedores · ${m.objetos_count || 0} objetos</span>
        </div>
      </div>
      ${m.es_inmueble ? '<span class="mueble-inmueble">📌 Mueble fijo</span>' : ''}
      ${abrirHtml}
    </div>
    <div class="mueble-grilla">${muebleLienzoHtml(m, conts)}${muebleCajasHtml(m, conts)}${muebleObjetosHtml(m, objs, conts)}</div>
  </div>`;
}

/** Conmutador de muebles en caliente (chips, visible cuando hay 2+ muebles). */
function conmutadorMueblesHtml(muebles: MuebleVisor[], activoId: string | null): string {
  if (muebles.length < 2) return '';
  return `<div class="cg-conmutador" role="tablist" aria-label="Conmutar espacio activo">
    <span class="cg-conmutador-titulo">Cambiar espacio:</span>
    ${muebles
      .map((m) => {
        const ico = iconoContenedorVisor(m.nombre);
        const activo = m.id === activoId;
        return `<button type="button" role="tab" aria-selected="${activo ? 'true' : 'false'}" class="cg-chip${activo ? ' cg-chip-activo' : ''}" data-mueble-chip="${m.id}" title="${activo ? 'Espacio activo: ' : 'Ver '}«${escapeHtml(m.nombre)}»">
          ${ico ? `<span class="cg-chip-ico" aria-hidden="true">${ico}</span>` : ''}
          <span class="cg-chip-nombre">${escapeHtml(m.nombre)}</span>
        </button>`;
      })
      .join('')}
  </div>`;
}

/** Cuerpo completo del Visor Contenedor Grande según el estado de la ESCENA 3. */
export function visorContenidoGrandeHtml(opts: OpcionesVisorContenido): string {
  const { room, muebles, piezas, subContenedores, subObjetos, muebleActivoId, raices } = opts;
  if (!room) return '';

  const cabecera = `
    <div class="cg-cabecera">
      <span class="cg-titulo">🧱 Espacios de «${escapeHtml(room.nombre)}»</span>
      <span class="cg-sub">Elegí un espacio en el Visor de Habitación (izquierda) o con el conmutador para inspeccionar su ficha y su distribución interna. Los casilleros reciben elementos por Drag &amp; Drop.</span>
    </div>`;

  // REGLA DE INICIALIZACIÓN: una habitación SIN muebles NUNCA deja el panel
  // derecho en blanco. Se monta en el acto el MISMO lienzo editor elástico que
  // usamos para las plantas (rectángulos libres) con el botón visible
  // «➕ Crear mueble aquí», para modelar la distribución interna en caliente.
  if (!muebles.length) {
    return `${cabecera}
      <div class="cg-vacio-editor">
        <p class="cg-vacio-texto">Esta habitación todavía no tiene espacios. Modelá su interior en caliente: creá el primer espacio y acomodalo en el lienzo.</p>
        ${renderLienzoElastico({
          items: raices,
          etiquetaCrear: 'Crear Espacio',
          textoVacio: 'Sin espacios todavía. Usá «➕ Crear Espacio» para inyectar el primero.',
          tip: '🧱 Editor interno de la habitación · mismo motor 2D elástico que los planos de planta.',
        })}
      </div>`;
  }

  // CATÁLOGO NAVEGABLE: raíces de la habitación + estructuras anidadas con
  // divisiones propias. Así el detalle activo se resuelve también para una pieza
  // interna y la cascada avanza de forma RECURSIVA (estante dentro de estante).
  const catalogo = piezas.length ? piezas : muebles;
  const activo = muebleActivoId ? catalogo.find((m) => m.id === muebleActivoId) ?? null : null;
  if (activo) {
    // Cabecera viva del Visor Contenedor Grande: cuando hay un mueble activo, el
    // título refleja al instante su distribución interna (selección desde el
    // Visor de Habitación a la izquierda o desde el conmutador de chips).
    const activoCabecera = `
      <div class="cg-cabecera">
        <span class="cg-titulo">🧱 Distribución interna de «${escapeHtml(activo.nombre)}»</span>
        <span class="cg-sub">Espacio inspeccionado en caliente. Usá los botones + y − al final de cada fila para ajustar sus estantes/cajones, o soltá objetos/cajas en un casillero para reubicarlos en el acto.</span>
      </div>`;
    return `${activoCabecera}
      ${conmutadorMueblesHtml(
        catalogo.filter((m) => (m.parent_contenedor ?? null) === (activo.parent_contenedor ?? null)),
        activo.id,
      )}
      <div class="mueble-detalle">
        <button type="button" class="cg-atras" data-mueble-atras title="Volver al listado de todos los espacios de «${escapeHtml(room.nombre)}»">← Ver todos los espacios</button>
        ${muebleCardHtml(activo, subContenedores, subObjetos, { conControles: true })}
      </div>`;
  }

  return `${cabecera}
    <div class="cg-muebles">${muebles.map((m) => muebleCardHtml(m, subContenedores, subObjetos, { abrible: true, conControles: true })).join('')}</div>`;
}

