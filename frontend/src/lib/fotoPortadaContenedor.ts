// =============================================================================
// FOTO DE PORTADA DEL CONTENEDOR / MUEBLE
// -----------------------------------------------------------------------------
// Fuente ÚNICA del bloque «📷 Foto del Contenedor / Mueble» que se muestra en:
//   · el modal de edición de /almacenamiento (lib/almacenamientoBoard.ts),
//   · el editor in-situ del escáner QR (lib/escanerQrEditor.ts).
//
// Estados del bloque:
//   · CON foto  → miniatura + «Cambiar foto» / «Elegir imagen» + «🗑️ Eliminar».
//   · SIN foto  → recuadro con «📷 Tomar foto» (cámara trasera del celular,
//                 `capture="environment"`) y «🖼️ Subir imagen» del dispositivo.
//
// PERSISTENCIA (contrato ÚNICO; backend en ContenedorSerializer.foto):
//   PUT /api/contenedores/<id>/  (multipart)
//     foto=<archivo>  → asigna / reemplaza la portada del mueble o caja,
//     foto=''         → elimina la portada (FotoPortadaField la traduce a null).
// La autenticación y el refresco de JWT salen SIEMPRE de services/auth
// (`enviarFormData`): este módulo nunca arma headers propios.
// =============================================================================

import { enviarFormData } from '../services/auth';

/** Clases compartidas por los controles del bloque. */
const CLASE_BOTON =
  'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-base cursor-pointer';
const CLASE_BOTON_PRIMARIO = `${CLASE_BOTON} bg-blue-700 text-white hover:bg-blue-800`;
const CLASE_BOTON_SECUNDARIO = `${CLASE_BOTON} border border-gray-300 bg-white text-gray-700 hover:bg-gray-50`;
const CLASE_BOTON_PELIGRO = `${CLASE_BOTON} border border-red-200 bg-white text-red-600 hover:bg-red-50`;

/** Opciones del bloque (callbacks: cada pantalla decide cuándo persistir). */
export interface OpcionesSeccionFoto {
  /** URL de la foto ya guardada (absoluta o relativa), o null si no tiene. */
  fotoActual?: string | null;
  /** Se invoca con el archivo elegido, ya sea de la cámara o de la galería. */
  alElegirArchivo: (archivo: File) => void;
  /** Se invoca al pulsar «🗑️ Eliminar foto». */
  alEliminar?: () => void;
  /** Clase extra para el contenedor del bloque. */
  clase?: string;
}

/** API del bloque montado: permite refrescar la miniatura desde la pantalla. */
export interface SeccionFotoPortada {
  nodo: HTMLElement;
  /** Muestra una foto YA persistida (o el estado vacío con url = null). */
  mostrarFoto: (url: string | null) => void;
  /** Vista previa local de un archivo elegido, antes de guardarlo. */
  mostrarArchivo: (archivo: File) => void;
  /** Título del bloque (el modal también edita ubicaciones / espacios). */
  establecerTitulo: (texto: string) => void;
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

/** Input de archivo con cámara trasera opcional (oculto, disparado por label). */
function entradaArchivo(conCamara: boolean): HTMLInputElement {
  const input = crear('input');
  input.type = 'file';
  input.accept = 'image/*';
  if (conCamara) input.setAttribute('capture', 'environment');
  input.className = 'hidden';
  return input;
}

/**
 * Monta el bloque «Foto del Contenedor / Mueble» y devuelve su API.
 * No hace red por sí solo: informa el archivo elegido o el pedido de borrado.
 */
export function crearSeccionFotoPortada(opciones: OpcionesSeccionFoto): SeccionFotoPortada {
  /** ObjectURL de la vista previa local (se revoca para no filtrar memoria). */
  let urlVista: string | null = null;

  const seccion = crear(
    'section',
    `rounded-xl border-2 border-blue-200 bg-blue-50/60 p-3 ${opciones.clase ?? ''}`.trim(),
  );
  seccion.setAttribute('aria-label', 'Foto del contenedor o mueble');
  const titulo = crear('p', 'mb-2 text-sm font-bold text-gray-800', '📷 Foto del Contenedor / Mueble');
  seccion.append(titulo);

  const fila = crear('div', 'flex items-start gap-3');
  const marco = crear(
    'div',
    'flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-gray-200 bg-white',
  );
  const imagen = crear('img', 'hidden h-full w-full object-cover');
  imagen.alt = 'Foto del contenedor';
  const vacio = crear('span', 'text-2xl', '🗃️');
  vacio.setAttribute('aria-hidden', 'true');
  marco.append(imagen, vacio);

  const columna = crear('div', 'min-w-0 flex-1');
  const acciones = crear('div', 'grid grid-cols-1 sm:grid-cols-2 gap-2');
  const pista = crear('p', 'mt-1 text-[11px] text-gray-500');
  columna.append(acciones, pista);
  fila.append(marco, columna);
  seccion.append(fila);

  /** Revoca la vista previa local anterior (nunca revoca URLs del backend). */
  function revocarVista(): void {
    if (urlVista) URL.revokeObjectURL(urlVista);
    urlVista = null;
  }

  /** Pinta la miniatura persistida o el recuadro vacío. */
  function fijarImagen(url: string | null): void {
    if (url) {
      imagen.src = url;
      imagen.classList.remove('hidden');
      vacio.classList.add('hidden');
      return;
    }
    imagen.removeAttribute('src');
    imagen.classList.add('hidden');
    vacio.classList.remove('hidden');
  }

  /** Label con ícono + texto que abre la cámara o el selector de archivos. */
  function accionArchivo(
    icono: string,
    texto: string,
    clase: string,
    conCamara: boolean,
  ): HTMLElement {
    const label = crear('label', clase);
    label.setAttribute('aria-label', texto);
    label.append(
      crear('span', 'text-base leading-none', icono),
      crear('span', '', texto),
    );
    const input = entradaArchivo(conCamara);
    input.addEventListener('change', () => {
      const archivo = input.files?.[0] ?? null;
      // Se limpia SIEMPRE: elegir el mismo archivo dos veces debe re-disparar.
      input.value = '';
      if (!archivo) return;
      mostrarArchivo(archivo);
      opciones.alElegirArchivo(archivo);
    });
    label.append(input);
    return label;
  }


  /** Botonera según el estado: con foto (cambiar/eliminar) o sin foto (subir). */
  function pintar(hayFoto: boolean): void {
    acciones.replaceChildren();
    if (hayFoto) {
      acciones.append(accionArchivo('📷', 'Cambiar foto', CLASE_BOTON_PRIMARIO, true));
      acciones.append(accionArchivo('🖼️', 'Elegir imagen', CLASE_BOTON_SECUNDARIO, false));
      const eliminar = crear('button', `${CLASE_BOTON_PELIGRO} sm:col-span-2`, '🗑️ Eliminar foto');
      eliminar.type = 'button';
      eliminar.setAttribute('aria-label', 'Eliminar la foto de portada');
      eliminar.addEventListener('click', () => {
        mostrarFoto(null);
        opciones.alEliminar?.();
      });
      acciones.append(eliminar);
      pista.textContent =
        'Esta foto se muestra como portada en la ficha del mueble y al escanear su QR.';
      return;
    }
    acciones.append(accionArchivo('📷', 'Tomar foto', CLASE_BOTON_PRIMARIO, true));
    acciones.append(accionArchivo('🖼️', 'Subir imagen', CLASE_BOTON_SECUNDARIO, false));
    pista.textContent =
      'Sin foto todavía: sacale una con el celular o elegí una imagen del dispositivo.';
  }

  /** Estado persistido: miniatura real o recuadro vacío. */
  function mostrarFoto(url: string | null): void {
    revocarVista();
    fijarImagen(url);
    pintar(Boolean(url));
  }

  /** Estado "por guardar": vista previa local del archivo elegido. */
  function mostrarArchivo(archivo: File): void {
    revocarVista();
    urlVista = URL.createObjectURL(archivo);
    fijarImagen(urlVista);
    pintar(true);
  }

  mostrarFoto(opciones.fotoActual ?? null);
  return {
    nodo: seccion,
    mostrarFoto,
    mostrarArchivo,
    establecerTitulo: (texto: string) => { titulo.textContent = texto; },
  };
}

/** Mensaje legible del error de DRF (campo `foto`, `detail` o el status HTTP). */
async function mensajeError(res: Response): Promise<string> {
  const datos = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (datos) {
    if (typeof datos.detail === 'string') return datos.detail;
    const foto = datos.foto;
    if (Array.isArray(foto) && typeof foto[0] === 'string') return foto[0];
    const primero = Object.values(datos).flat().find((valor) => typeof valor === 'string');
    if (typeof primero === 'string') return primero;
  }
  return `No se pudo guardar la foto (HTTP ${res.status}).`;
}

/**
 * PUT multipart de la portada. `valor` es el archivo a subir o `''` para
 * eliminarla. Devuelve la URL que expone el backend (o null si no la informó).
 */
async function enviarFoto(contenedorId: string, valor: File | ''): Promise<string | null> {
  const datos = new FormData();
  datos.append('foto', valor);
  const res = await enviarFormData(
    `/contenedores/${encodeURIComponent(contenedorId)}/`,
    datos,
    'PUT',
  );
  if (res.status === 401) throw new Error('Tu sesión venció. Volvé a iniciar sesión.');
  if (!res.ok) throw new Error(await mensajeError(res));
  const json = (await res.json().catch(() => null)) as { foto?: string | null } | null;
  return json?.foto ?? null;
}

/**
 * Sube (o reemplaza) la foto de portada del contenedor / mueble.
 * @returns URL de la foto ya persistida, o null si el backend no la devolvió.
 */
export async function subirFotoPortada(contenedorId: string, archivo: File): Promise<string | null> {
  return enviarFoto(contenedorId, archivo);
}

/** Elimina la foto de portada del contenedor / mueble. */
export async function eliminarFotoPortada(contenedorId: string): Promise<void> {
  await enviarFoto(contenedorId, '');
}
