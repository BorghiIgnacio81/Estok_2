// =============================================================================
// «📦 EN TRÁNSITO» · PERSISTENCIA DEL ESTADO DE MUDANZA (caja ⇄ objeto)
// -----------------------------------------------------------------------------
// PROBLEMA QUE RESUELVE
//   El carrito «📦 En tránsito» retenía el bulto SÓLO en localStorage: la base
//   seguía diciendo que la caja vivía dentro de su estante de origen, así que la
//   vista de ese contenedor la seguía dibujando adentro («la caja aparece en
//   tránsito pero no sale del Estante 1»). Este módulo persiste la
//   desvinculación en PostgreSQL en el MISMO gesto del Drop.
//
// REGLA DE ESTADO ABSOLUTA (las DOS direcciones)
//   A · Estante 1 ➔ «En tránsito»  (este módulo)
//       `parent_contenedor = NULL` + el bulto queda alojado en la habitación
//       VIRTUAL «En Tránsito» (limbo de mudanza). Consecuencia inmediata:
//         · la vista del estante YA NO lo dibuja (filtro estricto
//           `perteneceAlContenedor` de taxonomiaContenedor.ts),
//         · la canasta lo lista en «📦 Cajas y Muebles» porque su padre es nulo,
//         · el panel «📦 En tránsito» lo conserva hasta el Drop final.
//   B · «En tránsito» ➔ Estante 1  (receptores del Drop, NO este módulo)
//       `parent_contenedor = id_estante`; el backend hereda la habitación del
//       padre y recalcula `en_transito_interno = False`, así que la pieza se
//       dibuja DENTRO del estante y desaparece de «En tránsito» y de la canasta.
//       Lo persisten lib/mapa/portales/transitoInterno.ts, lib/visorHabitacion.ts,
//       lib/visorContenedorGrande.ts y lib/almacenamientoBoard.ts.
//
// POR QUÉ LA CAJA NO LLEVA UN FLAG «en_transito»
//   `Contenedor.ubicacion` es NOT NULL, así que el estado «En tránsito» es la
//   FÍSICA de los datos: pieza SIN contenedor padre alojada en el limbo virtual
//   (misma regla de la mudanza inter-Estok, services/mudanza_service.py).
//   `en_transito_interno` es OTRA figura (pieza dentro de un mueble pendiente de
//   estante fino) y por eso se limpia al entrar y al salir del limbo.
//
// QUÉ NO HACE
//   · No reubica bultos: sólo los desvincula (la vuelta la hacen los Drop
//     Targets que ya existen).
//   · No duplica la mutación de la caja: delega en `enviarCajaATransito`
//     (lib/cajaReubicar.ts), fuente ÚNICA del endpoint canónico.
//   · Auth 100% centralizada (getAuthHeaders/API_BASE_URL de services/auth).
// =============================================================================

import { API_BASE_URL, getAuthHeaders } from '../services/auth';
// Mutación canónica de la CAJA (POST /contenedores/{id}/en_transito/).
import { enviarCajaATransito } from './cajaReubicar';
// LATIDO ÚNICO DEL INVENTARIO: evento local + marca cross-tab.
import { notificarObjetosCambiados } from './latidoInventario';
// UI OPTIMISTA DE LA CANASTA: al desvincular, la anotación de «guardado dentro»
// queda obsoleta y se borra antes de repintar.
import { olvidarAsignacionLocal } from './bandejaAsignacionLocal';

/** Naturaleza del bulto que viaja al limbo de mudanza. */
export type TipoBultoEnTransito = 'caja' | 'objeto';

/** Resultado uniforme de la desvinculación (el toast lo decide el consumidor). */
export interface ResultadoTransito {
  ok: boolean;
  mensaje: string;
  /**
   * UUID de la habitación VIRTUAL «En Tránsito» que aloja al bulto. Lo usa el
   * carrito para dejar su snapshot de reconciliación sobre la relación REAL
   * persistida (padre nulo + limbo) y no confundir el tránsito con una
   * reubicación hecha por un Drop.
   */
  limboId: string | null;
}

/** Latido global: vista del contenedor, canasta, visores y /objetos sin F5. */
function avisarCambios(id: string, tipoEntidad: TipoBultoEnTransito): void {
  olvidarAsignacionLocal({ id, tipoEntidad });
  window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
  notificarObjetosCambiados({ id });
}

/**
 * GET /api/ubicaciones/limbo/ — habitación VIRTUAL «En Tránsito» del Estok
 * activo. Idempotente en el backend (`asegurar_ubicacion_limbo`): si el
 * inquilinato todavía no tiene limbo, lo crea.
 */
async function resolverLimboId(): Promise<string | null> {
  try {
    const res = await fetch(`${API_BASE_URL}/ubicaciones/limbo/`, {
      headers: getAuthHeaders(),
    });
    if (res.status === 401) {
      window.location.href = '/login';
      return null;
    }
    if (!res.ok) return null;
    const datos = await res.json().catch(() => null);
    return datos?.id != null ? String(datos.id) : null;
  } catch {
    return null;
  }
}

/**
 * Lado del OBJETO: `Objeto.ubicacion` es NULLABLE (no existe un endpoint
 * equivalente al de la caja), así que la desvinculación viaja en un PUT parcial:
 * sin contenedor, sin casillero, alojado en el limbo y con el flag de tránsito
 * interno APAGADO (ya no espera un estante fino dentro de un mueble).
 */
async function enviarObjeto(id: string): Promise<ResultadoTransito> {
  const limboId = await resolverLimboId();
  if (!limboId) {
    return {
      ok: false,
      mensaje: 'No se pudo resolver la habitación «En Tránsito» del Estok activo.',
      limboId: null,
    };
  }
  try {
    const res = await fetch(`${API_BASE_URL}/objetos/${id}/`, {
      method: 'PUT',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ubicacion: limboId,
        contenedor: null,
        parent_grid_row: null,
        parent_grid_col: null,
        en_transito_interno: false,
      }),
    });
    if (res.status === 401) {
      window.location.href = '/login';
      return { ok: false, mensaje: 'Sesión vencida.', limboId: null };
    }
    const datos = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        mensaje: String(
          datos?.detail || datos?.error || 'No se pudo poner el objeto «En tránsito».',
        ),
        limboId: null,
      };
    }
    avisarCambios(id, 'objeto');
    return { ok: true, mensaje: '📦 Objeto apartado en «En tránsito».', limboId };
  } catch {
    return {
      ok: false,
      mensaje: 'Error de conexión al poner el objeto «En tránsito».',
      limboId: null,
    };
  }
}

/**
 * ACCIÓN A DE LA REGLA DE ESTADO ABSOLUTA: saca el bulto de su ubicación física
 * y lo deja SIN contenedor padre en la habitación VIRTUAL «En Tránsito».
 *
 * La CAJA delega en `enviarCajaATransito` (POST canónico, ya emite el latido);
 * el OBJETO usa el PUT parcial de arriba. En ambos casos PostgreSQL queda con
 * `parent_contenedor = NULL`, así que NINGUNA vista de contenedor puede seguir
 * dibujando el bulto dentro del estante de origen.
 */
export async function enviarBultoATransito(
  id: string,
  tipoEntidad: TipoBultoEnTransito,
): Promise<ResultadoTransito> {
  const limpio = String(id ?? '').trim();
  if (!limpio) {
    return { ok: false, mensaje: 'El elemento no tiene identificador.', limboId: null };
  }
  if (tipoEntidad === 'caja') {
    const res = await enviarCajaATransito(limpio);
    return {
      ok: res.ok,
      mensaje: res.mensaje,
      // El endpoint devuelve `ubicacion_limbo_id`: de ahí sale el snapshot.
      limboId: res.ubicacionLimboId ?? null,
    };
  }
  return enviarObjeto(limpio);
}
