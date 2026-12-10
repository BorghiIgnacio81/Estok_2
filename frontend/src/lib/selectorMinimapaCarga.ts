// =============================================================================
// CARGA DEL ÁRBOL ESPACIAL DEL ESTOK ACTIVO (selector de ubicación de Objetos)
// -----------------------------------------------------------------------------
// Una sola pasada por recurso para traer TODO lo que el selector necesita:
//
//   · `/estoks/`              → plantas/grilla del inmueble,
//   · `/ubicaciones/`         → divisiones (plantas) Y sus habitaciones hijas con
//                               sus dimensiones elásticas reales (ui_left/ui_top/
//                               ui_width/ui_height) persistidas en PostgreSQL,
//   · `/contenedores/`        → muebles, espacios, estantes y cajas con la misma
//                               geometría nativa (el árbol COMPLETO: la
//                               profundidad del recorrido no tiene tope),
//   · `/ubicaciones/limbo/`   → espacio virtual «En Tránsito» del Estok.
//
// `page_size=1000` + `fetchAllPages` garantizan el árbol íntegro (sin depender de
// que el backend no pagine) y el aislamiento multi-tenant viaja en el header
// X-Estok-Id de getAuthHeaders (services/auth). Este módulo NUNCA define headers
// propios.
// =============================================================================

import { getEstokActivoId } from '../services/auth';
import { apiGet, fetchAllPages } from './api';
// Acceso al DOM: helper ÚNICO del frontend (lib/dom.ts), sin copias locales.
import { el } from './dom';
import type { EstokConfig, UbicacionPlano } from './mapaJerarquico';
import { habitacionesDeFila } from './espaciosDePlanta';
// Espacios virtuales/de sistema (limbo «En Tránsito»): NUNCA se dibujan dentro
// del plano; se representan con una tarjeta externa arriba del lienzo.
import { esEspacioVirtual, esHabitacionDibujable, ubicacionVirtual } from './ubicacionesVirtuales';
// Estado, IDs del DOM y derivaciones: fuente ÚNICA compartida con el render.
import {
  estado,
  IDS,
  plantasDisponibles,
  filaActiva,
  espaciosEstok,
} from './selectorMinimapaUbicacionEstado';
import type { ContenedorMinimapa } from './selectorMinimapaUbicacionEstado';

/**
 * ÁRBOL COMPLETO DEL ESTOK ACTIVO. Rellena `estado` y deja el recorrido en una
 * planta con ambientes REALES dibujables (nunca un lienzo vacío).
 */
export async function cargarDatos(): Promise<void> {
  estado.cargando = true;
  estado.error = null;

  try {
    const [estoks, ubicaciones, contenedores, limboApi] = await Promise.all([
      fetchAllPages<EstokConfig>('/estoks/', { page_size: '1000' }),
      fetchAllPages<UbicacionPlano>('/ubicaciones/', { page_size: '1000' }),
      fetchAllPages<ContenedorMinimapa>('/contenedores/', { page_size: '1000' }),
      // Endpoint idempotente del backend: devuelve (y asegura) la habitación
      // VIRTUAL «En Tránsito» del Estok activo. Si el backend viejo aún no lo
      // expone, cae al limbo que ya venga dentro del padrón de ubicaciones.
      apiGet<UbicacionPlano>('/ubicaciones/limbo/').catch(() => null),
    ]);

    const activoId = getEstokActivoId();
    estado.estok = estoks.find((e) => String(e.id) === String(activoId)) || estoks[0] || null;
    estado.limbo = limboApi ?? ubicacionVirtual(ubicaciones);
    // El limbo NUNCA entra al padrón dibujable: se renderiza como tarjeta
    // externa (arriba del plano) y no como un rectángulo dentro del lienzo.
    estado.ubicaciones = ubicaciones.filter((u) => !esEspacioVirtual(u));
    estado.contenedores = contenedores;
    const idInput = (el(IDS.inputUbicacion) as HTMLInputElement | null)?.value || '';
    estado.enTransito = Boolean(
      estado.limbo && idInput && String(estado.limbo.id) === String(idInput),
    );

    // PLANTA ACTIVA SIEMPRE CON PLANO: si la fila vigente quedó sin ambientes
    // DIBUJABLES (sin geometría física explícita), el recorrido salta a la
    // primera planta con ambientes válidos. Nunca se queda mirando un lienzo
    // vacío ni una caja inventada.
    const plantas = plantasDisponibles();
    const fila = filaActiva();
    const espacios = espaciosEstok();
    const dibujablesEn = (f: number): number =>
      habitacionesDeFila(espacios, f).filter(esHabitacionDibujable).length;
    if (dibujablesEn(fila) === 0) {
      const conAmbientes = plantas.find((p) => dibujablesEn(p.fila) > 0);
      if (conAmbientes) estado.planta = String(conAmbientes.fila);
      else if (!plantas.some((p) => p.fila === fila)) estado.planta = String(plantas[0]?.fila ?? 1);
    }
  } catch (err) {
    estado.error =
      err instanceof Error ? err.message : 'No se pudieron cargar los espacios del Estok.';
  } finally {
    estado.cargando = false;
  }
}
