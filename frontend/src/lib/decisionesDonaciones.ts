// =============================================================================
// DONACIONES · trazabilidad del destino y despacho (pestaña Decisiones)
// -----------------------------------------------------------------------------
// Módulo ÚNICO de la decisión `donar`: lo consumen el bloque «🎁 Con decisión
// de Donar» del tablero (lib/decisionesGrupos.ts), el historial de donaciones
// (lib/historicoDecisiones.ts) y el veredicto de la tarjeta
// (lib/decisionesBotonera.ts). Así el badge y el detalle del destino NO se
// duplican en cada consumidor.
//
// Datos del destino: los envía el backend con la MISMA fuente que el modal de
// donación (services/donacion_service.payload_donacion):
//   · usuario_donacion_nombre → destino «👤 Usuario registrado» (transferencia)
//   · destinatario_donacion   → destino «📦 Tercero / Externe»
//   · modo_envio / direccion_donacion / email_donacion
//   · donacion_despachada     → el Administrador Físico ya registró la entrega
//
// Auth 100% centralizada en services/auth (getAuthHeaders).
// =============================================================================

import { getAuthHeaders, API_BASE_URL } from '../services/auth';
import { escapeHtml as escapar } from './escapeHtml';
import { puedeAdministrarFisico } from './descarteGracia';
import { tarjetaObjetoHtml } from './decisionesTarjeta';
import type { ObjetoDecision } from './decisionesTarjeta';
// MODAL DE DONACIÓN: markup + POST del destino (usuario / tercero-externe).
import { abrirModalDonacion } from '../components/objetos/ModalDonacion';
import type { ResultadoDonacion } from '../components/objetos/ModalDonacion';

/**
 * ¿El objeto tiene la decisión de donar?
 * Acepta cualquier registro con `owner_action` (tarjeta, fila del histórico).
 */
export function esDonacion(obj: { owner_action?: string | null } | null | undefined): boolean {
  return obj?.owner_action === 'donar';
}

/** Campos mínimos del destino de una donación (tarjeta o fila del histórico). */
export interface DestinoDonacion {
  usuario_donacion?: string | null;
  usuario_donacion_nombre?: string | null;
  destinatario_donacion?: string;
}

/** Badge distintivo de la decisión Donar (verde/rosa) para tarjetas y chips. */
export function badgeDonacionHtml(): string {
  return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full '
    + 'bg-pink-100 text-pink-800 text-[11px] font-bold">🎁 Donar</span>';
}

/** Fecha corta es-AR (dd/mm/aaaa) de un ISO 8601 del backend. */
function fechaCorta(iso: string | null | undefined): string {
  if (!iso) return '';
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return '';
  return fecha.toLocaleDateString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

/** Nombre del destinatario registrado o externo ('' si no hay dato). */
export function destinatarioDonacion(obj: DestinoDonacion): string {
  return (obj.usuario_donacion_nombre || obj.destinatario_donacion || '').trim();
}

/**
 * Pie de la tarjeta con el DESTINO completo de la donación.
 * Devuelve '' cuando el objeto no fue donado.
 */
export function pieDonacionHtml(obj: ObjetoDecision): string {
  if (!esDonacion(obj)) return '';

  const destinatario = destinatarioDonacion(obj);
  const registrado = Boolean(obj.usuario_donacion || obj.usuario_donacion_nombre);
  const modo = (obj.modo_envio_label || '').trim();
  const direccion = (obj.direccion_donacion || '').trim();
  const email = (obj.email_donacion || '').trim();

  const filas = [
    destinatario
      ? `${registrado ? '👤' : '📦'} ${escapar(destinatario)}`
      : '📦 Destinatario sin especificar',
    modo ? `🚚 ${escapar(modo)}` : '',
    direccion ? `📍 ${escapar(direccion)}` : '',
    email ? `✉️ ${escapar(email)}` : '',
  ]
    .filter(Boolean)
    .map((fila) => `<span class="block">${fila}</span>`)
    .join('');

  const despachada = Boolean(obj.donacion_despachada);
  const estado = despachada
    ? `✅ Entrega despachada${obj.despachado_en ? ` · ${fechaCorta(obj.despachado_en)}` : ''}`
    : '🎁 Pendiente de despacho';

  return `
    <div class="bg-pink-50 border border-pink-200 rounded-lg p-2 text-[11px] text-pink-900 font-semibold flex flex-col gap-0.5">
      ${badgeDonacionHtml()}
      ${filas}
      <span class="${despachada ? 'text-emerald-700' : 'text-pink-700'}">${estado}</span>
    </div>`;
}

/**
 * Acciones de la tarjeta de una donación.
 * El despacho de la entrega es exclusivo del Administrador Físico del Estok
 * (el backend responde 403 si no lo es).
 */
export function accionesDonacionHtml(
  obj: ObjetoDecision,
  puedeDespachar: boolean,
): string {
  if (obj.donacion_despachada) {
    return `
      <span class="inline-flex items-center justify-center gap-1 px-2 py-2 text-xs font-semibold text-emerald-800 bg-emerald-100 rounded-lg">
        ✅ Entrega despachada
      </span>`;
  }
  if (!puedeDespachar) {
    return `
      <span class="inline-flex items-center justify-center gap-1 px-2 py-2 text-xs font-semibold text-pink-700 bg-pink-100 rounded-lg">
        🎁 Pendiente de despacho
      </span>`;
  }
  return `
    <button type="button" data-despachar-donacion="${escapar(obj.id)}"
      title="Registrar la entrega física del objeto donado"
      class="inline-flex items-center justify-center gap-1 px-2 py-2 text-xs font-semibold text-white bg-pink-600 hover:bg-pink-700 rounded-lg shadow-sm transition-base disabled:opacity-40 disabled:cursor-not-allowed">
      📦 Registrar despacho de la donación
    </button>`;
}

/**
 * Registra el despacho (entrega) de una donación.
 * POST /api/objetos/{id}/despachar_donacion/ — devuelve el mensaje del backend.
 */
export async function despacharDonacion(objetoId: string): Promise<string> {
  const res = await fetch(
    `${API_BASE_URL}/objetos/${objetoId}/despachar_donacion/`,
    { method: 'POST', headers: { 'Content-Type': 'application/json', ...getAuthHeaders() } },
  );

  if (res.status === 401) {
    window.location.href = '/login';
    throw new Error('Sesión expirada.');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || data.detail || `Error ${res.status} al despachar la donación.`);
  }
  return data.mensaje || '🎁 La entrega de la donación quedó registrada.';
}

// -----------------------------------------------------------------------------
// BLOQUE «🎁 Con decisión de Donar» del tablero (Decisiones tomadas)
// -----------------------------------------------------------------------------
// El markup de la tarjeta vive acá y NO en decisionesGrupos.ts: así el bloque
// del tablero y el historial comparten la misma fuente del destino.

interface PanelDonaciones {
  donar?: ObjetoDecision[];
}

function el<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/** Tarjeta de un objeto donado (destino + despacho de la entrega). */
export function tarjetaDonacionHtml(obj: ObjetoDecision): string {
  return tarjetaObjetoHtml(obj, {
    pie: pieDonacionHtml(obj),
    acciones: accionesDonacionHtml(obj, puedeAdministrarFisico()),
    atributos: 'data-grupo="donar"',
    extraClases: 'ring-1 ring-pink-200',
  });
}

/** Pinta el bloque de donaciones del tablero (#donarGrid / #donarVacio). */
export function renderDonar(panel: PanelDonaciones): void {
  const objetos = panel.donar || [];
  const grid = el('donarGrid');
  if (grid) grid.innerHTML = objetos.map(tarjetaDonacionHtml).join('');
  el('donarVacio')?.classList.toggle('hidden', objetos.length > 0);
}

// -----------------------------------------------------------------------------
// Flujo de la decisión (botonera de la tarjeta y ficha del objeto)
// -----------------------------------------------------------------------------

/** Callbacks de quien abre el modal (tarjeta o ficha). */
export interface FlujoDonacion {
  /** Donación registrada: el llamador refresca su vista / muestra el aviso. */
  alConfirmar: (resultado: ResultadoDonacion) => void | Promise<void>;
  /** El usuario cerró el modal sin donar (se rehabilita la tarjeta). */
  alAbortar?: () => void;
}

/**
 * Objeto mínimo para abrir el flujo de donación (tarjeta, ficha o histórico).
 * Se actualizan in-place los campos del destino para que el consumidor pinte
 * el veredicto sin otro fetch.
 */
export interface ObjetoDonable {
  id: string;
  nombre: string;
  owner_action?: string | null;
  destinatario_donacion?: string;
  usuario_donacion_nombre?: string | null;
  modo_envio?: string;
  modo_envio_label?: string | null;
  donacion_despachada?: boolean;
}

/**
 * Abre el modal de donación y deja el objeto local con el destino elegido.
 */
export function solicitarDonacion(obj: ObjetoDonable, flujo: FlujoDonacion): void {
  abrirModalDonacion({
    objeto: { id: obj.id, nombre: obj.nombre },
    alConfirmar: (resultado) => {
      obj.owner_action = 'donar';
      obj.destinatario_donacion = resultado.destinatario;
      obj.usuario_donacion_nombre = resultado.destino === 'usuario'
        ? resultado.destinatario
        : null;
      obj.modo_envio = resultado.modo_envio;
      obj.modo_envio_label = resultado.modo_envio_label;
      obj.donacion_despachada = false;
      return flujo.alConfirmar(resultado);
    },
    alAbortar: flujo.alAbortar,
  });
}

