// =============================================================================
// BANDEJA DE ELEMENTOS POR UBICAR (2 columnas + alcance dinámico)
// -----------------------------------------------------------------------------
// CUATRO HOSTS, una única lógica:
//
//   · ESCRITORIO (md:block) → panel VERTICAL flotante anclado al lateral derecho
//     de la pantalla de almacenamiento (`.bandeja-lateral`,
//     `md:w-96 h-full fixed right-0`). El contenedor principal de la página
//     reserva su espacio con `md:pr-96` y arranca con PADDING IZQUIERDO CERO, de
//     modo que el mapa interactivo se apoya contra el borde izquierdo y el panel
//     derecho nunca pisa el canvas.
//   · CELULARES (block md:hidden) → canasta al PIE DEL DOCUMENTO, en FLUJO
//     RELATIVO (`#bandejaSinUbicarMovil`, `.bandeja-movil`): el panel derecho
//     flotante se APAGA por completo y las DOS columnas se APILAN en vertical
//     (styles/portales-recursivos.css §1.c) conservando visibles los dos
//     checkboxes de alcance.
//   · CUADRANTE DERECHO DEL VISOR (Lote 31 · punto 2) → en el fin de cadena
//     «Espacio Único» (ambiente sin muebles internos) la canasta se INTEGRA al
//     cuadrante derecho del visor (`#canastaCuadranteContenido`, dentro de
//     `#contenidoPanelDerecho`) para mantener la consistencia con el lienzo
//     habitual. Es EL MISMO módulo con un host más: sin lógica ni estado
//     duplicado. La visibilidad la gobierna la clase `portales-canasta-cuadrante`
//     sobre <html> (lib/mapa/portales/portalesAlmacenamiento.ts).
//   · PANEL DERECHO DE UNA CAJA ABIERTA (`#bandejaCajaContenido`): los bultos
//     disponibles para arrastrar DENTRO de la caja inspeccionada.

//
// CONTENIDO · DOS COLUMNAS con un CHECKBOX DE ALCANCE en cada cabecera:
//   1 · 📦 Cajas y Muebles → «Mostrar todas las cajas».
//         · DESMARCADO (default): sólo cajas RAÍZ (`parent_contenedor IS NULL`),
//           listas para ubicar en un estante o una habitación. INCLUYE las que
//           están «En tránsito» (limbo del servidor o retenidas en el carrito
//           «📦 En tránsito», ver `bandejaTransitoLocal.ts`).
//         · MARCADO: todas las cajas y muebles del inventario, incluidas las que
//           YA están dentro de otra caja o mueble.
//   2 · 🧸 Objetos → «Mostrar todos los objetos».
//         · DESMARCADO (default): sólo objetos SUELTOS (`contenedor IS NULL`):
//           la cortadora de pasto, la escalera…
//         · MARCADO: todos los objetos, incluidos los guardados dentro de una
//           caja o un mueble.
//
// El reparto y el alcance los resuelve `bandejaColumnas.ts` (módulo puro) sobre
// el padrón que entrega PostgreSQL con `?bandeja=todos`; el render vive en
// `bandejaChipHtml.ts`. Acá sólo queda el estado (los dos checkboxes), el
// enlace de eventos y las mutaciones de Drag & Drop.

// Doble rol de Drag & Drop (idéntico para TODOS los chips, sueltos o anidados):
//   1. ORIGEN de arrastre: los chips van a los casilleros finos del Visor, a las
//      tarjetas del interior jerárquico o al bloque monolítico del «Espacio Único».
//   2. DROP ZONE de EXTRACCIÓN viva: soltar un elemento de un casillero acá lo
//      devuelve al estado «sin casillero» (PUT con coordenadas nulas).
// Persistencia multi-tenant estricta: JWT + header X-Estok-Id (getAuthHeaders).
// =============================================================================

import { getAuthHeaders, API_BASE_URL } from '../services/auth';
import { toast } from './mapaJerarquico';
// LATIDO ÚNICO DEL INVENTARIO: evento local + marca cross-tab (localStorage).
import { notificarObjetosCambiados } from './latidoInventario';
// Contrato ÚNICO del payload de arrastre: id REAL + tipo_entidad explícito.
import { publicarArrastre, leerEntidadArrastrada } from './arrastreEntidad';
import { cargarDatosBandeja } from './bandejaSinUbicarDatos';
import type { ContenedorBandeja, ObjetoBandeja } from './bandejaSinUbicarDatos';
// Render PURO de las dos columnas, de sus checkboxes y de los chips (módulo
// propio para sostener el límite de 400 líneas: incluye el rótulo «· En tránsito»).
import { columnasHtml } from './bandejaChipHtml';
import type { ClaveColumna, ColumnaBandeja } from './bandejaChipHtml';
// Reparto EXACTO de las dos columnas + alcance «solo sueltos ⇄ mostrar todos».
import { ALCANCE_POR_DEFECTO, construirColumnas } from './bandejaColumnas';
import type { AlcanceBandeja } from './bandejaColumnas';
// Reubicación de una caja existente: FUENTE ÚNICA de la mutación a «En Tránsito».
import { enviarCajaATransito } from './cajaReubicar';
// RECEPTOR «guardar dentro»: soltar un bulto SOBRE el chip de una caja lo
// guarda dentro de ella (recursivo), sin que el host lo interprete como
// extracción a «por ubicar».
import { enlazarChipsDestino } from './bandejaChipDestino';
// OVERLAY «EN TRÁNSITO» (UI optimista): un bulto retenido en el carrito se
// presenta como RAÍZ SUELTA en el limbo, así se lista en «Cajas sueltas» (padre
// nulo) y ADEMÁS en la tarjeta «📦 En tránsito» (`en_transito = true`). Además
// reconcilia el carrito contra el padrón: lo que ya fue reubicado por un Drop
// sale del carrito y se prohíbe en tránsito.
import { aplicarTransitoLocal } from './bandejaTransitoLocal';
// OVERLAY «GUARDADO DENTRO» (UI optimista): el Drop de una caja en una división,
// estante o compartimento declara el padre en el acto, así el filtro de «cajas
// sueltas» la saca de la columna sin esperar la respuesta del servidor.
import {
  aplicarAsignacionLocal,
  escucharAsignacion,
  olvidarAsignacionLocal,
} from './bandejaAsignacionLocal';

// LATIDO DEL CARRITO: repinta la canasta en el mismo instante en que el bulto
// entra o sale de «📦 En tránsito» (evento local + `storage` cross-tab + bfcache).
import { escucharTransito } from './transitoMudanza';

let contenedores: ContenedorBandeja[] = [];
let objetos: ObjetoBandeja[] = [];
/**
 * ALCANCE de cada columna (estado de los dos checkboxes). Se conserva entre
 * refrescos y es COMPARTIDO por todos los hosts: hay una sola canasta en
 * pantalla, sin lógica ni estado duplicado.
 */
let alcance: AlcanceBandeja = { ...ALCANCE_POR_DEFECTO };
/** Hosts activos: panel lateral, barra del pie, cuadrante del visor y caja. */
let hosts: HTMLElement[] = [];

// =============================================================================
// CARGA + RENDER DE LAS DOS COLUMNAS (en TODOS los hosts activos)
// =============================================================================

async function cargar(): Promise<void> {
  if (!hosts.length) return;
  try {
    // La consulta, la normalización y la purga viven en la capa de datos
    // (`bandejaSinUbicarDatos.ts`): PostgreSQL es la autoridad de la regla
    // (`?bandeja=todos` = cajas y muebles móviles, sueltos o anidados, más los
    // objetos con o sin caja; la arquitectura modelada queda purgada).
    const datos = await cargarDatosBandeja();
    contenedores = datos.contenedores;
    objetos = datos.objetos;
  } catch {
    contenedores = [];
    objetos = [];
  }
  render();
}

function render(): void {
  if (!hosts.length) return;
  // OVERLAY «EN TRÁNSITO»: los bultos retenidos en el carrito se presentan como
  // raíces sueltas del limbo (padre nulo) y se reconcilian contra el padrón: una
  // caja ya reubicada por un Drop se purga del carrito y se prohíbe en «En
  // tránsito». Se aplica sobre una COPIA en cada repintado, sin reconsultar la
  // API. Después se superpone la asignación optimista del último Drop
  // («GUARDADO DENTRO»): un bulto recién soltado YA salió del carrito, así que
  // si las dos anotaciones convivieran manda la asignación real.
  const datos = aplicarAsignacionLocal(aplicarTransitoLocal({ contenedores, objetos }));

  // REGLA DE ESTADO ÚNICA: «Cajas sueltas» = padre nulo (con o sin tránsito);
  // «📦 En tránsito» = en el carrito Y padre nulo. Una caja apartada se lista
  // en los DOS paneles a propósito.
  const columnas: ColumnaBandeja[] = construirColumnas(
    datos.contenedores,
    datos.objetos,
    alcance,
  );
  // El contador global cuenta BULTOS ÚNICOS visibles con el alcance vigente. Las
  // dos columnas son disjuntas, pero el Set mantiene el contador correcto ante
  // cualquier solapamiento futuro.
  const total = new Set(
    columnas.flatMap((col) => col.chips.map((chip) => `${chip.tipo}:${chip.id}`)),
  ).size;
  document.querySelectorAll<HTMLElement>('[data-contador-bandeja]').forEach((contador) => {
    contador.textContent = `${total}`;
  });
  // MISMO markup en TODOS los hosts: las dos columnas con sus checkboxes de
  // alcance. El apilado vertical en celulares lo resuelve el CSS
  // (styles/portales-recursivos.css §1.c), así que no hay una cara de render
  // distinta por dispositivo ni estado duplicado.
  const html = columnasHtml(columnas);
  for (const host of hosts) host.innerHTML = html;
  enlazar();
}

// =============================================================================
// CHECKBOXES DE ALCANCE («Mostrar todas las cajas» / «Mostrar todos los objetos»)
// =============================================================================

/**
 * CAMBIO DE ALCANCE DE UNA COLUMNA.
 *
 * El estado (`alcance`) es de módulo, así que el panel lateral, la canasta del
 * pie, el cuadrante del visor y el panel de la caja muestran SIEMPRE las mismas
 * columnas con el mismo alcance (una sola canasta en pantalla, sin lógica
 * duplicada). El repintado NO vuelve a consultar la API: el padrón completo ya
 * está en memoria (`?bandeja=todos`).
 */
function enlazarAlcance(): void {
  for (const host of hosts) {
    host.querySelectorAll<HTMLInputElement>('[data-bandeja-alcance]').forEach((check) => {
      check.addEventListener('change', () => {
        const clave = check.dataset.bandejaAlcance as ClaveColumna | undefined;
        if (clave !== 'cajas' && clave !== 'objetos') return;
        alcance = { ...alcance, [clave]: check.checked };
        render();
      });
    });
  }
}

// =============================================================================
// DRAG & DROP - ORIGEN (chips de la canasta hacia contenedores y casilleros)
// =============================================================================

/**
 * Guardia de arrastre: `dragstart` en un chip también dispara `click` al soltar.
 * Sin este flag, mover una caja hacia un casillero abriría su ficha y se perdería
 * el gesto.
 */
let arrastrandoChip = false;

function enlazar(): void {
  enlazarAlcance();
  // RECEPTORES de la canasta: los chips de cajas aceptan la suelta de otro
  // bulto para guardarlo DENTRO (se conectan antes que el host de extracción;
  // el chip corta la propagación de su propio drop).
  enlazarChipsDestino(hosts);
  for (const host of hosts) {
    host.querySelectorAll<HTMLElement>('[data-bandeja-dnd]').forEach((chip) => {
      chip.addEventListener('dragstart', (e) => {
        const de = e as DragEvent;
        const id = chip.dataset.bandejaDnd;
        const tipo = chip.dataset.bandejaTipo;
        if (!id || !tipo) {
          de.preventDefault();
          return;
        }
        arrastrandoChip = true;
        // PAYLOAD EXPLÍCITO: el chip viaja con SU id real y su `tipo_entidad`.
        // La canasta sólo lista CAJAS, MUEBLES y OBJETOS del inventario (la
        // arquitectura modelada queda purgada), así que el contenedor siempre es
        // un bulto móvil ('caja'), nunca una división del espacio.
        publicarArrastre(de, {
          id,
          tipoEntidad: tipo === 'contenedor' ? 'caja' : 'objeto',
          origen: 'bandeja',
        });
        chip.classList.add('bandeja-chip-arrastrando');
      });
      chip.addEventListener('dragend', () => {
        chip.classList.remove('bandeja-chip-arrastrando');
        // El `click` sintético del final del arrastre llega antes que este
        // temporizador: así el gesto de arrastre nunca abre la ficha.
        window.setTimeout(() => {
          arrastrandoChip = false;
        }, 0);
      });
      // CLIC / ENTER: abre la ficha de detalle del bulto. Los chips son
      // `role="link" tabindex="0"` (ver bandejaChipHtml.ts), así que también
      // responden al teclado como cualquier enlace de la app.
      const abrirFicha = (): void => {
        const destino = chip.dataset.bandejaAbrir || '';
        if (destino) window.location.href = destino;
      };
      chip.addEventListener('click', (ev) => {
        if (arrastrandoChip) {
          ev.preventDefault();
          return;
        }
        abrirFicha();
      });
      chip.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        ev.preventDefault();
        abrirFicha();
      });
    });
  }
}

// =============================================================================
// DRAG & DROP - DROP ZONE DE EXTRACCIÓN VIVA (en TODOS los hosts)
// Soltar sobre la canasta un elemento que vive en un casillero lo devuelve al
// estado «sin casillero» para volver a ubicarlo. Las CAJAS viajan al limbo
// «En Tránsito» (misma regla que el ex-botón del panel, delegada al backend),
// de modo que entran SIEMPRE al grupo «Cajas sueltas» y se pueden reubicar
// arrastrándolas: el modelo híbrido unificado no necesita ninguna acción extra.
// =============================================================================

/**
 * Soltar una CAJA sobre la canasta la deja en «En Tránsito» (limbo de mudanza
 * del Estok activo).
 *
 * La mutación vive en lib/cajaReubicar.ts (`enviarCajaATransito`), fuente ÚNICA
 * compartida con el selector «📍 Mover caja a…»: acá sólo se decide el toast.
 */
async function extraerContenedor(id: string): Promise<void> {
  const res = await enviarCajaATransito(id);
  toast(res.ok ? res.mensaje : `❌ ${res.mensaje}`);
}

async function extraerObjeto(id: string): Promise<void> {
  try {
    const res = await fetch(`${API_BASE_URL}/objetos/${id}/`, {
      method: 'PUT',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ contenedor: null, parent_grid_row: null, parent_grid_col: null }),
    });
    if (res.status === 401) {
      window.location.href = '/login';
      return;
    }
    if (res.ok) {
      toast('🧺 Objeto extraído a la bandeja de «por ubicar».');
      // ROLLBACK de la UI optimista: el objeto vuelve a estar suelto, así que se
      // borra cualquier anotación de «guardado dentro» que todavía estuviera
      // vigente y la columna de objetos lo vuelve a listar.
      olvidarAsignacionLocal({ id, tipoEntidad: 'objeto' });
      window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
      // Refresco del inventario en las demás pantallas (/objetos, tarjetas).
      // Única puerta del latido: evento local + marca cross-tab.
      notificarObjetosCambiados({ id });
    } else {
      const err = await res.json().catch(() => ({}));
      toast('❌ ' + (err?.detail || err?.error || 'No se pudo extraer el objeto.'));
    }
  } catch {
    toast('❌ Error de conexión al extraer el objeto.');
  }
}

function enlazarExtraccion(): void {
  for (const host of hosts) {
    host.addEventListener('dragover', (e) => {
      const de = e as DragEvent;
      e.preventDefault();
      if (de.dataTransfer) de.dataTransfer.dropEffect = 'move';
      host.classList.add('bandeja-drop-activo');
    });
    host.addEventListener('dragleave', (e) => {
      if (e.target === host) host.classList.remove('bandeja-drop-activo');
    });
    host.addEventListener('drop', (e) => {
      const de = e as DragEvent;
      e.preventDefault();
      host.classList.remove('bandeja-drop-activo');
      // Ignorar un chip que se soltó de nuevo sobre la propia canasta.
      if (de.dataTransfer?.getData('application/x-estok-origen') === 'bandeja') return;
      // El payload se lee por el contrato único (tipo_entidad + id real).
      const entidad = leerEntidadArrastrada(de);
      if (!entidad) return;
      if (entidad.tipoEntidad === 'objeto') void extraerObjeto(entidad.id);
      else void extraerContenedor(entidad.id);
    });
  }
}

// =============================================================================
// ENTRADA (responsive híbrido dual: panel lateral ⇄ barra inferior)
// =============================================================================

/**
 * REFRESCO PÚBLICO DE LA CANASTA (Lote 29): ÚNICA puerta de entrada para que otra
 * pantalla pida repintar la bandeja SIN depender del latido global
 * `estok:espacios-cambiados` (que además re-dispara el motor de portales). La usa
 * el orquestador al abrir un «Espacio Único» (fin de cadena), donde la canasta es
 * la fuente del arrastre hacia la grilla directa de objetos.
 */
export function refrescarBandeja(): void {
  void cargar();
}

export function initBandeja(opts: {
  contenedor?: HTMLElement | null;
  /** Host de la barra horizontal inferior (celulares). */
  contenedorMovil?: HTMLElement | null;
  /**
   * Host del CUADRANTE DERECHO del visor (Lote 31 · punto 2): la canasta se
   * integra ahí cuando el nodo activo es un «Espacio Único» (sin muebles
   * internos). Mismo módulo, un host más: la regla de recuperabilidad sigue
   * teniendo UNA sola autoridad (PostgreSQL + `?bandeja=todos`).
   */
  contenedorCuadrante?: HTMLElement | null;
  /**
   * Host del PANEL DERECHO cuando el nodo activo es una CAJA / CONTENEDOR:
   * la bandeja de objetos disponibles para arrastrar DENTRO de la caja abierta.
   * El motor de portales lo enciende/apaga; la lógica es exactamente la misma.
   */
  contenedorCaja?: HTMLElement | null;
}): void {
  hosts = [
    opts.contenedor,
    opts.contenedorMovil,
    opts.contenedorCuadrante,
    opts.contenedorCaja,
  ].filter((h): h is HTMLElement => Boolean(h));
  if (!hosts.length) return;
  // Una sola vía de refresco: el latido global y el llamado explícito comparten
  // exactamente la misma puerta pública.
  window.addEventListener('estok:espacios-cambiados', refrescarBandeja);
  // REFRESCO POR MUTACIÓN DE OBJETOS: el alta/edición/borrado de un objeto
  // emite `estok:objetos-cambiados`. La canasta lateral re-consulta PostgreSQL
  // para que el chip del objeto aparezca (o desaparezca) al instante, sin F5 ni
  // tener que forzar el cambio a «Espacio Único».
  window.addEventListener('estok:objetos-cambiados', refrescarBandeja);
  // REACTIVIDAD INMEDIATA DEL CARRITO «📦 En tránsito»: cuando un bulto entra o
  // sale del carrito, la canasta se repinta al instante (sin F5 ni consulta
  // extra) con el overlay de `bandejaTransitoLocal.ts`. Así la caja recién
  // apartada aparece YA en «Cajas sueltas» (padre nulo) y la recién asignada a un
  // estante sale de la columna sin esperar al servidor.
  escucharTransito(render);
  // REACTIVIDAD INMEDIATA DEL DROP: soltar una caja/mueble dentro de una
  // división, estante o compartimento anota su `parent_contenedor` en el overlay
  // (`bandejaAsignacionLocal.ts`) y repinta las columnas en el acto. Con el
  // checkbox «Mostrar todas las cajas» DESMARCADO la caja sale de «Cajas
  // sueltas» sin esperar al servidor; si se marca, vuelve a listarse como parte
  // del inventario general (el overlay sólo declara el padre, no oculta nada).
  escucharAsignacion(render);
  enlazarExtraccion();
  void cargar();
}


