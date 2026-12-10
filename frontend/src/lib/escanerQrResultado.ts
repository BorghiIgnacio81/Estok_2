// =============================================================================
// RESULTADO DEL ESCANEO · RENDER (contenido + ruta de ubicación completa)
// -----------------------------------------------------------------------------
// Construye el panel de resultado del modal con NODOS creados por código:
// nunca se inyecta HTML armado con datos de la API (nombres de objetos/cajas,
// categorías, etc.), así que no hay vector de XSS ni necesidad de escapar.
//
//   · Cabecera: nombre + insignia de tipo (Contenedor / Objeto) + descripción.
//   · Ruta: «📍 Habitación › Mueble › Caja» (ruta completa, no sólo el padre).
//   · Sub-cajas enlazadas a /contenedores/<id> y objetos a /objetos/<id>,
//     con acceso directo «✏️» a la edición de cada objeto del contenido.
//   · Pie: «✏️ Editar Caja / Contenedor» (destacado) + «Abrir ficha» + «Escanear otro».
//   · `pintarResultadoEliminado`: alerta de trazabilidad cuando el QR
//     corresponde a una caja/objeto ya eliminado.
// =============================================================================

import {
  fotoDeObjeto,
  formatearValor,
  type ContenedorApi,
  type ContenedorResuelto,
  type ObjetoApi,
} from './escanerQrContenido';
// ICONO ESTÁNDAR DE CAJA DE CARTÓN (fuente única) + regla ÚNICA de «Objeto
// declarado caja / caja llena»: la miniatura de respaldo de un contenedor NUNCA
// es el osito 🧸 de los objetos sueltos.
import { ICONO_CAJA } from './iconosFisicos';
import { esObjetoContenedor } from './taxonomiaContenedor';
import { textoQrEliminado, type QrEliminadoInfo } from './escanerQrEliminados';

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

/** Línea de ruta de ubicación con pin (📍) y el texto completo. */
function filaRuta(ruta: string): HTMLElement {
  const fila = crear('p', 'flex items-start gap-1.5 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[13px] font-semibold text-amber-900');
  const pin = crear('span', 'shrink-0', '📍');
  pin.setAttribute('aria-hidden', 'true');
  fila.append(pin, crear('span', 'min-w-0 break-words', ruta || 'Sin ubicación registrada'));
  return fila;
}

/**
 * PORTADA del mueble/caja escaneada: la foto real subida desde el modal de
 * edición. Sin foto no se dibuja nada (el encabezado conserva su tamaño).
 */
function portadaContenedor(foto?: string | null): HTMLElement | null {
  if (!foto) return null;
  const marco = crear('div', 'h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-gray-200 bg-gray-50');
  const img = crear('img', 'h-full w-full object-cover');
  img.src = foto;
  img.alt = 'Foto de portada';
  img.loading = 'lazy';
  marco.append(img);
  return marco;
}

/** Tarjeta superior del resultado: portada + nombre + tipo + descripción. */
function encabezadoResultado(
  nombre: string,
  tipo: string,
  descripcion: string,
  foto?: string | null,
): HTMLElement {
  const caja = crear('div', 'rounded-xl border border-gray-200 bg-white px-4 py-3');
  const fila = crear('div', 'flex items-start justify-between gap-2');
  fila.append(
    crear('h4', 'min-w-0 text-base font-bold text-gray-900 break-words', nombre),
    crear('span', 'shrink-0 rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-green-700', tipo),
  );
  const portada = portadaContenedor(foto);
  if (portada) {
    const cuerpo = crear('div', 'flex items-start gap-3');
    const datos = crear('div', 'min-w-0 flex-1');
    datos.append(fila);
    if (descripcion) datos.append(crear('p', 'mt-1 text-xs text-gray-500', descripcion));
    cuerpo.append(portada, datos);
    caja.append(cuerpo);
    return caja;
  }
  caja.append(fila);
  if (descripcion) caja.append(crear('p', 'mt-1 text-xs text-gray-500', descripcion));
  return caja;
}

/** Bloque con título de sección y sus filas (o el texto de vacío). */
function bloqueSeccion(titulo: string, filas: HTMLElement[], vacio: string): HTMLElement {
  const bloque = crear('div', 'space-y-1.5');
  bloque.append(crear('p', 'text-[11px] font-bold uppercase tracking-wide text-gray-400', titulo));
  if (filas.length) filas.forEach((fila) => bloque.append(fila));
  else bloque.append(crear('p', 'rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-500', vacio));
  return bloque;
}

/** Miniatura del objeto (o el ícono de respaldo). */
function miniaturaObjeto(objeto: ObjetoApi): HTMLElement {
  const foto = fotoDeObjeto(objeto);
  if (!foto) {
    // CAJA LLENA / OBJETO DECLARADO CAJA: el respaldo es la caja de cartón 📦,
    // nunca el osito 🧸 reservado a los objetos sueltos.
    const icono = esObjetoContenedor(objeto) ? ICONO_CAJA : '🧸';
    return crear('span', 'shrink-0 inline-flex h-10 w-10 items-center justify-center rounded-lg bg-gray-100 text-base', icono);
  }
  const img = crear('img', 'h-10 w-10 shrink-0 rounded-lg bg-gray-100 object-cover');
  img.src = foto;
  img.alt = '';
  img.loading = 'lazy';
  return img;
}

/** Fila enlazada de un objeto contenido (+ acceso directo a su edición). */
function filaObjeto(objeto: ObjetoApi): HTMLElement {
  const fila = crear('div', 'flex items-stretch gap-2');

  const enlace = crear('a', 'flex min-w-0 flex-1 items-center gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2 hover:bg-gray-50 transition-base');
  enlace.href = `/objetos/${objeto.id}`;
  const datos = crear('div', 'min-w-0 flex-1');
  datos.append(crear('p', 'truncate text-sm font-semibold text-gray-900', objeto.nombre));
  datos.append(crear('p', 'truncate text-[11px] text-gray-500', objeto.categoria_nombre || 'Sin categoría'));
  enlace.append(miniaturaObjeto(objeto), datos);
  enlace.append(crear('span', 'shrink-0 text-xs font-semibold text-gray-700', formatearValor(objeto.valor_estimado)));

  // Edición inmediata de la LISTA DE CONTENIDO: cada objeto del interior se
  // corrige sin salir del escáner (ficha de edición ya existente del proyecto).
  const editar = crear('a', 'shrink-0 inline-flex w-10 items-center justify-center rounded-lg border border-gray-200 bg-white text-sm hover:bg-gray-50 transition-base', '✏️');
  editar.href = `/objetos/${objeto.id}/editar`;
  editar.title = `Editar «${objeto.nombre}»`;
  editar.setAttribute('aria-label', `Editar ${objeto.nombre}`);

  fila.append(enlace, editar);
  return fila;
}

/** Fila enlazada de una sub-caja del contenedor. */
function filaSubcontenedor(sub: ContenedorApi): HTMLElement {
  const enlace = crear('a', 'flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 hover:bg-amber-100 transition-base');
  enlace.href = `/contenedores/${sub.id}`;
  enlace.append(crear('span', 'shrink-0 inline-flex h-10 w-10 items-center justify-center rounded-lg bg-amber-100 text-base', '📦'));
  const datos = crear('div', 'min-w-0 flex-1');
  datos.append(crear('p', 'truncate text-sm font-semibold text-gray-900', sub.nombre));
  datos.append(crear('p', 'text-[11px] text-gray-500', `${sub.objetos_count ?? 0} objetos`));
  enlace.append(datos);
  return enlace;
}

/** Opciones del pie del resultado (ficha, edición en caliente y reintento). */
interface OpcionesPie {
  /** Ficha completa de la entidad (se omite en el panel de eliminados). */
  href?: string;
  etiqueta?: string;
  alEscanearOtro: () => void;
  /** Sólo para CAJAS/CONTENEDORES: abre el editor in-situ. */
  alEditar?: () => void;
}

/**
 * Pie del resultado.
 *
 * «✏️ Editar Caja / Contenedor» es el botón DESTACADO (primera fila, ancho
 * completo): la edición inmediata es la acción principal tras escanear. Debajo
 * van la ficha completa y «🔄 Escanear otro».
 */
function pieResultado({ href, etiqueta, alEscanearOtro, alEditar }: OpcionesPie): HTMLElement {
  const pie = crear('div', 'space-y-2 pt-1');

  if (alEditar) {
    const editar = crear('button', 'w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-3 text-sm font-bold text-white shadow-md hover:from-amber-600 hover:to-orange-600 transition-base', '✏️ Editar Caja / Contenedor');
    editar.type = 'button';
    editar.addEventListener('click', alEditar);
    pie.append(editar);
  }

  const fila = crear('div', 'flex flex-col sm:flex-row gap-2');
  if (href) {
    const abrir = crear('a', 'flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 transition-base', etiqueta || '🔎 Abrir ficha completa');
    abrir.href = href;
    fila.append(abrir);
  }
  const otro = crear('button', 'flex-1 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition-base', '🔄 Escanear otro');
  otro.type = 'button';
  otro.addEventListener('click', alEscanearOtro);
  fila.append(otro);

  pie.append(fila);
  return pie;
}

/**
 * Pinta el resultado de una CAJA escaneada dentro del host del modal.
 * Devuelve el nombre de la caja para el estado `aria-live`.
 */
export function pintarResultadoContenedor(
  host: HTMLElement,
  datos: ContenedorResuelto,
  alEscanearOtro: () => void,
  alEditar?: () => void,
): string {
  const { contenedor, ruta, contenido } = datos;

  const bloque = crear('div', 'space-y-3');
  bloque.append(encabezadoResultado(
    contenedor.nombre,
    'Contenedor',
    contenedor.descripcion || '',
    contenedor.foto ?? null,
  ));
  bloque.append(filaRuta(ruta));

  if (contenido.subcontenedores.length) {
    bloque.append(bloqueSeccion(
      `Sub-contenedores · ${contenido.subcontenedores.length}`,
      contenido.subcontenedores.map(filaSubcontenedor),
      '',
    ));
  }

  bloque.append(bloqueSeccion(
    `Contenido · ${contenido.objetos.length} objetos`,
    contenido.objetos.map(filaObjeto),
    contenido.subcontenedores.length
      ? 'No hay objetos sueltos: el contenido está dentro de las sub-cajas.'
      : 'Esta caja está vacía.',
  ));
  bloque.append(pieResultado({
    href: `/contenedores/${contenedor.id}`,
    etiqueta: '🔎 Abrir ficha completa',
    alEscanearOtro,
    alEditar,
  }));

  host.replaceChildren(bloque);
  host.classList.remove('hidden');
  return contenedor.nombre;
}

/**
 * Pinta el resultado de un OBJETO escaneado dentro del host del modal.
 * Devuelve el nombre del objeto para el estado `aria-live`.
 */
export function pintarResultadoObjeto(
  host: HTMLElement,
  objeto: ObjetoApi,
  alEscanearOtro: () => void,
): string {
  const bloque = crear('div', 'space-y-3');
  bloque.append(encabezadoResultado(objeto.nombre, 'Objeto', objeto.categoria_nombre || 'Sin categoría'));
  bloque.append(filaRuta(objeto.ubicacion_display || ''));
  bloque.append(filaObjeto(objeto));
  bloque.append(pieResultado({
    href: `/objetos/${objeto.id}`,
    etiqueta: '🔎 Abrir ficha completa',
    alEscanearOtro,
  }));

  host.replaceChildren(bloque);
  host.classList.remove('hidden');
  return objeto.nombre;
}

/**
 * Alerta de TRAZABILIDAD para el QR de un elemento ya eliminado.
 *
 * Reemplaza el genérico «no se encontró» por la ficha del historial:
 * «El QR corresponde a la caja «Caja 4» que fue eliminada el 03/12/2026 por Ygumy44.»
 * Devuelve el nombre original para el estado `aria-live`.
 */
export function pintarResultadoEliminado(
  host: HTMLElement,
  info: QrEliminadoInfo,
  alEscanearOtro: () => void,
): string {
  const bloque = crear('div', 'space-y-3');

  const alerta = crear('div', 'rounded-xl border-2 border-red-200 bg-red-50 px-4 py-3');
  const titulo = crear('p', 'flex items-center gap-2 text-sm font-bold text-red-800');
  const icono = crear('span', '', '🗑️');
  icono.setAttribute('aria-hidden', 'true');
  titulo.append(icono, crear('span', '', 'QR de un elemento eliminado'));
  alerta.append(titulo);
  alerta.append(crear('p', 'mt-1 text-[13px] font-medium leading-snug text-red-900', textoQrEliminado(info)));

  const esObjeto = (info.tipo_entidad || '').toLowerCase() === 'objeto';
  const detalle = crear('dl', 'mt-3 space-y-1 rounded-lg bg-white/70 px-3 py-2 text-[11px] text-gray-600');
  const filas: Array<[string, string]> = [
    ['Tipo', esObjeto ? 'Objeto' : 'Caja / Contenedor'],
    ['Elemento', info.nombre_original || 'Sin nombre'],
  ];
  if (info.ubicacion_original) filas.push(['Estaba en', info.ubicacion_original]);
  if (info.eliminado_por) filas.push(['Eliminado por', info.eliminado_por]);
  filas.forEach(([clave, valor]) => {
    const fila = crear('div', 'flex items-start justify-between gap-3');
    fila.append(crear('dt', 'font-semibold text-gray-500', clave));
    fila.append(crear('dd', 'min-w-0 break-words text-right font-semibold text-gray-800', valor));
    detalle.append(fila);
  });
  alerta.append(detalle);

  bloque.append(alerta);
  bloque.append(pieResultado({ alEscanearOtro }));

  host.replaceChildren(bloque);
  host.classList.remove('hidden');
  return info.nombre_original || '';
}
