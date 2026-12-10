// =============================================================================
// FÍSICA DUAL ASIMÉTRICA DE PANELES (PADRE ancla ⇄ HIJO explorador)
// -----------------------------------------------------------------------------
// LEY 1 (ASIMETRÍA RÍGIDA · el fuelle de Ignacio):
//   · El Panel IZQUIERDO CONSERVA SIEMPRE el mapa del NIVEL SUPERIOR (`superior`)
//     y pinta al HIJO activo en NARANJA (#f97316). Es el MINIMAPA PADRE: nunca
//     dibuja el interior del nodo activo y jamás lleva carteles de texto.
//   · El Panel DERECHO AVANZA SIEMPRE al interior del nodo ACTIVO (`activo`), N+1.
//   Como cada columna mira a un nodo DISTINTO, es imposible que compartan mapa.
//   Además, cada panel tiene un HOST DOM EXCLUSIVO por lado (ver HOSTS): un
//   mismo contenedor jamás salta de columna, por lo que el clon en espejo queda
//   estructuralmente bloqueado.
//
// LEY 4 (Espacio Final, REVERSIBLE): el ÚNICO fin de cadena es el ESPACIO FINAL.
//   Si el ACTIVO es terminal, el lienzo 2D de DISEÑO del propio nodo no existe (no
//   hay sub-espacios arquitectónicos que dibujar) y la pantalla entra en el MODO
//   INVENTARIO / ORGANIZACIÓN (ver ./modosVista.ts). SE CONSERVA la estructura de
//   DOS CUADRANTES: la IZQUIERDA monta el LIENZO DE CONTENIDO (tarjetas de las
//   cajas y de los objetos guardados + zona receptora de Drop) y la DERECHA monta
//   la canasta «🧺 Elementos por ubicar», lista para arrastrar bultos hacia el
//   lienzo. Lo que se retira es el lienzo elástico de DISEÑO, nunca la columna.
//   Destildarlo / «Modelar divisiones» devuelve el modelador en caliente
//   (`tieneModeladorGeometrico`) y con él el plano del padre a la izquierda.
//
// Módulo 100% PURO: decide y describe, nunca toca el DOM.
// =============================================================================

import { esEspacioFinal } from './estadoPortales';
import type { NodoPortal } from './estadoPortales';
// MODOS DE VISTA (Diseño de Espacios ⇄ Inventario): ÚNICA autoridad del modo y
// del retiro del lienzo de DISEÑO 2D en los niveles hoja.
import { esModoInventario } from './modosVista';

/** Paneles posibles del lado IZQUIERDO (ANCLA: el mapa del NIVEL SUPERIOR). */
export type PanelIzquierdo =
  /** Nivel raíz: silueta general del Estok con sus N plantas. */
  | 'planoPlanta'
  /** Superior = PLANTA: mapa de habitaciones con el cuarto elegido en naranja. */
  | 'plantaConHabitaciones'
  /** Superior = CUARTO: lienzo interior del cuarto con el hijo elegido en naranja. */
  | 'visorHabitacion'
  /** Superior = CONTENEDOR: sub-grilla interna con el hijo elegido en naranja. */
  | 'grillaNodo'
  /**
   * ANTI-DUPLICACIÓN: el plano del superior coincidiría con el del cuadrante
   * activo (mismo nodo), así que NO se dibuja ninguna cuadrícula 2D acá. El
   * cuadrante monta el LISTADO de objetos y cajas del espacio (o queda limpio
   * si todavía no hay nada). Ver ./antiDuplicadoMapas.ts.
   */
  | 'contenidoAncla';

/** Paneles posibles del lado DERECHO (EXPLORADOR: el interior del nodo ACTIVO). */
export type PanelDerecho =
  /** Espera raíz (sin planta): un mini-mapa independiente por planta del Estok. */
  | 'plantasEnEspera'
  /** Espera planta: habitaciones de la planta elegida, a la espera de un cuarto. */
  | 'habitacionesEnEspera'
  /** Explorador: interior jerárquico del nodo activo (editor elástico recursivo). */
  | 'listaContenedores'
  /**
   * ESPACIO FINAL: LIENZO DE CONTENIDO del compartimento terminal —tarjetas de las
   * cajas/sub-espacios y objetos que aloja + zona receptora de Drag & Drop de área
   * completa—, sin lienzo/mapa 2D. En el MODO INVENTARIO este host ocupa el
   * CUADRANTE IZQUIERDO y la canasta el DERECHO (fisicaPantallaPortales.ts).
   */
  | 'contenidoFinal';

/**
 * CONTEXTO RELACIONAL DEL NIVEL: aísla los DOS contextos que jamás deben
 * mezclarse. Es la ÚNICA entrada de `panelesDe` → matemáticamente imposible el
 * espejo entre cuadrantes.
 */
export interface ContextoNivel {
  /** Tope de la pila (HIJO): lo dibuja el Panel Derecho. `null` = raíz. */
  activo: NodoPortal | null;
  /** Nivel N-1 (PADRE): lo mantiene el Panel Izquierdo. `null` = es la PLANTA. */
  superior: NodoPortal | null;
  /** ¿Hay una planta del Estok elegida (contexto del nivel raíz)? */
  plantaFijada: boolean;
}

export interface Paneles {
  izquierdo: PanelIzquierdo;
  derecho: PanelDerecho;
}

/**
 * ÚNICA autoridad de la física de pantallas de Almacenamiento (Leyes de Ignacio).
 *
 *   activo = null, sin planta → Izq = plano del Estok · Der = espera (plantas)
 *   activo = null, con planta → Izq = plano del Estok · Der = espera (cuartos)
 *   activo = habitación      → Izq = PLANTA (cuarto naranja) · Der = interior
 *   activo = contenedor (+)  → Izq = mapa del PADRE      · Der = interior
 *   activo = ESPACIO FINAL   → Izq = LIENZO DE CONTENIDO · Der = canasta
 * La IZQUIERDA nunca se apaga: los dos cuadrantes se mantienen en toda la
 * jerarquía, incluso en el nivel terminal (Estante, Cajón, Caja).
 */
export function panelesDe(ctx: ContextoNivel): Paneles {
  return { izquierdo: anclaDe(ctx), derecho: exploradorDe(ctx) };
}

/**
 * LEY 1 · ¿El Panel Izquierdo es el MINIMAPA PADRE?
 *
 * El cuadrante izquierdo NUNCA dibuja el nivel actual: dibuja el minimapa del
 * nivel INMEDIATAMENTE SUPERIOR (Casa → Planta → Habitación → Mueble → Caja) con
 * el nodo donde está parado el operador resaltado en NARANJA (#f97316).
 *
 * En esos niveles el minimapa es PURAMENTE GRÁFICO: sin título, sin leyenda, sin
 * ayudas y sin rótulos de texto (recordatorio visual de ubicación y nada más).
 *
 * La vista raíz de la Casa (Nivel 1, sin planta fijada) NO tiene padre: el
 * cuadrante izquierdo es el plano general del Estok y conserva su cabecera.
 * En el MODO INVENTARIO (nivel hoja: Estante final, Cajón, Caja) el cuadrante
 * izquierdo NO dibuja el minimapa del padre: monta el LIENZO DE CONTENIDO del
 * compartimento, así que tampoco lleva la limpieza visual del minimapa
 * (ver `cabecerasDe` y fisicaPantallaPortales.ts).
 */
export function esMinimapaPadre(ctx: ContextoNivel): boolean {
  return Boolean(ctx.activo) || ctx.plantaFijada;
}

/**
 * LEY 1 · ¿Qué monta el Panel DERECHO? El interior del ACTIVO.
 *
 *   · MODO INVENTARIO (nivel terminal sin sub-espacios arquitectónicos) → LIENZO DE
 *     CONTENIDO: tarjetas de lo que aloja + zona receptora de Drag & Drop, sin
 *     lienzo/mapa 2D. Es el cuadrante IZQUIERDO de la pantalla y la canasta ocupa
 *     el derecho (fisicaPantallaPortales.ts).
 *   · MODO DISEÑO (planta, habitación, mueble, estante con divisiones) → EDITOR
 *     ELÁSTICO de divisiones del nodo activo.
 */
function exploradorDe({ activo, plantaFijada }: ContextoNivel): PanelDerecho {
  if (!activo) return plantaFijada ? 'habitacionesEnEspera' : 'plantasEnEspera';
  return esModoInventario(activo) ? 'contenidoFinal' : 'listaContenedores';
}

/**
 * LEY 1 · ¿Qué monta el Panel IZQUIERDO (ancla)? SÓLO consulta al SUPERIOR:
 *   activo = raíz          → silueta general del Estok con sus N plantas.
 *   superior = PLANTA      → mapa de habitaciones (cuarto elegido en naranja).
 *   superior = CUARTO      → lienzo interior del cuarto (hijo elegido en naranja).
 *   superior = CONTENEDOR  → sub-grilla interna (hijo elegido en naranja).
 * Jamás consulta al ACTIVO para dibujar su interior: por eso no puede reflejar
 * el mismo mapa que la derecha (el clon en espejo queda estructuralmente
 * bloqueado). En el MODO INVENTARIO esta columna NO pinta el ancla: aloja el
 * LIENZO DE CONTENIDO del compartimento final (ver ./fisicaPantallaPortales.ts).
 */
function anclaDe({ activo, superior }: ContextoNivel): PanelIzquierdo {
  if (!activo) return 'planoPlanta';
  if (!superior) return 'plantaConHabitaciones';
  // REGLA ESTRICTA ANTI-DUPLICACIÓN: si el mapa del nivel superior es el MISMO
  // nodo que el cuadrante activo (mapa_id === mapa_activo_id), se PROHÍBE volver
  // a dibujar la cuadrícula 2D en la columna secundaria. El cuadrante pasa a
  // mostrar el listado de objetos y cajas del espacio (./antiDuplicadoMapas.ts).
  if (String(superior.id) === String(activo.id)) return 'contenidoAncla';
  return superior.tipo === 'habitacion' ? 'visorHabitacion' : 'grillaNodo';
}

/**
 * ¿El nivel activo admite el MODELADOR geométrico? Es decir: ¿expone un lienzo
 * elástico capaz de inyectar celdas nuevas (`data-lienzo-crear`)?
 *
 * Autoridad PURA que consulta la barra de comandos para habilitar el interruptor
 * «✏️ Editar» a CUALQUIER profundidad de la pila (`ruta: NodoPortal[]`). El ÚNICO
 * nivel sin modelador es el ESPACIO FINAL (declarado o detectado); cualquier
 * otra pieza lo expone SIEMPRE (regla reversible).
 */
export function tieneModeladorGeometrico(nodo: NodoPortal | null): boolean {
  return !esEspacioFinal(nodo);
}

/** Leyendas de cabecera de cada par de paneles del flujo. */
export interface CabeceraPaneles {
  tituloIzq: string;
  tituloDer: string;
  descIzq: string;
  descDer: string;
}

/**
 * Cabeceras (títulos + micro-ayudas) del nivel activo (física asimétrica).
 *
 * REGLA DE LIMPIEZA VISUAL: cuando el Panel Izquierdo es el MINIMAPA PADRE (todo
 * nivel por debajo de la vista raíz de la Casa), NO lleva título ni leyenda: es
 * un recordatorio visual puro. El texto explicativo se reserva para el Panel
 * Derecho, que es el mapa del nivel ACTUAL.
 */
export function cabecerasDe(ctx: ContextoNivel, paneles: Paneles): CabeceraPaneles {
  const cab = cabecerasDelNivel(ctx, paneles);
  // MODO INVENTARIO: la izquierda es el LIENZO DE CONTENIDO del compartimento
  // final (no un minimapa gráfico), así que conserva TODOS sus textos y la
  // derecha es la canasta «🧺 Elementos por ubicar».
  if (paneles.derecho === 'contenidoFinal') return cab;
  // ANTI-DUPLICACIÓN: la izquierda NO es un minimapa gráfico sino el LISTADO de
  // objetos y cajas del espacio, así que conserva su título y su micro-ayuda.
  if (paneles.izquierdo === 'contenidoAncla') return cab;
  if (!esMinimapaPadre(ctx)) return cab;
  // MINIMAPA PADRE: se CONSERVA el título del nivel (nombre del espacio donde
  // está parado el operador) y sólo se retira la leyenda explicativa larga.
  // La tira acumulada de minimapas de los niveles superiores vive en
  // `#minimapasAnidados` (lib/mapa/portales/minimapasAnidadosContexto.ts) y
  // convive con este título.
  return { ...cab, descIzq: '' };
}

/** Cabeceras por nivel (antes de aplicar la limpieza visual del minimapa padre). */
function cabecerasDelNivel(ctx: ContextoNivel, paneles: Paneles): CabeceraPaneles {
  const nodo = ctx.activo;
  if (!nodo) {
    return {
      tituloIzq: '🏠 Silueta general del Estok (sus plantas)',
      tituloDer: ctx.plantaFijada
        ? '🗺️ Habitaciones de la planta elegida'
        : '🗺️ Mini-mapas independientes de cada planta',
      descIzq:
        'Plano del Estok con sus N plantas, en estado de espera. Tocá una planta para fijarla a la izquierda y desplegar sus habitaciones a la derecha.',
      descDer: ctx.plantaFijada
        ? 'Habitaciones de la planta elegida, a la espera de que elijas un cuarto.'
        : 'Un mini-mapa por planta, a la espera de selección. Tocá una planta para desplegar sus habitaciones.',
    };
  }
  if (paneles.derecho === 'contenidoFinal') {
    return {
      // MODO INVENTARIO / ORGANIZACIÓN con DOS CUADRANTES: la IZQUIERDA es el
      // lienzo activo del compartimento final (cajas y objetos guardados + zona
      // receptora de Drag & Drop) y la DERECHA, la canasta de bultos
      // recuperables lista para arrastrar hacia el lienzo.
      tituloIzq: `📦 Interior de «${nodo.nombre}»`,
      tituloDer: '🧺 Elementos por ubicar',
      descIzq:
        'Compartimento final sin subdivisiones: acá ves las cajas y los objetos que guarda. Soltá un bulto del cuadrante derecho sobre esta área para guardarlo.',
      descDer: `Bultos recuperables del Estok. Arrastrá uno al cuadrante izquierdo para guardarlo en «${nodo.nombre}»; soltá uno acá para extraerlo de su casillero.`,
    };
  }
  if (paneles.izquierdo === 'contenidoAncla') {
    // ANTI-DUPLICACIÓN: el plano 2D del espacio activo ya está en la columna
    // central, así que la izquierda NO lo repite: lista sus objetos y cajas (y
    // queda limpia si el espacio todavía no tiene nada).
    return {
      tituloIzq: `📦 Objetos y cajas de «${nodo.nombre}»`,
      tituloDer: `🧱 Interior de «${nodo.nombre}»`,
      descIzq:
        'El plano 2D de este espacio se dibuja una sola vez, en la columna central. Acá ves su contenido sin repetir el mapa.',
      descDer:
        'Interior jerárquico de la pieza activa. Tocá un elemento para abrir su interior de forma recursiva.',
    };
  }
  if (paneles.izquierdo === 'plantaConHabitaciones') {
    return {
      tituloIzq: '🧭 Plano de la planta',
      tituloDer: '📦 Espacios, Muebles y Cajas del cuarto',
      // SIN LEYENDA explicativa: el cuadrante izquierdo es el MINIMAPA PADRE
      // (gráfico puro) y se explica solo con el resalte naranja del cuarto activo.
      descIzq: '',
      descDer:
        'Interior jerárquico del cuarto. Tocá un espacio para bajar a su interior fino.',
    };
  }
  return {
    tituloIzq: '🧭 Plano del nivel superior',
    tituloDer: `🧺 Interior de «${nodo.nombre}»`,
    // SIN LEYENDA: el cuadrante izquierdo es el MINIMAPA PADRE (gráfico puro).
    descIzq: '',
    descDer:
      'Interior jerárquico de la pieza activa. Tocá un elemento para abrir su interior de forma recursiva.',
  };
}

/**
 * Ids DOM de los HOSTS que la cascada mueve entre columnas. Cada panel tiene un
 * host EXCLUSIVO por lado: la izquierda (ancla) y la derecha (explorador) nunca
 * comparten contenedor → no hay clon en espejo entre cuadrantes.
 */
export const HOSTS = {
  // ── IZQUIERDA (ANCLA: mapa del NIVEL SUPERIOR con el hijo en naranja) ──
  /** Raíz: plano general del Estok (casa a dos aguas con sus plantas). */
  planoPlanta: 'mapaEstokPanel',
  /** Superior = PLANTA: mapa de habitaciones (host DEDICADO de la izquierda). */
  plantaConHabitaciones: 'anclaHabitacionesPanel',
  /** Superior = CUARTO: Visor de Habitación histórico (lienzo interior del cuarto). */
  visorHabitacion: 'visorHabitacion',
  /** Superior = CONTENEDOR: Visor Contenedor Grande histórico (sub-grilla interna). */
  grillaNodo: 'visorContenedorGrande',
  /**
   * ANTI-DUPLICACIÓN: el superior es el MISMO nodo del cuadrante activo, así que
   * la izquierda NO dibuja cuadrícula 2D y muestra el listado de objetos y cajas
   * del espacio (host DEDICADO de la izquierda).
   */
  contenidoAncla: 'anclaContenidoPanel',
  // ── DERECHA (EXPLORADOR: interior del nodo ACTIVO) ──
  /** Espera raíz (sin planta): un mini-mapa por planta (host DEDICADO). */
  plantasEnEspera: 'listaPlantasPanel',
  /** Espera planta: habitaciones de la planta elegida. */
  habitacionesEnEspera: 'listaHabitacionesPanel',
  /** Explorador: interior jerárquico recursivo del nodo activo. */
  listaContenedores: 'listaContenedoresPanel',
  /** ESPACIO FINAL: Panel de Contenido (tarjetas + zona receptora de Drop). */
  contenidoFinal: 'panelEspacioFinalPanel',
} as const;

/** Todos los hosts de la cascada (se ocultan antes de encender los del nivel). */
export const TODOS_LOS_HOSTS: string[] = Object.values(HOSTS).filter((id) => id.length > 0);

/** Par [hostIzquierdo, hostDerecho] del nivel activo, ya resuelto a ids DOM. */
export function hostsDe(paneles: Paneles): [string, string] {
  return [HOSTS[paneles.izquierdo], HOSTS[paneles.derecho]];
}

