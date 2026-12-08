// =============================================================================
// TARJETA XL «HERO CARD» DEL CARRUSEL DE OBJETOS · capa 100% PURA
// -----------------------------------------------------------------------------
// Extraída de carruselObjetosRender.ts (disciplina de modularidad: ningún
// archivo de UI supera las 400 líneas). Compone UNA tarjeta de exhibición por
// objeto para el 4º modo de vista de /objetos («🎠 Carrusel XL»).
//
// QUÉ MUESTRA (toda la información registrada que entrega la API del listado)
//   · FOTO GRANDE (o el ícono canónico de la categoría como placeholder:
//     `fotoDe` nunca devuelve una URL vacía), con los chips de categoría /
//     publicación y el contador «3 / 15» sobre la imagen.
//   · Nombre + VALOR ESTIMADO (único importe que registra el contrato del
//     listado: `valor_estimado`).
//   · Badges: estado de conservación, decisión y contenedor que lo aloja.
//   · DESCRIPCIÓN / NOTAS (`descripcion`).
//   · FICHA: categoría, conservación, modo/decisión, estado de carga, casillero
//     (F·C) y FECHAS (registro + última actualización).
//   · UBICACIÓN: breadcrumb con flechas («Propiedad ➔ Habitación ➔ Mueble ➔
//     División») + HUECO del minimapa/croquis de la posición real.
//   · Acciones: Ver ficha · Editar/Eliminar (delegaciones globales existentes)
//     · «🗺️ Ver en el mapa» (contrato único `urlMapaContenedor`).
//
// HUECO DEL MINIMAPA: esta tarjeta es PURA (no consulta ni dibuja planos), así
// que emite un contenedor vacío con la identidad espacial del objeto
// (`data-ubicacion` / `data-contenedor`) que rellena la capa de DOM
// lib/objetos/carruselObjetosMinimapas.ts con el motor ÚNICO de minimapas
// (rutaCajaMinimapas.resolverRutaGeografica).
//
// NOTA DE HONESTIDAD (dato que NO existe): el modelo `Objeto` no tiene ningún
// campo de «modo de adquisición» (verificado sobre el modelo completo). Lo más
// cercano que SÍ está registrado es la DECISIÓN del dueño (`owner_action`:
// Vender · Conservar · Donar · Tirar · Mudar) y el ESTADO DE CARGA (`completo`
// · `incompleto` · `pendiente_ia`): la ficha los muestra como «Modo / Decisión»
// y «Carga», nunca un dato inventado.
// =============================================================================

import { escapeHtml as esc } from '../escapeHtml';
// Chips, foto canónica y etiquetas del inventario (fuente única compartida con
// las tarjetas, la tabla y la lista móvil: ninguna regla se duplica acá).
import {
  chipCategoria,
  chipDecision,
  chipEstado,
  chipPublicado,
  ETIQUETA_DECISION,
  ETIQUETA_ESTADO,
  fotoDe,
} from '../listadoObjetosPiezas';
import type { ObjetoArbol } from '../listadoObjetosPiezas';
// Insignia «📦 En Caja 02» del contenedor que aloja el objeto.
import { badgeContenedorHtml } from '../listadoObjetosEnContenedor';
// Importes: helper ÚNICO del frontend («$1.234,56»).
import { formatearMoneda } from '../formatoMoneda';
// Fechas: helper ÚNICO del frontend (mismo criterio que la tabla compacta).
import { fechaCortaSinZona } from '../../utils/formatoFecha';
// Enlace profundo al mapa espacial: contrato ÚNICO de la URL.
import { urlMapaContenedor } from '../mapa/rutaMapaAlmacenamiento';
// Pin rojo de ubicación: ancla visual de TODA cadena geográfica del inventario.
import { PIN_UBICACION_HTML } from '../rutaGeograficaWidget';

/** Aviso final del backend cuando el objeto no tiene ninguna referencia física. */
const TEXTO_CONTENEDOR_AUSENTE = 'Contenedor ausente';

/** Texto de la tarjeta cuando no hay ruta jerárquica que mostrar. */
const TEXTO_SIN_UBICACION = 'Sin ubicación registrada';

/** Texto cuando el objeto no tiene ninguna decisión registrada. */
const TEXTO_SIN_DECISION = 'Sin decisión';

/** Texto cuando el objeto no tiene descripción cargada. */
const TEXTO_SIN_NOTAS = 'Sin descripción ni notas registradas.';

/** Etiquetas del estado de carga (espejo de Objeto.ESTADO_CARGA_CHOICES). */
const ETIQUETA_CARGA: Record<string, string> = {
  completo: 'Carga completa',
  incompleto: 'Carga incompleta',
  pendiente_ia: 'Pendiente de IA',
};


/**
 * Niveles REALES de la ruta del objeto («Habitación · Espacio · Mueble · Caja»).
 *
 * El backend los entrega separados por «·» en `ubicacion_display`; se aceptan
 * también los separadores de flecha por si el contrato cambia. Sin ruta (o con
 * el aviso «Contenedor ausente») devuelve una lista vacía: la tarjeta muestra
 * «Sin ubicación registrada» en vez de inventar un nivel.
 */
function nivelesUbicacion(obj: ObjetoArbol): string[] {
  const ruta = String(
    obj.ubicacion_display || obj.ubicacion_nombre || obj.contenedor_etiqueta || '',
  ).trim();
  if (!ruta || ruta === TEXTO_CONTENEDOR_AUSENTE) return [];
  return ruta
    .split(/\s*(?:·|>|→|➔)\s*/)
    .map((nivel) => nivel.trim())
    .filter((nivel) => nivel !== '' && nivel !== TEXTO_CONTENEDOR_AUSENTE);
}

/**
 * HUECO del minimapa/croquis de la ubicación.
 *
 * La tarjeta es pura: sólo emite el contenedor vacío con la identidad espacial
 * del objeto (`data-ubicacion` = ambiente, `data-contenedor` = pieza más
 * profunda). lib/objetos/carruselObjetosMinimapas.ts lo rellena con la fila de
 * minimapas del motor ÚNICO (rutaCajaMinimapas.resolverRutaGeografica) y lo
 * retira si no hay geometría real. Sin referencias espaciales no se emite el
 * hueco: nunca un cajón vacío.
 */
function huecoMinimapasHtml(obj: ObjetoArbol): string {
  const ubicacion = String(obj.ubicacion ?? '').trim();
  const contenedor = String(obj.contenedor ?? '').trim();
  if (!ubicacion && !contenedor) return '';
  return '<div class="carrusel-xl__minimapas" data-carrusel-minimapas'
    + ' data-ubicacion="' + esc(ubicacion) + '"'
    + ' data-contenedor="' + esc(contenedor) + '"'
    + ' aria-label="Croquis de la ubicación del objeto"></div>';
}

/**
 * CADENA de niveles como chips con flechas («Propiedad ➔ Habitación ➔ Mueble ➔
 * División»). Se exporta porque la capa de DOM (carruselObjetosMinimapas.ts) la
 * reutiliza para reemplazar la cadena de la API por la COMPLETA del motor
 * geográfico (que agrega el nivel de la propiedad/planta) sin duplicar markup.
 */
export function nivelesRutaHtml(niveles: string[]): string {
  return '<div class="carrusel-xl__ruta-cadena" data-carrusel-ruta>'
    + niveles
      .map((nivel) => '<span class="carrusel-xl__nivel" title="' + esc(nivel) + '">'
        + esc(nivel) + '</span>')
      .join('<span class="carrusel-xl__flecha-nivel" aria-hidden="true">➔</span>')
    + '</div>';
}

/** CADENA DE UBICACIÓN con flechas («Habitación ➔ Mueble ➔ Caja») + minimapas. */
function cadenaUbicacionHtml(obj: ObjetoArbol): string {
  const niveles = nivelesUbicacion(obj);
  const contenido = niveles.length === 0
    ? '<p class="carrusel-xl__sin-ubicacion">' + esc(TEXTO_SIN_UBICACION) + '</p>'
    : nivelesRutaHtml(niveles);
  return '<section class="carrusel-xl__ruta" aria-label="Ubicación del objeto">'
    + '<span class="carrusel-xl__ruta-etiqueta">' + PIN_UBICACION_HTML + 'Ubicación</span>'
    + contenido
    + huecoMinimapasHtml(obj)
    + '</section>';
}

/** Casillero «F2 · C3» dentro de la grilla del contenedor ('' si no tiene). */
function casilleroTexto(obj: ObjetoArbol): string {
  const fila = Number(obj.parent_grid_row);
  const columna = Number(obj.parent_grid_col);
  const partes: string[] = [];
  if (Number.isFinite(fila) && fila > 0) partes.push('F' + fila);
  if (Number.isFinite(columna) && columna > 0) partes.push('C' + columna);
  return partes.join(' · ');
}

/** Un par etiqueta/valor de la ficha técnica. */
function datoHtml(etiqueta: string, valor: string): string {
  return '<div class="carrusel-xl__dato">'
    + '<dt class="carrusel-xl__dato-etiqueta">' + esc(etiqueta) + '</dt>'
    + '<dd class="carrusel-xl__dato-valor">' + esc(valor) + '</dd>'
    + '</div>';
}

/**
 * FICHA TÉCNICA: todos los datos registrados que entrega la API del listado.
 * Los pares sin dato real se omiten (nunca se imprime «null» ni un guion
 * decorativo), salvo Conservación y Modo/Decisión, que estructuran la lectura
 * y muestran su texto por defecto.
 */
function fichaHtml(obj: ObjetoArbol): string {
  const categoria = String(obj.categoria_nombre || '').trim() || 'Sin categoría';
  const estado = ETIQUETA_ESTADO[String(obj.estado_conservacion || '')]?.texto || 'Sin registrar';
  const decision = ETIQUETA_DECISION[String(obj.owner_action || '')]?.texto || TEXTO_SIN_DECISION;
  const carga = ETIQUETA_CARGA[String(obj.estado_carga || '')] || '';
  const casillero = casilleroTexto(obj);
  const registro = fechaCortaSinZona(obj.fecha_registro, '');
  const actualizacion = fechaCortaSinZona(obj.updated_at, '');

  return '<dl class="carrusel-xl__ficha">'
    + datoHtml('Categoría', categoria)
    + datoHtml('Conservación', estado)
    + datoHtml('Modo / Decisión', decision)
    + (carga ? datoHtml('Carga', carga) : '')
    + (casillero ? datoHtml('Casillero', casillero + ' del contenedor') : '')
    + (registro ? datoHtml('Registrado', registro) : '')
    + (actualizacion ? datoHtml('Actualizado', actualizacion) : '')
    + '</dl>';
}

/** DESCRIPCIÓN / NOTAS reales del objeto (`descripcion` del modelo). */
function notasHtml(obj: ObjetoArbol): string {
  const notas = String(obj.descripcion || '').trim();
  return '<section class="carrusel-xl__notas" aria-label="Descripción del objeto">'
    + '<h4 class="carrusel-xl__notas-titulo">📝 Descripción / Notas</h4>'
    + '<p class="carrusel-xl__notas-texto'
    + (notas ? '' : ' carrusel-xl__notas-texto--vacio') + '">'
    + esc(notas || TEXTO_SIN_NOTAS) + '</p>'
    + '</section>';
}

/** Bloque de acciones: ficha · editar · ver en el mapa · eliminar. */
function accionesHtml(id: string, nombre: string, mapaUrl: string): string {
  return '<footer class="carrusel-xl__acciones">'
    + '<a class="carrusel-xl__accion carrusel-xl__accion--principal" '
    + 'href="/objetos/' + id + '">👁 Ver ficha</a>'
    + '<a class="carrusel-xl__accion" href="/objetos/' + id + '/editar" '
    + 'data-objeto-editar="' + id + '"'
    + ' title="Editar «' + nombre + '» (datos, ubicación o eliminar)">✏️ Editar</a>'
    + '<a class="carrusel-xl__accion" href="' + mapaUrl + '"'
    + ' title="Abrir la posición de este objeto en el mapa de Almacenamiento">'
    + '<span aria-hidden="true">🗺️</span> Ver en el mapa</a>'
    + '<button type="button" class="carrusel-xl__accion carrusel-xl__accion--eliminar js-eliminar-objeto"'
    + ' data-id="' + id + '" data-nombre="' + nombre + '"'
    + ' title="Eliminar «' + nombre + '»">🗑️ Eliminar</button>'
    + '</footer>';
}


/**
 * TARJETA XL «HERO CARD» de un objeto: ocupa casi toda la pantalla
 * (min-h-[75vh] en styles/carrusel-objetos.css, ancho máximo 64rem).
 *
 * La FOTO y la acción «Editar» llevan `data-objeto-editar="<id>"`: la
 * delegación global de lib/objetos/modalEditarObjeto.ts intercepta el clic y
 * abre el modal de edición/borrado sin salir del listado (el enlace a
 * `/objetos/{id}/editar` queda como navegación de respaldo sin JavaScript).
 * El botón Eliminar usa `js-eliminar-objeto`, la MISMA puerta de soft delete
 * que las tarjetas y la tabla compacta.
 */
export function tarjetaObjetoHtml(obj: ObjetoArbol, indice: number, total: number): string {
  const id = esc(obj.id);
  const nombre = esc(obj.nombre || 'Sin nombre');
  const disparador = 'data-objeto-editar="' + id + '" '
    + 'title="Editar «' + nombre + '» (datos, ubicación o eliminar)"';
  const mapaUrl = esc(urlMapaContenedor(obj.contenedor));

  return '<article class="carrusel-xl" data-carrusel-slide role="group"'
    + ' aria-roledescription="objeto" aria-label="' + (indice + 1) + ' de ' + total
    + ': ' + nombre + '">'
    // 1) FOTO PROTAGONISTA (o ícono canónico de la categoría como placeholder).
    + '<div class="carrusel-xl__foto" ' + disparador + '>'
    + '<img class="carrusel-xl__imagen" src="' + fotoDe(obj) + '" alt="' + nombre + '"'
    + ' loading="lazy" decoding="async" draggable="false" />'
    + '<div class="carrusel-xl__foto-chips">' + chipCategoria(obj) + chipPublicado(obj) + '</div>'
    + '<span class="carrusel-xl__foto-posicion" aria-hidden="true">'
    + (indice + 1) + ' / ' + total + '</span>'
    + '</div>'
    // 2) CUERPO: nombre + valor · badges · notas · ficha · ubicación · acciones.
    + '<div class="carrusel-xl__cuerpo">'
    + '<div class="carrusel-xl__encabezado">'
    + '<h3 class="carrusel-xl__nombre"><a href="/objetos/' + id + '">' + nombre + '</a></h3>'
    + '<span class="carrusel-xl__precio" title="Valor estimado registrado del objeto">'
    + esc(formatearMoneda(obj.valor_estimado)) + '</span>'
    + '</div>'
    + '<div class="carrusel-xl__meta">'
    + chipEstado(obj) + chipDecision(obj) + badgeContenedorHtml(obj)
    + '</div>'
    + notasHtml(obj)
    + fichaHtml(obj)
    + cadenaUbicacionHtml(obj)
    + accionesHtml(id, nombre, mapaUrl)
    + '</div>'
    + '</article>';
}

