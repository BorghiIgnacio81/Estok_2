// =============================================================================
// MINIFOTO CUADRADA DE UN OBJETO · FUENTE ÚNICA DE LAS LISTAS Y TARJETAS
// -----------------------------------------------------------------------------
// REGLA VISUAL ÚNICA: si el objeto tiene FOTO REAL, todas las superficies del
// inventario (tarjetas del listado, tabla compacta, viñetas del árbol, chips del
// Visor de Habitación / Contenedor Grande, grilla directa del Espacio Final y
// filas de «Ver contenido interno») renderizan una MINIFOTO con `object-cover`
// en lugar del ícono genérico. Sin foto se conserva el ícono representativo de
// la categoría (/fluffy-objeto.webp · /mueble.webp, ver lib/iconoObjeto.ts):
// nunca queda un hueco vacío ni un «undefined» en el `src`.
//
// La API entrega la foto con distintos NOMBRES según el endpoint, y todos son
// válidos (orden de prioridad):
//   · `foto_principal` → árbol de inventario y padrón de objetos (list serializer)
//   · `foto`           → padrón de portales (ObjetoDto) y contenedores/cajas
//   · `imagen_url`     → contratos legacy / integraciones
// Por eso la resolución vive acá y ningún consumidor la vuelve a escribir.
// =============================================================================

import { escapeHtml } from '../escapeHtml';
// ICONO CANÓNICO DEL OBJETO según su categoría (fuente única del fallback).
import { iconoDeObjeto } from '../iconoObjeto';

/** Campos que puede exponer un objeto para resolver su imagen. */
export interface ObjetoConImagen {
  /** Foto real (list serializer del árbol de inventario). */
  foto_principal?: string | null;
  /** Foto real (padrón de portales / contenedores). */
  foto?: string | null;
  /** URL de imagen legacy / integraciones. */
  imagen_url?: string | null;
  /** Galería del DETALLE del objeto (la primera es la principal). */
  fotos?: Array<{ imagen?: string | null }> | null;
  /** Categoría visible: decide el ícono de respaldo. */
  categoria_nombre?: string | null;
  /** Categoría normalizada por el backend («muebles y estructuras moviles»). */
  categoria_slug?: string | null;
  [clave: string]: any;
}

/** URL de la FOTO REAL del objeto ('' si no tiene ninguna cargada). */
export function fotoRealObjeto(obj: ObjetoConImagen | null | undefined): string {
  const candidatos = [
    obj?.foto_principal,
    obj?.foto,
    obj?.imagen_url,
    // DETALLE (`GET /api/objetos/{id}/`): la galería llega ordenada con la
    // principal primero, así que su primera imagen es la portada.
    Array.isArray(obj?.fotos) ? obj?.fotos[0]?.imagen : '',
  ];
  for (const candidato of candidatos) {
    const url = String(candidato ?? '').trim();
    if (url) return url;
  }
  return '';
}

/** ¿El objeto cuenta con foto real? (false = se dibuja el ícono de categoría). */
export function tieneFotoObjeto(obj: ObjetoConImagen | null | undefined): boolean {
  return fotoRealObjeto(obj) !== '';
}

/**
 * Imagen a renderizar: foto real o, en su defecto, el ícono canónico de la
 * categoría del objeto. Siempre devuelve una URL válida (nunca '').
 */
export function urlImagenObjeto(obj: ObjetoConImagen | null | undefined): string {
  return (
    fotoRealObjeto(obj) ||
    iconoDeObjeto(obj?.categoria_nombre ?? null, obj?.categoria_slug ?? null)
  );
}

/** Opciones del `<img>` de minifoto. */
export interface OpcionesMinifoto {
  /** Clases del contenedor de la imagen (default: w-8 h-8 rounded-md object-cover). */
  clases?: string;
  /** Texto alternativo (por defecto vacío: el nombre lo muestra la tarjeta). */
  alt?: string;
  /** Atributos extra ya escapados (ej. `draggable="false"`). */
  atributos?: string;
  /** `true` = carga inmediata (imágenes above the fold); default lazy. */
  inmediata?: boolean;
}

/**
 * `<img>` de MINIFOTO del objeto: cuadrada/redondeada con `object-cover` cuando
 * hay foto real, o el ícono de su categoría como respaldo. Es la única forma de
 * pintar la imagen de un objeto en las listas: no se duplica el markup.
 */
export function minifotoObjetoHtml(
  obj: ObjetoConImagen | null | undefined,
  opciones: OpcionesMinifoto = {},
): string {
  const clases = opciones.clases ?? 'w-8 h-8 rounded-md object-cover shrink-0 bg-slate-100';
  const carga = opciones.inmediata ? '' : ' loading="lazy"';
  const extra = opciones.atributos ? ' ' + opciones.atributos : '';
  return (
    '<img src="' + escapeHtml(urlImagenObjeto(obj)) + '"'
    + ' alt="' + escapeHtml(opciones.alt ?? '') + '"'
    + ' class="' + clases + '"'
    + carga + extra + ' />'
  );
}
