// =============================================================================
// DESTINO DE SUELTA SOBRE UN CHIP DE CAJA («guardar dentro»)
// -----------------------------------------------------------------------------
// PROBLEMA QUE RESUELVE
//   Los chips de la canasta «🧺 Elementos por ubicar» eran sólo ORIGEN de
//   arrastre: los únicos receptores eran el lienzo/visor y el panel del
//   contenedor abierto. Una caja recién creada —o convertida desde un
//   objeto-caja del alta por foto/IA— quedaba listada en «📦 Cajas y Muebles»
//   sin ninguna forma directa de guardarle cosas ADENTRO desde la canasta.
//
// REGLA ÚNICA
//   Soltar un bulto (objeto o caja) SOBRE el chip de una caja del inventario lo
//   guarda DENTRO de ella con la MISMA persistencia del motor espacial
//   (`guardarEnContenedor` → PUT `contenedor` / `parent_contenedor`). Es
//   RECURSIVO por construcción: una caja puede recibir otra caja, que a su vez
//   puede contener más bultos.
//
// AISLAMIENTO DE RECEPTORES
//   El host de la canasta es la dropzone de EXTRACCIÓN (devolver el bulto a
//   «por ubicar»). El chip corta la propagación del evento, así que la misma
//   suelta NUNCA se procesa dos veces con dos significados opuestos.
//
// Auth centralizada: la persistencia y los headers viven en
// lib/mapa/portales/transitoInterno.ts (getAuthHeaders + X-Estok-Id).
// =============================================================================

import {
  guardarEnContenedor,
  leerCargaArrastrada,
} from './mapa/portales/transitoInterno';

/** Clase de realce del chip mientras un bulto está suspendido encima. */
const CLASE_RECIBE = 'bandeja-chip-recibe';

/**
 * Conecta los chips marcados con `data-bandeja-destino` como receptores de
 * Drag & Drop. Idempotente por render: los hosts se reescriben por `innerHTML`
 * y los listeners viejos mueren con sus nodos.
 */
export function enlazarChipsDestino(hosts: HTMLElement[]): void {
  for (const host of hosts) {
    host.querySelectorAll<HTMLElement>('[data-bandeja-destino]').forEach((chip) => {
      const contenedorId = chip.dataset.bandejaDestino ?? '';
      if (!contenedorId) return;
      const nombre = chip.dataset.bandejaDestinoNombre ?? 'la caja';

      chip.addEventListener('dragover', (e) => {
        const de = e as DragEvent;
        // El chip ES el receptor: sin esto el host de la canasta se resaltaría
        // como zona de extracción mientras el gesto significa «guardar dentro».
        de.preventDefault();
        de.stopPropagation();
        if (de.dataTransfer) de.dataTransfer.dropEffect = 'move';
        chip.classList.add(CLASE_RECIBE);
      });

      chip.addEventListener('dragleave', () => {
        chip.classList.remove(CLASE_RECIBE);
      });

      chip.addEventListener('drop', (e) => {
        const de = e as DragEvent;
        chip.classList.remove(CLASE_RECIBE);
        const carga = leerCargaArrastrada(de);
        // Sin carga reconocible el evento sigue su curso (extracción del host).
        if (!carga) return;
        // Soltar la caja sobre su propio chip no es una operación.
        if (carga.id === contenedorId) {
          de.preventDefault();
          de.stopPropagation();
          return;
        }
        de.preventDefault();
        de.stopPropagation();
        void guardarEnContenedor(carga, {
          contenedorId,
          nombre,
          // Cajas/muebles del inventario: bloque monolítico sin casilleros
          // finos, así el bulto queda guardado DIRECTAMENTE dentro.
          tieneDivisiones: false,
          fila: null,
          col: null,
        });
      });
    });
  }
}
