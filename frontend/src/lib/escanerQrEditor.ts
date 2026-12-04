// =============================================================================
// EDICIÓN IN-SITU DE LA CAJA ESCANEADA (nombre · ubicación · descripción)
// -----------------------------------------------------------------------------
// El modal del escáner no debe obligar al operador a salir, buscar la caja en
// /almacenamiento y abrir su ficha: al detectar la caja se ofrece «✏️ Editar
// Caja / Contenedor» y la corrección se hace AHÍ MISMO, sobre el panel de
// resultado.
//
// PERSISTENCIA
//   PUT /api/contenedores/<id>/ (parcial) vía lib/api.ts → JWT centralizado
//   (services/auth) + header X-Estok-Id. Las validaciones del backend se
//   respetan tal cual: un mueble anclado (es_inmueble) rechaza el cambio de
//   habitación con 403 y el mensaje se muestra dentro del panel.
//
// Este módulo sólo construye nodos con `textContent` (nunca HTML con datos de
// la API) y no conoce el resto del escáner.
// =============================================================================

import { apiPut, type ApiError } from './api';
import { API_BASE_URL } from '../services/auth';
import { fetchQrConTimeout } from './qrComun';
// 📷 FOTO DE PORTADA del mueble/caja: bloque compartido con el modal de
// /almacenamiento (una sola implementación de subida/cambio/eliminación).
import { crearSeccionFotoPortada, eliminarFotoPortada, subirFotoPortada } from './fotoPortadaContenedor';
import type { ContenedorResuelto } from './escanerQrContenido';
// DTOs de Ubicación: contrato ÚNICO en src/types/dominio.ts.
import type { UbicacionDTO } from '../types/dominio';

/** Callbacks del editor: el modal decide qué repintar al guardar/cancelar. */
export interface OpcionesEditorCaja {
  alGuardar: (nombre: string) => void;
  alCancelar: () => void;
}

/** Ubicación (habitación/espacio) ofrecida en el selector «Mover a…». */
type UbicacionApi = Pick<UbicacionDTO, 'id' | 'nombre'>;

const CLASE_CONTROL =
  'w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-slate-100 disabled:text-gray-400';

const CLASE_ETIQUETA = 'block text-[11px] font-bold uppercase tracking-wide text-gray-500 mb-1';

/** Aviso global de éxito (toast del layout), si la página lo expuso. */
function avisar(mensaje: string): void {
  const win = window as unknown as { showSuccess?: (texto: string) => void };
  win.showSuccess?.(mensaje);
}

/** Crea un nodo con clases y texto (SIEMPRE textContent: nunca HTML crudo). */
function crear<K extends keyof HTMLElementTagNameMap>(
  etiqueta: K,
  clase = '',
  texto = '',
): HTMLElementTagNameMap[K] {
  const nodo = document.createElement(etiqueta);
  if (clase) nodo.className = clase;
  if (texto) nodo.textContent = texto;
  return nodo;
}

/**
 * Habitaciones/espacios del Estok activo para el selector de reubicación.
 * Si la consulta falla devuelve `[]` y el editor sólo permite renombrar.
 */
async function cargarUbicaciones(): Promise<UbicacionApi[]> {
  try {
    const res = await fetchQrConTimeout(`${API_BASE_URL}/ubicaciones/?page_size=200`, 6000);
    if (!res.ok) return [];
    const datos = (await res.json()) as { results?: UbicacionApi[] } | UbicacionApi[];
    const filas = Array.isArray(datos) ? datos : datos.results ?? [];
    return filas.filter((fila) => fila?.id && fila?.nombre);
  } catch {
    return [];
  }
}

/** Selector de habitación con la ubicación actual ya seleccionada. */
function selectorUbicacion(ubicaciones: UbicacionApi[], actual?: string | null): HTMLSelectElement {
  const select = crear('select', `${CLASE_CONTROL} cursor-pointer`);
  select.name = 'ubicacion';
  if (!ubicaciones.length) {
    const opcion = crear('option', '', 'Cargando espacios…');
    opcion.value = '';
    select.append(opcion);
    select.disabled = true;
    return select;
  }
  ubicaciones.forEach((ubicacion) => {
    const opcion = crear('option', '', ubicacion.nombre);
    opcion.value = ubicacion.id;
    if (actual && ubicacion.id === actual) opcion.selected = true;
    select.append(opcion);
  });
  return select;
}


/** Campo de texto/textarea con su etiqueta. */
function campoTexto(
  etiqueta: string,
  valor: string,
  opts: { area?: boolean; placeholder?: string } = {},
): HTMLElement {
  const bloque = crear('label', 'block');
  bloque.append(crear('span', CLASE_ETIQUETA, etiqueta));
  if (opts.area) {
    const area = crear('textarea', `${CLASE_CONTROL} resize-none`);
    area.rows = 2;
    area.value = valor;
    if (opts.placeholder) area.placeholder = opts.placeholder;
    bloque.append(area);
    return bloque;
  }
  const input = crear('input', CLASE_CONTROL);
  input.type = 'text';
  input.value = valor;
  if (opts.placeholder) input.placeholder = opts.placeholder;
  bloque.append(input);
  return bloque;
}

/**
 * Pinta el formulario de edición dentro del panel de resultado del escáner.
 * `datos` viene de `resolverContenedor()` (nombre, descripción y ubicación).
 */
export function abrirEditorCaja(
  host: HTMLElement,
  datos: ContenedorResuelto,
  opciones: OpcionesEditorCaja,
): void {
  const contenedor = datos.contenedor;

  const panel = crear('section', 'space-y-3 rounded-xl border-2 border-amber-300 bg-amber-50/70 p-3');
  panel.setAttribute('aria-label', `Editar ${contenedor.nombre}`);

  const cabecera = crear('div', 'flex items-start justify-between gap-2');
  cabecera.append(
    crear('h4', 'text-sm font-bold text-amber-900', '✏️ Editar Caja / Contenedor'),
    crear('span', 'shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-700', 'Escaneada'),
  );
  panel.append(cabecera);

  const nombre = campoTexto('Nombre', contenedor.nombre, { placeholder: 'Ej: Caja 4' });
  const inputNombre = nombre.querySelector('input') as HTMLInputElement;

  // UBICACIÓN: sólo se ofrece el selector de habitaciones a las piezas RAÍZ.
  // Una sub-caja vive dentro de otra pieza (mueble/estante) y su "habitación"
  // se resuelve desde el padre: moverla de cuarto se hace con el asistente
  // «Mover» de /almacenamiento (moverContenedorMinimapas), no con este PUT,
  // que la desacoplaría del padre.
  const tienePadre = Boolean(contenedor.parent_contenedor);
  // El serializer expone la FK como `ubicacion` (id); `ubicacion_id` es el
  // alias normalizado del módulo de contenido.
  const ubicacionActual = contenedor.ubicacion_id ?? contenedor.ubicacion ?? null;
  let bloqueUbicacion: HTMLElement;
  let selectUbicacion: HTMLSelectElement | null = null;

  if (tienePadre) {
    bloqueUbicacion = crear('div', 'block');
    bloqueUbicacion.append(crear('span', CLASE_ETIQUETA, 'Ubicación'));
    bloqueUbicacion.append(crear(
      'p',
      'rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 break-words',
      datos.ruta || 'Dentro de otra caja / mueble',
    ));
    bloqueUbicacion.append(crear(
      'p',
      'mt-1 text-[10px] text-gray-500',
      'Esta pieza vive dentro de otra: para reubicarla usá «Mover» en /almacenamiento.',
    ));
  } else {
    bloqueUbicacion = crear('label', 'block');
    bloqueUbicacion.append(crear('span', CLASE_ETIQUETA, 'Ubicación (habitación / espacio)'));
    selectUbicacion = selectorUbicacion([], ubicacionActual);
    bloqueUbicacion.append(selectUbicacion);
  }

  const descripcion = campoTexto('Descripción', contenedor.descripcion || '', {
    area: true,
    placeholder: 'Contenido, notas de la caja…',
  });
  const areaDescripcion = descripcion.querySelector('textarea') as HTMLTextAreaElement;

  // 📷 FOTO DE PORTADA (la que se ve en la ficha y al escanear el QR): se
  // persiste AL INSTANTE con el mismo PUT multipart del contenedor, sin esperar
  // al «💾 Guardar cambios» de los datos de texto.
  const seccionFoto = crearSeccionFotoPortada({
    fotoActual: contenedor.foto ?? null,
    alElegirArchivo: (archivo) => { void guardarFoto(archivo); },
    alEliminar: () => { void quitarFoto(); },
  });

  /** Sube la foto elegida y refresca la miniatura con la URL del backend. */
  async function guardarFoto(archivo: File): Promise<void> {
    try {
      const url = await subirFotoPortada(contenedor.id, archivo);
      if (url) {
        contenedor.foto = url;
        seccionFoto.mostrarFoto(url);
      }
      avisar('📷 Foto de portada actualizada.');
    } catch (err) {
      // Se revierte a la foto que sigue guardada en el backend.
      seccionFoto.mostrarFoto(contenedor.foto ?? null);
      mostrarAviso((err as Error)?.message || 'No se pudo subir la foto.');
    }
  }

  /** Elimina la portada en el backend y deja el bloque en estado vacío. */
  async function quitarFoto(): Promise<void> {
    try {
      await eliminarFotoPortada(contenedor.id);
      contenedor.foto = null;
      avisar('🗑️ Foto de portada eliminada.');
    } catch (err) {
      seccionFoto.mostrarFoto(contenedor.foto ?? null);
      mostrarAviso((err as Error)?.message || 'No se pudo eliminar la foto.');
    }
  }

  panel.append(nombre, bloqueUbicacion, descripcion, seccionFoto.nodo);

  const aviso = crear('p', 'hidden rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-medium text-red-700');
  const acciones = crear('div', 'flex flex-col sm:flex-row gap-2 pt-1');

  const guardar = crear('button', 'flex-1 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-60 transition-base', '💾 Guardar cambios');
  guardar.type = 'button';

  const cancelar = crear('button', 'flex-1 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition-base', 'Cancelar');
  cancelar.type = 'button';
  cancelar.addEventListener('click', () => opciones.alCancelar());

  acciones.append(guardar, cancelar);
  panel.append(aviso, acciones);

  const mostrarAviso = (mensaje: string): void => {
    aviso.textContent = `⚠️ ${mensaje}`;
    aviso.classList.remove('hidden');
  };

  const persistir = async (): Promise<void> => {
    const nombreLimpio = (inputNombre?.value || '').trim();
    if (!nombreLimpio) {
      mostrarAviso('El nombre no puede quedar vacío.');
      inputNombre?.focus();
      return;
    }

    aviso.classList.add('hidden');
    guardar.disabled = true;
    guardar.textContent = 'Guardando…';

    // PUT parcial: sólo los campos que el operador pudo editar. `ubicacion`
    // viaja únicamente en piezas RAÍZ con el selector operativo (si falló la
    // consulta de espacios queda deshabilitado y la caja conserva su lugar).
    const cuerpo: Record<string, string> = {
      nombre: nombreLimpio,
      descripcion: areaDescripcion?.value ?? '',
    };
    if (selectUbicacion && !selectUbicacion.disabled && selectUbicacion.value
      && selectUbicacion.value !== ubicacionActual) {
      // Sólo si el operador REALMENTE cambió de habitación: un renombre puro
      // evita disparar la maquinaria de reubicación del backend.
      cuerpo.ubicacion = selectUbicacion.value;
    }

    try {
      await apiPut(`/contenedores/${encodeURIComponent(contenedor.id)}/`, cuerpo);
      avisar(`✅ «${nombreLimpio}» actualizada.`);
      opciones.alGuardar(nombreLimpio);
    } catch (err) {
      const apiErr = err as ApiError;
      mostrarAviso(apiErr?.error || 'No se pudo guardar. Reintentá.');
      guardar.disabled = false;
      guardar.textContent = '💾 Guardar cambios';
    }
  };

  guardar.addEventListener('click', () => void persistir());

  host.replaceChildren(panel);
  host.classList.remove('hidden');
  inputNombre?.focus({ preventScroll: true });

  // Habitaciones en segundo plano: el formulario ya es usable para renombrar.
  if (selectUbicacion) {
    const select = selectUbicacion;
    void cargarUbicaciones().then((ubicaciones) => {
      if (!ubicaciones.length) {
        const opcion = select.querySelector('option');
        if (opcion) opcion.textContent = 'Sin espacios disponibles';
        return;
      }
      const nuevo = selectorUbicacion(ubicaciones, ubicacionActual);
      select.replaceWith(nuevo);
      // El selector habilitado reemplaza al placeholder: `persistir()` debe
      // leer ESTE nodo (el anterior quedó fuera del documento).
      selectUbicacion = nuevo;
    });
  }
}
