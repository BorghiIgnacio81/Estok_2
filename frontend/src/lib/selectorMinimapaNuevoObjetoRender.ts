// =============================================================================
// RENDER DEL SELECTOR DE UBICACIÓN POR MINIMAPAS INTERACTIVOS (Objetos)
// -----------------------------------------------------------------------------
// Capa PURA de dibujo del navegador espacial del alta y la edición de objetos.
// NO dibuja nada por su cuenta: reutiliza el MOTOR GLOBAL de minimapas
// (lib/minimapa.ts → minimapaSectoresSvg con `responsive: true`) y el traductor
// de geometría real (sectoresDeItems). El resalte NARANJA (#f97316) del
// ambiente/contenedor ACTUAL es el mismo en toda la app. El estado vive en
// selectorMinimapaUbicacionEstado.ts y la navegación en
// selectorMinimapaNuevoObjeto.ts (dependencia en una sola dirección, sin ciclos).
// =============================================================================

import { ASPECTO_LIENZO, minimapaSectoresSvg } from './minimapa';
import type { SectorMinimapa } from './minimapa';
import { sectoresDeItems } from './sectoresMinimapa';
import { renderMinimapasAnidados } from './minimapasAnidados';
import type { NodoRuta } from './minimapasAnidados';
import { escapeHtml } from './mapaJerarquico';
import { iconoDeHabitacion } from './planoHabitaciones';
// Coordenadas FÍSICAS válidas: los ambientes sin geometría explícita no se
// dibujan en el lienzo de selección (evita cajas inventadas que tapan el plano).
import { esHabitacionDibujable } from './ubicacionesVirtuales';
// Tarjeta externa «En tránsito»: el limbo se ofrece FUERA del recuadro del mapa.
import { transitoCardHtml } from './selectorMinimapaTransito';
// Selector DESPLEGABLE de caja/contenedor de destino: lista TODAS las cajas del
// Estok activo, incluidas las que no están en un espacio físico fijo.
import { contenedorDestinoHtml } from './selectorMinimapaContenedorDestino';
// Fuente ÚNICA de estado, IDs del DOM y derivaciones de los espacios reales.
import {
  estado,
  IDS,
  iconoContenedor,
  plantasDisponibles,
  filaActiva,
  habitacionesDePlanta,
  habitacionActual,
  contenedoresDeNivel,
  contenedorAbierto,
  contenedorActual,
  contenedorPorId,
  hermanosDeContenedor,
} from './selectorMinimapaUbicacionEstado';
// LISTA TÁCTIL DEL NIVEL: filas con «Seleccionar» + «▶ Abrir interior» para
// tocar con precisión en el teléfono (profundidad libre, sin depender de la
// silueta del plano). Vive en su propio módulo para respetar el límite de
// modularidad de este archivo.
import { contenedoresNivelHtml } from './selectorMinimapaNivelLista';

export { estado, IDS } from './selectorMinimapaUbicacionEstado';
export type { ContenedorMinimapa, EstadoSelector } from './selectorMinimapaUbicacionEstado';

// =============================================================================
// RENDER - BARRA DE MINIMAPAS ANIDADOS (migaja de procedencia)
// =============================================================================

/**
 * Cadena de nodos de la ruta actual (la consume el motor global de minimapas).
 *
 * PROFUNDIDAD LIBRE: la barra dibuja UN nodo por contenedor del recorrido
 * (mueble ➔ espacio ➔ estante ➔ caja…), así la miga refleja exactamente la
 * jerarquía real sin importar cuántos niveles tenga.
 *
 * ESTOK DE UNA SOLA PLANTA: el minimapa naranja de la casita/planta es
 * REDUNDANTE (no existe otra planta a la que saltar y el plano de la planta
 * activa ya es el mapa completo), así que el nodo Estok se omite y la cadena
 * arranca directamente en el ambiente. Con 2+ plantas se conserva tal cual.
 */
function nodosDeRuta(): NodoRuta[] {
  const plantas = plantasDisponibles();
  // Fila de planta activa: la MISMA clave canónica que usa el plano (1-based).
  const fila = filaActiva();
  const nodos: NodoRuta[] = [];
  if (plantas.length > 1) {
    nodos.push({
      tipo: 'estok',
      nombre: estado.estok?.nombre || 'Mi Estok',
      id: estado.estok?.id ?? null,
      filaActiva: fila,
      totalPlantas: plantas.length,
      // Modo Casa (2+ plantas): el techo a dos aguas delimita la planta más alta.
      sinTecho: false,
    });
  }

  const habitacion = habitacionActual();
  if (habitacion) {
    nodos.push({
      tipo: 'habitacion',
      nombre: habitacion.nombre,
      id: String(habitacion.id),
      sectores: sectoresDeItems(habitacionesDePlanta().filter(esHabitacionDibujable), String(habitacion.id)),
      aspecto: ASPECTO_LIENZO,
    });
  }

  // Un nodo por CONTENEDOR ABIERTO (raíz ➔ profundidad actual): cada miniatura
  // dibuja el plano de sus hermanos con él en naranja.
  estado.contenedoresAbiertos.forEach((id, indice) => {
    const contenedor = contenedorPorId(id);
    if (!contenedor) return;
    nodos.push({
      tipo: indice === 0 ? 'mueble' : 'caja',
      nombre: contenedor.nombre || 'Contenedor',
      id: String(contenedor.id),
      sectores: sectoresDeItems(hermanosDeContenedor(String(contenedor.id)), String(contenedor.id), iconoContenedor),
      aspecto: ASPECTO_LIENZO,
      filas: Math.max(1, Number(contenedor.grid_filas) || 1),
    });
  });

  // CONTENEDOR SELECCIONADO que todavía no se abrió (hoja del nivel o pieza
  // restaurada del backend): su miniatura cierra la miga en naranja.
  const seleccionado = contenedorActual();
  if (seleccionado && !estado.contenedoresAbiertos.includes(String(seleccionado.id))) {
    nodos.push({
      tipo: 'caja',
      nombre: seleccionado.nombre || 'Caja',
      id: String(seleccionado.id),
      sectores: sectoresDeItems(hermanosDeContenedor(String(seleccionado.id)), String(seleccionado.id), iconoContenedor),
      aspecto: ASPECTO_LIENZO,
    });
  }

  return nodos;
}

function renderNiveles(): void {
  const host = document.getElementById(IDS.niveles);
  if (!host) return;
  host.innerHTML = renderMinimapasAnidados(nodosDeRuta(), { todosActivos: true });
}

/**
 * SVG ELÁSTICO DEL PLANO (lo monta el componente global `MinimapaRuta.astro`).
 *
 * Devuelve SOLO el `<svg>` del motor (`responsive: true`), porque el host ya es
 * el contenedor canónico del componente: fondo crema suave, borde negro de
 * puntas redondeadas y el ambiente/contenedor actual en NARANJA (#f97316). Cada
 * sector conserva su geometría REAL y las fusiones («Pasillo Escalera») salen
 * como UN solo contorno, sin divisorias internas. Con `clicable` cada silueta
 * viaja en `<g data-sector-id>`: el clic desciende un nivel (lo resuelve
 * selectorMinimapaNuevoObjeto.ts).
 */
function planoSvgHtml(
  sectores: SectorMinimapa[],
  activoId: string | null,
  clicable: boolean,
): string {
  return minimapaSectoresSvg({
    sectores,
    aspecto: ASPECTO_LIENZO,
    activoId: activoId || undefined,
    responsive: true,
    clicable,
    // Etiquetas de lectura: icono + nombre de cada sector sobre su silueta
    // (UNA sola para un espacio fusionado).
    etiquetas: true,
  });
}


// =============================================================================
// RENDER - PLANO ELÁSTICO DEL NIVEL VISIBLE (único motor: componente global)
// =============================================================================
//
// DEMOLICIÓN DEL SELECTOR RÍGIDO DE PLANTAS: ya NO existe el nivel 0 de
// «elegí la planta» con una tarjeta/cajón por planta. El recorrido arranca
// SIEMPRE en el PLANO REAL de la planta activa (nivel 1): cada ambiente es un
// sector proporcional con su geometría real y el contenedor guardado se pinta en
// NARANJA ESTRICTO (#f97316). Desde ahí se baja nivel a nivel SIN TOPE.

interface CuerpoNivel {
  /** `<svg>` elástico del plano (lo inyecta el host del componente global). */
  svg: string;
  /** Aviso cuando el nivel visible no tiene espacios que dibujar. */
  aviso: string;
}

/**
 * Nivel SIN sectores: NUNCA se dibuja un diseño genérico falso. El lienzo queda
 * limpio, el motivo viaja como aviso y se emite un log identificable.
 */
function sinSvg(aviso: string, contexto: string): CuerpoNivel {
  console.error(
    `[MinimapaRuta] Sin espacios que dibujar en ${contexto}. Se deja el lienzo limpio en vez de un plano genérico.`,
  );
  return { svg: '', aviso };
}

/** Nivel 1: plano a escala de los ambientes REALES de la planta activa. */
function planoHabitaciones(): CuerpoNivel {
  const habitaciones = habitacionesDePlanta();
  if (!habitaciones.length) {
    return sinSvg(
      '👉 Esta planta todavía no tiene habitaciones: modelalas desde Almacenamiento (plano de la planta) y aparecerán dibujadas a escala en este plano.',
      'el plano de la planta activa',
    );
  }

  // PROTECCIÓN DE COORDENADAS: sólo se dibujan ambientes con las CUATRO
  // medidas `ui_*` porcentuales explícitas y válidas. Un espacio recién creado
  // (ui_height 'auto') no debe recibir una caja inventada que tape el plano.
  const dibujables = habitaciones.filter(esHabitacionDibujable);
  if (!dibujables.length) {
    return {
      svg: '',
      aviso: `👉 Esta planta tiene ${habitaciones.length} espacio(s) sin coordenadas asignadas en el plano. Modelalos desde Almacenamiento para poder ubicar objetos en ellos.`,
    };
  }

  return {
    svg: planoSvgHtml(
      sectoresDeItems(dibujables, estado.habitacionId, (h) =>
        iconoDeHabitacion(String(h.nombre ?? '')),
      ),
      estado.habitacionId,
      true,
    ),
    aviso: '',
  };
}

/**
 * CONTENEDORES DEL NIVEL: plano a escala de las sub-divisiones REALES del
 * contenedor abierto (estantes, cajones, espacios, cajas) o de los contenedores
 * raíz del ambiente. PROFUNDIDAD LIBRE: la misma función dibuja el nivel 2 y el
 * nivel N, sin tope.
 */
function planoContenedores(): CuerpoNivel {
  const items = contenedoresDeNivel();
  if (!items.length) {
    const abierto = contenedorAbierto();
    if (!abierto) {
      return sinSvg(
        `👉 «${escapeHtml(
          habitacionActual()?.nombre || 'La habitación',
        )}» no tiene muebles ni cajas. Podés guardar el objeto en la habitación completa (tocá el fondo del plano) o modelar sus muebles desde Almacenamiento.`,
        'el plano de la habitación activa',
      );
    }
    return sinSvg(
      `👉 «${escapeHtml(
        abierto.nombre || 'Este espacio',
      )}» no tiene divisiones internas. Podés guardar el objeto acá mismo (tocá el fondo del plano) o crear sus estantes desde Almacenamiento.`,
      'el interior del contenedor abierto',
    );
  }
  return {
    svg: planoSvgHtml(sectoresDeItems(items, estado.contenedorId, iconoContenedor), estado.contenedorId, true),
    aviso: '',
  };
}

/** Cuerpo del nivel visible (siempre un plano proporcional, nunca una grilla). */
function cuerpoNivel(): CuerpoNivel {
  if (estado.nivel <= 1) return planoHabitaciones();
  return planoContenedores();
}

// =============================================================================
// RENDER - ENSAMBLADO DEL NIVEL VISIBLE (cabecera + plano + pie)
// =============================================================================

/**
 * TÍTULO del nivel visible. Sin tope de profundidad: a partir del nivel 3 el
 * rótulo nombra el contenedor abierto, así el operador siempre sabe dónde está
 * parado (útil cuando la ruta tiene 5 o 10 niveles).
 */
function tituloNivel(): string {
  if (estado.nivel <= 1) return 'Tocá la habitación en el plano de tu casa';
  const abierto = contenedorAbierto();
  if (!abierto) return 'Tocá el mueble o la caja, o guardá en la habitación completa';
  return `Tocá el estante / caja de «${escapeHtml(abierto.nombre || 'este espacio')}» · nivel ${estado.nivel}`;
}

/** PIE explicativo del nivel visible (mismo criterio de profundidad libre). */
function pieNivel(): string {
  if (estado.nivel <= 1) {
    return 'El plano es el dibujo a escala de tu casa: el ambiente naranja es la ubicación guardada.';
  }
  if (estado.contenedoresAbiertos.length === 0) {
    return 'Tocá un mueble del plano para abrir su interior, o guardá el objeto en la habitación completa.';
  }
  return 'Tocá la caja o estante exacto, o usá «▶ Abrir interior» para seguir bajando niveles. El sector naranja es la ubicación guardada.';
}

/**
 * Planta activa del plano: es un DATO de contexto, nunca un selector de mapas.
 * Las opciones son las PLANTAS REALES del inmueble (fila + división), resueltas
 * por el mapeo canónico `plantasDisponibles()`: las MISMAS que lista el lienzo
 * central de Almacenamiento. Con una sola planta se muestra como etiqueta; con
 * varias se ofrece un `<select>` nativo compacto para cambiar de piso — jamás los
 * cajones vacíos «1er piso» / «Planta 2» sin estructura ni ambientes.
 */
function plantaEtiquetaHtml(): string {
  const plantas = plantasDisponibles();
  const fila = String(filaActiva());
  const etiqueta = plantas.find((p) => String(p.fila) === fila)?.etiqueta || 'Planta activa';
  if (plantas.length <= 1) {
    return `<span class="text-[11px] text-gray-500">🏠 ${escapeHtml(etiqueta)}</span>`;
  }
  const opciones = plantas
    .map(
      (p) =>
        `<option value="${p.fila}"${String(p.fila) === fila ? ' selected' : ''}>${escapeHtml(p.etiqueta)}</option>`,
    )
    .join('');
  return `<label class="flex items-center gap-1 text-[11px] text-gray-500">🏠 Planta
    <select data-accion="planta" class="px-1.5 py-0.5 text-[11px] text-gray-700 bg-white border border-gray-300 rounded-md">${opciones}</select>
  </label>`;
}

function cabeceraNivelHtml(): string {
  const volver =
    estado.nivel > 1
      ? '<button type="button" data-accion="volver" class="px-2.5 py-1 text-xs font-medium rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200 transition-base">← Volver</button>'
      : '';
  const limpiar = estado.habitacionId || estado.enTransito
    ? '<button type="button" data-accion="limpiar" class="px-2.5 py-1 text-xs font-medium rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition-base">Quitar ubicación</button>'
    : '';
  return `
    <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
      <p class="text-sm font-semibold text-gray-700">${tituloNivel()}</p>
      <div class="flex items-center gap-2">${plantaEtiquetaHtml()}${volver}${limpiar}</div>
    </div>`;
}

/**
 * SPINNER de carga del lienzo: mientras llegan los espacios del Estok activo el
 * plano se muestra cargando — JAMÁS un cajón/plano genérico inventado.
 */
const SPINNER_CARGA = `
  <div class="h-full w-full py-10 flex flex-col items-center justify-center gap-2" role="status" aria-live="polite">
    <svg class="animate-spin h-7 w-7 text-amber-600" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
      <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
    </svg>
    <p class="text-sm text-gray-500">Cargando el plano real del Estok…</p>
  </div>`;

/**
 * Reparte el nivel visible en sus CUATRO hosts: cabecera (`IDS.texto`), plano
 * (`IDS.lienzo`, host del componente global), LISTA TÁCTIL del nivel
 * (`IDS.lista`) y pie (`IDS.pie`). Así el plano es literalmente el componente
 * `<MinimapaRuta />` y nada más, y la lista ofrece «Seleccionar» + «▶ Abrir
 * interior» por cada sub-división (imprescindible en el teléfono).
 */
function renderLienzo(): void {
  const plano = document.getElementById(IDS.lienzo);
  const texto = document.getElementById(IDS.texto);
  const lista = document.getElementById(IDS.lista);
  const pie = document.getElementById(IDS.pie);

  // CARGA: spinner en el lienzo (nunca un plano o un cajón genérico inventado).
  if (estado.cargando) {
    if (plano) plano.innerHTML = SPINNER_CARGA;
    if (texto) texto.innerHTML = '';
    if (lista) lista.innerHTML = '';
    if (pie) pie.innerHTML = '';
    return;
  }

  // ERROR de carga: lienzo limpio + mensaje explícito + log de diagnóstico.
  if (estado.error) {
    console.error('[MinimapaRuta] No se pudieron cargar los espacios del Estok:', estado.error);
    if (plano) plano.innerHTML = '';
    if (texto) {
      texto.innerHTML = `<p class="text-sm text-red-600 py-6 text-center">⚠️ ${escapeHtml(estado.error)}</p>`;
    }
    if (lista) lista.innerHTML = '';
    if (pie) pie.innerHTML = '';
    return;
  }

  const cuerpo = cuerpoNivel();
  if (texto) {
    texto.innerHTML =
      cabeceraNivelHtml() +
      contenedorDestinoHtml() +
      (estado.limbo ? transitoCardHtml(estado.enTransito) : '') +
      (cuerpo.aviso ? `<p class="text-sm text-gray-500 py-3 text-center">${cuerpo.aviso}</p>` : '');
  }
  if (plano) plano.innerHTML = cuerpo.svg;
  // LISTA DEL NIVEL: alternativa TÁCTIL al toque sobre la silueta (móvil), con
  // la profundidad que haga falta: cada fila selecciona o abre el interior.
  if (lista) lista.innerHTML = contenedoresNivelHtml();
  if (pie) {
    pie.innerHTML = cuerpo.svg
      ? `<p class="mt-2 text-[11px] text-gray-500 text-center">${pieNivel()}</p>`
      : '';
  }
}

/** Repinta la cadena de orientación y el plano elástico del nivel visible. */
export function render(): void {
  renderNiveles();
  renderLienzo();
}

