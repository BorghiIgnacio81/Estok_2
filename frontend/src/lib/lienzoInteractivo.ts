// =============================================================================
// LIENZO INTERACTIVO RECURSIVO - edición in-place compartida entre niveles
// -----------------------------------------------------------------------------
// Motor genérico que abstrae las capacidades de edición en caliente para que se
// ejecuten de forma IDÉNTICA en cualquier lienzo que declare los atributos de
// contrato:
//   - Renombrar    : [data-inplace-renombrar] (etiqueta de nombre clicable).
//   - Resizing     : [data-inplace-resize] (tirador) sobre [data-inplace-card].
// Consumido por:
//   - Nivel 2 : Visor de Habitación (muebles grandes)    → visorHabitacion.
//   - Nivel 3 : Visor de Contenedor Grande (estanterías) → visorContenedorGrande.
// La geometría ELÁSTICA libre (arrastre/resize con colisiones y fusión) vive en
// plantaUnicaArrastre.ts. La persistencia (PUT multi-tenant) NO vive acá: cada
// nivel inyecta su callback y decide la geometría de su lienzo.
// =============================================================================

import { blindarTiradorTactil, contenerGestoTactil, crearPintorFrame } from './pintorFrame';
import { iniciarBloqueoResize } from './bloqueoScrollGesto';
// Bloqueo EXPLÍCITO de edición de espacio: mientras el nombre/tamaño viaja por
// la red, ningún panel puede repintarse y destruir el campo enfocado.
import { iniciarEdicionEspacio } from './edicionEspacioActiva';
import { capturarVistaScroll, reafirmarVistaScroll } from './scrollPreservado';
// «Enter» silencioso: anula el submit nativo y desenfoca el campo (el `blur`
// confirma). Fuente ÚNICA de la tecla para todos los campos de nombre.
import { conectarEnterSilencioso } from './entradaSilenciosa';
// Señal de guardado FLOTANTE (fixed bottom-right): nunca entra en el flujo del
// panel, así confirmar un nombre o un tamaño no mueve el lienzo ni un píxel.
import { guardarSilencioso } from './guardadoFlotante';

/** Clase canónica del `<input>` in-place (la lee lib/edicionTextoActiva.ts). */
const CLASE_INPUT_NOMBRE = 'inplace-input-nombre';
/** Selector del mismo campo, para el contrato de teclado compartido. */
const SELECTOR_INPUT_NOMBRE = `.${CLASE_INPUT_NOMBRE}`;

export interface DimensionVisual {
  ui_width: string;
  ui_height: string;
}

// =============================================================================
// 1. CLIC PARA RENOMBRAR (input en caliente; Enter/blur → PUT; Esc → cancelar)
// -----------------------------------------------------------------------------
// SIN AUTOGUARDADO INTERRUPTIVO: mientras el input tiene el foco (o la etiqueta
// quedó en `data-editando="1"`) el reloj del autoguardado y los refrescos
// pesados quedan EN PAUSA (lib/edicionTextoActiva.ts + lib/debounceGuardado.ts).
// El nombre sólo viaja al backend con un gesto deliberado del operador: «Enter»,
// «blur» real o el botón «💾 Guardar» del modo edición.
// =============================================================================

export function conectarRenombradoEnVivo(
  scope: ParentNode,
  onRenombrar: (id: string, nombre: string, el: HTMLElement) => Promise<boolean>,
): void {
  scope.querySelectorAll<HTMLElement>('[data-inplace-renombrar]').forEach((etiqueta) => {
    etiqueta.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const id = etiqueta.dataset.id ?? '';
      if (!id || etiqueta.dataset.editando === '1') return;
      // EDICIÓN DE ESPACIO ABIERTA: desde el clic hasta Enter/blur/cancelación,
      // los paneles reprograman sus refrescos (el `<input>` no se destruye y el
      // scroll queda congelado).
      const liberarEdicion = iniciarEdicionEspacio();
      etiqueta.dataset.editando = '1';
      const original = etiqueta.textContent?.trim() ?? '';
      const input = document.createElement('input');
      input.type = 'text';
      input.value = original;
      input.maxLength = 200;
      input.setAttribute('aria-label', 'Nuevo nombre del espacio');
      input.className = CLASE_INPUT_NOMBRE;
      etiqueta.textContent = '';
      etiqueta.appendChild(input);
      // preventScroll: iOS Safari no debe desplazar la página al abrir el
      // teclado virtual (el lienzo se quedaría "saltando" bajo el dedo).
      input.focus({ preventScroll: true });
      input.select();

      const restaurar = (): void => {
        etiqueta.textContent = original;
        delete etiqueta.dataset.editando;
        // Libera el bloqueo SIEMPRE (cancelación, Esc o fallo de red): un bloqueo
        // filtrado dejaría los paneles sin refrescarse nunca.
        liberarEdicion();
      };

      // Anti-re-entrada: «Enter» y el «blur» inmediato posterior son dos gestos
      // válidos, pero deben producir UN ÚNICO PUT (nunca dos envíos del mismo
      // nombre mientras el primero está en vuelo).
      let confirmando = false;

      const confirmar = async (): Promise<void> => {
        if (confirmando || etiqueta.dataset.editando !== '1') return;
        confirmando = true;
        const nuevo = input.value.trim();
        if (!nuevo || nuevo === original) {
          confirmando = false;
          restaurar();
          return;
        }
        // VIEWPORT CONGELADO: el PUT emite `estok:espacios-cambiados` y el lienzo
        // se repinta. Se captura la vista (ventana + scroll interno de los
        // contenedores del plano) ANTES de la petición y se reafirma al resolver.
        const vista = capturarVistaScroll();
        let ok = false;
        try {
          // GUARDADO SILENCIOSO: el estado «Guardando… → Guardado ✓» vive en la
          // capa flotante (lib/guardadoFlotante.ts). No hay spinner global ni
          // re-render del lienzo: el mapa 2D queda montado mientras el PUT vuela.
          ok = await guardarSilencioso(
            () => onRenombrar(id, nuevo, etiqueta),
            'Nombre guardado',
            // `false` = el adaptador reportó el fallo devolviendo el valor (no
            // lanza): la capa flotante muestra «No se pudo guardar».
            (guardado) => guardado === true,
          );
        } catch {
          // Un fallo de red NUNCA puede dejar la etiqueta en «editando»: el freno
          // de lib/edicionTextoActiva.ts detendría todos los refrescos para
          // siempre. Se restaura el original y se libera el campo.
          ok = false;
        } finally {
          confirmando = false;
          reafirmarVistaScroll(vista);
        }
        if (!ok) {
          restaurar();
          return;
        }
        etiqueta.textContent = nuevo;
        delete etiqueta.dataset.editando;
        // PUT confirmado: se reabre la puerta de los refrescos pesados.
        liberarEdicion();
      };

      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        // «Enter» NO se resuelve acá: lo toma lib/entradaSilenciosa.ts, que
        // anula el submit nativo del `<form>` (si lo hubiera) y desenfoca de
        // forma suave. El `blur` de abajo confirma UNA sola vez (guardia
        // `confirmando`), sin recargar ni desplazar el scroll de la página.
        if (e.key === 'Escape') restaurar();
      });
      conectarEnterSilencioso(etiqueta, SELECTOR_INPUT_NOMBRE);
      input.addEventListener('blur', () => void confirmar());
      input.addEventListener('click', (e) => e.stopPropagation());
    });
  });
}

// =============================================================================
// 2. ESTIRAR PARA CAMBIAR TAMAÑO (resizing elástico con puntero)
// -----------------------------------------------------------------------------
// Al soltar, dispara onConfirmar(id, { ui_width, ui_height }) con STRINGS CSS
// válidos (ej: "45%" / "210px") para que el PUT de Django los persista.
// =============================================================================

export interface OpcionesResizeElastico {
  /** Aplicación visual en vivo. Por defecto setea width/height inline en la carta. */
  aplicarEstilo?: (carta: HTMLElement, dim: DimensionVisual) => void;
  onConfirmar: (id: string, dim: DimensionVisual) => Promise<boolean>;
}

export function conectarResizeElastico(
  scope: ParentNode,
  opts: OpcionesResizeElastico,
): void {
  const aplicarEstilo =
    opts.aplicarEstilo ??
    ((carta: HTMLElement, dim: DimensionVisual) => {
      carta.style.width = dim.ui_width;
      carta.style.height = dim.ui_height;
    });

  scope.querySelectorAll<HTMLElement>('[data-inplace-resize]').forEach((tirador) => {
    // Blindaje táctil del asidero: touchstart/touchmove no pasivos (iOS no lo
    // interpreta como scroll de página ni pinch-to-zoom). Se registra una sola vez.
    blindarTiradorTactil(tirador);
    tirador.addEventListener('pointerdown', (evDown) => {
      const de = evDown as PointerEvent;
      if (de.button !== 0) return;
      const carta = tirador.closest<HTMLElement>('[data-inplace-card]');
      if (!carta) return;
      const id = carta.dataset.id ?? '';
      if (!id) return;
      // iOS Safari: el gesto de estirado no debe activar scroll/rebote nativo.
      contenerGestoTactil(de);
      // isResizing: el documento queda 100% fijo hasta soltar el tirador.
      const liberarBloqueo = iniciarBloqueoResize();
      // Edición de espacio ABIERTA hasta que la nueva medida quede persistida.
      const liberarEdicion = iniciarEdicionEspacio();
      const marco = carta.parentElement ?? carta;
      const marcoRect = marco.getBoundingClientRect();
      const baseAncho = carta.getBoundingClientRect().width || 96;
      const baseAlto = carta.getBoundingClientRect().height || 96;
      const x0 = de.clientX;
      const y0 = de.clientY;
      let arrastrado = false;
      // Última dimensión calculada (referencia LOCAL del gesto): se pinta como
      // máximo una vez por frame y se confirma en el DOM al soltar el puntero.
      let ultimaDim: DimensionVisual | null = null;
      carta.classList.add('inplace-redimensionando');
      try {
        tirador.setPointerCapture(de.pointerId);
      } catch {
        /* sin captura: el seguimiento continúa igual */
      }

      const calcular = (ev: PointerEvent): DimensionVisual => {
        const dx = ev.clientX - x0;
        const dy = ev.clientY - y0;
        const pct = Math.min(100, Math.max(25, ((baseAncho + dx) / Math.max(1, marcoRect.width)) * 100));
        const altoPx = Math.min(460, Math.max(72, baseAlto + dy));
        return { ui_width: `${Math.round(pct)}%`, ui_height: `${Math.round(altoPx)}px` };
      };

      const pintor = crearPintorFrame(() => {
        if (ultimaDim) aplicarEstilo(carta, ultimaDim);
      });

      const enMovimiento = (ev: PointerEvent): void => {
        contenerGestoTactil(ev);
        arrastrado = true;
        ultimaDim = calcular(ev);
        pintor.programar();
      };

      const alSoltar = (ev: PointerEvent): void => {
        tirador.removeEventListener('pointermove', enMovimiento);
        tirador.removeEventListener('pointerup', alSoltar);
        tirador.removeEventListener('pointercancel', alSoltar);
        pintor.cancelar();
        carta.classList.remove('inplace-redimensionando');
        // isResizing OFF: el documento vuelve a permitir scroll (sin salto).
        liberarBloqueo();
        if (!arrastrado) {
          liberarEdicion();
          return;
        }
        // Flush FINAL: la dimensión definitiva se aplica antes del ÚNICO PUT.
        ultimaDim = calcular(ev);
        const dimFinal = ultimaDim;
        aplicarEstilo(carta, dimFinal);
        // VIEWPORT CONGELADO tras la respuesta de la API: se captura la vista
        // completa (ventana + scroll de contenedores del plano) para que el
        // guardado no mueva la pantalla, el scrollTop/scrollLeft ni el pan/zoom.
        const vista = capturarVistaScroll();
        void (async () => {
          try {
            // GUARDADO SILENCIOSO del tamaño: la señal vive en la capa flotante
            // (nunca dentro del panel) y el lienzo no se desmonta ni re-renderiza.
            await guardarSilencioso(
              () =>
                opts.onConfirmar(id, {
                  ui_width: carta.style.width || dimFinal.ui_width,
                  ui_height: carta.style.height || dimFinal.ui_height,
                }),
              'Tamaño guardado',
              (guardado) => guardado === true,
            );
          } finally {
            reafirmarVistaScroll(vista);
            // PUT resuelto (éxito o fallo): se reabre la puerta de los refrescos.
            liberarEdicion();
          }
        })();
      };

      tirador.addEventListener('pointermove', enMovimiento);
      tirador.addEventListener('pointerup', alSoltar);
      tirador.addEventListener('pointercancel', alSoltar);
    });
  });
}


