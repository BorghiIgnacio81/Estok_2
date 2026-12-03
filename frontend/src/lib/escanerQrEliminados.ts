// =============================================================================
// TRAZABILIDAD DEL QR · ELEMENTOS ELIMINADOS (HISTORIAL DE AUDITORÍA)
// -----------------------------------------------------------------------------
// Cuando una caja/contenedor/objeto se elimina, su etiqueta QR puede seguir
// pegada en la caja física. El backend conserva una línea de auditoría
// (`QrEliminado`: nombre original, fecha, username del operador) y la expone:
//
//   GET /api/qr/?id=<uuid>[&tipo=contenedor|objeto]
//       → { status: 'eliminado', nombre_original, fecha_eliminacion,
//           eliminado_por, tipo_entidad, ubicacion_original }
//       → 404 { status: 'no_encontrado' } cuando el id no figura en el historial
//
// Este módulo es la ÚNICA puerta a ese contrato: lo usan el modal del
// Dashboard (lib/escanerQrModal.ts) y la página /escanear (lib/escanerQr.ts),
// así que el texto de trazabilidad y el formato DD/MM/YYYY viven acá una sola vez.
// =============================================================================

import { API_BASE_URL } from '../services/auth';
import { fetchQrConTimeout } from './qrComun';

/** Payload estructurado del backend (`services/qr_eliminados.py`). */
export interface QrEliminadoInfo {
  status: 'eliminado';
  entidad_id: string;
  /** 'contenedor' (caja/mueble/estante) u 'objeto'. */
  tipo_entidad: string;
  nombre_original: string;
  ubicacion_original?: string;
  /** ISO 8601 en la zona horaria del servidor (o null si no se pudo resolver). */
  fecha_eliminacion: string | null;
  /** Username del operador que eliminó el elemento (ej. «Ygumy44»). */
  eliminado_por?: string;
}

/**
 * Fecha DD/MM/YYYY a partir del ISO del backend.
 *
 * Se corta el ISO en texto (sin `new Date`) a propósito: el parseo de fechas
 * en JS puede correr el día según la zona horaria del dispositivo.
 */
export function fechaEliminacionLegible(iso: string | null | undefined): string {
  const dia = String(iso || '').slice(0, 10); // YYYY-MM-DD
  const partes = dia.split('-');
  if (partes.length !== 3 || partes.some((parte) => !parte)) return 'fecha desconocida';
  return `${partes[2]}/${partes[1]}/${partes[0]}`;
}

/**
 * Frase de trazabilidad que ve el operador:
 * «El QR corresponde a la caja «Caja 4» que fue eliminada el 03/12/2026 por Ygumy44.»
 */
export function textoQrEliminado(info: QrEliminadoInfo): string {
  const esObjeto = (info.tipo_entidad || '').toLowerCase() === 'objeto';
  const articulo = esObjeto ? 'el objeto' : 'la caja';
  const participio = esObjeto ? 'eliminado' : 'eliminada';
  const nombre = (info.nombre_original || 'Sin nombre').trim();
  const fecha = fechaEliminacionLegible(info.fecha_eliminacion);
  const autor = (info.eliminado_por || '').trim();
  const por = autor ? ` por ${autor}` : '';
  return `El QR corresponde a ${articulo} «${nombre}» que fue ${participio} el ${fecha}${por}.`;
}

/**
 * Consulta el estado de trazabilidad de un QR huérfano.
 * Devuelve `null` si el id no está en el historial o si la API falla.
 */
export async function consultarQrEliminado(
  id: string,
  tipo?: 'contenedor' | 'objeto',
): Promise<QrEliminadoInfo | null> {
  if (!id) return null;

  const filtroTipo = tipo ? `&tipo=${encodeURIComponent(tipo)}` : '';
  try {
    const res = await fetchQrConTimeout(
      `${API_BASE_URL}/qr/?id=${encodeURIComponent(id)}${filtroTipo}`,
      6000,
    );
    if (!res.ok) return null;
    const datos = (await res.json()) as QrEliminadoInfo;
    return datos?.status === 'eliminado' ? datos : null;
  } catch {
    return null;
  }
}
