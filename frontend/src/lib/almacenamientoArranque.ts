// =============================================================================
// ARRANQUE DE LA PANTALLA DE ALMACENAMIENTO (orquestación de módulos)
// -----------------------------------------------------------------------------
// El <script> de pages/almacenamiento.astro sólo importa y llama a esta función.
// Acá vive la secuencia EXACTA de arranque (misma que tenía la página) para
// sostener el límite de 400 líneas del archivo de UI y dejar el orden de
// inicialización en un único lugar documentado.
//
// Orden (no alterar sin verificar):
//   1. AlmacenamientoBoard  → tablero clásico (modal editar, drag&drop de stock).
//   2. initOffsetHeaderBandeja → canasta lateral anclada BAJO el header.
//   3. Canastas            → bandeja inferior/flotante y carga fina.
//   4. Mapa Estok          → lienzo de la casa (Nivel 1) + acciones de la
//                            cabecera de la propiedad («⚡ Usar plantilla» /
//                            «✏️ Editar»).
//   5. Visores             → habitación y contenedor grande.
//   6. Modo lienzo         → ✏️ Editar / 💾 Guardar.
//   7. Portales            → máquina de niveles recursiva (al final: monta los
//                            paneles del nivel raíz sobre los hosts ya listos).
// =============================================================================

import { AlmacenamientoBoard } from './almacenamientoBoard';
import { initMapaCasita } from './mapaCasitaNavegable';
import { initVisor } from './visorHabitacion';
import { initVisorContenedorGrande } from './visorContenedorGrande';
import { initBandeja } from './bandejaSinUbicar';
// BOTÓN PARA MINIMIZAR / DESPLEGAR LA BARRA LATERAL (móvil): alterna la clase
// `bandeja-colapsada` en <html>; no toca el lienzo ni el estado del tablero.
import { initBandejaColapsable } from './bandejaColapsable';
import { initBandejaCargaFina } from './bandejaCargaFina';
import { iniciarPortalesAlmacenamiento } from './portalesAlmacenamiento';
import { iniciarModoLienzo } from './modoLienzo';
import { initCajaDetalle } from './cajaDetalle';
import { initOffsetHeaderBandeja } from './layout/offsetHeaderBandeja';
import { initNuevaCajaModal } from './nuevaCajaModal';
// «📦 EN TRÁNSITO» · CARRITO DE MUDANZA TEMPORAL: zona Drag & Drop en la parte
// superior del panel derecho. Estado GLOBAL persistente (localStorage por Estok)
// para que el bulto apartado sobreviva a la navegación entre habitaciones,
// muebles y estantes, y salga solo de la lista al soltarse en el destino final.
import { initTransitoMudanza } from './transitoMudanzaZona';
// ACCIÓN «⚡ USAR PLANTILLA» de la cabecera de la propiedad: abre el Generador
// Visual Espacial del Nivel 1 (conteo de ambientes ➔ 4 maquetas ➔ habitaciones
// creadas y dibujadas en el lienzo). «✏️ Editar» sigue siendo el
// interruptor de edición in-place (data-modo-editar → iniciarModoLienzo).
import { initAccionesPropiedad } from './accionesPropiedadPlantillas';
// TOGGLE RÁPIDO «CAJA LLENA»: el badge de cada tarjeta del tablero alterna el
// estado con un PATCH parcial, sin abrir el modal de edición.
import { initCajaLlenaToggle } from './cajaLlenaToggle';
// MODAL «EDITAR OBJETO»: delegación global de clic sobre las MINIFOTOS de objeto
// de la cascada (tablero, Visor Contenedor Grande, contenido interno y grilla
// directa del Espacio Final). Modifica datos, cambia la ubicación o elimina el
// objeto sin salir de Almacenamiento.
import { initModalEditarObjeto } from './objetos/modalEditarObjeto';

/**
 * ARRANQUE CON GARANTÍA DE DOM LISTO: el render del lienzo «Mapa Estok» se
 * enlaza dentro de DOMContentLoaded para que la silueta dibuje de inmediato el
 * Nivel 1 (divisiones raíz del Estok activo). Si el script ya corre con el DOM
 * listo (módulo deferred), se ejecuta sin esperar.
 */
function alCargarDom(accion: () => void): void {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => accion());
  } else {
    accion();
  }
}

export function iniciarAlmacenamiento(): void {
  alCargarDom(() => {
    const tablero = new AlmacenamientoBoard();
    void tablero.init();
    // La canasta lateral flotante arranca SIEMPRE debajo de la barra de nav.
    initOffsetHeaderBandeja();
    // Botón de colapso de la barra lateral de almacenamiento (móvil): sólo
    // alterna la clase CSS `bandeja-colapsada` en <html>.
    initBandejaColapsable();

    initBandeja({
      contenedor: document.getElementById('bandejaContenido'),
      // Responsive dual: el MISMO módulo alimenta la barra horizontal del pie.
      contenedorMovil: document.getElementById('bandejaContenidoMovil'),
      // Y también el cuadrante derecho del visor cuando el nodo activo es un
      // «Espacio Único» (ambiente sin muebles internos).
      contenedorCuadrante: document.getElementById('canastaCuadranteContenido'),
      // Y el Panel Derecho cuando el nodo activo es una CAJA / CONTENEDOR: los
      // objetos disponibles para arrastrar dentro de la caja abierta.
      contenedorCaja: document.getElementById('bandejaCajaContenido'),
    });
    initVisorContenedorGrande({ contenedor: document.getElementById('visorContenedorGrande') });
    initMapaCasita({
      mapa: document.getElementById('mapaEstokPanel'),
      badge: document.getElementById('mapaJerarquicoBadge'),
    });
    // Acciones principales de la cabecera de la propiedad:
    //   ⚡ Usar plantilla  → Generador Visual Espacial 2D del Nivel 1.
    //   ✏️ Editar         → interruptor de edición (data-modo-editar).
    initAccionesPropiedad();
    initVisor();
    initBandejaCargaFina({ contenedor: document.getElementById('cargaFinaPanel') });
    initCajaDetalle({
      canvas: document.getElementById('cajaCanvas'),
      lista: document.getElementById('cajaObjetos'),
    });
    // Alta directa de contenedores: botón «+ Nueva Caja / Contenedor».
    initNuevaCajaModal();
    // Toggle rápido «Caja llena» desde el badge de cada tarjeta del tablero.
    initCajaLlenaToggle();
    // «📦 En tránsito» · carrito de mudanza temporal (parte superior del panel
    // derecho + canasta del pie + cuadrante del Espacio Final). Dropzone
    // receptora de cualquier objeto/caja y chips arrastrables hacia el lienzo o
    // la división de destino.
    initTransitoMudanza({
      hosts: [
        document.getElementById('transitoMudanzaHost'),
        document.getElementById('transitoMudanzaHostMovil'),
        // Nivel TERMINAL: el panel flotante se apaga y la cara derecha es el
        // cuadrante del Espacio Final. Mismo estado, un host más.
        document.getElementById('transitoMudanzaHostCuadrante'),
      ],
    });
    // MINIFOTOS DE OBJETO → MODAL DE EDICIÓN: una sola delegación global que
    // sobrevive a los re-render de los paneles (se reescriben por innerHTML).
    initModalEditarObjeto();
    // Modo ✏️ Editar ⇄ 💾 Guardar de los planos + navegación por PORTALES.
    iniciarModoLienzo();
    iniciarPortalesAlmacenamiento();
  });
}
