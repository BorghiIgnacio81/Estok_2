// =============================================================================
// MODAL «EDITAR OBJETO» (abre desde cualquier listado de Almacenamiento)
// -----------------------------------------------------------------------------
// El operador toca una minifoto de objeto en la cascada/canvas de /almacenamiento
// (tablero clásico, Visor Contenedor Grande, «Ver contenido interno» o grilla
// directa del Espacio Final) y este modal permite, SIN salir de la pantalla:
//
//   1. MODIFICAR DATOS      → nombre, descripción, categoría, estado de
//                             conservación y valor estimado (PUT /objetos/{id}/).
//   2. CAMBIAR UBICACIÓN    → un combobox de habitación/espacio + otro de
//                             mueble/caja: el objeto se reubica con el MISMO
//                             contrato parcial que usan el lienzo y la canasta
//                             (contenedor/ubicacion + casillero en null).
//   3. ELIMINAR OBJETO      → soft delete con el cartel de confirmación.
//
// SINGLE SOURCE:
//   · El overlay y los campos reutilizan lib/cajaOperativaModal.ts (mismo look
//     que los micro-modales de las tarjetas de contenedor).
//   · La minifoto/foto real viene de lib/objetos/minifotoObjeto.ts.
//   · La ficha completa (fotos, precio, IA) sigue viviendo en /objetos/{id}/editar.
//   · Tras guardar/eliminar se emite `notificarObjetosCambiados` (única puerta
//     de lib/latidoInventario.ts): invalida la caché del inventario y refresca
//     en caliente /objetos (buscador incluido), la canasta y esta misma vista.
//
// `initModalEditarObjeto()` instala UNA delegación global sobre
// `[data-objeto-editar="<id>"]`, idempotente y sobreviviente a los re-render de
// los paneles (que se reescriben por innerHTML en cada nivel de la cascada).
// =============================================================================

import { apiDelete, apiGet, apiPut } from '../api';
import {
  abrirOverlay,
  botonesModal,
  cerrarOverlay,
  CLASE_CONTROL,
  enlazarGuardado,
} from '../cajaOperativaModal';
import { cargarCategoriasEstok } from '../catalogosEstok';
import { escapeHtml } from '../escapeHtml';
import { notificarObjetosCambiados } from '../latidoInventario';
// Etiquetas visibles del estado de conservación (fuente única del inventario).
import { ETIQUETA_ESTADO } from '../listadoObjetosPiezas';
// Padrón YA CACHEADO del Estok activo: alimenta los dos comboboxes de ubicación
// sin consultas extra ni un selector duplicado.
import { cargarContenedores, cargarUbicaciones } from '../mapa/portales/datosNodosPortales';
import { showToast } from '../toast';
import { esEspacioVirtual } from '../ubicacionesVirtuales';
import { minifotoObjetoHtml } from './minifotoObjeto';

/** Campos de la ficha que consume el modal (GET /api/objetos/{id}/). */
interface ObjetoDetalleApi {
  id: string;
  nombre?: string;
  descripcion?: string | null;
  categoria?: string | null;
  categoria_nombre?: string | null;
  categoria_slug?: string | null;
  estado_conservacion?: string | null;
  valor_estimado?: string | number | null;
  ubicacion?: string | null;
  contenedor?: string | null;
  contenedor_nombre?: string | null;
  ubicacion_display?: string | null;
  ubicacion_nombre?: string | null;
  foto_principal?: string | null;
  foto?: string | null;
  imagen_url?: string | null;
  /** Galería del detalle (la primera es la foto principal). */
  fotos?: Array<{ imagen?: string | null }> | null;
}

export interface OpcionesModalObjeto {
  /** Callback opcional tras guardar o eliminar (cada vista refresca lo suyo). */
  alGuardar?: () => void;
}

// ---------------------------------------------------------------------------
// Micro-campos (select / textarea) con la MISMA piel de cajaOperativaModal
// ---------------------------------------------------------------------------

interface OpcionSelect {
  valor: string;
  texto: string;
}

function campoSelect(
  etiqueta: string,
  nombre: string,
  opciones: OpcionSelect[],
  valorActual: string,
): string {
  const items = opciones.map(
    (opcion) =>
      '<option value="' + escapeHtml(opcion.valor) + '"'
      + (opcion.valor === valorActual ? ' selected' : '') + '>'
      + escapeHtml(opcion.texto) + '</option>',
  ).join('');
  return '<label class="block"><span class="block text-xs font-semibold text-gray-600 mb-1">'
    + escapeHtml(etiqueta) + '</span>'
    + '<select name="' + nombre + '" class="' + CLASE_CONTROL + '">' + items + '</select></label>';
}

function campoTextoLargo(etiqueta: string, nombre: string, valor: string): string {
  return '<label class="block"><span class="block text-xs font-semibold text-gray-600 mb-1">'
    + escapeHtml(etiqueta) + '</span>'
    + '<textarea name="' + nombre + '" rows="2" class="' + CLASE_CONTROL + ' resize-none">'
    + escapeHtml(valor) + '</textarea></label>';
}

/** Cabecera del modal: minifoto + nombre + ruta actual del objeto. */
function cabeceraObjetoHtml(detalle: ObjetoDetalleApi): string {
  const ruta = String(
    detalle.ubicacion_display || detalle.ubicacion_nombre || detalle.contenedor_nombre || '',
  ).trim();
  return '<div class="flex items-center gap-3 pb-1">'
    + minifotoObjetoHtml(detalle, {
      clases: 'h-16 w-16 rounded-xl object-cover shrink-0 border border-gray-200 bg-slate-50',
      alt: detalle.nombre || 'Objeto',
      inmediata: true,
    })
    + '<div class="min-w-0">'
    + '<p class="text-sm font-bold text-gray-900 truncate">'
    + escapeHtml(detalle.nombre || 'Sin nombre') + '</p>'
    + '<p class="text-xs text-gray-500 truncate">📍 '
    + escapeHtml(ruta || 'Sin ubicación registrada') + '</p>'
    + '</div></div>';
}

// ---------------------------------------------------------------------------
// Comboboxes de UBICACIÓN (padrón cacheado del Estok activo)
// ---------------------------------------------------------------------------

async function opcionesUbicacion(): Promise<{
  ubicaciones: OpcionSelect[];
  contenedores: OpcionSelect[];
}> {
  const [ubicaciones, contenedores] = await Promise.all([
    cargarUbicaciones().catch(() => []),
    cargarContenedores().catch(() => []),
  ]);
  const nombrePorUbicacion = new Map<string, string>();
  for (const u of ubicaciones || []) {
    const id = String(u?.id ?? '').trim();
    if (id) nombrePorUbicacion.set(id, String(u?.nombre ?? 'Espacio'));
  }
  const opcionesUbi: OpcionSelect[] = [{ valor: '', texto: '— Sin ubicación —' }];
  for (const u of ubicaciones || []) {
    const id = String(u?.id ?? '').trim();
    if (!id || esEspacioVirtual(u)) continue;
    opcionesUbi.push({ valor: id, texto: String(u?.nombre ?? 'Espacio') });
  }
  const opcionesCont: OpcionSelect[] = [{ valor: '', texto: '— Directo en la ubicación —' }];
  for (const c of contenedores || []) {
    const id = String(c?.id ?? '').trim();
    if (!id) continue;
    const ambiente = c?.ubicacion ? nombrePorUbicacion.get(String(c.ubicacion)) : '';
    opcionesCont.push({
      valor: id,
      texto: ambiente ? String(c.nombre) + ' · ' + ambiente : String(c.nombre ?? 'Contenedor'),
    });
  }
  return { ubicaciones: opcionesUbi, contenedores: opcionesCont };
}

/**
 * LATIDO ÚNICO tras una mutación del objeto: invalida la caché del inventario
 * (`notificarObjetosCambiados` emite el evento local + la marca cross-tab) y
 * repinta los lienzos espaciales. Después avisa a la vista que abrió el modal.
 */
function trasMutarObjeto(id: string, opciones: OpcionesModalObjeto): void {
  notificarObjetosCambiados({ id });
  window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
  opciones.alGuardar?.();
}


// ---------------------------------------------------------------------------
// APERTURA DEL MODAL
// ---------------------------------------------------------------------------

/**
 * Abre el modal de edición del objeto `id`: datos + ubicación + eliminación.
 * Nunca lanza: cualquier fallo de red se informa con un toast y cierra el modal.
 */
export async function abrirModalEditarObjeto(
  id: string,
  opciones: OpcionesModalObjeto = {},
): Promise<void> {
  const objetoId = String(id ?? '').trim();
  if (!objetoId) return;

  const { overlay, form } = abrirOverlay('✏️ Editar objeto', 'max-w-lg');
  form.innerHTML = '<p class="py-6 text-center text-sm text-gray-500">Cargando la ficha del objeto…</p>';

  let detalle: ObjetoDetalleApi;
  try {
    detalle = await apiGet<ObjetoDetalleApi>('/objetos/' + encodeURIComponent(objetoId) + '/');
  } catch {
    cerrarOverlay();
    showToast('❌ No se pudo cargar el objeto para editarlo.', 'error');
    return;
  }

  const [categorias, ubicacion] = await Promise.all([
    cargarCategoriasEstok().catch(() => []),
    opcionesUbicacion(),
  ]);

  const categoriaActual = String(detalle.categoria ?? '');
  const opcionesCategoria: OpcionSelect[] = [{ valor: '', texto: '— Sin categoría —' }]
    .concat((categorias || []).map((c) => ({ valor: c.id, texto: c.nombre })));

  // ESTADO DE CONSERVACIÓN: el modelo lo declara `choices` + default='bueno', así
  // que NUNCA viaja vacío (un '' sería rechazado por el serializer como opción
  // inválida). Si el objeto no tuviera estado, se preselecciona «Bueno».
  const estadoActual = String(detalle.estado_conservacion ?? '');
  const opcionesEstado: OpcionSelect[] = Object.entries(ETIQUETA_ESTADO)
    .map(([valor, cfg]) => ({ valor, texto: cfg.texto }));
  const estadoSeleccionado = opcionesEstado.some((o) => o.valor === estadoActual)
    ? estadoActual
    : 'bueno';

  const ubicacionActual = String(detalle.ubicacion ?? '');
  const contenedorActual = String(detalle.contenedor ?? '');

  form.innerHTML = cabeceraObjetoHtml(detalle)
    // ---------------------------- 1) DATOS -------------------------------
    + '<div class="pt-2 border-t border-gray-100 space-y-3">'
    + '<p class="text-xs font-bold text-gray-700 uppercase tracking-wide">Datos del objeto</p>'
    + '<label class="block"><span class="block text-xs font-semibold text-gray-600 mb-1">Nombre</span>'
    + '<input type="text" name="nombre" required value="' + escapeHtml(detalle.nombre ?? '')
    + '" class="' + CLASE_CONTROL + '" /></label>'
    + campoTextoLargo('Descripción', 'descripcion', String(detalle.descripcion ?? ''))
    + campoSelect('Categoría', 'categoria', opcionesCategoria, categoriaActual)
    + campoSelect('Estado de conservación', 'estado_conservacion', opcionesEstado, estadoSeleccionado)
    + '<label class="block"><span class="block text-xs font-semibold text-gray-600 mb-1">Valor estimado</span>'
    + '<input type="number" step="0.01" min="0" name="valor_estimado" value="'
    + escapeHtml(detalle.valor_estimado ?? '') + '" class="' + CLASE_CONTROL + '" /></label>'
    + '</div>'
    // -------------------------- 2) UBICACIÓN -----------------------------
    + '<div class="pt-3 border-t border-gray-100 space-y-3">'
    + '<p class="text-xs font-bold text-gray-700 uppercase tracking-wide">Cambiar ubicación</p>'
    + campoSelect('Habitación / Espacio', 'ubicacion', ubicacion.ubicaciones, ubicacionActual)
    + campoSelect('Mueble / Caja', 'contenedor', ubicacion.contenedores, contenedorActual)
    + '<p class="text-[11px] text-gray-400">Si elegís un mueble o una caja, el objeto se guarda '
    + 'adentro y se libera su casillero. Con «Directo en la ubicación» queda anclado al ambiente.</p>'
    + '</div>'
    // --------------------------- 3) ACCIONES -----------------------------
    + botonesModal('Guardar cambios')
    + '<div class="pt-3 mt-1 border-t border-gray-100 space-y-2">'
    + '<button type="button" class="js-eliminar-objeto-modal w-full px-3 py-2 rounded-lg text-sm '
    + 'font-semibold text-white bg-red-600 hover:bg-red-700 cursor-pointer">🗑️ Eliminar objeto</button>'
    + '<a href="/objetos/' + encodeURIComponent(objetoId) + '/editar" '
    + 'class="block text-center text-xs font-semibold text-blue-700 hover:underline">'
    + 'Abrir la ficha completa (fotos, precio, IA)</a>'
    + '</div>';

  const leer = (nombre: string): string =>
    (form.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      '[name="' + nombre + '"]',
    )?.value ?? '').trim();

  form.querySelector<HTMLInputElement>('[name="nombre"]')?.focus({ preventScroll: true });


  // ------------------------------ GUARDAR --------------------------------
  enlazarGuardado(overlay, form, async () => {
    const nombre = leer('nombre');
    if (!nombre) throw { error: 'El nombre no puede quedar vacío.' };

    // 1) Datos de la ficha (el PUT del backend es PARCIAL: sólo viajan los
    //    campos de este formulario).
    const datos: Record<string, unknown> = {
      nombre,
      descripcion: leer('descripcion'),
      estado_conservacion: leer('estado_conservacion') || 'bueno',
    };
    const categoria = leer('categoria');
    if (categoria) datos.categoria = categoria;
    // `valor_estimado` es NULLABLE en el modelo: vaciar el campo lo limpia.
    const valor = leer('valor_estimado');
    datos.valor_estimado = valor === '' ? null : valor;
    await apiPut('/objetos/' + encodeURIComponent(objetoId) + '/', datos);

    // 2) Reubicación: mismo contrato parcial que el lienzo y la canasta.
    const contenedor = leer('contenedor');
    const nuevaUbicacion = leer('ubicacion');
    if (contenedor !== contenedorActual || nuevaUbicacion !== ubicacionActual) {
      const cuerpo: Record<string, unknown> = {
        parent_grid_row: null,
        parent_grid_col: null,
      };
      if (contenedor) {
        cuerpo.contenedor = contenedor;
      } else {
        cuerpo.contenedor = null;
        cuerpo.ubicacion = nuevaUbicacion || null;
      }
      await apiPut('/objetos/' + encodeURIComponent(objetoId) + '/', cuerpo);
    }

    cerrarOverlay();
    showToast('✅ «' + nombre + '» actualizado.', 'success');
    trasMutarObjeto(objetoId, opciones);
  });

  // ------------------------------ ELIMINAR -------------------------------
  form.querySelector<HTMLButtonElement>('.js-eliminar-objeto-modal')?.addEventListener(
    'click',
    (evento) => {
      evento.preventDefault();
      const nombre = detalle.nombre || 'este objeto';
      if (!window.confirm('¿Eliminar «' + nombre + '»?\nSe marcará como eliminado (soft delete).')) {
        return;
      }
      void (async () => {
        try {
          const ok = await apiDelete('/objetos/' + encodeURIComponent(objetoId) + '/');
          if (!ok) {
            showToast('❌ No se pudo eliminar el objeto.', 'error');
            return;
          }
          cerrarOverlay();
          showToast('🗑 «' + nombre + '» eliminado.', 'success');
          trasMutarObjeto(objetoId, opciones);
        } catch {
          showToast('❌ Error de conexión al eliminar el objeto.', 'error');
        }
      })();
    },
  );
}

// ---------------------------------------------------------------------------
// DELEGACIÓN GLOBAL (una sola vez por documento)
// ---------------------------------------------------------------------------

let delegacionLista = false;

/**
 * Conecta la delegación global de clic sobre `[data-objeto-editar]`: cualquier
 * minifoto de objeto de Almacenamiento abre este modal, incluso en los paneles
 * que se reescriben por `innerHTML` en cada nivel de la cascada.
 */
export function initModalEditarObjeto(): void {
  if (delegacionLista) return;
  delegacionLista = true;
  document.addEventListener('click', (evento) => {
    const target = evento.target as HTMLElement | null;
    if (!target || !target.closest) return;
    const disparador = target.closest('[data-objeto-editar]') as HTMLElement | null;
    if (!disparador) return;
    const id = disparador.getAttribute('data-objeto-editar');
    if (!id) return;
    evento.preventDefault();
    evento.stopPropagation();
    void abrirModalEditarObjeto(id);
  });
}

