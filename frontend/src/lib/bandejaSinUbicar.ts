// =============================================================================
// BANDEJA DE ELEMENTOS POR UBICAR (responsive híbrido dual Web ⇄ Móvil)
// -----------------------------------------------------------------------------
// TRES HOSTS, una única lógica:
//
//   · ESCRITORIO (md:block) → panel VERTICAL flotante anclado al lateral derecho
//     de la pantalla de almacenamiento (`.bandeja-lateral`,
//     `md:w-80 h-full fixed right-0`). El contenedor principal de la página
//     reserva su espacio con `md:pr-80` y arranca con PADDING IZQUIERDO CERO, de
//     modo que el mapa interactivo se apoya contra el borde izquierdo y el panel
//     derecho nunca pisa el canvas.
//   · CELULARES (block md:hidden) → ACORDEÓN VERTICAL al PIE DEL DOCUMENTO, en
//     FLUJO RELATIVO (`#bandejaSinUbicarMovil`, `.bandeja-movil`): el panel
//     derecho flotante se APAGA por completo y la canasta ocupa su lugar en la
//     página, así que al desplegar una categoría EMPUJA el contenido en vez de
//     taparlo (ver styles/portales-recursivos.css §1).
//   · CUADRANTE DERECHO DEL VISOR (Lote 31 · punto 2) → en el fin de cadena
//     «Espacio Único» (ambiente sin muebles internos) la canasta se INTEGRA al
//     cuadrante derecho del visor (`#canastaCuadranteContenido`, dentro de
//     `#contenidoPanelDerecho`) para mantener la consistencia con el lienzo
//     habitual. Es EL MISMO módulo con un host más: sin lógica ni estado
//     duplicado. La visibilidad la gobierna la clase `portales-canasta-cuadrante`
//     sobre <html> (lib/mapa/portales/portalesAlmacenamiento.ts).
//
// CONTENIDO · TRES SECCIONES con filtros EXACTOS (sólo una visible a la vez):
//   1 · Objetos a Reubicar → `contenedor_id IS NULL` Y con ubicación: el objeto
//                            está en la habitación/espacio (cortadora de pasto,
//                            escalera…), fuera de todo mueble o caja.
//   2 · Objetos Sueltos    → `contenedor_id IS NULL` Y `ubicacion_id IS NULL`.
//   3 · Cajas Sueltas      → cajas/contenedores (incluidos los Objetos-caja) con
//                            `parent_contenedor IS NULL`: no están metidas
//                            dentro de otra caja ni de un mueble.
// Las tres secciones son DISJUNTAS y el reparto lo hace `construirPestanas()`
// re-verificando en el cliente el payload de PostgreSQL.
//
// FILTRADO DE «OBJETOS»: un objeto que pertenece a un CONTENEDOR
// (`contenedor_id IS NOT NULL`) NUNCA se lista como suelto: su ubicación física
// depende EXCLUSIVAMENTE de la caja que lo aloja, así que el bulto recuperable
// es el chip de SU CONTENEDOR. Evita el doble listado «caja + cada uno de sus
// objetos» que ensuciaba la barra flotante.
//
// FILTRO SECUNDARIO ELIMINADO (objetos): la versión anterior sólo listaba los
// objetos «en tránsito o sin ubicación», de modo que un objeto suelto DENTRO de
// una habitación —la cortadora de pasto, la escalera— no aparecía en NINGUNA
// pestaña. Hoy la única condición espacial es NO tener contenedor.
//
// REGLA DE LAS CAJAS (una sola autoridad: PostgreSQL). La canasta lista TODAS
// las cajas móviles RAÍZ del Estok activo —sin contenedor padre—, estén en una
// habitación o en el limbo de mudanza. Se retiraron los canales secundarios
// (`declarado_movible`, `en_transito_interno`, rótulo «Caja…») que ocultaban
// cajas reales creadas por el alta rápida. La resuelve `?bandeja=true` en el
// servidor (viewsets/organizacion/filtros_bandeja.py y
// viewsets/objetos/base.py).
//
// PURGA DE ARQUITECTURA FIJA: la canasta NUNCA lista la arquitectura clavada en
// el plano —habitaciones, «Espacios», estanterías y muebles con coordenadas
// propias (`ui_left`/`ui_top`/`ui_height` fuera del origen)—. El servidor la
// descarta por geometría y el cliente la re-verifica con
// `esBultoMovibleDeBandeja` (defensa en profundidad).
//
// Doble rol de Drag & Drop:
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
// ACORDEÓN DE LA BARRA DE CELULARES: estado plegado + foco suave al desplegar
// (módulo propio para sostener el límite de 400 líneas; ver el archivo).
import {
  abrirAcordeon,
  alternarAcordeon,
  enfocarDesplegado,
  esHostAcordeon,
  estaPlegado,
} from './bandejaAcordeonMovil';
import { cargarDatosBandeja } from './bandejaSinUbicarDatos';
import type { ContenedorBandeja, ObjetoBandeja } from './bandejaSinUbicarDatos';
// Render PURO de las tres secciones, de los chips y del panel activo (módulo
// propio para sostener el límite de 400 líneas: incluye el rótulo «· En tránsito»).
// `acordeonHtml` es la cara de CELULARES: filas plegables con la lista desplegada
// hacia abajo (sin scroll horizontal).
import { acordeonHtml, grupoHtml, pestanasHtml } from './bandejaChipHtml';
import type { GrupoChips } from './bandejaChipHtml';
// Filtros EXACTOS de las tres secciones (módulo puro, sin DOM ni fetch).
import { construirPestanas } from './bandejaPestanas';
// Reubicación de una caja existente: FUENTE ÚNICA de la mutación a «En Tránsito».
import { enviarCajaATransito } from './cajaReubicar';

let contenedores: ContenedorBandeja[] = [];
let objetos: ObjetoBandeja[] = [];
/** Sección activa (clave de `construirPestanas`). Se conserva entre refrescos. */
let pestanaActiva = 'objetos-reubicar';
/** Hosts activos: panel lateral (escritorio) y barra inferior (celular). */
let hosts: HTMLElement[] = [];

// =============================================================================
// CARGA + RENDER DE LAS TRES SECCIONES (en TODOS los hosts activos)
// =============================================================================

async function cargar(): Promise<void> {
  if (!hosts.length) return;
  try {
    // La consulta, la normalización y la purga viven en la capa de datos
    // (`bandejaSinUbicarDatos.ts`): PostgreSQL es la autoridad de la regla
    // (cajas móviles RAÍZ sin contenedor padre + objetos y Objetos-caja sin
    // contenedor ni objeto padre, ver `?bandeja=true`).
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
  const grupos: GrupoChips[] = construirPestanas(contenedores, objetos);
  // El contador global cuenta BULTOS ÚNICOS. Las tres secciones son disjuntas,
  // pero el Set mantiene el contador correcto ante cualquier solapamiento futuro.
  const total = new Set(
    grupos.flatMap((g) => g.chips.map((chip) => `${chip.tipo}:${chip.id}`)),
  ).size;
  document.querySelectorAll<HTMLElement>('[data-contador-bandeja]').forEach((contador) => {
    contador.textContent = `${total}`;
  });
  // Sólo se pinta la pestaña activa. DOS CARAS del MISMO contenido:
  //   · ESCRITORIO → solapas 2×2 + panel de la categoría activa.
  //   · CELULARES  → acordeón vertical de filas plegables (la categoría abierta
  //                  despliega su lista hacia abajo; plegada no ocupa espacio).
  const activo = grupos.find((g) => g.clave === pestanaActiva) ?? grupos[0];
  for (const host of hosts) {
    const acordeon = esHostAcordeon(host);
    if (acordeon) {
      host.innerHTML = acordeonHtml(grupos, activo.clave, estaPlegado());
      continue;
    }
    host.innerHTML = pestanasHtml(grupos, activo.clave) + grupoHtml(activo);
  }
  enlazar();
}

// =============================================================================
// ACORDEÓN DE LA BARRA DE CELULARES (pestaña desplegada ⇄ plegada)
// El estado plegado, la detección del host y el foco suave viven en
// lib/bandejaAcordeonMovil.ts; acá sólo se enlaza el clic de cada fila.
// =============================================================================

/**
 * CAMBIO DE PESTAÑA / FILA DEL ACORDEÓN.
 *
 * Cada solapa re-renderiza la canasta con su filtro. El estado (`pestanaActiva`)
 * es de módulo, así que el panel lateral, la barra inferior del celular y el
 * cuadrante del visor muestran SIEMPRE la misma pestaña (una sola canasta en
 * pantalla, sin lógica duplicada).
 *
 * ACORDEÓN (sólo el host de celulares): tocar la fila ya abierta la PLIEGA
 * (flecha ▸) y volver a tocarla la despliega (flecha ▾).
 */
function enlazarPestanas(): void {
  for (const host of hosts) {
    const acordeon = esHostAcordeon(host);
    host.querySelectorAll<HTMLElement>('[data-bandeja-pestana]').forEach((solapa) => {
      solapa.addEventListener('click', () => {
        const clave = solapa.dataset.bandejaPestana || '';
        if (!clave) return;
        if (clave !== pestanaActiva) {
          pestanaActiva = clave;
          abrirAcordeon();
        } else if (acordeon) {
          alternarAcordeon();
        } else {
          return;
        }
        render();
        if (acordeon && !estaPlegado()) enfocarDesplegado(host);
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
  enlazarPestanas();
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
        // La canasta sólo lista CAJAS y OBJETOS, así que el contenedor siempre es
        // un bulto móvil ('caja'), nunca arquitectura del espacio.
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
   * teniendo UNA sola autoridad (PostgreSQL + `?bandeja=true`).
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
  enlazarExtraccion();
  void cargar();
}


