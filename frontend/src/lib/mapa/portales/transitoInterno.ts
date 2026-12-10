// =============================================================================
// «EN TRÁNSITO INTERNO» NATIVO · SERVICIO DE RECEPCIÓN DEL DRAG & DROP
// -----------------------------------------------------------------------------
// Conecta el Drop de la canasta lateral con la figura PREEXISTENTE del sistema:
// cuando el operador suelta un bulto sobre un contenedor que TIENE divisiones
// internas sin elegir un estante/celda fina, el backend deriva el flag
// `en_transito_interno = True` (inventario/services/transito_interno.py →
// esta_en_transito_interno, invocado desde los serializers de Contenedor y de
// Objeto). El frontend NO reimplementa esa regla: sólo envía la relación
// jerárquica (`parent_contenedor` / `contenedor`) con coordenadas nulas y deja
// que la figura canónica del tránsito decida.
//
// Si el contenedor destino es «Espacio Único», el backend NUNCA lo considera
// anfitrión con divisiones: el elemento queda guardado de forma DIRECTA.
//
// Auth centralizada: getAuthHeaders()/API_BASE_URL de src/services/auth.
// =============================================================================

import { getAuthHeaders, API_BASE_URL } from '../../../services/auth';
import { toast } from '../../mapaJerarquico';
// Contrato ÚNICO del payload de arrastre (id real + tipo_entidad explícito).
import { leerEntidadArrastrada } from '../../arrastreEntidad';
// LATIDO ÚNICO DEL INVENTARIO: evento local + marca cross-tab (localStorage).
import { notificarObjetosCambiados } from '../../latidoInventario';
// UI OPTIMISTA DE LA CANASTA: al guardar un bulto DENTRO de un contenedor se
// anota su padre y la canasta repinta en el acto (rollback si el PUT falla).
import {
  olvidarAsignacionLocal,
  registrarAsignacionLocal,
} from '../../bandejaAsignacionLocal';

/** Naturaleza del elemento arrastrado (recurso de persistencia). */
export type TipoCarga = 'contenedor' | 'objeto';

/** Carga arrastrada ya resuelta (MIME explícito o histórico). */
export interface CargaArrastrada {
  tipo: TipoCarga;
  id: string;
}

/** Destino del Drop dentro de un contenedor PADRE. */
export interface DestinoDrop {
  /** UUID del contenedor que recibe al elemento (su anfitrión / «espacio_id»). */
  contenedorId: string;
  /** Nombre legible (sólo para los avisos en pantalla). */
  nombre: string;
  /** El destino tiene divisiones internas propias. */
  tieneDivisiones: boolean;
  /** Celda fina elegida (F·C). `null` = a ciegas → «En Tránsito Interno». */
  fila?: number | null;
  col?: number | null;
  /**
   * CONFIRMACIÓN EXPLÍCITA DE UBICACIÓN: `false` declara que el operador ya
   * asignó el elemento a ESE espacio del lienzo, así que el PUT viaja con
   * `en_transito_interno = False` y la pieza sale del limbo «En Tránsito» en la
   * misma transacción (el backend respeta el False explícito, ver
   * inventario/api/serializers/organizacion.py → _resolver_transito_interno).
   * `undefined` conserva la heurística histórica del Drop (a ciegas → tránsito).
   */
  enTransito?: boolean | null;
}

/**
 * Lee la carga arrastrada del payload del sistema (null si no hay nada).
 *
 * Prioriza el contrato EXPLÍCITO (`application/x-estok-entidad`, con
 * `tipo_entidad` + id real) y cae a los MIME históricos. Así un gesto que nace
 * en una caja anidada dentro de la tarjeta de un estante nunca se interpreta con
 * el id del contenedor padre.
 */
export function leerCargaArrastrada(de: DragEvent): CargaArrastrada | null {
  const entidad = leerEntidadArrastrada(de);
  if (!entidad) return null;
  return { tipo: entidad.tipoEntidad === 'objeto' ? 'objeto' : 'contenedor', id: entidad.id };
}

/** PUT multi-tenant con manejo de sesión y mensaje de error unificado. */
async function pedirPut(
  recurso: 'contenedores' | 'objetos',
  id: string,
  cuerpo: Record<string, unknown>,
): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE_URL}/${recurso}/${id}/`, {
      method: 'PUT',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
    if (res.status === 401) {
      window.location.href = '/login';
      return false;
    }
    if (res.ok) return true;
    const err = await res.json().catch(() => ({}));
    toast('❌ ' + (err?.detail || err?.error || 'No se pudo guardar el elemento.'));
    return false;
  } catch {
    toast('❌ Error de conexión al guardar el elemento.');
    return false;
  }
}

/**
 * Guarda un elemento DENTRO de un contenedor padre.
 *
 *   · Con celda fina (F·C) → ubicación exacta.
 *   · Sin celda fina y con divisiones → anfitrión con divisiones: el backend
 *     marca «En Tránsito Interno» (queda dentro del mueble, pendiente de
 *     estante definitivo).
 *   · Destino «Espacio Único» → guardado DIRECTO (nunca tránsito).
 *   · `enTransito: false` (Drop sobre una tarjeta/espacio del lienzo) → el PUT
 *     declara `en_transito_interno = False`: la pieza queda ASIGNADA a ese
 *     espacio y abandona el limbo «En Tránsito» en la misma transacción.
 */
export async function guardarEnContenedor(
  carga: CargaArrastrada,
  destino: DestinoDrop,
): Promise<boolean> {
  const fila = destino.fila ?? null;
  const col = destino.col ?? null;
  const aCiegas = destino.tieneDivisiones && fila == null && col == null;
  // CONFIRMACIÓN EXPLÍCITA DE UBICACIÓN: sólo la declara el Drop sobre un
  // espacio real del lienzo (`enTransito === false`). Los demás orígenes
  // (casillero fino, drop a ciegas) conservan la heurística del backend.
  const asignado = destino.enTransito === false;
  const cuerpo =
    carga.tipo === 'contenedor'
      ? {
          // «espacio_id» real: la FK auto-referencial del contenedor anfitrión.
          parent_contenedor: destino.contenedorId,
          parent_grid_row: fila,
          parent_grid_col: col,
          // El backend hereda la habitación del padre y respeta este False
          // explícito (inventario/api/serializers/organizacion.py).
          ...(destino.enTransito === undefined || destino.enTransito === null
            ? {}
            : { en_transito_interno: destino.enTransito }),
        }
      : {
          contenedor: destino.contenedorId,
          parent_grid_row: fila,
          parent_grid_col: col,
          // MISMO CONTRATO QUE LA CAJA (ObjetoSerializer.validate): con
          // `enTransito === false` el objeto queda ASIGNADO y abandona el limbo
          // "En Transito" en la misma transaccion (nunca en dos lugares).
          ...(destino.enTransito === undefined || destino.enTransito === null
            ? {}
            : { en_transito_interno: destino.enTransito }),
        };
  const recurso = carga.tipo === 'contenedor' ? 'contenedores' : 'objetos';
  // UI OPTIMISTA: el bulto ya está declarado DENTRO del contenedor receptor, así
  // que la canasta lo saca de las columnas de «sueltos» en el acto. Se revierte
  // si el PUT no confirma (el padrón del servidor es la autoridad).
  const tipoEntidad = carga.tipo === 'contenedor' ? 'caja' : 'objeto';
  registrarAsignacionLocal({ id: carga.id, tipoEntidad, destinoId: destino.contenedorId });
  const ok = await pedirPut(recurso, carga.id, cuerpo);
  if (!ok) {
    olvidarAsignacionLocal({ id: carga.id, tipoEntidad });
    return false;
  }
  if (asignado) {
    toast(`✅ «${destino.nombre}» quedó asignado: ubicación confirmada en el mapa.`);
  } else if (aCiegas) {
    toast(
      `🔴 En tránsito interno: el elemento ya está dentro de «${destino.nombre}», pendiente de estante fino.`,
    );
  } else {
    toast(`✅ Guardado en «${destino.nombre}».`);
  }
  window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
  // LATIDO DE INVENTARIO: la ficha de la caja, su badge de conteo, la canasta y
  // las tarjetas de /objetos se refrescan sin F5 tras soltar el bulto.
  notificarObjetosCambiados({ id: carga.id });
  return true;
}

/**
 * Cuerpo del PUT que reasigna el bulto a una HABITACIÓN (FK `ubicacion`).
 *
 * Es el MISMO contrato para el «drop sobre la habitación» del nivel terminal y
 * para el DROP INTER-CUADRANTES (arrastrar desde la derecha y soltar sobre la
 * silueta de otro cuarto del plano izquierdo): ubicación destino, sin contenedor
 * padre y sin celda fina.
 */
function cuerpoAUbicacion(
  carga: CargaArrastrada,
  ubicacionId: string,
): Record<string, unknown> {
  return carga.tipo === 'contenedor'
    ? { ubicacion: ubicacionId, parent_contenedor: null, parent_grid_row: null, parent_grid_col: null }
    : { ubicacion: ubicacionId, contenedor: null, parent_grid_row: null, parent_grid_col: null };
}

/**
 * Guarda un elemento en una HABITACIÓN de forma general (sin celda fina):
 * queda localizado físicamente en el cuarto, esperando asignación de espacio.
 */
export async function guardarEnUbicacion(
  carga: CargaArrastrada,
  ubicacionId: string,
  nombre: string,
): Promise<boolean> {
  const recurso = carga.tipo === 'contenedor' ? 'contenedores' : 'objetos';
  const ok = await pedirPut(recurso, carga.id, cuerpoAUbicacion(carga, ubicacionId));
  if (!ok) return false;
  toast(`✅ Guardado en «${nombre}» sin celda fina (pendiente de ubicación detallada).`);
  window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
  notificarObjetosCambiados({ id: carga.id });
  return true;
}

/**
 * DROP INTER-CUADRANTES (derecha → izquierda): REUBICA el objeto/caja arrastrado
 * en la HABITACIÓN receptora del plano del nivel superior.
 *
 * Persiste exactamente la misma relación que `guardarEnUbicacion` (PUT con
 * `ubicacion = espacio_id` de la habitación y sin contenedor padre) y emite el
 * latido global para que el tablero, los visores y la canasta se repinten en el
 * acto, sin F5.
 */
export async function reubicarEnUbicacion(
  carga: CargaArrastrada,
  ubicacionId: string,
  nombre: string,
): Promise<boolean> {
  const recurso = carga.tipo === 'contenedor' ? 'contenedores' : 'objetos';
  const ok = await pedirPut(recurso, carga.id, cuerpoAUbicacion(carga, ubicacionId));
  if (!ok) return false;
  const sujeto = carga.tipo === 'contenedor' ? 'Caja reubicada a' : 'Objeto reubicado a';
  toast(`✅ ${sujeto} «${nombre}»`);
  window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
  notificarObjetosCambiados({ id: carga.id });
  return true;
}

/** Destino del Drop a ciegas sobre el host activo del panel izquierdo. */
export interface DestinoCiego {
  tipo: 'contenedor' | 'ubicacion';
  id: string;
  nombre: string;
  tieneDivisiones: boolean;
}

/**
 * DROP A CIEGAS: conecta un host para que acepte la suelta de un chip sobre el
 * contenedor/cuarto activo cuando ningún casillero fino la capturó. El handler
 * de `drop` sólo actúa si NADIE previo llamó `preventDefault()` en ese mismo
 * evento (los casilleros finos de los visores sí lo hacen), de modo que jamás se
 * duplica una asignación.
 */
export function conectarDropCiego(
  host: HTMLElement,
  obtenerDestino: () => DestinoCiego | null,
): void {
  host.addEventListener('dragover', (e) => {
    const de = e as DragEvent;
    if (de.defaultPrevented) return;
    if (!obtenerDestino()) return;
    e.preventDefault();
    if (de.dataTransfer) de.dataTransfer.dropEffect = 'move';
    host.classList.add('portales-drop-activo');
  });
  host.addEventListener('dragleave', (e) => {
    if (e.target === host) host.classList.remove('portales-drop-activo');
  });
  host.addEventListener('drop', (e) => {
    const de = e as DragEvent;
    host.classList.remove('portales-drop-activo');
    // Un casillero fino ya procesó la suelta: no se duplica.
    if (de.defaultPrevented) return;
    const destino = obtenerDestino();
    if (!destino) return;
    const carga = leerCargaArrastrada(de);
    if (!carga) return;
    e.preventDefault();
    if (destino.tipo === 'ubicacion') {
      void guardarEnUbicacion(carga, destino.id, destino.nombre);
      return;
    }
    void guardarEnContenedor(carga, {
      contenedorId: destino.id,
      nombre: destino.nombre,
      tieneDivisiones: destino.tieneDivisiones,
      fila: null,
      col: null,
    });
  });
}

