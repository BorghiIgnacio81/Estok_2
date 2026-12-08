// =============================================================================
// MINIMAPAS DE LA TARJETA XL DEL CARRUSEL · capa de DOM
// -----------------------------------------------------------------------------
// Rellena el hueco `[data-carrusel-minimapas]` que emite la tarjeta pura
// (lib/objetos/carruselObjetosTarjeta.ts) con la fila de minimapas del motor
// ÚNICO de la física espacial (lib/rutaCajaMinimapas.resolverRutaGeografica):
// casita de la planta + plano proporcional de los ambientes + mueble/división,
// con la POSICIÓN exacta del objeto resaltada en naranja.
//
// CONTRATO:
//  · El contexto geográfico lo carga la fuente única (cargarContextoRutaCaja,
//    idempotente y ya pedida por el arranque del listado): acá no hay fetch ni
//    headers de auth propios (regla del proyecto: auth sólo en services/auth).
//  · Sin geometría real el hueco se ELIMINA: la tarjeta conserva su breadcrumb
//    de texto y nunca muestra un plano inventado ni un cajón vacío.
//  · Cada re-render reemplaza el slider entero, así que antes de escribir se
//    verifica que el nodo siga conectado al documento (guarda anti-race).
// =============================================================================

import { cargarContextoRutaCaja, resolverRutaGeografica } from '../rutaCajaMinimapas';
// Constructor de la cadena de chips (fuente única del breadcrumb de la tarjeta).
import { nivelesRutaHtml } from './carruselObjetosTarjeta';

/** Atributo del hueco que emite la tarjeta (contrato con la capa pura). */
const ATRIBUTO_HUECO = 'data-carrusel-minimapas';

/**
 * Completa el BREADCRUMB de la tarjeta con la ruta COMPLETA del motor
 * geográfico («Propiedad ➔ Habitación ➔ Mueble ➔ División»).
 *
 * La tarjeta pura arranca con la cadena que entrega la API
 * (`ubicacion_display`, sin el nivel de la propiedad/planta). Cuando el
 * contexto geográfico resuelve MÁS niveles, se reemplaza por la cadena
 * completa; si no aporta ninguno nuevo se conserva la de la API (nunca se
 * degrada la información ya visible).
 */
function actualizarBreadcrumb(hueco: HTMLElement, texto: string): void {
  const cadena = hueco.closest('.carrusel-xl')?.querySelector<HTMLElement>('[data-carrusel-ruta]');
  if (!cadena) return;
  const niveles = texto.split(/\s*>\s*/).map((nivel) => nivel.trim()).filter(Boolean);
  const actuales = cadena.querySelectorAll('.carrusel-xl__nivel').length;
  if (niveles.length <= actuales) return;
  // Se reemplaza el nodo completo (nivelesRutaHtml ya devuelve su contenedor).
  cadena.outerHTML = nivelesRutaHtml(niveles);
}

/**
 * Rellena los minimapas de las tarjetas del slider. Se llama después de cada
 * volcado del HTML (lib/objetos/carruselObjetosVista.ts) y NO bloquea el
 * render: el contexto geográfico ya suele estar cargado, así que resuelve al
 * instante y sin parpadeo.
 */
export function rellenarMinimapasCarrusel(host: HTMLElement | null): void {
  if (!host) return;
  const huecos = Array.from(host.querySelectorAll<HTMLElement>('[' + ATRIBUTO_HUECO + ']'));
  if (huecos.length === 0) return;
  void cargarContextoRutaCaja()
    .then(() => {
      for (const hueco of huecos) {
        // El slider pudo re-renderizarse mientras llegaba el contexto.
        if (!hueco.isConnected) continue;
        const ruta = resolverRutaGeografica(
          {
            ubicacion: (hueco.getAttribute('data-ubicacion') || '').trim() || null,
            contenedor: (hueco.getAttribute('data-contenedor') || '').trim() || null,
          },
          // Sólo el ÚLTIMO nivel va en naranja: la tarjeta muestra la POSICIÓN
          // exacta del objeto, no toda la cadena como «activa».
          { todosActivos: false },
        );
        actualizarBreadcrumb(hueco, ruta.texto);
        if (!ruta.minimapas) {
          hueco.remove();
          continue;
        }
        hueco.innerHTML = ruta.minimapas;
      }
    })
    .catch(() => {
      // Sin contexto geográfico la tarjeta sigue mostrando el breadcrumb de
      // texto: el carrusel nunca queda bloqueado por el croquis.
      for (const hueco of huecos) if (hueco.isConnected) hueco.remove();
    });
}
