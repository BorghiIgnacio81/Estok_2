// =============================================================================
// ORQUESTADOR DE PORTALES RECURSIVOS (máquina de pantallas asimétrica)
// -----------------------------------------------------------------------------
// Pila de nodos de profundidad libre (Miller Columns ∞). La decisión de pantalla
// vive en estadoPortales.ts + panelesPortales.ts (puros); acá se mueven los hosts
// del DOM, se cargan datos y se delega el render a los módulos puros.
//
// LEY 1 (Asimetría): en el MODO DISEÑO DE ESPACIOS el Panel Izquierdo CONSERVA
// el mapa del NIVEL SUPERIOR (el padre) con el hijo seleccionado resaltado en
// naranja; el derecho avanza al interior del seleccionado. LEY 4: «Espacio Final»
// (nivel terminal sin sub-espacios arquitectónicos) → MODO INVENTARIO /
// ORGANIZACIÓN (lib/mapa/portales/modosVista.ts): el lienzo de DISEÑO 2D se
// retira, el LIENZO DE CONTENIDO (tarjetas + zona de suelta) ocupa el CUADRANTE
// IZQUIERDO y la canasta «🧺 Elementos por ubicar» el DERECHO (dos cuadrantes en
// toda la jerarquía). Los visores históricos (mapa Estok, Visor de Habitación y
// Visor Contenedor Grande) siguen siendo el PLANO del Panel Izquierdo por sus
// eventos públicos, pero viven en un host EXCLUSIVO de la izquierda.
// =============================================================================

import { aplicarModo } from '../../modoLienzo';
// VIEWPORT CONGELADO: el re-render del nivel conserva scroll, foco y caret.
import { conservarViewportAsync } from '../../edicionEspacioActiva';
import {
  cargarHabitacionesDePlanta,
  contenedoresRaizDeUbicacion,
  cargarContenedores,
  cargarInteriorDeNodo,
  nodoDesdeContenedor,
  nodoDesdeHabitacion,
} from './datosNodosPortales';
import type { InteriorNodo } from './datosNodosPortales';
import {
  contarSubEspaciosArquitectonicos,
  depurarPila,
  desapilarHasta,
  espacioIdActivo,
  estadoPortales,
  limpiarDerivados,
  limpiarRuta,
  nodoActual,
  nodoPadre,
  profundidad,
  reemplazarNodoActual,
  empujarNodo,
} from './estadoPortales';
import type { NodoPortal } from './estadoPortales';
import { cabecerasDe, esMinimapaPadre, HOSTS, panelesDe } from './panelesPortales';
import type { ContextoNivel, PanelIzquierdo } from './panelesPortales';
import { pintarAncla, renderNivelRaiz, roomDeCache } from './nivelRaizPortales';
// REGLA ESTRICTA ANTI-DUPLICACIÓN DE MAPAS 2D: decisión + control final de DOM
// + fallback de listado de objetos y cajas (./antiDuplicadoMapas.ts).
import { eliminarMapasDuplicados, pintarPanelSecundario } from './antiDuplicadoMapas';
// GUARD ANTI-ESPEJO DEL PLANO IZQUIERDO (nivel raíz de Planta Única): la
// izquierda monta la TARJETA de la propiedad cuando el plano 2D ya ocupa la
// columna central (./guardaMapaIzquierda.ts).
import { cabeceraIzquierdaInformativa, planoEsInformativo } from './guardaMapaIzquierda';
import { sincronizarBarraComandos } from './barraComandosPortales';
import { pintarEditorDivisiones } from './editorDivisionesPortales';
// PANEL DE CONTENIDO DEL ESPACIO FINAL: reemplaza al lienzo/mapa 2D en los
// niveles terminales (Estantes, Cajones, Cajas) con tarjetas + zona de suelta.
import { conectarPanelEspacioFinal, panelEspacioFinalHtml } from './panelEspacioFinal';
// FÍSICA DE PANTALLA: hosts, columnas (ocultación del lienzo 2D), tira de
// minimapas y canastas del nivel.
import { aplicarFisicaDePaneles } from './fisicaPantallaPortales';
import { el, moverPanel, resaltarSeleccionIzquierda, setTexto, slotDer, slotIzq } from './domPortales';
// TIRA DE MINIMAPAS DE LOS NIVELES SUPERIORES: host `#minimapasAnidados` (el
// COMPONENTE GLOBAL en formato cadena). El módulo es dueño de su host y dibuja
// con el ÚNICO motor de minimapas (lib/minimapasAnidados.ts → lib/minimapa.ts).
import { pintarMinimapasNiveles } from './minimapasAnidadosContexto';

/** Interior (hijos + objetos) del nodo activo, cacheado para los botones. */
let interiorActual: InteriorNodo | null = null;
/** Aviso anticolisión: evita re-entradas cuando un refresco dispara eventos. */
let refrescando = false;
/**
 * REPINTADO DIFERIDO: si un refresco (navegación, latido de cambios o vuelta de
 * nivel) llega mientras otro está en vuelo, se marca esta bandera y se ejecuta UNA
 * pasada más al terminar. Sin esto, una navegación encolada durante un refresco
 * actualizaba la pila pero la pantalla quedaba con el nivel anterior.
 */
let refrescoPendiente = false;
/** Firma del último nivel pintado (profundidad + nodo activo + planta). */
let firmaNivel = '';

// -----------------------------------------------------------------------------
// PUENTES PÚBLICOS HACIA LOS ENLACES (portalesEnlaces.ts)
// -----------------------------------------------------------------------------

/** ¿La máquina está en medio de un refresco? (guardia de los listeners). */
export function estaRefrescando(): boolean {
  return refrescando;
}

/** Interior del nivel activo (lo consumen los botones de la barra de acciones). */
export function interiorDelNivel(): InteriorNodo | null {
  return interiorActual;
}

/**
 * LEY 1 · CONTEXTO RELACIONAL DEL NIVEL: aísla los DOS contextos que nunca deben
 * mezclarse. `activo` (tope de la pila) lo dibuja el Panel Derecho; `superior`
 * (nivel N-1) lo mantiene el Panel Izquierdo como MINIMAPA PADRE (gráfico puro).
 * Cuando la pila tiene un solo nodo, el SUPERIOR es la PLANTA (`null`).
 */
export function contextoDeNivel(): ContextoNivel {
  return {
    activo: nodoActual(),
    superior: nodoPadre(),
    plantaFijada: Boolean(estadoPortales.planta?.fila),
  };
}

/** Nodo de cascada de un contenedor real del padrón (a cualquier profundidad). */
export async function nodoDeContenedor(id: string): Promise<NodoPortal | null> {
  const conts = await cargarContenedores();
  const dto = conts.find((c) => c.id === id);
  return dto ? nodoDesdeContenedor(dto) : null;
}

/** Nodo de cascada de una HABITACIÓN real del padrón (con sus espacios). */
export async function nodoDeHabitacion(id: string): Promise<NodoPortal | null> {
  const rooms = await cargarHabitacionesDePlanta(null);
  const room = rooms.find((r) => String(r.id) === id) ?? roomDeCache(id);
  if (!room) return null;
  const espacios = await contenedoresRaizDeUbicacion(id);
  return nodoDesdeHabitacion(room, espacios);
}

// NOTA: `roomDeCache` ahora vive en nivelRaizPortales.ts (se importa arriba).

// -----------------------------------------------------------------------------
// TRANSICIÓN DE PANTALLA (física dual asimétrica)
// -----------------------------------------------------------------------------

/** Aplica la física dual: apaga todos los hosts y enciende los DOS del nivel. */
export function transicionar(): void {
  const ctx = contextoDeNivel();
  const paneles = panelesDe(ctx);
  // HOSTS + COLUMNAS + CANASTAS. El modo del nivel decide la pantalla: en el MODO
  // DISEÑO la izquierda muestra el plano del padre; en el MODO INVENTARIO (nivel
  // hoja) la izquierda monta el LIENZO DE CONTENIDO y la derecha la canasta.
  aplicarFisicaDePaneles(paneles);

  const cab = cabecerasDe(ctx, paneles);
  // GUARD ANTI-ESPEJO DEL PLANO IZQUIERDO: cuando la izquierda NO dibuja el plano
  // de la propiedad (monta la TARJETA compacta porque el mapa ya ocupa la columna
  // central), sus textos de «silueta general» describirían un mapa inexistente.
  const enPlanoInformativo =
    paneles.izquierdo === 'planoPlanta' && planoEsInformativo(el(HOSTS.planoPlanta));
  const cabIzq = cabeceraIzquierdaInformativa(cab.tituloIzq, cab.descIzq, enPlanoInformativo);
  setTexto('tituloPanelIzquierdo', cabIzq.tituloIzq);
  setTexto('descPanelIzquierdo', cabIzq.descIzq);
  setTexto('tituloPanelDerecho', cab.tituloDer);
  setTexto('descPanelDerecho', cab.descDer);
  // Leyendas vacías: no se deja un párrafo vacío con margen.
  el('descPanelDerecho')?.classList.toggle('hidden', cab.descDer.trim().length === 0);
  // MODO INVENTARIO (nodo HOJA): la IZQUIERDA es el LIENZO DE CONTENIDO del
  // compartimento final y la DERECHA la canasta «🧺 Elementos por ubicar»
  // (fisicaPantallaPortales.ts). La izquierda NO es un minimapa del padre, así
  // que no lleva la limpieza visual del minimapa (`minimapa-padre` apaga fichas y
  // estados vacíos que acá SÍ hacen falta).
  const enModoInventario = paneles.derecho === 'contenidoFinal';
  // MINIMAPA DEL NIVEL PADRE: el cuadrante izquierdo conserva su TÍTULO (nombre
  // del nivel donde está parado el operador) y sólo se retira la leyenda larga.
  // La TIRA de minimapas de los niveles superiores se monta en `#minimapasAnidados`.
  // ANTI-DUPLICACIÓN: cuando la izquierda es el LISTADO de objetos y cajas
  // (`contenidoAncla`) NO es un minimapa gráfico: no recibe la limpieza visual.
  const enMinimapaPadre =
    esMinimapaPadre(ctx) && !enModoInventario && paneles.izquierdo !== 'contenidoAncla';
  slotIzq()?.classList.toggle('minimapa-padre', enMinimapaPadre);
  el('tituloPanelIzquierdo')?.classList.toggle('hidden', cabIzq.tituloIzq.trim().length === 0);
  el('descPanelIzquierdo')?.classList.toggle('hidden', cabIzq.descIzq.trim().length === 0);
  // El badge de nivel («Nivel 2 · Planta Alta») es un TÍTULO de contexto: se
  // conserva visible a cualquier profundidad (antes se apagaba en el minimapa).
  // En el nivel terminal describe un plano de diseño que ya no se muestra.
  el('mapaJerarquicoBadge')?.classList.toggle('hidden', enModoInventario);
  // TIRA DE MINIMAPAS: se (re)dibuja en CADA transición con la geometría REAL de
  // los niveles anteriores y el hijo de la ruta en naranja (breadcrumb navegable).
  void pintarMinimapasNiveles();

  // LEY 5 · ARRANQUE SIEMPRE EN NAVEGACIÓN: cada SALTO de la pila (cambio de
  // profundidad, de nodo activo o de planta) devuelve el lienzo a modo
  // navegación. El botón visible vuelve a ser «✏️ Editar» y el «💾 Guardar» SOLO
  // aparece si el operador toca el lápiz de forma voluntaria. Un refresco del
  // MISMO nivel (p. ej. tras arrastrar una tarjeta) conserva el modo vigente para
  // no expulsar al operador de la edición.
  const firma = `${profundidad()}|${ctx.activo?.id ?? ''}|${estadoPortales.planta?.fila ?? ''}`;
  if (firma !== firmaNivel) {
    firmaNivel = firma;
    aplicarModo('navegacion');
  }
  syncBotones();
  // Barra de comandos: el «✏️ Editar» se re-sincroniza en CADA nivel (visible y
  // operativo a cualquier profundidad de la pila de nodos).
  sincronizarBarraComandos();
}

/** Habilita/oculta los botones de navegación según la profundidad activa. */
function syncBotones(): void {
  const enRaiz = profundidad() === 0;
  // NIVEL RAÍZ CON PLANTA FIJADA: también hay un camino de vuelta (a la vista
  // general de Plantas), así que «⬅ Volver» sigue visible y operativo.
  const sinNavegacion = enRaiz && !estadoPortales.planta?.fila;
  const nodo = nodoActual();
  el('btnVolverNivel')?.classList.toggle('hidden', sinNavegacion);
  el('btnVolverEscena')?.classList.toggle('hidden', sinNavegacion);
  el('btnOrganizarEscena4')?.classList.toggle(
    'hidden',
    !(nodo?.tipo === 'habitacion' && (interiorActual?.piezas.length ?? 0) > 0),
  );
}

// -----------------------------------------------------------------------------
// DESCENSO Y VUELTA DE NIVEL
// -----------------------------------------------------------------------------

/**
 * PORTAL GENÉRICO N → N+1: el nodo elegido pasa al Panel Izquierdo y la derecha
 * abre su interior. Si el nodo ya está activo sólo se refresca (sin duplicar).
 */
export async function portalANodo(nodo: NodoPortal): Promise<void> {
  // IDENTIDAD ESTRICTA: se compara SIEMPRE el UUID real del espacio activo.
  const activoId = espacioIdActivo();
  if (!activoId || activoId !== String(nodo.id)) empujarNodo(nodo);
  await refrescarNivel();
}

/**
 * LEY 2 · SELECCIÓN IN-PLACE: el elemento pulsado vive en el plano del CONTENEDOR
 * (mismo padre que el tope de la pila). Se REEMPLAZA el tope (no se empuja nivel)
 * para que el ancla izquierda quede QUIETA y sólo cambie el interior de la derecha.
 *
 * RESET DE SUB-ESPACIOS: el nodo saliente se descarta entero (no se reutiliza su
 * `hijos` ni su sondeo de subdivisiones) → un espacio hermano jamás arrastra los
 * datos del anterior.
 */
export async function seleccionarNodo(nodo: NodoPortal): Promise<void> {
  const activoId = espacioIdActivo();
  if (activoId && activoId === String(nodo.id)) {
    // Ya es el espacio activo: no se desapila ni se duplica; sólo se refresca.
    await refrescarNivel();
    return;
  }
  if (profundidad() > 0) desapilarHasta(profundidad() - 1);
  await portalANodo(nodo);
}

/** «⬅ Volver de Nivel»: desapila UN nivel a cualquier profundidad. */
export function volverNivel(): void {
  if (profundidad() === 0) {
    // NIVEL RAÍZ CON PLANTA FIJADA: «Volver» regresa a la vista GENERAL de
    // Plantas (mini-mapas independientes del Estok) limpiando la planta activa.
    // El orquestador del lienzo acepta `fila: 0` como «soltar la planta».
    if (estadoPortales.planta?.fila) {
      window.dispatchEvent(new CustomEvent('estok:planta-elegida', { detail: { fila: 0 } }));
    }
    return;
  }
  if (profundidad() === 1) {
    // Desde una habitación se vuelve al plano general de la planta. El propio
    // Visor de Habitación limpia su montaje al recibir `room: null`.
    window.dispatchEvent(new CustomEvent('estok:habitacion-seleccionada', { detail: { room: null } }));
    return;
  }
  const anterior = desapilarHasta(profundidad() - 1);
  if (!anterior) {
    void volverARaiz();
    return;
  }
  // El refresco del nivel se encarga de re-dibujar el Panel Izquierdo del nodo
  // que quedó activo (avisa al visor histórico por el evento público).
  void refrescarNivel();
}

/** Vuelta a la raíz de la cascada (plano general de la planta). */
export async function volverARaiz(): Promise<void> {
  limpiarRuta();
  interiorActual = null;
  await renderNivelRaiz();
  transicionar();
}

// -----------------------------------------------------------------------------
// RENDER DEL INTERIOR (Panel Derecho recursivo / Panel de Contenido final)
// -----------------------------------------------------------------------------

/**
 * Pinta el Panel Derecho del nivel activo. La decisión la toma panelesDe():
 *   · ESPACIO FINAL (nivel terminal) → Panel de Contenido (tarjetas + Drop Zone).
 *   · Cualquier otro caso           → editor elástico recursivo de divisiones.
 * La izquierda (ancla del nivel superior) la pinta `pintarAncla` +
 * `resaltarSeleccionIzquierda`.
 */
async function pintarNivel(nodo: NodoPortal, interior: InteriorNodo): Promise<void> {
  const paneles = panelesDe(contextoDeNivel());
  if (paneles.derecho === 'listaContenedores') {
    const host = el(HOSTS.listaContenedores);
    if (!host) return;
    // LEY 2 · DESCENSO RECURSIVO INFINITO Y REVERSIBLE: TODO nivel modelable
    // (habitación, mueble con estantes, pieza con sub-espacios arquitectónicos)
    // despliega el MISMO editor elástico («➕ Crear Espacio» + «Espacio Final»).
    pintarEditorDivisiones(host, nodo, interior);
    return;
  }
  // ESPACIO FINAL: Panel de Contenido sin lienzo/mapa 2D (Ley 4).
  iniciarPanelEspacioFinal(nodo, interior);
}

/**
 * LEY 4 · ESPACIO FINAL → MODO INVENTARIO / ORGANIZACIÓN con DOS CUADRANTES: el
 * cuadrante IZQUIERDO monta el LIENZO DE CONTENIDO (tarjetas de las
 * cajas/sub-espacios y objetos que aloja + zona receptora de Drag & Drop de área
 * completa, con sus Drop Targets anidados para asignar un objeto suelto a una caja
 * del estante) y el DERECHO la canasta «🧺 Elementos por ubicar», desde donde se
 * arrastran los bultos al lienzo (fisicaPantallaPortales.ts). El lienzo elástico
 * de DISEÑO es lo único que se retira.
 */
function iniciarPanelEspacioFinal(nodo: NodoPortal, interior: InteriorNodo): void {
  const host = el(HOSTS.contenidoFinal);
  if (!host) return;
  host.innerHTML = panelEspacioFinalHtml(nodo, interior);
  conectarPanelEspacioFinal({ host, nodo });
}

/**
 * Resuelve un nodo de la pila contra el padrón VIGENTE.
 *
 * REGLA ESTRICTA DE IDENTIDAD: el nodo se busca por su UUID real (el MISMO que
 * recibió el handler de navegación por `data-id`/`data-portal-abrir`). Si ya no
 * existe se devuelve `null`: NUNCA se cae a otro espacio por nombre, posición ni
 * «primer elemento del listado».
 */
async function resolverNodoVigente(nodo: NodoPortal): Promise<NodoPortal | null> {
  return nodo.tipo === 'habitacion' ? nodoDeHabitacion(nodo.id) : nodoDeContenedor(nodo.id);
}

/**
 * REFRESCO DEL NIVEL ACTIVO: re-resuelve el nodo SELECCIONADO contra el padrón,
 * dibuja el mapa del NIVEL SUPERIOR (el padre) en la izquierda con el
 * seleccionado en NARANJA, carga su interior jerárquico y repinta la derecha.
 * Conserva la pila (migas, geometría y profundidad).
 */
export async function refrescarNivel(): Promise<void> {
  if (refrescando) {
    // Ya hay un refresco en vuelo: se pide UNA pasada más al terminar (nunca se
    // pierde el repintado de una navegación que llegó en ese instante).
    refrescoPendiente = true;
    return;
  }
  // VIEWPORT CONGELADO: `refrescarNivel` se dispara con la respuesta de la API
  // (latido `estok:espacios-cambiados`) y repinta ambos paneles por innerHTML.
  // Se capturan scroll, foco y caret al entrar y se reponen al terminar, para
  // que el toast de éxito y el re-render no muevan la página ni un píxel (ni
  // expulsen al operador del campo que está editando).
  await conservarViewportAsync(refrescarNivelInterno);
  // REPINTADO DIFERIDO (máx. 3 pasadas): se ejecuta con el estado DEFINITIVO de
  // la pila, así el nivel mostrado y el espacio activo nunca divergen.
  for (let pasada = 0; refrescoPendiente && pasada < 3; pasada++) {
    refrescoPendiente = false;
    await conservarViewportAsync(refrescarNivelInterno);
  }
  refrescoPendiente = false;
}

async function refrescarNivelInterno(): Promise<void> {
  refrescando = true;
  try {
    // 0) DEPURACIÓN DE LA PILA: un nodo jamás es padre de sí mismo. Si una doble
    //    navegación empujó dos veces el mismo ID, se descarta el duplicado para
    //    que la izquierda (padre) y la derecha (activo) no muestren el mismo mapa.
    depurarPila();
    // El INTERIOR del nivel anterior NO sobrevive a un cambio de nivel: se
    // re-resuelve siempre desde el padrón (nunca se arrastra el del espacio previo).
    interiorActual = null;
    let nodo = nodoActual();
    if (!nodo) {
      await renderNivelRaiz();
      transicionar();
      return;
    }
    // 1) El nodo se re-resuelve contra el padrón por su ID REAL (pudo cambiar su
    //    estado de «Espacio Final», sumar hijos o ser eliminado) sin perder sus
    //    migas ni su geometría.
    let fresco = await resolverNodoVigente(nodo);
    if (!fresco) {
      // El espacio abierto ya no existe: la cascada sube UN nivel y repinta ese
      // contexto. Jamás se muestran datos de un espacio fantasma.
      desapilarHasta(profundidad() - 1);
      nodo = nodoActual();
      fresco = nodo ? await resolverNodoVigente(nodo) : null;
      if (!nodo || !fresco) {
        // Tampoco hay un nivel superior resoluble: se vuelve a la raíz.
        limpiarRuta();
        await renderNivelRaiz();
        transicionar();
        return;
      }
    }
    if (fresco) {
      // RESET DE SUB-ESPACIOS: los hijos y el sondeo arquitectónico se descartan
      // (se recalculan en el paso 2 desde el interior de ESTE nodo). Así un
      // espacio hermano nunca hereda las subdivisiones del espacio anterior.
      limpiarDerivados(fresco);
      fresco.celda = nodo.celda;
      reemplazarNodoActual(fresco);
    }
    const activo = nodoActual();
    if (!activo) return;

    // 2) INTERIOR JERÁRQUICO del nodo ACTIVO. Se resuelve ANTES de decidir los
    //    paneles porque la naturaleza de los hijos define si el nivel es un
    //    ESPACIO FINAL (sin sub-espacios arquitectónicos) o un nivel modelable.
    interiorActual = await cargarInteriorDeNodo(activo);
    reemplazarNodoActual({
      hijos: interiorActual.geometriaHijos,
      conDivisiones: interiorActual.piezas.length > 0,
      filas: interiorActual.filas,
      columnasPorFila: interiorActual.columnasPorFila,
      subEspaciosArquitectonicos: contarSubEspaciosArquitectonicos(interiorActual.piezas),
    });

    // 3) LEY 1 (Asimetría Rígida): la IZQUIERDA CONSERVA el mapa del NIVEL
    //    SUPERIOR con el seleccionado resaltado en naranja. NUNCA dibuja el
    //    interior del propio seleccionado → se mata el espejo entre cuadrantes.
    //    MODO INVENTARIO: no hay cuadrante izquierdo que pintar (nivel hoja sin
    //    sub-divisiones): se omite el ancla para no montar una cuadrícula de
    //    diseño 2D vacía.
    const ctx = contextoDeNivel();
    const paneles = panelesDe(ctx);
    const enModoInventario = paneles.derecho === 'contenidoFinal';
    if (!enModoInventario) {
      await pintarAncla(paneles.izquierdo, ctx.superior, nodoActual() ?? activo);
    }

    // 4) Paneles del nivel + física dual + resalte naranja del seleccionado.
    const actual = nodoActual() ?? activo;
    await pintarNivel(actual, interiorActual);
    transicionar();
    // 4-bis) LEY 1 · SIN PLANO DEL ACTIVO EN EL CUADRANTE IZQUIERDO: la izquierda
    //      es el CONTEXTO PADRE (habitación o contenedor superior) y el plano 2D
    //      del mueble activo vive ÚNICAMENTE en la columna central
    //      (`pintarNivel` → editorDivisionesPortales.ts). Dibujarlo también acá
    //      duplicaba el mismo plano en las dos columnas: prohibido reintroducirlo.
    if (!enModoInventario) resaltarSeleccionIzquierda(actual.id);
    // 4-ter) El Visor de Habitación (cuando oficia de ancla) destaca la silueta
    //     elegida en NARANJA. El cuadrante izquierdo NO pinta fichas de texto:
    //     es el MINIMAPA gráfico del nivel superior (ver transicionar).
    if (!enModoInventario && paneles.izquierdo === 'visorHabitacion') {
      window.dispatchEvent(new CustomEvent('estok:mueble-destacado', { detail: { id: actual.id } }));
    }
    // 4-quater) REGLA ESTRICTA ANTI-DUPLICACIÓN DE MAPAS 2D (obligatoria):
    //   · `contenidoAncla` → el plano del superior era el MISMO del activo, así
    //     que la izquierda monta el LISTADO de objetos y cajas (o queda limpia).
    //   · CONTROL FINAL → aunque ningún camino debería duplicar, se comparan los
    //     lienzos REALMENTE pintados en las dos columnas (`data-mapa-id`) y se
    //     retira de la izquierda cualquiera que repita el mapa del activo.
    if (!enModoInventario) aplicarAntiDuplicadoMapas(paneles.izquierdo, actual, interiorActual);
  } finally {
    refrescando = false;
  }
}

/**
 * REGLA ESTRICTA ANTI-DUPLICACIÓN: deja UNA sola copia del plano 2D en pantalla
 * (la del cuadrante activo) y, en su lugar, el listado de objetos y cajas del
 * espacio. Corre SIEMPRE después de la física de paneles, así que ve el DOM ya
 * montado de las dos columnas.
 */
function aplicarAntiDuplicadoMapas(
  izquierdo: PanelIzquierdo,
  actual: NodoPortal,
  interior: InteriorNodo | null,
): void {
  const hostListado = el(HOSTS.contenidoAncla);
  // Decisión de `panelesDe`: el padre coincide con el activo → sin cuadrícula.
  if (izquierdo === 'contenidoAncla') {
    const hayContenido = pintarPanelSecundario(hostListado, actual, interior);
    // Opción secundaria del pedido: sin objetos ni cajas, la columna queda
    // limpia y despejada (nada de planos repetidos ni cajas vacías).
    hostListado?.classList.toggle('hidden', !hayContenido);
    if (hayContenido) moverPanel(hostListado, slotIzq());
    return;
  }
  // CONTROL FINAL: retira de la izquierda cualquier lienzo que repita el activo.
  const duplicados = eliminarMapasDuplicados(slotIzq(), slotDer());
  if (!duplicados.length) return;
  const hayContenido = pintarPanelSecundario(hostListado, actual, interior);
  if (hayContenido && hostListado) {
    hostListado.classList.remove('hidden');
    moverPanel(hostListado, slotIzq());
    return;
  }
  // Sin objetos/cajas: se retira el host repetido para no dejar botones mudos.
  hostListado?.classList.add('hidden');
}


