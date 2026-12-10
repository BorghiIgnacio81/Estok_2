// =============================================================================
// ESTADO Y DERIVACIONES DEL SELECTOR DE UBICACIÓN (alta y edición de objetos)
// -----------------------------------------------------------------------------
// Núcleo de DATOS del navegador espacial de Objetos: el estado del recorrido
// (planta → habitación → mueble → caja), los IDs de los hosts del DOM y las
// derivaciones de los espacios REALES del Estok activo (habitaciones de la
// planta, muebles de la habitación, cajas del mueble).
//
// Vive en su propio módulo para que el render
// (selectorMinimapaNuevoObjetoRender.ts) y la navegación
// (selectorMinimapaNuevoObjeto.ts) compartan UNA sola fuente de estado, sin
// ciclos de importación y con cada archivo por debajo del límite de
// modularidad del proyecto.
//
// NO dibuja nada ni hace fetch: 100% puro salvo el estado en memoria del
// recorrido, que la capa de navegación muta.
// =============================================================================

import type { ItemGeometria } from './sectoresMinimapa';
import type { EstokConfig, UbicacionPlano } from './mapaJerarquico';
// MAPEO CANÓNICO COMPARTIDO con la sección central de Almacenamiento: quién es
// división (planta), quién es habitación, y qué ambientes tiene una planta.
// Es la ÚNICA fuente de esta física: no se duplica ninguna derivación acá.
import {
  dividirEspacios,
  filaDeUbicacion,
  habitacionesDeFila,
  plantasDe,
} from './espaciosDePlanta';
import type { EspaciosEstok, PlantaDisponible } from './espaciosDePlanta';
// ICONOGRAFÍA FÍSICA ÚNICA (subtipo por nombre + taxonomía de 5 tipos).
import { iconoDeMuebleReconocido } from './iconosFisicos';
// CRITERIO ÚNICO de «interior navegable» (mueble / conjunto / con subdivisiones):
// lo comparte el resto de la app, así el descenso no inventa su propia regla.
import { esEstructuraIngresable } from './taxonomiaContenedor';
import type { PiezaTaxonomica } from './taxonomiaContenedor';

// =============================================================================
// TIPOS
// =============================================================================

/** Contenedor de PostgreSQL (mueble, estante o caja) con su geometría real. */
export interface ContenedorMinimapa extends ItemGeometria {
  ubicacion?: string | null;
  parent_contenedor?: string | null;
  tipo?: string | null;
  grid_filas?: number | null;
  /**
   * Naturaleza física declarada (`es_inmueble`). La consume la taxonomía
   * compartida (`esCajaMovil`) para reconocer cajas móviles: el selector directo
   * de caja/contenedor de destino del formulario de objetos lista EXACTAMENTE
   * esas piezas (nunca arquitectura fija).
   */
  es_inmueble?: boolean | null;
  /** Contadores del padrón: badge de la fila del nivel (objetos dentro). */
  objetos_count?: number | null;
  /** Sub-divisiones directas declaradas por el backend (metadato de la fila). */
  subcontenedores_count?: number | null;
}

export interface EstadoSelector {
  /** Estok activo (tenant): aporta la cantidad de plantas del inmueble. */
  estok: EstokConfig | null;
  ubicaciones: UbicacionPlano[];
  contenedores: ContenedorMinimapa[];
  /**
   * Espacio VIRTUAL «En Tránsito» (limbo de mudanza). Se mantiene SEPARADO de
   * `ubicaciones` para que nunca se dibuje como un cuarto del plano: se
   * representa con una tarjeta externa arriba del lienzo.
   */
  limbo: UbicacionPlano | null;
  /** true cuando la ubicación elegida es el espacio virtual «En tránsito». */
  enTransito: boolean;
  cargando: boolean;
  error: string | null;
  /**
   * NIVEL VISIBLE del recorrido, SIN tope de profundidad:
   *   1 → ambientes de la planta activa,
   *   2 → contenedores RAÍZ del ambiente elegido (muebles y cajas sueltas),
   *   3+ → interior del ÚLTIMO contenedor abierto (estantes, cajones, cajas…).
   * La escala es `2 + contenedoresAbiertos.length`: una jerarquía de N niveles
   * (Casa ➔ Habitación ➔ Ropero ➔ Espacio ➔ Estante ➔ Caja…) se recorre entera.
   */
  nivel: number;
  /**
   * FILA de la planta activa (1-based, como string): es la clave canónica
   * `parent_grid_row` de la división, la MISMA que usa el lienzo central de
   * Almacenamiento. NO es un código de piso: la lista de plantas reales la
   * resuelve `plantasDisponibles()`.
   */
  planta: string;
  habitacionId: string | null;
  /**
   * CADENA DE CONTENEDORES ABIERTOS, de la raíz al más profundo (IDs reales).
   * Es la pila de navegación táctil: `[]` = nivel de contenedores raíz del
   * ambiente; cada elemento agrega un nivel de profundidad al plano.
   */
  contenedoresAbiertos: string[];
  /**
   * CONTENEDOR ELEGIDO como destino del objeto (`contenedor` del payload), a
   * CUALQUIER profundidad. Es el que se pinta en naranja en el plano del nivel
   * vigente, aunque su interior no esté abierto.
   */
  contenedorId: string | null;
}

// =============================================================================
// ESTADO E IDS DEL DOM
// =============================================================================

export const estado: EstadoSelector = {
  estok: null,
  ubicaciones: [],
  contenedores: [],
  limbo: null,
  enTransito: false,
  cargando: true,
  error: null,
  // ARRANQUE EN EL PLANO REAL: el recorrido empieza en el plano de ambientes de
  // la planta activa (nivel 1). NO existe el viejo nivel 0 de «elegí la planta»
  // con tarjetas/cajones por planta («1er piso» / «Planta 2»). `planta` es la
  // FILA de la división (clave canónica `parent_grid_row`), no un código de piso.
  nivel: 1,
  planta: '1',
  habitacionId: null,
  contenedoresAbiertos: [],
  contenedorId: null,
};

export const IDS = {
  /**
   * RAÍZ del selector: única delegación de eventos (click en el plano y en la
   * cabecera + change del selector de planta). Los hosts de dibujo viven
   * adentro, así que la delegación no depende de cuál se re-renderice.
   */
  raiz: 'minimapaSelectorRaiz',
  /** Cadena de orientación (componente global). */
  niveles: 'minimapaNiveles',
  /** Host del PLANO a escala (componente global, formato `plano`). */
  lienzo: 'minimapaLienzo',
  /** Cabecera del nivel (título, volver/quitar y planta activa). */
  texto: 'minimapaPlanoTexto',
  /**
   * LISTA TÁCTIL del nivel visible: una fila por sub-división con «Seleccionar»
   * y «▶ Abrir interior». Es la vía de navegación precisa en el teléfono y la
   * que garantiza llegar a cualquier profundidad sin depender del toque sobre
   * las siluetas del plano.
   */
  lista: 'minimapaNivelLista',
  /** Pie explicativo del nivel visible. */
  pie: 'minimapaPlanoPie',
  inputUbicacion: 'ubicacionSeleccionada',
  inputContenedor: 'contenedorSeleccionado',
};

// =============================================================================
// ICONOGRAFÍA CONTEXTUAL
// =============================================================================

/**
 * Icono contextual del contenedor. Delega en la fuente ÚNICA de iconografía
 * física (subtipo por nombre + taxonomía de 5 tipos): 🗄️ ropero empotrado ·
 * 🗃️ cajonera/estante · 🧳 baúl · 🚽 inodoro · 🪑 mesa/silla · 📦 caja.
 */
export function iconoContenedor(item: ItemGeometria): string {
  return iconoDeMuebleReconocido(item.nombre, item as PiezaTaxonomica) || '📦';
}

// =============================================================================
// DERIVACIONES DE LOS ESPACIOS REALES
// =============================================================================

/**
 * Plantas navegables REALES del inmueble (fila + división + etiqueta), resueltas
 * por el mapeo canónico compartido (lib/espaciosDePlanta.ts → plantasDe): las
 * MISMAS que lista el lienzo central de Almacenamiento. Nunca se inventan cajones
 * vacíos «1er piso» / «Planta 2» sin estructura ni ambientes.
 */
export function plantasDisponibles(): PlantaDisponible[] {
  return plantasDe(estado.estok, estado.ubicaciones);
}

/** Partición canónica (divisiones ⇄ habitaciones) de los espacios cargados. */
export function espaciosEstok(): EspaciosEstok {
  return dividirEspacios(estado.ubicaciones);
}

/** FILA de planta activa (1-based) como número. */
export function filaActiva(): number {
  const n = Math.floor(Number(estado.planta));
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/** Fila de planta a la que pertenece una Ubicación real (división o habitación). */
export function filaDeUbicacionDe(habitacion: UbicacionPlano | null | undefined): number {
  return filaDeUbicacion(espaciosEstok().divisiones, habitacion);
}

/**
 * AMBIENTES de la PLANTA ACTIVA: son los sectores del plano de Nivel 1 (cada uno
 * con su geometría real `ui_*`). Mapeo iterativo canónico: habitaciones
 * ENCASTADAS en la división de esa fila + sueltas legacy, tal cual la sección
 * central de Almacenamiento (mapaCasitaNavegable → habitacionesDePlanta).
 */
export function habitacionesDePlanta(): UbicacionPlano[] {
  return habitacionesDeFila(espaciosEstok(), filaActiva());
}

/** Muebles/cajas contenidos en una habitación (contenedores raíz del espacio). */
export function mueblesDeHabitacion(ubicacionId: string | null): ContenedorMinimapa[] {
  if (!ubicacionId) return [];
  return estado.contenedores.filter(
    (c) => String(c.ubicacion || '') === String(ubicacionId) && !c.parent_contenedor,
  );
}

/**
 * SUB-DIVISIONES DIRECTAS de un contenedor (estantes, cajones, cajas internas).
 *
 * Es la única fuente del descenso: el árbol completo del Estok ya está cargado
 * (`estado.contenedores`), así que la profundidad es LIBRE — cualquier nivel
 * (mueble ➔ espacio ➔ estante ➔ caja…) se resuelve con esta misma función.
 */
export function hijosDeContenedor(contenedorId: string | null): ContenedorMinimapa[] {
  if (!contenedorId) return [];
  return estado.contenedores.filter(
    (c) => String(c.parent_contenedor || '') === String(contenedorId),
  );
}

/** Contenedor real por ID (null si ya no existe en el padrón vigente). */
export function contenedorPorId(contenedorId: string | null | undefined): ContenedorMinimapa | null {
  if (!contenedorId) return null;
  return estado.contenedores.find((c) => String(c.id) === String(contenedorId)) || null;
}

/**
 * ¿El contenedor tiene un INTERIOR navegable?
 *
 * Se resuelve con el MISMO criterio de la taxonomía física que el resto de la
 * app (`esEstructuraIngresable`: mueble, conjunto o pieza con sub-divisiones) y,
 * además, mirando el árbol cargado: si ya cuelga algo de él, siempre se puede
 * abrir — sin importar cuán profundo esté.
 */
export function tieneInterior(contenedorId: string | null): boolean {
  const contenedor = contenedorPorId(contenedorId);
  if (!contenedor) return false;
  return esEstructuraIngresable(contenedor) || hijosDeContenedor(contenedorId).length > 0;
}

/**
 * CONTENEDORES DEL NIVEL VISIBLE: los hijos del ÚLTIMO contenedor abierto o, si
 * todavía no se abrió ninguno, los contenedores RAÍZ del ambiente activo.
 * Profundidad ilimitada: la misma función sirve para el 2.º o el 12.º nivel.
 */
export function contenedoresDeNivel(): ContenedorMinimapa[] {
  const abierto = estado.contenedoresAbiertos[estado.contenedoresAbiertos.length - 1] ?? null;
  return abierto ? hijosDeContenedor(abierto) : mueblesDeHabitacion(estado.habitacionId);
}

/**
 * HERMANOS de un contenedor (él incluido): los que comparten su mismo padre o,
 * si es raíz del ambiente, los contenedores raíz de la habitación. Los consume la
 * miga de minimapas, que dibuja el plano de cada nivel con el nodo en naranja.
 */
export function hermanosDeContenedor(contenedorId: string | null): ContenedorMinimapa[] {
  const contenedor = contenedorPorId(contenedorId);
  if (!contenedor) return contenedoresDeNivel();
  return contenedor.parent_contenedor
    ? hijosDeContenedor(String(contenedor.parent_contenedor))
    : mueblesDeHabitacion(contenedor.ubicacion ? String(contenedor.ubicacion) : estado.habitacionId);
}

/**
 * CADENA DE ANCESTROS de un contenedor: de la raíz del ambiente hasta él mismo
 * (incluido). Recorre `parent_contenedor` con guarda anti-ciclos, así sirve para
 * reconstruir el recorrido de una pieza guardada a CUALQUIER profundidad
 * (restauración del formulario de edición y selección desde el desplegable).
 */
export function ancestrosDeContenedor(contenedorId: string | null): string[] {
  const cadena: string[] = [];
  const visitados = new Set<string>();
  let cursor = contenedorPorId(contenedorId);
  while (cursor && !visitados.has(String(cursor.id))) {
    visitados.add(String(cursor.id));
    cadena.unshift(String(cursor.id));
    cursor = contenedorPorId(cursor.parent_contenedor ?? null);
  }
  return cadena;
}

/**
 * AMBIENTE (habitación) EFECTIVO de un contenedor: la suya o la del primer
 * ancestro que la declare. Es la ubicación que viaja en el payload del objeto y
 * la que se usa para reconstruir el recorrido de piezas anidadas.
 */
export function ubicacionHeredadaDeContenedor(contenedorId: string | null): string | null {
  const visitados = new Set<string>();
  let cursor = contenedorPorId(contenedorId);
  while (cursor && !visitados.has(String(cursor.id))) {
    visitados.add(String(cursor.id));
    if (cursor.ubicacion) return String(cursor.ubicacion);
    cursor = contenedorPorId(cursor.parent_contenedor ?? null);
  }
  return null;
}

/** Nivel visible correspondiente a una profundidad de contenedores abiertos. */
export function nivelDeProfundidad(abiertos: number): number {
  return Math.max(1, 2 + Math.max(0, abiertos));
}

export function habitacionActual(): UbicacionPlano | null {
  return estado.ubicaciones.find((u) => String(u.id) === String(estado.habitacionId)) || null;
}

/** Contenedor elegido como destino (el que se pinta en naranja). */
export function contenedorActual(): ContenedorMinimapa | null {
  return contenedorPorId(estado.contenedorId);
}

/** Último contenedor ABIERTO (su interior es el plano del nivel vigente). */
export function contenedorAbierto(): ContenedorMinimapa | null {
  return contenedorPorId(estado.contenedoresAbiertos[estado.contenedoresAbiertos.length - 1] ?? null);
}
